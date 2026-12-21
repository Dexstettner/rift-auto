/** @fileoverview Testes de execução das automações, sem chamadas externas. */
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const manifest = require("../dist/extension/manifest.json");

/** @returns {object} Módulos carregados em ordem e contexto de uma sessão simulada. */
function fixture() {
  const window = {};
  const context = vm.createContext({ window, console });
  const files = manifest.content_scripts.find((e) => e.js.includes("automation.js")).js;
  for (const file of files) {
    if (file === "character-session.js") break;
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../dist/extension", file), "utf8"), context, {
      filename: file
    });
  }
  const state = {
    ...window.RiftStreamHelpersCore.normalizeSettings(),
    snapshotSeq: 1,
    options: { reserve: 20 },
    lastCharacterSnapshot: { gold: 100, items: [], statCosts: { str: 80 } }
  };
  const sent = [],
    reserved = new Set(),
    locks = {};
  const ctx = {
    getState: () => state,
    setState: (p) => Object.assign(state, p),
    isEpochCurrent: (e) => e === 1,
    isItemUnavailable: (id) => reserved.has(id),
    markItemsInflight: (ids) => ids.forEach((id) => reserved.add(id)),
    releaseItemsInflight: (ids) => ids.forEach((id) => reserved.delete(id)),
    markItemsConsumed: (ids) => ids.forEach((id) => reserved.delete(id)),
    checkUnauthorizedResult: (r) => r.status === 401,
    logInfo() {},
    logError() {},
    postAndWait: async (type, expected, extra) => {
      sent.push({ type, expected, extra });
      return { ok: true, status: 200, body: { success: true } };
    }
  };
  return { window, state, ctx, locks, sent, reserved, run: window.RiftAutomation, plan: window.RiftPlan };
}

test("trava impede execução simultânea e libera após exceção", async () => {
  const { run, locks } = fixture();
  let finish;
  const first = run.exclusive(
    locks,
    "test",
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  await run.exclusive(locks, "test", assert.fail);
  finish();
  await first;
  await assert.rejects(
    run.exclusive(locks, "test", async () => {
      throw Error("falhou");
    }),
    /falhou/
  );
  assert.equal(locks.test, false);
});

test("rotação percorre cada posição uma vez e tolera listas que diminuíram", () => {
  const { run } = fixture();
  assert.deepEqual([...run.roundRobin([], 4)], []);
  assert.deepEqual(
    [...run.roundRobin(["a", "b", "c"], 5)].map((x) => x.value),
    ["c", "a", "b"]
  );
  assert.deepEqual(
    [...run.roundRobin(["a", "b"], -1)].map((x) => x.next),
    [1, 0]
  );
});

test("orçamento compartilhado aceita o limite, rejeita custos inválidos e preserva reserva", () => {
  const { plan, state } = fixture();
  assert.equal(plan.available(state), 80);
  assert.ok(plan.canSpend(state, 80));
  for (const value of [-1, 81, NaN, Infinity, null, undefined])
    assert.equal(plan.canSpend(state, value, true), false);
  state.options.reserve = 0;
  assert.ok(plan.canSpend(state, null, true));
  assert.equal(plan.canSpend(state, null), false);
  state.options.reserve = -20;
  assert.equal(plan.canSpend(state, 1), false);
});

test("reservas resistem a timeout e à troca, mas são devolvidas em falha local", async () => {
  const { run, ctx, reserved } = fixture();
  reserved.add("slot");
  const execute = (epoch, task) => run.withReservations(ctx, epoch, () => ["slot"], task);
  await execute(1, async () => ({ ok: false, outcomeUnknown: true }));
  assert.ok(reserved.has("slot"));
  await execute(2, async () => ({ ok: true }));
  assert.ok(reserved.has("slot"));
  await assert.rejects(
    execute(1, async () => {
      throw Error("prévia");
    }),
    /prévia/
  );
  assert.equal(reserved.size, 0);
});

test("aumento de atributo respeita saldo reservado e usa o contrato de resposta correto", async () => {
  const { window, state, ctx, locks, sent } = fixture();
  state.autoStatLevelUp = true;
  state.statsEnabled.str = true;
  await window.RiftStreamStats.runStatUpgradeLoop(1, ctx, locks);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].expected, "RIFTSTREAM_STAT_UPGRADE_RESULT");
  assert.equal(sent[0].extra.payload.amount, 1);
  assert.equal(state.statRoundRobinIndex, 1);
  assert.equal(locks.isUpgradingStats, false);
});

test("aprimoramento interrompido por prévia obsoleta não reserva doadores", async () => {
  const { window, state, ctx, locks, reserved } = fixture();
  state.autoEnhance = true;
  state.enhanceSlotsEnabled.armor = true;
  state.lastCharacterSnapshot.items = [
    { id: "a", slot: "armor", equipped: true },
    { id: "b", slot: "armor", rarity: 0 }
  ];
  let calls = 0;
  ctx.postAndWait = async (type) => {
    assert.equal(type, "RIFTSTREAM_ENHANCE_PREVIEW");
    calls++;
    state.snapshotSeq++;
    return { ok: true, status: 200, body: { gold: 12 } };
  };
  await window.RiftStreamEnhance.runEquipmentEnhanceLoop(1, ctx, locks);
  assert.equal(calls, 1);
  assert.equal(reserved.size, 0);
  assert.equal(locks.isEnhancingItems, false);
});

test("forja sem saldo libera todos os insumos sem executar POST", async () => {
  const { window, state, ctx, sent, reserved, locks } = fixture();
  state.autoFuse = true;
  state.fuseSlotsEnabled.armor = true;
  state.options.reserve = 100;
  state.lastCharacterSnapshot.items = ["a", "b", "c"].map((id) => ({
    id,
    slot: "armor",
    rarity: 0,
    itemLevel: 1
  }));
  let held = 0;
  const mark = ctx.markItemsInflight;
  ctx.markItemsInflight = (ids) => {
    held += ids.length;
    mark(ids);
  };
  await window.RiftStreamFusion.runForgeLoop(1, ctx, locks);
  assert.equal(held, 3);
  assert.equal(sent.length, 0);
  assert.equal(reserved.size, 0);
  assert.equal(locks.isForging, false);
});

test("gemas em lote não avançam com prévia acima do orçamento", async () => {
  const { window, state, ctx, locks } = fixture();
  state.autoGemCombine = true;
  state.lastCharacterSnapshot.gems = [{ type: "ruby", tier: 1, count: 3 }];
  const calls = [];
  ctx.postAndWait = async (type) => {
    calls.push(type);
    return { ok: true, status: 200, body: { cost: 81, merges: 1, canAfford: true } };
  };
  await window.RiftStreamGemsLow.runGemCombineAll(1, ctx, locks);
  assert.deepEqual(calls, ["RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW"]);
  assert.equal(locks.isCombiningGems, false);
});

test("forja usa somente o inventário mais recente após uma resposta confirmada", async () => {
  const { window, state, ctx, locks, reserved } = fixture();
  state.autoFuse = true;
  state.fuseSlotsEnabled.armor = true;
  state.lastCharacterSnapshot.items = ["a", "b", "c"].map((id) => ({
    id,
    slot: "armor",
    rarity: 0,
    itemLevel: 1
  }));
  let calls = 0;
  ctx.postAndWait = async (type, expected, extra, timeout, epoch) => {
    calls++;
    assert.equal(type, "RIFTSTREAM_TRIGGER_FUSE");
    assert.equal(expected, "RIFTSTREAM_FUSE_RESULT");
    assert.equal(epoch, 1);
    assert.equal(timeout, 15000);
    assert.equal(extra.seq, 1);
    assert.equal(reserved.size, 3);
    state.lastCharacterSnapshot = { gold: 90, items: [] };
    state.snapshotSeq++;
    return { ok: true, status: 200, body: { success: true } };
  };
  await window.RiftStreamFusion.runForgeLoop(1, ctx, locks);
  assert.equal(calls, 1);
  assert.equal(reserved.size, 0);
});

test("uma resposta 401 interrompe o ciclo de atributos sem avançar o índice", async () => {
  const { window, state, ctx, locks } = fixture();
  state.autoStatLevelUp = true;
  state.statsEnabled.str = true;
  state.statRoundRobinIndex = 0;
  let calls = 0;
  ctx.postAndWait = async () => {
    calls++;
    return { ok: false, status: 401 };
  };
  await window.RiftStreamStats.runStatUpgradeLoop(1, ctx, locks);
  assert.equal(calls, 1);
  assert.equal(state.statRoundRobinIndex, 0);
  assert.equal(locks.isUpgradingStats, false);
});

test("automação sem RiftRoutes corresponde aos 24 contratos da página em outro contexto", async () => {
  const isolated = manifest.content_scripts.find((entry) => entry.js.includes("automation.js"));
  assert.ok(!isolated.js.includes("routes.js"));
  const page = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../dist/extension", "routes.js"), "utf8"), page);
  const { run, ctx, sent } = fixture();
  for (const [type, command] of Object.entries(page.RiftRoutes.commands)) {
    if (command.poll) continue;
    await run.request(ctx, 1, command.op);
    assert.equal(sent.at(-1).type, type);
    assert.equal(sent.at(-1).expected, command.resultType);
  }
  assert.equal(sent.length, 24);
});

test("consultas periódicas não entram na fila que aguarda respostas por ID", async () => {
  const { run, ctx, sent } = fixture();
  await assert.rejects(run.request(ctx, 1, "POLL_CHARACTER"), /inválido/);
  assert.equal(sent.length, 0);
});

test("forja atravessa a ponte isolada e recebe a resposta do hook sem compartilhar globais", async () => {
  const { window, ctx, state, locks, reserved } = fixture();
  state.autoFuse = true;
  state.fuseSlotsEnabled.armor = true;
  state.lastCharacterSnapshot.items = ["a", "b", "c"].map((id) => ({
    id,
    slot: "armor",
    rarity: 0,
    itemLevel: 1
  }));
  const calls = [];
  let receive, reply;
  class XHR {
    open() {}
    send() {}
    setRequestHeader() {}
  }
  const game = {
    location: new URL("https://riftstream.com.br/"),
    addEventListener: (type, fn) => {
      if (type === "message") receive = fn;
    },
    postMessage: (msg) => {
      if (msg.type === "RIFTSTREAM_FUSE_RESULT") reply(msg);
    },
    fetch: async (url, init) => {
      calls.push({ url, init });
      return Response.json({ success: true, character: { items: [], gold: 90 } });
    }
  };
  const page = vm.createContext({
    window: game,
    XMLHttpRequest: XHR,
    URL,
    console,
    setTimeout,
    clearTimeout
  });
  for (const file of manifest.content_scripts.find((e) => e.world === "MAIN").js) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../dist/extension", file), "utf8"), page);
  }
  await game.fetch(
    page.RiftRoutes.resolve({ type: "RIFTSTREAM_POLL_CHARACTER", requestId: "read", epoch: 0 }).url,
    {
      headers: { Authorization: "Bearer test" }
    }
  );
  ctx.postAndWait = (type, expected, extra, timeoutMs, epoch) =>
    new Promise((resolve) => {
      reply = (msg) => {
        assert.equal(msg.type, expected);
        state.lastCharacterSnapshot = msg.body.character;
        resolve(msg);
      };
      receive({
        source: game,
        origin: game.location.origin,
        data: { ...extra, type, timeoutMs, epoch, requestId: "test-1" }
      });
    });
  ctx.isEpochCurrent = (epoch) => epoch === 0;
  await window.RiftStreamFusion.runForgeLoop(0, ctx, locks);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].init.method, "POST");
  assert.ok(calls[1].url.endsWith("/api/me/items/fuse"));
  assert.deepEqual(JSON.parse(calls[1].init.body).itemIds, ["a", "b", "c"]);
  assert.equal(reserved.size, 0);
  assert.equal(locks.isForging, false);
});

test("automações não iniciam chamadas quando o inventário atual foi invalidado", async () => {
  const { window: w, state, ctx, locks, sent } = fixture();
  Object.assign(state, {
    lastCharacterSnapshot: null,
    autoGemCombine: true,
    autoSupremeGems: true,
    autoPrismaticGems: true,
    autoEnhance: true,
    autoStatLevelUp: true
  });
  for (const run of [
    w.RiftStreamGemsLow.runGemCombineAll,
    w.RiftStreamGemsHigh.runSupremeGemsLoop,
    w.RiftStreamGemsHigh.runPrismaticGemsLoop,
    w.RiftStreamEnhance.runEquipmentEnhanceLoop,
    w.RiftStreamStats.runStatUpgradeLoop
  ]) {
    await run(1, ctx, locks);
  }
  assert.deepEqual(sent, []);
});

test("inicialização isolada usa somente os scripts declarados e um listener de mensagens", async () => {
  const listeners = [],
    storageListeners = [],
    pending = new Map(),
    errors = [];
  const script = manifest.content_scripts.find((entry) => entry.js.includes("content.js"));
  const chrome = {
    runtime: { id: "local", onMessage: { addListener() {} } },
    storage: {
      local: { get: (defaults, cb) => cb(defaults) },
      onChanged: { addListener: (fn) => storageListeners.push(fn) }
    }
  };
  const sandbox = {
    chrome,
    crypto: globalThis.crypto,
    AbortController: globalThis.AbortController,
    navigator: { onLine: true, locks: { request: async (_key, _opts, fn) => fn() } },
    setInterval() {
      return 1;
    },
    clearInterval() {},
    document: { hidden: false, hasFocus: () => true, addEventListener() {} },
    console: { error: (...args) => errors.push(args), log() {} },
    location: { origin: "https://riftstream.com.br" },
    postMessage() {},
    addEventListener: (type, fn) => {
      if (type === "message") listeners.push(fn);
    },
    setTimeout: (fn, ms) => {
      pending.set(ms, fn);
      return ms;
    },
    clearTimeout: (key) => pending.delete(key)
  };
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox);
  for (const file of script.js)
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../dist/extension", file), "utf8"), context, {
      filename: file
    });
  await new Promise(setImmediate);
  assert.equal(context.RiftRoutes, undefined);
  assert.equal(listeners.length, 1);
  assert.equal(storageListeners.length, 1);
  assert.equal(pending.size, 0);
  const change = storageListeners[0];
  change({ masterEnabled: { newValue: true }, autoFuse: { newValue: true } }, "local");
  assert.equal(pending.size, 0);
  context.RiftExecutor.authenticated();
  await new Promise(setImmediate);
  assert.equal(context.RiftExecutor.health().role, "Principal");
  assert.ok(pending.has(20000));
  change({ masterEnabled: { newValue: false } }, "local");
  assert.equal(pending.size, 0);
  assert.deepEqual(errors, []);
});
