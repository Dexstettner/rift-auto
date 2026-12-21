/** @fileoverview Contratos da sessão, fila e inventário com mensagens e relógio simulados. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const manifest = require("../dist/extension/manifest.json");
const tick = () => new Promise(setImmediate);
const snapshot = {
  gold: 10,
  items: ["a", "b", "c"].map((id) => ({ id, slot: "armor", rarity: 0, itemLevel: 1 }))
};

/** @returns {object} Contexto isolado carregado na ordem declarada pelo manifesto. */
function fixture() {
  const timers = new Map(),
    sent = [];
  let seq = 0,
    now = 10000000;
  const window = {
    RiftControl: {
      authorize: async () => true,
      ledger: async () => ({ ok: true }),
      result() {},
      publish() {},
      observe() {}
    },
    RiftStreamStorage: {
      get: async () => ({
        masterEnabled: true,
        autoFuse: true,
        maxFuseRarity: 3,
        fuseSlotsEnabled: { armor: true }
      })
    },
    location: { origin: "https://riftstream.com.br" },
    postMessage: (m) => sent.push(m)
  };
  const context = vm.createContext({
    window,
    console,
    Date: class extends Date {
      static now() {
        return now;
      }
    },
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
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../dist/extension", file), "utf8"), context, {
      filename: file
    });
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
  return {
    s,
    window,
    sent,
    timers,
    request,
    fuse,
    fire,
    context,
    advance(ms) {
      now += ms;
    }
  };
}

test("trocas repetidas ou fora de ordem não alteram o personagem selecionado", () => {
  const { s, fire, sent } = fixture();
  for (const epoch of [1, 2, 2, 1]) s.handleCharacterSwitchDetected({ epoch });
  assert.equal(s.state.characterEpoch, 2);
  s.finishCharacterSwitch(1);
  assert.equal(s.state.switching, true);
  s.finishCharacterSwitch(2);
  s.state.recoveryRequestedAt = Date.now();
  assert.equal(s.acceptSnapshot(snapshot, 1, 8, 2), false);
  assert.ok(!s.state.lastRecovery);
  assert.equal(s.acceptSnapshot(snapshot, 2, 9, 3), true);
  assert.equal(s.state.lastRecovery, s.state.lastUpdate);
  assert.equal(s.state.recoveryRequestedAt, 0);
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

test("consulta repetida, atraso e troca de personagem preservam a solicitação atual", () => {
  const { s, sent } = fixture();
  const { polls } = s;
  const answer = (m) => polls.accept({ ...m, type: "RIFTSTREAM_CHARACTER_FETCHED" });
  assert.ok(polls.request("CHARACTER"));
  assert.equal(polls.request("CHARACTER"), false);
  s.handleCharacterSwitchDetected({ epoch: 1 });
  assert.equal(polls.request("CHARACTER"), false);
  s.finishCharacterSwitch(1);
  assert.ok(polls.request("CHARACTER"));
  assert.equal(answer(sent[0]), false);
  assert.equal(answer({ ...sent[1], epoch: 0 }), false);
  assert.ok(answer(sent[1]));
  assert.equal(answer(sent[1]), false);
  s.setMaster(false);
  assert.equal(polls.request("CHARACTER"), false);
});

test("resposta após o prazo é rejeitada mesmo antes da execução do temporizador", async () => {
  const { s, fuse, sent, advance } = fixture();
  const operation = fuse();
  await tick();
  advance(1000);
  s.resolvePendingMessage({
    ...sent[0],
    type: "RIFTSTREAM_FUSE_RESULT",
    body: snapshot,
    ok: true,
    status: 200
  });
  assert.equal((await operation).outcomeUnknown, true);
  assert.equal(s.state.lastCharacterSnapshot, null);
});

test("consulta vencida não bloqueia a próxima e não consome seu resultado", () => {
  const { s, sent, advance } = fixture();
  const p = s.polls;
  p.request("CHARACTER");
  advance(16000);
  assert.ok(p.request("CHARACTER"));
  const answer = (m) => p.accept({ ...m, type: "RIFTSTREAM_CHARACTER_FETCHED" });
  assert.equal(answer(sent[0]), false);
  assert.ok(answer(sent[1]));
});

test("foco, aba oculta e retomada após seis horas não acumulam leituras", () => {
  const { s, window, sent, advance, fire, context, timers } = fixture();
  const events = {};
  const listen = (event, fn) => {
    events[event] = fn;
  };
  context.document = { hidden: false, hasFocus: () => true, addEventListener: listen };
  window.addEventListener = listen;
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../dist/extension/content-polling.js"), "utf8"),
    context
  );
  const apply = window.RiftStreamContentPolling.applyBackgroundPollingState;
  apply();
  assert.equal(sent.length, 0);
  advance(20000);
  fire(20000);
  assert.equal(sent[0].type, "RIFTSTREAM_POLL_CHARACTER");
  context.document.hasFocus = () => false;
  events.blur();
  fire(300);
  assert.equal(sent.length, 1);
  context.document.hidden = true;
  events.visibilitychange();
  fire(300);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].type, "RIFTSTREAM_POLL_MISSIONS");
  events.freeze();
  assert.equal(timers.size, 0);
  advance(6 * 3600000);
  events.resume();
  events.pageshow();
  fire(300);
  assert.deepEqual(
    sent.slice(2).map((x) => x.type),
    ["RIFTSTREAM_POLL_CHARACTER", "RIFTSTREAM_POLL_MISSIONS"]
  );
  assert.equal(timers.size, 2);
  context.document.hidden = false;
  context.document.hasFocus = () => true;
  events.focus();
  fire(300);
  assert.equal(timers.size, 1);
  s.setMaster(false);
  apply();
  assert.equal(timers.size, 0);
});

test("missões respeitam a espera após falha e a pausa descarta leituras antigas", () => {
  const { s, sent, advance } = fixture();
  const p = s.polls;
  assert.ok(p.request("MISSIONS"));
  assert.equal(p.accept({ ...sent[0], type: "RIFTSTREAM_MISSIONS_FETCH_RESULT", ok: false }), false);
  assert.equal(p.request("MISSIONS"), false);
  assert.ok(p.request("CHARACTER"));
  advance(10001);
  assert.ok(p.request("MISSIONS"));
  s.setMaster(false);
  s.setMaster(true);
  assert.equal(p.accept({ ...sent[2], type: "RIFTSTREAM_MISSIONS_FETCHED" }), false);
  assert.ok(p.request("MISSIONS"));
});

test("dados recentes adiam a consulta somente pelo tempo restante", () => {
  const { s, window, sent, advance, fire, context, timers } = fixture();
  context.document = { hidden: false, hasFocus: () => true, addEventListener() {} };
  window.addEventListener = () => {};
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../dist/extension/content-polling.js"), "utf8"),
    context
  );
  window.RiftStreamContentPolling.applyBackgroundPollingState();
  advance(200);
  s.acceptSnapshot(snapshot, 0, 2, 1);
  advance(19800);
  fire(20000);
  assert.equal(sent.length, 0);
  assert.equal([...timers.values()][0].ms, 200);
  advance(200);
  fire(200);
  assert.equal(sent.length, 1);
});

test("respostas parciais confirmadas agrupam a atualização mesmo com apenas missões ativas", () => {
  const { s, sent, fire } = fixture();
  s.state.autoFuse = false;
  s.invalidateSnapshot(true);
  s.invalidateSnapshot(true);
  fire(150);
  fire(1000);
  assert.deepEqual(
    sent.map((m) => m.type),
    ["RIFTSTREAM_POLL_CHARACTER"]
  );
});

test("renovação diária reativa a consulta oculta no horário do servidor, sem depender da antiga preferência", () => {
  const { s, context, window, advance, fire, sent, timers } = fixture();
  s.state.autoFuse = false;
  s.state.autoMissions = false;
  context.document = { hidden: true, addEventListener() {} };
  window.addEventListener = () => {};
  vm.runInContext(
    fs.readFileSync(path.join(__dirname, "../dist/extension/content-polling.js"), "utf8"),
    context
  );
  const apply = window.RiftStreamContentPolling.applyBackgroundPollingState;
  s.state.missionsResumeAt = vm.runInContext("Date.now()+700000", context);
  apply();
  assert.equal(s.polls.request("MISSIONS"), false);
  assert.equal(timers.size, 1);
  advance(600000);
  fire(600000);
  assert.equal(sent.length, 0);
  advance(100000);
  fire(700000);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].type, "RIFTSTREAM_POLL_MISSIONS");
  assert.equal(s.state.missionsResumeAt, 0);
});
test("troca de personagem não herda pausa ou resgates", () => {
  const { s } = fixture();
  s.state.missionsResumeAt = Date.now() + 60000;
  s.state.missionReceipts = { epoch: 0, slots: new Set(["d:0"]) };
  s.handleCharacterSwitchDetected({ epoch: 1 });
  assert.equal(s.state.missionsResumeAt, 0);
  assert.equal(s.state.missionReceipts, null);
});

test("Aba observadora não envia consultas, comandos ou resgates", async () => {
  const { s, sent, request, fuse } = fixture();
  s.state.observer = true;
  assert.equal(s.polls.request("CHARACTER"), false);
  assert.equal(s.polls.request("MISSIONS"), false);
  assert.ok((await request()).aborted);
  assert.ok((await fuse()).aborted);
  assert.ok(
    (await s.botCtx.postAndWait("RIFTSTREAM_MISSIONS_CLAIM", "RIFTSTREAM_MISSIONS_CLAIM_RESULT")).aborted
  );
  assert.equal(sent.length, 0);
});

test("Conflito de forja e timeout reconciliam por GET sem repetir o consumo", async () => {
  for (const status of [404, 409, 0]) {
    const { s, sent, fuse, fire, advance, context } = fixture();
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../dist/extension/recovery.js"), "utf8"), context);
    const pending = fuse();
    await new Promise(setImmediate);
    assert.equal(s.queueStatus().type, "TRIGGER_FUSE");
    if (status)
      s.resolvePendingMessage({
        requestId: sent[0].requestId,
        epoch: 0,
        status,
        ok: false,
        type: "RIFTSTREAM_FUSE_RESULT"
      });
    else {
      advance(500);
      fire(500);
    }
    assert.equal((await pending).ok, false);
    assert.equal(s.state.lastCharacterSnapshot, null);
    assert.equal((await fuse()).aborted, true);
    advance(1000);
    fire(1000);
    assert.deepEqual(
      sent.map((m) => m.type),
      ["RIFTSTREAM_TRIGGER_FUSE", "RIFTSTREAM_POLL_CHARACTER"]
    );
  }
});

test("diagnóstico vincula fila ao resultado sem guardar o identificador de rede", async () => {
  const { window: w, s, sent, request, advance } = fixture();
  const p = request();
  await tick();
  const id = s.queueStatus().correlation;
  advance(107);
  s.resolvePendingMessage({
    ...sent[0],
    status: 403,
    ok: false,
    type: "RIFTSTREAM_REFRESH_RESULT",
    body: { message: "Bearer PRIVATE_EMAIL", token: "CONFIDENTIAL" }
  });
  await p;
  const info = w.RiftDiagnostics.report();
  assert.equal(info.calls[0].id, id);
  assert.equal(info.calls[0].ms, 107);
  assert.equal(info.calls[0].status, 403);
  assert.ok(!JSON.stringify(info).includes(sent[0].requestId));
  assert.doesNotMatch(JSON.stringify(info), /PRIVATE_EMAIL|CONFIDENTIAL/);
});
test("contrato inválido isola só os equipamentos afetados e uma nova leitura os libera", async () => {
  const { window: w, s, fuse, sent } = fixture(),
    d = w.RiftDiagnostics;
  const broken = {
    ...snapshot,
    items: [
      { ...snapshot.items[0], rarity: 99 },
      { ...snapshot.items[1], slot: "novo" },
      { id: "c", slot: "helmet", rarity: 4 },
      { id: "ok", slot: "weapon", rarity: 1, itemLevel: 4 }
    ]
  };
  assert.ok(s.acceptSnapshot(broken, 0, 2, 2));
  assert.equal(d.report().issues.length, 3);
  assert.ok((await fuse()).aborted);
  assert.equal(sent.length, 0);
  assert.ok(!d.blocked("RECYCLE_EXECUTE", { payload: { itemIds: ["ok"] } }));
  assert.ok(s.acceptSnapshot(snapshot, 0, 3, 3));
  assert.equal(d.report().issues.length, 0);
  assert.equal(d.unsafe("a"), false);
});
test("roleta alterada bloqueia somente o mesmo tipo e tier, com liberação individual", () => {
  const { window: w } = fixture(),
    d = w.RiftDiagnostics;
  const plan = { slot: "helmet", rarity: 7, estimatedChance: 0.25 };
  const req = d.begin("RIFTSTREAM_TRIGGER_FUSE", plan);
  d.finish(req, plan, { ok: true, status: 200, body: { success: false, chance: 0.3 } });
  assert.equal(d.report().holds[0].id, req.id);
  assert.equal(d.report().holds[0].wanted, 0.25);
  assert.ok(d.blocked("TRIGGER_FUSE", plan));
  for (const other of [
    { ...plan, slot: "weapon" },
    { ...plan, rarity: 6 }
  ])
    assert.ok(!d.blocked("TRIGGER_FUSE", other));
  assert.ok(!d.blocked("ENHANCE_EXECUTE", plan));
  d.release(req.id + 1);
  assert.ok(d.blocked("TRIGGER_FUSE", plan));
  d.release(req.id);
  assert.ok(!d.blocked("TRIGGER_FUSE", plan));
});
test("perda normal não é incompatibilidade, campo ausente ou custo confirmado divergente é", () => {
  const { window: w, s } = fixture(),
    d = w.RiftDiagnostics;
  const plan = { slot: "armor", rarity: 3, cost: 500, estimatedChance: 0.5 };
  const result = (body) => d.finish(d.begin("TRIGGER_FUSE", plan), plan, { ok: true, status: 200, body });
  result({ chance: 0.5, success: false, gold: 111 });
  assert.equal(d.report().holds.length, 0);
  result({ chance: 0.5, success: true, goldSpent: 501 });
  assert.match(d.report().holds[0].reason, /Custo/);
  result({ success: true });
  assert.match(d.report().holds[0].reason, /Roleta/);
  s.handleCharacterSwitchDetected({ epoch: 1 });
  assert.equal(d.report().holds.length, 0);
});
test("inspetor limita histórico nativo e descarta conteúdo livre", () => {
  const { window: w } = fixture(),
    d = w.RiftDiagnostics;
  for (let i = 0; i < 205; i++)
    d.sample({ op: "POLL_CHARACTER", source: "game", ms: i, status: 200, raw: "secret", message: "secret" });
  const info = d.report();
  assert.equal(info.calls.length, 200);
  assert.equal(info.calls[0].ms, 204);
  assert.doesNotMatch(JSON.stringify(info), /secret/);
});

test("uma alteração de custo impede a próxima escrita antes de consumir a reserva", async () => {
  const { window: w, s, fuse, sent } = fixture(),
    d = w.RiftDiagnostics;
  const plan = { slot: "armor", rarity: 0, cost: 15 };
  const req = d.begin("TRIGGER_FUSE", plan);
  d.finish(req, plan, { ok: true, status: 200, body: { success: true, goldSpent: 27 } });
  assert.ok((await fuse()).aborted);
  assert.equal(sent.length, 0);
  assert.equal(d.report().calls[0].reason, "Bloqueio preventivo");
  assert.ok(!d.blocked("ENHANCE_EXECUTE", { slot: "armor" }));
  assert.equal(s.queueStatus().queued, 0);
});
test("bloqueio em gemas separa tipo e tier de origem", () => {
  const { window: w } = fixture(),
    d = w.RiftDiagnostics;
  const op = "GEM_SUPREME_EXECUTE",
    p = { payload: { type: "ruby", fromTier: 0 } };
  d.finish(d.begin(op, p), p, { ok: true, status: 200, body: { success: true, chance: 12 } });
  assert.ok(d.blocked(op, p));
  assert.ok(!d.blocked(op, { payload: { type: "ruby", fromTier: 5 } }));
  assert.ok(!d.blocked(op, { payload: { type: "topaz", fromTier: 0 } }));
});
test("relatório de logs usa apenas categorias, sem dados livres do console", () => {
  const { context, window: w, s } = fixture();
  context.chrome = { runtime: {} };
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../dist/extension/debug-log.js"), "utf8"), context);
  s.state.debug = true;
  w.RiftDebugLog.append("Bot", "error", [
    "Forja recusada PRIVATE_USER https://example.test?token=PRIVATE_KEY"
  ]);
  const summary = w.RiftDebugLog.summary();
  assert.equal(summary[0].category, "Forja");
  assert.doesNotMatch(JSON.stringify(summary), /PRIVATE|https:|token|text/);
});

test("chance e custo simultâneos obedecem às quatro combinações de aviso", () => {
  for (const warnOnlyChance of [false, true])
    for (const warnOnlyCost of [false, true]) {
      const { window: w, s } = fixture(),
        d = w.RiftDiagnostics;
      s.state.options = { warnOnlyChance, warnOnlyCost };
      const plan = { slot: "helmet", rarity: 7, cost: 500, estimatedChance: 0.25 };
      const req = d.begin("TRIGGER_FUSE", plan);
      d.finish(req, plan, { ok: true, status: 200, body: { success: false, chance: 0.3, goldSpent: 510 } });
      const { holds, alerts, calls } = d.report();
      assert.equal(
        holds.some((a) => a.rule === "chance"),
        !warnOnlyChance
      );
      assert.equal(
        holds.some((a) => a.rule === "cost"),
        !warnOnlyCost
      );
      assert.equal(alerts.length, Number(warnOnlyChance) + Number(warnOnlyCost));
      assert.match(calls[0].reason, /Chance.*Custo/);
      assert.equal(d.blocked("TRIGGER_FUSE", plan), !warnOnlyChance || !warnOnlyCost);
      d.release(req.id, "chance");
      assert.equal(d.blocked("TRIGGER_FUSE", plan), !warnOnlyCost);
    }
});
test("ativar avisos converte bloqueios anteriores e desmarcar só afeta novas operações", () => {
  const { window: w, s } = fixture(),
    d = w.RiftDiagnostics;
  const plan = { slot: "weapon", rarity: 3, cost: 250, estimatedChance: 0.45 };
  const run = () =>
    d.finish(d.begin("TRIGGER_FUSE", plan), plan, {
      ok: true,
      status: 200,
      body: { success: true, chance: 0.4, goldSpent: 255 }
    });
  run();
  assert.equal(d.report().holds.length, 2);
  s.state.options = { warnOnlyChance: true };
  d.reconcile();
  assert.equal(d.report().holds[0].rule, "cost");
  s.state.options = { warnOnlyChance: true, warnOnlyCost: true };
  d.reconcile();
  assert.equal(d.report().alerts.length, 2);
  s.state.options = {};
  assert.equal(d.blocked("TRIGGER_FUSE", plan), false);
  run();
  assert.equal(d.report().holds.length, 2);
});
test("avisos não liberam roleta inesperada, chance inválida, resultado ausente ou custo inválido", () => {
  for (const [rarity, body] of [
    [0, { success: false, chance: 0.8 }],
    [3, { success: true, chance: 4 }],
    [3, { chance: 0.5 }],
    [3, { success: true, chance: 0.5, goldSpent: "inválido" }]
  ]) {
    const { window: w, s } = fixture(),
      d = w.RiftDiagnostics;
    s.state.options = { warnOnlyChance: true, warnOnlyCost: true };
    const plan = { slot: "armor", rarity, cost: 200, estimatedChance: 0.4 };
    d.finish(d.begin("TRIGGER_FUSE", plan), plan, { ok: true, status: 200, body });
    assert.ok(d.blocked("TRIGGER_FUSE", plan));
  }
});

test("Chamadas concorrentes isolam respostas tardias após timeout com relógio simulado", async () => {
  const { s, sent, request, advance, fire, timers } = fixture();
  const first = request(),
    second = request();
  await tick();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].timeoutMs, 10000);
  advance(10000);
  fire(10000);
  assert.equal((await first).outcomeUnknown, true);
  await tick();
  assert.equal(sent.length, 2);
  const response = (index, gold) => ({
    ...sent[index],
    type: "RIFTSTREAM_REFRESH_RESULT",
    ok: true,
    status: 200,
    body: { items: [], gold, cls: "archer" }
  });
  assert.equal(s.resolvePendingMessage(response(0, 99)), false);
  advance(125);
  assert.equal(s.resolvePendingMessage(response(1, 41)), true);
  assert.equal((await second).body.gold, 41);
  assert.equal(timers.size, 0);
});
