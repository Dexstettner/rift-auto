const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateManifest, validateMatchPattern, hostPatternCovers } = require('../scripts/validate-manifest.cjs');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

test('manifest atual passa na validação estrutural e de arquivos referenciados', () => {
  const result = validateManifest(root, manifest);
  assert.deepEqual(result.errors, []);
});

test('validador reconhece padrões de host e cobertura de permissões', () => {
  assert.equal(validateMatchPattern('https://riftstream.com.br/*'), true);
  assert.equal(validateMatchPattern('not-a-match-pattern'), false);
  assert.equal(hostPatternCovers('https://*.example.com/*', 'https://app.example.com/*'), true);
  assert.equal(hostPatternCovers('https://example.com/*', 'https://app.example.com/*'), false);
});

test('validador detecta arquivo de content script inexistente', () => {
  const invalid = structuredClone(manifest);
  invalid.content_scripts[0].js.push('missing-file.js');
  const result = validateManifest(root, invalid);
  assert.ok(result.errors.some((message) => message.includes('missing-file.js')));
});

test('validador detecta versão inválida e host permission ausente', () => {
  const invalid = structuredClone(manifest);
  invalid.version = '2.x';
  invalid.host_permissions = [];
  const result = validateManifest(root, invalid);
  assert.ok(result.errors.some((message) => message.includes('version')));
  assert.ok(result.errors.some((message) => message.includes('não está coberto por host_permissions')));
});

test('validador detecta placeholder de ID Gecko', () => {
  const invalid = structuredClone(manifest);
  invalid.browser_specific_settings.gecko.id = 'extension@example.com-placeholder';
  const result = validateManifest(root, invalid);
  assert.ok(result.errors.some((message) => message.includes('gecko.id')));
});
