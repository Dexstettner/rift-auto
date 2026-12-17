/** @fileoverview Releases simuladas, sem publicar tags nem acessar servidores. */
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const { validate } = require("../scripts/release.cjs");
const U = globalThis.RiftUpdates;
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const flush = () => new Promise(setImmediate);
/** @param {string} version Versão publicada. @returns {object} Metadados simulados. */
function release(version) {
  const { name, download } = U.links(version);
  return {
    draft: false,
    tag_name: "v" + version,
    prerelease: version.includes("-beta."),
    assets: [{ name, browser_download_url: download, state: "uploaded", size: 2000 }]
  };
}
test("compara versões numericamente e só oferece versões posteriores", () => {
  assert.ok(U.compare("3.10.0", "3.9.1") > 0);
  assert.ok(U.compare("3.6.0-beta.10", "3.6.0-beta.2") > 0);
  assert.ok(U.compare("3.6.0", "3.6.0-beta.10") > 0);
  for (const v of ["3.4.0", "3.5.0", "3.5.0-beta.1"])
    assert.equal(U.view({ release: { version: v, ready: true }, beta: true }, "3.5.0").available, false);
  assert.equal(U.view({ release: { version: "3.5.1", ready: true } }, "3.5.0").available, true);
});
test("seleciona a maior release do canal e exclui rascunhos e tags malformadas", () => {
  const rows = [
    release("3.6.0-beta.1"),
    release("3.5.1"),
    release("3.4.1"),
    { ...release("4.0.0"), draft: true },
    { ...release("9.0.0"), tag_name: "v9.0.0/../bad" }
  ];
  assert.equal(U.latest(rows, false).version, "3.5.1");
  assert.equal(U.latest(rows, true).version, "3.6.0-beta.1");
  assert.equal(U.latest([], true), null);
  assert.equal(U.latest([{ ...release("4.0.0"), prerelease: true }], false), null);
});
test("não oferece links externos, arquivos vazios ou ZIPs com outro nome", () => {
  for (const change of [
    { browser_download_url: "https://example.org/other.zip" },
    { name: "malware.exe" },
    { size: 0 },
    { state: "new" }
  ]) {
    const row = release("3.7.0");
    Object.assign(row.assets[0], change);
    assert.equal(U.latest([row], false).ready, false);
  }
  assert.throws(() => U.links("3.6.1/../../x"));
});
test("a tag deve corresponder ao pacote e ao manifesto, inclusive nas betas", () => {
  const stable = { version: "3.5.0" };
  assert.equal(validate("v3.5.0", stable, stable), "3.5.0");
  assert.throws(() => validate("v3.5.1", stable, stable));
  assert.throws(() => validate("v3.5.0", stable, { version: "3.4.0" }));
  const beta = "3.6.0-beta.1";
  assert.equal(validate("v" + beta, { version: "3.6.0", version_name: beta }, { version: beta }), beta);
});
/** @param {object} initial Preferências persistidas. @returns {object} Serviço com APIs locais simuladas. */
function worker(initial = {}) {
  const w = { state: initial, calls: 0, rows: [release("3.6.0")], status: 200 };
  const runtime = {
    id: "ext",
    getManifest: () => ({ version: "3.5.0" }),
    getURL: (p) => "chrome-extension://ext/" + p,
    onMessage: { addListener: (f) => (w.listener = f) },
    onStartup: { addListener: (f) => (w.start = f) },
    onInstalled: { addListener() {} }
  };
  const chrome = {
    runtime,
    storage: {
      local: {
        get: async () => ({ riftUpdates: w.state }),
        set: async (d) => {
          w.state = d.riftUpdates;
        }
      }
    },
    action: {
      setBadgeText: async (b) => {
        w.badge = b.text;
      },
      setBadgeBackgroundColor: async () => {}
    },
    alarms: {
      get: async () => w.alarm,
      create: async (_n, a) => {
        w.alarm = a;
      },
      clear: async () => {
        w.alarm = null;
      },
      onAlarm: {
        addListener: (f) => {
          w.fire = f;
        }
      }
    }
  };
  const context = vm.createContext({
    chrome,
    console,
    AbortSignal,
    fetch: async (url, options) => {
      w.calls++;
      w.url = url;
      w.options = options;
      return {
        ok: w.status === 200,
        status: w.status,
        json: async () => (url.endsWith("/latest") ? w.rows[0] : w.rows)
      };
    }
  });
  for (const f of ["updates.js", "update-worker.js"]) vm.runInContext(read(f), context);
  w.command = (action, data = {}) =>
    new Promise((resolve) => {
      w.listener(
        { channel: "rift-updates", action, ...data },
        { id: "ext", url: runtime.getURL("settings.html#atualizacoes") },
        resolve
      );
    });
  return w;
}
test("verificação a cada 6 h, aviso, ignorar, restaurar e nova versão", async () => {
  const w = worker();
  await flush();
  assert.equal(w.alarm.periodInMinutes, 360);
  assert.equal(w.badge, "NEW");
  assert.equal(w.url, "https://api.github.com/repos/Dexstettner/rift-auto/releases/latest");
  assert.equal(w.options.credentials, "omit");
  assert.equal(w.options.headers.Authorization, undefined);
  w.start();
  w.fire({ name: "rift-updates" });
  await flush();
  assert.equal(w.calls, 1);
  await w.command("ignore", { version: "3.6.0" });
  assert.equal(w.badge, "");
  await w.command("ignore", { version: "3.6.0", undo: true });
  assert.equal(w.badge, "NEW");
  await w.command("ignore", { version: "3.6.0" });
  w.rows = [release("3.7.0")];
  await w.command("check");
  assert.equal(w.badge, "NEW");
  await w.command("configure", { hours: 12 });
  assert.equal(w.alarm.periodInMinutes, 720);
  await w.command("configure", { auto: false });
  assert.equal(w.alarm, null);
});
test("modo manual, ausência de releases, troca de canal e falha temporária", async () => {
  const w = worker({ auto: false });
  await flush();
  assert.equal(w.calls, 0);
  w.rows = [release("3.7.0-beta.1")];
  await w.command("check");
  assert.equal(w.badge, "");
  await w.command("configure", { beta: true });
  assert.equal(w.calls, 1);
  await w.command("check");
  assert.equal(w.badge, "NEW");
  w.status = 429;
  await w.command("check");
  assert.match(w.state.error, /limite/);
  assert.equal(w.state.release.version, "3.7.0-beta.1");
  assert.equal(
    w.listener(
      { channel: "rift-updates", action: "check" },
      { id: "ext", url: "https://riftstream.com.br/" },
      () => assert.fail()
    ),
    undefined
  );
});
test("painel habilita download e changelog somente para a release validada", async () => {
  const elements = {};
  const el = (id) => (elements[id] ??= {});
  const state = { release: { version: "3.6.0", ready: true }, checked: Date.now() };
  const chrome = {
    storage: { local: { get: async () => ({ riftUpdates: state }) }, onChanged: { addListener() {} } },
    runtime: {
      getManifest: () => ({ version: "3.5.0" }),
      sendMessage: async (m) => ({ ...state, ignored: m.undo ? null : m.version })
    }
  };
  vm.runInNewContext(read("update-panel.js"), { RiftUpdates: U, chrome, document: { getElementById: el } });
  await flush();
  assert.equal(el("downloadUpdate").hidden, false);
  assert.equal(el("newVersion").hidden, false);
  assert.equal(
    el("downloadUpdate").href,
    "https://github.com/Dexstettner/rift-auto/releases/download/v3.6.0/rift-auto-3.6.0.zip"
  );
  await el("ignoreVersion").onclick();
  assert.equal(el("downloadUpdate").hidden, true);
  await el("ignoreVersion").onclick();
  assert.equal(el("newVersion").hidden, false);
});
test("próxima consulta exibe o horário do alarme e respeita o modo manual", async () => {
  const ui = {},
    el = (id) => (ui[id] ??= {});
  let onChange;
  const scheduledTime = Date.now() + 60000;
  const chrome = {
    alarms: { get: async (n) => (n === "rift-updates" ? { scheduledTime } : null) },
    storage: {
      local: { get: async () => ({ riftUpdates: { auto: true } }) },
      onChanged: { addListener: (f) => (onChange = f) }
    },
    runtime: { getManifest: () => ({ version: "3.6.1", version_name: "3.6.1-beta.2" }) }
  };
  vm.runInNewContext(read("update-panel.js"), { RiftUpdates: U, chrome, document: { getElementById: el } });
  await flush();
  assert.ok(ui.nextCheck.textContent.includes(new Date(scheduledTime).toLocaleString("pt-BR")));
  onChange({ riftUpdates: { newValue: { auto: false } } }, "local");
  assert.match(ui.nextCheck.textContent, /desligada/);
});
test("beta 2 supera a beta 1 mesmo com a mesma versão numérica e não entra no canal estável", () => {
  const row = release("3.6.1-beta.2");
  const current = U.installed({ version: "3.6.1", version_name: "3.6.1-beta.1" });
  assert.equal(U.latest([row], false), null);
  assert.ok(U.view({ beta: true, release: U.latest([row], true) }, current).available);
  assert.equal(U.view({ beta: true, release: U.latest([row], true) }, "3.6.1").available, false);
});

test("a estável 3.6.1 substitui a beta 2 nos dois canais e não volta a oferecer a beta", () => {
  const beta = release("3.6.1-beta.2"),
    stable = release("3.6.1");
  const initial = U.installed({ version: "3.6.1", version_name: "3.6.1-beta.2" });
  const final = U.installed({ version: "3.6.1" });
  for (const includeBeta of [true, false]) {
    const latest = U.latest([beta, stable], includeBeta);
    assert.equal(latest.version, final);
    assert.equal(U.view({ beta: includeBeta, release: latest, ignored: initial }, initial).available, true);
    assert.equal(U.view({ beta: includeBeta, release: latest }, final).available, false);
  }
  assert.equal(U.view({ beta: true, release: U.latest([beta], true) }, final).available, false);
  assert.equal(validate("v3.6.1", { version: final }, { version: final }), final);
});

test("Firefox só oferece o ZIP próprio, inclusive em releases beta", () => {
  const ctx = vm.createContext({
    browser: { runtime: { getBrowserInfo: async () => ({ name: "Firefox" }) } }
  });
  vm.runInContext(read("updates.js"), ctx);
  const ff = ctx.RiftUpdates;
  for (const version of ["3.7.1", "3.7.2-beta.1"]) {
    const row = release(version);
    assert.equal(ff.latest([row], true).ready, false);
    const asset = ff.links(version);
    assert.equal(asset.name, "rift-auto-" + version + "-firefox.zip");
    row.assets.push({ state: "uploaded", size: 100, name: asset.name, browser_download_url: asset.download });
    assert.ok(ff.latest([row], true).ready);
    assert.ok(U.latest([row], true).ready);
    row.assets.shift();
    assert.equal(U.latest([row], true).ready, false);
  }
});

test("a ponte do Firefox reconhece o arquivo comum de versões futuras", () => {
  const context = vm.createContext({
    browser: { runtime: { getBrowserInfo: async () => ({ name: "Firefox" }) } }
  });
  vm.runInContext(read("updates.js"), context);
  for (const v of ["3.7.3-beta.1", "3.7.3", "4.0.0"]) {
    assert.equal(context.RiftUpdates.links(v).name, U.links(v).name);
    assert.ok(context.RiftUpdates.latest([release(v)], true).ready);
  }
});
