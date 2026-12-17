/**
 * @fileoverview Gerenciamento de polling em segundo plano (character e missões) quando a aba está inativa/sem foco.
 * @module RiftStreamContentPolling
 */
(() => {
  const { BACKGROUND_POLL_INTERVAL_MS, MISSIONS_BACKGROUND_POLL_INTERVAL_MS, FOCUS_DEBOUNCE_MS } =
    window.RiftStreamConstants;
  const { isPageUnfocusedOrHidden } = window.RiftStreamHelpersCore;
  const { state, logInfo } = window.RiftStreamContentState;

  let backgroundPollTimer = null;
  let missionsBackgroundPollTimer = null;
  let focusDebounceTimer = null;
  let characterPollInFlight = false;
  let missionsPollInFlight = false;
  let characterPollWatchdog = null;
  let missionsPollWatchdog = null;
  let characterFailureCount = 0;
  let missionsFailureCount = 0;
  let characterNextAllowedAt = 0;
  let missionsNextAllowedAt = 0;

  function backoffDelay(failures) {
    return Math.min(5 * 60 * 1000, 5000 * 2 ** Math.min(failures, 6));
  }

  /**
   * Solicita ao `page-hook.js` um GET imediato em `/api/me/character`.
   * @returns {void}
   */
  function triggerBackgroundCharacterPoll() {
    if (!state.masterEnabled) return;
    if (state.lastCharacterSnapshot && Date.now() - state.lastUpdate < BACKGROUND_POLL_INTERVAL_MS) return;
    if (
      state.sessionExpired ||
      state.switching ||
      characterPollInFlight ||
      Date.now() < characterNextAllowedAt
    )
      return;
    characterPollInFlight = true;
    window.postMessage({ type: "RIFTSTREAM_POLL_CHARACTER" }, window.location.origin);
    // The page hook emits a completion/error event; a watchdog prevents a stuck flag.
    if (characterPollWatchdog) clearTimeout(characterPollWatchdog);
    characterPollWatchdog = setTimeout(() => {
      characterPollInFlight = false;
      characterPollWatchdog = null;
    }, 15000);
  }

  /**
   * Solicita ao `page-hook.js` um GET imediato em `/api/missions`.
   * @returns {void}
   */
  function triggerBackgroundMissionsPoll() {
    if (
      !state.masterEnabled ||
      !state.autoMissions ||
      state.sessionExpired ||
      state.switching ||
      missionsPollInFlight ||
      Date.now() < missionsNextAllowedAt
    )
      return;
    missionsPollInFlight = true;
    window.postMessage({ type: "RIFTSTREAM_POLL_MISSIONS" }, window.location.origin);
    if (missionsPollWatchdog) clearTimeout(missionsPollWatchdog);
    missionsPollWatchdog = setTimeout(() => {
      missionsPollInFlight = false;
      missionsPollWatchdog = null;
    }, 15000);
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
    if (!state.masterEnabled || state.sessionExpired) {
      stopBackgroundPolling();
      stopMissionsBackgroundPolling();
      return;
    }
    const shouldPoll = isPageUnfocusedOrHidden();
    const characterEnabled =
      state.options?.recycle ||
      state.options?.autoAlchemyLevel ||
      state.autoFuse ||
      state.autoEnhance ||
      state.autoGemCombine ||
      state.autoSupremeGems ||
      state.autoPrismaticGems ||
      state.autoStatLevelUp;
    if (!state.autoMissions) stopMissionsBackgroundPolling();
    if (!characterEnabled) stopBackgroundPolling();
    if (shouldPoll) {
      if (characterEnabled && !backgroundPollTimer) {
        logInfo("Página inativa/minimizada/sem foco: iniciando poll de 20s em /api/me/character.");
        triggerBackgroundCharacterPoll();
        backgroundPollTimer = setInterval(() => {
          if (state.sessionExpired) return;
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
          if (state.sessionExpired) return;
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

  function observePollResult(event) {
    if (event.source !== window || event.origin !== window.location.origin || !event.data) return;
    const msg = event.data;
    if (msg.type === "RIFTSTREAM_CHARACTER_FETCHED" && msg.source === "poll") {
      characterPollInFlight = false;
      if (characterPollWatchdog) clearTimeout(characterPollWatchdog);
      characterPollWatchdog = null;
      characterFailureCount = 0;
      characterNextAllowedAt = 0;
    } else if (msg.type === "RIFTSTREAM_CHARACTER_FETCH_ERROR" && msg.source === "poll") {
      characterPollInFlight = false;
      if (characterPollWatchdog) clearTimeout(characterPollWatchdog);
      characterPollWatchdog = null;
      characterFailureCount += 1;
      characterNextAllowedAt = Date.now() + backoffDelay(characterFailureCount);
    } else if (msg.type === "RIFTSTREAM_MISSIONS_FETCHED" && msg.source === "poll") {
      missionsPollInFlight = false;
      if (missionsPollWatchdog) clearTimeout(missionsPollWatchdog);
      missionsPollWatchdog = null;
      missionsFailureCount = 0;
      missionsNextAllowedAt = 0;
    } else if (msg.type === "RIFTSTREAM_MISSIONS_FETCH_RESULT" && msg.source === "poll") {
      missionsPollInFlight = false;
      if (missionsPollWatchdog) clearTimeout(missionsPollWatchdog);
      missionsPollWatchdog = null;
      if (msg.ok) {
        missionsFailureCount = 0;
        missionsNextAllowedAt = 0;
      } else {
        missionsFailureCount += 1;
        missionsNextAllowedAt = Date.now() + backoffDelay(missionsFailureCount);
      }
    }
  }
  window.addEventListener("message", observePollResult);
  // Atualiza por HTTP quando o jogo não trouxer um personagem recente.
  setInterval(() => {
    if (
      !isPageUnfocusedOrHidden() &&
      (state.options?.recycle ||
        state.options?.autoAlchemyLevel ||
        state.autoFuse ||
        state.autoEnhance ||
        state.autoGemCombine ||
        state.autoSupremeGems ||
        state.autoPrismaticGems ||
        state.autoStatLevelUp)
    )
      triggerBackgroundCharacterPoll();
  }, BACKGROUND_POLL_INTERVAL_MS);

  document.addEventListener("visibilitychange", evaluateBackgroundPolling);
  document.addEventListener("resume", evaluateBackgroundPolling);
  window.addEventListener("pageshow", evaluateBackgroundPolling);
  window.addEventListener("blur", evaluateBackgroundPolling);
  window.addEventListener("focus", evaluateBackgroundPolling);
  setTimeout(applyBackgroundPollingState, 1500);

  window.RiftStreamContentPolling = {
    applyBackgroundPollingState,
    evaluateBackgroundPolling
  };
})();
