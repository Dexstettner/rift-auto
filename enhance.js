/**
 * @fileoverview Aprimoramento automático (enhance) de equipamentos equipados usando itens doadores.
 * @module RiftStreamEnhance
 */
(() => {
  const { EQUIPMENT_SLOTS, MAX_CONSUMED_PER_BATCH } = window.RiftStreamConstants;
  const { supportsRarityForSlot, extractGoldOnly } = window.RiftStreamHelpersCore;
  const { resolveLuckScrollConfig } = window.RiftStreamHelpersScrolls;

  /**
   * Verifica se um slot de equipamento está habilitado para aprimoramento.
   * @param {string} slot Slot (`armor`, `helmet`, `weapon`, `ring`).
   * @param {Record<string, boolean>} enhanceSlotsEnabled Mapa de slots habilitados.
   * @returns {boolean} Verdadeiro se elegível.
   */
  function isSlotSelectedForEnhance(slot, enhanceSlotsEnabled) {
    return Boolean(enhanceSlotsEnabled[slot]);
  }

  /**
   * Retorna os itens equipados elegíveis ordenados conforme `EQUIPMENT_SLOTS`.
   * @param {Array<Object>} items Inventário do personagem.
   * @param {Record<string, boolean>} enhanceSlotsEnabled Mapa de slots habilitados.
   * @returns {Array<Object>} Lista de alvos equipados.
   */
  function getEquippedTargets(items, enhanceSlotsEnabled) {
    if (!Array.isArray(items)) return [];
    const bySlot = new Map();
    for (const item of items) {
      if (!item || !item.id || item.equipped !== true) continue;
      if (!EQUIPMENT_SLOTS.includes(item.slot)) continue;
      if (!isSlotSelectedForEnhance(item.slot, enhanceSlotsEnabled)) continue;
      if (!bySlot.has(item.slot)) bySlot.set(item.slot, item);
    }
    return EQUIPMENT_SLOTS.map((slot) => bySlot.get(slot)).filter(Boolean);
  }

  /**
   * Seleciona doadores compatíveis até o limite do lote configurado.
   * @param {Array<Object>} items Inventário completo.
   * @param {Object} targetItem Item equipado alvo.
   * @param {Set<string>} usedConsumedIds IDs já consumidos nesta execução.
   * @param {number} maxDonorRarity Raridade máxima permitida para doadores.
   * @param {Object} ctx Contexto compartilhado do bot.
   * @returns {Array<Object>} Itens doadores selecionados.
   */
  function pickAvailableConsumedItems(items, targetItem, usedConsumedIds, maxDonorRarity, ctx) {
    if (!Array.isArray(items) || !targetItem || !targetItem.id || !targetItem.slot) return [];
    const consumedItems = [];

    for (const item of items) {
      if (!item || !item.id) continue;
      if (item.id === targetItem.id) continue;
      if (window.RiftWorkshop?.blocked(item.id) || !window.RiftStreamHelpersCore.safeDonor(item)) continue;
      if (item.slot !== targetItem.slot) continue;
      if (resolveLuckScrollConfig(item)) continue;
      if (
        ctx.isItemUnavailable(item.id) ||
        usedConsumedIds.has(item.id) ||
        consumedItems.some((i) => i.id === item.id)
      )
        continue;

      const rarity = Number(item.rarity);
      if (Number.isNaN(rarity) || rarity > maxDonorRarity) continue;
      if (!supportsRarityForSlot(rarity, item.slot)) continue;

      consumedItems.push(item);
      if (consumedItems.length >= Math.min(30, ctx.getState?.().options?.batch || MAX_CONSUMED_PER_BATCH))
        break;
    }

    return consumedItems;
  }

  /**
   * Executa o ciclo round-robin de preview e enhance nos equipamentos habilitados enquanto houver gold e doadores.
   * @param {Object} character Snapshot do personagem.
   * @param {number} epoch Época atual da sessão.
   * @param {Object} ctx Contexto compartilhado do bot.
   * @param {{ isEnhancingItems: boolean }} locks Controle de concorrência.
   * @returns {Promise<void>}
   */
  async function runEquipmentEnhanceLoop(character, epoch, ctx, locks) {
    const { exclusive, roundRobin, request, withReservations } = window.RiftAutomation;
    const state = ctx.getState();
    const active = () => state.autoEnhance && ctx.isEpochCurrent(epoch);
    if (!active() || !Number.isFinite(extractGoldOnly(state.lastCharacterSnapshot ?? character))) return;
    return exclusive(locks, "isEnhancingItems", async () => {
      const used = new Set();
      for (let pass = 0; pass < 20 && active(); pass++) {
        const snapshot = state.lastCharacterSnapshot;
        if (!snapshot) break;
        const targets = getEquippedTargets(snapshot.items, state.enhanceSlotsEnabled);
        let executed = false;
        for (const { value: target, next } of roundRobin(targets, state.enhanceRoundRobinIndex)) {
          if (!active() || !state.lastCharacterSnapshot) return;
          const donors = pickAvailableConsumedItems(
            state.lastCharacterSnapshot.items,
            target,
            used,
            state.maxDonorRarity,
            ctx
          );
          if (!donors.length) continue;
          const payload = { targetId: target.id, donorIds: donors.map((d) => d.id) };
          const seq = state.snapshotSeq;
          const preview = await request(ctx, epoch, "ENHANCE_PREVIEW", { payload, seq });
          if (preview.aborted || !active() || seq !== state.snapshotSeq) return;
          const cost = preview.body?.gold;
          if (!preview.ok || !window.RiftPlan.canSpend(state, cost)) continue;
          ctx.markItemsInflight(payload.donorIds);
          const result = await withReservations(
            ctx,
            epoch,
            () => payload.donorIds,
            () => request(ctx, epoch, "ENHANCE_EXECUTE", { payload, cost, seq })
          );
          if (!result.ok || !ctx.isEpochCurrent(epoch)) return;
          ctx.markItemsConsumed(payload.donorIds);
          for (const id of payload.donorIds) used.add(id);
          ctx.setState({ enhanceRoundRobinIndex: next });
          executed = true;
        }
        if (!executed) break;
      }
    });
  }

  window.RiftStreamEnhance = {
    getEquippedTargets,
    pickAvailableConsumedItems,
    runEquipmentEnhanceLoop
  };
})();
