/** @fileoverview Recuperação sem rede, relógio virtual e limites de inventário. */
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm");
const { settings, problem, sampleTab, due, withinLimits } = require("../src/shared/modules/reload-policy.js");
const { recoveryMonitor } = require("../src/background/modules/auto-reload.js");
const { createCrafting } = require("../src/automation/modules/crafting.js");
const minute = 60000,
  period = minute,
  now = 1770000000000;
const healthy = { id: 3, health: { role: "Principal", online: true, hasReading: true, startedAt: now } };
test("espera, suspensão, lacunas no relógio e limites de janela", () => {
  const o = settings({ enabled: true, failures: 1, cooldown: 0 });
  assert.equal(o.failures, 3);
  assert.equal(o.cooldown, 15);
  for (const alt of [
    { idle: true, stalled: true },
    { online: false, stalled: true },
    { pauses: ["429"], stalled: true },
    { switching: true, stalled: true }
  ])
    assert.equal(problem({ health: { ...healthy.health, ...alt } }, now), "");
  assert.equal(problem({ health: { ...healthy.health, stalled: true } }, now), "stale");
  assert.equal(
    problem({ health: { ...healthy.health, dueling: true, nextDuel: now - 120000 } }, now),
    "progress"
  );
  assert.equal(problem({ discarded: true }, now), "discarded");
  let row;
  for (let i = 0; i <= 5; i++) {
    const time = now + i * minute;
    row = sampleTab({ id: 3 }, row, time, period);
    row = sampleTab({ id: 3 }, row, time, 0);
    assert.equal(row.count, i + 1);
    assert.equal(due(row, o, time), i === 5);
  }
  assert.equal(sampleTab({ id: 3 }, row, now + 12 * minute, period).count, 1);
  assert.equal(withinLimits([now - 16 * minute, now - 32 * minute], o, now), false);
  assert.equal(withinLimits([now - 16 * minute], o, now), true);
  assert.equal(withinLimits([now - 7 * minute], o, now), false);
  assert.equal(withinLimits(Array(6).fill(now - 120 * minute), o, now), false);
});
test("aba congelada exige dona conhecida, fila livre, retorno válido e limites persistidos", async (t) => {
  let time = now,
    calls = 0,
    active = true;
  t.mock.method(Date, "now", () => time);
  const data = {
    masterEnabled: true,
    riftRescue: { enabled: true },
    riftRescueLog: { events: [{ at: now - 8 * 86400000 }] }
  };
  const api = {
    storage: {
      local: { get: async (keys) => ({ ...keys, ...data }), set: async (d) => Object.assign(data, d) }
    },
    tabs: {
      get: async (id) => ({ id, url: "https://riftstream.com.br/", active, frozen: true }),
      query: async () => [],
      reload: async (id) => {
        assert.equal(id, 3);
        calls++;
      }
    },
    alarms: { create: async () => {} }
  };
  const run = recoveryMonitor(
    api,
    async (_, tab) => tab,
    (task) => task()
  );
  const tick = async (rows = [{ id: 3, frozen: true }]) => {
    time += minute;
    return run(rows, period);
  };
  await tick();
  assert.equal(data.riftRescueLog.events.length, 0);
  await tick([healthy]);
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(calls, 0);
  active = false;
  for (const key of ["riftPendingWrite", "riftDuelPending", "riftRateUntil"]) {
    data[key] = time + 5 * minute;
    await tick();
    delete data[key];
  }
  assert.equal(calls, 0);
  await tick();
  assert.equal(calls, 1);
  await tick([healthy]);
  assert.ok(data.riftRescueLog.pending);
  await tick([{ id: 3, health: { ...healthy.health, startedAt: time } }]);
  assert.equal(data.riftRescueLog.events[0].kind, "success");
  for (let i = 0; i < 10; i++) await tick();
  assert.equal(calls, 1);
  for (let i = 0; i < 6; i++) await tick();
  assert.equal(calls, 2);
  assert.equal(data.riftRescueLog.events[0].kind, "failed");
});
test("transferência prefere outra executora e respeita a desativação da recarga", async () => {
  const data = { masterEnabled: true, riftRescue: { enabled: false } },
    requests = [];
  const api = {
    storage: { local: { get: async () => data, set: async (v) => Object.assign(data, v) } },
    tabs: {
      sendMessage: async (id, m) => {
        requests.push([id, m.action]);
        return { requested: true };
      }
    }
  };
  const run = recoveryMonitor(
    api,
    async () => {},
    (task) => task()
  );
  await run([healthy], period);
  const rows = [
    { id: 3, discarded: true },
    { id: 7, health: { role: "Observadora", online: true, canTake: true } }
  ];
  await run(rows, period);
  assert.equal(requests.length, 0);
  await run(rows, 0, "recover");
  assert.deepEqual(requests, [[7, "take"]]);
});
test("lote respeita reserva, alvo, demanda, espaço e teto de ocupação", (t) => {
  const w = {
    RiftStreamConstants: { EQUIPMENT_SLOTS: ["ring"] },
    RiftStreamHelpersCore: { getRequiredCountByFusionBucket: () => 3, forgeable: () => true }
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("../src/automation/stock.js"), "utf8"), { window: w });
  globalThis.window = w;
  t.after(() => {
    delete globalThis.window;
  });
  const item = { slot: "ring", rarity: 1, id: "a", chest: 0 },
    items = [item],
    ch = { chests: 2, items, capacity: 120 };
  const o = { batchCraft: true, craftLot: 100, fragmentReserve: 10 },
    s = { options: o, lastCharacterSnapshot: ch };
  const { quantity } = createCrafting({ s });
  const plan = { slot: "ring", rarity: 1, available: 1 },
    lab = { enabled: true, maxRarity: 2, fragNeed: 5, fragments: [{ rarity: 1, count: 103 }] };
  assert.equal(quantity(lab, plan), 18);
  o.craftMode = 1;
  assert.equal(quantity(lab, plan), 2);
  o.craftMode = 0;
  o.craftTarget = 4;
  assert.equal(quantity(lab, plan), 3);
  o.craftTarget = 0;
  o.bagThreshold = 10;
  assert.equal(quantity(lab, plan), 9);
  o.bagThreshold = 0;
  ch.capacity = 2;
  assert.equal(quantity(lab, plan), 1);
  ch.capacity = 1;
  assert.equal(quantity(lab, plan), 0);
  ch.capacity = 100;
  Object.assign(o, { chest_ring: 2, protectChest2: true, chestReserve: 49 });
  items.push({ ...item, id: "b", favorite: true }, { ...item, id: "c", equipped: true });
  assert.deepEqual(Array.from(w.RiftStock.move(s, () => true).itemIds), ["a"]);
  assert.equal(
    w.RiftStock.move(s, () => false),
    null
  );
  item.chest = 1;
  assert.equal(w.RiftStock.protections(s, new Set()).get("a"), "Baú protegido");
  o.chest_ring = 1;
  assert.equal(
    w.RiftStock.move(s, () => true),
    null
  );
});
test("alarme sem painel recupera automaticamente a aba selecionada em janela minimizada", async (t) => {
  const { farmHealth } = require("../src/background/modules/farm-health.js");
  let time = now,
    alarm,
    focused = true,
    reloads = 0;
  t.mock.method(Date, "now", () => time);
  const data = { masterEnabled: true, riftEnergy: { mode: "long" } };
  const tab = { id: 3, active: true, windowId: 4, url: "https://riftstream.com.br/", frozen: false };
  const ignore = { addListener() {} };
  const api = {
    storage: {
      local: { get: async (keys) => ({ ...keys, ...data }), set: async (v) => Object.assign(data, v) },
      onChanged: ignore
    },
    windows: { get: async () => ({ focused, state: focused ? "normal" : "minimized" }) },
    tabs: {
      query: async () => [tab],
      get: async () => tab,
      sendMessage: async () => ({ ...healthy.health, startedAt: time }),
      reload: async (id) => {
        assert.equal(id, 3);
        reloads++;
      },
      onRemoved: ignore,
      onUpdated: ignore
    },
    alarms: {
      get: async () => ({ periodInMinutes: 1 }),
      create: async () => {},
      onAlarm: {
        addListener(fn) {
          alarm = fn;
        }
      }
    }
  };
  const settle = () => new Promise(setImmediate);
  farmHealth(
    api,
    async () => {},
    (fn) => fn()
  );
  await settle();
  assert.equal(data.riftRescueLog.owner, 3);
  const tick = async () => {
    time += minute;
    alarm({ name: "rift-farm-health" });
    await settle();
  };
  tab.frozen = true;
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(reloads, 0);
  focused = false;
  data.riftRescue = { enabled: false };
  await tick();
  assert.equal(reloads, 0);
  delete data.riftRescue;
  await tick();
  assert.equal(reloads, 1);
  tab.frozen = false;
  await tick();
  assert.equal(data.riftRescueLog.events[0].kind, "success");
  assert.equal(reloads, 1);
});
