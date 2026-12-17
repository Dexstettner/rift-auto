/** @fileoverview Fila serial, respostas correlacionadas, cancelamentos e prazos do hook. */
/**
 * @param {object} deps Estado, controles de sessão, inventário e registro de falhas.
 * @returns {object} Métodos para enviar, receber e cancelar solicitações.
 */
window.createRequestManager = function createRequestManager({ state, session, inventory, logError }) {
  const { isEpochCurrent, handleUnauthorized401 } = session;
  const { validateOperation, acceptSnapshot, invalidateSnapshot } = inventory;
  let active = null;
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
    const result = operationQueue.then(run, run);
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
    const optionVersion = state.options;
    return enqueueOperation(
      () =>
        new Promise((resolve) => {
          const mutatingRequest = /(?:TRIGGER_FUSE|STAT_UPGRADE|EXECUTE|CLAIM)$/.test(requestType);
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
          const pending = {
            requestId,
            expectedType: resultType,
            epoch,
            resolve,
            mutatingRequest,
            extraPayload
          };
          active = pending;

          pending.timer = setTimeout(() => {
            if (detach(pending)) {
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
          try {
            window.postMessage(
              {
                ...extraPayload,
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
        }),
      epoch
    );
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
    detach(pending);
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
        if (missing) {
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
          (pending.mutatingRequest &&
            (!msg.ok || !acceptSnapshot(msg.body, msg.epoch, msg.seq, msg.revision)))
        ) {
          invalidateSnapshot();
        }
      }
    } catch (error) {
      if (pending.mutatingRequest) invalidateSnapshot();
      msg = { status: 0, ok: false, outcomeUnknown: pending.mutatingRequest, error: String(error) };
    } finally {
      pending.resolve(msg);
    }
    return true;
  }

  return { postAndWait, resolvePendingMessage, cancelPendingWaits };
};
