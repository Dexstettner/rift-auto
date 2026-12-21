const test = require("node:test");
const assert = require("node:assert/strict");
const { awakeController } = require("../src/background/modules/awake.js");
const { currentOwner } = require("../src/background/modules/farm-health.js");
const { awakePanel } = require("../src/ui/debug/modules/awake-panel.js");
const start = { action: "start", minutes: 30 };
/** @returns {object} Simula permissões, memória da sessão e eleição sem acessar o jogo. */
function fixture() {
  const calls = [],
    events = {},
    memo = {},
    local = { masterEnabled: true, riftEnergy: { mode: "long" } };
  const listener = (name) => ({
    addListener(fn) {
      events[name] = fn;
    }
  });
  const api = {
    runtime: { getManifest: () => ({ optional_permissions: ["power"] }) },
    storage: {
      session: { get: async () => memo, set: async (data) => Object.assign(memo, data) },
      local: { get: async () => local },
      onChanged: listener("change")
    },
    tabs: {
      query: async () => [{ id: 4 }],
      sendMessage: async (_id, m) => {
        assert.equal(m.action, "status");
        return { role: "Principal", online: true };
      }
    },
    permissions: { contains: async () => true, request: async () => true, onRemoved: listener("remove") },
    alarms: {
      onAlarm: listener("alarm"),
      create: async (name, { when }) => {
        events.deadline = { name, when };
      },
      clear: async () => {
        delete events.deadline;
      }
    },
    power: { requestKeepAwake: (level) => calls.push(level), releaseKeepAwake: () => calls.push("release") }
  };
  const create = () => awakeController(api, () => currentOwner(api));
  return { api, calls, events, memo, local, create, ...create() };
}
test("energia exige consentimento, duração válida, modo prolongado e uma única executora", async () => {
  const { api, local, dispatch, calls, sync } = fixture();
  await sync(4);
  for (const minutes of [0, 31, 1441, "30"]) assert.equal((await dispatch({ ...start, minutes })).ok, false);
  api.permissions.contains = async () => false;
  assert.equal((await dispatch(start)).ok, false);
  api.permissions.contains = async () => true;
  local.riftEnergy.mode = "balanced";
  assert.equal((await dispatch(start)).ok, false);
  local.riftEnergy.mode = "long";
  api.tabs.query = async () => [{ id: 3 }, { id: 4 }];
  assert.equal((await dispatch(start)).ok, false);
  assert.deepEqual(calls, []);
});
test("cliques simultâneos e reinício do worker preservam um único prazo", async () => {
  const { calls, dispatch, memo, events, create } = fixture();
  const now = Date.now();
  assert.deepEqual(
    (await Promise.all([dispatch(start), dispatch(start)])).map((r) => r.ok),
    [true, false]
  );
  assert.deepEqual(calls, ["system"]);
  const until = memo.riftAwake.until;
  assert.ok(until >= now + 1800000 && until <= Date.now() + 1800000);
  const worker = create();
  await worker.sync(4);
  assert.equal(events.deadline.when, until);
  await worker.sync(7);
  await worker.sync(4);
  assert.deepEqual(calls, ["system", "system", "release"]);
  assert.equal(memo.riftAwake.until, 0);
  assert.equal(events.deadline, undefined);
});
test("pausa, prazo, revogação, perda da aba e encerramento liberam a proteção", async () => {
  for (const event of ["pause", "expire", "revoke", "lost", "stop"]) {
    const { events, calls, dispatch, memo, sync } = fixture();
    await dispatch(start);
    if (event === "pause") events.change({ masterEnabled: { newValue: false } }, "local");
    if (event === "expire") {
      memo.riftAwake.until = Date.now() - 1;
      events.alarm(events.deadline);
    }
    if (event === "revoke") events.remove({ permissions: ["power"] });
    if (event === "lost") await sync(null);
    if (event === "stop") await dispatch({ action: "stop" });
    await sync(4);
    assert.deepEqual(calls, ["system", "release"], event);
    assert.equal(memo.riftAwake.until, 0);
  }
});
test("erro ao persistir desfaz o pedido e navegador sem sessão mantém o recurso desligado", async () => {
  const { api, dispatch, calls, events } = fixture();
  api.storage.session.set = async (data) => {
    if (data.riftAwake.until) throw Error("quota");
  };
  assert.equal((await dispatch(start)).ok, false);
  assert.equal(events.deadline, undefined);
  delete api.storage.session;
  assert.equal((await dispatch(start)).ok, false);
  assert.deepEqual(calls, ["system", "release"]);
});
test("painel solicita acesso no clique, respeita recusa e encerra antes de revogar", async (t) => {
  const { api } = fixture(),
    nodes = {},
    actions = [];
  const el = (id) => (nodes[id] ??= { add() {} });
  const old = globalThis.Option;
  globalThis.Option = class {};
  t.after(() => {
    if (old) globalThis.Option = old;
    else delete globalThis.Option;
  });
  let grant = false;
  api.permissions.contains = async () => grant;
  api.permissions.request = async (p) => {
    assert.deepEqual(p.permissions, ["power"]);
    actions.push("ask");
    return grant;
  };
  api.permissions.remove = async () => {
    actions.push("remove");
    return true;
  };
  api.runtime.sendMessage = async (m) => {
    actions.push(m.action);
    return { ok: true };
  };
  const render = awakePanel(api, el);
  await render();
  assert.deepEqual(actions, []);
  const pending = el("awakeStart").onclick();
  assert.deepEqual(actions, ["ask"]);
  await pending;
  assert.match(el("awakeNotice").textContent, /recusada/);
  grant = true;
  await el("awakeStart").onclick();
  await el("awakeRemove").onclick();
  assert.deepEqual(actions, ["ask", "ask", "start", "stop", "remove"]);
  delete api.storage.session;
  awakePanel(api, el);
  assert.equal(el("awakeControls").hidden, true);
});
test("alarme antecipado preserva o prazo e revalida a aba antes de manter a proteção", async () => {
  const { dispatch, api, memo, events, calls } = fixture();
  await dispatch(start);
  const until = memo.riftAwake.until;
  await dispatch({ action: "expire" });
  assert.equal(events.deadline.when, until);
  assert.deepEqual(calls, ["system"]);
  api.tabs.query = async () => [];
  await dispatch({ action: "expire" });
  assert.equal(memo.riftAwake.until, 0);
  assert.deepEqual(calls, ["system", "release"]);
});
