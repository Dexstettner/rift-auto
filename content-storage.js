/**
 * @fileoverview Carga inicial e sincronização reativa das configurações via WebExtension storage (`browser.storage.local` / `chrome.storage.local`).
 * @module RiftStreamContentStorage
 */
(() => {
  const {
    DEFAULT_STATS,
    DEFAULT_SLOTS,
    HIGH_GEM_STORAGE_DEFAULTS,
    HIGH_GEM_STAGES,
    resolveHighGemSettings,
    MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
    DEFAULT_ITEM_SCROLL_MAP,
    DEFAULT_GEM_SCROLL_MAP,
    DEFAULT_MAX_FUSE_RARITY
  } = window.RiftStreamConstants;

  const { clampRarity, getRarityName } = window.RiftStreamHelpersCore;
  const { state, logInfo, logError } = window.RiftStreamContentState;
  const { applyBackgroundPollingState } = window.RiftStreamContentPolling;

  /**
   * Resolve a área de armazenamento local compatível com Chrome, Opera GX e Firefox.
   * @returns {Object|null} Objeto `storage.local` disponível ou `null`.
   */
  function getLocalStorageArea() {
    if (typeof browser !== "undefined" && browser?.storage?.local) {
      return browser.storage.local;
    }
    if (typeof chrome !== "undefined" && chrome?.storage?.local) {
      return chrome.storage.local;
    }
    return null;
  }

  /**
   * Resolve o evento `storage.onChanged` compatível com Chrome, Opera GX e Firefox.
   * @returns {Object|null} Objeto `storage.onChanged` disponível ou `null`.
   */
  function getStorageOnChangedEvent() {
    if (typeof browser !== "undefined" && browser?.storage?.onChanged) {
      return browser.storage.onChanged;
    }
    if (typeof chrome !== "undefined" && chrome?.storage?.onChanged) {
      return chrome.storage.onChanged;
    }
    return null;
  }

  /**
   * Lê chaves do storage local de forma compatível com APIs baseadas em callback ou Promise.
   * @param {Object} storageArea Área `storage.local` resolvida.
   * @param {Record<string, unknown>} defaults Valores padrão das chaves.
   * @returns {Promise<Record<string, unknown>>} Dados carregados.
   */
  function readStorageLocal(storageArea, defaults) {
    if (typeof browser !== "undefined" && storageArea === browser.storage.local) return storageArea.get(defaults);
    return new Promise((resolve, reject) => {
      let settled = false;
      try {
        const maybePromise = storageArea.get(defaults, (result) => {
          if (settled) return;
          settled = true;
          const runtimeError =
            (typeof chrome !== "undefined" && chrome.runtime?.lastError) ||
            (typeof browser !== "undefined" && browser.runtime?.lastError) ||
            null;
          if (runtimeError) {
            reject(runtimeError);
            return;
          }
          resolve(result || {});
        });

        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then(
            (result) => {
              if (!settled) {
                settled = true;
                resolve(result || {});
              }
            },
            (err) => {
              if (!settled) {
                settled = true;
                reject(err);
              }
            }
          );
        }
      } catch (err) {
        if (!settled) {
          settled = true;
          reject(err);
        }
      }
    });
  }

  /**
   * Sincroniza o sinalizador de debug com o script injetado no contexto `MAIN`.
   * @param {boolean} enabled Estado do debug.
   * @returns {void}
   */
  function syncDebugToPage(enabled) {
    window.postMessage({ type: "RIFTSTREAM_SET_DEBUG", debug: Boolean(enabled) }, "*");
  }

  /**
   * Aplica as mudanças detectadas no storage local ao estado em memória.
   * @param {Record<string, { oldValue?: unknown, newValue?: unknown }>} changes Mapa de alterações.
   * @returns {void}
   */
  function applyStorageChanges(changes) {
    if (!changes || typeof changes !== "object") return;

    if (changes.masterEnabled) window.RiftStreamContentState.setMaster(changes.masterEnabled.newValue === true);
    if (changes.advanced) state.options = {tier:3, ...changes.advanced.newValue};
    if (changes.debug) {
      state.debug = Boolean(changes.debug.newValue);
      syncDebugToPage(state.debug);
      logInfo(`DEBUG alterado pelo popup para: ${state.debug}`);
    }

    if (changes.autoFuse) {
      state.autoFuse = Boolean(changes.autoFuse.newValue);
      logInfo(`Fusão automática de itens alterada para: ${state.autoFuse}`);
    }

    if (changes.fuseSlotsEnabled) state.fuseSlotsEnabled = { ...DEFAULT_SLOTS, ...(changes.fuseSlotsEnabled.newValue || {}) };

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

    }

    // Cada estágio atualiza exclusivamente suas próprias preferências.
    for (const stage of Object.values(HIGH_GEM_STAGES)) {
      if (changes[stage.enabled]) state[stage.enabled] = Boolean(changes[stage.enabled].newValue);
      if (changes[stage.scroll]) state[stage.scroll] = Boolean(changes[stage.scroll].newValue);
      if (changes[stage.filter]) {
        state[stage.filter] = resolveHighGemSettings({ [stage.filter]: changes[stage.filter].newValue })[stage.filter];
      }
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

    }

    if (changes.statsEnabled) {
      state.statsEnabled = { ...DEFAULT_STATS, ...(changes.statsEnabled.newValue || {}) };
      logInfo("Atributos habilitados para level up atualizados:", state.statsEnabled);

    }

    if (changes.autoMissions) {
      state.autoMissions = Boolean(changes.autoMissions.newValue);
      logInfo(`Resgate automático de missões alterado para: ${state.autoMissions}`);
      if (state.masterEnabled && state.autoMissions) window.postMessage({ type: "RIFTSTREAM_POLL_MISSIONS" }, window.location.origin);
    }
    applyBackgroundPollingState();
    if (changes.masterEnabled && state.masterEnabled && !window.RiftStreamHelpersCore.isPageUnfocusedOrHidden()) {
      if (state.autoMissions) window.postMessage({type:"RIFTSTREAM_POLL_MISSIONS"},window.location.origin);
      if (state.autoFuse || state.autoEnhance || state.autoGemCombine || state.autoSupremeGems ||
          state.autoPrismaticGems || state.autoStatLevelUp || state.options?.recycle || state.options?.autoAlchemyLevel)
        window.postMessage({type:"RIFTSTREAM_POLL_CHARACTER"},window.location.origin);
    }
    if (state.masterEnabled && state.lastCharacterSnapshot) void window.RiftStreamContentMain?.runCharacterCycle();
  }

  /**
   * Carrega as preferências salvas no storage local e assina alterações reativas.
   * @param {function(boolean): void} onReady Callback executado após aplicar o estado inicial.
   * @returns {void}
   */
  function initStorageSync(onReady) {
    const defaults = {
      masterEnabled: false,
      advanced: {},
      autoFuse: false,
      fuseSlotsEnabled: DEFAULT_SLOTS,
      maxFuseRarity: DEFAULT_MAX_FUSE_RARITY,
      useLuckScroll: false,
      minScrollRarity: MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
      allowAnyScrollEverywhere: false,
      itemScrollMap: DEFAULT_ITEM_SCROLL_MAP,
      gemScrollMap: DEFAULT_GEM_SCROLL_MAP,
      autoGemCombine: false,
      ...HIGH_GEM_STORAGE_DEFAULTS,
      autoEnhance: false,
      enhanceSlotsEnabled: DEFAULT_SLOTS,
      maxDonorRarity: 1,
      autoStatLevelUp: false,
      statsEnabled: DEFAULT_STATS,
      autoMissions: false,
      debug: false
    };

    const storageArea = getLocalStorageArea();
    if (!storageArea) {
      logError("API de storage local indisponível neste contexto.");
      if (typeof onReady === "function") onReady(state.debug);
      applyBackgroundPollingState();
      return;
    }

    readStorageLocal(storageArea, defaults)
      .then((stored) => {
        state.masterEnabled = stored.masterEnabled === true;
        state.options = {tier:3,...stored.advanced};
        state.autoFuse = Boolean(stored.autoFuse);
        state.fuseSlotsEnabled = { ...DEFAULT_SLOTS, ...(stored.fuseSlotsEnabled || {}) };
        state.maxFuseRarity = clampRarity(stored.maxFuseRarity, DEFAULT_MAX_FUSE_RARITY);
        state.useLuckScroll = Boolean(stored.useLuckScroll);
        const parsedScrollRarity = Number(stored.minScrollRarity);
        state.minScrollRarity = Number.isNaN(parsedScrollRarity)
          ? MIN_ELIGIBLE_ITEM_SCROLL_RARITY
          : Math.max(
              MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
              clampRarity(parsedScrollRarity, MIN_ELIGIBLE_ITEM_SCROLL_RARITY)
            );
        state.allowAnyScrollEverywhere = Boolean(stored.allowAnyScrollEverywhere);
        state.itemScrollMap = { ...DEFAULT_ITEM_SCROLL_MAP, ...(stored.itemScrollMap || {}) };
        state.gemScrollMap = { ...DEFAULT_GEM_SCROLL_MAP, ...(stored.gemScrollMap || {}) };
        state.autoGemCombine = Boolean(stored.autoGemCombine);
        Object.assign(state, resolveHighGemSettings(stored));
        state.autoEnhance = Boolean(stored.autoEnhance);
        state.enhanceSlotsEnabled = { ...DEFAULT_SLOTS, ...(stored.enhanceSlotsEnabled || {}) };
        state.maxConsumedRarity = clampRarity(stored.maxDonorRarity, 1);
        state.autoStatLevelUp = Boolean(stored.autoStatLevelUp);
        state.statsEnabled = { ...DEFAULT_STATS, ...(stored.statsEnabled || {}) };
        state.autoMissions = Boolean(stored.autoMissions);
        state.debug = Boolean(stored.debug);

        if (typeof onReady === "function") onReady(state.debug);
        applyBackgroundPollingState();
      })
      .catch((err) => {
        logError("Falha ao ler preferências do storage local:", err);
        if (typeof onReady === "function") onReady(state.debug);
        applyBackgroundPollingState();
      });

    const onChangedEvent = getStorageOnChangedEvent();
    if (onChangedEvent && typeof onChangedEvent.addListener === "function") {
      onChangedEvent.addListener((changes, areaName) => {
        if (areaName !== "local" || Object.keys(changes).every(k=>k==="riftUpdates" || k==="riftVersion")) return;
        applyStorageChanges(changes);
      });
    }
  }

  /**
   * Persiste somente a flag de missões e interrompe o polling imediatamente.
   * @returns {Promise<void>}
   */
  async function disableMissions() {
    state.autoMissions = false;
    applyBackgroundPollingState();
    const storage = getLocalStorageArea();
    if (!storage) return;
    if (typeof browser !== "undefined" && storage === browser.storage.local) {
      await storage.set({ autoMissions: false });
    } else {
      await new Promise((resolve, reject) => storage.set({ autoMissions: false }, () => {
        const error = chrome.runtime.lastError;
        if (error) reject(error); else resolve();
      }));
    }
  }

  window.RiftStreamContentStorage = {
    disableMissions,
    initStorageSync
  };
})();