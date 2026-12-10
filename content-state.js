/**
 * @fileoverview Gerenciamento central de estado em memória, rastreamento de itens inflight/consumidos, época e bridge `postAndWait`.
 * @module RiftStreamContentState
 */
(() => {
  const {
    DEFAULT_STATS,
    DEFAULT_SLOTS,
    DEFAULT_GEMS,
    MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
    DEFAULT_ITEM_SCROLL_MAP,
    DEFAULT_GEM_SCROLL_MAP,
    DEFAULT_MAX_FUSE_RARITY,
    INFLIGHT_TTL_MS
  } = window.RiftStreamConstants;

  const state = {
    debug: false,
    autoFuse: false,
    maxFuseRarity: DEFAULT_MAX_FUSE_RARITY,
    useLuckScroll: false,
    minScrollRarity: MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
    useHighGemLuckScroll: false,
    allowAnyScrollEverywhere: false,
    itemScrollMap: { ...DEFAULT_ITEM_SCROLL_MAP },
    gemScrollMap: { ...DEFAULT_GEM_SCROLL_MAP },
    autoGemCombine: false,
    autoHighTierGems: false,
    highGemsEnabled: { ...DEFAULT_GEMS },
    autoEnhance: false,
    enhanceSlotsEnabled: { ...DEFAULT_SLOTS },
    maxConsumedRarity: 1,
    autoStatLevelUp: false,
    statsEnabled: { ...DEFAULT_STATS },
    autoMissions: false,
    statRoundRobinIndex: 0,
    enhanceRoundRobinIndex: 0,
    highGemRoundRobinIndex: 0,
    characterEpoch: 0,
    isReloadingOn401: false,
    lastCharacterSnapshot: null
  };

  const locks = {
    isUpgradingStats: false,
    isCombiningGems: false,
    isCombiningHighGems: false,
    isEnhancingItems: false,
    isClaimingMissions: false
  };

  const inflightItemIds = new Set();
  const consumedItemIds = new Set();
  const inflightTimers = new Map();
  const pendingMessageResolvers = new Map();
  let operationQueue = Promise.resolve();
  let uncertainMutationPending = false;

  /** Serializa operações autenticadas para evitar concorrência sobre gold/inventário. */
  function enqueueOperation(task, epoch = state.characterEpoch) {
    const run = () => {
      if (!isEpochCurrent(epoch)) return Promise.resolve({ status: 0, ok: false, aborted: true, error: "Época obsoleta." });
      return Promise.resolve().then(task);
    };
    const result = operationQueue.then(run, run);
    operationQueue = result.catch(() => undefined);
    return result;
  }

  /**
   * Registra log informativo no console quando o modo `debug` está ativo.
   * @param {...unknown} args Argumentos do log.
   * @returns {void}
   */
  function logInfo(...args) {
    if (state.debug) console.log("[RiftStream Bot]", ...args);
  }

  /**
   * Registra log de erro no console quando o modo `debug` está ativo.
   * @param {...unknown} args Argumentos do erro.
   * @returns {void}
   */
  function logError(...args) {
    if (state.debug) console.error("[RiftStream Bot]", ...args);
  }

  /**
   * Limpa todos os conjuntos e temporizadores de itens em trânsito/consumidos.
   * @returns {void}
   */
  function clearAllTrackingState() {
    inflightItemIds.clear();
    consumedItemIds.clear();
    for (const timer of inflightTimers.values()) {
      clearTimeout(timer);
    }
    inflightTimers.clear();
  }

  /**
   * Resolve imediatamente todas as promessas pendentes aguardando resposta do `page-hook.js`.
   * @param {string} [reason="Operação interrompida"] Motivo do cancelamento.
   * @returns {void}
   */
  function cancelPendingWaits(reason = "Operação interrompida") {
    for (const [requestId, pending] of pendingMessageResolvers.entries()) {
      pendingMessageResolvers.delete(requestId);
      pending.resolve({ status: 0, ok: false, aborted: true, body: null, error: reason });
    }
  }

  /**
   * Trata respostas HTTP 401 invalidando a época atual e disparando reload da página.
   * @param {Object} [detail={}] Metadados da ocorrência de 401.
   * @returns {void}
   */
  function handleUnauthorized401(detail = {}) {
    if (state.isReloadingOn401) return;
    state.isReloadingOn401 = true;
    state.characterEpoch += 1;
    state.lastCharacterSnapshot = null;

    clearAllTrackingState();
    cancelPendingWaits("HTTP 401 detectado: recarregando página para renovar token.");

    logInfo("Erro 401 detectado: recarregando a página para obter novo token.", detail);
    window.postMessage({ type: "RIFTSTREAM_FORCE_RELOAD_401" }, "*");
    setTimeout(() => {
      try {
        window.location.reload();
      } catch (_) {}
    }, 25);
  }

  /**
   * Verifica se o resultado de uma requisição retornou status 401 e aciona o tratamento.
   * @param {Object} result Objeto de resposta retornado por `postAndWait`.
   * @returns {boolean} Verdadeiro se status for 401.
   */
  function checkUnauthorizedResult(result) {
    if (result && Number(result.status) === 401) {
      handleUnauthorized401({ status: 401, body: result.body });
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
    if (state.isReloadingOn401) return;

    const nextEpoch =
      typeof detail.epoch === "number" && detail.epoch > state.characterEpoch
        ? detail.epoch
        : state.characterEpoch + 1;

    state.characterEpoch = nextEpoch;
    state.lastCharacterSnapshot = null;
    state.statRoundRobinIndex = 0;
    state.enhanceRoundRobinIndex = 0;
    state.highGemRoundRobinIndex = 0;

    clearAllTrackingState();
    cancelPendingWaits("Chamada em /api/me/character/switch interrompeu chamadas encadeadas.");

    logInfo(
      `Troca de personagem detectada (epoch=${state.characterEpoch}): pausando chamadas encadeadas.`,
      detail
    );
  }

  /**
   * Confirma se uma época continua válida e não houve reload por 401.
   * @param {number} epoch Época a validar.
   * @returns {boolean} Verdadeiro se a época estiver ativa.
   */
  function isEpochCurrent(epoch) {
    return !state.isReloadingOn401 && epoch === state.characterEpoch;
  }

  /**
   * Verifica se um item já está em trânsito (`inflight`) ou consumido.
   * @param {string} itemId ID do item.
   * @returns {boolean} Verdadeiro se indisponível.
   */
  function isItemUnavailable(itemId) {
    if (!itemId) return true;
    return inflightItemIds.has(itemId) || consumedItemIds.has(itemId);
  }

  /**
   * Marca uma lista de IDs como em trânsito com expiração automática.
   * @param {string[]} ids IDs dos itens.
   * @param {number} [ttlMs=INFLIGHT_TTL_MS] Tempo máximo de bloqueio em ms.
   * @returns {void}
   */
  function markItemsInflight(ids, ttlMs = INFLIGHT_TTL_MS) {
    for (const id of ids) {
      if (!id) continue;
      inflightItemIds.add(id);
      if (inflightTimers.has(id)) clearTimeout(inflightTimers.get(id));
      const timer = setTimeout(() => {
        inflightItemIds.delete(id);
        inflightTimers.delete(id);
      }, ttlMs);
      inflightTimers.set(id, timer);
    }
  }

  /**
   * Remove o bloqueio `inflight` de uma lista de IDs.
   * @param {string[]} ids IDs dos itens.
   * @returns {void}
   */
  function releaseItemsInflight(ids) {
    for (const id of ids) {
      if (!id) continue;
      inflightItemIds.delete(id);
      if (inflightTimers.has(id)) {
        clearTimeout(inflightTimers.get(id));
        inflightTimers.delete(id);
      }
    }
  }

  /**
   * Marca uma lista de IDs como definitivamente consumidos.
   * @param {string[]} ids IDs consumidos.
   * @returns {void}
   */
  function markItemsConsumed(ids) {
    for (const id of ids) {
      if (!id) continue;
      releaseItemsInflight([id]);
      consumedItemIds.add(id);
    }
  }

  /**
   * Sincroniza os conjuntos locais de rastreamento com o inventário atualizado vindo do servidor.
   * @param {Array<Object>} items Lista atual de itens do personagem.
   * @returns {void}
   */
  function syncConsumedIdsWithFreshItems(items) {
    if (!Array.isArray(items)) return;
    consumedItemIds.clear();
    // Um snapshot obtido novamente do servidor reconcilia operações cujo resultado ficou desconhecido.
    uncertainMutationPending = false;
    const presentIds = new Set(items.filter((i) => i && i.id).map((i) => i.id));
    for (const id of Array.from(inflightItemIds)) {
      if (!presentIds.has(id)) releaseItemsInflight([id]);
    }
  }

  /**
   * Envia uma mensagem ao `page-hook.js` e aguarda a resposta correspondente via `requestId`.
   * @param {string} requestType Tipo da mensagem de solicitação.
   * @param {string} resultType Tipo da mensagem esperada como resposta.
   * @param {Object} [extraPayload={}] Campos extras do payload.
   * @param {number} [timeoutMs=10000] Timeout em milissegundos.
   * @param {number} [epoch=state.characterEpoch] Época associada à chamada.
   * @returns {Promise<Object>} Resposta estruturada da operação.
   */
  function postAndWait(
    requestType,
    resultType,
    extraPayload = {},
    timeoutMs = 10000,
    epoch = state.characterEpoch
  ) {
    return enqueueOperation(() => new Promise((resolve) => {
      const mutatingRequest = /(?:TRIGGER_FUSE|STAT_UPGRADE|EXECUTE|CLAIM)$/.test(requestType) || requestType === "RIFTSTREAM_GEM_SUPREME_EXECUTE";
      if (mutatingRequest && uncertainMutationPending) {
        resolve({ status: 0, ok: false, aborted: true, outcomeUnknown: true, error: "Operação mutável pausada até um novo snapshot do inventário reconciliar o resultado anterior." });
        return;
      }
      if (!isEpochCurrent(epoch)) {
        resolve({
          status: 0,
          ok: false,
          aborted: true,
          body: null,
          error: "Operação cancelada por troca de personagem ou 401."
        });
        return;
      }

      const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      pendingMessageResolvers.set(requestId, { expectedType: resultType, epoch, resolve });

      window.postMessage({ ...extraPayload, type: requestType, requestId, epoch }, window.location.origin);

      setTimeout(() => {
        if (pendingMessageResolvers.has(requestId)) {
          pendingMessageResolvers.delete(requestId);
          if (mutatingRequest) uncertainMutationPending = true;
          resolve({
            status: 0,
            ok: false,
            body: null,
            outcomeUnknown: true,
            error: `Timeout aguardando resposta de ${resultType}; o servidor pode ter processado a operação.`
          });
        }
      }, timeoutMs);
    }), epoch);
  }

  /**
   * Tenta resolver uma mensagem recebida caso corresponda a um `requestId` pendente.
   * @param {Object} msg Mensagem recebida em `window.message`.
   * @returns {boolean} Verdadeiro se a mensagem foi consumida por um resolver pendente.
   */
  function resolvePendingMessage(msg) {
    if (!msg?.requestId || !pendingMessageResolvers.has(msg.requestId)) return false;
    const pending = pendingMessageResolvers.get(msg.requestId);
    if (msg.type === pending.expectedType) {
      // Respostas precisam corresponder à época e carregar status HTTP válido.
      if (msg.epoch !== pending.epoch || !Number.isInteger(Number(msg.status)) || Number(msg.status) < 0 || Number(msg.status) > 599 || typeof msg.ok !== "boolean") {
        logError("Resposta inválida ignorada na bridge:", { requestId: msg.requestId, type: msg.type });
        return true;
      }
      pendingMessageResolvers.delete(msg.requestId);
      if (Number(msg.status) === 401) {
        // Resolve before invalidating the session; otherwise this request can stall the serial queue.
        pending.resolve(msg);
        handleUnauthorized401({ status: 401, body: msg.body, requestType: msg.type });
        return true;
      }
      pending.resolve(msg);
    }
    return true;
  }

  /** @type {Object} */
  const botCtx = {
    getState: () => state,
    setState: (patch = {}) => Object.assign(state, patch),
    logInfo,
    logError,
    isEpochCurrent,
    isItemUnavailable,
    markItemsInflight,
    releaseItemsInflight,
    markItemsConsumed,
    checkUnauthorizedResult,
    postAndWait,
    enqueueOperation
  };

  window.RiftStreamContentState = {
    state,
    locks,
    botCtx,
    logInfo,
    logError,
    handleUnauthorized401,
    handleCharacterSwitchDetected,
    isEpochCurrent,
    releaseItemsInflight,
    markItemsConsumed,
    syncConsumedIdsWithFreshItems,
    resolvePendingMessage,
    enqueueOperation
  };
})();
