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
  s.options.goalGem5 = 1;
  s.lastCharacterSnapshot.gems = [
    { type: "ruby", tier: 4, count: 8, combineCost: 25 },
    { type: "ruby", tier: 5, count: 1 }
  ];
  const ctx = { getState: () => s, isItemUnavailable: () => false };
  assert.match(d.simulate(s, ctx).join(" "), /2 × 4 gemas · 50 ouro · roleta/);
  assert.equal(s.achievements, undefined);
  assert.equal(d.paused(s, "autoSupremeGems"), true);
});
