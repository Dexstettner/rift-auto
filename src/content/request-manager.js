/** @fileoverview Fila serial, respostas correlacionadas, cancelamentos e prazos do hook. */
import { createQueue } from "./modules/queue.js";
import { createTransport } from "./modules/transport.js";
import { createPollManager } from "./modules/polls.js";
/**
 * @param {object} deps Estado, controles de sessão, inventário e registro de falhas.
 * @returns {object} Métodos para enviar, receber e cancelar solicitações.
 */
window.createRequestManager = function createRequestManager({ state, session, inventory, logError }) {
  const queue = createQueue({ state, isEpochCurrent: session.isEpochCurrent });
  return {
    ...createTransport({ state, session, inventory, logError, queue }),
    cancelPendingWaits: queue.cancelPendingWaits,
    queueStatus: queue.queueStatus
  };
};
window.createPollManager = createPollManager;
