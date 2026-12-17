/** @fileoverview Testes de execução das automações, sem chamadas externas. */
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const manifest = require("../manifest.json");

/** @returns {object} Módulos carregados em ordem e contexto de uma sessão simulada. */
function fixture() {
  const window = {};
  const context = vm.createContext({ window, console });
  const files = manifest.content_scripts.find((e) => e.js.includes("automation.js")).js;
  for (const file of files) {
    if (file === "character-session.js") break;
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), context, { filename: file });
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
  await window.RiftStreamStats.runStatUpgradeLoop(state.lastCharacterSnapshot, 1, ctx, locks);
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
  await window.RiftStreamEnhance.runEquipmentEnhanceLoop(state.lastCharacterSnapshot, 1, ctx, locks);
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
  await window.RiftStreamGemsLow.runGemCombineAll(state.lastCharacterSnapshot, 1, ctx, locks);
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
  await window.RiftStreamStats.runStatUpgradeLoop(state.lastCharacterSnapshot, 1, ctx, locks);
  assert.equal(calls, 1);
  assert.equal(state.statRoundRobinIndex, 0);
  assert.equal(locks.isUpgradingStats, false);
});
