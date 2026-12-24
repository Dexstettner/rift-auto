const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
/** @returns {object} Ciclo local sem acesso à rede ou à conta. */
function fixture() {
  const c = vm.createContext({
    structuredClone: globalThis.structuredClone,
    RiftStreamStorage: { set: async () => {} },
    RiftWorkshop: { blocked: (id) => id === "preset" }
  });
  c.window = c;
  for (const f of [
    "constants",
    "helpers-core",
    "helpers-scrolls",
    "automation",
    "stats",
    "control",
    "planner",
    "fusion",
    "enhance",
    "gems-high",
    "profiles",
    "decisions"
  ])
    vm.runInContext(fs.readFileSync(path.resolve(__dirname, "../dist/extension", f + ".js"), "utf8"), c);
  const items = Array.from({ length: 3 }, (_, n) => ({
    name: "Espada " + n,
    id: String(n),
    slot: "weapon",
    rarity: 1,
    itemLevel: 10
  }));
  const s = {
    options: {},
    autoFuse: true,
    maxFuseRarity: 3,
    fuseSlotsEnabled: { weapon: true },
    lastCharacterSnapshot: { cls: "archer", gold: 10000, items }
  };
  const ctx = {
    getState: () => s,
    isItemUnavailable: () => false,
    markItemsInflight: () => assert.fail("reserva real")
  };
  return { c, d: c.RiftDecisions, s, ctx, items };
}
test("prioridade reserva peça mesmo sem lote e respeita teto global e local", () => {
  const { d, s, items } = fixture();
  items.length = 1;
  s.options = {
    reservePriority: true,
    rank_autoFuse: 1,
    maxFuseRarity_weapon: 8,
    chance_weapon: 10,
    minChance: 35
  };
  assert.equal(d.reserved(s, items[0], "autoEnhance"), true);
  assert.equal(d.chance(s, "weapon"), 35);
  assert.equal(d.limit(s, "maxFuseRarity", "weapon"), 3);
  s.options.maxFuseRarity_weapon = 1;
  assert.equal(d.reserved(s, items[0], "autoEnhance"), false);
});
test("simulação não reserva itens nem inclui favoritos e presets", () => {
  const { d, s, ctx, items } = fixture();
  const before = JSON.stringify(s);
  assert.match(d.simulate(s, ctx).join(" "), /Raro/);
  assert.equal(JSON.stringify(s), before);
  items[0].favorite = true;
  assert.equal(d.simulate(s, ctx).length, 1);
  items[0].favorite = false;
  items[0].id = "preset";
  assert.equal(d.simulate(s, ctx).length, 1);
});
test("metas ficam concluídas por classe sem interromper outros ciclos", () => {
  const { d, s } = fixture();
  s.options = { goalForge: 1, lossLimit: 2 };
  assert.equal(d.paused(s, "autoFuse"), true);
  s.lastCharacterSnapshot.items = [];
  assert.equal(d.paused(s, "autoFuse"), true);
  assert.equal(d.paused(s, "autoEnhance"), false);
  s.lastCharacterSnapshot.cls = "cleric";
  assert.equal(d.paused(s, "autoFuse"), false);
  s.forgeStreaks = { [JSON.stringify([null, "cleric", ""])]: 2 };
  assert.equal(d.paused(s, "autoFuse"), true);
});
test("perfis validam ordem e tetos por equipamento", () => {
  const { c } = fixture(),
    p = c.RiftProfiles;
  const data = p.snapshot({
    advanced: { rank_autoFuse: 1, goalForge: 8, maxFuseRarity_weapon: -1, saveLuck: true }
  });
  assert.equal(p.unpack(p.pack(data)).settings.advanced.goalForge, 8);
  assert.throws(() => p.snapshot({ advanced: { goalForge: 5 } }));
  assert.throws(() => p.snapshot({ advanced: { chance_weapon: 101 } }));
});
test("ordenação por custo e preservação de pergaminhos", () => {
  const { c, s, ctx, items } = fixture();
  s.options = { forgeOrder: 1, saveLuck: true };
  s.fuseSlotsEnabled.ring = true;
  items.push(...items.map((i) => ({ ...i, id: i.id + "r", slot: "ring", itemLevel: 1 })));
  assert.match(c.RiftDecisions.simulate(s, ctx)[1], /ouro/);
  assert.equal(
    c.RiftStreamFusion.buildFusionBatches({ items }, { ...ctx, markItemsInflight() {} }, 1)[0].slot,
    "ring"
  );
  assert.equal(
    c.RiftStreamHelpersScrolls.pickScrollFromPool([{ id: "s", remainingCount: 1 }], "any", new Map(), ctx),
    null
  );
});

test("prévia de gemas informa lotes e custo sem concluir a meta", () => {
  const { d, s } = fixture();
  s.autoSupremeGems = true;
  s.supremeGemsEnabled = { ruby: true };
  s.options.goalGem5 = 2;
  s.lastCharacterSnapshot.gems = [
    { type: "ruby", tier: 4, count: 8, combineCost: 25 },
    { type: "ruby", tier: 5, count: 1 }
  ];
  const ctx = { getState: () => s, isItemUnavailable: () => false };
  assert.match(d.simulate(s, ctx).join(" "), /4 gemas · 25 ouro · roleta · 2 lote/);
  assert.equal(s.achievements, undefined);
  s.options.goalGem5 = 1;
  assert.match(d.simulate(s, ctx).join(" "), /Supremas · meta atingida/);
  assert.doesNotMatch(d.simulate(s, ctx).join(" "), /4 gemas · 25 ouro/);
  assert.equal(s.achievements, undefined);
  assert.equal(d.paused(s, "autoSupremeGems"), true);
});

test("Ciclo, diagnóstico e simulação concordam sem reservas ou gravações na prévia", async () => {
  const { c, d, s, ctx } = fixture();
  s.masterEnabled = true;
  s.options.goalForge = 1;
  c.RiftWorkshop.ready = () => true;
  c.RiftWorkshop.prepare = async () => {};
  const rows = { weapon: { eligible: 3 } };
  assert.match(c.RiftControl.diagnose(s, ctx, rows).Forja, /Meta atingida/);
  assert.match(d.simulate(s, ctx).join(" "), /meta atingida/);
  assert.equal(s.achievements, undefined);
  let calls = 0;
  c.RiftStreamFusion.runForgeLoop = async () => {
    calls++;
  };
  c.RiftStreamContentStorage = { initStorageSync() {} };
  c.RiftStreamContentState = {
    state: s,
    botCtx: ctx,
    locks: {},
    isEpochCurrent: () => true,
    logError: assert.fail
  };
  c.RiftStreamGemsLow = {};
  c.addEventListener = () => {};
  c.RiftControl.publish = () => {};
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, "../dist/extension/content.js"), "utf8"), c);
  await c.RiftStreamContentMain.runCharacterCycle();
  assert.equal(calls, 0);
  assert.ok(s.achievements);
  s.options.goalForge = 0;
  assert.match(c.RiftControl.diagnose(s, ctx, rows).Forja, /Pronta/);
  assert.match(d.simulate(s, ctx).join(" "), /Raro/);
  await c.RiftStreamContentMain.runCharacterCycle();
  assert.equal(calls, 1);
});
test("Plano respeita o limite de sorte, a reserva de ouro e a ordem de atributos", () => {
  const { d, s, ctx } = fixture();
  s.autoStatLevelUp = true;
  s.statsEnabled = { str: true, luk: true };
  Object.assign(s.lastCharacterSnapshot, { statCosts: { str: 20, luk: 1 }, statLevels: { luk: 100 } });
  s.options.reserve = 9990;
  assert.equal(d.plan(s, ctx, "autoStatLevelUp").code, "NO_CANDIDATE");
  s.options.reserve = 9980;
  assert.match(d.simulate(s, ctx).join(" "), /str · 20 ouro/);
  s.observer = true;
  assert.equal(d.plan(s, ctx, "autoStatLevelUp", true).code, "OBSERVER");
});
test("prévia desconta lotes anteriores e o uso real do período sem alterar inventário ou orçamento", () => {
  const { c, s, d, ctx, items } = fixture();
  const cost = c.RiftPlan.cost(items, 2);
  items.push(...items.map((i) => ({ ...i, id: "b" + i.id })));
  s.lastCharacterSnapshot.gold = cost * 2;
  s.options.reserve = 1;
  const lines = d.simulate(s, ctx);
  assert.match(lines[2], /bloqueado · Saldo/);
  assert.equal(s.lastCharacterSnapshot.gold, cost * 2);
  s.options = { conservative: true, cap_gold: cost * 3, cap_items: 8, cap_gems: 0, cap_scrolls: 0 };
  s.ledger = { hours: [{ at: Date.now(), items: 3, gold: 0, gems: 0, scrolls: 0 }] };
  const before = JSON.stringify(s);
  assert.match(d.simulate(s, ctx)[2], /Limite do período atingido para equipamentos/);
  assert.equal(JSON.stringify(s), before);
});
test("mínimo da forja usa o mesmo bônus na execução e prévia e respeita a validade da consulta", async () => {
  const { c, s, d, ctx, items } = fixture();
  items.push({ ...items[0], id: "four" });
  for (const i of items) i.rarity = 3;
  s.maxFuseRarity = 4;
  s.options.minChance = 60;
  assert.match(d.simulate(s, ctx)[1], /Chance da forja indisponível/);
  ctx.isEpochCurrent = () => true;
  ctx.checkUnauthorizedResult = () => false;
  ctx.logInfo = () => {};
  let reads = 0;
  ctx.postAndWait = async (type) => {
    reads++;
    return {
      ok: true,
      body: type.endsWith("WIKI")
        ? { fuseEpicChance: 0.5 }
        : { step: 0.02, items: [{ target: 4, slot: "weapon", fails: 2 }] }
    };
  };
  await c.RiftPlan.loadOdds(ctx, 1);
  const before = JSON.stringify(s);
  const lines = d.simulate(s, ctx);
  assert.match(lines[1], /54%.*bloqueado/);
  assert.equal(JSON.stringify(s), before);
  const batch = { slot: "weapon", rarity: 3, itemIds: items.map((i) => i.id) };
  assert.equal(await c.RiftPlan.plan(ctx, 1, batch), false);
  assert.equal(batch.estimatedChance, 0.54);
  assert.equal(reads, 2);
  s.options.minChance = 54;
  assert.match(d.simulate(s, ctx)[2], /resultado da roleta/);
});
test("perdas sem ID usam classe e perfil sem atingir outra classe ou um personagem identificado", () => {
  const { s, d } = fixture();
  s.options.lossLimit = 1;
  s.forgeStreaks = { [JSON.stringify([null, "archer", ""])]: 1 };
  assert.ok(d.forgePaused(s));
  s.profileBook = { active: "Economia" };
  assert.equal(d.forgePaused(s), false);
  s.profileBook.active = "";
  s.lastCharacterSnapshot.characterId = "A";
  assert.equal(d.forgePaused(s), false);
  delete s.lastCharacterSnapshot.characterId;
  s.lastCharacterSnapshot.cls = "warrior";
  assert.equal(d.forgePaused(s), false);
});
test("44 Imortais formam 11 lotes para Arcano somente após liberar os tetos individuais", () => {
  const { c, s, ctx } = fixture();
  s.masterEnabled = true;
  s.maxFuseRarity = 7;
  s.lastCharacterSnapshot.items = [];
  c.RiftWorkshop.ready = () => true;
  ctx.markItemsInflight = () => {};
  for (const slot of ["weapon", "helmet", "armor", "ring"]) {
    s.fuseSlotsEnabled[slot] = true;
    s.options["maxFuseRarity_" + slot] = 6;
    for (let n = 0; n < (slot === "weapon" ? 8 : 12); n++)
      s.lastCharacterSnapshot.items.push({ id: slot + n, slot, rarity: 6, itemLevel: 170 });
  }
  const reason = () => c.RiftControl.diagnose(s, ctx, c.RiftControl.inventory(s, ctx)).Forja;
  const batches = () => {
    let items = s.lastCharacterSnapshot.items;
    const result = [];
    while (items.length) {
      const [batch] = c.RiftStreamFusion.buildFusionBatches({ items }, ctx, 1);
      if (!batch) break;
      const next = items.filter((i) => !batch.itemIds.includes(i.id));
      assert.equal(items.length - next.length, 4);
      items = next;
      result.push(batch);
    }
    return result;
  };
  assert.match(reason(), /11 lotes bloqueados pelo teto individual/);
  assert.equal(batches().length, 0);
  s.lastCharacterSnapshot.items[0].favorite = true;
  assert.match(reason(), /10 lotes bloqueados/);
  s.lastCharacterSnapshot.items[0].favorite = false;
  s.options.maxFuseRarity_weapon = -1;
  assert.equal(batches().length, 2);
  assert.match(reason(), /Pronta/);
  for (const slot of Object.keys(s.fuseSlotsEnabled)) s.options["maxFuseRarity_" + slot] = -1;
  assert.equal(batches().length, 11);
  s.maxFuseRarity = 6;
  assert.equal(batches().length, 0);
  assert.match(reason(), /Sem lote completo/);
});
