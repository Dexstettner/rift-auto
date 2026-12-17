/**
 * @fileoverview Carga inicial e sincronização reativa das configurações via WebExtension storage (`browser.storage.local` / `chrome.storage.local`).
 * @module RiftStreamContentStorage
 */
(() => {
  const { DEFAULT_SETTINGS } = window.RiftStreamConstants;
  const { normalizeSettings } = window.RiftStreamHelpersCore;
  const storage = window.RiftStreamStorage;
  const { state, logInfo, logError } = window.RiftStreamContentState;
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
   * Aplica as mudanças detectadas no storage local ao estado em memória.
   * @param {Record<string, { oldValue?: unknown, newValue?: unknown }>} changes Mapa de alterações.
   * @returns {void}
   */
  function applyStorageChanges(changes) {
    if (!changes || typeof changes !== "object") return;

    const keys = Object.keys(changes).filter((key) => Object.hasOwn(DEFAULT_SETTINGS, key));
    if (!keys.length && !changes.advanced && !changes.masterEnabled) return;
    const patch = Object.fromEntries(keys.map((key) => [key, changes[key].newValue]));
    const normalized = normalizeSettings(patch);
    for (const key of keys) state[key] = normalized[key];
    if (changes.advanced) state.options = { tier: 3, ...changes.advanced.newValue };
    if (changes.masterEnabled)
      window.RiftStreamContentState.setMaster(changes.masterEnabled.newValue === true);
    if (changes.debug) syncDebugToPage(state.debug);
    if (keys.length) logInfo("Preferências atualizadas:", keys);
    if (!changes.masterEnabled && changes.autoMissions && state.masterEnabled && state.autoMissions) {
      window.postMessage({ type: "RIFTSTREAM_POLL_MISSIONS" }, window.location.origin);
    }
    applyBackgroundPollingState();
    if (
      changes.masterEnabled &&
      state.masterEnabled &&
      !window.RiftStreamHelpersCore.isPageUnfocusedOrHidden()
    ) {
      if (state.autoMissions)
        window.postMessage({ type: "RIFTSTREAM_POLL_MISSIONS" }, window.location.origin);
      if (
        state.autoFuse ||
        state.autoEnhance ||
        state.autoGemCombine ||
        state.autoSupremeGems ||
        state.autoPrismaticGems ||
        state.autoStatLevelUp ||
        state.options?.recycle ||
        state.options?.autoAlchemyLevel
      )
        window.postMessage({ type: "RIFTSTREAM_POLL_CHARACTER" }, window.location.origin);
    }
    if (state.masterEnabled && state.lastCharacterSnapshot)
      void window.RiftStreamContentMain?.runCharacterCycle();
  }

  /**
   * Carrega as preferências salvas no storage local e assina alterações reativas.
   * @returns {Promise<void>} Conclui após sincronizar a configuração inicial.
   */
  function initStorageSync() {
    const defaults = { ...DEFAULT_SETTINGS, masterEnabled: false, advanced: {} };
    const pending = {};
    let loading = true;
    storage.onChanged((changes) => {
      if (loading) {
        for (const key of Object.keys(changes)) {
          if (Object.hasOwn(defaults, key)) pending[key] = changes[key].newValue;
        }
      } else applyStorageChanges(changes);
    });
    return storage
      .get(defaults)
      .catch((error) => {
        logError("Falha ao ler preferências locais:", error);
        return defaults;
      })
      .then((stored) => {
        const current = { ...stored, ...pending };
        Object.assign(state, normalizeSettings(current));
        state.masterEnabled = current.masterEnabled === true;
        state.options = { tier: 3, ...current.advanced };
        loading = false;
        syncDebugToPage(state.debug);
        applyBackgroundPollingState();
      });
  }

  /**
   * Persiste somente a flag de missões e interrompe o polling imediatamente.
   * @returns {Promise<void>}
   */
  async function disableMissions() {
    state.autoMissions = false;
    applyBackgroundPollingState();
    await storage.set({ autoMissions: false });
  }

  window.RiftStreamContentStorage = {
    disableMissions,
    initStorageSync
  };
})();
