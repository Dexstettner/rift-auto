const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "../dist/extension");

test("manifest references existing scripts and popup assets", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  for (const file of manifest.content_scripts.flatMap((x) => x.js)) {
    assert.ok(fs.existsSync(path.join(root, file)), `missing content script: ${file}`);
  }
  assert.ok(fs.existsSync(path.join(root, manifest.action.default_popup)));
  for (const icon of Object.values(manifest.icons)) assert.ok(fs.existsSync(path.join(root, icon)));
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
});

test("all JavaScript files parse", () => {
  const files = fs.readdirSync(root).filter((x) => x.endsWith(".js"));
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    assert.doesNotThrow(() => new vm.Script(source, { filename: file }), file);
  }
});

test("mission claim filter accepts only completed and unclaimed daily/weekly missions", () => {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, "missions.js"), "utf8"), context);
  const extract = context.window.RiftStreamMissions.extractClaimableMissionsFromData;
  const result = extract({
    daily: [
      { period: "daily", slot: 1, done: true, claimed: false },
      { period: "daily", slot: 2, done: true, claimed: true },
      { period: "daily", slot: 3, done: false, claimed: false }
    ],
    weekly: [{ period: "weekly", slot: 4, done: true, claimed: false }]
  });
  assert.equal(result.length, 2);
  assert.deepEqual(
    Array.from(result, (x) => x.slot),
    [1, 4]
  );
});

test("manifest Gecko identifier is no longer a template placeholder", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  assert.doesNotMatch(manifest.browser_specific_settings.gecko.id, /seuusuario|example|placeholder/i);
});
