import { timing } from "../shared/modules/policy.js";
/** @fileoverview Execução compartilhada das automações de uma aba. */
(() => {
  /**
   * Impede ciclos simultâneos da mesma família e libera a trava inclusive em exceções.
   * @param {object} locks Travas da aba.
   * @param {string} key Nome da trava.
   * @param {Function} task Trabalho assíncrono.
   * @returns {Promise<void>}
   */
  async function exclusive(locks, key, task) {
    if (locks[key]) return;
    locks[key] = true;
    try {
      await task();
    } finally {
      locks[key] = false;
    }
  }

  /**
   * Percorre cada posição uma vez, mesmo quando o conjunto diminuiu.
   * @param {Array} items Candidatos em ordem de preferência.
   * @param {number} start Índice salvo no ciclo anterior.
   * @yields {{value:unknown,next:number}} Elemento atual e posição seguinte.
   */
  function* roundRobin(items, start = 0) {
    if (!items.length) return;
    const first = Number.isSafeInteger(start) && start >= 0 ? start % items.length : 0;
    for (let offset = 0; offset < items.length; offset++) {
      const index = (first + offset) % items.length;
      yield { value: items[index], next: (index + 1) % items.length };
    }
  }

  /**
   * Correlaciona mensagens no contexto isolado. O hook valida o comando e resolve a rota no contexto MAIN.
   * @param {object} ctx Contexto da automação.
   * @param {number} epoch Sessão de origem.
   * @param {string} op Comando sem prefixo.
   * @param {object} [extra] Parâmetros validados novamente pela fila.
   * @param {number} [timeout] Limite em milissegundos.
   * @returns {Promise<object>} Resultado com ok falso em cancelamento ou falha.
   */
  async function request(ctx, epoch, op, extra = {}, timeout = timing.request) {
    if (typeof op !== "string" || !/^[A-Z][A-Z0-9_]*$/.test(op) || op.startsWith("POLL_")) {
      throw Error("Comando de automação inválido");
    }
    const type = "RIFTSTREAM_" + op;
    // As respostas de forja e atributos omitem o prefixo TRIGGER_.
    const resultType = "RIFTSTREAM_" + op.replace(/^TRIGGER_/, "") + "_RESULT";
    if (!ctx.isEpochCurrent(epoch)) return { ok: false, aborted: true };
    const result = await ctx.postAndWait(type, resultType, extra, timeout, epoch);
    if (!ctx.isEpochCurrent(epoch)) return { ...result, ok: false, aborted: true };
    if (ctx.checkUnauthorizedResult(result) || result.aborted) return { ...result, ok: false, aborted: true };
    if (!result.ok || result.error || result.outcomeUnknown) {
      ctx.logError(
        op,
        result.outcomeUnknown ? "Resultado incerto" : "Falha",
        result.status,
        result.error || result.body?.message
      );
      return { ...result, ok: false };
    }
    ctx.logInfo(op, "HTTP", result.status);
    return result;
  }

  /**
   * Finaliza reservas da sessão de origem. Um envio incerto mantém a proteção até a reconciliação ou TTL.
   * @param {object} ctx Contexto da automação.
   * @param {number} epoch Sessão que reservou os itens.
   * @param {Function} ids Lê as reservas atuais, incluindo eventual troca de pergaminho.
   * @param {Function} task Operação que devolve o resultado do envio ou null se não enviado.
   * @returns {Promise<object|null>} Resultado da operação.
   */
  async function withReservations(ctx, epoch, ids, task) {
    let result;
    try {
      result = await task();
      return result;
    } finally {
      if (ctx.isEpochCurrent(epoch) && !result?.outcomeUnknown) {
        const reserved = ids().filter(Boolean);
        if (reserved.length) ctx.releaseItemsInflight(reserved);
      }
    }
  }

  window.RiftAutomation = Object.freeze({ exclusive, roundRobin, request, withReservations });
})();
