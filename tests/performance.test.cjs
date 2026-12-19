/** @fileoverview Regressões de cache, métricas e navegação por aba. */
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const read = (file) => fs.readFileSync(path.resolve(__dirname, "../dist/extension", file), "utf8");
/** @param {string[]} files Scripts da extensão. @param {object} [env] Dependências simuladas. @returns {object} Contexto com relógio controlado. */
function load(files, env = {}) {
  let now = 100000000;
  class Clock extends Date {
    static now() {
      return now;
    }
  }
  const c = vm.createContext({
    Date: Clock,
    advance: (ms) => {
      now += ms;
    },
    ...env
  });
  c.window = c;
  for (const f of files) vm.runInContext(read(f + ".js"), c);
  return c;
}
test("Estatísticas distinguem jogo, bot, consultas dispensadas e registros antigos", () => {
  const c = load(["routes", "history", "performance"]),
    now = c.Date.now();
  const rows = [100, 150, 250, 900].map((ms, i) =>
    c.RiftHistory.normalize(
      {
        op: "PRESETS",
        source: i === 3 ? "game" : "bot",
        sample: i === 3 ? "native" : undefined,
        status: i === 3 ? 503 : 200,
        visibility: i === 0 ? "hidden" : "focused",
        ms
      },
      now - i * 800000
    )
  );
  rows.push(
    c.RiftHistory.normalize({ op: "PRESETS", status: 200, ms: 0, sample: "cache", source: "bot" }, now)
  );
  rows.push(c.RiftHistory.normalize({ op: "PRESETS", status: 200, ms: 250 }, now));
  const d = c.RiftPerformance.summarize(rows, now, 1);
  assert.deepEqual([d.n, d.sum, d.mean, d.median, d.p95, d.saved, d.failed], [4, 1400, 350, 200, 900, 1, 1]);
  assert.equal(d.rpm, 4 / 60);
  assert.equal(d.errors.size, 1);
  assert.equal(d.routes[0].first, 1);
  assert.equal(d.routes[0].last, 3);
  assert.equal(c.RiftPerformance.summarize(rows, now, 1, "bot", "hidden").n, 1);
  assert.equal(c.RiftPerformance.summarize(rows, now, 1, "game", "visible").n, 1);
  assert.equal(c.RiftHistory.summarize(rows, "all", 0, now, 1).total, 4);
});
test("Presets compartilham consulta e bloqueiam consumo durante alteração e após expirar", async () => {
  const state = { lastCharacterSnapshot: { cls: "warrior" } };
  let calls = 0;
  const c = load(["constants", "helpers-core", "workshop"], {
    RiftStreamContentState: {
      state,
      botCtx: {
        isEpochCurrent: () => true,
        postAndWait: async () => {
          calls++;
          return { ok: true, body: { slots: [] } };
        }
      }
    }
  });
  const w = c.RiftWorkshop;
  await Promise.all([w.prepare(), w.prepare()]);
  assert.equal(calls, 1);
  assert.equal(w.blocked("a"), false);
  w.presetChange({ id: "change", pending: true, at: c.Date.now() });
  assert.ok(w.blocked("a"));
  await assert.rejects(w.prepare());
  w.presetChange({ id: "change", pending: false });
  await w.prepare();
  assert.equal(calls, 2);
  c.advance(60001);
  assert.ok(w.blocked("a"));
  await w.prepare();
  assert.equal(calls, 3);
});
test("Forja reaproveita regras e somente histórico válido, descartando após alteração", async () => {
  const calls = [];
  const c = load(["constants", "helpers-core", "planner"], {
    RiftAutomation: {
      request: async (_ctx, _epoch, key) => {
        calls.push(key);
        return { ok: true, body: key === "WIKI" ? { fuseEpicChance: 0.4 } : { items: [] } };
      }
    }
  });
  const state = {
    maxFuseRarity: 4,
    options: { minChance: 50 },
    lastCharacterSnapshot: { gold: 1e8, items: [{ id: "A", itemLevel: 1 }] }
  };
  const plan = () =>
    c.RiftPlan.plan({ getState: () => state, isEpochCurrent: () => true, logInfo() {} }, 0, {
      slot: "weapon",
      rarity: 3,
      itemIds: ["A"]
    });
  assert.equal(await plan(), false);
  await plan();
  assert.deepEqual(calls, ["WIKI", "STREAKS"]);
  c.RiftPlan.invalidate({ fuseStreaks: { items: [{ slot: "weapon", target: 4, fails: 5 }] } });
  assert.equal(await plan(), true);
  assert.equal(calls.length, 2);
  c.RiftPlan.invalidate();
  assert.equal(await plan(), false);
  assert.equal(calls.length, 3);
  c.advance(16000);
  await plan();
  assert.equal(calls.length, 4);
  c.advance(1800000);
  await plan();
  assert.equal(calls.length, 6);
});
test("Alquimia ociosa evita consulta e volta a consultar ao mudar os recursos", async () => {
  let calls = 0;
  const state = { options: { autoCraft: true }, lastCharacterSnapshot: { items: [], fragments: [2] } };
  const c = load(["constants", "helpers-core", "workshop"], {
    RiftStreamContentState: {
      state,
      botCtx: {
        isEpochCurrent: () => true,
        postAndWait: async () => {
          calls++;
          return { ok: true, body: { enabled: true, fragments: [] } };
        }
      }
    }
  });
  await c.RiftWorkshop.automate();
  c.advance(30000);
  await c.RiftWorkshop.automate();
  assert.equal(calls, 1);
  state.lastCharacterSnapshot.fragments = [3];
  c.advance(30000);
  await c.RiftWorkshop.automate();
  assert.equal(calls, 2);
  c.advance(91000);
  await c.RiftWorkshop.automate();
  assert.equal(calls, 3);
});
test("Cabeçalho escolhe a principal, compartilha seleção e descarta aba fechada", async () => {
  const calls = [],
    listen = {},
    tabs = [{ id: 1 }, { id: 2 }];
  const elements = { gameTab: { replaceChildren() {}, prepend() {} }, gameRefresh: {}, gameNotice: {} };
  const c = load(["game-bar"], {
    chrome: { tabs: { query: async () => tabs } },
    RiftGameConnection: { send: async (id) => ({ role: id === 2 ? "Principal" : "Observadora" }) },
    document: { getElementById: (id) => elements[id] },
    Option: class {},
    location: { hash: "#duelos" },
    clearTimeout() {},
    setTimeout() {},
    addEventListener: (key, fn) => {
      listen[key] = fn;
    },
    RiftArena: {
      clear() {},
      refresh() {
        calls.push("arena" + elements.gameTab.value);
      }
    },
    RiftDashboard: {
      clear() {},
      refresh(g) {
        calls.push("bag" + g.id);
      }
    },
    RiftConsole: {
      detach() {},
      connect() {
        calls.push("debug" + elements.gameTab.value);
      }
    }
  });
  await new Promise(setImmediate);
  c.location.hash = "#inventario";
  listen.hashchange();
  await new Promise(setImmediate);
  elements.gameTab.value = "1";
  elements.gameTab.onchange();
  await new Promise(setImmediate);
  c.location.hash = "#debug";
  listen.hashchange();
  await new Promise(setImmediate);
  tabs.shift();
  c.location.hash = "#duelos";
  await c.RiftGameBar.reload();
  assert.deepEqual(calls, ["arena2", "bag2", "bag1", "debug1"]);
  assert.equal(elements.gameTab.value, "");
});
