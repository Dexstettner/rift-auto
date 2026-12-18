/** @fileoverview Arena simulada com o gerenciador real de pedidos, relógio e servidor locais. */
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const root = path.resolve(__dirname, "../dist/extension");
const base = {
  energy: 51,
  energyMax: 100,
  energyCost: 20,
  secondsToNext: 122,
  wins: 5,
  losses: 0,
  regenSeconds: 250
};
const opp = { userId: "12345678-1234-1234-1234-123456789abc", winGain: 70, loseLoss: 78, level: 400 };
const tick = () => new Promise(setImmediate);
/** @param {object} [opts] Alterações simuladas de energia, trava ou resposta. @returns {object} Estado observável. */
function fixture(opts = {}) {
  let handler,
    sequence = 0;
  const calls = [],
    timers = new Map();
  const arena = { state: { ...base, ...opts.state }, opponents: opts.opponents ?? [opp], history: [] };
  const ctx = vm.createContext({
    console,
    chrome: {
      runtime: {
        id: "id",
        onMessage: {
          addListener: (fn) => {
            handler = fn;
          }
        }
      }
    },
    navigator: { locks: { request: async (_, _flags, fn) => fn(opts.lock === false ? null : {}) } },
    location: { origin: "https://riftstream.com.br" },
    setTimeout(fn, ms) {
      timers.set(fn, ms);
      return fn;
    },
    clearTimeout(fn) {
      timers.delete(fn);
    },
    postMessage(msg) {
      calls.push(msg);
      let body = arena;
      if (msg.type === "RIFTSTREAM_DUEL_FIGHT") {
        arena.state = { ...arena.state, energy: arena.state.energy - 20, secondsToNext: 48, losses: 1 };
        body = { state: arena.state, id: "fight" };
      }
      const failed = opts.error && msg.type === "RIFTSTREAM_DUEL_FIGHT";
      setImmediate(() =>
        ctx.RiftStreamContentState.resolvePendingMessage({
          ...msg,
          type: msg.type + "_RESULT",
          body,
          ok: !failed,
          status: failed ? 400 : 200,
          seq: ++sequence,
          revision: 0
        })
      );
    }
  });
  ctx.window = ctx;
  for (const file of [
    "constants",
    "helpers-core",
    "automation",
    "planner",
    "character-session",
    "inventory-tracker",
    "request-manager",
    "content-state",
    "duels"
  ])
    vm.runInContext(fs.readFileSync(path.join(root, file + ".js"), "utf8"), ctx);
  ctx.RiftStreamContentState.state.masterEnabled = true;
  const send = (action, extra = {}) =>
    new Promise((resolve) => {
      handler(
        { action, channel: "duels", classes: [], order: "level", reserve: 0, ...extra },
        { id: "id" },
        resolve
      );
    });
  const settle = async () => {
    for (let i = 0; i < 8; i++) await tick();
    return send("status");
  };
  return { d: ctx.RiftDuels, send, calls, timers, settle, arena };
}
test("recarga inclui o primeiro ponto parcial, sem exceder capacidade", () => {
  const { d } = fixture();
  assert.equal(d.wait(base, 20), 0);
  assert.equal(d.wait({ ...base, energy: 31, secondsToNext: 48 }, 51), 4798);
  assert.throws(() => d.wait(base, 101));
  assert.throws(() => d.wait({ ...base, regenSeconds: 0 }, 60));
});
test("escolha de oponente e histórico usam o resultado do jogador inclusive em defesa", () => {
  const { d } = fixture();
  const other = { ...opp, level: 600, loseLoss: 10 };
  assert.equal(d.choose([other, opp], "level"), opp);
  assert.equal(d.choose([other, opp], "loseLoss"), other);
  const row = { id: "a", at: "2026-12-18T18:25:19.268183Z", mine: false, won: false, oppId: "privado" };
  const result = d.history([row, row]);
  assert.equal(result.length, 1);
  assert.equal(result[0].won, false);
  assert.equal(result[0].mine, false);
  assert.ok(!("oppId" in result[0]));
});
test("a sessão confere a reserva antes de lutar e cancela o agendamento ao parar", async () => {
  const { send, timers, settle, calls } = fixture();
  await send("refresh");
  await send("start", { reserve: 32 });
  assert.ok((await settle()).active);
  assert.deepEqual([...timers.values()], [123000]);
  assert.ok(calls.every((x) => x.type === "RIFTSTREAM_DUELS"));
  await send("stop");
  assert.equal(timers.size, 0);
});
test("uma derrota mantém a sessão, atualiza a tela e espera a recuperação integral", async () => {
  const { send, timers, settle, calls, d } = fixture();
  await send("refresh");
  await send("start");
  const view = await settle();
  assert.ok(view.active);
  assert.equal(view.snapshot.state.losses, 1);
  assert.equal(calls.filter((m) => m.type === "RIFTSTREAM_DUEL_FIGHT").length, 1);
  assert.equal(calls[2].payload.opponentId, opp.userId);
  assert.deepEqual([...timers.values()], [4799000]);
  d.reset();
  assert.equal(timers.size, 0);
  assert.equal((await send("status")).snapshot, null);
});
test("sem adversário ou trava não inicia lutas, sem compra de novas listas", async () => {
  for (const config of [{ opponents: [] }, { lock: false }]) {
    const { send, settle, calls } = fixture(config);
    await send("refresh");
    await send("start");
    assert.equal((await settle()).active, false);
    assert.ok(calls.every((m) => m.type === "RIFTSTREAM_DUELS"));
  }
});
test("o encerramento por erro HTTP nunca repete o POST", async () => {
  const { send, settle, calls, timers } = fixture({ error: true });
  await send("refresh");
  await send("start");
  const view = await settle();
  assert.equal(view.active, false);
  assert.match(view.status, /incerto/);
  assert.equal(calls.filter((m) => m.type === "RIFTSTREAM_DUEL_FIGHT").length, 1);
  assert.equal(timers.size, 0);
});
test("prioriza todas as classes marcadas antes de comparar nível ou honra", () => {
  const { d } = fixture();
  const a = { ...opp, cls: "archer", level: 10, loseLoss: 2 },
    b = { ...opp, cls: "warrior", level: 20, loseLoss: 9 },
    c = { ...opp, cls: "cleric", level: 30, loseLoss: 5 };
  const rows = [a, b, c];
  assert.equal(d.choose(rows, "level", ["warrior", "cleric"]), b);
  assert.equal(d.choose(rows, "loseLoss", ["warrior", "cleric"]), c);
  assert.equal(d.choose([a, b], "level", ["cleric"]), a);
  assert.equal(d.choose(rows, "level", []), a);
});
test("reavalia a preferência a cada recarga, supera 100 duelos e para sob comando", async () => {
  const alternative = { ...opp, cls: "archer", level: 1 };
  const preferred = { ...opp, cls: "cleric", userId: "12345678-1234-1234-1234-123456789def" };
  const { send, settle, calls, timers, arena } = fixture({ opponents: [alternative, preferred] });
  await send("refresh");
  await send("start", { classes: ["cleric"] });
  await settle();
  assert.equal((await send("active")).active, true);
  for (let i = 1; i <= 100; i++) {
    arena.state = { ...base };
    arena.opponents = i % 2 ? [alternative] : [alternative, preferred];
    const first = timers.keys().next().value;
    timers.delete(first);
    first();
    assert.ok((await settle()).active);
  }
  const fights = calls.filter((m) => m.type === "RIFTSTREAM_DUEL_FIGHT");
  assert.equal(fights.length, 101);
  fights.forEach((m, i) => assert.equal(m.payload.opponentId, i % 2 ? alternative.userId : preferred.userId));
  await send("stop");
  assert.equal((await send("active")).active, false);
  assert.equal(timers.size, 0);
});
