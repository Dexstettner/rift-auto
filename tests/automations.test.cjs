const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "../dist/extension");

function loadModules(files) {
  const context = vm.createContext({ window: {}, document: { hidden: false, hasFocus: () => true } });
  for (const file of ["automation.js", "planner.js", ...files]) {
    new vm.Script(fs.readFileSync(path.join(root, file), "utf8"), { filename: file }).runInContext(context);
  }
  return context.window;
}

test("fusion batches agrupam slots/raridades e ignoram equipados, bloqueados e lotes incompletos", () => {
  const w = loadModules(["constants.js", "helpers-core.js", "helpers-scrolls.js", "fusion.js"]);
  const marked = [];
  const unavailable = new Set(["locked-armor"]);
  const ctx = {
    getState: () => ({
      fuseSlotsEnabled: { weapon: true, armor: true },
      maxFuseRarity: 8,
      useLuckScroll: false,
      allowAnyScrollEverywhere: false
    }),
    isItemUnavailable: (id) => unavailable.has(id),
    markItemsInflight: (ids) => marked.push(...ids)
  };
  const items = [
    { id: "a1", slot: "armor", rarity: 0 },
    { id: "a2", slot: "armor", rarity: 0 },
    { id: "a3", slot: "armor", rarity: 0 },
    { id: "locked-armor", slot: "armor", rarity: 0 },
    { id: "equipped", slot: "armor", rarity: 0, equipped: true },
    { id: "celestial-armor", slot: "armor", rarity: 8 },
    { id: "w1", slot: "weapon", rarity: 7 },
    { id: "w2", slot: "weapon", rarity: 7 },
    { id: "w3", slot: "weapon", rarity: 7 },
    { id: "w4", slot: "weapon", rarity: 7 }
  ];

  const batches = w.RiftStreamFusion.buildFusionBatches({ items }, ctx);
  assert.equal(batches.length, 2);
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        batches.map((batch) => ({ slot: batch.slot, rarity: batch.rarity, itemIds: batch.itemIds }))
      )
    ),
    [
      { slot: "armor", rarity: 0, itemIds: ["a1", "a2", "a3"] },
      { slot: "weapon", rarity: 7, itemIds: ["w1", "w2", "w3", "w4"] }
    ]
  );
  assert.deepEqual(marked, ["a1", "a2", "a3", "w1", "w2", "w3", "w4"]);
});

test("round-robin de atributos respeita seleção e saldo disponível", () => {
  const w = loadModules(["constants.js", "helpers-core.js", "stats.js"]);
  const pick = w.RiftStreamStats.pickNextAffordableStat;
  const character = { gold: 45, statCosts: { str: 50, vit: 30, def: 20, agi: 10, luk: 5 } };
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(pick(character, { str: false, vit: true, def: true, agi: false, luk: false }, 0))
    ),
    {
      stat: "vit",
      cost: 30,
      gold: 45,
      nextIndex: 2
    }
  );
  assert.equal(pick({ gold: 4, statCosts: { str: 10 } }, {}, 0), null);
  assert.equal(pick({ gold: 100 }, {}, 0), null);
});

test("enhance seleciona um alvo por slot na ordem configurada", () => {
  const w = loadModules(["constants.js", "helpers-core.js", "helpers-scrolls.js", "enhance.js"]);
  const items = [
    { id: "ring-1", slot: "ring", equipped: true },
    { id: "weapon-1", slot: "weapon", equipped: true },
    { id: "weapon-2", slot: "weapon", equipped: true },
    { id: "armor-1", slot: "armor", equipped: false },
    { id: "helmet-1", slot: "helmet", equipped: true }
  ];
  const targets = w.RiftStreamEnhance.getEquippedTargets(items, {
    armor: false,
    helmet: true,
    weapon: true,
    ring: true
  });
  assert.deepEqual(
    Array.from(targets, (item) => item.id),
    ["helmet-1", "weapon-1", "ring-1"]
  );
});

test("enhance escolhe doadores compatíveis e exclui favoritos, equipados, pergaminhos e bloqueados", () => {
  const w = loadModules(["constants.js", "helpers-core.js", "helpers-scrolls.js", "enhance.js"]);
  const items = [
    { id: "target", slot: "weapon", rarity: 5, equipped: true },
    { id: "ok-1", slot: "weapon", rarity: 1 },
    { id: "favorite", slot: "weapon", rarity: 1, favorite: true },
    { id: "equipped", slot: "weapon", rarity: 1, equipped: true },
    { id: "other-slot", slot: "armor", rarity: 1 },
    { id: "too-rare", slot: "weapon", rarity: 4 },
    { id: "scroll", slot: "consumable", rarity: 4, name: "Pergaminho de Sorte" },
    { id: "ok-2", slot: "weapon", rarity: 2 },
    { id: "locked", slot: "weapon", rarity: 1 },
    { id: "ok-3", slot: "weapon", rarity: 3 },
    { id: "ok-4", slot: "weapon", rarity: 1 }
  ];
  const ctx = { isItemUnavailable: (id) => id === "locked" };
  const selected = w.RiftStreamEnhance.pickAvailableConsumedItems(items, items[0], new Set(), 3, ctx);
  assert.deepEqual(
    Array.from(selected, (item) => item.id),
    ["ok-1", "ok-2", "ok-3"]
  );
});

test("inventário de gemas agrega quantidades por tipo e tier", () => {
  const w = loadModules(["constants.js", "helpers-core.js", "helpers-scrolls.js", "gems-high.js"]);
  const result = w.RiftStreamGemsHigh.collectGemInventoryMap({
    gems: [
      { type: "ruby", tier: 4, count: 2, combineCost: 100 },
      { gemType: "ruby", level: 4, quantity: 3 },
      { type: "topaz", tier: 5, count: 1 }
    ]
  });
  assert.equal(result.hasInspectableGems, true);
  assert.equal(result.entries.get("ruby::4").count, 5);
  assert.equal(result.entries.get("ruby::4").combineCost, 100);
  assert.equal(result.entries.get("topaz::5").count, 1);
});

test("missões filtra apenas diárias e semanais concluídas ainda não resgatadas", () => {
  const w = loadModules(["missions.js"]);
  const result = w.RiftStreamMissions.extractClaimableMissionsFromData({
    daily: [
      { period: "daily", slot: 1, done: true, claimed: false },
      { period: "daily", slot: 2, done: true, claimed: true },
      { period: "daily", slot: 3, done: false, claimed: false },
      { period: "daily", slot: "4", done: true, claimed: false }
    ],
    weekly: [{ period: "weekly", slot: 5, done: true, claimed: false }]
  });
  assert.deepEqual(
    Array.from(result, (mission) => `${mission.period}:${mission.slot}`),
    ["daily:1", "weekly:5"]
  );
});
