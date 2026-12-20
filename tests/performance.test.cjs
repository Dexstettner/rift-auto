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

/** @returns {object} Inventário simulado com promessas concluídas na ordem definida pelo teste. */
function inventoryPanel() {
  const nodes = {},
    calls = [],
    renders = [];
  const el = (id) =>
    (nodes[id] ??= {
      dataset: {},
      selectedOptions: [],
      setAttribute(k, v) {
        this[k] = v;
      }
    });
  el("gameTab").value = "1";
  el("craft").dataset.work = "craft";
  const ctx = load(["dashboard"], {
    document: { getElementById: el, querySelectorAll: () => [el("craft")] },
    confirm: () => true,
    RiftGameConnection: {
      connect: async () => {},
      send: (tab, { action }) =>
        new Promise((resolve, reject) => {
          calls.push({ tab, action, resolve, reject });
        })
    },
    RiftInventoryView: { render: (data) => renders.push(data.text) }
  });
  return { panel: ctx.RiftDashboard, el, calls, renders };
}
const settlePanel = () => new Promise(setImmediate);
test("troca de aba invalida a leitura antiga e aguarda a leitura enfileirada", async () => {
  const { panel, el, calls, renders } = inventoryPanel();
  const a = panel.refresh({ id: 1 });
  await settlePanel();
  assert.equal(el("stockStatus").dataset.feedback, "loading");
  el("gameTab").value = "2";
  panel.clear();
  const b = panel.refresh({ id: 2 });
  let done = false;
  b.then(() => {
    done = true;
  });
  calls[0].resolve({ text: "antigo" });
  await a;
  await settlePanel();
  assert.equal(done, false);
  assert.equal(calls[1].tab, 2);
  assert.equal(el("tools")["aria-busy"], "true");
  calls[1].resolve({ text: "novo" });
  await b;
  assert.deepEqual(renders, ["novo"]);
  assert.equal(el("tools")["aria-busy"], "false");
  assert.equal(el("workStatus").dataset.feedback, "success");
});
test("escrita sem confirmação bloqueia nova tentativa até outra leitura", async () => {
  const { panel, el, calls } = inventoryPanel();
  const read = panel.refresh({ id: 1 });
  await settlePanel();
  calls[0].resolve({ text: "ok" });
  await read;
  const write = el("craft").onclick();
  assert.equal(el("workStatus").dataset.feedback, "loading");
  calls[1].reject(Error("disconnected"));
  await write;
  await el("craft").onclick();
  assert.equal(calls.length, 2);
  assert.equal(el("tools").hidden, true);
  for (const id of ["stockStatus", "workStatus"]) {
    assert.equal(el(id).dataset.feedback, "error");
    assert.match(el(id).textContent, /Sem confirmação/);
  }
});
test("estatísticas aguardam a leitura e ignoram falha de um filtro superado", async () => {
  const reads = [],
    nodes = {};
  const el = (id) =>
    (nodes[id] ??= {
      dataset: {},
      add() {},
      append() {},
      replaceChildren() {},
      setAttribute(k, v) {
        this[k] = v;
      }
    });
  el("scope").value = "all";
  const noop = () => {};
  const ctx = load(["insights"], {
    document: { hidden: false },
    location: { hash: "#estatisticas" },
    RiftPanels: { register: noop },
    RiftHistory: {
      routes: {},
      windows: { 24: { label: "24 h" } },
      transact: () =>
        new Promise((resolve, reject) => {
          reads.push({ resolve, reject });
        }),
      summarize: () => ({
        timing: {},
        events: [],
        totals: {},
        eligible: false,
        counts: {},
        matched: 0,
        total: 0
      })
    },
    RiftInsightsView: {
      el,
      keys: [],
      button: noop,
      format: String,
      diagnostics: noop,
      callDetails: noop,
      timeline: noop,
      breakdown: noop
    },
    RiftEventHistory: { render: () => 0 }
  });
  const first = ctx.RiftStatsRefresh(),
    last = ctx.RiftStatsRefresh();
  assert.equal(el("summary").dataset.feedback, "loading");
  reads[0].reject(Error("antiga"));
  await first;
  assert.equal(el("outcomes")["aria-busy"], "true");
  reads[1].resolve([]);
  await last;
  assert.equal(el("outcomes")["aria-busy"], "false");
  assert.equal(el("summary").dataset.feedback, "empty");
  const fail = ctx.RiftStatsRefresh();
  reads[2].reject(Error("storage"));
  await fail;
  assert.equal(el("summary").dataset.feedback, "error");
});
