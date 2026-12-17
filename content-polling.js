/** @fileoverview Agenda leituras conforme visibilidade, foco e ciclo de vida da aba. */
(() => {
  const { BACKGROUND_POLL_INTERVAL_MS, MISSIONS_BACKGROUND_POLL_INTERVAL_MS, FOCUS_DEBOUNCE_MS } =
    window.RiftStreamConstants;
  const { isPageUnfocusedOrHidden } = window.RiftStreamHelpersCore;
  const { state, polls, logInfo } = window.RiftStreamContentState;
  let frozen = false,
    debounce;
  const character = { period: BACKGROUND_POLL_INTERVAL_MS, kind: "CHARACTER" };
  const missions = { period: MISSIONS_BACKGROUND_POLL_INTERVAL_MS, kind: "MISSIONS" };

  /** Mantém um único prazo por recurso. Uma retomada atrasada não acumula ciclos.
   * @param {object} job Recurso, período e temporizador.
   * @param {boolean} enabled Permite leituras periódicas.
   * @param {boolean} immediate Consulta também ao habilitar manualmente.
   */
  function schedule(job, enabled, immediate) {
    clearTimeout(job.timer);
    const now = Date.now();
    if (immediate || (enabled && !(job.next > now))) {
      const freshUntil = job === character && state.lastCharacterSnapshot ? state.lastUpdate + job.period : 0;
      if (freshUntil > now) job.next = freshUntil;
      else {
        logInfo(
          "Verificando atualização",
          job.kind,
          document.hidden ? "oculta" : isPageUnfocusedOrHidden() ? "sem foco" : "focada"
        );
        polls.request(job.kind, job.next && !immediate ? Math.max(0, now - job.next) : undefined);
        job.next = now + job.period;
      }
    }
    if (enabled) job.timer = setTimeout(() => applyBackgroundPollingState(), job.next - now);
  }

  /** @param {object} [changes] Preferências alteradas pelo usuário. */
  function applyBackgroundPollingState(changes = {}) {
    const active = state.masterEnabled && !state.sessionExpired;
    const enabled = active && !frozen;
    const background = enabled && isPageUnfocusedOrHidden();
    const need = polls.usesCharacter();
    if (!active || !need) character.next = 0;
    if (!active || !state.autoMissions) missions.next = 0;
    if (!state.autoMissions) polls.cancel("MISSIONS");
    schedule(character, enabled && need, enabled && need && !!changes.masterEnabled);
    schedule(
      missions,
      background && state.autoMissions,
      enabled && state.autoMissions && !!(changes.masterEnabled || changes.autoMissions)
    );
  }

  /** Agrupa eventos simultâneos de foco, visibilidade e retorno à página. */
  function evaluateBackgroundPolling() {
    frozen = false;
    clearTimeout(debounce);
    debounce = setTimeout(() => applyBackgroundPollingState(), FOCUS_DEBOUNCE_MS);
  }
  /** Suspende os agendamentos sem apagar a sessão ou repetir escritas. */
  function suspend() {
    frozen = true;
    clearTimeout(debounce);
    clearTimeout(character.timer);
    clearTimeout(missions.timer);
  }
  document.addEventListener("freeze", suspend);
  window.addEventListener("pagehide", suspend);
  for (const event of ["visibilitychange", "resume"])
    document.addEventListener(event, evaluateBackgroundPolling);
  for (const event of ["pageshow", "blur", "focus"])
    window.addEventListener(event, evaluateBackgroundPolling);
  window.RiftStreamContentPolling = { applyBackgroundPollingState, evaluateBackgroundPolling };
})();
