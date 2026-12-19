/** Reservas e descarte de IDs até a reconciliação. @param {object} deps Dependências locais. @returns {object} Operações deste módulo. */
export function createReservations({ sync }) {
  const { INFLIGHT_TTL_MS } = window.RiftStreamConstants;
  const consumedItemIds = new Set();
  const rejectedItemIds = new Set();
  const inflightTimers = new Map();
  /**
   * Limpa todos os conjuntos e temporizadores de itens em trânsito/consumidos.
   * @returns {void}
   */
  function clearAllTrackingState() {
    sync.uncertainMutationPending = true;
    consumedItemIds.clear();
    rejectedItemIds.clear();
    clearTimeout(sync.recoveryTimer);
    sync.recoveryTimer = null;
    for (const timer of inflightTimers.values()) {
      clearTimeout(timer);
    }
    inflightTimers.clear();
  }

  /**
   * Verifica se um item já está em trânsito (`inflight`) ou consumido.
   * @param {string} itemId ID do item.
   * @returns {boolean} Verdadeiro se indisponível.
   */
  function isItemUnavailable(itemId) {
    if (!itemId) return true;
    return inflightTimers.has(itemId) || consumedItemIds.has(itemId) || rejectedItemIds.has(itemId);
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
      if (inflightTimers.has(id)) clearTimeout(inflightTimers.get(id));
      const timer = setTimeout(() => {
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
    const reconciling = sync.uncertainMutationPending;
    sync.uncertainMutationPending = false;
    const presentIds = new Set(items.filter((i) => i && i.id).map((i) => i.id));
    consumedItemIds.clear();
    for (const id of rejectedItemIds) {
      if (!presentIds.has(id)) rejectedItemIds.delete(id);
    }
    for (const id of inflightTimers.keys()) {
      if (reconciling || !presentIds.has(id)) releaseItemsInflight([id]);
    }
  }

  /**
   * Retém os IDs rejeitados até que uma leitura confiável confirme sua ausência.
   * @param {object} payload Dados enviados na operação rejeitada.
   */
  function rejectItems(payload = {}) {
    const { itemIds = [], donorIds = [], scrollItemId, targetId } = payload;
    for (const id of [...itemIds, ...donorIds, scrollItemId, targetId]) {
      if (id) rejectedItemIds.add(id);
    }
  }

  return {
    consumedItemIds,
    rejectedItemIds,
    syncConsumedIdsWithFreshItems,
    clearAllTrackingState,
    isItemUnavailable,
    markItemsInflight,
    releaseItemsInflight,
    markItemsConsumed,
    rejectItems
  };
}
