const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");

/** @param {string[]} files Scripts da extensão. @param {object} [env] Dependências simuladas. @returns {object} Contexto isolado. */
function load(files, env = {}) {
  const c = vm.createContext({ structuredClone: globalThis.structuredClone, ...env });
  c.window = c;
  for (const f of files)
    vm.runInContext(fs.readFileSync(path.resolve(__dirname, "../dist/extension", f + ".js"), "utf8"), c);
  return c;
}
const P = load(["constants", "helpers-core", "profiles"]).RiftProfiles;

test("Backup portátil separa configurações de sessão e estatísticas", () => {
  const d = P.snapshot({
    autoFuse: true,
    advanced: { reserve: 42 },
    masterEnabled: true,
    token: "secret",
    riftLedger: { events: [] }
  });
  const json = JSON.stringify(P.pack(d));
  assert.doesNotMatch(json, /secret|masterEnabled|riftLedger/);
  assert.equal(JSON.stringify(P.unpack(JSON.parse(json))), JSON.stringify(d));
  for (const edit of [
    (x) => (x.schema = 2),
    (x) => (x.version = "6.0.0"),
    (x) => (x.settings.masterEnabled = true),
    (x) => (x.settings.advanced.reserve = -1),
    (x) => (x.settings.duelClasses = ["unknown"]),
    (x) => (x.settings.advanced.constructor = {})
  ]) {
    const raw = JSON.parse(json);
    edit(raw);
    assert.throws(() => P.unpack(raw));
  }
});

test("Perfil de classe mantém edições, escala e debug e restaura o geral", () => {
  const d = P.snapshot({ advanced: { reserve: 17 }, debug: true, settingsScale: 100 });
  d.book.items.push({
    name: "Farm",
    cls: "warrior",
    settings: P.snapshot({ advanced: { reserve: 34 } }).settings
  });
  P.validateBook(d.book);
  const active = P.transition(d, "warrior");
  assert.equal(active.advanced.reserve, 34);
  assert.equal(active.debug, true);
  assert.equal(active.settingsScale, 100);
  active.advanced.reserve = 91;
  const edited = P.snapshot(active);
  assert.equal(P.transition(edited, "warrior"), null);
  const general = P.transition(edited, "cleric");
  assert.equal(general.advanced.reserve, 17);
  assert.equal(general.riftProfiles.active, "");
  assert.equal(P.transition(P.snapshot(general), "warrior").advanced.reserve, 91);
  d.book.items.push({ ...d.book.items[0], name: "Outro" });
  assert.throws(() => P.validateBook(d.book));
});

test("Debug aguarda a nova principal e ignora leituras anteriores à transferência", async () => {
  let leader = 1,
    unblock;
  const element = (tag) => ({
    tag,
    children: [],
    append(...nodes) {
      this.children.push(...nodes);
    },
    replaceChildren(...nodes) {
      this.children = nodes;
    }
  });
  const root = element("div"),
    feedback = element("p");
  const buttons = () => root.children.flatMap((x) => x.children).filter((x) => x.tag === "button");
  root.querySelectorAll = buttons;
  root.contains = (b) => buttons().includes(b);
  const tabs = {
    query: async () => [{ id: 1 }, { id: 2 }],
    sendMessage: async (id, { action }) => {
      if (action === "take") {
        leader = 0;
        return { requested: true };
      }
      return {
        role: leader === id ? "Principal" : "Observadora",
        canTake: id !== leader,
        queue: { queued: 0 },
        online: true,
        pauses: []
      };
    }
  };
  const { RiftHealth: h } = load(["health-panel"], {
    chrome: { tabs },
    document: { getElementById: (id) => (id === "healthTabs" ? root : feedback), createElement: element },
    RiftPanels: { register() {} },
    RiftStreamStorage: { onChanged() {} },
    setTimeout: () => 0,
    clearTimeout() {}
  });
  await h.refresh();
  assert.equal(buttons().length, 1);
  const query = tabs.query;
  tabs.query = () =>
    new Promise((resolve) => {
      unblock = () => resolve([]);
    });
  const stale = h.refresh();
  tabs.query = query;
  await buttons()[0].onclick();
  assert.equal(buttons().length, 0);
  leader = 2;
  await h.refresh();
  unblock();
  await stale;
  assert.equal(buttons().length, 1);
  assert.match(root.children[1].children[0].textContent, /Principal/);
  assert.match(feedback.textContent, /confirmado na aba 2/);
});

test("Troca de personagem descarta uma leitura pendente do perfil anterior", async () => {
  const data = P.snapshot({});
  data.book.items.push({ name: "Farm", cls: "warrior", settings: P.snapshot({ autoFuse: true }).settings });
  const state = { characterEpoch: 1, profileBook: data.book, lastCharacterSnapshot: {} };
  let release,
    writes = 0;
  const c = load(["constants", "helpers-core", "profiles", "class-profile"], {
    RiftStreamContentState: { state, botCtx: { isEpochCurrent: (e) => e === state.characterEpoch } },
    RiftStreamStorage: {
      get: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
      set: () => writes++
    }
  });
  c.RiftClassProfile.evaluate();
  assert.equal(state.profilePending, true);
  state.lastCharacterSnapshot.cls = "warrior";
  c.RiftClassProfile.evaluate();
  state.characterEpoch++;
  state.lastCharacterSnapshot = { cls: "cleric" };
  c.RiftClassProfile.evaluate();
  assert.equal(state.profilePending, true);
  release({ ...data.settings, riftProfiles: data.book });
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  assert.equal(writes, 0);
  assert.equal(state.profilePending, false);
});

test("preferências de divergência são opcionais, booleanas e preservadas no backup", () => {
  const advanced = { warnOnlyChance: true, warnOnlyCost: false };
  const result = P.unpack(JSON.parse(JSON.stringify(P.pack(P.snapshot({ advanced })))));
  assert.equal(result.settings.advanced.warnOnlyChance, true);
  assert.equal(result.settings.advanced.warnOnlyCost, false);
  assert.throws(() => P.snapshot({ advanced: { warnOnlyChance: 1 } }));
  assert.equal(P.snapshot({}).settings.advanced.warnOnlyCost, undefined);
});

test("Importa backups 4.x e 5.x com escala e exceções de diagnóstico", () => {
  const data = P.snapshot({ advanced: { warnOnlyCost: true, warnOnlyChance: true }, settingsScale: 110 });
  for (const version of ["4.8.1", "5.0.0"]) {
    const raw = JSON.parse(JSON.stringify(P.pack(data)));
    raw.version = version;
    assert.equal(JSON.stringify(P.unpack(raw)), JSON.stringify(data));
  }
});

test("Modelo manual preserva o perfil anterior e as opções globais até a confirmação", () => {
  const d = P.snapshot({ autoFuse: true, settingsScale: 110, debug: true });
  d.book.items.push(
    { name: "Farm", cls: "warrior", settings: d.settings },
    { name: "Economia", cls: "", settings: P.snapshot({ settingsScale: 130 }).settings }
  );
  const live = P.snapshot(P.transition(d, "warrior"));
  assert.throws(() => P.applyModel(live, "Economia"), /destino/);
  assert.throws(() => P.applyModel(live, "Economia", "Outro"), /destino/);
  const next = P.applyModel(live, "Economia", "Farm");
  assert.equal(live.book.items.length, 2);
  assert.equal(next.settings.autoFuse, false);
  assert.equal(next.settings.settingsScale, 110);
  assert.equal(next.settings.debug, true);
  assert.equal(next.book.items.at(-1).settings.autoFuse, true);
  assert.equal(next.book.items.at(-1).cls, "");
  assert.equal(P.unpack(P.pack(next)).book.active, "Farm");
  while (live.book.items.length < 40)
    live.book.items.push({ name: "P" + live.book.items.length, cls: "", settings: d.settings });
  assert.throws(() => P.applyModel(live, "Economia", "Farm"), /espaço/);
});

test("Backup rejeita divergência do perfil ativo, aceita chaves reordenadas e omite revisão local", () => {
  const d = P.snapshot({ autoFuse: true, riftPrefRevision: 11 });
  d.book.items.push({ name: "Farm", cls: "warrior", settings: d.settings });
  const backup = JSON.parse(
    JSON.stringify(P.pack(P.snapshot({ ...P.transition(d, "warrior"), riftPrefRevision: 11 })))
  );
  assert.equal("revision" in backup, false);
  backup.settings = Object.fromEntries(Object.entries(backup.settings).reverse());
  assert.doesNotThrow(() => P.unpack(backup));
  backup.settings.autoFuse = false;
  assert.throws(() => P.unpack(backup), /divergem/);
});

/** @returns {object} Dois clientes com leituras independentes e um background real em memória. */
function clients() {
  const db = { advanced: { reserve: 100 } },
    listeners = [];
  const local = {
    get: async (defaults) => structuredClone({ ...defaults, ...db }),
    set: async (patch) => Object.assign(db, structuredClone(patch))
  };
  const runtime = {
    id: "test",
    getURL: (path) => "chrome-extension://test/" + path,
    onMessage: { addListener: (fn) => listeners.push(fn) }
  };
  const browser = {
    runtime,
    storage: { local },
    alarms: { get: async () => true, onAlarm: { addListener() {} } }
  };
  load(["background"], { browser, RiftHistory: { transact: async () => {} } });
  const send = (msg, sender = { id: "test", url: runtime.getURL("settings.html#perfis") }) =>
    new Promise((resolve) => {
      if (!listeners[0](msg, sender, resolve)) resolve(null);
    });
  runtime.sendMessage = send;
  const client = () => load(["storage"], { browser }).RiftStreamStorage;
  return { a: client(), b: client(), db, local, send };
}

test("Edições concorrentes em limites distintos mantêm os dois valores", async () => {
  const { a, b, db } = clients();
  await Promise.all([
    a.edit("advanced", "reserve", 500, 100, {}, ""),
    b.edit("advanced", "cap_gold", 200, undefined, {}, "")
  ]);
  assert.deepEqual(db.advanced, { reserve: 500, cap_gold: 200 });
  assert.equal(db.riftPrefRevision, 2);
});
test("Edições simultâneas no mesmo limite exigem revisão, inclusive após troca de perfil", async () => {
  const { a, b, db } = clients();
  const results = await Promise.allSettled([
    a.edit("advanced", "reserve", 500, 100, {}, ""),
    b.edit("advanced", "reserve", 300, 100, {}, "")
  ]);
  assert.equal(results.filter((r) => r.reason?.conflict).length, 1);
  await assert.rejects(a.commit({ debug: true }, 0), /Preferências/);
  await a.commit({ riftProfiles: { active: "Farm" } }, 1);
  await assert.rejects(b.edit("advanced", "reserve", 900, db.advanced.reserve, {}, ""), /Preferências/);
  assert.equal(db.riftPrefRevision, 2);
});
test("Falha local não bloqueia a próxima gravação nem permite chaves estranhas", async () => {
  const { a, local, db, send } = clients(),
    write = local.set;
  local.set = async () => {
    throw Error("quota");
  };
  await assert.rejects(a.commit({ debug: true }, 0), /gravação/);
  local.set = write;
  await assert.rejects(a.commit({ masterEnabled: true }, 0));
  await assert.rejects(a.commit({ riftLedger: {} }, 0));
  assert.equal(
    await send(
      { channel: "rift-preferences", patch: { debug: true }, revision: 0 },
      { id: "test", url: "https://example.org/" }
    ),
    null
  );
  await a.commit({ debug: true }, 0);
  assert.equal(db.riftPrefRevision, 1);
});
test("Transição de classe passa pelo escritor e não substitui uma edição mais recente", async () => {
  const { db, send, a } = clients();
  const d = P.snapshot(db);
  d.book.items.push({ name: "Farm", cls: "warrior", settings: P.snapshot({ autoFuse: true }).settings });
  const patch = P.transition(d, "warrior");
  const change = { channel: "rift-preferences", patch, revision: 0 };
  const sender = { id: "test", tab: { id: 1 }, frameId: 0, url: "https://riftstream.com.br/" };
  assert.equal((await send(change, sender)).ok, true);
  await a.edit("advanced", "reserve", 999, undefined, {}, "Farm");
  assert.equal((await send(change, sender)).conflict, true);
  assert.equal(db.advanced.reserve, 999);
});

test("Edição avançada iniciada antes da troca de classe restaura o valor confirmado", async () => {
  const { a, db } = clients();
  const events = {},
    warnings = [];
  let changed;
  const field = {
    dataset: { pref: "tier" },
    type: "number",
    min: 0,
    max: 8,
    value: "3",
    addEventListener: (event, fn) => (events[event] = fn),
    set disabled(value) {
      if (value) events.blur();
    }
  };
  load(["options"], {
    RiftStreamStorage: {
      ...a,
      onChanged(fn) {
        changed = fn;
      },
      report: (error) => warnings.push(error)
    },
    document: { querySelectorAll: () => [field] }
  });
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  field.value = "6";
  events.input();
  db.riftProfiles = { active: "Farm" };
  db.advanced = { tier: 4 };
  changed({ riftProfiles: { newValue: db.riftProfiles }, advanced: { newValue: db.advanced } });
  await field.onchange();
  assert.equal(db.advanced.tier, 4);
  assert.equal(Number(field.value), 4);
  assert.equal(warnings[0].conflict, true);
});

const V2 = load(["constants", "helpers-core", "profiles"], { crypto: globalThis.crypto }).RiftProfiles;
/** @returns {object} Perfil legado com opções efetivas mais recentes que o modelo salvo. */
function legacyFarm() {
  const data = V2.snapshot({ advanced: { reserve: 100 }, settingsScale: 110, debug: true });
  data.book.items.push({
    name: "Farm",
    cls: "warrior",
    settings: V2.snapshot({ autoFuse: true, maxFuseRarity: 2 }).settings
  });
  return V2.snapshot({
    ...V2.transition(data, "warrior"),
    advanced: { reserve: 620, lossLimit: 3, conservative: true }
  });
}
test("migração concorrente preserva uma cópia recuperável e não regrava o estado de execução", async () => {
  const { a, b, db } = clients();
  const live = legacyFarm();
  Object.assign(db, live.settings, { riftProfiles: live.book, masterEnabled: true });
  const attempts = await Promise.allSettled([a, b].map((c) => c.commit(V2.migration(live, null), 0)));
  assert.equal(attempts.filter((r) => r.reason?.conflict).length, 1);
  assert.equal(db.masterEnabled, true);
  assert.equal(db.riftPrefRevision, 1);
  assert.equal(V2.unpack(db.riftMigrationBackup).settings.advanced.reserve, 620);
  assert.equal(V2.migration(V2.snapshot(db), db.riftMigrationBackup), null);
  assert.ok(!("riftMigrationBackup" in V2.migration(live, db.riftMigrationBackup)));
  assert.equal(live.book.items[0].id, undefined);
});
test("V2 restaura classe, limites e configuração geral sem duplicar o perfil ativo", () => {
  const doc = V2.exportV2(legacyFarm());
  assert.equal(doc.schemaVersion, 2);
  assert.equal(doc.activeId, doc.profiles[0].id);
  assert.equal(doc.bindings[0].profileId, doc.activeId);
  assert.equal(doc.profiles[0].settings.settingsScale, undefined);
  assert.equal(doc.settings, undefined);
  doc.appVersion = "6.0.0";
  const state = V2.unpack(JSON.parse(JSON.stringify(doc)));
  assert.equal(state.settings.advanced.lossLimit, 3);
  assert.equal(state.settings.advanced.conservative, true);
  assert.equal(state.settings.maxFuseRarity, 2);
  const base = V2.transition(state, "cleric");
  assert.equal(base.advanced.reserve, 100);
  assert.equal(base.debug, true);
  assert.equal(base.settingsScale, 110);
  assert.equal(V2.exportV2(V2.snapshot(base)).profiles[0].id, doc.activeId);
});
test("V2 rejeita UUIDs repetidos, vínculos quebrados, campos extras e limites inválidos", () => {
  for (const edit of [
    (d) => d.profiles.push({ ...d.profiles[0], name: "Outro" }),
    (d) => (d.activeId = "inexistente"),
    (d) => (d.bindings[0].profileId = null),
    (d) => d.bindings.push(d.bindings[0]),
    (d) => (d.global.token = "EXEMPLO"),
    (d) => (d.profiles[0].settings.debug = true),
    (d) => (d.profiles[0].settings.advanced.reserve = -1),
    (d) => (d.schemaVersion = 3)
  ]) {
    const raw = V2.exportV2(legacyFarm());
    edit(raw);
    assert.throws(() => V2.unpack(raw));
  }
});
test("perfil individual entra como cópia independente, manual e com globais locais", () => {
  const state = V2.identify(legacyFarm());
  const raw = V2.single(state.book.items[0]);
  assert.doesNotMatch(JSON.stringify(raw), /"(id|debug|settingsScale|cls|activeId|bindings)"/);
  const next = V2.appendModel(state, raw);
  const [original, copy] = next.book.items;
  assert.equal(copy.name, "Farm (cópia 1)");
  assert.notEqual(copy.id, original.id);
  assert.equal(copy.cls, "");
  assert.equal(copy.settings.settingsScale, 110);
  copy.settings.advanced.reserve = 0;
  assert.equal(original.settings.advanced.reserve, 620);
  assert.equal(raw.settings.advanced.reserve, 620);
  assert.equal(next.book.active, "Farm");
  assert.equal(state.book.items.length, 1);
  assert.throws(() => V2.appendModel(state, { ...raw, cls: "cleric" }));
});
test("falha de armazenamento na migração mantém o legado e permite nova tentativa", async () => {
  const { a, db, local } = clients();
  const live = legacyFarm();
  db.riftProfiles = live.book;
  const save = local.set;
  local.set = async () => {
    throw Error("quota");
  };
  await assert.rejects(a.commit(V2.migration(live, null), 0));
  assert.equal(db.riftMigrationBackup, undefined);
  assert.equal(db.riftProfiles.items[0].id, undefined);
  local.set = save;
  await a.commit(V2.migration(live, null), 0);
  assert.ok(db.riftProfiles.items[0].id);
});

test("painel migra, revisa importação sem gravar e restaura a cópia anterior", async () => {
  const { a, db } = clients();
  const data = legacyFarm();
  Object.assign(db, data.settings, { riftProfiles: data.book, masterEnabled: true });
  const nodes = new Map();
  const element = () => ({
    dataset: {},
    setAttribute() {},
    append() {},
    replaceChildren() {},
    scrollIntoView() {},
    add() {},
    querySelector: () => ({ textContent: "Seção" })
  });
  const get = (id) => {
    if (!nodes.has(id)) nodes.set(id, element());
    return nodes.get(id);
  };
  let notify;
  load(["constants", "helpers-core", "profiles", "profile-panel"], {
    crypto: globalThis.crypto,
    RiftStreamStorage: {
      ...a,
      onChanged(fn) {
        notify = fn;
      }
    },
    document: { getElementById: get, createElement: element, querySelector: element },
    Option: class {}
  });
  await require("node:timers/promises").setImmediate();
  assert.ok(db.riftMigrationBackup);
  assert.ok(db.riftProfiles.items[0].id);
  const raw = V2.single(db.riftProfiles.items[0]);
  const input = { target: { files: [{ size: 512, text: async () => JSON.stringify(raw) }] } };
  await get("profileFile").onchange(input);
  assert.equal(get("reviewBox").hidden, false);
  assert.equal(db.riftProfiles.items.length, 1);
  assert.equal(db.masterEnabled, true);
  await get("applyPrefs").onclick();
  assert.equal(db.riftProfiles.items.length, 2);
  assert.equal(db.masterEnabled, false);
  assert.equal(db.riftImportBackup.profiles.length, 1);
  notify({ riftImportBackup: {} });
  await require("node:timers/promises").setImmediate();
  assert.equal(get("restoreImport").hidden, false);
  await get("restoreImport").onclick();
  await get("applyPrefs").onclick();
  assert.equal(db.riftProfiles.items.length, 1);
  assert.equal(db.riftImportBackup.profiles.length, 2);
  assert.equal(db.advanced.reserve, 620);
  assert.equal(db.riftProfiles.active, "Farm");
});

const { prepareProfiles } = require("../src/background/modules/profile-write.js");
const { createPreferenceWriter } = require("../src/background/modules/preference-writer.js");
const { previous, retained, stage } = require("../src/shared/modules/profile-journal.js");
const { forgeScope, losses, profileScope } = require("../src/shared/modules/forge-session.js");
/** @param {object} t Contexto do teste. @returns {object} Escritor real com armazenamento isolado. */
function repository(t) {
  const { IDBFactory } = require("fake-indexeddb");
  const old = globalThis.indexedDB;
  globalThis.indexedDB = new IDBFactory();
  t.after(() => {
    globalThis.indexedDB = old;
  });
  const start = V2.identify(legacyFarm());
  const db = { ...start.settings, riftProfiles: start.book, riftPrefRevision: 0 };
  const local = {
    get: async (fields) =>
      structuredClone(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, db[k] ?? v]))),
    set: async (patch) => Object.assign(db, structuredClone(patch))
  };
  const writer = createPreferenceWriter(local, (patch, revision) => prepareProfiles(local, patch, revision));
  const save = (patch) => writer({ patch, revision: db.riftPrefRevision });
  return { db, local, save, book: () => structuredClone(db.riftProfiles) };
}
test("IndexedDB agrupa edições rápidas e recupera a configuração efetiva sem reativar o bot", async (t) => {
  const { save, db } = repository(t);
  await save({ advanced: { reserve: 710 } });
  await save({ advanced: { reserve: 820 } });
  assert.equal(db.riftProfileJournal.entries.length, 1);
  const entry = db.riftProfileJournal.entries[0];
  assert.equal(entry.item, undefined);
  const prior = await previous(entry);
  assert.equal(prior.settings.advanced.reserve, 620);
  const next = V2.restoreVersion(V2.snapshot(db), prior);
  await save({ ...next.settings, riftProfiles: next.book, masterEnabled: false });
  assert.equal(db.masterEnabled, false);
  assert.equal(db.advanced.reserve, 620);
  assert.equal((await previous(db.riftProfileJournal.entries[0])).settings.advanced.reserve, 820);
});
test("renomear preserva metas, sequência, vínculo e identidade mesmo reutilizando o nome anterior", async (t) => {
  const { save, book, db } = repository(t);
  const s = { profileBook: book(), lastCharacterSnapshot: { cls: "warrior", id: "x" } };
  s.forgeStreaks = { [forgeScope(s)]: 3 };
  const renamed = book();
  renamed.items[0].name = renamed.active = "Novo";
  await save({ riftProfiles: renamed });
  s.profileBook = book();
  assert.equal(profileScope(s.profileBook), "Farm");
  assert.equal(losses(s), 3);
  const next = V2.appendModel(V2.snapshot(db), { ...V2.single(renamed.items[0]), name: "Farm" });
  await save({ riftProfiles: next.book });
  assert.notEqual(book().items[1].scope, "Farm");
  assert.equal(book().items[0].cls, "warrior");
});
test("perfil protegido bloqueia autosave, exclusão e troca por backup, mas permite globais e desvinculação após desbloqueio", async (t) => {
  const { save, book, db } = repository(t);
  const locked = book();
  locked.items[0].locked = locked.items[0].favorite = true;
  await save({ riftProfiles: locked });
  const doc = V2.unpack(V2.exportV2(V2.snapshot(db)));
  assert.equal(doc.book.items[0].favorite, true);
  assert.equal(doc.book.items[0].locked, true);
  await assert.rejects(save({ advanced: { reserve: 0 } }), /PROFILE_LOCKED/);
  await assert.rejects(save({ riftProfiles: { items: [], active: "", base: null } }), /PROFILE_LOCKED/);
  await save({ settingsScale: 125, debug: false });
  assert.equal(db.settingsScale, 125);
  const changed = book();
  changed.items[0].locked = false;
  await assert.rejects(save({ riftProfiles: changed }), /PROFILE_LOCKED/);
  await save({ riftProfiles: changed, riftUnlockId: changed.items[0].id });
  await save({ advanced: { reserve: 250 } });
  assert.equal(db.advanced.reserve, 250);
  assert.ok(!("riftUnlockId" in db));
});
test("exclusão recuperável por sete dias restaura uma cópia manual com o mesmo UUID", async (t) => {
  const { save, db, book } = repository(t);
  const old = book();
  await save({ ...old.base, riftProfiles: { items: [], active: "", base: null }, masterEnabled: false });
  const entry = db.riftProfileJournal.entries[0];
  assert.ok(retained(entry, entry.at + 6 * 86400000));
  assert.equal(retained(entry, entry.at + 7 * 86400000), false);
  const recovered = V2.restoreVersion(V2.snapshot(db), await previous(entry));
  assert.equal(recovered.book.items[0].cls, "");
  assert.equal(recovered.book.items[0].id, old.items[0].id);
  assert.equal(recovered.book.active, "");
  assert.equal(recovered.settings.advanced.reserve, 100);
});
test("gravação local interrompida oculta a revisão não publicada e preserva a anterior", async (t) => {
  const { save, db, local } = repository(t);
  await save({ advanced: { reserve: 710 } });
  const first = structuredClone(db.riftProfileJournal);
  const set = local.set;
  local.set = async () => {
    throw Error("quota");
  };
  await assert.rejects(save({ advanced: { reserve: 880 }, masterEnabled: false }), /quota/);
  assert.deepEqual(db.riftProfileJournal, first);
  local.set = set;
  await save({ advanced: { reserve: 900 }, masterEnabled: false });
  assert.equal((await previous(first.entries[0])).settings.advanced.reserve, 620);
  assert.equal((await previous(db.riftProfileJournal.entries[0])).settings.advanced.reserve, 710);
});
test("limita a 30 revisões por perfil e impede leitura após a expiração", async (t) => {
  repository(t);
  let index = { entries: [] };
  const state = V2.identify(legacyFarm());
  for (let i = 1; i <= 32; i++)
    index = await stage(index, [{ kind: "Renomeação", item: state.book.items[0] }], state.book, i);
  assert.equal(index.entries.length, 30);
  assert.equal(index.entries.at(-1).revision, 3);
  await assert.rejects(previous({ ...index.entries[0], at: 0 }), /expirou/);
});

const { editPlan, mergeModels, conflicts } = require("../src/shared/modules/profile-plans.js");
const {
  temporaryPatch,
  recoverTemporary,
  sessionValid
} = require("../src/background/modules/temporary-profile.js");
/** @returns {object} Configuração com perfil ativo e segundo modelo manual. */
function studioState() {
  const live = V2.identify(legacyFarm());
  const raw = V2.single(live.book.items[0]);
  raw.name = "Economia";
  raw.settings.advanced.reserve = 900;
  raw.settings.autoFuse = false;
  return V2.appendModel(live, raw);
}
test("editor altera só o modelo inativo e preserva as opções globais", () => {
  const live = studioState(),
    item = live.book.items[1];
  const draft = structuredClone(item.settings);
  draft.advanced.reserve = 20;
  draft.debug = false;
  draft.settingsScale = 130;
  const next = editPlan(V2, live, item.id, draft);
  assert.equal(next.book.items[1].settings.advanced.reserve, 20);
  assert.equal(next.book.items[1].settings.debug, true);
  assert.equal(next.book.items[1].settings.settingsScale, 110);
  assert.equal(live.book.items[1].settings.advanced.reserve, 900);
  assert.equal(next.settings.advanced.reserve, 620);
  draft.advanced.reserve = -1;
  assert.throws(() => editPlan(V2, live, item.id, draft));
});
test("edição de perfil ativo ou protegido cria cópia manual sem compartilhar referências", () => {
  const live = studioState();
  live.book.items[1].locked = true;
  for (const item of live.book.items) {
    const draft = structuredClone(item.settings);
    draft.advanced.reserve = 120;
    const next = editPlan(V2, live, item.id, draft);
    assert.equal(next.book.items.length, 3);
    assert.equal(next.book.items[2].cls, "");
    assert.notEqual(next.book.items[2].id, item.id);
    assert.equal(next.book.items[2].settings.advanced.reserve, 120);
    assert.equal(next.settings.advanced.reserve, 620);
    assert.equal(next.book.items[1].settings.advanced.reserve, 900);
  }
});
test("mesclagem resolve por UUID ou nome e rejeita destinos ambíguos ou repetidos", () => {
  const live = studioState();
  const [farm, extra] = live.book.items;
  const renamed = { ...extra, name: "Outro", settings: farm.settings };
  const next = mergeModels(V2, live, [
    { item: renamed, mode: "replace" },
    { item: farm, mode: "skip" },
    { item: extra, mode: "copy" }
  ]);
  assert.equal(next.book.items[1].name, "Economia");
  assert.equal(next.book.items[1].settings.advanced.reserve, 620);
  assert.equal(next.book.items[2].name, "Economia (cópia 1)");
  assert.equal(conflicts(live, { ...extra, name: farm.name }).canReplace, false);
  assert.equal(conflicts(live, { ...extra, id: globalThis.crypto.randomUUID() }).canReplace, true);
  assert.throws(() => mergeModels(V2, live, [{ item: farm, mode: "replace" }]));
  assert.throws(() =>
    mergeModels(V2, live, [
      { item: extra, mode: "replace" },
      { item: renamed, mode: "replace" }
    ])
  );
});
/** @returns {object} Simula o ciclo de vida da instalação e o escritor por revisão. */
function profileSession() {
  const live = studioState();
  const db = { ...live.settings, riftProfiles: live.book, riftPrefRevision: 0, masterEnabled: false };
  const memory = {};
  const storage = {
    local: {
      get: async (defaults) => structuredClone({ ...defaults, ...db }),
      set: async (changes) => Object.assign(db, structuredClone(changes))
    },
    session: { get: async () => memory, set: async (changes) => Object.assign(memory, changes) }
  };
  const write = createPreferenceWriter(storage.local, (patch) => temporaryPatch(storage, patch));
  const start = () =>
    write({
      patch: { riftSessionAction: { type: "start", id: live.book.items[1].id, base: live.settings } },
      revision: db.riftPrefRevision
    });
  return { live, db, storage, memory, write, start };
}
test("sessão temporária aplica o modelo sem contaminar o backup, o perfil ou a configuração geral", async () => {
  const { db, start, storage, write } = profileSession();
  assert.ok((await start()).ok);
  assert.equal(db.autoFuse, false);
  assert.equal(db.advanced.reserve, 900);
  assert.ok(await sessionValid(storage, db.riftTemporary));
  const copy = V2.unpack(V2.exportV2(V2.snapshot(db)));
  assert.equal(copy.settings.advanced.reserve, 620);
  assert.equal(copy.book.active, "Farm");
  await assert.rejects(write({ patch: { autoFuse: true }, revision: 1 }), /SESSION_BUSY/);
  await write({ patch: { settingsScale: 125 }, revision: 1 });
  await write({ patch: { riftSessionAction: "stop" }, revision: 2 });
  assert.equal(db.advanced.reserve, 620);
  assert.equal(db.autoFuse, true);
  assert.equal(db.settingsScale, 125);
  assert.equal(db.riftTemporary, null);
  assert.equal(db.masterEnabled, false);
});
test("reinício do worker mantém sessão válida, reinício do navegador restaura com o bot desligado", async () => {
  const { db, start, storage, write, memory } = profileSession();
  await start();
  db.masterEnabled = true;
  await recoverTemporary(storage, write);
  assert.equal(db.advanced.reserve, 900);
  delete memory.riftTemporaryKey;
  assert.equal(await sessionValid(storage, db.riftTemporary), false);
  await recoverTemporary(storage, write);
  assert.equal(db.masterEnabled, false);
  assert.equal(db.advanced.reserve, 620);
  assert.equal(db.riftTemporary, null);
});
test("não inicia temporário com operação pendente, bot ligado ou API indisponível", async () => {
  const { db, start, storage } = profileSession();
  db.masterEnabled = true;
  await assert.rejects(start(), /SESSION_BUSY/);
  db.masterEnabled = false;
  db.riftPendingWrite = { id: "ocupado" };
  await assert.rejects(start(), /SESSION_BUSY/);
  delete db.riftPendingWrite;
  delete storage.session;
  await assert.rejects(start(), /SESSION_BUSY/);
  assert.equal(db.riftPrefRevision, 0);
});

test("backup externo importa a base e só ativa o vínculo após confirmação local da classe", () => {
  const live = studioState();
  const imported = V2.importBook(V2.exportV2(live));
  assert.equal(imported.book.active, "");
  assert.equal(imported.settings.advanced.reserve, 100);
  assert.equal(imported.settings.settingsScale, 110);
  assert.equal(V2.transition(imported, "warrior").advanced.reserve, 620);
});
test("troca de classe aguarda o término do perfil temporário", () => {
  const state = {
    temporary: { key: "local" },
    profilePending: true,
    characterEpoch: 7,
    lastCharacterSnapshot: { cls: "warrior" },
    profileBook: studioState().book
  };
  const ctx = load(["class-profile"], {
    RiftStreamContentState: { state, botCtx: { isEpochCurrent: () => true } }
  });
  ctx.RiftClassProfile.evaluate();
  assert.equal(state.profilePending, false);
  assert.equal(state.temporary.key, "local");
});

test("cópia confirmada isola a origem, preserva o UUID e bloqueia destino protegido", () => {
  const live = legacyFarm();
  live.book.items.push({
    name: "Manual",
    cls: "",
    settings: V2.snapshot({ advanced: { reserve: 990 } }).settings
  });
  const saved = V2.identify(live);
  const next = V2.applyModel(saved, "Manual", "Farm");
  assert.equal(next.book.items[0].id, saved.book.items[0].id);
  assert.equal(next.book.items[0].cls, "warrior");
  assert.equal(next.book.items[2].settings.advanced.reserve, 620);
  next.settings.advanced.reserve = 500;
  assert.equal(next.book.items[1].settings.advanced.reserve, 990);
  assert.equal(saved.settings.advanced.reserve, 620);
  saved.book.items[0].locked = true;
  assert.throws(() => V2.applyModel(saved, "Manual", "Farm"), /protegido/);
});
test("backup legado 5.1.0 migra e reabre em V2 com limites e proteções inalterados", () => {
  const old = V2.pack(legacyFarm());
  old.version = "5.1.0";
  const imported = V2.unpack(JSON.parse(JSON.stringify(old)));
  const patch = V2.migration(imported, null);
  const upgraded = V2.snapshot({ ...imported.settings, ...patch });
  const recovered = V2.unpack(JSON.parse(JSON.stringify(V2.exportV2(upgraded))));
  assert.deepEqual(
    JSON.parse(JSON.stringify(recovered.settings)),
    JSON.parse(JSON.stringify(imported.settings))
  );
  assert.equal(recovered.book.items[0].id, patch.riftProfiles.items[0].id);
  assert.equal(recovered.book.base.advanced.reserve, 100);
  assert.equal(V2.migration(upgraded, patch.riftMigrationBackup), null);
});
