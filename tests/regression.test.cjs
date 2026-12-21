/** @fileoverview Regressões de inventário, missões, Celestial e estágios independentes de gemas (sem API real). */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const stateScripts = [
  "character-session.js",
  "inventory-tracker.js",
  "request-manager.js",
  "content-state.js"
];
const root = path.resolve(__dirname, "../dist/extension");
const api = "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api";

/** Carrega módulos no mesmo contexto que o content script, sem rede. */
function load(files, extras = {}) {
  const w = {
    ...(files.includes("content-state.js")
      ? {
          RiftControl: {
            authorize: async () => true,
            ledger: async () => ({ ok: true }),
            result() {},
            publish() {},
            alchemy() {},
            reason() {},
            observe() {}
          }
        }
      : {}),
    location: { origin: "https://riftstream.com.br", href: "https://riftstream.com.br/" },
    ...extras.window
  };
  const ctx = vm.createContext({
    console,
    URL,
    setTimeout: () => 1,
    clearTimeout: () => {},
    document: {},
    ...extras,
    window: w
  });
  if (
    files.some((name) =>
      ["missions.js", "gems-high.js", "content-state.js", "enhance.js", "fusion.js", "planner.js"].includes(
        name
      )
    )
  ) {
    files = [...new Set(["automation.js", "planner.js", ...files])];
  }
  for (const file of files)
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), ctx, { filename: file });
  if (w.RiftStreamContentState) w.RiftStreamContentState.state.masterEnabled = true;
  return w;
}
const clone = (x) => JSON.parse(JSON.stringify(x));
const complete = (period, slot) => ({ period, slot, done: true, claimed: true });
const pending = (period, slot) => ({ period, slot, done: true, claimed: false });

test("Celestial: quatro slots, filtro separado e rejeição de tipos desconhecidos/IDs duplicados", () => {
  const w = load(["constants.js", "helpers-core.js", "helpers-scrolls.js", "fusion.js"]);
  const items = ["armor", "helmet", "weapon", "ring", "gem"].flatMap((slot) =>
    Array.from({ length: 4 }, (_, i) => ({ id: slot + i, slot, rarity: 8 }))
  );
  const cfg = { maxFuseRarity: 8, fuseSlotsEnabled: {}, useLuckScroll: false };
  const ctx = { getState: () => cfg, isItemUnavailable: () => false, markItemsInflight: () => {} };
  const build = w.RiftStreamFusion.buildFusionBatches;
  assert.equal(build(items, ctx).length, 0);
  cfg.fuseSlotsEnabled = { armor: true, helmet: true, weapon: true, ring: true };
  assert.equal(build(items, ctx).length, 0);
  items.forEach((i) => (i.rarity = 7));
  assert.deepEqual(
    Array.from(build(items, ctx), (i) => i.slot),
    ["armor", "helmet", "weapon", "ring"]
  );
  cfg.fuseSlotsEnabled = { helmet: true, ring: true };
  assert.deepEqual(
    Array.from(build(items, ctx), (i) => i.slot),
    ["helmet", "ring"]
  );
  assert.equal(build(Array(4).fill(items[4]), ctx).length, 0);
  assert.equal(w.RiftStreamHelpersCore.supportsRarityForSlot(8, "gem"), false);
});

test("missões: não desativa por ready, payload parcial, lista vazia ou claim pendente", () => {
  const w = load(["missions.js"]);
  const all = w.RiftStreamMissions.allMissionsClaimed;
  assert.equal(all({ daily: [complete("d", 0)], weekly: [complete("w", 0)], ready: 5 }), true);
  assert.equal(all({ missions: { daily: [complete("d", 0)], weekly: [pending("w", 0)], ready: 0 } }), false);
  assert.equal(all({ daily: [], weekly: [] }), false);
  assert.equal(all({ daily: [complete("d", 0)] }), false);
  assert.equal(all({ daily: [{ done: false, claimed: true }], weekly: [complete("w", 0)] }), false);
});

test("missões: usa /claim atualizado, não resgata missão já marcada e aguarda o reset diário", async () => {
  const w = load(["missions.js"]);
  const state = { autoMissions: false };
  const reset = Date.now() + 3600000;

  const sent = [];
  const ctx = {
    getState: () => state,
    setState: (p) => Object.assign(state, p),
    isEpochCurrent: () => true,
    checkUnauthorizedResult: () => false,
    logInfo: () => {},
    logError: () => {},

    postAndWait: async (type, _result, extra) => {
      sent.push([type, clone(extra.payload)]);
      return {
        ok: true,
        body: { missions: { daily: [complete("d", 0), complete("d", 1)], weekly: [complete("w", 0)] } }
      };
    }
  };
  await w.RiftStreamMissions.runAutoMissions(
    {
      dailyResetsAt: new Date(reset).toISOString(),
      daily: [pending("d", 0), pending("d", 1)],
      weekly: [complete("w", 0)]
    },
    0,
    ctx,
    {}
  );
  assert.deepEqual(sent, [["RIFTSTREAM_MISSIONS_CLAIM", { period: "d", slot: 0 }]]);
  assert.equal(state.missionsResumeAt, reset);
});

test("missões: resposta incompleta exige GET antes de outro POST", async () => {
  const w = load(["missions.js"]);
  const state = { autoMissions: false };
  const reset = Date.now() + 3600000;
  const sent = [];
  const ctx = {
    getState: () => state,
    setState: (p) => Object.assign(state, p),
    isEpochCurrent: () => true,
    checkUnauthorizedResult: () => false,
    logInfo: () => {},
    logError: () => {},

    postAndWait: async (type) => {
      sent.push(type);
      return type.endsWith("CLAIM")
        ? { ok: true, body: { message: "ok" } }
        : { ok: true, body: { daily: [complete("d", 0)], weekly: [complete("w", 0)] } };
    }
  };
  await w.RiftStreamMissions.runAutoMissions(
    { dailyResetsAt: new Date(reset).toISOString(), daily: [pending("d", 0)], weekly: [complete("w", 0)] },
    0,
    ctx,
    {}
  );
  assert.deepEqual(sent, ["RIFTSTREAM_MISSIONS_CLAIM", "RIFTSTREAM_MISSIONS_FETCH"]);
  assert.equal(state.missionsResumeAt, reset);
});

/** Cria estado de teste e captura mensagens da bridge. */
function setupState() {
  const sent = [];
  const w = load(["constants.js", "helpers-core.js", "helpers-scrolls.js", ...stateScripts], {
    window: {
      RiftStreamStorage: {
        get: async () => ({
          masterEnabled: true,
          autoFuse: true,
          maxFuseRarity: 3,
          fuseSlotsEnabled: { armor: true }
        })
      },
      postMessage: (m) => sent.push(m)
    }
  });
  return { ...w.RiftStreamContentState, sent };
}
const snapshot = (items) => ({ gold: 100, statCosts: { str: 20 }, items });
const items = ["a", "b", "c"].map((id) => ({ id, slot: "armor", rarity: 0 }));
const tick = () => new Promise(setImmediate);
test("fuse: resposta completa é aplicada antes da próxima request; IDs removidos não são enviados", async () => {
  const s = setupState();
  s.state.autoFuse = true;
  s.state.fuseSlotsEnabled = { armor: true };
  assert.equal(s.acceptSnapshot(snapshot(items), 0, 1, 0), true);
  const extra = { slot: "armor", rarity: 0, payload: { itemIds: ["a", "b", "c"], scrollItemId: null } };
  const run = s.botCtx.postAndWait("RIFTSTREAM_TRIGGER_FUSE", "RIFTSTREAM_FUSE_RESULT", extra, 10000, 0);
  await tick();
  const request = s.sent[0];
  assert.equal(request.snapshotRevision, 0);
  s.resolvePendingMessage({
    type: "RIFTSTREAM_FUSE_RESULT",
    requestId: request.requestId,
    epoch: 0,
    status: 200,
    ok: true,
    seq: 2,
    revision: 1,
    body: { character: snapshot([]) }
  });
  assert.equal((await run).ok, true);
  assert.equal(s.state.lastCharacterSnapshot.items.length, 0);
  const rejected = await s.botCtx.postAndWait(
    "RIFTSTREAM_TRIGGER_FUSE",
    "RIFTSTREAM_FUSE_RESULT",
    extra,
    10000,
    0
  );
  assert.equal(rejected.aborted, true);
  assert.equal(s.sent.length, 1);
  assert.equal(s.acceptSnapshot(snapshot(items), 0, 1, 0), false);
});

test("switch cancela fila, ignora snapshots antigos e exige conclusão da troca", async () => {
  const s = setupState();
  s.state.autoFuse = true;
  s.state.fuseSlotsEnabled = { armor: true };
  s.acceptSnapshot(snapshot(items), 0, 1, 0);
  const run = s.botCtx.postAndWait(
    "RIFTSTREAM_TRIGGER_FUSE",
    "RIFTSTREAM_FUSE_RESULT",
    { slot: "armor", rarity: 0, payload: { itemIds: ["a", "b", "c"] } },
    10000,
    0
  );
  await tick();
  s.handleCharacterSwitchDetected({ epoch: 1 });
  assert.equal((await run).aborted, true);
  assert.equal(s.acceptSnapshot(snapshot(items), 0, 3, 1), false);
  assert.equal(s.acceptSnapshot(snapshot(items), 1, 3, 1), false);
  s.finishCharacterSwitch(1);
  assert.equal(s.acceptSnapshot(snapshot([]), 1, 4, 1), true);
});

test("Item não encontrado: quarentena impede repetição mesmo se GET ainda listar os IDs", async () => {
  const s = setupState();
  s.state.autoFuse = true;
  s.state.fuseSlotsEnabled = { armor: true };
  s.acceptSnapshot(snapshot(items), 0, 1, 0);
  const extra = { slot: "armor", rarity: 0, payload: { itemIds: ["a", "b", "c"] } };
  const run = s.botCtx.postAndWait("RIFTSTREAM_TRIGGER_FUSE", "RIFTSTREAM_FUSE_RESULT", extra, 10000, 0);
  await tick();
  const req = s.sent[0];
  s.resolvePendingMessage({
    type: "RIFTSTREAM_FUSE_RESULT",
    requestId: req.requestId,
    epoch: 0,
    status: 404,
    ok: false,
    body: { message: "Item não encontrado." }
  });
  await run;
  assert.equal(s.state.lastCharacterSnapshot, null);
  s.acceptSnapshot(snapshot(items), 0, 2, 1);
  assert.equal(s.botCtx.isItemUnavailable("a"), true);
  assert.equal(
    (await s.botCtx.postAndWait("RIFTSTREAM_TRIGGER_FUSE", "RIFTSTREAM_FUSE_RESULT", extra, 10000, 0))
      .aborted,
    true
  );
});

/** Resposta Fetch simulada para a API do jogo. */
function response(body, status = 200) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(body),
    clone() {
      return response(body, status);
    }
  };
}
/** Executa page-hook com transporte simulado, registrando chamadas e mensagens. */
function setupHook(fetcher, document = {}) {
  const sent = [],
    calls = [],
    listeners = {};
  class XHR {
    open() {}
    send() {}
    setRequestHeader() {}
  }
  const w = load(["routes.js", "page-hook.js"], {
    document,
    XMLHttpRequest: XHR,
    window: {
      postMessage: (m) => sent.push(m),
      addEventListener: (type, fn) => {
        listeners[type] = fn;
      },
      fetch: async (url, init) => {
        calls.push([url, init]);
        return fetcher(url, init);
      }
    }
  });
  const send = (msg) => listeners.message({ source: w, origin: w.location.origin, data: msg });
  return { w, sent, calls, send };
}

test("hook: GET de personagem iniciado antes do switch não é rotulado com época nova", async () => {
  let finishOld;
  const old = new Promise((resolve) => {
    finishOld = resolve;
  });
  const h = setupHook((url) => (url.endsWith("/switch") ? response(snapshot([])) : old));
  const before = h.w.fetch(api + "/me/character", { headers: { Authorization: "Bearer fake" } });
  await h.w.fetch(api + "/me/character/switch", { method: "POST" });
  finishOld(response(snapshot(items)));
  await before;
  const snapshots = h.sent.filter((m) => m.type === "RIFTSTREAM_CHARACTER_FETCHED");
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0].epoch, 1);
  assert.equal(snapshots[0].payload.items.length, 0);
});

test("hook: fusão de gema usa o endpoint existente, fromTier correto e não usa token de terceiros", async () => {
  const h = setupHook(() => response(snapshot([])));
  await h.w.fetch(api + "/me/character", { headers: { Authorization: "Bearer token-oficial-simulado" } });
  await h.w.fetch("https://example.test/", { headers: { Authorization: "Bearer token-terceiro-simulado" } });
  h.send({
    type: "RIFTSTREAM_GEM_SUPREME_EXECUTE",
    requestId: "req",
    epoch: 0,
    payload: { type: "ruby", fromTier: 5, scrollItemId: null }
  });
  await tick();
  const [url, init] = h.calls.at(-1);
  assert.equal(url, api + "/me/gems/supreme");
  assert.equal(init.method, "POST");
  assert.deepEqual(JSON.parse(init.body), { type: "ruby", fromTier: 5, scrollItemId: null });
  assert.equal(init.headers.Authorization, "Bearer token-oficial-simulado");
  assert.equal(h.sent.at(-1).type, "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT");
  assert.equal(h.sent.at(-1).status, 200);
});

test("enhance: resposta completa substitui saldo e doadores sem novo GET", async () => {
  const s = setupState();
  s.state.autoEnhance = true;
  s.state.enhanceSlotsEnabled = { armor: true };
  const target = { id: "target", slot: "armor", equipped: true };
  s.acceptSnapshot(snapshot([target, ...items]), 0, 1, 0);
  const run = s.botCtx.postAndWait(
    "RIFTSTREAM_ENHANCE_EXECUTE",
    "RIFTSTREAM_ENHANCE_EXECUTE_RESULT",
    { payload: { targetId: "target", donorIds: ["a"] } },
    10000,
    0
  );
  await tick();
  const req = s.sent[0];
  const updated = { ...snapshot([target, items[1], items[2]]), gold: 23 };
  s.resolvePendingMessage({
    type: "RIFTSTREAM_ENHANCE_EXECUTE_RESULT",
    requestId: req.requestId,
    epoch: 0,
    status: 200,
    ok: true,
    body: updated,
    seq: 2,
    revision: 1
  });
  assert.equal((await run).ok, true);
  assert.equal(s.state.lastCharacterSnapshot.gold, 23);
  assert.equal(
    s.state.lastCharacterSnapshot.items.some((i) => i.id === "a"),
    false
  );
  assert.equal(s.sent.length, 1);
});

test("supreme: nova quantidade e saldo vêm da resposta, impedindo nova combinação insuficiente", async () => {
  const sent = [];
  const w = load(["constants.js", "helpers-core.js", "helpers-scrolls.js", "gems-high.js", ...stateScripts], {
    window: { postMessage: (m) => sent.push(m) }
  });
  const s = w.RiftStreamContentState;
  s.state.autoSupremeGems = true;
  s.state.supremeGemsEnabled = { ruby: true };
  s.acceptSnapshot(
    { ...snapshot([]), gems: [{ type: "ruby", tier: 4, count: 4, combineCost: 30 }] },
    0,
    1,
    0
  );
  const extra = { payload: { type: "ruby", fromTier: 0, scrollItemId: null } };
  const run = s.botCtx.postAndWait(
    "RIFTSTREAM_GEM_SUPREME_EXECUTE",
    "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT",
    extra,
    10000,
    0
  );
  await tick();
  s.resolvePendingMessage({
    type: "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT",
    requestId: sent[0].requestId,
    epoch: 0,
    status: 200,
    ok: true,
    seq: 2,
    revision: 1,
    body: { character: { ...snapshot([]), gold: 70, gems: [{ type: "ruby", tier: 5, count: 1 }] } }
  });
  assert.equal((await run).ok, true);
  assert.equal(s.state.lastCharacterSnapshot.gold, 70);
  assert.equal(
    (
      await s.botCtx.postAndWait(
        "RIFTSTREAM_GEM_SUPREME_EXECUTE",
        "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT",
        extra,
        10000,
        0
      )
    ).aborted,
    true
  );
  assert.equal(sent.length, 1);
});

test("hook: não envia fusão de gemas durante switch nem reutiliza GET de missões da época antiga", async () => {
  let finishSwitch, finishMissions;
  const switching = new Promise((resolve) => {
      finishSwitch = resolve;
    }),
    missions = new Promise((resolve) => {
      finishMissions = resolve;
    });
  const h = setupHook((url) =>
    url.endsWith("/switch") ? switching : url.endsWith("/missions") ? missions : response(snapshot([]))
  );
  const old = h.w.fetch(api + "/missions", { headers: { Authorization: "Bearer fake" } });
  const swap = h.w.fetch(api + "/me/character/switch", { method: "POST" });
  const n = h.calls.length;
  h.send({
    type: "RIFTSTREAM_GEM_SUPREME_EXECUTE",
    requestId: "x",
    epoch: 1,
    payload: { type: "ruby", fromTier: 5, scrollItemId: null }
  });
  await tick();
  assert.equal(h.calls.length, n);
  finishSwitch(response(snapshot([])));
  await swap;
  finishMissions(response({ daily: [], weekly: [] }));
  await old;
  assert.equal(
    h.sent.some((m) => m.type === "RIFTSTREAM_MISSIONS_FETCHED"),
    false
  );
});

test("remoção experimental: comando antigo é rejeitado pelo estado e pelo hook, sem request", async () => {
  const s = setupState();
  s.acceptSnapshot(snapshot(items), 0, 1, 0);
  const result = await s.botCtx.postAndWait(
    "RIFTSTREAM_UNSOCKET_EXECUTE",
    "RIFTSTREAM_UNSOCKET_EXECUTE_RESULT",
    { payload: { itemId: "a", index: 0 } },
    10000,
    0
  );
  assert.equal(result.aborted, true);
  assert.equal(s.sent.length, 0);
  const h = setupHook(() => response(snapshot([])));
  await h.w.fetch(api + "/me/character", { headers: { Authorization: "Bearer fake" } });
  const n = h.calls.length;
  h.send({
    type: "RIFTSTREAM_UNSOCKET_EXECUTE",
    requestId: "removed",
    epoch: 0,
    payload: { itemId: "a", index: 0 }
  });
  await tick();
  assert.equal(h.calls.length, n);
  const html = fs.readFileSync(path.join(root, "settings.html"), "utf8");
  assert.doesNotMatch(html, /unsocket|Remover gema/i);
});

test("pergaminhos de estágio alto são independentes e respeitam não usar mesmo com override global", () => {
  const w = load(["constants.js", "helpers-core.js", "helpers-scrolls.js"]);
  const state = {
    useSupremeGemLuckScroll: true,
    usePrismaticGemLuckScroll: false,
    gemScrollMap: { supreme: "normal_10", prismatic: "supreme_25" }
  };
  const get = (t) => w.RiftStreamHelpersScrolls.getAllowedScrollForHighGem(t, { getState: () => state });
  assert.equal(get(0), "normal_10");
  assert.equal(get(5), "none");
  state.usePrismaticGemLuckScroll = true;
  assert.equal(get(5), "supreme_25");
  state.allowAnyScrollEverywhere = true;
  assert.equal(get(0), "any");
  state.gemScrollMap.supreme = "none";
  assert.equal(get(0), "none");
  assert.equal(get(3), "none");
});

/** Contexto simulado de um ciclo alto, atualizando o snapshot após cada combinação. */
function setupGemLoop(options = {}) {
  const w = load(["constants.js", "helpers-core.js", "helpers-scrolls.js", "gems-high.js"]);
  const state = {
    ...w.RiftStreamHelpersCore.normalizeSettings(),
    supremeGemRoundRobinIndex: 0,
    prismaticGemRoundRobinIndex: 0,
    lastCharacterSnapshot: {
      ...snapshot([]),
      gems: [
        { type: "ruby", tier: 4, count: 4 },
        { type: "ruby", tier: 5, count: 3 },
        { type: "topaz", tier: 4, count: 4 },
        { type: "topaz", tier: 5, count: 4 }
      ]
    },
    ...options
  };
  const calls = [],
    locks = {};
  const ctx = {
    getState: () => state,
    setState: (p) => Object.assign(state, p),
    isEpochCurrent: () => true,
    isItemUnavailable: () => false,
    markItemsInflight: () => {},
    releaseItemsInflight: () => {},
    checkUnauthorizedResult: () => false,
    logInfo: () => {},
    logError: () => {},
    postAndWait: async (_type, _result, extra) => {
      const p = clone(extra.payload);
      calls.push(p);
      const gems = state.lastCharacterSnapshot.gems;
      const source = p.fromTier === 0 ? 4 : 5;
      gems.find((g) => g.type === p.type && g.tier === source).count -= 4;
      const target = gems.find((g) => g.type === p.type && g.tier === source + 1);
      if (target) target.count++;
      else gems.push({ type: p.type, tier: source + 1, count: 1 });
      return { ok: true, status: 200, body: { success: true, character: state.lastCharacterSnapshot } };
    }
  };
  return { state, calls, locks, ctx, ...w.RiftStreamGemsHigh };
}
test("somente Supremas: consome perfeitas e nunca Supremas, mesmo havendo 4 disponíveis", async () => {
  const s = setupGemLoop({ autoSupremeGems: true, supremeGemsEnabled: { ruby: true, topaz: true } });
  await s.runSupremeGemsLoop(0, s.ctx, s.locks);
  await s.runPrismaticGemsLoop(0, s.ctx, s.locks);
  assert.equal(s.calls.length, 2);
  assert.ok(s.calls.every((p) => p.fromTier === 0));
  assert.equal(s.state.lastCharacterSnapshot.gems.find((g) => g.type === "ruby" && g.tier === 5).count, 4);
  assert.equal(s.state.prismaticGemRoundRobinIndex, 0);
});
test("somente Prismáticas: não consome perfeitas e respeita filtro próprio", async () => {
  const s = setupGemLoop({ autoPrismaticGems: true, prismaticGemsEnabled: { topaz: true } });
  await s.runSupremeGemsLoop(0, s.ctx, s.locks);
  await s.runPrismaticGemsLoop(0, s.ctx, s.locks);
  assert.deepEqual(s.calls, [{ type: "topaz", scrollItemId: null, fromTier: 5 }]);
  assert.equal(s.state.lastCharacterSnapshot.gems.find((g) => g.type === "topaz" && g.tier === 4).count, 4);
});
test("ambos os estágios: filtros diferentes e reutilização de Suprema criada agora", async () => {
  const s = setupGemLoop({
    autoSupremeGems: true,
    autoPrismaticGems: true,
    supremeGemsEnabled: { ruby: true },
    prismaticGemsEnabled: { ruby: true, topaz: true }
  });
  await s.runSupremeGemsLoop(0, s.ctx, s.locks);
  await s.runPrismaticGemsLoop(0, s.ctx, s.locks);
  assert.deepEqual(
    s.calls.map((p) => [p.type, p.fromTier]),
    [
      ["ruby", 0],
      ["topaz", 5],
      ["ruby", 5]
    ]
  );
});
test("fila: desativação/filtro de um estágio protege requisição preparada, sem bloquear outro estágio", async () => {
  const sent = [];
  const w = load(["constants.js", "helpers-core.js", "helpers-scrolls.js", "gems-high.js", ...stateScripts], {
    window: { postMessage: (m) => sent.push(m) }
  });
  const s = w.RiftStreamContentState;
  s.state.autoSupremeGems = true;
  s.state.supremeGemsEnabled = { ruby: true };
  s.state.autoPrismaticGems = true;
  s.acceptSnapshot(
    {
      ...snapshot([]),
      gems: [
        { type: "ruby", tier: 4, count: 4 },
        { type: "ruby", tier: 5, count: 4 }
      ]
    },
    0,
    1,
    0
  );
  const send = (fromTier) =>
    s.botCtx.postAndWait(
      "RIFTSTREAM_GEM_SUPREME_EXECUTE",
      "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT",
      { payload: { type: "ruby", fromTier, scrollItemId: null } },
      10000,
      0
    );
  const pending = send(0);
  s.state.autoSupremeGems = false;
  assert.equal((await pending).aborted, true);
  assert.equal(sent.length, 0);
  s.state.prismaticGemsEnabled = { topaz: true };
  assert.equal((await send(5)).aborted, true);
  s.state.prismaticGemsEnabled = { ruby: true };
  const allowed = send(5);
  await tick();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.fromTier, 5);
  s.resolvePendingMessage({
    type: "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT",
    requestId: sent[0].requestId,
    epoch: 0,
    status: 200,
    ok: true,
    seq: 2,
    revision: 1,
    body: snapshot([])
  });
  assert.equal((await allowed).ok, true);
});
test("configuração: controles independentes de ambos os estágios, cinco pedras por estágio e constants antes do script", () => {
  const html = fs.readFileSync(path.join(root, "settings.html"), "utf8");
  for (const id of [
    "autoSupremeGemToggle",
    "autoPrismaticGemToggle",
    "useSupremeGemLuckScrollToggle",
    "usePrismaticGemLuckScrollToggle"
  ]) {
    assert.equal((html.match(new RegExp('id="' + id + '"', "g")) || []).length, 1);
  }
  for (const stage of ["supreme", "prismatic"])
    assert.equal((html.match(new RegExp('data-gem-stage="' + stage + '"', "g")) || []).length, 5);
  assert.ok(
    html.indexOf('src="constants.js"') >= 0 &&
      html.indexOf('src="constants.js"') < html.indexOf('src="settings.js"')
  );
});

test("configuração: restaura preferências independentes e persiste apenas a opção do estágio alterado", async () => {
  const html = fs.readFileSync(path.join(root, "settings.html"), "utf8");
  const nodes = Array.from(html.matchAll(/<(input|select|span|div)\b([^>]+)>/g), (m) => {
    const attrs = Object.fromEntries(Array.from(m[2].matchAll(/([\w-]+)="([^"]*)"/g), (a) => [a[1], a[2]]));
    const dataset = {};
    for (const [k, v] of Object.entries(attrs))
      if (k.startsWith("data-")) dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
    const events = {};
    return {
      id: attrs.id,
      replaceChildren(...items) {
        this.options = items;
      },
      dataset,
      checked: false,
      value: attrs.value || "",
      events,
      addEventListener: (type, fn) => (events[type] = fn)
    };
  });
  const find = (id) => nodes.find((n) => n.id === id);
  const stored = {
    autoSupremeGems: true,
    autoPrismaticGems: true,
    supremeGemsEnabled: { ruby: true },
    prismaticGemsEnabled: { ruby: true }
  };
  const writes = [];
  const chrome = {
    runtime: {},
    storage: {
      local: {
        get: (defaults, cb) => cb({ ...defaults, ...stored }),
        set: (patch, cb) => {
          writes.push(clone(patch));
          Object.assign(stored, patch);
          cb();
        }
      },
      onChanged: { addListener: () => {} }
    }
  };
  const document = {
    getElementById: find,
    documentElement: { style: { setProperty: () => {} } },
    body: { style: {} },
    querySelectorAll: (sel) => {
      const attr = sel.match(/\[data-([\w-]+)(?:="([^"]+)")?\]/);
      if (!attr) return [];
      const key = attr[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return nodes.filter((n) => key in n.dataset && (!attr[2] || n.dataset[key] === attr[2]));
    }
  };
  chrome.runtime.sendMessage = async ({ patch }) => {
    chrome.storage.local.set(patch, () => {});
    return { ok: true };
  };
  load(["constants.js", "helpers-core.js", "storage.js", "settings.js"], {
    chrome,
    document,
    Option: class {
      constructor(label, value) {
        this.label = label;
        this.value = value;
      }
    }
  });
  await tick();
  assert.equal(find("autoSupremeGemToggle").checked, true);
  assert.equal(find("autoPrismaticGemToggle").checked, true);
  const picks = nodes.filter((n) => n.dataset.itemScrollRarity || n.dataset.gemScrollStage);
  assert.equal(picks.length, 7);
  for (const pick of picks)
    assert.deepEqual(
      pick.options.map((o) => o.value),
      ["any", "normal_10", "great_20", "supreme_25", "none"]
    );
  const supreme = find("autoSupremeGemToggle");
  supreme.checked = false;
  supreme.events.change({ target: supreme });
  await tick();
  assert.deepEqual(writes.at(-1), { autoSupremeGems: false });
  const topaz = nodes.find((n) => n.dataset.gemStage === "prismatic" && n.dataset.gem === "topaz");
  topaz.checked = true;
  topaz.events.change({ target: topaz });
  await tick();
  assert.deepEqual(writes.at(-1), {
    prismaticGemsEnabled: { topaz: true, sapphire: false, ruby: true, emerald: false, amethyst: false }
  });
  assert.equal(find("autoPrismaticGemToggle").checked, true);
});
test("protege gemas, sigilos e reconhece perda com resposta válida", () => {
  const h = load(["constants.js", "helpers-core.js"]).RiftStreamHelpersCore;
  for (const patch of [{ gems: [{}] }, { passive: "sigil" }, { favorite: true }])
    assert.equal(h.safeDonor({ ...items[0], ...patch }), false);
  assert.equal(h.outcome({ success: false }), "perda");
  assert.equal(h.outcome({}), "indeterminado");
});
test("planejamento de custo, streak e filtro por reserva", () => {
  const p = load(["constants.js", "planner.js"]).RiftPlan;
  assert.equal(p.cost(Array(4).fill({ itemLevel: 130 }), 8), 10336);
  assert.equal(p.cost([{}], 8), Infinity);
  assert.equal(
    p
      .chance({ fuseCelestialChance: 0.2 }, { items: [{ target: 8, slot: "ring", fails: 10 }] }, 8, "ring")
      .toFixed(2),
    "0.30"
  );
  const s = {
    options: { tier: 2, ruby: true, reserve: 10 },
    lastCharacterSnapshot: { gold: 30, gems: [{ type: "ruby", tier: 2, count: 3, combineCost: 21 }] }
  };
  assert.equal(p.low(s), undefined);
  s.options.reserve = 9;
  assert.equal(p.low(s).type, "ruby");
});
test("presets preservam IDs e falham fechados. Criação respeita fragmentos e Evento", () => {
  const w = load(["constants.js", "helpers-core.js", "helpers-scrolls.js", ...stateScripts, "workshop.js"]);
  const h = w.RiftWorkshop;
  assert.deepEqual(
    [...h.protectedIds({ slots: [{ saved: true, items: [{ item: { id: "abc" } }, { missing: true }] }] })],
    ["abc"]
  );
  assert.throws(() => h.protectedIds({ slots: [{ saved: true }] }));
  assert.equal(h.blocked("item"), true);
  const a = {
    enabled: true,
    maxRarity: 6,
    fragNeed: 3,
    fragments: [
      { rarity: 4, count: 3 },
      { rarity: 5, count: 5 }
    ]
  };
  assert.equal(h.canCraft(a, 4), true);
  assert.equal(h.canCraft(a, 5), false);
  assert.equal(h.canCraft(a, 3), false);
});
test("painel consulta personagem, exclui preset da venda, compara e recicla só item livre", async () => {
  let handler,
    seq = 0;
  const ch = {
    ...snapshot([
      { ...items[0], name: "A" },
      { ...items[1], name: "B" }
    ]),
    cls: "warrior"
  };
  const calls = [];
  const runtime = {
    id: "extension",
    onMessage: {
      addListener: (fn) => {
        handler = fn;
      }
    }
  };
  const postMessage = (msg) => {
    calls.push(msg);
    const body = {
      RIFTSTREAM_REFRESH: ch,
      RIFTSTREAM_PRESETS: { slots: [{ saved: true, items: [{ item: ch.items[0] }] }] },
      RIFTSTREAM_ALCHEMY: { enabled: true, level: 1, maxLevel: 5, fragments: [], fragNeed: 4 },
      RIFTSTREAM_COMPARE: { power: 50, newPower: 65 },
      RIFTSTREAM_RECYCLE_EXECUTE: { character: snapshot([]) }
    }[msg.type];
    setImmediate(() =>
      w.RiftStreamContentState.resolvePendingMessage({
        ...msg,
        type: msg.type + "_RESULT",
        seq: ++seq,
        status: 200,
        ok: true,
        revision: 1,
        body
      })
    );
  };
  const w = load(
    ["constants.js", "helpers-core.js", "helpers-scrolls.js", "planner.js", ...stateScripts, "workshop.js"],
    { chrome: { runtime }, window: { postMessage } }
  );
  const ask = (action, params = {}) =>
    new Promise((reply) => {
      handler({ action, channel: "workshop", ...params }, { id: runtime.id }, reply);
    });
  const panel = await ask("refresh");
  assert.equal(panel.protected, 1);
  assert.equal(panel.items[0].protected, true);
  const opts = { epoch: 0, seq: panel.seq, id: "a" };
  assert.match((await ask("compare", opts)).text, /Δ 15/);
  assert.ok((await ask("sell", opts)).error);
  assert.ok(!calls.some((m) => m.type === "RIFTSTREAM_SELL_EXECUTE"));
  w.RiftStreamContentState.state.options = { recycle: true, recycle_armor: true };
  await w.RiftWorkshop.automate();
  assert.equal(calls.at(-1).type, "RIFTSTREAM_RECYCLE_EXECUTE");
  assert.deepEqual(clone(calls.at(-1).payload), { itemIds: ["b"] });
});
test("lote configurado de 30 preserva itens com gemas", () => {
  const w = load(["constants.js", "helpers-core.js", "helpers-scrolls.js", "enhance.js"]);
  const pool = Array.from({ length: 35 }, (_, i) => ({
    id: String(i),
    slot: "ring",
    rarity: 0,
    gems: i === 0 ? [{}] : []
  }));
  const result = w.RiftStreamEnhance.pickAvailableConsumedItems(
    pool,
    { id: "dest", slot: "ring" },
    new Set(),
    0,
    { isItemUnavailable: () => false, getState: () => ({ options: { batch: 30 } }) }
  );
  assert.equal(result.length, 30);
  assert.equal(result[0].id, "1");
});

test("popup sem storage.session só liga, desliga e abre configurações sem alterar os filtros", async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json")));
  assert.equal(manifest.options_ui.open_in_tab, true);
  const html = fs.readFileSync(path.join(root, manifest.action.default_popup), "utf8");
  assert.equal((html.match(/<(?:input|button|a|select)\b/g) || []).length, 3);
  assert.match(html, /id="updateNotice" hidden/);
  const ui = {
    master: {},
    status: {},
    error: {},
    settings: {},
    popupVersion: {},
    uptime: {},
    automationCount: {},
    updateNotice: {}
  };
  const stored = { autoFuse: true };
  let opened = false;
  const chrome = {
    runtime: {
      getManifest: () => manifest,
      openOptionsPage: async () => {
        opened = true;
      }
    },
    storage: {
      onChanged: { addListener() {} },
      local: {
        get: async () => stored,
        set: async (patch) => Object.assign(stored, patch)
      }
    }
  };
  load(["constants.js", "updates.js", "popup.js"], {
    chrome,
    setInterval() {},
    document: { getElementById: (id) => ui[id] },
    window: { close() {} }
  });
  await tick();
  assert.equal(ui.master.checked, false);
  assert.equal(ui.automationCount.textContent, "1");
  assert.equal(ui.popupVersion.textContent, "v" + (manifest.version_name || manifest.version));
  for (const enabled of [true, false]) {
    ui.master.checked = enabled;
    await ui.master.onchange();
    assert.deepEqual(stored, { masterEnabled: enabled, autoFuse: true });
  }
  await ui.settings.onclick();
  assert.ok(opened);
});
test("pausa cancela fila, conserva filtros e exige novo inventário", async () => {
  const s = setupState();
  s.state.autoFuse = true;
  s.state.fuseSlotsEnabled = { armor: true };
  s.acceptSnapshot(snapshot(items), 0, 1, 0);
  const send = () =>
    s.botCtx.postAndWait(
      "RIFTSTREAM_TRIGGER_FUSE",
      "RIFTSTREAM_FUSE_RESULT",
      { slot: "armor", rarity: 0, payload: { itemIds: ["a", "b", "c"] } },
      10000,
      0
    );
  const pending = send();
  await tick();
  const queued = send();
  s.setMaster(false);
  assert.ok((await pending).aborted);
  assert.ok((await queued).aborted);
  assert.equal(s.acceptSnapshot(snapshot(items), 0, 2, 0), false);
  assert.equal(s.state.autoFuse, true);
  s.setMaster(true);
  assert.ok((await send()).aborted);
  assert.equal(s.sent.length, 1);
  assert.equal(s.acceptSnapshot(snapshot(items), 0, 3, 1), true);
});
test("sem interceptação do socket nem rota de venda, mesmo com comando legado", async () => {
  const hook = fs.readFileSync(path.join(root, "page-hook.js"), "utf8");
  assert.doesNotMatch(hook, /WebSocket|\/ws\/character|sell-selected|SELL_EXECUTE/);
  const h = setupHook(() => response(snapshot([])));
  await h.w.fetch(api + "/me/character", { headers: { Authorization: "Bearer mock" } });
  h.send({ type: "RIFTSTREAM_SELL_EXECUTE", requestId: "old", epoch: 0, payload: { itemIds: ["a"] } });
  await tick();
  assert.equal(h.calls.length, 1);
});
test("painel em aba de extensão envia atualização para a aba do jogo", async () => {
  const nodes = {
    refresh: { dataset: { work: "refresh" } },
    gameTab: {
      value: "",
      replaceChildren(o) {
        this.value = String(o.id);
      }
    },
    workStatus: {}
  };
  let target;
  const chrome = {
    tabs: {
      query: async (q) => {
        assert.equal(q.url, "https://riftstream.com.br/*");
        return [{ id: 23, title: "Rift" }];
      },
      sendMessage: async (id, msg) => {
        if (msg.action === "ping") return { ready: true, enabled: true };
        target = id;
        return { error: "simulado" };
      }
    }
  };
  const panel = load(["game-connection.js", "inventory-view.js", "dashboard.js"], {
    chrome,
    Option: class {
      constructor(_label, id) {
        this.id = id;
      }
    },
    document: {
      getElementById: (id) => nodes[id] || { selectedOptions: [] },
      querySelectorAll: () => [nodes.refresh]
    }
  });
  nodes.gameTab.value = "23";
  await panel.RiftDashboard.refresh({ id: 23 }, true);
  assert.equal(target, 23);
});
test("rejeição de elmo celestial não pausa armadura nem consome Celestiais", () => {
  const w = load(["constants.js", "helpers-core.js", "helpers-scrolls.js", "fusion.js"]);
  const list = ["helmet", "armor"].flatMap((slot) =>
    Array.from({ length: 4 }, (_, i) => ({ id: slot + i, slot, rarity: 7 }))
  );
  const ctx = {
    getState: () => ({ maxFuseRarity: 8, fuseSlotsEnabled: { helmet: true, armor: true } }),
    isItemUnavailable: () => false,
    markItemsInflight() {}
  };
  const f = w.RiftStreamFusion;
  assert.equal(f.buildFusionBatches(list, ctx).length, 2);
  f.noteRejection({ slot: "helmet", rarity: 7 }, 400);
  assert.deepEqual(
    Array.from(f.buildFusionBatches(list, ctx), (b) => b.slot),
    ["armor"]
  );
});

test("telemetria do hook registra uma vez por envio e ignora bloqueios locais", async () => {
  const h = setupHook((url) =>
    url.endsWith("/supreme")
      ? response({ success: false })
      : response({ message: "Item não encontrado." }, 400)
  );
  const send = () =>
    h.send({
      type: "RIFTSTREAM_GEM_SUPREME_EXECUTE",
      requestId: "mock",
      epoch: 0,
      payload: { type: "ruby", fromTier: 5 }
    });
  const history = () => h.sent.filter((m) => m.type === "RIFTSTREAM_CALL_RECORDED").map((m) => m.event);
  send();
  await tick();
  assert.equal(history().length, 0);
  await h.w.fetch(api + "/me/character", { headers: { Authorization: "Bearer mock" } });
  send();
  await tick();
  assert.equal(history().length, 1);
  assert.equal(history()[0].op, "PRISMATIC");
  assert.equal(history()[0].lost, true);
  h.send({ type: "RIFTSTREAM_POLL_CHARACTER", requestId: "read", epoch: 0 });
  await tick();
  assert.equal(history().length, 2);
  assert.equal(history()[1].status, 400);
  assert.equal(history()[1].reason, "missing");
  assert.doesNotMatch(JSON.stringify(history()), /Bearer|mock|ruby/);
});

for (const mode of ["transitório", "sem receptor", "descartada", "cancelado", "escrita"]) {
  test("comunicação do painel · " + mode, async () => {
    const game = {
      id: 23,
      url: "https://riftstream.com.br/",
      status: "complete",
      discarded: mode === "descartada"
    };
    const nodes = {
      refresh: { dataset: { work: "refresh" } },
      craft: { dataset: { work: "craft" } },
      gameTab: {
        replaceChildren(o) {
          this.value = String(o.id);
        }
      },
      workStatus: {},
      tools: {},
      report: {}
    };
    let reloads = 0,
      pings = 0,
      reads = 0,
      writes = 0,
      confirmations = 0;
    const tabs = {
      query: async () => [game],
      get: async () => game,
      reload: async () => {
        reloads++;
        game.discarded = false;
      },
      sendMessage: async (id, msg) => {
        assert.equal(id, 23);
        if (msg.action === "ping") {
          pings++;
          if (
            !reloads &&
            (["sem receptor", "cancelado"].includes(mode) || (mode === "transitório" && pings === 1))
          )
            throw Error("Could not establish connection. Receiving end does not exist");
          return { ready: true, enabled: true };
        }
        if (msg.action === "craft") {
          writes++;
          throw Error("disconnected");
        }
        reads++;
        return { items: [], metrics: {}, text: "ok" };
      }
    };
    const panel = load(["game-connection.js", "inventory-view.js", "dashboard.js"], {
      chrome: { tabs },
      Option: class {
        constructor(_label, id) {
          this.id = id;
        }
      },
      confirm: () => {
        confirmations++;
        return mode !== "cancelado";
      },
      setTimeout: (fn, ms) => (ms < 1500 ? setImmediate(fn) : 1),
      document: {
        getElementById: (id) => (nodes[id] ??= { selectedOptions: [], replaceChildren() {} }),
        querySelectorAll: () => [nodes.refresh, nodes.craft]
      }
    });
    nodes.gameTab.value = "23";
    await panel.RiftDashboard.refresh(game, true);
    assert.equal(reads, mode === "cancelado" ? 0 : 1);
    assert.equal(reloads, ["sem receptor", "descartada"].includes(mode) ? 1 : 0);
    assert.equal(confirmations, ["sem receptor", "cancelado"].includes(mode) ? 1 : 0);
    if (mode === "cancelado") assert.match(nodes.workStatus.textContent, /recarregue/);
    else assert.equal(nodes.workStatus.textContent, "ok");
    if (mode === "escrita") {
      await nodes.craft.onclick();
      assert.equal(writes, 1);
      assert.match(nodes.workStatus.textContent, /Confira o inventário/);
    }
  });
}

test("histórico reenvia só o evento com a mesma chave após falha do serviço", async () => {
  const sent = [];
  let receive;
  const runtime = {
    id: "bot",
    sendMessage: async (msg) => {
      sent.push({ ...msg });
      if (sent.length === 1) throw Error("unavailable");
      return true;
    }
  };
  const w = load(
    [
      "constants.js",
      "helpers-core.js",
      "helpers-scrolls.js",
      "gems-low.js",
      "gems-high.js",
      "stats.js",
      "enhance.js",
      "content.js"
    ],
    {
      chrome: { runtime },
      crypto: require("node:crypto"),
      setTimeout: (fn, ms) => (ms === 500 ? setImmediate(fn) : 1),
      window: {
        RiftStreamConstants: {},
        RiftStreamContentState: { state: {}, logError: assert.fail },
        RiftStreamContentStorage: { initStorageSync() {} },
        addEventListener: (_type, fn) => {
          receive = fn;
        }
      }
    }
  );
  receive({
    source: w,
    origin: w.location.origin,
    data: { type: "RIFTSTREAM_CALL_RECORDED", event: { op: "REFRESH" } }
  });
  await tick();
  await tick();
  await tick();
  assert.equal(sent.length, 2);
  assert.ok(sent[0].key);
  assert.deepEqual(sent[0], sent[1]);
});

test("forja classifica por chance, previsão e raridade sem alterar o POST", async () => {
  for (const [rarity, estimatedChance, body, status, op, lost] of [
    [2, undefined, { success: true }, 200, "FORGE", false],
    [3, undefined, { success: true }, 200, "HIGH_FORGE", false],
    [4, 1, { success: true }, 200, "FORGE", false],
    [6, 0.6, { success: true, chance: 1 }, 200, "FORGE", false],
    [7, 1, { success: true, chance: 0.7 }, 200, "HIGH_FORGE", false],
    [3, 1, { success: false }, 200, "HIGH_FORGE", true],
    [7, undefined, { message: "Erro" }, 400, "HIGH_FORGE", false],
    [undefined, undefined, { success: true }, 200, "TRIGGER_FUSE", false]
  ]) {
    const h = setupHook(() => response(body, status));
    await h.w.fetch(api + "/me/character", { headers: { Authorization: "Bearer mock" } });
    const payload = { itemIds: ["a", "b", "c", "d"], scrollItemId: null };
    h.send({
      type: "RIFTSTREAM_TRIGGER_FUSE",
      requestId: "test",
      epoch: 0,
      rarity,
      estimatedChance,
      payload
    });
    await tick();
    const events = h.sent.filter((m) => m.type === "RIFTSTREAM_CALL_RECORDED");
    assert.equal(events.length, 1);
    assert.equal(events[0].event.op, op);
    assert.equal(events[0].event.lost, lost);
    assert.deepEqual(JSON.parse(h.calls[1][1].body), payload);
  }
});

test("normalização unifica limites, Evento, mapas isolados e dados inválidos", () => {
  const w = load(["constants.js", "helpers-core.js"]);
  const { normalizeSettings, normalizeScrollRarity } = w.RiftStreamHelpersCore;
  const initial = normalizeSettings({
    maxFuseRarity: 3.8,
    maxDonorRarity: Infinity,
    minScrollRarity: 5,
    supremeGemsEnabled: { ruby: true },
    prismaticGemsEnabled: { ruby: true },
    unknown: true
  });
  assert.equal(initial.maxFuseRarity, 0);
  assert.equal(initial.maxDonorRarity, 1);
  assert.equal(initial.minScrollRarity, 3);
  assert.equal(normalizeScrollRarity("5.7"), 3);
  assert.equal(normalizeScrollRarity(10), 8);
  assert.equal(normalizeScrollRarity(NaN), 3);
  assert.equal(normalizeScrollRarity(-Infinity), 3);
  assert.equal(normalizeScrollRarity("6"), 6);
  assert.equal(Object.hasOwn(initial, "unknown"), false);
  initial.supremeGemsEnabled.ruby = false;
  initial.fuseSlotsEnabled.weapon = true;
  assert.equal(initial.prismaticGemsEnabled.ruby, true);
  assert.equal(initial.enhanceSlotsEnabled.weapon, false);
  assert.equal(normalizeSettings().fuseSlotsEnabled.weapon, false);
  const c = w.RiftStreamConstants;
  assert.deepEqual(Object.keys(initial.statsEnabled), Array.from(c.STAT_ORDER));
  assert.deepEqual(Object.keys(initial.fuseSlotsEnabled), Array.from(c.EQUIPMENT_SLOTS));
  assert.deepEqual(Object.keys(initial.prismaticGemsEnabled), Array.from(c.GEM_ORDER));
  for (const map of Object.values(c.DEFAULT_SETTINGS).filter((v) => typeof v === "object"))
    assert.ok(Object.isFrozen(map));
});

test("sincronização preserva alterações durante a leitura e ignora outros dados locais", async () => {
  let changed,
    read,
    polls = 0;
  const writes = [],
    state = {};
  const chrome = {
    runtime: {},
    storage: {
      local: {
        get: (_keys, cb) => {
          read = cb;
        },
        set: (patch, cb) => {
          writes.push(clone(patch));
          cb();
        }
      },
      onChanged: {
        addListener: (fn) => {
          changed = fn;
        }
      }
    }
  };
  const window = {
    postMessage() {},
    RiftStreamContentState: { state, logInfo() {}, logError() {} },
    RiftStreamContentPolling: {
      applyBackgroundPollingState() {
        polls++;
      }
    }
  };
  const w = load(["constants.js", "helpers-core.js", "storage.js", "content-storage.js"], { chrome, window });
  const sync = w.RiftStreamContentStorage;
  const ready = sync.initStorageSync();
  changed({ autoSupremeGems: { newValue: false } }, "local");
  read({
    autoSupremeGems: true,
    autoPrismaticGems: true,
    minScrollRarity: 5,
    maxDonorRarity: 4.9,
    autoMissions: true
  });
  await ready;
  assert.equal(state.autoSupremeGems, false);
  assert.equal(state.autoPrismaticGems, true);
  assert.equal(state.maxDonorRarity, 4);
  assert.equal(state.minScrollRarity, 3);
  changed({ minScrollRarity: { newValue: 7 } }, "sync");
  changed({ riftUpdates: { newValue: {} }, settingsScale: { newValue: 120 } }, "local");
  assert.equal(polls, 1);
  changed({ minScrollRarity: { newValue: 6.5 }, maxDonorRarity: {} }, "local");
  assert.equal(state.minScrollRarity, 6);
  assert.equal(state.maxDonorRarity, 1);
  changed({ minScrollRarity: { newValue: 5 } }, "local");
  assert.equal(state.minScrollRarity, 3);
  assert.equal(state.autoPrismaticGems, true);
  changed({ autoMissions: { newValue: false } }, "local");
  assert.ok(!Object.hasOwn(state, "autoMissions"));
  assert.deepEqual(writes, []);
});

test("storage trata promessas, callbacks e erros de gravação", async () => {
  const browser = {
    storage: {
      local: {
        get: async (defaults) => ({ ...defaults, debug: true }),
        set: async () => {
          throw Error("quota");
        }
      }
    }
  };
  const a = load(["storage.js"], { browser }).RiftStreamStorage;
  assert.equal((await a.get({ debug: false })).debug, true);
  await assert.rejects(a.set({}), /quota/);
  const chrome = {
    runtime: {},
    storage: {
      local: {
        get: (defaults, cb) => {
          cb(defaults);
          return Promise.resolve({ debug: false });
        },
        set: (_patch, cb) => {
          chrome.runtime.lastError = { message: "bloqueado" };
          cb();
          delete chrome.runtime.lastError;
        }
      }
    }
  };
  const b = load(["storage.js"], { chrome }).RiftStreamStorage;
  assert.equal((await b.get({ debug: true })).debug, true);
  await assert.rejects(b.set({}), /bloqueado/);
  await assert.rejects(load(["storage.js"]).RiftStreamStorage.get({}), /indisponível/);
});

test("toda constante exportada possui referência em outro script da extensão", () => {
  const exports = load(["constants.js"]).RiftStreamConstants;
  const source = fs
    .readdirSync(root)
    .filter((f) => f.endsWith(".js") && !["constants.js", "fflate.js"].includes(f))
    .map((f) => fs.readFileSync(path.join(root, f), "utf8"))
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  const unused = Object.keys(exports).filter((key) => !new RegExp("\\b" + key + "\\b").test(source));
  assert.deepEqual(unused, []);
});

test("hook correlaciona consultas e rejeita época anterior antes do envio", async () => {
  const h = setupHook(() => response(snapshot([])));
  await h.w.fetch(api + "/me/character", { headers: { Authorization: "Bearer fake" } });
  const poll = { type: "RIFTSTREAM_POLL_CHARACTER", requestId: "read-1", epoch: 0 };
  h.send(poll);
  await tick();
  assert.ok(
    h.sent.some(
      (m) =>
        m.source === "poll" && m.type === "RIFTSTREAM_CHARACTER_FETCHED" && m.requestId === poll.requestId
    )
  );
  h.send({ ...poll, epoch: 2, requestId: "read-2" });
  await tick();
  assert.equal(h.calls.length, 2);
  assert.ok(
    h.sent.some(
      (m) => m.type === "RIFTSTREAM_CHARACTER_FETCH_ERROR" && m.requestId === "read-2" && m.epoch === 2
    )
  );
});

test("hook mede intervalos sem atravessar pausa ou execução de personagem", async () => {
  const h = setupHook(() => response(snapshot([])));
  await h.w.fetch(api + "/me/character", { headers: { Authorization: "Bearer fake" } });
  for (const run of [1, 1, 2]) {
    h.send({ type: "RIFTSTREAM_POLL_CHARACTER", requestId: "read", epoch: 0, run, delayMs: 7400 });
    await tick();
  }
  const rows = h.sent.filter((m) => m.type === "RIFTSTREAM_CALL_RECORDED").map((m) => m.event);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].gapMs, undefined);
  assert.ok(rows[1].gapMs >= 0);
  assert.equal(rows[1].delayMs, 7400);
  assert.equal(rows[2].gapMs, undefined);
});

/** Simula o contexto montado pelo jogo, com um baú já selecionado. */
async function gameScreen(fetcher) {
  const view = {
    me: { character: { cls: "warrior", id: "c", gold: 100, items: [{ id: "a" }] } },
    chest: 2,
    refresh() {},
    setCharacter(character) {
      this.me.character = character;
    }
  };
  const provider = { memoizedProps: { value: view } };
  const container = { __reactContainer$test: { stateNode: { current: { child: provider } } } };
  const h = setupHook((url, init) => (init?.method === "POST" ? fetcher(url) : response(view.me.character)), {
    getElementById: () => container
  });
  await h.w.fetch(api + "/me/character", { headers: { Authorization: "Bearer fake" } });
  const forge = () =>
    h.send({
      type: "RIFTSTREAM_TRIGGER_FUSE",
      requestId: "forge",
      epoch: 0,
      payload: { itemIds: ["a", "b", "c"] }
    });
  return { view, h, forge };
}

test("forja atualiza mochila e ouro no contexto sem trocar o baú ou fazer novo GET", async () => {
  const { view, h, forge } = await gameScreen(() =>
    response({ character: { cls: "warrior", id: "c", gold: 70, items: [{ id: "new" }] } })
  );
  forge();
  await tick();
  assert.equal(view.me.character.gold, 70);
  assert.equal(view.me.character.items[0].id, "new");
  assert.equal(view.chest, 2);
  assert.equal(h.calls.length, 2);
});

test("a tela descarta erros, respostas incompletas e dados de outro personagem", async () => {
  const next = { cls: "warrior", id: "c", gold: 5, items: [] };
  for (const result of [
    response(next, 400),
    response({ ...next, id: "d" }),
    response({ ...next, cls: "mage" }),
    response({ ...next, items: null }),
    response({ ...next, message: "Item não encontrado." })
  ]) {
    const { view, forge } = await gameScreen(() => result);
    forge();
    await tick();
    assert.equal(view.me.character.gold, 100);
  }
});

test("forja que termina após troca de personagem não atualiza a tela", async () => {
  let finish;
  const pending = new Promise((resolve) => {
    finish = resolve;
  });
  const { view, h, forge } = await gameScreen((url) => (url.endsWith("/switch") ? response({}) : pending));
  forge();
  await tick();
  await h.w.fetch(api + "/me/character/switch", { method: "POST" });
  finish(response({ cls: "warrior", id: "c", gold: 50, items: [] }));
  await tick();
  assert.equal(view.me.character.gold, 100);
});

test("retirada nativa registra roleta pelo booleano gamble e resultado kept sem gravar o corpo", async () => {
  for (const [gamble, kept, status, expected] of [
    [true, true, 200, "ok"],
    [true, false, 200, "loss"],
    [false, false, 200, "ok"],
    [true, undefined, 200, "error"],
    [true, false, 400, "error"],
    [1, false, 400, "error"]
  ]) {
    const h = setupHook(() => response({ kept, chance: 0.7, gem: { id: "privado" } }, status));
    await h.w.fetch(api + "/me/items/privado/unsocket", {
      method: "POST",
      body: JSON.stringify({ index: 0, gamble, scrollItemId: null })
    });
    await tick();
    const events = h.sent.filter((m) => m.type === "RIFTSTREAM_CALL_RECORDED");
    assert.equal(events.length, 1);
    const event = events[0].event;
    assert.equal(event.op, gamble === true ? "UNSOCKET_ROLL" : "UNSOCKET");
    assert.equal(event.chance, gamble === true && status === 200 ? 0.7 : undefined);
    assert.equal(status !== 200 || event.unknown ? "error" : event.lost ? "loss" : "ok", expected);
    assert.ok(!JSON.stringify(event).includes("privado"));
    assert.equal(h.calls.length, 1);
  }
});

test("uma falha de rede na retirada não é uma perda de gema", async () => {
  const h = setupHook(() => {
    throw Error("offline");
  });
  await assert.rejects(h.w.fetch(api + "/me/items/a/unsocket", { method: "POST", body: '{"gamble":true}' }));
  await tick();
  const event = h.sent.find((m) => m.type === "RIFTSTREAM_CALL_RECORDED").event;
  assert.equal(event.status, 0);
  assert.equal(event.op, "UNSOCKET_ROLL");
  assert.equal(event.lost, false);
});

test("fila de alquimia reutiliza estado, respeita a reserva e para quando a configuração muda", async () => {
  for (const pause of [true, false]) {
    const calls = [];
    let seq = 1;
    const lab = (count) => ({
      enabled: true,
      level: 6,
      maxLevel: 6,
      maxRarity: 6,
      fragNeed: 2,
      fragments: [{ rarity: 4, count }]
    });
    const postMessage = (msg) => {
      calls.push(msg);
      const n = calls.length - 1;
      const body = n ? { state: lab(7 - n * 2), character: { ...snapshot([]), cls: "mage" } } : lab(7);
      if (pause && n === 1) s.state.options = { ...s.state.options, autoCraft: false };
      setImmediate(() =>
        s.resolvePendingMessage({
          ...msg,
          type: msg.type + "_RESULT",
          seq: ++seq,
          revision: n,
          status: 200,
          ok: true,
          body
        })
      );
    };
    const w = load(["constants.js", "helpers-core.js", ...stateScripts, "workshop.js"], {
      window: { postMessage }
    });
    const s = w.RiftStreamContentState;
    s.state.options = { autoCraft: true, craft_ring: true, craftTier_4: true, fragmentReserve: 2 };
    s.acceptSnapshot({ ...snapshot([]), cls: "mage" }, 0, 1, 0);
    assert.ok(s.polls.usesCharacter());
    await w.RiftWorkshop.automate();
    assert.equal(calls[0].type, "RIFTSTREAM_ALCHEMY");
    assert.equal(calls.length, pause ? 2 : 3);
    for (const msg of calls.slice(1)) {
      assert.equal(msg.type, "RIFTSTREAM_CRAFT_EXECUTE");
      assert.deepEqual(clone(msg.payload), { slot: "ring", rarity: 4, qty: 1 });
    }
  }
});

test("missões padrão: aguarda progresso, deduplica resgates e volta a processar no novo dia", async () => {
  const w = load(["missions.js"]);
  const state = { autoMissions: false };
  const ctx = {
    getState: () => state,
    setState: (p) => Object.assign(state, p),
    isEpochCurrent: () => true,
    logInfo() {},
    logError() {},
    checkUnauthorizedResult: () => false
  };
  const calls = [],
    locks = {};
  ctx.postAndWait = async (_type, _, extra) => {
    calls.push(extra.payload.period + ":" + extra.payload.slot);
    return { ok: true, body: { missions: current } };
  };
  const run = () => w.RiftStreamMissions.runAutoMissions(current, 0, ctx, locks);
  const day = Date.now() + 3600000;
  const current = {
    dailyResetsAt: new Date(day).toISOString(),
    daily: [pending("d", 0)],
    weekly: [{ ...pending("w", 1), done: false }]
  };
  await run();
  await run();
  assert.deepEqual(calls, ["d:0"]);
  assert.ok(!state.missionsResumeAt);
  current.weekly = [pending("w", 1)];
  await run();
  assert.deepEqual(calls, ["d:0", "w:1"]);
  assert.equal(state.missionsResumeAt, day);
  current.daily = [pending("d", 2)];
  await run();
  assert.equal(calls.length, 2);
  state.missionsResumeAt = Date.now() - 1;
  current.dailyResetsAt = new Date(day + 86400000).toISOString();
  current.weekly = [complete("w", 1)];
  await run();
  assert.deepEqual(calls, ["d:0", "w:1", "d:2"]);
});
test("missões não reclamam slots expirados, não pausam com data inválida e respeitam a chave geral", async () => {
  const w = load(["missions.js"]);
  const state = {};
  let on = false,
    calls = 0;
  const ctx = {
    getState: () => state,
    setState: (p) => Object.assign(state, p),
    isEpochCurrent: () => on,
    postAndWait: async () => {
      calls++;
      return { ok: false };
    },
    checkUnauthorizedResult: () => false,
    logError() {}
  };
  const run = (dailyResetsAt, daily = [pending("d", 0)]) =>
    w.RiftStreamMissions.runAutoMissions({ dailyResetsAt, daily, weekly: [complete("w", 0)] }, 0, ctx, {});
  await run(new Date(Date.now() + 60000).toISOString());
  on = true;
  await run("2000-01-01T00:00:00Z");
  await run("inválido", [complete("d", 0)]);
  assert.equal(calls, 0);
  assert.ok(!state.missionsResumeAt);
  await run(new Date(Date.now() + 60000).toISOString());
  assert.equal(calls, 1);
  assert.ok(!state.missionsResumeAt);
});

test("telemetria de forja protegida registra preço sem transmitir IDs no histórico", async () => {
  const h = setupHook(() => response({ success: false, itemsKept: true, chance: 0.25, goldSpent: 90 }));
  await h.w.fetch(api + "/me/character", { headers: { Authorization: "Bearer fake" } });
  h.send({
    type: "RIFTSTREAM_TRIGGER_FUSE",
    requestId: "mock",
    epoch: 0,
    slot: "helmet",
    rarity: 4,
    protectedForge: true,
    cost: 95,
    payload: { itemIds: ["id-a", "id-b", "id-c", "id-d"], scrollItemId: "id-e" }
  });
  await tick();
  const event = h.sent.find((m) => m.type === "RIFTSTREAM_CALL_RECORDED").event;
  assert.deepEqual(
    [event.slot, event.tier, event.confirmed, event.estimate, event.scroll, event.consumed],
    ["helmet", 6, 90, 95, "library", 0]
  );
  assert.doesNotMatch(JSON.stringify(event), /id-a|id-e|fake/);
});

test("indicador agrupa gravações concorrentes sem ocultar falha e recupera no lote seguinte", async () => {
  const pending = [];
  const store = load(["storage.js"], {
    browser: {
      storage: {
        local: {
          set: () =>
            new Promise((resolve, reject) => {
              pending.push({ resolve, reject });
            })
        }
      }
    }
  }).RiftStreamStorage;
  const states = [];
  store.onSave((s) => states.push(s));
  const a = store.set({ masterEnabled: true }),
    b = store.set({ riftEnergy: { mode: "long" } });
  pending[0].reject(Error("quota"));
  await assert.rejects(a, /quota/);
  assert.deepEqual(states, ["saving"]);
  pending[1].resolve();
  await b;
  assert.deepEqual(states, ["saving", "failed"]);
  const c = store.set({ masterEnabled: false });
  pending[2].resolve();
  await c;
  assert.deepEqual(states, ["saving", "failed", "saving", "saved"]);
});
test("indicador diferencia bloqueio, conflito e confirmação após nova tentativa", async () => {
  let reply = { locked: true };
  const store = load(["storage.js"], {
    browser: { storage: { local: { get: async (d) => d } }, runtime: { sendMessage: async () => reply } }
  }).RiftStreamStorage;
  const states = [];
  store.onSave((s) => states.push(s));
  await assert.rejects(store.commit({}, 0), { locked: true });
  reply = { conflict: true };
  await assert.rejects(store.commit({}, 0), { conflict: true });
  let attempts = 0;
  reply = {
    get conflict() {
      return ++attempts === 1;
    },
    ok: true
  };
  await store.edit("autoFuse", null, true, false, false, "");
  assert.equal(attempts, 2);
  assert.deepEqual(states, ["saving", "locked", "saving", "conflict", "saving", "saved"]);
});
test("indicador aguarda releitura e não confirma quando a verificação falha", async () => {
  const store = load(["storage.js"], {
    browser: {
      storage: {
        local: {
          set: async () => {},
          get: async () => {
            throw Error("leitura");
          }
        }
      }
    }
  }).RiftStreamStorage;
  const states = [];
  store.onSave((s) => states.push(s));
  await assert.rejects(
    store.track(async () => {
      await store.set({ debug: true });
      assert.deepEqual(states, ["saving"]);
      await store.get({ debug: false });
    }),
    /leitura/
  );
  assert.deepEqual(states, ["saving", "failed"]);
});
