/** @fileoverview Contratos entre o catálogo, o manifesto e a página do jogo. Sem rede. */
const test = require("node:test");
const assert = require("node:assert/strict");
const manifest = require("../dist/extension/manifest.json");
require("../dist/extension/routes.js");
const { resolve, commands, history } = globalThis.RiftRoutes;
const base = { epoch: 0, requestId: "test" };
const inputs = {
  DUEL_PREVIEW: { id: "12345678-1234-1234-1234-123456789abc" },
  MOVE_EXECUTE: { payload: { itemIds: ["a"], chest: 1 } },
  DUEL_FIGHT: { payload: { opponentId: "12345678-1234-1234-1234-123456789abc" } },
  COMPARE: { id: "item-1" },
  TRIGGER_STAT_UPGRADE: { stat: "agi", payload: { amount: 1 } },
  ENHANCE_EXECUTE: { payload: { targetId: "a", donorIds: ["b"] } },
  ENHANCE_PREVIEW: { payload: { targetId: "a", donorIds: ["b"] } },
  MISSIONS_CLAIM: { payload: { period: "d", slot: 0 } },
  TRIGGER_FUSE: { payload: { itemIds: ["a", "b", "c"] } },
  RECYCLE_EXECUTE: { payload: { itemIds: ["a"] } },
  CRAFT_EXECUTE: { payload: { slot: "ring", rarity: 8 } },
  ORGANIZE_EXECUTE: { payload: { by: "level" } },
  LOW_EXECUTE: { payload: { tier: 2, type: "ruby" } },
  GEM_SUPREME_EXECUTE: { payload: { fromTier: 5, type: "ruby" } }
};

test("manifesto inicia o catálogo antes do hook e mantém as automações isoladas", () => {
  const [main, isolated] = manifest.content_scripts;
  assert.equal(main.world, "MAIN");
  assert.equal(main.run_at, "document_start");
  assert.deepEqual(main.js, ["routes.js", "page-hook.js"]);
  assert.deepEqual(main.matches, isolated.matches);
  assert.equal(isolated.world ?? "ISOLATED", "ISOLATED");
  assert.equal(isolated.js.includes("page-hook.js"), false);
  assert.equal(manifest.web_accessible_resources, undefined);
});

test("26 rotas limitadas ao host autorizado preservam respostas, consultas e POST sem corpo", () => {
  const polls = ["POLL_CHARACTER", "POLL_MISSIONS"];
  assert.equal(Object.keys(commands).length, 26);
  for (const [type, { op }] of Object.entries(commands)) {
    const route = resolve({ type, ...base, ...inputs[op], url: "https://example.test/" });
    const url = new URL(route.url);
    assert.equal(url.origin, "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com");
    assert.ok(url.pathname.startsWith("/api/"));
    assert.equal(route.poll, polls.includes(op));
    assert.equal(route.resultType, route.poll ? null : type.replace("_TRIGGER_", "_") + "_RESULT");
    if (route.method === "GET" || op === "LEVEL_EXECUTE") assert.equal(route.payload, undefined);
    assert.ok(Object.isFrozen(commands[type]));
  }
  assert.ok(Object.isFrozen(history.HIGH_FORGE));
  assert.equal(history.ENHANCE_PREVIEW[2], "read");
  assert.match(
    resolve({ ...base, type: "RIFTSTREAM_COMPARE", id: "item-1" }).url,
    /\/item-1\/compare\?simGems=true$/
  );
  assert.match(
    resolve({ ...base, type: "RIFTSTREAM_TRIGGER_STAT_UPGRADE", stat: "agi", payload: { amount: 1 } }).url,
    /\/stats\/agi$/
  );
});

test("ignora comandos inválidos e categorias exclusivas das estatísticas", () => {
  for (const type of [
    "constructor",
    "__proto__",
    "RIFTSTREAM_HIGH_FORGE",
    "RIFTSTREAM_OTHER",
    "RIFTSTREAM_PRISMATIC"
  ])
    assert.equal(resolve({ ...base, type }), null);
  assert.equal(resolve({ type: "RIFTSTREAM_REFRESH" }), null);
  assert.equal(resolve({ ...base, type: "RIFTSTREAM_COMPARE", id: "../item" }), null);
  assert.equal(resolve({ ...base, type: "RIFTSTREAM_TRIGGER_STAT_UPGRADE", stat: "unknown" }), null);
  assert.equal(
    resolve({ ...base, type: "RIFTSTREAM_TRIGGER_FUSE", payload: { itemIds: ["x", "x", "y"] } }),
    null
  );
});

test("XHR reutilizado ignora terceiros e trata apenas o primeiro 401 da API oficial", () => {
  const vm = require("node:vm"),
    fs = require("node:fs"),
    path = require("node:path");
  const events = [];
  class XHR extends EventTarget {
    open() {}
    setRequestHeader() {}
    send() {
      this.dispatchEvent(new Event("loadend"));
    }
  }
  const context = vm.createContext({
    URL,
    XMLHttpRequest: XHR,
    window: {
      location: new URL("https://riftstream.com.br/"),
      addEventListener() {},
      postMessage: (m) => events.push(m)
    }
  });
  for (const f of manifest.content_scripts[0].js)
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../dist/extension", f), "utf8"), context);
  const x = new XHR();
  const url = resolve({ ...base, type: "RIFTSTREAM_POLL_MISSIONS" }).url;
  x.open("GET", url + "?a=1");
  x.status = 200;
  x.responseType = "json";
  x.response = { daily: [] };
  x.send();
  x.open("GET", "https://example.test/api/missions");
  x.status = 401;
  x.send();
  assert.deepEqual(
    events.map((m) => m.type),
    ["RIFTSTREAM_SAMPLE", "RIFTSTREAM_MISSIONS_FETCHED"]
  );
  for (let i = 0; i < 2; i++) {
    x.open("GET", url);
    x.send();
  }
  assert.deepEqual(
    events.map((m) => m.type),
    [
      "RIFTSTREAM_SAMPLE",
      "RIFTSTREAM_MISSIONS_FETCHED",
      "RIFTSTREAM_UNAUTHORIZED_401",
      "RIFTSTREAM_SAMPLE",
      "RIFTSTREAM_SAMPLE"
    ]
  );
});

test("cada contrato classifica efeitos, perfil e orçamento, inclusive prévia, arena e missões", () => {
  for (const route of Object.values(commands)) {
    const write = route.method === "POST" && route.op !== "ENHANCE_PREVIEW";
    assert.equal(route.write, write, route.op);
    assert.equal(route.inventory, write && route.op !== "DUEL_FIGHT");
    assert.equal(route.requiresProfile, write && route.op !== "MISSIONS_CLAIM");
    assert.equal(route.budget, write && !["MOVE_EXECUTE", "DUEL_FIGHT", "MISSIONS_CLAIM"].includes(route.op));
    assert.equal(history[route.metric][2], write ? "write" : "read");
  }
});

test("ponte rejeita correlação inválida, prazo excessivo e argumentos inesperados", () => {
  const poll = { ...base, type: "RIFTSTREAM_POLL_CHARACTER" };
  for (const extra of [
    { requestId: "" },
    { epoch: -1 },
    { epoch: 0.5 },
    { timeoutMs: 60001 },
    { snapshotRevision: "1" }
  ])
    assert.equal(resolve({ ...poll, ...extra }), null);
  for (const payload of [
    { period: "m", slot: 0 },
    { period: "d", slot: -1 },
    { period: "w", slot: 0, extra: true }
  ])
    assert.equal(resolve({ ...base, type: "RIFTSTREAM_MISSIONS_CLAIM", payload }), null);
  for (const donorIds of [["a"], ["b", "b"], []])
    assert.equal(
      resolve({ ...base, type: "RIFTSTREAM_ENHANCE_EXECUTE", payload: { targetId: "a", donorIds } }),
      null
    );
});
test("combinação em lote exclui Supremas mesmo com opção injetada e mantém GET intacto", () => {
  const request = (op, payload) => resolve({ ...base, type: "RIFTSTREAM_" + op, payload });
  assert.deepEqual(request("GEM_COMBINE_ALL_EXECUTE", { includeSupreme: true }).payload, {
    includeSupreme: false
  });
  assert.deepEqual(request("GEM_COMBINE_ALL_EXECUTE").payload, { includeSupreme: false });
  assert.equal(request("GEM_COMBINE_ALL_PREVIEW").payload, undefined);
  for (const qty of [0, 1.1, 101, "8"])
    assert.equal(request("CRAFT_EXECUTE", { slot: "ring", rarity: 1, qty }), null);
  assert.equal(request("CRAFT_EXECUTE", { slot: "ring", rarity: 1, qty: 100 }).payload.qty, 100);
  for (const payload of [
    { chest: 10, itemIds: ["a"] },
    { chest: 0, itemIds: ["a", "a"] },
    { chest: 0, itemIds: [] }
  ])
    assert.equal(request("MOVE_EXECUTE", payload), null);
});
