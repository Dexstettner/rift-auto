/** @fileoverview Ciclo de vida do personagem, troca, pausa e expiração da sessão. */
/**
 * @param {object} deps Estado compartilhado, logs e rotina de cancelamento da fila e do inventário.
 * @returns {object} Transições permitidas e verificação da sessão ativa.
 */
window.createCharacterSession = function createCharacterSession({ state, polls, logInfo, logError, cancel }) {
  let switchTimer = null;

  /** @param {string} reason Motivo da interrupção para quem aguarda uma resposta. */
  function reset(reason) {
    clearTimeout(switchTimer);
    switchTimer = null;
    state.lastCharacterSnapshot = null;
    state.forgePreview = null;
    state.profilePending = false;
    state.snapshotRevision = undefined;
    state.lastUpdate = 0;
    state.recoveryRequestedAt = 0;
    cancel(reason);
    window.RiftWorkshop?.reset();
    window.RiftPlan?.invalidate?.();
    window.RiftDuels?.reset();
    window.RiftPresenceTab?.reset();
    window.RiftControl?.publish();
  }

  /**
   * Trata respostas HTTP 401 invalidando a época atual e suspendendo a automação.
   * @returns {void}
   */
  function handleUnauthorized401() {
    if (state.sessionExpired) return;
    state.sessionExpired = true;
    window.RiftExecutor?.sync();
    state.missionResetAt = 0;
    state.characterEpoch++;
    state.switching = false;
    reset("Sessão expirada.");
    logError("Automação suspensa. Entre novamente e recarregue a aba.");
  }

  /**
   * Verifica se o resultado de uma requisição retornou status 401 e aciona o tratamento.
   * @param {Object} result Objeto de resposta retornado por `postAndWait`.
   * @returns {boolean} Verdadeiro se status for 401.
   */
  function checkUnauthorizedResult(result) {
    if (result && Number(result.status) === 401) {
      handleUnauthorized401();
      return true;
    }
    return false;
  }

  /**
   * Reinicia índices e cancela operações em andamento ao detectar troca de personagem (`/switch`).
   * @param {Object} [detail={}] Detalhes do evento de switch.
   * @returns {void}
   */
  function handleCharacterSwitchDetected(detail = {}) {
    if (state.sessionExpired) return;

    const nextEpoch = detail.epoch ?? state.characterEpoch + 1;
    if (!Number.isSafeInteger(nextEpoch) || nextEpoch <= state.characterEpoch) return;
    state.characterEpoch = nextEpoch;
    state.forgeIdentity = null;
    window.RiftDiagnostics?.reset();
    state.switching = true;
    state.snapshotSeq = -1;
    state.missionResetAt = 0;
    state.missionsResumeAt = 0;
    state.missionReceipts = null;
    window.RiftRecovery?.reset();
    window.RiftStreamContentPolling?.applyBackgroundPollingState();
    state.statRoundRobinIndex = 0;
    state.enhanceRoundRobinIndex = 0;
    state.supremeGemRoundRobinIndex = 0;
    state.prismaticGemRoundRobinIndex = 0;

    reset("Troca de personagem interrompeu as operações pendentes.");
    logInfo("Troca de personagem detectada.", nextEpoch);
  }

  /** @param {number} epoch Identificador da troca concluída. Solicita dados somente se faltarem. */
  function finishCharacterSwitch(epoch) {
    if (state.sessionExpired || !state.switching || epoch !== state.characterEpoch) return;
    state.switching = false;
    void window.RiftDuels?.sync?.();
    window.RiftStreamContentPolling?.applyBackgroundPollingState();
    switchTimer = setTimeout(() => {
      switchTimer = null;
      if (isEpochCurrent(epoch) && !state.lastCharacterSnapshot) polls.request("CHARACTER");
    }, 250);
  }

  /**
   * Confirma se uma época continua válida e a sessão permanece ativa.
   * @param {number} epoch Época a validar.
   * @returns {boolean} Verdadeiro se a época estiver ativa.
   */
  function isEpochCurrent(epoch) {
    return (
      !state.observer &&
      state.masterEnabled &&
      !state.sessionExpired &&
      !state.switching &&
      epoch === state.characterEpoch
    );
  }

  /** Suspende a fila sem apagar preferências. @param {boolean} enabled Estado geral. */
  function setMaster(enabled) {
    if (state.masterEnabled === enabled) return;
    state.masterEnabled = enabled;
    reset(enabled ? "Automação reiniciada." : "Automação pausada.");
  }

  return {
    resetExecution: reset,
    setMaster,
    handleUnauthorized401,
    checkUnauthorizedResult,
    handleCharacterSwitchDetected,
    finishCharacterSwitch,
    isEpochCurrent
  };
};
