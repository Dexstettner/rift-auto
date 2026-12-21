/** @fileoverview Agenda leituras conforme visibilidade, foco e ciclo de vida da aba. */
import { energy } from "../shared/modules/energy.js";
import { timing } from "../shared/modules/policy.js";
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
    if (job === character && enabled && !immediate && job.next && job.next <= now) {
      const delay = Math.max(0, now - job.next);
      state.energyDelays = [...(state.energyDelays ?? []).slice(-4), delay];
    }
    if (immediate || (enabled && !(job.next > now))) {
      const freshUntil = job === character && state.lastCharacterSnapshot ? state.lastUpdate + job.period : 0;
      if (freshUntil > now) {
        job.next = freshUntil;
        window.RiftStreamContentMain?.avoided?.("POLL_CHARACTER");
      } else {
        logInfo(
          "Verificando atualização",
          job.kind,
          document.hidden ? "oculta" : isPageUnfocusedOrHidden() ? "sem foco" : "focada"
        );
        polls.request(job.kind, job.next && !immediate ? Math.max(0, now - job.next) : undefined);
        const quiet =
          job === character &&
          state.lastCharacterSnapshot &&
          state.options?.monitor &&
          ![
            state.autoFuse,
            state.autoEnhance,
            state.autoGemCombine,
            state.autoSupremeGems,
            state.autoPrismaticGems,
            state.autoStatLevelUp,
            state.options.recycle,
            state.options.autoCraft,
            state.options.autoAlchemyLevel
          ].some(Boolean);
        job.next = now + (quiet ? timing.quiet : job.period);
      }
    }
    if (enabled)
      job.timer = setTimeout(() => applyBackgroundPollingState(), Math.min(job.next - now, 2147483647));
  }

  /** @param {object} [changes] Preferências alteradas pelo usuário. */
  function applyBackgroundPollingState(changes = {}) {
    const period = state.energy ? energy(state.energy).character : BACKGROUND_POLL_INTERVAL_MS;
    if (period !== character.period) {
      character.period = period;
      character.next = state.lastUpdate ? Math.max(Date.now(), state.lastUpdate + period) : 0;
      state.energyDelays = [];
    }
    const active = !state.observer && state.masterEnabled && !state.sessionExpired;
    const enabled = active && !frozen;
    const background = enabled && document.hidden;
    const need = polls.usesCharacter();
    if (Object.keys(changes).length && need)
      character.next = Math.min(character.next || 0, Date.now() + character.period);
    if (!active || !need) character.next = 0;
    if (!active || state.switching) missions.next = 0;
    schedule(character, enabled && need, enabled && need && !!changes.masterEnabled);
    // A página visível já consulta /missions. Na aba oculta, respeita o reset do servidor.
    if (state.missionsResumeAt > Date.now()) {
      missions.next = state.missionsResumeAt;
      polls.cancel("MISSIONS");
      clearTimeout(missions.timer);
      if (enabled)
        missions.timer = setTimeout(
          () => applyBackgroundPollingState(),
          Math.min(missions.next - Date.now(), 2147483647)
        );
      return;
    } else if (state.missionsResumeAt) {
      state.missionsResumeAt = 0;
      missions.next = 0;
      window.RiftControl?.publish();
    }
    schedule(missions, background && !state.switching, false);
  }

  /** Agrupa eventos simultâneos de foco, visibilidade e retorno à página. */
  function evaluateBackgroundPolling() {
    if (frozen) return;
    clearTimeout(debounce);
    debounce = setTimeout(() => applyBackgroundPollingState(), FOCUS_DEBOUNCE_MS);
  }
  /** Só o retorno efetivo do documento permite retomar as consultas. */
  function resume() {
    frozen = false;
    evaluateBackgroundPolling();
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
  document.addEventListener("resume", resume);
  window.addEventListener("pageshow", resume);
  document.addEventListener("visibilitychange", evaluateBackgroundPolling);
  for (const event of ["blur", "focus"]) window.addEventListener(event, evaluateBackgroundPolling);
  window.RiftStreamContentPolling = { applyBackgroundPollingState };
})();
