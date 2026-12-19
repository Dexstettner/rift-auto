/** @fileoverview Reservas, itens consumidos e rejeitados, reconciliação e validação de inventário. */
import { createReservations } from "./modules/reservations.js";
import { createValidation } from "./modules/validation.js";
import { createReconciliation } from "./modules/reconciliation.js";
/**
 * @param {object} deps Estado e verificação da sessão que originou cada resposta.
 * @returns {object} Operações do inventário desta aba.
 */
window.createInventoryTracker = function createInventoryTracker({ state, polls, isEpochCurrent, logError }) {
  const sync = { recoveryTimer: null, uncertainMutationPending: false };
  const { consumedItemIds, rejectedItemIds, syncConsumedIdsWithFreshItems, ...reservations } =
    createReservations({ sync });
  const { inventoryEntries, acceptSnapshot, invalidateSnapshot } = createReconciliation({
    state,
    polls,
    isEpochCurrent,
    logError,
    sync,
    syncConsumedIdsWithFreshItems
  });
  const { validateOperation } = createValidation({
    state,
    sync,
    inventoryEntries,
    consumedItemIds,
    rejectedItemIds
  });
  return {
    ...reservations,
    acceptSnapshot,
    invalidateSnapshot,
    validateOperation,
    needsRefresh: () => sync.uncertainMutationPending
  };
};
