const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  validateManifest,
  validateMatchPattern,
  hostPatternCovers
} = require("../scripts/validate-manifest.cjs");

const root = path.resolve(__dirname, "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));

test("manifest atual passa na validação estrutural e de arquivos referenciados", () => {
  const result = validateManifest(root, manifest);
  assert.deepEqual(result.errors, []);
});

test("validador reconhece padrões de host e cobertura de permissões", () => {
  assert.equal(validateMatchPattern("https://riftstream.com.br/*"), true);
  assert.equal(validateMatchPattern("not-a-match-pattern"), false);
  assert.equal(hostPatternCovers("https://*.example.com/*", "https://app.example.com/*"), true);
  assert.equal(hostPatternCovers("https://example.com/*", "https://app.example.com/*"), false);
});

test("validador detecta arquivo de content script inexistente", () => {
  const invalid = structuredClone(manifest);
  invalid.content_scripts[0].js.push("missing-file.js");
  const result = validateManifest(root, invalid);
  assert.ok(result.errors.some((message) => message.includes("missing-file.js")));
});

test("validador detecta versão inválida e host permission ausente", () => {
  const invalid = structuredClone(manifest);
  invalid.version = "2.x";
  invalid.host_permissions = [];
  const result = validateManifest(root, invalid);
  assert.ok(result.errors.some((message) => message.includes("version")));
  assert.ok(result.errors.some((message) => message.includes("não está coberto por host_permissions")));
});

test("validador detecta placeholder de ID Gecko", () => {
  const invalid = structuredClone(manifest);
  invalid.browser_specific_settings.gecko.id = "extension@example.com-placeholder";
  const result = validateManifest(root, invalid);
  assert.ok(result.errors.some((message) => message.includes("gecko.id")));
});

test("Chromium MV3 rejeita scripts legados mesmo com service worker presente", () => {
  assert.deepEqual(manifest.background, { service_worker: "background.js" });
  const bad = { ...manifest, background: { ...manifest.background, scripts: ["history.js"] } };
  assert.ok(validateManifest(root, bad).errors.some((e) => e.includes("background.scripts")));
});

test("o worker carrega o histórico e registra os listeners sem scripts do manifesto", () => {
  const vm = require("node:vm");
  let message, alarm;
  const ctx = vm.createContext({
    console,
    chrome: {
      alarms: {
        get: async () => true,
        onAlarm: {
          addListener: (f) => {
            alarm = f;
          }
        }
      },
      runtime: {
        onMessage: {
          addListener: (f) => {
            message = f;
          }
        }
      }
    }
  });
  const run = (file) => vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), ctx);
  ctx.importScripts = (...files) => {
    assert.deepEqual(files, ["routes.js", "history.js"]);
    files.forEach(run);
    ctx.RiftHistory.transact = async () => {};
  };
  run(manifest.background.service_worker);
  assert.equal(typeof ctx.RiftHistory.normalize, "function");
  assert.equal(typeof message, "function");
  assert.equal(typeof alarm, "function");
});
