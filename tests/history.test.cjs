/** @fileoverview Contratos da telemetria e da janela móvel de 24 horas. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = (file) => fs.readFileSync(path.join(__dirname, "../dist/extension", file), "utf8");
const scripts = [...read("settings.html").matchAll(/<script src="([^"]+)"/g)].map(([, name]) => name);
const insightsUI = scripts
  .filter((name) =>
    ["panel-lifecycle.js", "tooltips.js", "insight-view.js", "event-history.js", "insights.js"].includes(name)
  )
  .map(read)
  .join("\n");
test("configurações carregam os módulos antes de seus consumidores", () => {
  for (const [consumer, dependencies] of Object.entries({
    "dashboard.js": ["inventory-view.js", "game-connection.js"],
    "presence-panel.js": ["panel-lifecycle.js", "presence.js"],
    "insights.js": ["panel-lifecycle.js", "event-history.js", "insight-view.js", "history.js"],
    "event-history.js": ["insight-view.js"],
    "insight-view.js": ["history.js"],
    "settings.js": ["storage.js", "constants.js", "helpers-core.js"]
  })) {
    for (const dep of dependencies)
      assert.ok(
        scripts.includes(dep) && scripts.indexOf(dep) < scripts.indexOf(consumer),
        dep + " antes de " + consumer
      );
  }
});
require("../dist/extension/routes.js");
require("../dist/extension/history.js");
const H = globalThis.RiftHistory;
const now = 200000000,
  day = 86400000;
const event = (op, status, age = 0, other = {}) => H.normalize({ op, status, ms: 32, ...other }, now - age);

test("histórico aceita somente operações conhecidas, sem dados livres", () => {
  const r = event("TRIGGER_FUSE", 404, 0, {
    reason: "missing",
    url: "private",
    payload: "private",
    token: "sensitive"
  });
  assert.deepEqual(Object.keys(r), ["at", "op", "status", "ms", "result", "reason"]);
  assert.equal(r.reason, "Item não encontrado");
  assert.equal(event("toString", 200).op, "OTHER");
  assert.equal(event("unknown", 200).op, "OTHER");
  assert.equal(event("TRIGGER_FUSE", 701), null);
  assert.doesNotMatch(event("REFRESH", 400, 0, { reason: "private" }).reason, /private/);
});
test("roleta, erro de transporte e dados incompletos são separados", () => {
  assert.equal(event("PRISMATIC", 200, 0, { lost: true }).result, "loss");
  assert.equal(event("PRISMATIC", 500, 0, { lost: true }).result, "error");
  assert.equal(event("REFRESH", 0, 0, { reason: "timeout" }).reason, "Tempo limite excedido");
  assert.equal(event("TRIGGER_FUSE", 200, 0, { unknown: true }).result, "error");
  assert.equal(event("MISSIONS_CLAIM", 200).result, "ok");
});
test("janela móvel elimina o limite exato e preserva o último milissegundo elegível", () => {
  const rows = [day + 1, day, day - 1, 3600000, 3599999, 0].map((age) => event("REFRESH", 500, age));
  const s = H.summarize(rows, "all", 0, now);
  assert.equal(s.total, 4);
  assert.equal(s.totals.error, 4);
  assert.equal(s.buckets[0].error, 1);
  assert.equal(s.buckets[22].error, 1);
  assert.equal(s.buckets[23].error, 2);
  assert.equal(s.events.find((e) => e.result === "error").at, now);
  assert.equal(H.summarize([]).total, 0);
});
test("filtra antes de aplicar N, mantém erros do tipo além da amostra", () => {
  const rows = [
    event("TRIGGER_FUSE", 400, 5000),
    event("REFRESH", 401, 3000),
    event("TRIGGER_FUSE", 200, 2000),
    event("PRISMATIC", 200, 1000, { lost: true }),
    event("REFRESH", 200)
  ];
  const s = H.summarize(rows, "write", 2, now);
  assert.deepEqual(s.counts, { ok: 1, loss: 1, error: 0 });
  assert.equal(s.totals.error, 1);
  assert.equal(s.groups.get("PRISMATIC").loss, 1);
  assert.equal(H.summarize(rows, "OTHER", 1, now).total, 1);
  assert.equal(H.summarize(rows, "read", 0, now).total, 2);
});
test("cada opção possui ajuda vinculada e todos os arquivos da interface estão presentes", () => {
  const html = read("settings.html");
  const controls = [
    ...html.matchAll(
      /<(?:input|button|select)\s+[^>]*(?:data-pref=|data-work=|id="(?:bag|sortBy|gameTab|craftSlot|craftTier)")[^>]*>/g
    )
  ];
  assert.equal(controls.length, 101);
  for (const [control] of controls) {
    const id = control.match(/aria-describedby="([^"]+)"/)[1];
    assert.ok(html.includes('role="tooltip" id="' + id + '"'));
  }
  assert.ok(html.includes('href="#estatisticas"'));
  for (const [, src] of html.matchAll(/(?:src|href)="([^#][^"]+)"/g)) assert.ok(read(src).length);
});
test("todos os comandos HTTP têm rótulo e método no catálogo", () => {
  const commands = Object.values(globalThis.RiftRoutes.commands);
  assert.equal(commands.length, 26);
  for (const { op, method, path } of commands) {
    assert.equal(H.routes[op === "TRIGGER_FUSE" ? "FORGE" : op][1], method + " " + path);
  }
});
test("interface apresenta totais, barras, erros paginados e troca de filtro", async () => {
  class Element {
    constructor() {
      this.children = [];
      this.style = {};
    }
    append(...items) {
      this.children.push(...items);
    }
    replaceChildren(...items) {
      this.children = items;
    }
    setAttribute() {}
    add() {}
  }
  const elements = {};
  const lookup = (id) => (elements[id] ??= new Element());
  lookup("sample").valueAsNumber = 3;
  lookup("scope").value = "all";
  const rows = Array.from({ length: 11 }, () => event("REFRESH", 403));
  rows.push(event("TRIGGER_FUSE", 200, 0, { ms: 110 }));
  let transact = async () => rows;
  vm.runInNewContext(insightsUI, {
    document: {
      getElementById: lookup,
      querySelectorAll: () => [],
      createElement: () => new Element(),
      addEventListener() {}
    },
    window: { addEventListener() {} },
    location: { hash: "#estatisticas" },
    Option: class {},
    setInterval() {},
    RiftHistory: { ...H, transact: () => transact(), summarize: (r, f, n) => H.summarize(r, f, n, now) }
  });
  await new Promise(setImmediate);
  assert.equal(lookup("timeline").children.length, 24);
  assert.equal(lookup("averageMs").textContent, "58 ms");
  assert.equal(lookup("lastOperation").textContent, "Outros");
  assert.equal(lookup("lastOutcome").textContent, "Sucesso · HTTP 200");
  assert.equal(lookup("eventRows").children.length, 10);
  assert.equal(lookup("outcomes").children[1].children[0].textContent, "2");
  lookup("eventFilters").children[1].onclick();
  lookup("nextEvents").onclick();
  assert.equal(lookup("eventRows").children.length, 1);
  // A leitura anterior falha depois da resposta ao filtro mais recente.
  const stale = Promise.withResolvers();
  transact = () => stale.promise;
  lookup("sample").onchange();
  transact = async () => rows;
  lookup("scope").value = "write";
  lookup("scope").onchange();
  await new Promise(setImmediate);
  assert.equal(lookup("eventRows").children.length, 0);
  assert.equal(lookup("outcomes").children[0].children[0].textContent, "1");
  stale.reject(Error("Leitura antiga"));
  await new Promise(setImmediate);
  assert.equal(lookup("averageMs").textContent, "110 ms");
  lookup("scope").value = "PRISMATIC";
  lookup("scope").onchange();
  await new Promise(setImmediate);
  assert.equal(lookup("averageMs").textContent, "—");
  assert.equal(lookup("lastOutcome").textContent, "—");
});
test("serviço local inicia limpeza, registra alarme, limita remetentes e confirma persistência", async () => {
  const calls = [];
  let alarm, listener;
  const runtime = {
    id: "bot",
    onMessage: {
      addListener: (f) => {
        listener = f;
      }
    }
  };
  const alarms = {
    onAlarm: {
      addListener: (f) => {
        alarm = f;
      }
    },
    get: async () => undefined,
    create: (...a) => calls.push(a)
  };
  vm.runInNewContext(read("background.js"), {
    chrome: { runtime, alarms },
    RiftHistory: { ...H, transact: async (...args) => calls.push(args) }
  });
  await new Promise(setImmediate);
  assert.equal(calls[0][0], "expire");
  assert.equal(calls[1][0], "rift-expire");
  const msg = { channel: "rift-history", event: { op: "REFRESH", ms: 20, status: 401 } };
  listener(msg, { id: "alien", tab: {} }, () => assert.fail());
  assert.equal(calls.length, 2);
  assert.equal(
    await new Promise((resolve) => {
      listener(msg, { id: "bot", tab: {} }, resolve);
    }),
    true
  );
  assert.equal(calls[2][0], "append");
  assert.equal(calls[2][1].reason, "Sessão expirada");
  alarm({ name: "rift-expire" });
  assert.equal(calls.at(-1)[0], "expire");
});

test("contador de 24 h continua avançando após 100 chamadas", () => {
  const rows = Array.from({ length: 125 }, (_, i) => event("REFRESH", 200, 124 - i));
  const stats = H.summarize([event("REFRESH", 200, day), ...rows], "all", 100, now);
  assert.equal(stats.total, 100);
  assert.equal(stats.matched, 125);
  assert.equal(stats.last, now);
});
test("proteção contra descarte respeita abas já protegidas ao pausar o bot", async () => {
  const data = {},
    updates = [];
  let enabled = true,
    changed;
  const games = [true, false].map((autoDiscardable, id) => ({
    id,
    url: "https://riftstream.com.br/",
    autoDiscardable
  }));
  const ignore = { addListener() {} };
  const chrome = {
    runtime: { onMessage: ignore },
    alarms: { onAlarm: ignore, get: async () => ({ periodInMinutes: 2 }), clear: async () => {} },
    tabs: {
      query: async () => games,
      sendMessage: async (id) => ({ role: id === 0 ? "Principal" : "Observadora", online: true }),
      get: async (id) => games[id],
      onUpdated: ignore,
      onRemoved: ignore,
      update: async (id, obj) => {
        updates.push([id, obj.autoDiscardable]);
        Object.assign(games[id], obj);
      }
    },
    storage: {
      onChanged: {
        addListener: (f) => {
          changed = f;
        }
      },
      local: { get: async () => ({ masterEnabled: enabled }), set: async () => {} },
      session: {
        get: async () => data,
        set: async (o) => Object.assign(data, o),
        remove: async (k) => delete data[k]
      }
    }
  };
  vm.runInNewContext(read("background.js"), {
    chrome,
    setTimeout,
    clearTimeout,
    RiftHistory: { ...H, transact: async () => {} }
  });
  await new Promise(setImmediate);
  enabled = false;
  changed({ masterEnabled: { newValue: false } }, "local");
  await new Promise(setImmediate);
  assert.deepEqual(updates, [
    [0, false],
    [0, true]
  ]);
  assert.deepEqual(data, {});
});

test("somente operações com roleta aceitam perda em uma resposta válida", () => {
  for (const op of Object.keys(H.routes)) {
    const roll = ["HIGH_FORGE", "TRIGGER_FUSE", "PRISMATIC", "GEM_SUPREME_EXECUTE", "UNSOCKET_ROLL"].includes(
      op
    );
    assert.equal(event(op, 200, 0, { lost: true }).result, roll ? "loss" : "ok");
    assert.equal(event(op, 400, 0, { lost: true }).result, "error");
  }
});
test("cada janela exclui o início exato e inclui os dois intervalos extremos", () => {
  for (const hours of [1, 6, 24, 168]) {
    const span = hours * 3600000,
      rows = [span, span - 1, 0].map((age) => event("REFRESH", 200, age));
    const s = H.summarize(rows, "all", 0, now, hours);
    assert.equal(s.total, 2);
    assert.equal(s.buckets.length, H.windows[hours].count);
    assert.equal(s.buckets[0].ok, 1);
    assert.equal(s.buckets.at(-1).ok, 1);
    assert.equal(s.events[0].at, now);
  }
});
test("500 chamadas, seis perdas, filtro de Forja e seleção de período", async () => {
  class Element {
    constructor() {
      this.children = [];
      this.style = {};
    }
    add() {}
    setAttribute(k, v) {
      this[k] = v;
    }
    append(...a) {
      this.children.push(...a);
    }
    replaceChildren(...a) {
      this.children = a;
    }
    scrollIntoView() {
      this.scrolled = true;
    }
  }
  const nodes = {},
    get = (id) => (nodes[id] ??= new Element());
  get("scope").value = "all";
  get("sample").valueAsNumber = 0;
  const rows = Array.from({ length: 500 }, (_, i) =>
    event(i < 357 ? "REFRESH" : i < 496 ? "HIGH_FORGE" : "GEM_SUPREME_EXECUTE", 200, (499 - i) * 10000, {
      lost: (i >= 491 && i <= 495) || i === 499
    })
  );
  let selected;
  vm.runInNewContext(insightsUI, {
    document: {
      getElementById: get,
      querySelectorAll: () => [],
      createElement: () => new Element(),
      addEventListener() {}
    },
    window: { addEventListener() {} },
    location: { hash: "#estatisticas" },
    Option: class {},
    setInterval() {},
    RiftHistory: {
      ...H,
      transact: async (_a, _b, _c, h) => {
        selected = h;
        return rows;
      },
      summarize: (r, f, n, _t, h) => H.summarize(r, f, n, now, h)
    }
  });
  await new Promise(setImmediate);
  assert.equal(get("grid").children.length, 5);
  assert.equal(get("eventFilters").children[0].textContent, "Todos os eventos (500)");
  assert.equal(get("eventFilters").children[1].textContent, "Erros (0)");
  assert.equal(get("outcomes").children[2].children[0].textContent, "6");
  assert.doesNotMatch(get("breakdown").children[0].children[1].title, /roleta/);
  assert.match(get("breakdown").children[1].children[2].textContent, /3,6% de perda/);
  get("outcomes").children[2].onclick();
  assert.equal(get("eventRows").children.length, 6);
  assert.equal(get("eventRows").children[0].children[1].textContent, "Gema Suprema");
  await get("breakdown").children[1].onclick();
  assert.equal(get("scope").value, "HIGH_FORGE");
  assert.equal(get("eventHistory").scrolled, true);
  assert.equal(get("eventRows").children.length, 5);
  rows.push(event("HIGH_FORGE", 500));
  await get("sample").onchange();
  await new Promise(setImmediate);
  assert.match(get("breakdown").children[0].children[2].textContent, /139 roletas concluídas/);
  assert.match(get("outcomes").children[0].children[1].textContent, /96,4%/);
  assert.match(get("outcomes").children[2].children[1].textContent, /3,6%/);
  assert.equal(get("outcomes").children[1].children[0].textContent, "1");
  get("scope").value = "REFRESH";
  get("scope").onchange();
  await new Promise(setImmediate);
  assert.equal(get("outcomes").children.length, 2);
  assert.equal(get("eventFilters").children.length, 3);
  get("period").children[0].onclick();
  await new Promise(setImmediate);
  assert.equal(selected, 1);
  assert.equal(get("timeline").children.length, 12);
  assert.equal(get("eventFilters").children[0].textContent, "Todos os eventos (217)");
  get("period").children[3].onclick();
  await new Promise(setImmediate);
  assert.equal(selected, 168);
  assert.equal(get("timeline").children.length, 28);
});
test("IndexedDB lê a janela escolhida e só expira chamadas com sete dias ou mais", async () => {
  const cutoffs = [];
  const index = { getAll: () => ({ result: [] }), openCursor: () => ({}) };
  const db = {
    transaction() {
      const tx = { objectStore: () => ({ index: () => index }) };
      setImmediate(() => tx.oncomplete());
      return tx;
    }
  };
  const context = {
    Date: { now: () => now },
    indexedDB: {
      open() {
        const req = { result: db };
        setImmediate(() => req.onsuccess());
        return req;
      }
    },
    IDBKeyRange: { lowerBound: (...args) => cutoffs.push(args), upperBound: (...args) => cutoffs.push(args) }
  };
  vm.runInNewContext(read("routes.js"), context);
  vm.runInNewContext(read("history.js"), context);
  await context.RiftHistory.transact("read", undefined, undefined, 1);
  await context.RiftHistory.transact("read", undefined, undefined, 168);
  await context.RiftHistory.transact("expire");
  assert.deepEqual(cutoffs, [[now - 3600000, true], [now - day * 7, true], [now - day * 7]]);
});

test("Forja Superior mantém erros separados de perdas e exclui forjas antigas e garantidas", () => {
  const rows = [
    event("TRIGGER_FUSE", 200),
    event("FORGE", 200),
    event("HIGH_FORGE", 200),
    event("HIGH_FORGE", 200, 0, { lost: true }),
    event("HIGH_FORGE", 500, 0, { lost: true })
  ];
  const s = H.summarize(rows, "HIGH_FORGE", 0, now);
  assert.equal(s.total, 3);
  assert.deepEqual(s.counts, { ok: 1, error: 1, loss: 1 });
  assert.equal(H.rolls("FORGE"), false);
  assert.equal(H.summarize(rows, "write", 0, now).total, 5);
});

test("Outros agrupa eventos antigos e desconhecidos sem expor o nome recebido", () => {
  const rows = [
    event("TRIGGER_FUSE", 200, 10, { lost: true }),
    event("private-name", 200),
    event("HIGH_FORGE", 200)
  ];
  const data = H.summarize(rows, "OTHER", 0, now);
  assert.equal(data.matched, 2);
  assert.equal(data.groups.size, 1);
  assert.equal(data.counts.loss, 1);
  assert.equal(data.events[1].legacyForge, true);
  assert.equal(H.routes.OTHER[0], "Outros");
  assert.equal(H.routes.HIGH_FORGE[0], "Forja Superior");
  assert.doesNotMatch(JSON.stringify(data.events), /private-name/);
  assert.equal(H.summarize(rows, "HIGH_FORGE", 0, now).matched, 1);
});

test("limpeza impede reenvio de registros antigos e permite novas chamadas", async () => {
  const records = new Map([["old", event("REFRESH", 200, 100)]]);
  const store = {
    index: () => ({}),
    clear: () => records.clear(),
    put: (row, key) => records.set(key, row),
    get(key) {
      const req = { result: records.get(key) };
      queueMicrotask(() => req.onsuccess());
      return req;
    }
  };
  const db = {
    transaction() {
      const tx = { objectStore: () => store };
      setImmediate(() => tx.oncomplete());
      return tx;
    }
  };
  const context = {
    Date: { now: () => now },
    indexedDB: {
      open() {
        const req = { result: db };
        setImmediate(() => req.onsuccess());
        return req;
      }
    }
  };
  vm.runInNewContext(read("routes.js"), context);
  vm.runInNewContext(read("history.js"), context);
  const { transact } = context.RiftHistory;
  await transact("clear");
  await transact("append", event("REFRESH", 200, 100), "old");
  await transact("append", event("REFRESH", 200, -1), "new");
  assert.equal(records.has("old"), false);
  assert.equal(records.get("new").at, now + 1);
  assert.equal(records.get("last-clear").at, undefined);
});

test("limpar histórico exige confirmação e atualiza o painel sem alterar o período", async () => {
  class Element {
    constructor() {
      this.children = [];
      this.style = {};
    }
    add() {}
    setAttribute() {}
    append(...a) {
      this.children.push(...a);
    }
    replaceChildren(...a) {
      this.children = a;
    }
  }
  const nodes = {},
    get = (id) => (nodes[id] ??= new Element());
  get("scope").value = "all";
  get("sample").valueAsNumber = 0;
  let allow = false,
    clears = 0;
  const rows = [H.normalize({ op: "REFRESH", status: 200, ms: 10 })];
  vm.runInNewContext(insightsUI, {
    document: {
      getElementById: get,
      querySelectorAll: () => [],
      createElement: () => new Element(),
      addEventListener() {}
    },
    window: { addEventListener() {} },
    location: { hash: "#estatisticas" },
    Option: class {},
    setInterval() {},
    confirm: () => allow,
    RiftHistory: {
      ...H,
      transact: async (action) => {
        if (action === "clear") {
          clears++;
          rows.length = 0;
        }
        return rows;
      }
    }
  });
  await new Promise(setImmediate);
  await get("clearHistory").onclick();
  assert.equal(clears, 0);
  assert.equal(get("eventRows").children.length, 1);
  allow = true;
  await get("clearHistory").onclick();
  assert.equal(clears, 1);
  assert.equal(get("eventRows").children.length, 0);
  assert.equal(get("clearHistory").disabled, false);
  assert.equal(get("timeline").children.length, 24);
});

test("serviço agrupa notificações da mesma aba durante a primeira consulta", async () => {
  const ignore = { addListener() {} };
  const first = Promise.withResolvers();
  let count = 0,
    notify;
  const chrome = {
    runtime: { onMessage: ignore },
    alarms: { onAlarm: ignore, get: async () => ({ periodInMinutes: 2 }), clear: async () => {} },
    tabs: {
      onRemoved: ignore,
      onUpdated: {
        addListener: (f) => {
          notify = f;
        }
      },
      query: async () => {
        count++;
        return first.promise;
      }
    },
    storage: {
      local: { get: async () => ({ masterEnabled: true }), set: async () => {} },
      onChanged: ignore,
      session: { get: async () => ({}) }
    }
  };
  vm.runInNewContext(read("background.js"), {
    chrome,
    setTimeout,
    clearTimeout,
    RiftHistory: { ...H, transact: async () => {} }
  });
  await new Promise(setImmediate);
  for (let n = 0; n < 100; n++) notify(5, { status: "complete" }, { url: "https://riftstream.com.br/" });
  first.resolve([]);
  await new Promise(setImmediate);
  assert.equal(count, 2);
});

test("diagnóstico respeita a amostra sem limitar os totais do histórico", () => {
  const rows = [
    event("POLL_CHARACTER", 500, 3000, { gapMs: 500000, delayMs: 40000 }),
    event("POLL_CHARACTER", 200, 2000, { gapMs: 20000, delayMs: 4999 }),
    event("POLL_CHARACTER", 200, 1000, { gapMs: 31000, delayMs: 5000 }),
    event("REFRESH", 200)
  ];
  const s = H.summarize(rows, "POLL_CHARACTER", 2, now);
  assert.equal(s.duration, 64);
  assert.equal(s.totals.error, 1);
  assert.equal(s.counts.error, 0);
  assert.deepEqual(s.timing, {
    intervals: 2,
    sum: 51000,
    longest: 31000,
    measured: 2,
    late: 1,
    worst: 5000,
    ageMs: 1000
  });
  assert.equal(H.summarize(rows, "REFRESH", 0, now).timing.intervals, 0);
});
test("dados antigos e entradas inválidas não inventam atrasos ou identificadores", () => {
  const row = event("POLL_CHARACTER", 200, 0, { gapMs: -1, delayMs: Infinity, visibility: "token", run: 12 });
  assert.deepEqual(row, event("POLL_CHARACTER", 200));
  assert.equal(H.summarize([row], "all", 0, now).timing.measured, 0);
  assert.equal(event("POLL_CHARACTER", 200, 0, { visibility: "hidden" }).visibility, "hidden");
  assert.equal(event("REFRESH", 200, 0, { visibility: "hidden", delayMs: 30000 }).delayMs, undefined);
});

/** @returns {object} Banco em memória com índice temporal e relógio controlado. */
function panelDatabase() {
  const entries = new Map(),
    reads = [];
  let clock = now;
  const store = {
    index: () => ({
      getAll: (lower) => {
        reads.push(lower);
        return { result: [...entries.values()].filter((r) => r.at > lower).sort((a, b) => a.at - b.at) };
      }
    }),
    get: (key) => {
      const req = { result: structuredClone(entries.get(key)) };
      queueMicrotask(() => req.onsuccess());
      return req;
    },
    put: (row, key) => entries.set(key, structuredClone(row)),
    clear: () => entries.clear()
  };
  const db = {
    transaction() {
      const tx = { objectStore: () => store };
      setImmediate(() => tx.oncomplete());
      return tx;
    }
  };
  const context = {
    Date: { now: () => clock },
    indexedDB: {
      open() {
        const req = { result: db };
        setImmediate(() => req.onsuccess());
        return req;
      }
    },
    IDBKeyRange: { lowerBound: (n) => n }
  };
  for (const file of ["routes.js", "history.js"]) vm.runInNewContext(read(file), context);
  const { transact } = context.RiftHistory,
    cache = {};
  return {
    reads,
    entries,
    cache,
    advance: (n) => {
      clock += n;
    },
    load: (h = 1) => transact("read", cache, undefined, h),
    add: (key, age) => transact("append", event("REFRESH", 200, age), key),
    clear: () => transact("clear")
  };
}

test("cache incremental reutiliza a janela, lê o trecho novo e remove vencidos", async () => {
  const db = panelDatabase();
  await db.add("a", 3599999);
  const rows = await db.load();
  assert.equal(await db.load(), rows);
  assert.equal(db.reads.length, 1);
  await db.add("b", 1000);
  assert.equal((await db.load()).length, 2);
  assert.equal(db.reads[1], now - 3599999);
  db.advance(2);
  assert.equal((await db.load()).length, 1);
  assert.equal(db.reads.length, 2);
  assert.equal((await db.load(24)).length, 2);
});
test("reenvio preserva a primeira entrega e limpeza invalida a janela", async () => {
  const db = panelDatabase();
  await db.add("a", 500);
  await db.load();
  await db.add("a", 10);
  const rows = await db.load();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].at, now - 500);
  assert.equal(db.cache.duplicates, 1);
  assert.equal(db.reads.length, 1);
  await db.clear();
  await db.add("a", 500);
  assert.equal((await db.load()).length, 0);
  assert.equal(db.cache.duplicates, 0);
});
test("inclusões atrasadas ou simultâneas e eventos legados ficam em ordem", async () => {
  const db = panelDatabase();
  db.entries.set("legacy", event("REFRESH", 200, 10));
  await db.load();
  for (const [key, age] of [
    ["a", 100],
    ["b", 50],
    ["c", 50],
    ["d", 200]
  ]) {
    await db.add(key, age);
    await db.load();
  }
  assert.deepEqual(
    Array.from(await db.load(), (r) => now - r.at),
    [200, 100, 50, 50, 10]
  );
});

test("Outros agrega chamadas pequenas sem perder resultados nem alterar os grupos originais", () => {
  const ctx = vm.createContext({ RiftHistory: H });
  vm.runInContext(read("insight-view.js"), ctx);
  const { partition } = ctx.RiftInsightsView;
  const groups = new Map(
    ["FORGE", "PRESETS", "REFRESH", "STREAKS", "OTHER", "PRISMATIC"].map((key, i) => [
      key,
      { ok: [500, 300, 180, 10, 2, 4][i], error: 0, loss: 0, kept: 0 }
    ])
  );
  groups.get("OTHER").error = 1;
  groups.get("PRISMATIC").loss = 2;
  groups.get("PRISMATIC").kept = 1;
  const { all, compact, hidden } = partition(groups);
  assert.equal(all.length, 6);
  assert.equal(hidden, 2);
  assert.equal(compact.length, 5);
  assert.equal(compact.at(-1)[0], "OTHER");
  assert.deepEqual({ ...compact.at(-1)[1] }, { ok: 6, error: 1, loss: 2, kept: 1 });
  assert.equal(groups.get("OTHER").ok, 2);
  assert.equal(partition(all.slice(0, 3)).hidden, 0);
});

test("retirada com roleta aceita chance de 100% e mantém retiradas normais fora das perdas", () => {
  const rows = [
    event("UNSOCKET_ROLL", 200, 3, { chance: 1 }),
    event("UNSOCKET_ROLL", 200, 2, { chance: 0.25, lost: true }),
    event("UNSOCKET", 200, 1, { lost: true })
  ];
  const data = H.summarize(rows, "UNSOCKET_ROLL", 0, now);
  assert.equal(rows[0].chance, 1);
  assert.equal(data.counts.ok, 1);
  assert.equal(data.counts.loss, 1);
  assert.equal(H.summarize(rows, "UNSOCKET", 0, now).eligible, false);
});
