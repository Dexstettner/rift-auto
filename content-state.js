/**
 * @fileoverview Gerenciamento central de estado em memória, rastreamento de itens inflight/consumidos, época e bridge `postAndWait`.
 * @module RiftStreamContentState
 */
(() => {
  const {
    DEFAULT_STATS,
    DEFAULT_SLOTS,
    resolveHighGemSettings,
    MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
    DEFAULT_ITEM_SCROLL_MAP,
    DEFAULT_GEM_SCROLL_MAP,
    DEFAULT_MAX_FUSE_RARITY,
    INFLIGHT_TTL_MS
  } = window.RiftStreamConstants;

  const state = {
    masterEnabled: false,
    debug: false,
    autoFuse: false,
    fuseSlotsEnabled: { ...DEFAULT_SLOTS },
    maxFuseRarity: DEFAULT_MAX_FUSE_RARITY,
    useLuckScroll: false,
    minScrollRarity: MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
    allowAnyScrollEverywhere: false,
    itemScrollMap: { ...DEFAULT_ITEM_SCROLL_MAP },
    gemScrollMap: { ...DEFAULT_GEM_SCROLL_MAP },
    autoGemCombine: false,
    ...resolveHighGemSettings(),
    autoEnhance: false,
    enhanceSlotsEnabled: { ...DEFAULT_SLOTS },
    maxConsumedRarity: 1,
    autoStatLevelUp: false,
    statsEnabled: { ...DEFAULT_STATS },
    autoMissions: false,
    statRoundRobinIndex: 0,
    enhanceRoundRobinIndex: 0,
    supremeGemRoundRobinIndex: 0,
    prismaticGemRoundRobinIndex: 0,
    characterEpoch: 0,
    isReloadingOn401: false,
    switching: false,
    snapshotSeq: -1,
    snapshotRevision: undefined,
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
  const rejectedItemIds = new Set();
  let recoveryTimer = null;
  const inflightTimers = new Map();
  const pendingMessageResolvers = new Map();
  let masterGeneration = 0;
  let operationQueue = Promise.resolve();
  let uncertainMutationPending = false;

  /** Serializa operações autenticadas para evitar concorrência sobre gold/inventário. */
  function enqueueOperation(task, epoch = state.characterEpoch) {
    const generation = masterGeneration;
    const run = () => {
      if (generation !== masterGeneration || !isEpochCurrent(epoch)) return Promise.resolve({ status: 0, ok: false, aborted: true, error: "Época obsoleta." });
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
    rejectedItemIds.clear();
    clearTimeout(recoveryTimer); recoveryTimer = null;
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
      clearTimeout(pending.timer);
      pending.resolve({ status: 0, ok: false, aborted: true, body: null, error: reason });
    }
  }

  /**
   * Trata respostas HTTP 401 invalidando a época atual e suspendendo a automação.
   * @param {Object} [detail={}] Metadados da ocorrência de 401.
   * @returns {void}
   */
  function handleUnauthorized401(detail = {}) {
    if (state.isReloadingOn401) return;
    state.isReloadingOn401 = true;
    window.RiftPresenceTab?.reset();
    state.characterEpoch += 1;
    state.lastCharacterSnapshot = null;

    clearAllTrackingState();
    cancelPendingWaits("Sessão expirada.");
    logError("Automação suspensa. Entre novamente e recarregue a aba.");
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

    window.RiftWorkshop?.reset();
    state.characterEpoch = nextEpoch;
    state.switching = true;
    window.RiftPresenceTab?.reset();
    state.snapshotSeq = -1;
    state.snapshotRevision = undefined;
    uncertainMutationPending = false;
    state.lastCharacterSnapshot = null;
    state.statRoundRobinIndex = 0;
    state.enhanceRoundRobinIndex = 0;
    state.supremeGemRoundRobinIndex = 0;
    state.prismaticGemRoundRobinIndex = 0;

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
    return state.masterEnabled && !state.isReloadingOn401 && !state.switching && epoch === state.characterEpoch;
  }

  /**
   * Verifica se um item já está em trânsito (`inflight`) ou consumido.
   * @param {string} itemId ID do item.
   * @returns {boolean} Verdadeiro se indisponível.
   */
  function isItemUnavailable(itemId) {
    if (!itemId) return true;
    return inflightItemIds.has(itemId) || consumedItemIds.has(itemId) || rejectedItemIds.has(itemId);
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
    // Um snapshot obtido novamente do servidor reconcilia operações cujo resultado ficou desconhecido.
    uncertainMutationPending = false;
    const presentIds = new Set(items.filter((i) => i && i.id).map((i) => i.id));
    consumedItemIds.clear();
    for (const id of rejectedItemIds) { if (!presentIds.has(id)) rejectedItemIds.delete(id); }
    for (const id of Array.from(inflightItemIds)) {
      if (!presentIds.has(id)) releaseItemsInflight([id]);
    }
  }

  /** @returns {Object[]} Itens e consumíveis da última resposta válida. */
  function inventoryEntries() {
    const snapshot = state.lastCharacterSnapshot;
    return [...(snapshot?.items || []), ...(Array.isArray(snapshot?.consumables) ? snapshot.consumables : [])];
  }

  /**
   * Aplica snapshot completo e atual, inclusive vindo de POST bem-sucedido.
   * @param {unknown} body Resposta da API.
   * @param {number} epoch Época de origem.
   * @param {number} seq Ordem de início da requisição.
   * @param {number} revision Revisão de inventário do hook.
   * @returns {boolean} Se o snapshot foi aceito.
   */
  function acceptSnapshot(body, epoch, seq, revision) {
    const snapshot = window.RiftStreamHelpersCore.extractInventorySnapshot(body);
    if (!snapshot || !isEpochCurrent(epoch) || !Number.isSafeInteger(seq) || seq <= state.snapshotSeq) return false;
    state.lastUpdate=Date.now();
    state.lastCharacterSnapshot = snapshot;
    state.snapshotSeq = seq;
    state.snapshotRevision = revision;
    syncConsumedIdsWithFreshItems(inventoryEntries());
    try { window.RiftPresenceTab?.update(snapshot,state.lastUpdate); }
    catch { logError("Não foi possível atualizar o indicador de atividade."); }
    return true;
  }

  /** Invalida inventário quando não há confirmação autoritativa do resultado. */
  function invalidateSnapshot() {
    state.lastCharacterSnapshot = null;
    uncertainMutationPending = true;
    // Sem snapshot completo, uma única reconciliação adiada; não repete o POST.
    if (!recoveryTimer && (state.options?.recycle || state.options?.autoAlchemyLevel || state.autoFuse || state.autoEnhance || state.autoGemCombine || state.autoSupremeGems || state.autoPrismaticGems || state.autoStatLevelUp)) {
      const epoch = state.characterEpoch;
      recoveryTimer = setTimeout(() => {
        recoveryTimer = null;
        if (isEpochCurrent(epoch) && !state.lastCharacterSnapshot)
          window.postMessage({ type: "RIFTSTREAM_POLL_CHARACTER" }, window.location.origin);
      }, 1000);
    }
  }

  /**
   * Revalida IDs e configurações imediatamente antes de enviar, não ao montar a fila.
   * @param {string} type Comando.
   * @param {Object} extra Campos do comando.
   * @returns {boolean} Se ainda pode executar.
   */
  function validateOperation(type, extra) {
    if(type==="RIFTSTREAM_REFRESH") return true;
    if(/^RIFTSTREAM_(PRESETS|ALCHEMY|COMPARE|RECYCLE_EXECUTE|ORGANIZE_EXECUTE|CRAFT_EXECUTE|LEVEL_EXECUTE)$/.test(type))
      return window.RiftWorkshop?.validate(type,extra)===true;
    const p = extra.payload || {};
    const C = window.RiftStreamConstants, H = window.RiftStreamHelpersCore;
    const flags = { RIFTSTREAM_TRIGGER_FUSE: "autoFuse", RIFTSTREAM_ENHANCE_PREVIEW: "autoEnhance",
      RIFTSTREAM_ENHANCE_EXECUTE: "autoEnhance", RIFTSTREAM_TRIGGER_STAT_UPGRADE: "autoStatLevelUp",
      RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW: "autoGemCombine",
      RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE: "autoGemCombine", RIFTSTREAM_MISSIONS_CLAIM: "autoMissions" };
    if (flags[type] && !state[flags[type]]) return false;
    if (type === "RIFTSTREAM_MISSIONS_CLAIM" || type === "RIFTSTREAM_MISSIONS_FETCH") return true;
    if (["RIFTSTREAM_WIKI","RIFTSTREAM_STREAKS"].includes(type)) return state.autoFuse;
    if (type==="RIFTSTREAM_LOW_EXECUTE") {
      const g=state.lastCharacterSnapshot && state.options?.single && window.RiftPlan.low(state);
      return !!(state.autoGemCombine && g && g.type===p.type && g.tier===p.tier);
    }
    if (!Object.hasOwn(flags, type) && type !== "RIFTSTREAM_GEM_SUPREME_EXECUTE") return false;
    if (!state.lastCharacterSnapshot || uncertainMutationPending) return false;
    if (extra.seq!==undefined && extra.seq!==state.snapshotSeq) return false;
    const available=state.lastCharacterSnapshot.gold-(state.options?.reserve||0);
    if (extra.cost!==undefined && (!Number.isFinite(extra.cost) || extra.cost<0 || extra.cost>available)) return false;
    if (type.includes("COMBINE_ALL") && state.options?.single) return false;
    const items = inventoryEntries();
    const find = id => items.find(item => item?.id === id);
    const donor = id => { const i = find(id); return i && !i.equipped && !i.favorite && !consumedItemIds.has(id) && !rejectedItemIds.has(id); };
    const selected = (map, slot) => Boolean(map?.[slot]);
    if (type === "RIFTSTREAM_TRIGGER_FUSE") {
      if (!Array.isArray(p.itemIds) || new Set(p.itemIds).size !== p.itemIds.length ||
          !H.forgeTarget(extra.rarity, extra.slot) || !selected(state.fuseSlotsEnabled, extra.slot) || extra.rarity > state.maxFuseRarity ||
          p.itemIds.length !== H.getRequiredCountByFusionBucket(extra.rarity) ||
          !p.itemIds.every(id => donor(id) && !window.RiftWorkshop?.blocked(id) && H.safeDonor(find(id)) && find(id).slot === extra.slot &&
             H.normalizeFusionRarity(Number(find(id).rarity), extra.slot) === extra.rarity)) return false;
    }
    if (type.startsWith("RIFTSTREAM_ENHANCE_")) {
      const target = find(p.targetId);
      if (!target?.equipped || !selected(state.enhanceSlotsEnabled, target.slot) ||
          !Array.isArray(p.donorIds) || !p.donorIds.length || p.donorIds.length > Math.min(30,state.options?.batch || C.MAX_CONSUMED_PER_BATCH) ||
          new Set(p.donorIds).size !== p.donorIds.length || !p.donorIds.every(id => donor(id) && !window.RiftWorkshop?.blocked(id) && H.safeDonor(find(id)) &&
            find(id).slot === target.slot && Number(find(id).rarity) <= state.maxConsumedRarity)) return false;
    }
    if (p.scrollItemId) {
      const scroll = find(p.scrollItemId);
      const S = window.RiftStreamHelpersScrolls;
      const config = S.resolveLuckScrollConfig(scroll);
      const allowed = type === "RIFTSTREAM_TRIGGER_FUSE" ? S.getAllowedScrollForItemFusion(extra.rarity, extra.slot, botCtx)
        : S.getAllowedScrollForHighGem(p.fromTier, botCtx);
      if (!donor(p.scrollItemId) || !config || Number(scroll.count ?? scroll.quantity ?? 1) <= 0 ||
          allowed === "none" || (allowed !== "any" && allowed !== config.key)) return false;
    }
    if (type === "RIFTSTREAM_GEM_SUPREME_EXECUTE") {
      const gems = window.RiftStreamGemsHigh.collectGemInventoryMap(state.lastCharacterSnapshot);
      const stage = C.getHighGemStage(p.fromTier);
      if (!stage || !state[stage.enabled] || !C.GEM_ORDER.includes(p.type) || !selected(state[stage.filter], p.type)) return false;
      const entry = gems.entries.get(p.type + "::" + stage.inputTier);
      if (!entry || entry.count < C.REQUIRED_HIGH_GEM_COUNT ||
          (Number.isFinite(entry.combineCost) && entry.combineCost > available)) return false;
    }
    if (type === "RIFTSTREAM_TRIGGER_STAT_UPGRADE") {
      if (state.options?.reserve && p.amount!==1) return false;
      if (extra.stat === "luk" && state.lastCharacterSnapshot.statLevels?.luk >= (state.lastCharacterSnapshot.lukCap ?? 100)) return false;
      const cost = state.lastCharacterSnapshot.statCosts?.[extra.stat];
      if (!selected(state.statsEnabled, extra.stat) || !Number.isFinite(cost) || cost <= 0 ||
          cost > available) return false;
    }
    return true;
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
    const optionVersion=state.options;
    return enqueueOperation(() => new Promise((resolve) => {
      const mutatingRequest = /(?:TRIGGER_FUSE|STAT_UPGRADE|EXECUTE|CLAIM)$/.test(requestType) || requestType === "RIFTSTREAM_GEM_SUPREME_EXECUTE";
      if (mutatingRequest && uncertainMutationPending && !requestType.endsWith("CLAIM")) {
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

      if ((optionVersion !== state.options && mutatingRequest) || !validateOperation(requestType, extraPayload)) {
        resolve({ status: 0, ok: false, aborted: true, error: "Dados ou configuração obsoletos; operação cancelada." });
        return;
      }
      const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const pending = { expectedType: resultType, epoch, resolve, requestType, mutatingRequest, extraPayload };
      pendingMessageResolvers.set(requestId, pending);

      window.postMessage({ ...extraPayload, type: requestType, requestId, epoch, timeoutMs, snapshotRevision: /MISSIONS/.test(requestType) ? undefined : state.snapshotRevision }, window.location.origin);

      pending.timer = setTimeout(() => {
        if (pendingMessageResolvers.has(requestId)) {
          pendingMessageResolvers.delete(requestId);
          if (mutatingRequest) invalidateSnapshot();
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
      clearTimeout(pending.timer);
      if (Number(msg.status) === 401) {
        // Resolve before invalidating the session; otherwise this request can stall the serial queue.
        pending.resolve(msg);
        handleUnauthorized401({ status: 401, body: msg.body, requestType: msg.type });
        return true;
      }
      if (isEpochCurrent(pending.epoch)) {
        window.RiftWorkshop?.record(pending,msg);
        if (/item não encontrado|item not found/i.test(String(msg.body?.message ?? msg.body ?? ""))) {
          const p = pending.extraPayload.payload || {};
          for (const id of [...(p.itemIds || []), ...(p.donorIds || []), p.scrollItemId, p.targetId].filter(Boolean)) {
            rejectedItemIds.add(id);
          }
          msg = { ...msg, ok: false };
          invalidateSnapshot();
        }
        if (msg.ok && pending.mutatingRequest) {
          if (!acceptSnapshot(msg.body, msg.epoch, msg.seq, msg.revision) && pending.mutatingRequest) invalidateSnapshot();
        } else if (pending.mutatingRequest) invalidateSnapshot();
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
    enqueueOperation,
    acceptSnapshot,
    invalidateSnapshot,
    disableMissions: () => window.RiftStreamContentStorage.disableMissions()
  };

  /** Suspende a fila sem apagar preferências. @param {boolean} enabled Estado geral. */
  function setMaster(enabled) {
    if (state.masterEnabled === enabled) return;
    masterGeneration++;
    state.masterEnabled = enabled;
    window.RiftPresenceTab?.reset();
    state.lastCharacterSnapshot = null;
    state.snapshotRevision = undefined;
    state.lastUpdate = 0;
    uncertainMutationPending = true;
    clearAllTrackingState();
    cancelPendingWaits("Automação pausada");
    window.RiftWorkshop?.reset();
  }
  window.RiftStreamContentState = {
    setMaster,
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
    acceptSnapshot,
    invalidateSnapshot,
    enqueueOperation
  };
})();
