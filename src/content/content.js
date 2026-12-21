/** @fileoverview Ponto de entrada do Content Script: orquestra os eventos recebidos da página. */
import { order } from "../shared/modules/policy.js";
(() => {
  const {
    state,
    locks,
    botCtx,
    logError,
    handleUnauthorized401,
    handleCharacterSwitchDetected,
    finishCharacterSwitch,
    isEpochCurrent,
    resolvePendingMessage
  } = window.RiftStreamContentState;
  const { initStorageSync } = window.RiftStreamContentStorage;

  /** @param {object} event Metadados da chamada. Repete somente a gravação local, com a mesma chave. */
  async function saveMetric(event) {
    const runtime = (globalThis.browser || chrome).runtime;
    const message = { channel: "rift-history", event, key: crypto.randomUUID(), at: Date.now() };
    for (const delay of [0, 500, 2000, 5000]) {
      if (delay)
        await new Promise((resolve) => {
          setTimeout(resolve, delay);
        });
      try {
        if (!runtime.id) return;
        let timer;
        try {
          const saved = await Promise.race([
            runtime.sendMessage(message),
            new Promise((resolve) => {
              timer = setTimeout(() => resolve(false), 4000);
            })
          ]);
          if (saved === true) return;
        } finally {
          clearTimeout(timer);
        }
      } catch {
        /* O serviço pode estar sendo reiniciado. */
      }
    }
    logError("Falha ao salvar estatística após novas tentativas.");
  }

  /** @param {string} op Leitura dispensada pelo cache local. */
  function avoided(op) {
    void saveMetric({
      op,
      source: "bot",
      sample: "cache",
      status: 200,
      ms: 0,
      visibility: document.hidden ? "hidden" : "focused"
    }).catch(() => {});
  }
  const pageId = globalThis.crypto?.randomUUID?.() ?? "local";
  const steps = {
    autoGemCombine: window.RiftStreamGemsLow.runGemCombineAll,
    autoSupremeGems: window.RiftStreamGemsHigh.runSupremeGemsLoop,
    autoPrismaticGems: window.RiftStreamGemsHigh.runPrismaticGemsLoop,
    autoEnhance: window.RiftStreamEnhance.runEquipmentEnhanceLoop,
    autoStatLevelUp: window.RiftStreamStats.runStatUpgradeLoop,
    alchemy: () => window.RiftWorkshop.automate(),
    autoFuse: (...args) => window.RiftStreamFusion.runForgeLoop(...args)
  };
  let running = false;
  let rerun = false;

  /**
   * Executa uma passagem sequencial por automação, sempre usando o snapshot mais recente.
   * Nenhum ciclo monta doadores enquanto outro ciclo consome o mesmo inventário.
   * @returns {Promise<void>}
   */
  async function runCharacterCycle() {
    if (!state.masterEnabled || state.observer || state.profilePending || state.reconciling) return;
    if (running) {
      rerun = true;
      return;
    }
    running = true;
    try {
      do {
        rerun = false;
        const epoch = state.characterEpoch;
        const current = () =>
          isEpochCurrent(epoch) && !state.profilePending ? state.lastCharacterSnapshot : null;
        if (
          current() &&
          (state.autoFuse ||
            state.autoEnhance ||
            state.options?.monitor ||
            state.options?.sortChests ||
            state.options?.recycle)
        ) {
          try {
            await window.RiftWorkshop.prepare();
          } catch (e) {
            logError("Consumo bloqueado por falta de presets", e.message);
          }
        }
        if (current() && state.options?.sortChests) await window.RiftWorkshop.organize();
        const decisions = window.RiftDecisions;
        for (const flag of [...order].sort((a, b) => decisions.rank(state, a) - decisions.rank(state, b))) {
          if (!current()) break;
          if (!decisions.plan(state, botCtx, flag, true).code) await steps[flag](epoch, botCtx, locks);
        }
      } while (rerun && !state.switching);
    } catch (error) {
      logError("Erro no ciclo:", error);
    } finally {
      state.lastCycle = Date.now();
      running = false;
      window.RiftControl?.publish();
    }
  }

  window.RiftStreamContentMain = { runCharacterCycle, avoided };

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== window.location.origin || !event.data) return;
    const msg = event.data;
    if (typeof msg.type !== "string" || !msg.type.startsWith("RIFTSTREAM_")) return;
    if (msg.type === "RIFTSTREAM_AUTH_READY") {
      window.RiftExecutor?.authenticated();
      return;
    }
    if (msg.type === "RIFTSTREAM_DEBUG_LOG") {
      window.RiftDebugLog.hook(msg);
      return;
    }
    if (msg.type === "RIFTSTREAM_SAMPLE") {
      window.RiftDiagnostics?.sample(msg.event);
      void saveMetric({ ...msg.event, source: "game", sample: "native" }).catch(() => {});
      return;
    }
    if (msg.type === "RIFTSTREAM_PRESETS_CHANGED") {
      if (!/^\d{1,16}$/.test(msg.key) || typeof msg.pending !== "boolean") return;
      const change = { id: pageId + "-" + msg.key, pending: msg.pending, at: Date.now() };
      window.RiftWorkshop.presetChange(change);
      void window.RiftStreamStorage.set({ riftPresetChange: change }).catch(() =>
        logError("Sincronização de presets indisponível.")
      );
      return;
    }
    if (msg.type === "RIFTSTREAM_CALL_RECORDED") {
      window.RiftDiagnostics?.sample(msg.event);
      void saveMetric(msg.event).catch(() => logError("Histórico indisponível."));
      return;
    }
    if (msg.type === "RIFTSTREAM_UNAUTHORIZED_401") {
      handleUnauthorized401();
      return;
    }
    if (state.sessionExpired) return;
    if (msg.type === "RIFTSTREAM_CHARACTER_SWITCH_DETECTED") {
      if (Number.isSafeInteger(msg.epoch) && msg.epoch > state.characterEpoch)
        handleCharacterSwitchDetected(msg);
      return;
    }
    if (msg.type === "RIFTSTREAM_CHARACTER_SWITCH_FINISHED") {
      finishCharacterSwitch(msg.epoch);
      return;
    }
    if (msg.type === "RIFTSTREAM_INVENTORY_INVALIDATED" && isEpochCurrent(msg.epoch)) {
      window.RiftWorkshop.reset();
      window.RiftPlan.invalidate();
      botCtx.invalidateSnapshot();
      return;
    }
    if (msg.source === "poll" && !window.RiftStreamContentState.polls.accept(msg)) return;
    if (resolvePendingMessage(msg)) return;
    if (!isEpochCurrent(msg.epoch)) return;
    if (
      state.reconciling &&
      (msg.source !== "poll" ||
        msg.type !== "RIFTSTREAM_CHARACTER_FETCHED" ||
        Date.now() < state.reconciling.until)
    )
      return;
    if (msg.type === "RIFTSTREAM_MISSIONS_FETCHED" && !(state.missionsResumeAt > Date.now())) {
      void window.RiftStreamMissions.runAutoMissions(msg.payload, msg.epoch, botCtx, locks).catch(logError);
      return;
    }
    if (
      msg.type === "RIFTSTREAM_CHARACTER_FETCHED" &&
      Number.isSafeInteger(msg.seq) &&
      msg.seq > state.snapshotSeq &&
      !(Number.isSafeInteger(msg.revision) && msg.revision < state.snapshotRevision) &&
      !window.RiftStreamHelpersCore.extractInventorySnapshot(msg.payload)
    ) {
      window.RiftDiagnostics?.incomplete();
      botCtx.invalidateSnapshot();
      return;
    }
    if (
      msg.type === "RIFTSTREAM_CHARACTER_FETCHED" &&
      botCtx.acceptSnapshot(msg.payload, msg.epoch, msg.seq, msg.revision)
    ) {
      if (state.reconciling) void window.RiftExecutor.reconcile(msg.epoch);
      else void runCharacterCycle();
    }
  });
  void Promise.resolve(initStorageSync()).then(() => window.RiftExecutor?.start());
})();
