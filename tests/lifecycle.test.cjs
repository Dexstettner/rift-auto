/** @fileoverview Contratos da sessão, fila e inventário com mensagens e relógio simulados. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const manifest = require("../manifest.json");
const tick = () => new Promise((resolve) => setImmediate(resolve));
const snapshot = { gold: 10, items: ["a", "b", "c"].map((id) => ({ id, slot: "armor", rarity: 0 })) };

/** @returns {object} Contexto isolado carregado na ordem declarada pelo manifesto. */
function fixture() {
  const timers = new Map(),
    sent = [];
  let seq = 0;
  const window = { location: { origin: "https://riftstream.com.br" }, postMessage: (m) => sent.push(m) };
  const context = vm.createContext({
    window,
    console,
    setTimeout(fn, ms) {
      timers.set(++seq, { fn, ms });
      return seq;
    },
    clearTimeout(id) {
      timers.delete(id);
    }
  });
  const scripts = manifest.content_scripts.find((entry) => entry.js.includes("content-state.js")).js;
  for (const file of scripts) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), context, { filename: file });
    if (file === "content-state.js") break;
  }
  const s = window.RiftStreamContentState;
  s.setMaster(true);
  s.state.autoFuse = true;
  s.state.fuseSlotsEnabled.armor = true;
  assert.ok(s.acceptSnapshot(snapshot, 0, 1, 1));
  const request = () => s.botCtx.postAndWait("RIFTSTREAM_REFRESH", "RIFTSTREAM_REFRESH_RESULT");
  const fuse = () =>
    s.botCtx.postAndWait(
      "RIFTSTREAM_TRIGGER_FUSE",
      "RIFTSTREAM_FUSE_RESULT",
      { slot: "armor", rarity: 0, payload: { itemIds: ["a", "b", "c"] } },
      500
    );
  function fire(ms) {
    for (const [id, t] of [...timers]) if (t.ms === ms && timers.delete(id)) t.fn();
  }
  return { s, window, sent, timers, request, fuse, fire };
}

test("trocas repetidas ou fora de ordem não alteram o personagem selecionado", () => {
  const { s, fire, sent } = fixture();
  for (const epoch of [1, 2, 2, 1]) s.handleCharacterSwitchDetected({ epoch });
  assert.equal(s.state.characterEpoch, 2);
  s.finishCharacterSwitch(1);
  assert.equal(s.state.switching, true);
  s.finishCharacterSwitch(2);
  assert.equal(s.acceptSnapshot(snapshot, 1, 8, 2), false);
  assert.equal(s.acceptSnapshot(snapshot, 2, 9, 3), true);
  assert.equal(s.acceptSnapshot(snapshot, 2, 10, 2), false);
  fire(250);
  assert.equal(sent.length, 0);
});

test("pausa e retomada cancelam a chamada ativa e a fila anterior", async () => {
  const { s, request, sent, timers } = fixture();
  const a = request(),
    b = request();
  await tick();
  assert.equal(sent.length, 1);
  s.setMaster(false);
  s.setMaster(true);
  assert.ok((await a).aborted && (await b).aborted);
  assert.equal(sent.length, 1);
  assert.equal(timers.size, 0);
  assert.equal(
    s.resolvePendingMessage({ ...sent[0], type: "RIFTSTREAM_REFRESH_RESULT", status: 200, ok: true }),
    false
  );
});

test("expiração da reserva respeita renovação e troca libera todos os IDs", () => {
  const { s, fire, timers } = fixture();
  const c = s.botCtx;
  c.markItemsInflight(["a", "b"], 20);
  c.markItemsInflight(["a"], 40);
  fire(20);
  assert.ok(c.isItemUnavailable("a"));
  assert.equal(c.isItemUnavailable("b"), false);
  c.markItemsConsumed(["c"]);
  s.handleCharacterSwitchDetected({ epoch: 1 });
  assert.equal(timers.size, 0);
  assert.equal(c.isItemUnavailable("a"), false);
  assert.equal(c.isItemUnavailable("c"), false);
});

test("tempo esgotado bloqueia nova escrita e solicita uma única leitura de recuperação", async () => {
  const { s, sent, fire, fuse } = fixture();
  s.botCtx.markItemsInflight(["a", "b", "c"]);
  const a = fuse(),
    b = fuse();
  await tick();
  fire(500);
  assert.equal((await a).outcomeUnknown, true);
  assert.equal((await b).aborted, true);
  assert.equal(
    s.resolvePendingMessage({ ...sent[0], type: "RIFTSTREAM_FUSE_RESULT", ok: true, status: 200 }),
    false
  );
  fire(1000);
  fire(1000);
  assert.deepEqual(
    sent.map((m) => m.type),
    ["RIFTSTREAM_TRIGGER_FUSE", "RIFTSTREAM_POLL_CHARACTER"]
  );
  assert.ok(s.botCtx.isItemUnavailable("a"));
  assert.ok(s.acceptSnapshot(snapshot, 0, 4, 2));
  assert.equal(s.botCtx.isItemUnavailable("a"), false);
});

test("falha de comunicação não deixa temporizador nem bloqueia a próxima operação", async () => {
  const { s, window, sent, request, timers } = fixture();
  const post = window.postMessage;
  window.postMessage = () => {
    throw Error("mensagem inválida");
  };
  assert.ok((await request()).aborted);
  assert.equal(timers.size, 0);
  window.postMessage = post;
  const result = request();
  await tick();
  const reply = { ...sent[0], type: "RIFTSTREAM_REFRESH_RESULT", ok: true, status: 200 };
  s.resolvePendingMessage({ ...reply, epoch: 8 });
  assert.equal(timers.size, 1);
  s.resolvePendingMessage(reply);
  assert.ok((await result).ok);
  assert.equal(timers.size, 0);
});

test("401 encerra a sessão e impede o envio da próxima chamada", async () => {
  const { s, sent, request, timers } = fixture();
  const a = request(),
    b = request();
  await tick();
  s.resolvePendingMessage({ ...sent[0], type: "RIFTSTREAM_REFRESH_RESULT", ok: false, status: 401 });
  assert.equal((await a).status, 401);
  assert.ok((await b).aborted);
  assert.equal(s.state.sessionExpired, true);
  assert.equal(timers.size, 0);
  assert.equal(sent.length, 1);
});
