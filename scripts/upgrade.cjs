/** @fileoverview Confere os instaladores históricos em memória sem executar scripts de build antigos. */
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const { unzipSync } = require("fflate");
const { IDBFactory, IDBKeyRange } = require("fake-indexeddb");
const indexedDB = new IDBFactory();
const { emit, collect } = require("./build.cjs");
const { archive } = require("./archive.cjs");
const { publicId, sign } = require("./signing.cjs");
const { folder } = require("../tests/install-folder.cjs");
const root = path.resolve(__dirname, "..");
const version = require("../package.json").version;
const dist = path.join(root, "dist");
const built = path.join(dist, "extension");
const signed = process.argv.includes("--signed");
const files = (dir) =>
  Object.fromEntries(
    fs.readdirSync(dir).map((name) => [name, new Uint8Array(fs.readFileSync(path.join(dir, name)))])
  );
/** @param {string} temp Diretório temporário. @param {string} tag Referência fixa.
 * @param {string} [testKey] Chave pública descartável apenas no ensaio local. @returns {string} Pasta compilada. */
function baseline(temp, tag, testKey) {
  const dir = path.join(temp, tag);
  const paths = tag === "v5.1.0" ? ["src"] : ["src", "release-keys.json"];
  const zip = execFileSync("git", ["archive", "--format=zip", "refs/tags/" + tag, ...paths], {
    cwd: root,
    maxBuffer: 16 * 1024 * 1024
  });
  for (const [name, bytes] of Object.entries(unzipSync(zip))) {
    if (name.endsWith("/")) continue;
    if (!/^(src\/[\w/-]+\.(js|css|html|png|json)|release-keys\.json)$/.test(name))
      throw Error("Entrada inválida na tag: " + name);
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  }
  if (testKey) fs.writeFileSync(path.join(dir, "release-keys.json"), JSON.stringify([testKey]));
  const out = path.join(dir, "extension");
  fs.mkdirSync(out);
  emit(collect(path.join(dir, "src")), out);
  return out;
}
/** @param {string} dir Pasta de extensão. @returns {object} Contexto isolado de teste. */
function runtime(dir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  const c = vm.createContext({
    indexedDB,
    IDBKeyRange,
    manifest,
    crypto: crypto.webcrypto,
    Uint8Array,
    TextDecoder,
    TextEncoder,
    AbortSignal,
    URL,
    structuredClone,
    chrome: { runtime: { getManifest: () => manifest } }
  });
  c.window = c;
  for (const file of [
    "updates",
    "fflate",
    "installer",
    "constants",
    "helpers-core",
    "profiles",
    "routes",
    "history"
  ])
    vm.runInContext(fs.readFileSync(path.join(dir, file + ".js"), "utf8"), c, { filename: file + ".js" });
  return c;
}
/** @param {object} previous Versão de origem. @param {object} current Destino. */
function backup(previous, current) {
  const p = previous.RiftProfiles;
  const state = p.snapshot({
    autoFuse: true,
    maxFuseRarity: 2,
    settingsScale: 110,
    advanced: {
      reserve: 750,
      conservative: true,
      period: 6,
      cap_gold: 8500,
      cap_items: 10,
      cap_gems: 4,
      cap_scrolls: 2,
      keepBest: 2,
      keepLevel: 60,
      stockMin: 1
    }
  });
  state.book.items.push({ name: "Teste", cls: "warrior", settings: state.settings });
  const active = p.snapshot(p.transition(state, "warrior"));
  const doc = p.exportV2 ? p.exportV2(active) : p.pack(active);
  const imported = current.RiftProfiles.unpack(JSON.parse(JSON.stringify(doc)));
  const roundTrip = current.RiftProfiles.unpack(
    JSON.parse(JSON.stringify(current.RiftProfiles.exportV2(imported)))
  );
  for (const restored of [imported, roundTrip]) {
    assert.deepEqual(
      JSON.parse(JSON.stringify(restored.settings)),
      JSON.parse(JSON.stringify(active.settings))
    );
    assert.deepEqual(
      JSON.parse(JSON.stringify(restored.book.base)),
      JSON.parse(JSON.stringify(active.book.base))
    );
    assert.throws(
      () => current.RiftProfiles.unpack({ ...current.RiftProfiles.exportV2(restored), activeId: "unknown" }),
      /perfil ativo/i
    );
  }
  assert.equal(imported.settings.settingsScale, 110);
  assert.equal(imported.settings.maxFuseRarity, 2);
  assert.equal(imported.settings.advanced.reserve, 750);
  assert.equal(imported.settings.autoFuse, true);
  assert.equal(imported.book.active, "Teste");
  assert.equal(imported.book.items[0].cls, "warrior");
}
/** @param {object} old Instalador da versão de origem. @param {Uint8Array[]} data ZIP, hash e assinatura. */
async function download(old, data) {
  const u = old.RiftUpdates;
  const { name, download } = u.links(version);
  const release = {
    tag_name: "v" + version,
    prerelease: version.includes("-beta."),
    draft: false,
    assets: ["", ".sha256", ".sig"].map((ext, i) => ({
      id: i + 1,
      name: name + ext,
      browser_download_url: download + ext,
      size: data[i].length,
      state: "uploaded"
    }))
  };
  old.fetch = async (url) => {
    const payload =
      url === u.apiRoot + "/tags/v" + version
        ? JSON.stringify(release)
        : data[release.assets.findIndex((a) => url === u.apiRoot + "/assets/" + a.id)];
    assert.ok(payload);
    const res = new Response(payload);
    Object.defineProperty(res, "url", { value: url });
    return res;
  };
  const check = () => old.RiftInstaller.fetchRelease(version, true, () => {});
  assert.equal(await old.RiftInstaller.hash(await check()), await old.RiftInstaller.hash(data[0]));
  const invalid = data[2].slice();
  invalid[0] ^= 1;
  data[2] = invalid;
  await assert.rejects(check(), /Assinatura/);
}
/** @param {object} installer Instalador histórico ou atual. @param {string} dir Versão antiga.
 * @param {object} target Arquivos descompactados. */
async function install(installer, dir, target) {
  const disk = folder(),
    before = files(dir);
  disk.map.clear();
  for (const [key, value] of Object.entries(before)) disk.map.set(key, value);
  let saved;
  const job = {
    dir: disk,
    files: target,
    version,
    report() {},
    save: async (value) => {
      saved = value;
    }
  };
  disk.blocks.add("manifest.json");
  await assert.rejects(installer.apply(job), { name: "NoModificationAllowedError" });
  assert.deepEqual(Object.fromEntries(disk.map), before);
  assert.equal(saved, null);
  disk.blocks.clear();
  await installer.apply(job);
  assert.equal(disk.writes.at(-1), "manifest.json");
  assert.equal(saved, null);
  for (const [file, bytes] of Object.entries(target)) assert.deepEqual(disk.map.get(file), bytes, file);
}
/** @param {string} temp Área isolada descartada ao concluir. */
async function run(temp) {
  const current = runtime(built);
  const legacy = runtime(baseline(temp, "v5.1.0"));
  const key = signed ? null : crypto.generateKeyPairSync("ed25519").privateKey;
  const testKey = key ? publicId(key) : undefined;

  assert.equal(legacy.manifest.version, "5.1.0");
  const name = current.RiftUpdates.links(version).name;
  const asset = (ext) => new Uint8Array(fs.readFileSync(path.join(dist, name + ext)));
  const zip = signed ? asset("") : archive(built, fs.readdirSync(built));
  assert.throws(() => legacy.RiftInstaller.unpack(zip, legacy.manifest, version), /instalação manual/);
  backup(legacy, current);
  console.log("5.1.0 · instalação manual exigida. Preferências V1 e V2 importadas.");

  const row = { at: Date.now(), op: "TRIGGER_FUSE", status: 200, ms: 32 };
  await legacy.RiftHistory.transact("append", row, "legacy");
  for (const origin of ["5.2.0-beta.19", "5.2.0-beta.21"]) {
    const dir = baseline(temp, "v" + origin, testKey);
    const old = runtime(dir);
    assert.equal(old.RiftUpdates.installed(old.manifest), origin);
    backup(old, current);
    await old.RiftHistory.transact("append", row, "beta");
    await current.RiftHistory.transact("append", row, "beta");
    assert.deepEqual(await current.RiftHistory.transact("read"), [row, row]);

    const sum = signed
      ? asset(".sha256")
      : new TextEncoder().encode((await old.RiftInstaller.hash(zip)) + "  " + name);
    const sig = signed ? asset(".sig") : sign(zip, key.export({ format: "pem", type: "pkcs8" }), [testKey]);
    await download(old, [zip, sum, sig]);
    const target = old.RiftInstaller.unpack(zip, old.manifest, version);
    assert.deepEqual(Object.keys(target).sort(), fs.readdirSync(built).sort());
    for (const [file, bytes] of Object.entries(files(built))) assert.deepEqual(target[file], bytes, file);
    await install(old.RiftInstaller, dir, target);
    await install(current.RiftInstaller, dir, target);
    console.log(
      origin +
        " → " +
        version +
        " · ZIP, restauração e instalação conferidos · chave " +
        (signed ? "da tag" : "de teste")
    );
  }
}
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "rift-upgrade-"));
run(temp)
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => fs.rmSync(temp, { recursive: true, force: true }));
