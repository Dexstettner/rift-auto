/** @fileoverview Fila serial, respostas correlacionadas, cancelamentos e prazos do hook. */
/**
 * @param {object} deps Estado, controles de sessão, inventário e registro de falhas.
 * @returns {object} Métodos para enviar, receber e cancelar solicitações.
 */
window.createRequestManager = function createRequestManager({ state, session, inventory, logError }) {
  const { isEpochCurrent, handleUnauthorized401 } = session;
  const { validateOperation, acceptSnapshot, invalidateSnapshot } = inventory;
  let active = null,
    queued = 0;
  let queueGeneration = 0;
  let operationQueue = Promise.resolve();
  let sequence = 0;

  /**
   * Serializa as chamadas que compartilham saldo e inventário.
   * @param {Function} task Envio que só deve iniciar depois da resposta anterior.
   * @param {number} epoch Sessão de origem.
   * @returns {Promise<object>} Resposta ou indicação de cancelamento.
   */
  function enqueueOperation(task, epoch = state.characterEpoch) {
    const generation = queueGeneration;
    const run = () => {
      if (generation !== queueGeneration || !isEpochCurrent(epoch))
        return Promise.resolve({ status: 0, ok: false, aborted: true, error: "Época obsoleta." });
      return task();
    };
    queued++;
    const execute = () => {
      queued--;
      return run();
    };
    const result = operationQueue.then(execute, execute);
    operationQueue = result.catch(() => undefined);
    return result;
  }

  /** @param {object} request Chamada ativa. @returns {boolean} Se ainda aguardava resposta. */
  function detach(request) {
    if (active !== request) return false;
    active = null;
    clearTimeout(request.timer);
    return true;
  }

  /** @param {string} reason Motivo da interrupção da chamada ativa e das operações na fila. */
  function cancelPendingWaits(reason) {
    queueGeneration++;
    const request = active;
    if (request && detach(request)) {
      request.resolve({ status: 0, ok: false, aborted: true, body: null, error: reason });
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
    const optionVersion = state.options,
      generation = queueGeneration;
    const diagnostics = window.RiftDiagnostics;
    const trace = diagnostics?.begin(requestType, extraPayload);
    return enqueueOperation(async () => {
      if (diagnostics?.blocked(requestType, extraPayload)) {
        trace.blocked = true;
        return {
          ok: false,
          aborted: true,
          status: 0,
          error: "Bloqueio preventivo. Confira Debug e diagnóstico."
        };
      }
      const blocked = () =>
        generation !== queueGeneration ||
        (state.profilePending && /(?:TRIGGER_FUSE|STAT_UPGRADE|EXECUTE|DUEL_FIGHT)$/.test(requestType)) ||
        state.observer ||
        window.RiftRecovery?.blocked(requestType);
      if (blocked()) return { ok: false, aborted: true, error: "Operação em espera. Consulte Debug." };
      const mutatingRequest = /(?:TRIGGER_FUSE|STAT_UPGRADE|EXECUTE|CLAIM)$/.test(requestType);
      if (
        mutatingRequest &&
        state.options?.conservative &&
        !extraPayload.manual &&
        !requestType.endsWith("CLAIM")
      ) {
        if (
          !isEpochCurrent(epoch) ||
          optionVersion !== state.options ||
          inventory.needsRefresh() ||
          !validateOperation(requestType, extraPayload)
        )
          return { ok: false, aborted: true };
        const allowed = await window.RiftControl?.authorize(requestType, extraPayload);
        if (!allowed || !isEpochCurrent(epoch))
          return { ok: false, aborted: true, error: "Limite de recursos ou contexto alterado." };
      }
      if (requestType === "RIFTSTREAM_TRIGGER_FUSE") {
        let saved;
        try {
          saved = await window.RiftStreamStorage.get({
            masterEnabled: false,
            autoFuse: false,
            maxFuseRarity: window.RiftStreamConstants.DEFAULT_MAX_FUSE_RARITY,
            fuseSlotsEnabled: {},
            advanced: {}
          });
        } catch {
          saved = null;
        }
        const H = window.RiftStreamHelpersCore;
        const { slot, rarity } = extraPayload;
        if (
          !isEpochCurrent(epoch) ||
          saved?.masterEnabled !== true ||
          saved.autoFuse !== true ||
          !(slot === "cosmetic" ? saved.advanced?.auras === true : saved.fuseSlotsEnabled?.[slot] === true) ||
          !H.withinForgeLimit(rarity, slot, saved.maxFuseRarity) ||
          H.forgeLimit(saved.maxFuseRarity) !== state.maxFuseRarity
        ) {
          const error = "Forja bloqueada · confira o limite salvo e as peças selecionadas";
          window.RiftControl?.reason("forge", error);
          return { ok: false, aborted: true, error };
        }
      }
      if (blocked() || !isEpochCurrent(epoch)) return { ok: false, aborted: true };
      return new Promise((resolve) => {
        if (mutatingRequest && inventory.needsRefresh() && !requestType.endsWith("CLAIM")) {
          resolve({
            status: 0,
            ok: false,
            aborted: true,
            outcomeUnknown: true,
            error:
              "Operação mutável pausada até um novo snapshot do inventário reconciliar o resultado anterior."
          });
          return;
        }
        if (
          (optionVersion !== state.options && mutatingRequest) ||
          !validateOperation(requestType, extraPayload)
        ) {
          resolve({
            status: 0,
            ok: false,
            aborted: true,
            error: "Dados ou configuração obsoletos; operação cancelada."
          });
          return;
        }
        const requestId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${++sequence}`;
        if (trace) trace.started = Date.now();
        const pending = {
          trace,
          requestId,
          requestType,
          expectedType: resultType,
          epoch,
          resolve,
          mutatingRequest,
          extraPayload
        };
        active = pending;
        pending.started = Date.now();

        pending.deadline = Date.now() + timeoutMs;
        pending.expire = () => {
          if (detach(pending)) {
            window.RiftRecovery?.observe(requestType, { status: 0 });
            if (mutatingRequest) invalidateSnapshot();
            resolve({
              status: 0,
              ok: false,
              body: null,
              outcomeUnknown: true,
              error: `Timeout aguardando resposta de ${resultType}; o servidor pode ter processado a operação.`
            });
          }
        };
        pending.timer = setTimeout(pending.expire, timeoutMs);
        try {
          const scrollId = extraPayload.payload?.scrollItemId;
          const snap = state.lastCharacterSnapshot;
          const scroll =
            scrollId && [...(snap?.items || []), ...(snap?.consumables || [])].find((i) => i.id === scrollId);
          window.postMessage(
            {
              ...extraPayload,
              scrollKind: scroll
                ? window.RiftStreamHelpersScrolls?.resolveLuckScrollConfig(scroll)?.key
                : undefined,
              type: requestType,
              requestId,
              epoch,
              timeoutMs,
              snapshotRevision: /MISSIONS/.test(requestType) ? undefined : state.snapshotRevision
            },
            window.location.origin
          );
        } catch (error) {
          if (!detach(pending)) return;
          resolve({ status: 0, ok: false, aborted: true, error: String(error) });
        }
      });
    }, epoch).then((result) => {
      if (trace && epoch === state.characterEpoch) diagnostics.finish(trace, extraPayload, result);
      return result;
    });
  }

  /**
   * Tenta resolver uma mensagem recebida caso corresponda a um `requestId` pendente.
   * @param {Object} msg Mensagem recebida em `window.message`.
   * @returns {boolean} Verdadeiro se a mensagem foi consumida por um resolver pendente.
   */
  function resolvePendingMessage(msg) {
    const pending = active;
    if (!pending || msg?.requestId !== pending.requestId) return false;
    if (msg.type !== pending.expectedType) return true;
    if (
      msg.epoch !== pending.epoch ||
      !Number.isInteger(msg.status) ||
      msg.status < 0 ||
      msg.status > 599 ||
      typeof msg.ok !== "boolean"
    ) {
      logError("Resposta inválida ignorada:", { requestId: msg.requestId, type: msg.type });
      return true;
    }
    // Uma aba suspensa pode entregar mensagens antes de executar o timer vencido.
    if (msg.status !== 401 && Date.now() >= pending.deadline) {
      pending.expire();
      return true;
    }
    detach(pending);
    state.lastResponse = Date.now();
    if (msg.status === 401) {
      pending.resolve(msg);
      handleUnauthorized401();
      return true;
    }
    try {
      if (isEpochCurrent(pending.epoch)) {
        const missing = /item não encontrado|item not found/i.test(
          String(msg.body?.message ?? msg.body ?? "")
        );
        if (
          missing ||
          (msg.status === 404 && pending.mutatingRequest && pending.extraPayload.payload?.itemIds)
        ) {
          inventory.rejectItems(pending.extraPayload.payload);
          msg = { ...msg, ok: false };
        }
        try {
          window.RiftWorkshop?.record(pending, msg);
        } catch (error) {
          logError("Falha ao registrar operação:", error);
        }
        if (
          missing ||
          msg.status === 409 ||
          (pending.mutatingRequest &&
            (!msg.ok || !acceptSnapshot(msg.body, msg.epoch, msg.seq, msg.revision)))
        ) {
          invalidateSnapshot(msg.ok === true);
        }
      }
    } catch (error) {
      if (pending.mutatingRequest) invalidateSnapshot();
      msg = { status: 0, ok: false, outcomeUnknown: pending.mutatingRequest, error: String(error) };
    } finally {
      window.RiftRecovery?.observe(pending.requestType, msg);
      if (msg.ok && (pending.mutatingRequest || pending.requestType === "RIFTSTREAM_DUEL_FIGHT"))
        state.lastSuccess = Date.now();
      pending.resolve(msg);
      window.RiftControl?.result(pending, msg);
    }
    return true;
  }

  return {
    postAndWait,
    resolvePendingMessage,
    cancelPendingWaits,
    queueStatus: () => ({
      queued,
      correlation: active?.trace?.id,
      type: active?.requestType?.replace(/^RIFTSTREAM_/, ""),
      deadline: active?.deadline,
      started: active?.started
    })
  };
};

/**
 * Controla as consultas de personagem e missões, inclusive as de recuperação.
 * @param {object} state Estado da aba.
 * @returns {object} Envio, correlação de resposta e cancelamento por recurso.
 */
window.createPollManager = function createPollManager(state) {
  const pending = new Map();
  const failures = new Map();
  let sequence = 0;
  const timeoutMs = 15000;
  let run = 0;
  const kinds = {
    RIFTSTREAM_CHARACTER_FETCHED: "CHARACTER",
    RIFTSTREAM_CHARACTER_FETCH_ERROR: "CHARACTER",
    RIFTSTREAM_MISSIONS_FETCHED: "MISSIONS",
    RIFTSTREAM_MISSIONS_FETCH_RESULT: "MISSIONS"
  };

  /** @param {string} kind Recurso com falha. */
  function fail(kind) {
    const count = Math.min(6, (failures.get(kind)?.count ?? 0) + 1);
    failures.set(kind, { count, until: Date.now() + Math.min(300000, 5000 * 2 ** count) });
    pending.delete(kind);
  }
  /** @param {string} [kind] Omita para invalidar as duas leituras ao mudar de sessão. */
  function cancel(kind) {
    if (kind) {
      pending.delete(kind);
      failures.delete(kind);
    } else {
      run++;
      pending.clear();
      failures.clear();
    }
  }
  /** @param {"CHARACTER"|"MISSIONS"} kind Recurso consultado.
   * @param {number} [delayMs] Atraso do agendamento, ausente em consultas imediatas.
   * @returns {boolean} Indica se a consulta foi enviada.
   */
  function request(kind, delayMs) {
    if (
      state.observer ||
      window.RiftRecovery?.blocked("POLL_" + kind) ||
      !state.masterEnabled ||
      state.switching ||
      state.sessionExpired ||
      (kind === "MISSIONS" && state.missionsResumeAt > Date.now())
    )
      return false;
    const now = Date.now();
    if (now < pending.get(kind)?.deadline || now < failures.get(kind)?.until) return false;
    const requestId = globalThis.crypto?.randomUUID?.() ?? "poll-" + ++sequence;
    const epoch = state.characterEpoch;
    pending.set(kind, { requestId, epoch, deadline: now + timeoutMs });
    try {
      window.postMessage(
        { type: "RIFTSTREAM_POLL_" + kind, epoch, requestId, timeoutMs, run, delayMs },
        window.location.origin
      );
      return true;
    } catch {
      fail(kind);
      return false;
    }
  }
  /** @param {object} msg Mensagem recebida do hook.
   * @returns {boolean} Permite somente dados da consulta atual, dentro do prazo.
   */
  function accept(msg) {
    const kind = kinds[msg.type];
    const entry = pending.get(kind);
    if (
      !entry ||
      entry.requestId !== msg.requestId ||
      entry.epoch !== msg.epoch ||
      entry.epoch !== state.characterEpoch
    )
      return false;
    const expired = Date.now() >= entry.deadline;
    if (!expired) state.lastResponse = Date.now();
    window.RiftRecovery?.observe(
      "POLL_" + kind,
      expired ? { status: 0 } : msg.type.endsWith("_FETCHED") ? { ok: true } : msg
    );
    if (expired || !msg.type.endsWith("_FETCHED")) {
      fail(kind);
      return false;
    }
    cancel(kind);
    return true;
  }
  /** @returns {boolean} Existe uma automação dependente do inventário ou dos atributos. */
  function usesCharacter() {
    return (
      state.profileBook?.items?.some((i) => i.cls) ||
      state.profileBook?.active ||
      state.options?.monitor ||
      state.options?.recycle ||
      state.options?.autoAlchemyLevel ||
      state.options?.autoCraft ||
      state.autoFuse ||
      state.autoEnhance ||
      state.autoGemCombine ||
      state.autoSupremeGems ||
      state.autoPrismaticGems ||
      state.autoStatLevelUp
    );
  }

  return { request, accept, cancel, usesCharacter, count: () => pending.size };
};
