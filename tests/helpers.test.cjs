const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function loadModules(files) {
  const context = vm.createContext({ window: {}, document: { hidden: false, hasFocus: () => true } });
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    new vm.Script(source, { filename: file }).runInContext(context);
  }
  return context.window;
}

test('clampRarity normaliza limites e usa fallback para entrada inválida', () => {
  const w = loadModules(['constants.js', 'helpers-core.js']);
  const h = w.RiftStreamHelpersCore;
  assert.equal(h.clampRarity(-10), 0);
  assert.equal(h.clampRarity(99), 8);
  assert.equal(h.clampRarity('inválido', 2), 2);
  assert.equal(h.clampRarity('4'), 4);
});

test('raridade Celestial é permitida apenas para armas', () => {
  const w = loadModules(['constants.js', 'helpers-core.js']);
  const h = w.RiftStreamHelpersCore;
  assert.equal(h.supportsRarityForSlot(8, 'weapon'), true);
  assert.equal(h.supportsRarityForSlot(8, 'armor'), false);
  assert.equal(h.supportsRarityForSlot(7, 'armor'), true);
  assert.equal(h.supportsRarityForSlot(Number.NaN, 'weapon'), false);
});

test('raridade Evento usa bucket Épico na fusão', () => {
  const w = loadModules(['constants.js', 'helpers-core.js']);
  const h = w.RiftStreamHelpersCore;
  assert.equal(h.normalizeFusionRarity(5, 'armor'), 3);
  assert.equal(h.getRequiredCountByFusionBucket(3), 4);
  assert.equal(h.normalizeFusionRarity(8, 'ring'), null);
});

test('snapshot e gold aceitam payload direto e aninhado', () => {
  const w = loadModules(['constants.js', 'helpers-core.js']);
  const h = w.RiftStreamHelpersCore;
  const direct = { gold: 120, statCosts: { str: 10 } };
  const nested = { character: direct };
  assert.equal(h.extractCharacterSnapshot(direct), direct);
  assert.equal(h.extractCharacterSnapshot(nested), direct);
  assert.equal(h.extractCharacterSnapshot({ gold: '120' }), null);
  assert.equal(h.extractGoldOnly(nested), 120);
  assert.equal(h.extractGoldOnly({ gold: Number.NaN }), null);
});

test('identificação de gema reconhece nomes e chaves do inventário', () => {
  const w = loadModules(['constants.js', 'helpers-core.js']);
  const resolve = w.RiftStreamHelpersCore.resolveGemTypeFromEntry;
  assert.equal(resolve({ name: 'Ruby polished' }), 'ruby');
  assert.equal(resolve({ type: 'SAPPHIRE' }), 'sapphire');
  assert.equal(resolve({}, 'topaz'), 'topaz');
  assert.equal(resolve({ name: 'fragmento misterioso' }), null);
});
