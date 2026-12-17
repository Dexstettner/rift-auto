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

test("permissões limitadas a preferências, alarmes, jogo e releases", () => {
  assert.deepEqual([...manifest.permissions].sort(), ["alarms", "storage"]);
  assert.deepEqual([...manifest.host_permissions].sort(), [
    "https://api.github.com/*",
    "https://release-assets.githubusercontent.com/*",
    "https://riftstream.com.br/*"
  ]);
  for (const entry of manifest.content_scripts)
    assert.deepEqual(entry.matches, ["https://riftstream.com.br/*"]);
  assert.equal(manifest.optional_permissions, undefined);
  assert.equal(manifest.optional_host_permissions, undefined);
});

test("validador informa host duplicado e lista de URLs malformada", () => {
  const bad = structuredClone(manifest);
  bad.host_permissions.push(bad.host_permissions[0]);
  bad.content_scripts[0].matches = {};
  const { errors } = validateManifest(root, bad);
  assert.ok(errors.some((e) => e.includes("host_permissions contém entradas duplicadas")));
  assert.ok(errors.some((e) => e.includes("matches: deve ser um array")));
});

test("todos os scripts próprios têm um ponto de entrada e cada página carrega um módulo só uma vez", () => {
  const loaded = new Set(manifest.content_scripts.flatMap((c) => c.js));
  const worker = manifest.background.service_worker;
  loaded.add(worker);
  const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
  for (const [, args] of read(worker).matchAll(/importScripts\(([^)]+)\)/g)) {
    for (const [, file] of args.matchAll(/"([^"]+\.js)"/g)) loaded.add(file);
  }
  for (const html of [manifest.options_ui.page, manifest.action.default_popup]) {
    const files = [...read(html).matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(files.length, new Set(files).size);
    for (const file of files) loaded.add(file);
  }
  assert.deepEqual(
    [...loaded].sort(),
    fs
      .readdirSync(root)
      .filter((f) => f.endsWith(".js"))
      .sort()
  );
});

test("manifesto Firefox carrega dependências antes da página de fundo e mantém o original", () => {
  const { firefoxManifest } = require("../scripts/validate-manifest.cjs");
  const ff = firefoxManifest(manifest);
  assert.deepEqual(ff.background, {
    scripts: ["routes.js", "history.js", "updates.js", "update-worker.js", "session.js", "background.js"]
  });
  assert.deepEqual(manifest.background, { service_worker: "background.js" });
  assert.deepEqual(ff.permissions, manifest.permissions);
  assert.deepEqual(ff.host_permissions, manifest.host_permissions);
  assert.deepEqual(validateManifest(root, ff, "firefox").errors, []);
  assert.ok(validateManifest(root, ff).errors.length);
  assert.ok(validateManifest(root, manifest, "firefox").errors.length);
  ff.background.scripts.reverse();
  assert.ok(validateManifest(root, ff, "firefox").errors.length);
});

test("repositório rejeita a mistura do manifesto de uma versão com metadados de outra", () => {
  const { validateVersions } = require("../scripts/validate-manifest.cjs");
  const pkg = require("../package.json"),
    lock = require("../package-lock.json");
  assert.deepEqual(validateVersions(manifest, pkg, lock), []);
  const errors = validateVersions(
    { version: "3.7.0" },
    { version: "3.6.9" },
    { version: "3.6.9", packages: { "": { version: "3.6.9" } } }
  );
  assert.equal(errors.length, 3);
  assert.ok(errors.every((e) => e.includes("projeto completo")));
});
