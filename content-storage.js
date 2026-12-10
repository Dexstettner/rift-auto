/**
 * @fileoverview Carga inicial e sincronização reativa das configurações via `chrome.storage.local`.
 * @module RiftStreamContentStorage
 */
(() => {
  const {
    DEFAULT_STATS,
    DEFAULT_SLOTS,
    DEFAULT_GEMS,
    MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
    DEFAULT_ITEM_SCROLL_MAP,
    DEFAULT_GEM_SCROLL_MAP,
    DEFAULT_MAX_FUSE_RARITY
  } = window.RiftStreamConstants;

  const { clampRarity, getRarityName } = window.RiftStreamHelpersCore;
  const { state, locks, botCtx, logInfo } = window.RiftStreamContentState;
  const { applyBackgroundPollingState } = window.RiftStreamContentPolling;

  /**
   * Sincroniza o sinalizador de debug com o script injetado no contexto `MAIN`.
   * @param {boolean} enabled Estado do debug.
   * @returns {void}
   */
  function syncDebugToPage(enabled) {
    window.postMessage({ type: "RIFTSTREAM_SET_DEBUG", debug: Boolean(enabled) }, "*");
  }

  /**
   * Carrega as preferências salvas no `chrome.storage.local` e invoca o callback de inicialização.
   * @param {function(boolean): void} onReady Callback executado após aplicar o estado inicial.
   * @returns {void}
   */
  function initStorageSync(onReady) {
    chrome.storage.local.get(
      {
        autoFuse: false,
        maxFuseRarity: DEFAULT_MAX_FUSE_RARITY,
        useLuckScroll: false,
        minScrollRarity: MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
        useHighGemLuckScroll: false,
        allowAnyScrollEverywhere: false,
        itemScrollMap: DEFAULT_ITEM_SCROLL_MAP,
        gemScrollMap: DEFAULT_GEM_SCROLL_MAP,
        autoGemCombine: false,
        autoHighTierGems: false,
        highGemsEnabled: DEFAULT_GEMS,
        autoEnhance: false,
        enhanceSlotsEnabled: DEFAULT_SLOTS,
        maxDonorRarity: 1,
        autoStatLevelUp: false,
        statsEnabled: DEFAULT_STATS,
        autoMissions: false,
        debug: false
      },
      (stored) => {
        state.autoFuse = Boolean(stored.autoFuse);
        state.maxFuseRarity = clampRarity(stored.maxFuseRarity, DEFAULT_MAX_FUSE_RARITY);
        state.useLuckScroll = Boolean(stored.useLuckScroll);
        const parsedScrollRarity = Number(stored.minScrollRarity);
        state.minScrollRarity = Number.isNaN(parsedScrollRarity)
          ? MIN_ELIGIBLE_ITEM_SCROLL_RARITY
          : Math.max(
              MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
              clampRarity(parsedScrollRarity, MIN_ELIGIBLE_ITEM_SCROLL_RARITY)
            );
        state.useHighGemLuckScroll = Boolean(stored.useHighGemLuckScroll);
        state.allowAnyScrollEverywhere = Boolean(stored.allowAnyScrollEverywhere);
        state.itemScrollMap = { ...DEFAULT_ITEM_SCROLL_MAP, ...(stored.itemScrollMap || {}) };
        state.gemScrollMap = { ...DEFAULT_GEM_SCROLL_MAP, ...(stored.gemScrollMap || {}) };
        state.autoGemCombine = Boolean(stored.autoGemCombine);
        state.autoHighTierGems = Boolean(stored.autoHighTierGems);
        state.highGemsEnabled = { ...DEFAULT_GEMS, ...(stored.highGemsEnabled || {}) };
        state.autoEnhance = Boolean(stored.autoEnhance);
        state.enhanceSlotsEnabled = { ...DEFAULT_SLOTS, ...(stored.enhanceSlotsEnabled || {}) };
        state.maxConsumedRarity = clampRarity(stored.maxDonorRarity, 1);
        state.autoStatLevelUp = Boolean(stored.autoStatLevelUp);
        state.statsEnabled = { ...DEFAULT_STATS, ...(stored.statsEnabled || {}) };
        state.autoMissions = Boolean(stored.autoMissions);
        state.debug = Boolean(stored.debug);

        if (typeof onReady === "function") onReady(state.debug);
        applyBackgroundPollingState();
      }
    );

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") return;

      if (changes.debug) {
        state.debug = Boolean(changes.debug.newValue);
        syncDebugToPage(state.debug);
        logInfo(`DEBUG alterado pelo popup para: ${state.debug}`);
      }

      if (changes.autoFuse) {
        state.autoFuse = Boolean(changes.autoFuse.newValue);
        logInfo(`Fusão automática de itens alterada para: ${state.autoFuse}`);
      }

      if (changes.maxFuseRarity) {
        const parsed = Number(changes.maxFuseRarity.newValue);
        if (!Number.isNaN(parsed)) {
          state.maxFuseRarity = clampRarity(parsed, DEFAULT_MAX_FUSE_RARITY);
          logInfo(`Raridade máxima para fusão alterada para: ${getRarityName(state.maxFuseRarity)}`);
        }
      }

      if (changes.useLuckScroll) {
        state.useLuckScroll = Boolean(changes.useLuckScroll.newValue);
        logInfo(`Uso de Pergaminho de Sorte (itens) alterado para: ${state.useLuckScroll}`);
      }

      if (changes.minScrollRarity) {
        const parsed = Number(changes.minScrollRarity.newValue);
        if (!Number.isNaN(parsed)) {
          state.minScrollRarity = Math.max(
            MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
            clampRarity(parsed, MIN_ELIGIBLE_ITEM_SCROLL_RARITY)
          );
          logInfo(`Raridade mínima para pergaminho alterada para: ${getRarityName(state.minScrollRarity)}`);
        }
      }

      if (changes.useHighGemLuckScroll) {
        state.useHighGemLuckScroll = Boolean(changes.useHighGemLuckScroll.newValue);
        logInfo(`Uso de Pergaminho de Sorte (gemas tier alto) alterado para: ${state.useHighGemLuckScroll}`);
      }

      if (changes.allowAnyScrollEverywhere) {
        state.allowAnyScrollEverywhere = Boolean(changes.allowAnyScrollEverywhere.newValue);
        logInfo(`Usar qualquer pergaminho em fusão compatível: ${state.allowAnyScrollEverywhere}`);
      }

      if (changes.itemScrollMap) {
        state.itemScrollMap = { ...DEFAULT_ITEM_SCROLL_MAP, ...(changes.itemScrollMap.newValue || {}) };
        logInfo("Mapeamento de pergaminhos para fusão de itens atualizado:", state.itemScrollMap);
      }

      if (changes.gemScrollMap) {
        state.gemScrollMap = { ...DEFAULT_GEM_SCROLL_MAP, ...(changes.gemScrollMap.newValue || {}) };
        logInfo("Mapeamento de pergaminhos para gemas de tier alto atualizado:", state.gemScrollMap);
      }

      if (changes.autoGemCombine) {
        state.autoGemCombine = Boolean(changes.autoGemCombine.newValue);
        logInfo(`Fusão automática de gemas alterada para: ${state.autoGemCombine}`);
        if (state.autoGemCombine && state.lastCharacterSnapshot && !state.isReloadingOn401) {
          window.RiftStreamGemsLow.runGemCombineAll(
            state.lastCharacterSnapshot,
            state.characterEpoch,
            botCtx,
            locks
          );
        }
      }

      if (changes.autoHighTierGems) {
        state.autoHighTierGems = Boolean(changes.autoHighTierGems.newValue);
        logInfo(`Gemas de tier superior alteradas para: ${state.autoHighTierGems}`);
        if (state.autoHighTierGems && state.lastCharacterSnapshot && !state.isReloadingOn401) {
          window.RiftStreamGemsHigh.runHighTierGemsLoop(
            state.lastCharacterSnapshot,
            state.characterEpoch,
            botCtx,
            locks
          );
        }
      }

      if (changes.highGemsEnabled) {
        state.highGemsEnabled = { ...DEFAULT_GEMS, ...(changes.highGemsEnabled.newValue || {}) };
        logInfo("Pedras para tier superior atualizadas:", state.highGemsEnabled);
      }

      if (changes.autoEnhance) {
        state.autoEnhance = Boolean(changes.autoEnhance.newValue);
        logInfo(`Upgrade automático de equipamentos alterado para: ${state.autoEnhance}`);
      }

      if (changes.enhanceSlotsEnabled) {
        state.enhanceSlotsEnabled = { ...DEFAULT_SLOTS, ...(changes.enhanceSlotsEnabled.newValue || {}) };
        logInfo("Slots habilitados para upgrade atualizados:", state.enhanceSlotsEnabled);
      }

      if (changes.maxDonorRarity) {
        const parsedRarity = Number(changes.maxDonorRarity.newValue);
        if (!Number.isNaN(parsedRarity)) {
          state.maxConsumedRarity = clampRarity(parsedRarity, 1);
          logInfo(`Raridade máxima dos itens consumidos alterada para: ${getRarityName(state.maxConsumedRarity)}`);
        }
      }

      if (changes.autoStatLevelUp) {
        state.autoStatLevelUp = Boolean(changes.autoStatLevelUp.newValue);
        logInfo(`Level up automático de stats alterado para: ${state.autoStatLevelUp}`);
        if (state.autoStatLevelUp && state.lastCharacterSnapshot && !state.isReloadingOn401) {
          window.RiftStreamStats.runStatUpgradeLoop(
            state.lastCharacterSnapshot,
            state.characterEpoch,
            botCtx,
            locks
          );
        }
      }

      if (changes.statsEnabled) {
        state.statsEnabled = { ...DEFAULT_STATS, ...(changes.statsEnabled.newValue || {}) };
        logInfo("Atributos habilitados para level up atualizados:", state.statsEnabled);
        if (state.autoStatLevelUp && state.lastCharacterSnapshot && !state.isReloadingOn401) {
          window.RiftStreamStats.runStatUpgradeLoop(
            state.lastCharacterSnapshot,
            state.characterEpoch,
            botCtx,
            locks
          );
        }
      }

      if (changes.autoMissions) {
        state.autoMissions = Boolean(changes.autoMissions.newValue);
        logInfo(`Resgate automático de missões alterado para: ${state.autoMissions}`);
        applyBackgroundPollingState();
      }
    });
  }

  window.RiftStreamContentStorage = {
    initStorageSync
  };
})();
