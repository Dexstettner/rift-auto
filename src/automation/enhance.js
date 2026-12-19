/**
 * @fileoverview Aprimoramento automático (enhance) de equipamentos equipados usando itens doadores.
 * @module RiftStreamEnhance
 */
(() => {
  const { EQUIPMENT_SLOTS, MAX_CONSUMED_PER_BATCH } = window.RiftStreamConstants;
  const { supportsRarityForSlot } = window.RiftStreamHelpersCore;
  const { resolveLuckScrollConfig } = window.RiftStreamHelpersScrolls;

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
      if (!item || !item.id || item.equipped !== true || window.RiftDiagnostics?.unsafe(item.id)) continue;
      if (!EQUIPMENT_SLOTS.includes(item.slot)) continue;
      if (!enhanceSlotsEnabled[item.slot]) continue;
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
      if (
        Number.isNaN(rarity) ||
        rarity >
          (window.RiftDecisions?.limit(ctx.getState(), "maxDonorRarity", item.slot) ?? maxDonorRarity) ||
        window.RiftDecisions?.reserved(ctx.getState(), item, "autoEnhance")
      )
        continue;
      if (!supportsRarityForSlot(rarity, item.slot)) continue;

      consumedItems.push(item);
      if (consumedItems.length >= Math.min(30, ctx.getState?.().options?.batch || MAX_CONSUMED_PER_BATCH))
        break;
    }

    return consumedItems;
  }

  /**
   * Executa o ciclo round-robin de preview e enhance nos equipamentos habilitados enquanto houver gold e doadores.
   * @param {number} epoch Época atual da sessão.
   * @param {Object} ctx Contexto compartilhado do bot.
   * @param {{ isEnhancingItems: boolean }} locks Controle de concorrência.
   * @returns {Promise<void>}
   */
  async function runEquipmentEnhanceLoop(epoch, ctx, locks) {
    const { exclusive, roundRobin, request, withReservations } = window.RiftAutomation;
    const state = ctx.getState();
    const active = () =>
      state.autoEnhance && !window.RiftDecisions?.paused(state, "autoEnhance") && ctx.isEpochCurrent(epoch);
    if (!active() || !Number.isFinite(state.lastCharacterSnapshot?.gold)) return;
    return exclusive(locks, "isEnhancingItems", async () => {
      const used = new Set();
      for (let pass = 0; pass < 20 && active(); pass++) {
        const snapshot = state.lastCharacterSnapshot;
        if (!snapshot) break;
        const targets = getEquippedTargets(snapshot.items, state.enhanceSlotsEnabled);
        let executed = false;
        for (const { value: target, next } of roundRobin(targets, state.enhanceRoundRobinIndex)) {
          if (!active() || !state.lastCharacterSnapshot) return;
          if (window.RiftDiagnostics?.blocked("ENHANCE_EXECUTE", { slot: target.slot })) continue;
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
          if (!preview.ok || !window.RiftPlan.canSpend(state, cost)) {
            window.RiftControl?.reason(
              "enhance",
              preview.ok ? "Reserva ou saldo insuficiente" : "Prévia indisponível"
            );
            continue;
          }
          ctx.markItemsInflight(payload.donorIds);
          const result = await withReservations(
            ctx,
            epoch,
            () => payload.donorIds,
            () => request(ctx, epoch, "ENHANCE_EXECUTE", { payload, cost, seq, slot: target.slot })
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
