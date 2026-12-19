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
