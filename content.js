/**
 * @fileoverview Ponto de entrada do Content Script: injeta `page-hook.js` e orquestra os eventos recebidos da página.
 * @module RiftStreamContentMain
 */
(() => {
  const {
    TARGET_URL,
    CHARACTER_SWITCH_URL,
    FUSE_ENDPOINT,
    STAT_UPGRADE_BASE_URL,
    GEM_COMBINE_ALL_URL,
    GEM_SUPREME_URL,
    ENHANCE_PREVIEW_URL,
    ENHANCE_EXECUTE_URL,
    MISSIONS_URL,
    MISSIONS_CLAIM_URL
  } = window.RiftStreamConstants;

  const { formatFusionLabel, extractCharacterSnapshot } = window.RiftStreamHelpersCore;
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
    syncConsumedIdsWithFreshItems,
    resolvePendingMessage
  } = window.RiftStreamContentState;
  const { initStorageSync } = window.RiftStreamContentStorage;

  let pageHookInjected = false;

  /**
   * Injeta o script `page-hook.js` no contexto `MAIN` da página com os endpoints configurados via `dataset`.
   * @param {boolean} initialDebug Estado inicial de logs de debug.
   * @returns {void}
   */
  function injectPageHook(initialDebug) {
    if (pageHookInjected || window.__RIFTSTREAM_HOOK_INSTALLED__) return;
    pageHookInjected = true;
    window.__RIFTSTREAM_HOOK_INSTALLED__ = true;

    const script = document.createElement("script");
    script.src = chrome.runtime.getURL("page-hook.js");
    script.dataset.targetUrl = TARGET_URL;
    script.dataset.switchUrl = CHARACTER_SWITCH_URL;
    script.dataset.fuseUrl = FUSE_ENDPOINT;
    script.dataset.statBaseUrl = STAT_UPGRADE_BASE_URL;
    script.dataset.gemCombineAllUrl = GEM_COMBINE_ALL_URL;
    script.dataset.gemSupremeUrl = GEM_SUPREME_URL;
    script.dataset.enhancePreviewUrl = ENHANCE_PREVIEW_URL;
    script.dataset.enhanceExecuteUrl = ENHANCE_EXECUTE_URL;
    script.dataset.missionsUrl = MISSIONS_URL;
    script.dataset.missionsClaimUrl = MISSIONS_CLAIM_URL;
    script.dataset.debug = String(initialDebug);
    (document.documentElement || document.head).appendChild(script);
    script.onload = () => script.remove();
  }

  /**
   * Processa o resultado de uma fusão de itens disparada pelo hook.
   * @param {Object} msg Mensagem `RIFTSTREAM_FUSE_RESULT`.
   * @returns {void}
   */
  function handleFuseResultMessage(msg) {
    const { slot, rarity, payload, status, ok, body, error, epoch } = msg;
    const usedIds = [
      ...(Array.isArray(payload?.itemIds) ? payload.itemIds : []),
      ...(payload?.scrollItemId ? [payload.scrollItemId] : [])
    ];

    if (Number(status) === 401) {
      releaseItemsInflight(usedIds);
      handleUnauthorized401({ status: 401, body, slot, rarity });
      return;
    }

    if (typeof epoch === "number" && !isEpochCurrent(epoch)) {
      releaseItemsInflight(usedIds);
      logInfo(
        `Resultado de fusão ignorado após troca de personagem (epoch=${epoch}, atual=${state.characterEpoch}).`
      );
      return;
    }

    const label = formatFusionLabel(slot, rarity);
    const scrollInfo = payload?.scrollItemId ? ` (scroll: ${payload.scrollItemId})` : "";

    if (msg.outcomeUnknown) {
      logError(`Resultado da fusão (${label}) desconhecido; itens seguem bloqueados:`, payload);
    } else if (error) {
      releaseItemsInflight(usedIds);
      logError(`Falha de rede na fusão (${label})${scrollInfo}:`, { payload, error });
    } else if (ok) {
      markItemsConsumed(usedIds);
      logInfo(`Fusão (${label})${scrollInfo} enviada (HTTP ${status}):`, {
        payload,
        response: body
      });
    } else {
      releaseItemsInflight(usedIds);
      logError(`Fusão (${label})${scrollInfo} retornou erro (HTTP ${status}):`, {
        payload,
        response: body
      });
    }
  }

  /** Executa fusões pela fila global e só libera itens após resposta definitiva. */
  async function dispatchFusionBatches(batches, epoch) {
    for (const batch of batches) {
      if (!isEpochCurrent(epoch)) break;
      const payload = { itemIds: batch.itemIds, scrollItemId: batch.scrollItemId };
      const result = await botCtx.postAndWait(
        "RIFTSTREAM_TRIGGER_FUSE", "RIFTSTREAM_FUSE_RESULT",
        { slot: batch.slot, rarity: batch.rarity, payload }, 15000, epoch
      );
      handleFuseResultMessage({ ...result, epoch, slot: batch.slot, rarity: batch.rarity, payload });
      if (result.outcomeUnknown) {
        logError("Resultado da fusão desconhecido; itens permanecem bloqueados até atualização do inventário/TTL.", payload);
        break;
      }
    }
  }

  /**
   * Dispara os fluxos de automação habilitados sempre que um payload válido de personagem chega.
   * @param {Object} character Payload do personagem.
   * @param {number} currentEpoch Época vigente no momento da chegada.
   * @returns {void}
   */
  function processCharacterAutomations(character, currentEpoch) {
    if (Array.isArray(character.items)) {
      syncConsumedIdsWithFreshItems(character.items);
    }

    const snapshot = extractCharacterSnapshot(character);
    if (snapshot) {
      state.lastCharacterSnapshot = snapshot;
    }

    if (state.autoGemCombine) {
      window.RiftStreamGemsLow.runGemCombineAll(character, currentEpoch, botCtx, locks);
    } else {
      logInfo("Fusão automática de gemas pausada.");
    }

    if (state.autoHighTierGems) {
      window.RiftStreamGemsHigh.runHighTierGemsLoop(character, currentEpoch, botCtx, locks);
    } else {
      logInfo("Gemas de tier superior pausadas.");
    }

    if (state.autoEnhance) {
      window.RiftStreamEnhance.runEquipmentEnhanceLoop(character, currentEpoch, botCtx, locks);
    } else {
      logInfo("Upgrade automático de equipamentos pausado.");
    }

    if (state.autoStatLevelUp) {
      window.RiftStreamStats.runStatUpgradeLoop(character, currentEpoch, botCtx, locks);
    } else {
      logInfo("Level up automático de stats pausado.");
    }

    if (!Array.isArray(character.items)) return;

    if (!state.autoFuse) {
      logInfo("Fusão automática de itens pausada; nenhuma fusão disparada.");
      return;
    }

    const batches = window.RiftStreamFusion.buildFusionBatches(character, botCtx);
    void dispatchFusionBatches(batches, currentEpoch);
  }

  initStorageSync((initialDebug) => {
    injectPageHook(initialDebug);
  });

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== window.location.origin || !event.data || typeof event.data !== "object") return;
    const msg = event.data;

    if (msg.type === "RIFTSTREAM_UNAUTHORIZED_401") {
      handleUnauthorized401(msg);
      return;
    }

    if (state.isReloadingOn401) return;

    if (msg.type === "RIFTSTREAM_CHARACTER_SWITCH_DETECTED") {
      handleCharacterSwitchDetected(msg);
      return;
    }

    if (resolvePendingMessage(msg)) return;

    if (msg.type === "RIFTSTREAM_CHARACTER_FETCH_ERROR") {
      if (Number(msg.error?.status) === 401) {
        handleUnauthorized401({ status: 401, error: msg.error });
        return;
      }
      logError("Erro na requisição GET /api/me/character:", msg.error);
      return;
    }

    if (msg.type === "RIFTSTREAM_MISSIONS_FETCHED") {
      const epochAtArrival = typeof msg.epoch === "number" ? msg.epoch : state.characterEpoch;
      if (!isEpochCurrent(epochAtArrival)) {
        logInfo("GET /api/missions de epoch obsoleta ignorado.");
        return;
      }
      logInfo(`GET /api/missions interceptado (${msg.source || "page"}):`, msg.payload);
      if (state.autoMissions) {
        window.RiftStreamMissions.runAutoMissions(msg.payload, epochAtArrival, botCtx, locks);
      } else {
        logInfo("Resgate automático de missões pausado.");
      }
      return;
    }

    if (msg.type === "RIFTSTREAM_FUSE_RESULT") {
      handleFuseResultMessage(msg);
      return;
    }

    if (msg.type !== "RIFTSTREAM_CHARACTER_FETCHED") return;

    const payloadEpoch = typeof msg.epoch === "number" ? msg.epoch : state.characterEpoch;
    if (!isEpochCurrent(payloadEpoch)) {
      logInfo(
        `Payload de character (${msg.source || "page"}) ignorado por epoch obsoleta (${payloadEpoch} != ${state.characterEpoch}).`
      );
      return;
    }

    const currentEpoch = state.characterEpoch;
    logInfo(`Character recebido (${msg.source || "page"}, epoch=${currentEpoch}):`, msg.payload);

    const character = msg.payload;
    if (!character || typeof character !== "object") return;

    processCharacterAutomations(character, currentEpoch);
  });
})();
