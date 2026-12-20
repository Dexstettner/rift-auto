import { logText } from "../shared/modules/log-text.js";
/** @fileoverview Estado da aba e composição dos módulos de automação. */
(() => {
  const state = {
    masterEnabled: false,
    ...window.RiftStreamHelpersCore.normalizeSettings(),
    statRoundRobinIndex: 0,
    enhanceRoundRobinIndex: 0,
    supremeGemRoundRobinIndex: 0,
    prismaticGemRoundRobinIndex: 0,
    characterEpoch: 0,
    sessionExpired: false,
    switching: false,
    snapshotSeq: -1,
    missionsResumeAt: 0,
    missionResetAt: 0,
    missionReceipts: null,
    snapshotRevision: undefined,
    lastCharacterSnapshot: null
  };

  const locks = {
    isForging: false,
    isUpgradingStats: false,
    isCombiningGems: false,
    isCombiningHighGems: false,
    isEnhancingItems: false,
    isClaimingMissions: false
  };

  /**
   * Registra log informativo no console quando o modo `debug` está ativo.
   * @param {...unknown} args Argumentos do log.
   * @returns {void}
   */
  function logInfo(...args) {
    if (state.debug) {
      console.log("[RiftStream Bot]", logText(args));
      window.RiftDebugLog?.append("Bot", "info", args);
    }
  }

  /**
   * Registra log de erro no console quando o modo `debug` está ativo.
   * @param {...unknown} args Argumentos do erro.
   * @returns {void}
   */
  function logError(...args) {
    if (state.debug) {
      console.error("[RiftStream Bot]", logText(args));
      window.RiftDebugLog?.append("Bot", "error", args);
    }
  }

  const polls = window.createPollManager(state);
  const session = window.createCharacterSession({
    polls,
    state,
    logInfo,
    logError,
    cancel(reason) {
      polls.cancel();
      inventory.clearAllTrackingState();
      requests.cancelPendingWaits(reason);
    }
  });
  const inventory = window.createInventoryTracker({
    polls,
    state,
    isEpochCurrent: session.isEpochCurrent,
    logError
  });
  const requests = window.createRequestManager({ state, session, inventory, logError });
  const {
    isItemUnavailable,
    markItemsInflight,
    releaseItemsInflight,
    markItemsConsumed,
    acceptSnapshot,
    invalidateSnapshot
  } = inventory;

  /** Interface compartilhada pelos ciclos de automação. */
  const botCtx = {
    getState: () => state,
    setState: (patch = {}) => Object.assign(state, patch),
    logInfo,
    logError,
    isEpochCurrent: session.isEpochCurrent,
    isItemUnavailable,
    markItemsInflight,
    releaseItemsInflight,
    markItemsConsumed,
    checkUnauthorizedResult: session.checkUnauthorizedResult,
    postAndWait: requests.postAndWait,
    acceptSnapshot,
    invalidateSnapshot
  };

  window.RiftStreamContentState = {
    polls,
    state,
    locks,
    botCtx,
    logInfo,
    logError,
    ...session,
    acceptSnapshot,
    invalidateSnapshot,
    queueStatus: requests.queueStatus,
    resolvePendingMessage: requests.resolvePendingMessage
  };
})();
