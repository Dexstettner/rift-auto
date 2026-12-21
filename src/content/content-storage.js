/** @fileoverview Carga inicial e sincronização reativa das configurações via WebExtension storage (`browser.storage.local` / `chrome.storage.local`). */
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
    window.postMessage({ type: "RIFTSTREAM_SET_DEBUG", debug: Boolean(enabled) }, window.location.origin);
  }

  /**
   * Aplica as mudanças detectadas no storage local ao estado em memória.
   * @param {Record<string, { oldValue?: unknown, newValue?: unknown }>} changes Mapa de alterações.
   * @returns {void}
   */
  function applyStorageChanges(changes) {
    if (!changes || typeof changes !== "object") return;

    if (changes.riftAutoDuels) window.RiftDuels?.changed?.(changes);
    if (changes.riftEnergy) {
      state.energy = changes.riftEnergy.newValue;
      window.RiftExecutor?.configureWatch?.();
    }
    if (changes.riftPresetChange) window.RiftWorkshop?.presetChange(changes.riftPresetChange.newValue);
    if (changes.riftRateUntil) window.RiftRecovery?.restore(changes.riftRateUntil.newValue);
    if (changes.riftHandoff) window.RiftExecutor?.handoff(changes.riftHandoff.newValue);
    if (changes.riftGoals) state.achievements = changes.riftGoals.newValue || {};
    if (changes.riftPrefRevision) state.prefRevision = changes.riftPrefRevision.newValue;
    if (changes.riftForgeStreaks) state.forgeStreaks = changes.riftForgeStreaks.newValue ?? {};
    if (changes.riftLedger) state.ledger = changes.riftLedger.newValue;
    if (changes.riftTemporary) {
      state.temporary = changes.riftTemporary.newValue;
      state.profilePending = false;
      state.options = { ...state.options };
      window.RiftWorkshop?.reset();
    }
    if (changes.riftProfiles) state.profileBook = changes.riftProfiles.newValue;
    const keys = Object.keys(changes).filter((key) => Object.hasOwn(DEFAULT_SETTINGS, key));
    if (
      !changes.riftEnergy &&
      !changes.riftTemporary &&
      !changes.riftProfiles &&
      !keys.length &&
      !changes.advanced &&
      !changes.masterEnabled
    )
      return;
    const patch = Object.fromEntries(keys.map((key) => [key, changes[key].newValue]));
    const normalized = normalizeSettings(patch);
    for (const key of keys) state[key] = normalized[key];
    if (changes.advanced) {
      state.options = { tier: 3, ...changes.advanced.newValue };
      window.RiftDiagnostics?.reconcile();
    }
    if (changes.masterEnabled)
      window.RiftStreamContentState.setMaster(changes.masterEnabled.newValue === true);
    if (changes.masterEnabled) window.RiftExecutor?.sync();
    if (changes.debug) syncDebugToPage(state.debug);
    if (keys.length) logInfo("Preferências atualizadas:", keys);
    if (changes.riftProfiles || changes.riftTemporary) window.RiftClassProfile?.evaluate();
    if (
      !changes.riftEnergy &&
      !keys.length &&
      !changes.advanced &&
      !changes.masterEnabled &&
      !state.profileBook?.items?.some((item) => item.cls) &&
      !changes.riftProfiles?.oldValue?.items?.some((item) => item.cls)
    )
      return;
    applyBackgroundPollingState(changes);
    if (
      changes.riftEnergy &&
      !keys.length &&
      !changes.masterEnabled &&
      !changes.riftTemporary &&
      !changes.riftProfiles &&
      !changes.advanced
    )
      return;
    window.RiftControl?.publish();
    if (state.masterEnabled && state.lastCharacterSnapshot)
      void window.RiftStreamContentMain?.runCharacterCycle();
  }

  /**
   * Carrega as preferências salvas no storage local e assina alterações reativas.
   * @returns {Promise<void>} Conclui após sincronizar a configuração inicial.
   */
  function initStorageSync() {
    const defaults = {
      ...DEFAULT_SETTINGS,
      masterEnabled: false,
      advanced: {},
      riftHandoff: null,
      riftProfiles: null,
      riftTemporary: null,
      riftEnergy: null,
      riftGoals: {},
      riftPrefRevision: 0,
      riftForgeStreaks: {},
      riftLedger: { hours: [] },
      riftRateUntil: 0
    };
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
        state.achievements = current.riftGoals;
        state.prefRevision = current.riftPrefRevision;
        state.forgeStreaks = current.riftForgeStreaks;
        state.ledger = current.riftLedger;
        state.profileBook = current.riftProfiles;
        state.temporary = current.riftTemporary;
        state.energy = current.riftEnergy;
        state.options = { tier: 3, ...current.advanced };
        window.RiftRecovery?.restore(current.riftRateUntil);
        window.RiftExecutor?.handoff(current.riftHandoff);
        loading = false;
        syncDebugToPage(state.debug);
        applyBackgroundPollingState();
        window.RiftControl?.publish();
      });
  }

  window.RiftStreamContentStorage = { initStorageSync };
})();
