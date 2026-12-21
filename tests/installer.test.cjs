/** @fileoverview Instalação em memória e simulação de falhas de disco, permissões e GitHub. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { archive } = require("../scripts/archive.cjs");
const { zipSync } = require("fflate");
const root = path.resolve(__dirname, "../dist/extension");
require("../dist/extension/updates.js");
require("../dist/extension/fflate.js");
require("../dist/extension/installer.js");
const I = globalThis.RiftInstaller,
  U = globalThis.RiftUpdates;
const manifest = require("../dist/extension/manifest.json"),
  version = U.installed(manifest);
const current = { ...manifest, version: "3.5.0", version_name: undefined };
const text = (s) => new TextEncoder().encode(s);
const decode = (b) => new TextDecoder().decode(b);
const payload = { "manifest.json": text("new-manifest"), "a.js": text("new"), "b.js": text("second") };
const { folder } = require("./install-folder.cjs");
/** @param {object} dir Diretório simulado. @returns {object} Transação de atualização simulada. */
function job(dir) {
  const j = {
    dir,
    files: payload,
    version,
    save: async (data) => {
      j.backup = data;
    },
    report() {}
  };
  return j;
}
test("ZIP real do projeto passa pelo fflate, inclusive manifesto e dependências", () => {
  const files = fs.readdirSync(root).filter((f) => /\.(js|css|html|png)$/.test(f) || f === "manifest.json");
  const pkg = archive(root, files);
  const decoded = I.unpack(new Uint8Array(pkg), current, version);
  assert.deepEqual(Object.keys(decoded).sort(), files.sort());
  assert.throws(() => I.unpack(pkg, manifest, version), /mais recente/);
  assert.throws(() => I.unpack(pkg, current, "9.9.9"), /incompatível/);
  assert.throws(() => I.unpack(pkg, { ...current, host_permissions: [] }, version), /permissões/);
  assert.throws(() => I.unpack(pkg, { ...current, optional_permissions: [] }, version), /instalação manual/);
});
test("bloqueia nomes com travessia de diretórios antes de iniciar a escrita", () => {
  const pkg = zipSync({ "../bad.js": text("bad") });
  assert.throws(() => I.unpack(pkg, current, version), /inseguro/);
});
test("verifica nome, versão da pasta e arquivos exigidos antes da instalação", async () => {
  const dir = folder();
  dir.map.set("manifest.json", text(JSON.stringify(current)));
  await assert.rejects(I.verifyFolder(dir, current), /completa/);
  for (const name of ["background.js", "settings.html", "page-hook.js"]) dir.map.set(name, text("x"));
  await I.verifyFolder(dir, current);
  await assert.rejects(I.verifyFolder(dir, manifest), /incompatível/);
});
test("manifesto é gravado por último e relido antes da conclusão", async () => {
  const dir = folder(),
    j = job(dir);
  await I.apply(j);
  assert.deepEqual(dir.writes, ["a.js", "b.js", "manifest.json"]);
  assert.equal(j.backup, null);
  assert.equal(decode(dir.map.get("manifest.json")), "new-manifest");
});
test("bloqueio do manifesto restaura arquivos e remove os recém-criados", async () => {
  const dir = folder(),
    j = job(dir);
  dir.blocks.add("manifest.json");
  await assert.rejects(I.apply(j), { name: "NoModificationAllowedError" });
  assert.equal(decode(dir.map.get("a.js")), "old");
  assert.equal(dir.map.has("b.js"), false);
  assert.equal(decode(dir.map.get("manifest.json")), "original");
  assert.equal(j.backup, null);
});
test("bloqueio na recuperação preserva cópia até que seja possível restaurar", async () => {
  const dir = folder(),
    j = job(dir);
  j.report = (_, label) => {
    if (label.includes("b.js")) {
      dir.blocks.add("a.js");
      dir.blocks.add("b.js");
    }
  };
  await assert.rejects(I.apply(j), /Recuperação pendente/);
  assert.ok(j.backup);
  assert.ok(!dir.writes.includes("manifest.json"));
  dir.blocks.clear();
  assert.deepEqual(await I.restore(j.backup), []);
  assert.equal(decode(dir.map.get("a.js")), "old");
});
test("falha no backup impede qualquer escrita na instalação", async () => {
  const dir = folder(),
    j = job(dir);
  j.save = async () => {
    throw Error("quota");
  };
  await assert.rejects(I.apply(j), /quota/);
  assert.equal(dir.writes.length, 0);
});
test("valida SHA-256 do anexo, detecta adulteração e recusa ausência de hash", async (t) => {
  const { fetchRelease } = await import("../src/updates/modules/download.js");
  const { privateKey } = require("node:crypto").generateKeyPairSync("ed25519");
  const { sign, publicId } = require("../scripts/signing.cjs");
  const keys = [publicId(privateKey)];
  const bytes = text("package"),
    digest = await I.hash(bytes);
  const { name, download } = U.links(version);
  const asset = { state: "uploaded", id: 1, size: bytes.length, name, browser_download_url: download };
  const sum = { ...asset, id: 2, name: name + ".sha256", browser_download_url: download + ".sha256" };
  const signature = sign(bytes, privateKey.export({ type: "pkcs8", format: "pem" }), keys);
  const sig = { ...asset, id: 3, size: 64, name: name + ".sig", browser_download_url: download + ".sig" };
  const release = {
    tag_name: "v" + version,
    draft: false,
    prerelease: version.includes("beta"),
    assets: [asset, sig, sum]
  };
  let checksum = digest;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.ok(url.startsWith(U.apiRoot));
    assert.equal(opts.credentials, "omit");
    const response = new Response(
      url.endsWith("/3")
        ? signature
        : url.endsWith("/1")
          ? bytes
          : url.endsWith("/2")
            ? checksum + "  " + name
            : JSON.stringify(release)
    );
    Object.defineProperty(response, "url", { value: url });
    return response;
  });
  assert.deepEqual(await fetchRelease(version, true, () => {}, keys), bytes);
  checksum = "0".repeat(64);
  await assert.rejects(
    fetchRelease(version, true, () => {}, keys),
    /divergente/
  );
  release.assets.pop();
  await assert.rejects(
    fetchRelease(version, true, () => {}, keys),
    /não fornece/
  );
  asset.digest = "sha256:" + digest;
  assert.deepEqual(await fetchRelease(version, true, () => {}, keys), bytes);
  signature[0] ^= 1;
  await assert.rejects(
    fetchRelease(version, true, () => {}, keys),
    /Assinatura/
  );
  release.assets.pop();
  await assert.rejects(
    I.fetchRelease(version, true, () => {}),
    /Assinatura/
  );
});
/** @returns {Promise<object>} Simula IndexedDB, seleção e permissões na página dedicada. */
async function panel({ ed = true, picker = true, firefox = false } = {}) {
  const store = new Map(),
    nodes = {},
    calls = [];
  const get = (id) => (nodes[id] ??= {});
  const directory = {
    name: "Rift",
    queryPermission: async () => {
      calls.push("query");
      return "prompt";
    },
    requestPermission: async () => {
      calls.push("request");
      return "granted";
    }
  };
  const db = {
    transaction() {
      const tx = {
        objectStore: () => ({
          get: (key) => ({ result: store.get(key) }),
          put: (v, key) => {
            store.set(key, v);
            return {};
          },
          delete: (key) => {
            store.delete(key);
            return {};
          }
        })
      };
      queueMicrotask(() => tx.oncomplete());
      return tx;
    }
  };
  const win = {
    addEventListener() {},
    showDirectoryPicker: async () => {
      calls.push("picker");
      return directory;
    }
  };
  if (!picker) delete win.showDirectoryPicker;
  const ctx = vm.createContext({
    RiftUpdates: { ...U, firefox },
    crypto: globalThis.crypto,
    AbortSignal: globalThis.AbortSignal,
    structuredClone: globalThis.structuredClone,
    window: win,
    document: { getElementById: get },
    navigator: { locks: { request: async (_n, _o, fn) => fn(true) } },
    indexedDB: {
      open: () => {
        const req = { result: db };
        queueMicrotask(() => req.onsuccess());
        return req;
      }
    },
    chrome: {
      runtime: { getManifest: () => current, reload: () => calls.push("reload") },
      storage: {
        local: {
          get: async (defaults) => ({
            ...defaults,
            riftUpdates: { release: { version, ready: true }, beta: true }
          }),
          set: async (patch) => {
            assert.equal(patch.masterEnabled, false);
            assert.equal(patch.riftUpdateBackup.format, "rift-auto-preferences");
            calls.push("pause");
          }
        }
      }
    },
    RiftInstaller: {
      supportsSignature: async () => ed,
      verifyFolder: async () => {},
      fetchRelease: async () => calls.push("download"),
      unpack: () => ({}),
      apply: async () => calls.push("write")
    }
  });
  for (const script of ["constants", "helpers-core", "profiles"])
    vm.runInContext(fs.readFileSync(path.join(root, script + ".js"), "utf8"), ctx);
  ctx.RiftProfiles = win.RiftProfiles;
  vm.runInContext(fs.readFileSync(path.join(root, "install-panel.js"), "utf8"), ctx);
  await new Promise(setImmediate);
  ctx.RiftInstallPanel?.show({ available: true, version });
  return { get, calls, directory, ctx, store };
}
test("primeiro clique seleciona a pasta, próximo usa permissão antes do download", async () => {
  const h = await panel();
  await h.get("bindFolder").onclick();
  assert.equal(h.store.get("directory"), h.directory);
  await h.get("installNow").onclick();
  assert.deepEqual(h.calls, ["picker", "query", "request", "download", "pause", "write", "reload"]);
});
test("permissão negada e arquivo bloqueado nunca recarregam a extensão", async () => {
  const h = await panel();
  await h.get("bindFolder").onclick();
  h.directory.requestPermission = async () => "denied";
  await h.get("installNow").onclick();
  assert.ok(!h.calls.includes("download"));
  h.directory.queryPermission = async () => "granted";
  h.ctx.RiftInstaller.apply = async () => {
    throw new DOMException("locked", "NoModificationAllowedError");
  };
  await h.get("installNow").onclick();
  assert.match(h.get("installMessage").textContent, /bloqueado/);
  assert.ok(!h.calls.includes("reload"));
});

test("instalador aceita a inicialização dupla e rejeita alterações de scripts ou permissões", () => {
  const files = fs.readdirSync(root).filter((f) => /\.(js|css|html|png)$/.test(f));
  const scripts = [...U.backgroundScripts];
  const pkg = (background, extra = {}) =>
    archive(root, files, { "manifest.json": text(JSON.stringify({ ...manifest, background, ...extra })) });
  const both = { service_worker: "background.js", scripts };
  assert.ok(I.unpack(pkg(both), current, version)["background.js"]);
  for (const background of [
    { scripts },
    { service_worker: "background.js" },
    { ...both, scripts: scripts.slice(1) },
    { ...both, scripts: [...scripts].reverse() },
    { ...both, page: "popup.html" },
    { ...both, service_worker: "content.js" },
    { ...both, scripts: [...scripts, "content.js"] }
  ])
    assert.throws(() => I.unpack(pkg(background), current, version), /MV3/);
  assert.throws(
    () => I.unpack(pkg(both, { permissions: [...manifest.permissions, "tabs"] }), current, version),
    /permissões/
  );
  assert.throws(
    () =>
      I.unpack(
        pkg(both, { content_security_policy: { extension_pages: "script-src 'self' 'unsafe-eval'" } }),
        current,
        version
      ),
    /CSP/
  );
  const scriptsChanged = structuredClone(manifest.content_scripts);
  scriptsChanged[0].matches = ["<all_urls>"];
  assert.throws(
    () => I.unpack(pkg(both, { content_scripts: scriptsChanged }), current, version),
    /content_scripts/
  );
});

test("arquivos criados por terceiros depois do backup não são substituídos nem removidos", async () => {
  const dir = folder(),
    j = job(dir);
  j.report = (_, label) => {
    if (label.includes("b.js")) dir.map.set("b.js", text("externo"));
  };
  await assert.rejects(I.apply(j), /alterado durante/);
  assert.equal(decode(dir.map.get("b.js")), "externo");
  assert.equal(decode(dir.map.get("a.js")), "old");
  assert.equal(j.backup, null);
  assert.ok(!dir.writes.includes("manifest.json"));
});
test("mudança em arquivo inicialmente idêntico impede a publicação do manifesto", async () => {
  const dir = folder(),
    j = job(dir);
  j.files = { ...payload, "same.js": text("ok") };
  dir.map.set("same.js", text("ok"));
  j.report = (_, label) => {
    if (label.includes("manifest.json")) dir.map.set("same.js", text("alterado"));
  };
  await assert.rejects(I.apply(j), /divergente/);
  assert.equal(decode(dir.map.get("same.js")), "alterado");
  assert.equal(decode(dir.map.get("a.js")), "old");
  assert.equal(decode(dir.map.get("manifest.json")), "original");
  assert.equal(dir.map.has("b.js"), false);
});
test("restauração protege edição posterior e permite retomada idempotente", async () => {
  const dir = folder(),
    j = job(dir);
  j.report = (_, label) => {
    if (label.includes("manifest.json")) dir.map.set("a.js", text(""));
  };
  await assert.rejects(I.apply(j), /Recuperação pendente/);
  assert.equal(decode(dir.map.get("a.js")), "");
  assert.deepEqual(await I.restore(j.backup), ["a.js"]);
  dir.map.set("a.js", payload["a.js"]);
  assert.deepEqual(await I.restore(j.backup), []);
  assert.deepEqual(await I.restore(j.backup), []);
  assert.equal(decode(dir.map.get("a.js")), "old");
});
test("painel oferece instalação manual em Firefox, sem seletor ou sem Ed25519", async () => {
  for (const options of [{ firefox: true }, { picker: false }, { ed: false }]) {
    const h = await panel(options);
    assert.equal(h.get("localInstall").hidden, true);
    await h.get("installNow").onclick?.();
    assert.deepEqual(h.calls, []);
    assert.match(h.get("installMessage").textContent, /Firefox|manual/);
  }
});
test("operação pendente antes ou durante a pausa impede escrita e recarga", async () => {
  for (const during of [false, true]) {
    const h = await panel();
    const area = h.ctx.chrome.storage.local,
      get = area.get;
    area.get = async (defaults) => ({
      ...(await get(defaults)),
      riftPendingWrite: !during || h.calls.includes("pause") ? { id: "x" } : null
    });
    await h.get("installNow").onclick();
    assert.equal(h.calls.includes("pause"), during);
    assert.ok(!h.calls.includes("write") && !h.calls.includes("reload"));
    assert.match(h.get("installMessage").textContent, /pendente|estado do bot mudou/);
  }
});
