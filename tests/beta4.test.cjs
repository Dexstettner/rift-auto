/** @fileoverview Testes sem rede para limites, decisões de forja, proteção e observações financeiras. */
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const load = (c, ...files) =>
  files.forEach((f) =>
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../dist/extension", f + ".js"), "utf8"), c, {
      filename: f
    })
  );
const library = { kind: "luckscroll", id: "book", slot: "consumable", look: 3, rarity: 7, bonus: -0.05 };
const lucky = { ...library, id: "luck", look: 2, bonus: 0.25 };
const pieces = (slot = "helmet", rarity = 7) =>
  Array.from({ length: 4 }, (_, id) => ({ id: "piece" + id, slot, rarity, itemLevel: 130, kind: "common" }));
/** @returns {object} Contexto mínimo com o mesmo conjunto de helpers do jogo. */
function game() {
  const c = vm.createContext({
    chrome: {},
    crypto: require("node:crypto"),
    console,
    setTimeout,
    clearTimeout
  });
  c.window = c;
  load(c, "constants", "helpers-core", "helpers-scrolls", "automation", "planner", "fusion", "control");
  const state = {
    ...c.RiftStreamHelpersCore.normalizeSettings(),
    options: { library: true, protect_8: true, protect_helmet: true },
    autoFuse: true,
    maxFuseRarity: 8,
    fuseSlotsEnabled: { helmet: true },
    snapshotSeq: 1,
    lastCharacterSnapshot: { gold: 1e7, items: [...pieces(), library, lucky] }
  };
  const ctx = {
    getState: () => state,
    isEpochCurrent: () => true,
    isItemUnavailable: () => false,
    markItemsInflight() {},
    releaseItemsInflight() {},
    logInfo() {},
    checkUnauthorizedResult: () => false
  };
  return {
    c,
    state,
    ctx,
    batch: () => c.RiftStreamFusion.buildFusionBatches(state.lastCharacterSnapshot, ctx, 1)[0]
  };
}
test("Biblioteca nunca entra no pool de gemas nem se confunde com Supremo", () => {
  const { c, ctx, state } = game(),
    S = c.RiftStreamHelpersScrolls;
  assert.equal(S.resolveLuckScrollConfig(library), null);
  assert.equal(S.resolveLuckScrollConfig({ ...library, look: undefined }), null);
  assert.equal(S.extractAvailableScrollPool(state.lastCharacterSnapshot, ctx).length, 1);
  assert.equal(S.resolveLuckScrollConfig(lucky).key, "supreme_25");
});
test("proteção exige autorização, destino, tipo e ausência de favorito", () => {
  const { state, batch } = game();
  assert.equal(batch().scrollItemId, "book");
  for (const key of ["library", "protect_8", "protect_helmet"]) {
    state.options[key] = false;
    assert.equal(batch().scrollItemId, null);
    state.options[key] = true;
  }
  state.lastCharacterSnapshot.items = [...pieces(), { ...library, favorite: true }];
  assert.equal(batch().scrollItemId, null);
});
test("prioridade entre Sorte e Biblioteca e chance mínima após penalidade", async () => {
  const { state, batch, c, ctx } = game();
  state.useLuckScroll = true;
  state.allowAnyScrollEverywhere = true;
  assert.equal(batch().scrollItemId, "luck");
  state.options.preferProtection = true;
  state.options.minChance = 16;
  const b = batch();
  assert.equal(b.scrollItemId, "book");
  ctx.postAndWait = async () => ({ ok: true, body: { fuseCelestialChance: 0.2 } });
  assert.equal(await c.RiftPlan.plan(ctx, 1, b), false);
  assert.equal(Math.round(b.estimatedChance * 100), 15);
  state.options.minChance = 15;
  assert.equal(await c.RiftPlan.plan(ctx, 1, b), true);
});
test("falha protegida não consome IDs, encerra o ciclo e força leitura", async () => {
  const { c, ctx } = game();
  let posts = 0,
    refresh = 0;
  ctx.markItemsConsumed = () => assert.fail();
  ctx.invalidateSnapshot = () => refresh++;
  ctx.postAndWait = async (type) => {
    if (type.endsWith("TRIGGER_FUSE")) posts++;
    return { ok: true, body: { success: false, itemsKept: true, fuseCelestialChance: 0.2 } };
  };
  await c.RiftStreamFusion.runForgeLoop(1, ctx, {});
  assert.equal(posts, 1);
  assert.equal(refresh, 1);
});
test("auras limitadas a três origens, sem VIP nem promocionais", () => {
  const { batch, state } = game();
  for (const r of [3, 4, 6]) {
    state.lastCharacterSnapshot.items = pieces("cosmetic", r);
    state.options.auras = false;
    assert.equal(batch(), undefined);
    state.options.auras = true;
    assert.equal(batch().rarity, r);
    for (const kind of ["vipaura", "promoaura"]) {
      state.lastCharacterSnapshot.items[0].kind = kind;
      assert.equal(batch(), undefined);
    }
  }
  state.lastCharacterSnapshot.items = pieces("cosmetic", 7);
  assert.equal(batch(), undefined);
});
test("monitor conta lotes completos, favoritos e presets sem reservar", () => {
  const { c, state, ctx } = game();
  c.RiftWorkshop = { ready: () => true, blocked: (id) => id === "preset" };
  state.lastCharacterSnapshot.items.push(
    { id: "fav", slot: "helmet", favorite: true },
    { id: "preset", slot: "helmet" }
  );
  const r = c.RiftControl.inventory(state, ctx).helmet;
  assert.equal(r.free, 4);
  assert.equal(r.eligible, 4);
  assert.equal(r.protected, 2);
  state.lastCharacterSnapshot.items[0].favorite = true;
  assert.equal(c.RiftControl.inventory(state, ctx).helmet.eligible, 0);
});
test("diagnóstico considera automação desligada, presets e bloqueio por orçamento", () => {
  const { c, state, ctx } = game();
  state.masterEnabled = true;
  c.RiftWorkshop = { ready: () => false };
  const check = () => c.RiftControl.diagnose(state, ctx, {});
  assert.match(check().Forja, /presets/);
  assert.equal(check().Aprimoramento, "Desativada");
  c.RiftControl.reason("forge", "Limite do período");
  assert.match(check().Forja, /Limite/);
});
/** @returns {object} Armazenamento simulado compartilhado por abas. */
function worker() {
  let listener,
    startup,
    now = new Date(2026, 11, 17, 9, 50).getTime();
  const store = {
    masterEnabled: true,
    advanced: { conservative: true, cap_gold: 100, cap_items: 4, cap_gems: 4, cap_scrolls: 1 }
  };
  const c = vm.createContext({
    Date: class extends Date {
      static now() {
        return now;
      }
    },
    RiftHistory: { transact: async () => {} },
    chrome: {
      storage: {
        local: {
          get: async () => structuredClone(store),
          set: async (p) => Object.assign(store, structuredClone(p))
        }
      },
      runtime: {
        id: "x",
        getURL: (p) => "chrome-extension://x/" + p,
        onStartup: {
          addListener(fn) {
            startup = fn;
          }
        },
        onMessage: {
          addListener: (f) => {
            listener = f;
          }
        }
      },
      alarms: { onAlarm: { addListener() {} }, get: async () => true }
    }
  });
  load(c, "background");
  const send = (m, tab = 1) =>
    new Promise((resolve) => {
      listener({ channel: "rift-ledger", ...m }, { tab: { id: tab }, id: "x" }, resolve);
    });
  return {
    store,
    send,
    start: () => startup(),
    reset: () =>
      new Promise((resolve) => {
        listener(
          { channel: "rift-reset-forge" },
          { id: "x", url: "chrome-extension://x/settings.html#estrategias" },
          resolve
        );
      }),
    tick: (ms) => {
      now += ms;
    },
    intent: (patch = {}, id = globalThis.crypto.randomUUID()) => ({
      id,
      until: now + 15000,
      budget: true,
      action: "reserve",
      units: { gold: 0, items: 0, gems: 0, scrolls: 0, ...patch }
    }),
    async reserve(patch) {
      const id = globalThis.crypto.randomUUID();
      const result = await send({
        action: "reserve",
        id,
        until: now + 15000,
        budget: true,
        units: { gold: 0, items: 0, gems: 0, scrolls: 0, ...patch }
      });
      if (result.ok) await send({ action: "finish", id });
      return result;
    }
  };
}
test("duas abas disputando o mesmo limite não conseguem gastar em duplicidade", async () => {
  const { reserve, tick } = worker();
  const a = await Promise.all([reserve({ gold: 60 }), reserve({ gold: 60 })]);
  assert.equal(a.filter((r) => r.ok).length, 1);
  tick(3600000);
  assert.ok((await reserve({ gold: 100 })).ok);
});
test("falha de autorização não debita outros recursos e seis horas acumulam reservas", async () => {
  const { reserve, tick, store } = worker();
  store.advanced.period = 6;
  assert.equal((await reserve({ gold: null })).ok, false);
  assert.equal((await reserve({ gold: 100, items: 5 })).ok, false);
  assert.ok((await reserve({ gold: 100, items: 4, gems: 4, scrolls: 1 })).ok);
  tick(3600000);
  for (const k of ["gold", "items", "gems", "scrolls"]) assert.equal((await reserve({ [k]: 1 })).ok, false);
  tick(2 * 3600000);
  assert.ok((await reserve({ gold: 100 })).ok);
});
test("fluxo por hora separa entradas, saídas, troca de personagem e lacunas", async () => {
  const { store, send, tick } = worker();
  const balance = (gold, owner = "a") => send({ action: "balance", gold, owner });
  await balance(200);
  await balance(300);
  await balance(280);
  await balance(900, "b");
  tick(360000);
  await balance(100, "b");
  assert.equal(store.riftLedger.hours[0].income, 100);
  assert.equal(store.riftLedger.hours[0].spent, 20);
  tick(360000);
  await balance(120, "b");
  await balance(119, "b");
  assert.equal(store.riftLedger.hours[1].spent, 1);
});
test("recursos por tentativa incluem doadores, pergaminhos e gemas intermediárias", () => {
  const u = game().c.RiftControl.units;
  assert.equal(u("GEM_COMBINE_ALL_EXECUTE", { units: 12 }).gems, 12);
  assert.equal(u("GEM_SUPREME_EXECUTE", { payload: { scrollItemId: "x" } }).scrolls, 1);
  assert.equal(u("ENHANCE_EXECUTE", { payload: { donorIds: ["1", "2"] } }).items, 2);
});
test("roleta protegida não soma perda nem sucesso; sorte exclui erros e chances ausentes", () => {
  const c = vm.createContext({
    document: { getElementById: () => ({ replaceChildren() {}, append() {} }), createElement: () => ({}) },
    RiftStreamStorage: { get: () => new Promise(() => {}), onChanged() {} },
    addEventListener() {}
  });
  c.window = c;
  load(c, "routes", "history", "report");
  const H = c.RiftHistory;
  const rows = [
    { chance: 0.2 },
    { lost: true, kept: true, materials: 4, chance: 0.15 },
    { status: 400, chance: 0.2 },
    { lost: true }
  ].map((x) => H.normalize({ op: "HIGH_FORGE", ms: 1, status: 200, ...x }, 100));
  const data = H.summarize(rows, "all", 100, 101, 1);
  assert.equal(data.counts.kept, 1);
  assert.equal(data.counts.loss, 1);
  const view = c.RiftReport.summarize(rows),
    g = view.groups.HIGH_FORGE;
  assert.equal(g.count, 2);
  assert.equal(g.wins, 1);
  assert.equal(g.expected, 0.35);
  assert.equal(view.kept, 4);
  assert.equal(view.excluded, 1);
});
test("revalidação final rejeita Biblioteca em gemas e quando a proteção está desligada", () => {
  const { c, state } = game();
  load(c, "inventory-tracker");
  const tracker = c.createInventoryTracker({ state });
  const extra = {
    rarity: 7,
    slot: "helmet",
    protectedForge: true,
    payload: { itemIds: pieces().map((p) => p.id), scrollItemId: "book" }
  };
  assert.ok(tracker.validateOperation("RIFTSTREAM_TRIGGER_FUSE", extra));
  assert.equal(tracker.validateOperation("RIFTSTREAM_GEM_SUPREME_EXECUTE", extra), false);
  state.options.library = false;
  assert.equal(tracker.validateOperation("RIFTSTREAM_TRIGGER_FUSE", extra), false);
});
test("fila não envia escrita quando o orçamento acaba ou muda o personagem durante a reserva", async () => {
  const { c, state } = game();
  load(c, "request-manager");
  state.options.conservative = true;
  let current = true;
  const manager = c.createRequestManager({
    state,
    session: { isEpochCurrent: () => current },
    inventory: { validateOperation: () => true, needsRefresh: () => false }
  });
  c.postMessage = () => assert.fail("envio inesperado");
  c.RiftControl.authorize = async () => false;
  assert.ok((await manager.postAndWait("RIFTSTREAM_ENHANCE_EXECUTE", "RESULT")).aborted);
  c.RiftControl.authorize = async () => {
    current = false;
    return true;
  };
  assert.ok((await manager.postAndWait("RIFTSTREAM_TRIGGER_FUSE", "RESULT")).aborted);
});
test("reciclagem trata Evento como Épico e mantém favoritos e Arcanos", async () => {
  const { c, state, ctx } = game();
  c.RiftStreamContentState = { state, botCtx: ctx };
  load(c, "workshop");
  state.options = { recycle_helmet: true, recycleMax: 3 };
  ctx.postAndWait = async () => ({ ok: true, body: { slots: [] } });
  await c.RiftWorkshop.prepare();
  const item = pieces("helmet", 5)[0];
  assert.ok(c.RiftWorkshop.recyclable(item));
  assert.equal(c.RiftWorkshop.recyclable({ ...item, favorite: true }), false);
  state.options.recycleMax = 2;
  assert.equal(c.RiftWorkshop.recyclable(item), false);
  state.options.recycleMax = 6;
  assert.equal(c.RiftWorkshop.recyclable({ ...item, rarity: 7 }), false);
});
test("Raro encerra a cadeia no resultado Raro com todas as raridades simultâneas", async () => {
  const { c, state, ctx } = game();
  state.maxFuseRarity = 2;
  state.options.auras = true;
  const inventory = Array.from({ length: 9 }, (_, r) =>
    pieces("helmet", r).map((i) => ({ ...i, id: r + "-" + i.id }))
  )
    .flat()
    .reverse();
  state.lastCharacterSnapshot.items = [...inventory, ...pieces("cosmetic", 6), library, lucky];
  const sent = [];
  ctx.postAndWait = async (type, _expected, extra) => {
    assert.equal(type, "RIFTSTREAM_TRIGGER_FUSE");
    const ids = extra.payload.itemIds;
    const source = state.lastCharacterSnapshot.items.filter((i) => ids.includes(i.id));
    assert.ok(source.every((i) => i.rarity < 2));
    sent.push(extra.rarity);
    state.lastCharacterSnapshot.items = state.lastCharacterSnapshot.items.filter((i) => !ids.includes(i.id));
    state.lastCharacterSnapshot.items.push({
      id: "new" + sent.length,
      slot: "helmet",
      rarity: extra.rarity + 1,
      itemLevel: 130
    });
    state.snapshotSeq++;
    return { ok: true, status: 200, body: { success: true } };
  };
  ctx.markItemsConsumed = () => {};
  await c.RiftStreamFusion.runForgeLoop(1, ctx, {});
  assert.deepEqual(sent, [1, 0]);
  assert.equal(
    state.lastCharacterSnapshot.items.filter((i) => i.rarity === 7 && i.slot === "helmet").length,
    4
  );
  assert.equal(state.lastCharacterSnapshot.items.filter((i) => i.rarity === 2).length, 5);
});
test("matriz de limites por destino, incluindo saltos de raridade, Evento e auras", () => {
  const { c } = game(),
    H = c.RiftStreamHelpersCore;
  for (const slot of ["armor", "helmet", "ring", "weapon", "cosmetic"]) {
    for (const limit of [0, 1, 2, 3, 4, 6, 7, 8]) {
      for (const [r, dest] of [1, 2, 3, 4, 6, 4, 7, 8, null].entries()) {
        const expected = dest !== null && dest <= limit && (slot !== "cosmetic" || [3, 4, 6].includes(r));
        assert.equal(
          H.forgeBucket(pieces(slot, r)[0], limit) !== null,
          expected,
          slot + " " + r + " → " + limit
        );
      }
    }
  }
  for (const limit of [null, undefined, NaN, Infinity, 9, -1, 3.8, "7.1", true])
    assert.equal(H.forgeBucket(pieces("armor", 0)[0], limit), null);
  assert.equal(H.forgeBucket({ ...pieces()[0], rarity: null }, 8), null);
});
test("a fila cancela Arcanos com aba desatualizada, leitura indisponível ou limite alterado", async () => {
  const { c, state } = game();
  load(c, "request-manager", "inventory-tracker");
  c.RiftControl.authorize = async () => true;
  c.RiftControl.ledger = async () => ({ ok: true });
  state.characterEpoch = 1;
  const session = { isEpochCurrent: () => true },
    inventory = c.createInventoryTracker({ state, ...session });
  const queue = c.createRequestManager({ inventory, state, session });
  const saved = { masterEnabled: true, autoFuse: true, maxFuseRarity: 2, fuseSlotsEnabled: { helmet: true } };
  let sent = 0;
  c.location = { origin: "https://riftstream.com.br" };
  c.postMessage = () => {
    sent++;
  };
  const submit = () =>
    queue.postAndWait(
      "RIFTSTREAM_TRIGGER_FUSE",
      "RIFTSTREAM_FUSE_RESULT",
      { slot: "helmet", rarity: 7, payload: { itemIds: pieces().map((p) => p.id) } },
      10,
      1
    );
  for (const get of [
    async () => saved,
    async () => {
      throw Error("storage");
    },
    async () => {
      state.maxFuseRarity = 2;
      return { ...saved, maxFuseRarity: 8 };
    }
  ]) {
    c.RiftStreamStorage = { get };
    assert.ok((await submit()).aborted);
  }
  assert.equal(sent, 0);
});
test("revalida os IDs reais e não aceita um lote de Arcanos rotulado como Incomum", () => {
  const { c, state } = game();
  load(c, "inventory-tracker");
  state.maxFuseRarity = 2;
  const tracker = c.createInventoryTracker({ state });
  const payload = {
    itemIds: pieces()
      .slice(0, 3)
      .map((p) => p.id)
  };
  assert.equal(
    tracker.validateOperation("RIFTSTREAM_TRIGGER_FUSE", { slot: "helmet", rarity: 1, payload }),
    false
  );
  state.lastCharacterSnapshot.items = pieces("helmet", 1);
  assert.equal(
    tracker.validateOperation("RIFTSTREAM_TRIGGER_FUSE", { slot: "helmet", rarity: 1, payload }),
    true
  );
});

/** @param {object} options Preferências de alquimia. @param {number} count Fragmentos iniciais.
 * @returns {object} Simulação da fila com novo inventário a cada escrita. */
function laboratory(options, count = 0) {
  const { c, state, ctx } = game();
  state.options = options;
  state.lastCharacterSnapshot.items = pieces("helmet", 2);
  c.RiftStreamContentState = { state, botCtx: ctx };
  load(c, "stock", "decisions", "workshop");
  const actions = [];
  const lab = () => ({
    enabled: true,
    level: 6,
    maxLevel: 6,
    maxRarity: 4,
    xpReady: true,
    fragNeed: 2,
    fragments: [{ rarity: 2, count }]
  });
  ctx.postAndWait = async (type, _, extra) => {
    const w = c.RiftWorkshop;
    assert.ok(w.validate(type, extra));
    if (type === "RIFTSTREAM_PRESETS") return { ok: true, body: { slots: [] } };
    if (type === "RIFTSTREAM_ALCHEMY") return { ok: true, body: lab() };
    const p = extra.payload;
    actions.push(p);
    let items = state.lastCharacterSnapshot.items;
    let craftedAll;
    if (p.chest !== undefined) {
      items = items.map((i) => (p.itemIds.includes(i.id) ? { ...i, chest: p.chest } : i));
    } else if (p.slot) {
      count -= 2 * p.qty;
      craftedAll = Array.from({ length: p.qty }, (_, i) => ({
        id: "new" + actions.length + (i ? "-" + i : ""),
        itemLevel: 1,
        ...p
      }));
      items = [...items, ...craftedAll];
    } else {
      count++;
      items = items.filter((i) => i.id !== p.itemIds[0]);
    }
    state.snapshotSeq++;
    const character = (state.lastCharacterSnapshot = { ...state.lastCharacterSnapshot, items });
    return { ok: true, body: { state: lab(), character, craftedAll } };
  };
  return { w: c.RiftWorkshop, actions, state, ctx, lab };
}
const labPrefs = {
  recycle: true,
  continuousRecycle: true,
  recycle_helmet: true,
  recycleMax: 2,
  autoCraft: true,
  craft_ring: true,
  craftTier_2: true
};

test("destruição e criação alternam, respeitam saldo e preservam a saída", async () => {
  const { w, actions, state } = laboratory({ ...labPrefs, recycle_ring: true }, 2);
  await w.automate();
  assert.deepEqual(
    actions.map((p) => p.slot || p.itemIds[0]),
    ["ring", "piece0", "piece1", "ring", "piece2", "piece3", "ring"]
  );
  assert.equal(state.lastCharacterSnapshot.items.length, 3);
});
test("rodízio de criação respeita reserva e ignora raridades indisponíveis", async () => {
  const { w, actions } = laboratory(
    { ...labPrefs, recycle: false, craft_weapon: true, craftTier_8: true, fragmentReserve: 3 },
    10
  );
  await w.automate();
  assert.deepEqual(
    actions.map((p) => p.slot),
    ["weapon", "ring", "weapon"]
  );
  assert.ok(actions.every((p) => p.rarity === 2));
});
test("modo anterior pausa no nível máximo e filtros de nível preservam peças", async () => {
  for (const overrides of [
    { continuousRecycle: false },
    { recycleLevel: 129 },
    { recycleMax: 1 },
    { recycle_helmet: false }
  ]) {
    const { w, actions } = laboratory({ ...labPrefs, ...overrides });
    await w.automate();
    assert.equal(actions.length, 0);
  }
});
test("lote de criação para após dez confirmações ou quando falta a resposta de alquimia", async () => {
  const { w, actions } = laboratory({ ...labPrefs, recycle: false }, 100);
  await w.automate();
  assert.equal(actions.length, 10);
  const other = laboratory(labPrefs, 8);
  const send = other.ctx.postAndWait;
  other.ctx.postAndWait = async (...args) => {
    const result = await send(...args);
    delete result.body.state;
    return result;
  };
  await other.w.automate();
  assert.equal(other.actions.length, 1);
});
test("a série financeira distingue hora ausente, zero e saldo negativo na janela de 24 horas", () => {
  const c = vm.createContext({
    RiftStreamStorage: { get: () => new Promise(() => {}), onChanged() {} },
    addEventListener() {}
  });
  c.window = c;
  load(c, "report");
  const now = new Date(2026, 11, 18, 13, 55),
    end = new Date(now).setMinutes(0, 0, 0);
  const hours = c.RiftReport.cashHours(
    [
      { at: end, income: 2, spent: 5 },
      { at: end - 23 * 3600000, income: 0, spent: 0 },
      { at: end - 24 * 3600000, income: 999 }
    ],
    now
  );
  assert.equal(hours.length, 24);
  assert.equal(hours[0].observed, true);
  assert.equal(hours[1].observed, false);
  assert.equal(hours[23].income - hours[23].spent, -3);
  assert.equal(
    hours.reduce((sum, h) => sum + h.income, 0),
    2
  );
});

test("criação por meta para no alvo e respeita a capacidade após cada resposta", async () => {
  for (const [capacity, expected] of [
    [10, 2],
    [6, 1],
    [5, 0],
    [undefined, 0]
  ]) {
    const { state, w, actions } = laboratory(
      { ...labPrefs, recycle: false, craftMode: 2, craftTarget: 2, bagThreshold: 80 },
      20
    );
    state.lastCharacterSnapshot.capacity = capacity;
    await w.automate();
    assert.equal(actions.length, expected);
  }
});
test("demanda completa o lote sem ultrapassar o teto nem consumir favoritos", async () => {
  for (const [limit, expected] of [
    [3, 1],
    [2, 0]
  ]) {
    const { state, w, actions } = laboratory(
      { autoCraft: true, craftMode: 1, craft_helmet: true, craftTier_2: true },
      20
    );
    Object.assign(state, { autoFuse: true, maxFuseRarity: limit, fuseSlotsEnabled: { helmet: true } });
    state.lastCharacterSnapshot.items[0].favorite = true;
    await w.automate();
    assert.equal(actions.length, expected);
  }
});
test("estoque menor desempata pelo rodízio e mantém fragmentos", async () => {
  const { w, actions } = laboratory(
    { ...labPrefs, recycle: false, craftMode: 3, craft_helmet: true, fragmentReserve: 2 },
    8
  );
  await w.automate();
  assert.deepEqual(
    actions.map((p) => p.slot),
    ["ring", "ring", "ring"]
  );
});
test("proteções acumulam por tipo e preservam reservas anteriores", () => {
  const { c, state: s } = game();
  load(c, "stock", "decisions");
  const items = Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    itemLevel: 10 + i,
    rarity: 2,
    slot: "weapon"
  }));
  items[0].favorite = true;
  items[1].gems = [{}];
  items[5].equipped = true;
  items[3].rarity = 4;
  s.lastCharacterSnapshot = { items, capacity: 10 };
  s.options = {
    keepBest: 1,
    stockMin: 1,
    keepBetter: true,
    keepLevel: 18,
    bagThreshold: 90,
    bagPriority: true
  };
  const reasons = c.RiftStock.protections(s, new Set(["2"]));
  assert.deepEqual(
    items.map((i) => reasons.get(i.id)),
    [
      "Favorito",
      "Gema engastada",
      "Preset",
      "Melhores do tipo",
      "Estoque mínimo",
      "Equipado",
      "Nível superior ou incerto",
      "Nível superior ou incerto",
      "Nível reservado",
      "Nível reservado"
    ]
  );
  assert.equal(c.RiftDecisions.rank(s, "autoFuse"), 0);
  s.options.bagPriority = false;
  assert.ok(c.RiftDecisions.rank(s, "autoFuse") > 0);
});
test("simulador exclui reservas, calcula etapas e não cria uma raridade de evento", () => {
  const { c } = game();
  load(c, "bag-view");
  const stock = [2, 2, 2, 2, 3, 3, 5, 3].map((rarity, index) => ({
    rarity,
    bucket: rarity === 5 ? 3 : rarity,
    slot: "weapon",
    level: 50,
    protected: index === 7
  }));
  const plan = c.RiftForecast.forecast({ stock, odds: { weapon4: 0.5 } }, "weapon", 4, 10, 25);
  assert.deepEqual(
    Array.from(plan.steps, (x) => [x.to, x.missing, x.adjusted]),
    [
      [3, 0, 1],
      [4, 1, 0.75]
    ]
  );
  assert.ok(Number.isFinite(plan.total) && plan.total > 0);
  const second = c.RiftForecast.forecast({ stock, odds: { weapon4: 0.5 } }, "weapon", 6, 10, -5);
  assert.equal(second.steps.at(-1).from, 4);
  assert.equal(second.steps.at(-1).adjusted, null);
  assert.equal(second.steps.at(-2).adjusted, 0.45);
});
test("fila recusa a receita se o teto mudar após selecionar o lote", async () => {
  const { state, w, actions, ctx } = laboratory(
    { autoCraft: true, craftMode: 1, craft_helmet: true, craftTier_2: true },
    20
  );
  Object.assign(state, { autoFuse: true, maxFuseRarity: 3, fuseSlotsEnabled: { helmet: true } });
  state.lastCharacterSnapshot.items.pop();
  let checked = false;
  const send = ctx.postAndWait;
  ctx.postAndWait = async (type, result, extra, ...rest) => {
    if (type === "RIFTSTREAM_CRAFT_EXECUTE") {
      state.maxFuseRarity = 2;
      assert.equal(w.validate(type, extra), false);
      checked = true;
      return { ok: false, aborted: true };
    }
    return send(type, result, extra, ...rest);
  };
  await w.automate();
  assert.equal(checked, true);
  assert.equal(actions.length, 0);
});

test("simulador lê chances com forja desligada e renova apenas o histórico expirado", async () => {
  const { c, ctx, state } = game();
  state.autoFuse = false;
  load(c, "bag-view");
  const calls = [];
  let now = 100;
  c.Date = { now: () => now };
  ctx.postAndWait = async (type, _, extra) => {
    assert.ok(extra.manual);
    calls.push(type);
    return {
      ok: true,
      body:
        type === "RIFTSTREAM_WIKI"
          ? { fuseCelestialChance: 0.2 }
          : { items: [{ slot: "helmet", target: 8, fails: 6 }], step: 0.02 }
    };
  };
  const data = await c.RiftPlan.loadOdds(ctx, 1, true);
  assert.equal(data.odds.helmet8, 0.2);
  assert.equal(data.bonuses.helmet8, 0.1);
  assert.equal(data.bonuses.weapon8, 0);
  assert.equal(data.odds.helmet6, null);
  const step = c.RiftForecast.forecast({ ...data, stock: [] }, "helmet", 8, 1, 25).steps.at(-1);
  assert.equal(step.adjusted, 0.55);
  await c.RiftPlan.loadOdds(ctx, 1, true);
  assert.equal(calls.length, 2);
  now += 15000;
  await c.RiftPlan.loadOdds(ctx, 1, true);
  assert.deepEqual(calls, ["RIFTSTREAM_WIKI", "RIFTSTREAM_STREAKS", "RIFTSTREAM_STREAKS"]);
});
test("falha ou ausência do histórico preserva a chance base sem inventar bônus", async () => {
  for (const fail of [true, false]) {
    const { c, ctx } = game();
    load(c, "bag-view");
    ctx.postAndWait = async (type) => {
      if (type === "RIFTSTREAM_WIKI") return { ok: true, body: { fuseEpicChance: 0.45 } };
      if (fail) throw Error("timeout");
      return { ok: true, body: {} };
    };
    const data = await c.RiftPlan.loadOdds(ctx, 1, true);
    assert.equal(data.historyFailed, fail);
    assert.equal(data.bonuses.helmet4, null);
    const step = c.RiftForecast.forecast({ ...data, stock: [] }, "helmet", 4, 1, -5).steps.at(-1);
    assert.equal(step.adjusted, 0.4);
    assert.equal(step.streak, null);
  }
});
test("falha na wiki não exibe chance falsa e permite nova tentativa", async () => {
  const { c, ctx } = game();
  let fail = true;
  ctx.postAndWait = async (type) => {
    if (type !== "RIFTSTREAM_WIKI") return { ok: true, body: { items: [] } };
    if (fail) throw Error("timeout");
    return { ok: true, body: { fuseCelestialChance: 0 } };
  };
  const data = await c.RiftPlan.loadOdds(ctx, 1, true);
  assert.equal(data.wikiFailed, true);
  assert.equal(data.odds.helmet8, null);
  fail = false;
  assert.equal((await c.RiftPlan.loadOdds(ctx, 1, true)).odds.helmet8, 0);
});
test("simulador descarta leitura se o personagem mudar durante a consulta", async () => {
  const { c, ctx } = game();
  ctx.postAndWait = async () => {
    c.RiftPlan.invalidate();
    return { ok: true, body: { items: [] } };
  };
  assert.equal(await c.RiftPlan.loadOdds(ctx, 1, true), false);
});

test("condições de forja mostram o valor exigido e param no primeiro impedimento", () => {
  const { c, state, ctx } = game();
  state.masterEnabled = true;
  state.forgeStreaks = { [JSON.stringify([null, "", ""])]: 2 };
  state.options.lossLimit = 2;
  const checks = [];
  const entries = c.RiftControl.diagnose(state, ctx, {}, checks);
  const last = checks.filter((r) => r.group === "Forja").at(-1);
  assert.match(entries.Forja, /perdas/);
  assert.equal(last.current, 2);
  assert.equal(last.required, "< 2");
  assert.equal(last.ok, false);
});

test("cancelamento identificado devolve todos os recursos na hora original uma única vez", async () => {
  const { send, intent, store, tick } = worker();
  const req = intent({ gold: 30, items: 2, gems: 4, scrolls: 1 });
  assert.ok((await send(req)).ok);
  assert.equal((await send(req)).ok, false);
  assert.equal(store.riftLedger.hours[0].gold, 30);
  const cancel = { action: "cancel", id: req.id };
  assert.equal((await send(cancel, 2)).ok, false);
  tick(3600000);
  store.advanced.conservative = false;
  assert.ok((await send(cancel)).ok);
  assert.ok((await send(cancel)).ok);
  for (const key of ["gold", "items", "gems", "scrolls"]) assert.equal(store.riftLedger.hours[0][key], 0);
  assert.equal(store.riftPendingWrite, null);
});
test("cancelamento anterior à reserva atrasada e repetição de conclusão são idempotentes", async () => {
  const { send, intent, store } = worker();
  const req = intent({ gold: 12 });
  await send({ action: "cancel", id: req.id });
  assert.equal((await send(req)).ok, false);
  const second = intent({ gold: 50 });
  assert.ok((await send(second)).ok);
  for (const action of ["finish", "finish", "cancel"]) assert.ok((await send({ action, id: second.id })).ok);
  assert.equal(store.riftLedger.hours[0].gold, 50);
});
test("nova executora aguarda o prazo e reconcilia sem estornar uma tentativa incerta", async () => {
  const { send, intent, store, tick } = worker();
  const req = intent({ gold: 60 });
  assert.ok((await send(req)).ok);
  const reconcile = { action: "reconcile", id: req.id };
  assert.equal((await send(reconcile, 2)).ok, false);
  tick(15001);
  assert.equal((await send(intent({ gold: 5 }), 2)).pending.id, req.id);
  assert.ok((await send(reconcile, 2)).ok);
  assert.equal((await send(intent({ gold: 41 }), 2)).ok, false);
  assert.equal(store.riftLedger.hours[0].gold, 60);
});
test("mesmo sem modo conservador duelos e missões respeitam a escrita pendente", async () => {
  const { send, intent, store } = worker();
  store.advanced.conservative = false;
  assert.ok((await send({ ...intent(), budget: null })).ok);
  assert.equal((await send({ ...intent(), budget: false }, 2)).ok, false);
  assert.equal(store.riftLedger, undefined);
});
test("fila cancela antes de postMessage e conserva o débito após envio incerto", async () => {
  const { c, state } = game();
  load(c, "request-manager");
  state.options.conservative = true;
  const events = [];
  c.location = { origin: "https://riftstream.com.br" };
  c.RiftExecutor = { recover: () => events.push("recover") };
  c.chrome.runtime = {
    sendMessage: async (msg) => {
      events.push(msg.action);
      return { ok: true };
    }
  };
  const manager = c.createRequestManager({
    state,
    session: { isEpochCurrent: () => true },
    inventory: { needsRefresh: () => false, validateOperation: () => true, invalidateSnapshot() {} }
  });
  c.RiftStreamStorage = { get: async () => ({ masterEnabled: false }) };
  const attempt = () => manager.postAndWait("RIFTSTREAM_ENHANCE_EXECUTE", "RESULT", { cost: 2 });
  await manager.postAndWait("RIFTSTREAM_TRIGGER_FUSE", "RESULT", { cost: 1 });
  assert.deepEqual(events.splice(0), ["reserve", "cancel"]);
  c.postMessage = () => {
    throw Error("clone");
  };
  assert.ok((await attempt()).aborted);
  assert.deepEqual(events.splice(0), ["reserve", "cancel"]);
  c.postMessage = (msg) => {
    events.push("post");
    setImmediate(() => manager.resolvePendingMessage({ ...msg, type: "RESULT", status: 503, ok: false }));
  };
  assert.ok((await attempt()).outcomeUnknown);
  assert.deepEqual(events.splice(0), ["reserve", "post", "recover"]);
  const pending = attempt();
  await new Promise(setImmediate);
  manager.cancelPendingWaits("freeze");
  assert.ok((await pending).outcomeUnknown);
  assert.deepEqual(events, ["reserve", "post", "recover"]);
});
test("timeout local de autorização solicita cancelamento sem enviar a operação", async () => {
  const { c } = game();
  const events = [];
  let expire;
  c.setTimeout = (fn) => {
    expire = fn;
    return 1;
  };
  c.clearTimeout = () => {};
  c.chrome.runtime = {
    sendMessage: (msg) => {
      events.push([msg.action, msg.id]);
      return msg.action === "reserve" ? new Promise(() => {}) : Promise.resolve({ ok: true });
    }
  };
  const pending = c.RiftControl.authorize("RIFTSTREAM_ENHANCE_EXECUTE", { cost: 2 }, { id: "abc" }, true);
  expire();
  assert.equal(await pending, false);
  assert.deepEqual(events, [
    ["reserve", "abc"],
    ["cancel", "abc"]
  ]);
});
test("desligar o bot bloqueia novas autorizações mas permite concluir o cancelamento", async () => {
  const { send, store, intent } = worker();
  const req = intent({ gold: 10 });
  assert.ok((await send(req)).ok);
  store.masterEnabled = false;
  assert.ok((await send({ action: "cancel", id: req.id })).ok);
  assert.equal((await send(intent({ gold: 10 }))).ok, false);
  assert.equal(store.riftLedger.hours[0].gold, 0);
});

test("sequência da forja segue o personagem, o perfil e a sessão entre executoras", async () => {
  const { intent, send, store, reset, start } = worker();
  store.advanced.lossLimit = 2;
  const a = '["A","warrior","Farm"]',
    b = '["B","warrior","Farm"]',
    other = '["A","warrior","Outro"]';
  const attempt = async (scope, forgeResult, tab = 1, roll = true) => {
    const req = { ...intent(), forge: { scope, roll } };
    if (!(await send(req, tab)).ok) return false;
    const finish = { action: "finish", id: req.id, forgeResult };
    await send(finish, tab);
    await send(finish, tab);
    return true;
  };
  assert.ok(await attempt(a, "protegida"));
  assert.ok(await attempt(a, "sucesso", 1, false));
  assert.ok(await attempt(a, "indeterminado"));
  assert.equal(store.riftForgeStreaks[a], 1);
  assert.ok(await attempt(a, "perda", 2));
  assert.equal(await attempt(a, "sucesso", 2), false);
  assert.equal(store.riftForgeStreaks[a], 2);
  assert.ok(await attempt(b, "perda"));
  assert.ok(await attempt(other, "perda"));
  assert.ok(await attempt(other, "sucesso"));
  assert.equal(store.riftForgeStreaks[other], undefined);
  assert.equal(store.riftForgeStreaks[b], 1);
  assert.ok((await reset()).ok);
  assert.deepEqual(store.riftForgeStreaks, {});
  assert.ok(await attempt(a, "perda"));
  start();
  await new Promise(setImmediate);
  assert.deepEqual(store.riftForgeStreaks, {});
});
test("prévia da alquimia escolhe a mesma primeira ação sem avançar o rodízio", async () => {
  const { w, actions, lab } = laboratory(labPrefs, 2);
  await w.prepare();
  const first = w.nextStep(lab(), new Set());
  assert.equal(first.plan.slot, "ring");
  assert.equal(w.nextStep(lab(), new Set()).plan.index, first.plan.index);
  assert.equal(actions.length, 0);
  await w.automate();
  assert.equal(actions[0].slot, first.plan.slot);
});
test("confirmação antiga não libera uma reserva mais recente em outra aba", async () => {
  const { send, intent, store } = worker();
  const a = intent({ gold: 10 }),
    b = intent({ gold: 20 });
  assert.ok((await send(a)).ok);
  assert.ok((await send({ action: "finish", id: a.id })).ok);
  assert.ok((await send(b, 2)).ok);
  assert.equal((await send({ action: "reconcile", id: a.id })).ok, false);
  assert.equal(store.riftPendingWrite.id, b.id);
  assert.equal(store.riftLedger.hours[0].gold, 30);
});
test("criação em lotes revalida a quantidade a cada resposta e para na reserva", async () => {
  const { w, state, actions } = laboratory(
    { ...labPrefs, recycle: false, batchCraft: true, craftLot: 4, fragmentReserve: 3 },
    23
  );
  state.lastCharacterSnapshot.chests = 1;
  await w.automate();
  assert.deepEqual(
    actions.map((p) => p.qty),
    [4, 4, 2]
  );
  assert.equal(state.lastCharacterSnapshot.items.length, 14);
});
test("transferência seletiva para baú protegido retira os doadores da reciclagem", async () => {
  const { w, state, actions } = laboratory({
    ...labPrefs,
    autoCraft: false,
    sortChests: true,
    chest_helmet: 2,
    protectChest2: true
  });
  state.lastCharacterSnapshot.chests = 2;
  await w.prepare();
  await w.organize();
  await w.automate();
  assert.equal(actions.length, 1);
  assert.equal(actions[0].chest, 1);
  assert.equal(actions[0].itemIds.length, 4);
  assert.ok(state.lastCharacterSnapshot.items.every((i) => !w.recyclable(i)));
});
