/**
 * @fileoverview Ponto de entrada do Content Script: orquestra os eventos recebidos da página.
 * @module RiftStreamContentMain
 */
(() => {
  const {
    state,
    locks,
    botCtx,
    logInfo,
    logError,
    handleUnauthorized401,
    handleCharacterSwitchDetected,
    isEpochCurrent,
    releaseItemsInflight,
    markItemsConsumed,
    resolvePendingMessage
  } = window.RiftStreamContentState;
  const { initStorageSync } = window.RiftStreamContentStorage;

  /** @param {object} event Metadados da chamada. Repete somente a gravação local, com a mesma chave. */
  async function saveMetric(event) {
    const runtime=(globalThis.browser || chrome).runtime;
    const message={channel:"rift-history",event,key:crypto.randomUUID(),at:Date.now()};
    for(const delay of [0,500,2000,5000]){
      if(delay) await new Promise(resolve=>setTimeout(resolve,delay));
      try {
        if(!runtime.id) return;
        let timer;
        try {
          const saved=await Promise.race([runtime.sendMessage(message),
            new Promise(resolve=>{timer=setTimeout(()=>resolve(false),4000);})]);
          if(saved===true) return;
        } finally {clearTimeout(timer);}
      } catch { /* O serviço pode estar sendo reiniciado. */ }
    }
    logError("Falha ao salvar estatística após novas tentativas.");
  }

  let running = false;
  let rerun = false;

  /**
   * Executa uma passagem sequencial por automação, sempre usando o snapshot mais recente.
   * Nenhum ciclo monta doadores enquanto outro ciclo consome o mesmo inventário.
   * @returns {Promise<void>}
   */
  async function runCharacterCycle() {
    if (!state.masterEnabled) return;
    if (running) { rerun = true; return; }
    running = true;
    try {
      do {
        rerun = false;
        const epoch = state.characterEpoch;
        const current = () => isEpochCurrent(epoch) ? state.lastCharacterSnapshot : null;
        if(current() && (state.autoFuse || state.autoEnhance || state.options?.recycle)) {
          try { await window.RiftWorkshop.prepare(); }
          catch(e) { logError("Consumo bloqueado por falta de presets",e.message); }
        }
        const steps = [
          ["autoGemCombine", window.RiftStreamGemsLow.runGemCombineAll],
          ["autoSupremeGems", window.RiftStreamGemsHigh.runSupremeGemsLoop],
          ["autoPrismaticGems", window.RiftStreamGemsHigh.runPrismaticGemsLoop],
          ["autoEnhance", window.RiftStreamEnhance.runEquipmentEnhanceLoop],
          ["autoStatLevelUp", window.RiftStreamStats.runStatUpgradeLoop]
        ];
        for (const [flag, run] of steps) {
          if (!current()) break;
          if (state[flag]) await run(current(), epoch, botCtx, locks);
        }
        if(current()) await window.RiftWorkshop.automate();
        // Recria somente um lote por resposta, até um limite por passagem.
        for (let i = 0; i < 20 && current() && state.autoFuse; i++) {
          const batch = window.RiftStreamFusion.buildFusionBatches(current(), botCtx, 1)[0];
          if (!batch) break;
          if (!await window.RiftPlan.plan(botCtx,epoch,batch)) {
            if (isEpochCurrent(epoch)) releaseItemsInflight([...batch.itemIds,batch.scrollItemId]);
            break;
          }
          const payload = { itemIds: batch.itemIds, scrollItemId: batch.scrollItemId };
          const result = await botCtx.postAndWait("RIFTSTREAM_TRIGGER_FUSE", "RIFTSTREAM_FUSE_RESULT",
            { slot: batch.slot, rarity: batch.rarity, estimatedChance:batch.estimatedChance, cost:batch.cost, seq:batch.seq, payload }, 15000, epoch);
          if (!isEpochCurrent(epoch)) break;
          releaseItemsInflight([...batch.itemIds, batch.scrollItemId]);
          if (!result.ok) window.RiftStreamFusion.noteRejection(batch,result.status);
          if (!result.ok || result.aborted) { logError("Forja interrompida:", result.body || result.error); break; }
          markItemsConsumed(batch.itemIds);
          const outcome = window.RiftStreamHelpersCore.outcome(result.body);
          logInfo("Forja", outcome, result.body?.chance);
          if (outcome === "indeterminado") { botCtx.invalidateSnapshot(); break; }
        }
      } while (rerun && !state.switching);
    } catch (error) { logError("Erro no ciclo:", error); }
    finally { running = false; }
  }

  window.RiftStreamContentMain = { runCharacterCycle };

  window.addEventListener("message", event => {
    if (event.source !== window || event.origin !== window.location.origin || !event.data) return;
    const msg = event.data;
    if (msg.type==="RIFTSTREAM_CALL_RECORDED") {
      void saveMetric(msg.event).catch(()=>logError("Histórico indisponível."));
      return;
    }
    if (msg.type === "RIFTSTREAM_UNAUTHORIZED_401") { handleUnauthorized401(); return; }
    if (state.sessionExpired) return;
    if (msg.type === "RIFTSTREAM_CHARACTER_SWITCH_DETECTED") { handleCharacterSwitchDetected(msg); return; }
    if (msg.type === "RIFTSTREAM_CHARACTER_SWITCH_FINISHED" && msg.epoch === state.characterEpoch) {
      state.switching = false;
      // GET pós-switch apenas quando o snapshot do switch não for suficiente.
      setTimeout(() => {
        if (isEpochCurrent(msg.epoch) && !state.lastCharacterSnapshot) window.postMessage({ type: "RIFTSTREAM_POLL_CHARACTER" }, window.location.origin);
      }, 250);
      return;
    }
    if (msg.type === "RIFTSTREAM_INVENTORY_INVALIDATED" && isEpochCurrent(msg.epoch)) { window.RiftWorkshop.reset(); botCtx.invalidateSnapshot(); return; }
    if (resolvePendingMessage(msg)) return;
    if (!isEpochCurrent(msg.epoch)) return;
    if (msg.type === "RIFTSTREAM_MISSIONS_FETCHED" && state.autoMissions) {
      void window.RiftStreamMissions.runAutoMissions(msg.payload, msg.epoch, botCtx, locks).catch(logError);
      return;
    }
    if (msg.type === "RIFTSTREAM_CHARACTER_FETCHED" && botCtx.acceptSnapshot(msg.payload, msg.epoch, msg.seq, msg.revision)) {
      void runCharacterCycle();
    }
  });
  initStorageSync();
})();
