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
  s.forgeLosses = 2;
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
  assert.match(d.simulate(s, ctx).join(" "), /2 × 4 gemas · 50 ouro · roleta/);
  assert.equal(s.achievements, undefined);
  s.options.goalGem5 = 1;
  assert.match(d.simulate(s, ctx).join(" "), /Supremas · meta atingida/);
  assert.doesNotMatch(d.simulate(s, ctx).join(" "), /2 × 4 gemas/);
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
