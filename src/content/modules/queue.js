/** Fila serial com cancelamento por geração. @param {object} deps Dependências locais. @returns {object} Operações deste módulo. */
export function createQueue({ state, isEpochCurrent }) {
  let active = null,
    queued = 0;
  let queueGeneration = 0;
  let operationQueue = Promise.resolve();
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
      request.resolve({
        status: 0,
        ok: false,
        aborted: true,
        outcomeUnknown: !!request.write,
        body: null,
        error: reason
      });
    }
  }

  return {
    enqueueOperation,
    detach,
    cancelPendingWaits,
    get active() {
      return active;
    },
    set active(value) {
      active = value;
    },
    get generation() {
      return queueGeneration;
    },
    queueStatus: () => ({
      queued,
      correlation: active?.trace?.id,
      type: active?.requestType?.replace(/^RIFTSTREAM_/, ""),
      deadline: active?.deadline,
      started: active?.started
    })
  };
}
