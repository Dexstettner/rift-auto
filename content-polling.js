/**
 * @fileoverview Gerenciamento de polling em segundo plano (character e missões) quando a aba está inativa/sem foco.
 * @module RiftStreamContentPolling
 */
(() => {
  const {
    BACKGROUND_POLL_INTERVAL_MS,
    MISSIONS_BACKGROUND_POLL_INTERVAL_MS,
    FOCUS_DEBOUNCE_MS
  } = window.RiftStreamConstants;
  const { isPageUnfocusedOrHidden } = window.RiftStreamHelpersCore;
  const { state, logInfo } = window.RiftStreamContentState;

  let backgroundPollTimer = null;
  let missionsBackgroundPollTimer = null;
  let focusDebounceTimer = null;

  /**
   * Solicita ao `page-hook.js` um GET imediato em `/api/me/character`.
   * @returns {void}
   */
  function triggerBackgroundCharacterPoll() {
    if (state.isReloadingOn401) return;
    window.postMessage({ type: "RIFTSTREAM_POLL_CHARACTER" }, "*");
  }

  /**
   * Solicita ao `page-hook.js` um GET imediato em `/api/missions`.
   * @returns {void}
   */
  function triggerBackgroundMissionsPoll() {
    if (state.isReloadingOn401) return;
    window.postMessage({ type: "RIFTSTREAM_POLL_MISSIONS" }, "*");
  }

  /**
   * Interrompe o temporizador de polling de personagem.
   * @returns {void}
   */
  function stopBackgroundPolling() {
    if (backgroundPollTimer) {
      clearInterval(backgroundPollTimer);
      backgroundPollTimer = null;
      logInfo("Página ativa/focada novamente: encerrando poll de character em segundo plano.");
    }
  }

  /**
   * Interrompe o temporizador de polling de missões.
   * @returns {void}
   */
  function stopMissionsBackgroundPolling() {
    if (missionsBackgroundPollTimer) {
      clearInterval(missionsBackgroundPollTimer);
      missionsBackgroundPollTimer = null;
      logInfo("Encerrando poll de missões (10m) em segundo plano.");
    }
  }

  /**
   * Inicia ou encerra os timers de polling conforme visibilidade/foco da aba e configuração `autoMissions`.
   * @returns {void}
   */
  function applyBackgroundPollingState() {
    if (state.isReloadingOn401) return;
    const shouldPoll = isPageUnfocusedOrHidden();
    if (shouldPoll) {
      if (!backgroundPollTimer) {
        logInfo("Página inativa/minimizada/sem foco: iniciando poll de 20s em /api/me/character.");
        triggerBackgroundCharacterPoll();
        backgroundPollTimer = setInterval(() => {
          if (state.isReloadingOn401) return;
          if (isPageUnfocusedOrHidden()) {
            logInfo("Poll em segundo plano (20s): disparando GET /api/me/character.");
            triggerBackgroundCharacterPoll();
          } else {
            stopBackgroundPolling();
          }
        }, BACKGROUND_POLL_INTERVAL_MS);
      }

      if (state.autoMissions && !missionsBackgroundPollTimer) {
        logInfo("Página inativa/sem foco com missões ativas: iniciando poll de 10m em /api/missions.");
        triggerBackgroundMissionsPoll();
        missionsBackgroundPollTimer = setInterval(() => {
          if (state.isReloadingOn401) return;
          if (isPageUnfocusedOrHidden() && state.autoMissions) {
            logInfo("Poll em segundo plano (10m): disparando GET /api/missions.");
            triggerBackgroundMissionsPoll();
          } else {
            stopMissionsBackgroundPolling();
          }
        }, MISSIONS_BACKGROUND_POLL_INTERVAL_MS);
      }
    } else {
      stopBackgroundPolling();
      stopMissionsBackgroundPolling();
    }
  }

  /**
   * Agenda com debounce a reavaliação do estado de foco/visibilidade da aba.
   * @returns {void}
   */
  function evaluateBackgroundPolling() {
    if (focusDebounceTimer) clearTimeout(focusDebounceTimer);
    focusDebounceTimer = setTimeout(() => {
      focusDebounceTimer = null;
      applyBackgroundPollingState();
    }, FOCUS_DEBOUNCE_MS);
  }

  document.addEventListener("visibilitychange", evaluateBackgroundPolling);
  window.addEventListener("blur", evaluateBackgroundPolling);
  window.addEventListener("focus", evaluateBackgroundPolling);
  setTimeout(applyBackgroundPollingState, 1500);

  window.RiftStreamContentPolling = {
    applyBackgroundPollingState,
    evaluateBackgroundPolling
  };
})();
