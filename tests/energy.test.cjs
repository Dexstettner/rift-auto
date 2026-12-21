/** @fileoverview Relógio e APIs de abas simulados. Nenhuma chamada à API do jogo. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { energy, classify, record } = require("../src/shared/modules/energy.js");
const { farmHealth, protectTab } = require("../src/background/modules/farm-health.js");
const flush = () => new Promise(setImmediate);

test("modos mantêm o teto de frequência e aceitam proteção independente", () => {
  assert.equal(energy().mode, "balanced");
  assert.equal(energy({ mode: "desconhecido" }).mode, "balanced");
  assert.equal(energy({ mode: "eco" }).protect, false);
  assert.equal(energy({ mode: "long", protect: false }).protect, false);
  assert.equal(energy({ mode: "eco", protect: true }).protect, true);
  for (const [mode, character, watch, minutes] of [
    ["eco", 60000, 60000, 5],
    ["balanced", 20000, 15000, 2],
    ["long", 20000, 15000, 1]
  ]) {
    const policy = energy({ mode });
    assert.deepEqual([policy.character, policy.watch, policy.minutes], [character, watch, minutes]);
  }
});
test("atraso isolado, repetição e problemas de transporte têm diagnósticos distintos", () => {
  const check = (h) => classify([{ id: 7, health: { role: "Principal", online: true, ...h } }], null, 500000);
  assert.equal(check({ delay: 5000 }).status, "Normal");
  assert.equal(check({ delay: 15000 }).status, "Atraso leve");
  assert.equal(check({ delay: 65000, lateCount: 1 }).status, "Atraso elevado");
  assert.match(check({ lateCount: 2 }).status, /Possível/);
  assert.equal(check({ online: false, lateCount: 3 }).status, "Sem conexão");
  assert.equal(
    check({ pauses: [{ type: "POLL_CHARACTER", status: 503 }], stalled: true }).status,
    "Falha de rede ou servidor"
  );
  assert.equal(check({ pauses: [{ status: 429 }] }).status, "Limite da API");
  assert.equal(check({ stalled: true, lastReading: 1 }).status, "Intervenção necessária");
  assert.equal(check({ reconciling: true }).ok, false);
  assert.equal(check({ idle: true, lateCount: 4 }).status, "Ociosa");
  assert.equal(check({ idle: true }).ok, true);
});
test("amostras expiram em 24 h e leitura manual não infla disponibilidade", () => {
  const state = { at: 100, status: "Normal", ok: true, tab: 1 };
  let history = record(null, state, true);
  history = record(history, { ...state, at: 200 }, false);
  assert.equal(history.events.length, 1);
  assert.equal(history.samples.length, 1);
  history = record(history, { ...state, at: 86400100, ok: false, status: "Sem conexão" }, true);
  assert.deepEqual(history.samples, [{ at: 86400100, ok: false }]);
  assert.equal(history.events.length, 1);
  for (let i = 0; i < 110; i++) history = record(history, { ...state, at: 86400200 + i, tab: i }, false);
  assert.equal(history.events.length, 100);
});
/** @returns {object} Abas e alarmes controláveis com preferências de descarte distintas. */
function harness() {
  const db = { masterEnabled: true },
    session = {},
    events = {},
    calls = [],
    updates = [];
  const tabs = [1, 2, 3].map((id) => ({ id, url: "https://riftstream.com.br/", autoDiscardable: id !== 3 }));
  const event = (name) => ({
    addListener: (fn) => {
      events[name] = fn;
    }
  });
  let alarm,
    owner = 1;
  const api = {
    alarms: {
      get: async () => alarm,
      create: async (name, config) => {
        alarm = { name, ...config };
      },
      clear: async () => {
        alarm = null;
      },
      onAlarm: event("alarm")
    },
    storage: {
      local: {
        get: async (defaults) => ({ ...defaults, ...db }),
        set: async (patch) => Object.assign(db, patch)
      },
      session: {
        get: async () => ({ ...session }),
        set: async (patch) => Object.assign(session, patch),
        remove: async (k) => delete session[k]
      },
      onChanged: event("local")
    },
    tabs: {
      onRemoved: event("removed"),
      onUpdated: event("updated"),
      query: async () => tabs,
      get: async (id) => tabs.find((t) => t.id === id),
      update: async (id, patch) => {
        updates.push([id, patch.autoDiscardable]);
        Object.assign(
          tabs.find((t) => t.id === id),
          patch
        );
      },
      sendMessage: async (id, msg) => {
        calls.push([id, msg.action]);
        return { role: id === owner ? "Principal" : "Observadora", online: true };
      }
    }
  };
  return {
    api,
    tabs,
    db,
    session,
    calls,
    updates,
    events,
    alarm: () => alarm,
    transfer: (id) => {
      owner = id;
    }
  };
}
test("watchdog independente reconfigura o alarme e transfere somente a proteção própria", async () => {
  const h = harness(),
    refresh = farmHealth(h.api);
  await flush();
  assert.equal(h.alarm().periodInMinutes, 2);
  assert.deepEqual(h.updates, [[1, false]]);
  assert.equal(h.db.riftFarmHealth.samples.length, 0);
  h.transfer(2);
  h.db.riftEnergy = { mode: "long" };
  h.events.local({ riftEnergy: { newValue: h.db.riftEnergy } }, "local");
  await flush();
  assert.equal(h.alarm().periodInMinutes, 1);
  assert.deepEqual(h.updates.slice(-2), [
    [1, true],
    [2, false]
  ]);
  h.events.alarm({ name: "rift-farm-health" });
  await flush();
  assert.equal(h.db.riftFarmHealth.samples.length, 1);
  assert.ok(h.calls.some(([, action]) => action === "watchdog"));
  h.db.riftEnergy = { mode: "eco" };
  await refresh();
  assert.equal(h.alarm().periodInMinutes, 5);
  assert.equal(h.tabs[1].autoDiscardable, true);
  h.transfer(3);
  h.db.riftEnergy = { mode: "balanced" };
  await refresh();
  assert.equal(h.db.riftFarmHealth.protection, "Já protegida pelo navegador");
  h.db.masterEnabled = false;
  await refresh();
  assert.equal(h.alarm(), null);
  assert.equal(h.tabs[2].autoDiscardable, false);
  assert.deepEqual(h.session, {});
});
test("não envia mensagens a abas descartadas ou congeladas, nem escolhe duas executoras", async () => {
  const h = harness();
  h.tabs[0].frozen = true;
  h.tabs[1].discarded = true;
  farmHealth(h.api);
  await flush();
  assert.deepEqual(h.calls, [[3, "status"]]);
  assert.equal(h.db.riftFarmHealth.status, "Aba congelada");
  assert.equal(h.db.riftFarmHealth.tab, null);
  const both = [1, 2].map((id) => ({ id, health: { role: "Principal" } }));
  assert.equal(classify(both, null, 10).tab, null);
  assert.equal(classify([{ discarded: true }], null, 10).status, "Aba descartada");
});
test("falha ao mudar a proteção não deixa a aba marcada como nossa", async () => {
  const h = harness();
  h.api.tabs.update = async () => {
    throw Error("indisponível");
  };
  await assert.rejects(protectTab(h.api, 1));
  assert.deepEqual(h.session, {});
  delete h.api.storage.session;
  assert.equal(await protectTab(h.api, 1), "Indisponível");
});

test("alternância de modos não acumula timers nem dispara leituras em rajada após suspensão", () => {
  const vm = require("node:vm"),
    fs = require("node:fs"),
    path = require("node:path");
  const timers = new Map(),
    calls = [],
    handlers = {};
  let now = 100000,
    sequence = 0;
  const state = {
    masterEnabled: true,
    energy: { mode: "eco" },
    lastUpdate: now,
    lastCharacterSnapshot: {},
    autoFuse: true
  };
  const w = {
    RiftStreamConstants: {
      BACKGROUND_POLL_INTERVAL_MS: 20000,
      MISSIONS_BACKGROUND_POLL_INTERVAL_MS: 600000,
      FOCUS_DEBOUNCE_MS: 300
    },
    RiftStreamHelpersCore: { isPageUnfocusedOrHidden: () => false },
    RiftStreamContentState: {
      state,
      polls: { usesCharacter: () => true, request: (k) => calls.push(k) },
      logInfo() {}
    },
    document: {
      hidden: true,
      addEventListener(k, fn) {
        handlers[k] = fn;
      }
    },
    addEventListener(k, fn) {
      handlers[k] = fn;
    },
    Date: { now: () => now },
    setTimeout(_fn, ms) {
      timers.set(++sequence, ms);
      return sequence;
    },
    clearTimeout(id) {
      timers.delete(id);
    }
  };
  w.window = w;
  vm.runInNewContext(
    fs.readFileSync(path.resolve(__dirname, "../dist/extension/content-polling.js"), "utf8"),
    w
  );
  const apply = w.RiftStreamContentPolling.applyBackgroundPollingState;
  apply();
  assert.deepEqual([...timers.values()], [60000, 600000]);
  state.energy = { mode: "balanced" };
  apply({ riftEnergy: {} });
  assert.deepEqual([...timers.values()], [20000, 600000]);
  handlers.freeze();
  handlers.focus();
  handlers.visibilitychange();
  apply();
  assert.equal(timers.size, 0);
  now += 120000;
  handlers.resume();
  apply();
  apply();
  assert.deepEqual(calls, ["MISSIONS", "CHARACTER"]);
  assert.equal(state.energyDelays.at(-1), 100000);
});
test("alarme duplicado e relógio atrasado não inflam a disponibilidade", () => {
  const state = { at: 100, tab: 1, ok: true, status: "Normal" };
  const first = record(null, state, true);
  const second = record(first, { ...state, ok: false }, true);
  assert.deepEqual(second.samples, [{ at: 100, ok: false }]);
  assert.equal(first.samples[0].ok, true);
  const previous = record(second, { ...state, at: 90 }, true);
  assert.deepEqual(previous.samples, [{ at: 90, ok: true }]);
  assert.equal(previous.events[0].at, 90);
});
