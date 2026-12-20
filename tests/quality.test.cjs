/** @fileoverview Testes de sessão, resumo, navegação e atualização da interface. */
const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path");
const manifest = { version: "3.6.1", version_name: "3.6.1-beta.1" };
const flush = () => new Promise(setImmediate);
/** @param {object} env APIs locais de teste. @param {string[]} names Scripts na ordem do navegador. */
function run(env, ...names) {
  const ctx = vm.createContext({ console, ...env });
  for (const file of names)
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../dist/extension", file + ".js"), "utf8"), ctx);
}
/** @returns {object} Simula armazenamento local e de sessão com eventos. */
function fixture() {
  const local = {},
    session = {},
    f = { local, session, now: 1000000 };
  const area = (values) => ({
    get: async () => ({ ...values }),
    set: async (data) => Object.assign(values, data),
    remove: async (keys) => {
      for (const k of [keys].flat()) delete values[k];
    }
  });
  const chrome = {
    runtime: { getManifest: () => manifest, onInstalled: { addListener: (fn) => (f.install = fn) } },
    storage: {
      local: area(local),
      session: area(session),
      onChanged: { addListener: (fn) => (f.changed = fn) }
    }
  };
  f.env = {
    chrome,
    Date: class extends Date {
      static now() {
        return f.now;
      }
    }
  };
  return f;
}
test("sessão mantém o início após reinício do worker e zera ao desligar", async () => {
  const f = fixture();
  f.local.masterEnabled = true;
  run(f.env, "updates", "session");
  await flush();
  assert.equal(f.session.riftStartedAt, 1000000);
  f.now += 90000;
  run(f.env, "updates", "session");
  await flush();
  assert.equal(f.session.riftStartedAt, 1000000);
  f.changed({ masterEnabled: { newValue: false } }, "local");
  await flush();
  assert.equal(f.session.riftStartedAt, undefined);
  f.changed({ masterEnabled: { newValue: true } }, "local");
  await flush();
  assert.equal(f.session.riftStartedAt, f.now);
});
test("primeira instalação não anuncia atualização e upgrade da 3.6.0 usa previousVersion", async () => {
  const f = fixture();
  run(f.env, "updates", "session");
  f.install({ reason: "install" });
  await flush();
  assert.equal(f.local.riftVersion.notice, false);
  const upgraded = fixture();
  run(upgraded.env, "updates", "session");
  upgraded.install({ reason: "update", previousVersion: "3.6.0" });
  await flush();
  const v = upgraded.local.riftVersion;
  assert.equal(v.notice, true);
  assert.equal(v.from, "3.6.0");
  assert.equal(v.current, "3.6.1-beta.1");
  v.notice = false;
  upgraded.install({ reason: "update", previousVersion: "3.6.1" });
  await flush();
  assert.equal(upgraded.local.riftVersion.notice, false);
});
test("popup mostra versão beta, hora acumulada e filtros sem contar pergaminhos ou flags duplicadas", async () => {
  const f = fixture(),
    ui = {};
  let tick;
  Object.assign(f.local, {
    masterEnabled: true,
    autoSupremeGems: true,
    autoPrismaticGems: false,
    autoFuse: true,
    advanced: { recycle: true, autoAlchemyLevel: true },
    useLuckScroll: true,
    debug: true
  });
  f.now = 360000000;
  f.session.riftStartedAt = f.now - 90061000;
  run(
    {
      ...f.env,
      window: {},
      setInterval: (fn) => (tick = fn),
      document: { getElementById: (id) => (ui[id] ??= {}) }
    },
    "constants",
    "updates",
    "popup"
  );
  await flush();
  assert.equal(ui.uptime.textContent, "25:01:01");
  assert.equal(ui.automationCount.textContent, "5");
  assert.equal(ui.popupVersion.textContent, "v3.6.1-beta.1");
  f.now += 1000;
  tick();
  assert.equal(ui.uptime.textContent, "25:01:02");
  f.changed({ masterEnabled: { newValue: false } }, "local");
  assert.equal(ui.uptime.textContent, "Pausado");
  assert.equal(ui.automationCount.textContent, "4");
});
/** @param {string} hash Destino explícito. @param {string} [previous] Última seção salva. @returns {Promise<object>} Página simulada. */
async function page(hash, previous = "#estatisticas") {
  const f = fixture(),
    ui = {},
    sections = [
      { id: "visao" },
      { id: "estatisticas" },
      { id: "atualizacoes" },
      { id: "atributos" },
      { id: "aprimoramento" }
    ];
  const location = {
    hash,
    replace(value) {
      this.hash = value;
    }
  };
  let saved = previous;
  f.local.riftVersion = { notice: true, current: manifest.version_name, from: "3.6.0" };
  run(
    {
      ...f.env,
      location,
      localStorage: {
        getItem: () => saved,
        setItem: (_k, v) => {
          saved = v;
        }
      },
      document: {
        getElementById: (id) => (ui[id] ??= { classList: { toggle() {} } }),
        querySelectorAll: (q) => (q === "main section" ? sections : [])
      },
      window: { scrollTo() {}, addEventListener: (_type, fn) => (f.navigate = fn) }
    },
    "updates",
    "storage",
    "navigation"
  );
  await flush();
  return { f, ui, sections, location, saved: () => saved };
}
test("restaura a última aba e prioriza link explícito de atualização", async () => {
  const a = await page("");
  assert.equal(a.sections[1].hidden, false);
  a.location.hash = "#geral";
  a.f.navigate();
  assert.equal(a.saved(), "#atributos");
  assert.equal(a.sections[3].hidden, false);
  const b = await page("#atualizacoes");
  assert.equal(b.sections[2].hidden, false);
});
test("banner informa versão anterior e nova e dispensa o aviso persistentemente", async () => {
  const { f, ui } = await page("");
  assert.equal(ui.upgradeNotice.hidden, false);
  assert.equal(ui.upgradeVersions.textContent, "v3.6.0 → v3.6.1-beta.1");
  assert.match(ui.upgradeNotes.href, /releases\/tag\/v3\.6\.1-beta\.1$/);
  await ui.dismissUpgrade.onclick();
  assert.equal(f.local.riftVersion.notice, false);
  assert.equal(ui.upgradeNotice.hidden, true);
});

test("resumo é estável, exclui pausa e atualizador e detecta alteração real sem gravar dados", async () => {
  const ui = {},
    el = (id) => (ui[id] ??= {});
  let prefs = {
    autoFuse: true,
    advanced: { tier: 3, reserve: 150 },
    masterEnabled: true,
    riftUpdates: { beta: true }
  };
  const rows = [{ at: 1, op: "REFRESH", ms: 7, result: "ok", status: 200 }];
  let copied, period;
  const chrome = {
    runtime: { id: "teste", getManifest: () => manifest },
    storage: { local: { get: async () => structuredClone(prefs) } }
  };
  run(
    {
      chrome,
      document: { getElementById: el },
      crypto: require("node:crypto").webcrypto,
      TextEncoder,
      navigator: { clipboard: { writeText: async (text) => (copied = text) } },
      RiftHistory: {
        transact: async (action, _r, _k, h) => {
          period = h;
          assert.equal(action, "read");
          return rows;
        }
      }
    },
    "updates",
    "local-summary"
  );
  await ui.inspectData.onclick();
  const first = ui.localSummary.textContent;
  assert.equal(period, 168);
  assert.match(first, /2 chaves/);
  assert.doesNotMatch(first, /autoFuse|reserve|REFRESH/);
  prefs = {
    advanced: { reserve: 150, tier: 3 },
    autoFuse: true,
    masterEnabled: false,
    riftVersion: { notice: true }
  };
  await ui.inspectData.onclick();
  assert.equal(first, ui.localSummary.textContent);
  await ui.copyData.onclick();
  assert.equal(copied, first);
  prefs.autoFuse = false;
  await ui.inspectData.onclick();
  const second = ui.localSummary.textContent;
  assert.notEqual(first, second);
  rows.length = 0;
  await ui.inspectData.onclick();
  assert.notEqual(second, ui.localSummary.textContent);
});
test("falha de armazenamento é exibida sem indicar histórico vazio", async () => {
  const ui = {};
  run(
    {
      chrome: { storage: { local: { get: async () => ({}) } } },
      document: { getElementById: (id) => (ui[id] ??= {}) },
      RiftHistory: {
        transact: async () => {
          throw Error("fail");
        }
      }
    },
    "local-summary"
  );
  await ui.inspectData.onclick();
  assert.match(ui.localSummary.textContent, /Falha/);
  assert.equal(ui.copyData.hidden, true);
  assert.equal(ui.inspectData.disabled, false);
});

test("atualização converte preferências antigas sem sobrescrever as escolhas atuais", async () => {
  const f = fixture();
  Object.assign(f.local, {
    popupScale: 115,
    autoHighTierGems: true,
    highGemsEnabled: { ruby: true },
    useHighGemLuckScroll: true,
    autoSupremeGems: false,
    usePrismaticGemLuckScroll: false,
    supremeGemsEnabled: {},
    riftUpdates: { beta: true },
    masterEnabled: true,
    advanced: { tier: 5 }
  });
  run(f.env, "updates", "session");
  f.install({ reason: "update", previousVersion: "3.6.0" });
  await flush();
  assert.equal(f.local.settingsScale, 115);
  assert.equal(f.local.autoSupremeGems, false);
  assert.equal(f.local.autoPrismaticGems, true);
  assert.equal(f.local.useSupremeGemLuckScroll, true);
  assert.equal(f.local.usePrismaticGemLuckScroll, false);
  assert.deepEqual(f.local.supremeGemsEnabled, {});
  assert.deepEqual(f.local.prismaticGemsEnabled, { ruby: true });
  assert.deepEqual(f.local.advanced, { tier: 5 });
  assert.deepEqual(f.local.riftUpdates, { beta: true });
  assert.equal(f.local.masterEnabled, true);
  for (const key of ["popupScale", "autoHighTierGems", "highGemsEnabled", "useHighGemLuckScroll"])
    assert.equal(Object.hasOwn(f.local, key), false);
  const before = structuredClone(f.local);
  f.install({ reason: "update", previousVersion: "3.6.0" });
  await flush();
  assert.equal(JSON.stringify(f.local), JSON.stringify(before));
});

test("migração mantém a origem quando o armazenamento falha", async () => {
  const f = fixture();
  f.local.popupScale = 120;
  f.env.chrome.storage.local.set = async () => {
    throw Error("quota");
  };
  run({ ...f.env, console: { warn() {} } }, "updates", "session");
  f.install({ reason: "update", previousVersion: "3.6.0" });
  await flush();
  assert.equal(f.local.popupScale, 120);
});

test("recarga da 3.6.1 para a 3.6.2 migra escala sem depender da ordem de onInstalled", async () => {
  const f = fixture();
  f.env.chrome.runtime.getManifest = () => ({ version: "3.6.2" });
  Object.assign(f.local, {
    riftVersion: { current: "3.6.1" },
    popupScale: 115,
    settingsScale: 125,
    maxDonorRarity: 3,
    riftUpdates: { manual: true }
  });
  run(f.env, "updates", "session");
  await flush();
  assert.equal(Object.hasOwn(f.local, "popupScale"), false);
  assert.equal(f.local.settingsScale, 125);
  assert.equal(f.local.maxDonorRarity, 3);
  assert.equal(f.local.riftUpdates.manual, true);
  assert.equal(f.local.riftVersion.current, "3.6.2");
  assert.equal(f.local.riftVersion.from, "3.6.1");
});

test("erro no relógio de sessão não impede migração de preferências locais", async () => {
  const f = fixture();
  f.local.riftVersion = { current: "3.6.0" };
  f.local.popupScale = 115;
  f.local.masterEnabled = true;
  f.env.chrome.storage.session.get = async () => {
    throw Error("storage indisponível");
  };
  f.env.console = { warn() {} };
  run(f.env, "updates", "session");
  await flush();
  assert.equal(f.local.settingsScale, 115);
  assert.equal(f.local.popupScale, undefined);
});
test("popup contabiliza uma sessão de duelos uma vez e remove ao parar", async () => {
  const f = fixture(),
    ui = {};
  let tick,
    active = true;
  Object.assign(f.local, { masterEnabled: true, autoFuse: true });
  f.env.chrome.tabs = {
    query: async () => [{ id: 1 }, { id: 2 }],
    sendMessage: async (_id, msg) => {
      assert.equal(msg.action, "active");
      return { active };
    }
  };
  run(
    {
      ...f.env,
      window: {},
      setTimeout,
      clearTimeout,
      setInterval: (fn) => (tick = fn),
      document: { getElementById: (id) => (ui[id] ??= {}) }
    },
    "updates",
    "popup"
  );
  await flush();
  assert.equal(ui.automationCount.textContent, "3");
  assert.equal(ui.automationCount.title, "Forja, Missões, Duelos");
  active = false;
  tick();
  await flush();
  assert.equal(ui.automationCount.textContent, "2");
});

test("cabeçalho alterna o bot e reflete alterações do popup", async () => {
  const { f, ui } = await page("");
  await ui.power.onclick();
  assert.equal(f.local.masterEnabled, true);
  assert.equal(ui.power.ariaPressed, "true");
  await ui.power.onclick();
  assert.equal(f.local.masterEnabled, false);
  f.changed({ masterEnabled: { newValue: true } }, "local");
  assert.equal(ui.power.textContent, "Bot ligado");
  assert.equal(ui.power.title, "Desligar bot");
});

test("sessão acumula apenas variações consecutivas do mesmo personagem", async () => {
  const f = fixture();
  f.local.masterEnabled = true;
  run(f.env, "updates", "session");
  await flush();
  const a = { at: f.now, owner: "a", gold: 40 },
    b = { at: f.now + 100, owner: "a", gold: 60 },
    c = { at: f.now + 200, owner: "b", gold: 1 };
  for (const [from, to] of [
    [a, b],
    [b, c]
  ])
    f.changed({ riftLedger: { oldValue: { last: from }, newValue: { last: to } } }, "local");
  f.now += 500;
  f.changed({ masterEnabled: { newValue: false } }, "local");
  await flush();
  const r = f.local.riftSessions[0];
  assert.equal(r.net, 20);
  assert.equal(r.samples, 1);
  assert.equal(r.end, f.now);
});

test("links salvos e diretos para Geral abrem Atributos sem perder a precedência da URL", async () => {
  for (const p of [await page("#geral"), await page("", "#geral")]) {
    assert.equal(p.location.hash, "#atributos");
    assert.equal(p.saved(), "#atributos");
    assert.deepEqual(
      p.sections.filter((s) => !s.hidden).map((s) => s.id),
      ["atributos"]
    );
  }
  const gear = await page("#aprimoramento", "#geral");
  assert.equal(gear.saved(), "#aprimoramento");
});

test("menu cobre cada seção e os controles preservam IDs únicos nas novas páginas", () => {
  const html = fs.readFileSync(path.join(__dirname, "../dist/extension/settings.html"), "utf8");
  const sections = new Map(
    [...html.matchAll(/<section id="([^"]+)"[^>]*>([\s\S]*?)<\/section>/g)].map((m) => [m[1], m[2]])
  );
  const menu = html.match(/<nav[\s\S]*?<\/nav>/)[0];
  assert.deepEqual(
    [...menu.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]).sort(),
    [...sections.keys()].sort()
  );
  for (const [id, section] of Object.entries({
    settingsScaleRange: "visao",
    autoStatToggle: "atributos",
    autoEnhanceToggle: "aprimoramento",
    maxDonorRaritySelect: "aprimoramento",
    maxFuseRaritySelect: "forja",
    exportPrefs: "perfis",
    diagnosis: "debug",
    diagCsv: "debug",
    diagJson: "debug"
  })) {
    const attr = 'id="' + id + '"';
    assert.equal(html.split(attr).length, 2);
    assert.ok(sections.get(section).includes(attr));
  }
  assert.doesNotMatch(sections.get("visao"), /diagnosis|Diagnóstico/);
});

test("saúde preserva lacunas, ignora consultas manuais e separa recuperações", async () => {
  const f = fixture();
  f.local.masterEnabled = true;
  run(f.env, "updates", "session");
  await flush();
  const sample = (t, periodMs = 60000, status = "Normal") =>
    f.changed(
      {
        riftFarmHealth: {
          newValue: {
            at: f.now + t,
            periodMs,
            status,
            ok: status === "Normal",
            lastRecovery: f.now + 500,
            delay: t
          }
        }
      },
      "local"
    );
  sample(1000);
  sample(5000, 0);
  sample(61000, 60000, "Recuperando leitura");
  sample(61000);
  sample(121000, 60000, "Sem conexão");
  sample(181000);
  sample(400000);
  sample(460000, 120000);
  sample(430000);
  await flush();
  const h = f.local.riftSessions[0].health;
  assert.deepEqual(
    [h.operational, h.recovering, h.unavailable, h.checks, h.recoveries, h.maxDelay],
    [60000, 60000, 60000, 6, 1, 460000]
  );
});
