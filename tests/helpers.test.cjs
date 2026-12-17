const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "../dist/extension");

function loadModules(files) {
  const context = vm.createContext({ window: {}, document: { hidden: false, hasFocus: () => true } });
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    new vm.Script(source, { filename: file }).runInContext(context);
  }
  return context.window;
}

test("clampRarity normaliza limites e usa fallback para entrada inválida", () => {
  const w = loadModules(["constants.js", "helpers-core.js"]);
  const h = w.RiftStreamHelpersCore;
  assert.equal(h.clampRarity(-10), 0);
  assert.equal(h.clampRarity(99), 8);
  assert.equal(h.clampRarity("inválido", 2), 2);
  assert.equal(h.clampRarity("4"), 4);
});

test("raridade Celestial é permitida em todos os slots", () => {
  const w = loadModules(["constants.js", "helpers-core.js"]);
  const h = w.RiftStreamHelpersCore;
  assert.equal(h.supportsRarityForSlot(8, "weapon"), true);
  assert.equal(h.supportsRarityForSlot(8, "armor"), true);
  assert.equal(h.supportsRarityForSlot(7, "armor"), true);
  assert.equal(h.supportsRarityForSlot(Number.NaN, "weapon"), false);
});

test("raridade Evento usa bucket Épico na fusão", () => {
  const w = loadModules(["constants.js", "helpers-core.js"]);
  const h = w.RiftStreamHelpersCore;
  assert.equal(h.normalizeFusionRarity(5, "armor"), 3);
  assert.equal(h.getRequiredCountByFusionBucket(3), 4);
  assert.equal(h.normalizeFusionRarity(8, "ring"), 8);
});

test("inventário exige saldo finito e itens em respostas diretas ou aninhadas", () => {
  const w = loadModules(["constants.js", "helpers-core.js"]);
  const h = w.RiftStreamHelpersCore;
  const direct = { gold: 120, items: [], statCosts: { str: 10 } };
  const nested = { character: direct };
  assert.equal(h.extractInventorySnapshot(direct), direct);
  assert.equal(h.extractInventorySnapshot(nested), direct);
  assert.equal(h.extractInventorySnapshot({ gold: "120" }), null);
  assert.equal(h.extractInventorySnapshot({ gold: 120 }), null);
  assert.equal(h.extractInventorySnapshot({ gold: Number.NaN, items: [] }), null);
});

test("identificação de gema reconhece nomes e chaves do inventário", () => {
  const w = loadModules(["constants.js", "helpers-core.js"]);
  const resolve = w.RiftStreamHelpersCore.resolveGemTypeFromEntry;
  assert.equal(resolve({ name: "Ruby polished" }), "ruby");
  assert.equal(resolve({ type: "SAPPHIRE" }), "sapphire");
  assert.equal(resolve({}, "topaz"), "topaz");
  assert.equal(resolve({ name: "fragmento misterioso" }), null);
});
