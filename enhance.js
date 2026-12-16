/**
 * @fileoverview Aprimoramento automático (enhance) de equipamentos equipados usando itens doadores.
 * @module RiftStreamEnhance
 */
(() => {
  const { EQUIPMENT_SLOTS, MAX_CONSUMED_PER_BATCH } = window.RiftStreamConstants;
  const { getRarityName, supportsRarityForSlot, extractGoldOnly } = window.RiftStreamHelpersCore;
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
   * Seleciona até `MAX_CONSUMED_PER_BATCH` itens doadores compatíveis para sacrificar no enhance.
   * @param {Array<Object>} items Inventário completo.
   * @param {Object} targetItem Item equipado alvo.
   * @param {Set<string>} usedConsumedIds IDs já consumidos nesta execução.
   * @param {number} maxConsumedRarity Raridade máxima permitida para doadores.
   * @param {Object} ctx Contexto compartilhado do bot.
   * @returns {Array<Object>} Itens doadores selecionados.
   */
  function pickAvailableConsumedItems(items, targetItem, usedConsumedIds, maxConsumedRarity, ctx) {
    if (!Array.isArray(items) || !targetItem || !targetItem.id || !targetItem.slot) return [];
    const consumedItems = [];

    for (const item of items) {
      if (!item || !item.id) continue;
      if (item.id === targetItem.id) continue;
      if (window.RiftWorkshop?.blocked(item.id) || !window.RiftStreamHelpersCore.safeDonor(item)) continue;
      if (item.slot !== targetItem.slot) continue;
      if (resolveLuckScrollConfig(item)) continue;
      if (ctx.isItemUnavailable(item.id) || usedConsumedIds.has(item.id) || consumedItems.some(i => i.id === item.id)) continue;

      const rarity = Number(item.rarity);
      if (Number.isNaN(rarity) || rarity > maxConsumedRarity) continue;
      if (!supportsRarityForSlot(rarity, item.slot)) continue;

      consumedItems.push(item);
      if (consumedItems.length >= Math.min(30,ctx.getState?.().options?.batch || MAX_CONSUMED_PER_BATCH)) break;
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
    const state = ctx.getState();
    if (!state.autoEnhance || !ctx.isEpochCurrent(epoch)) return;
    if (locks.isEnhancingItems) return;

    let items = Array.isArray(character?.items) ? character.items : null;
    let currentGold = extractGoldOnly(character) ?? extractGoldOnly(state.lastCharacterSnapshot);
    if (!items || typeof currentGold !== "number" || Number.isNaN(currentGold)) return;

    let targets = getEquippedTargets(items, state.enhanceSlotsEnabled);
    if (targets.length === 0) return;

    locks.isEnhancingItems = true;
    const usedConsumedIds = new Set();

    try {
      for (let pass = 0; pass < 20 && ctx.getState().autoEnhance && ctx.isEpochCurrent(epoch); pass++) {
        const latest = ctx.getState().lastCharacterSnapshot;
        if (!latest) break;
        items = latest.items;
        currentGold = latest.gold;
        targets = getEquippedTargets(items, state.enhanceSlotsEnabled);
        if (!targets.length) break;
        let executedInPass = false;
        const roundRobinBase = ctx.getState().enhanceRoundRobinIndex;

        for (let offset = 0; offset < targets.length; offset++) {
          if (!ctx.getState().autoEnhance || !ctx.isEpochCurrent(epoch)) break;

          const idx = (roundRobinBase + offset) % targets.length;
          const latest = ctx.getState().lastCharacterSnapshot;
          if (!latest) return;
          items = latest.items;
          currentGold = latest.gold;
          const target = targets[idx];
          const consumedItems = pickAvailableConsumedItems(
            items,
            target,
            usedConsumedIds,
            state.maxConsumedRarity,
            ctx
          );

          if (consumedItems.length === 0) continue;

          const payload = {
            targetId: target.id,
            donorIds: consumedItems.map((d) => d.id)
          };

          const seq=state.snapshotSeq;
          const previewRes = await ctx.postAndWait(
            "RIFTSTREAM_ENHANCE_PREVIEW",
            "RIFTSTREAM_ENHANCE_PREVIEW_RESULT",
            { payload },
            10000,
            epoch
          );

          if (ctx.checkUnauthorizedResult(previewRes)) return;
          if (!ctx.isEpochCurrent(epoch) || previewRes.aborted) {
            ctx.logInfo("Enhance interrompido.");
            return;
          }

          if (previewRes.error || !previewRes.ok || !previewRes.body) {
            ctx.logError(
              `Falha no preview de enhance (${target.slot} - ${target.name || target.id}):`,
              previewRes.error || previewRes.body
            );
            continue;
          }

          const preview = previewRes.body;
          const cost = preview?.gold;

          if (!Number.isFinite(cost) || cost < 0) {
              ctx.logError("Preview de enhance retornou custo inválido:", preview);
              continue;
          }

          ctx.logInfo(
            `Preview enhance [${target.slot}] ${target.name || target.id}: custo=${cost}, gold=${currentGold}, consumidos=${consumedItems.length} (slot=${target.slot})`,
            preview
          );

          if (seq!==state.snapshotSeq || currentGold-(state.options?.reserve||0) < cost) {
            ctx.logInfo(
              `Gold insuficiente para enhance em [${target.slot}] (necessário ${cost}, disponível ${currentGold}).`
            );
            continue;
          }

          ctx.markItemsInflight(payload.donorIds);
          const execRes = await ctx.postAndWait(
            "RIFTSTREAM_ENHANCE_EXECUTE",
            "RIFTSTREAM_ENHANCE_EXECUTE_RESULT",
            { payload, cost, seq },
            10000,
            epoch
          );

          if (ctx.checkUnauthorizedResult(execRes)) {
            ctx.releaseItemsInflight(payload.donorIds);
            return;
          }

          if (!ctx.isEpochCurrent(epoch) || execRes.aborted) {
            ctx.releaseItemsInflight(payload.donorIds);
            ctx.logInfo("Execução de enhance interrompida.");
            return;
          }

          if (execRes.error || !execRes.ok) {
            // Em timeout, a API pode ter concluído a operação: manter os itens bloqueados
            // até o inventário confirmar o estado ou o TTL de segurança expirar.
            if (!execRes.outcomeUnknown) ctx.releaseItemsInflight(payload.donorIds);
            ctx.logError(
              `Falha ao executar enhance (${target.slot} - ${target.name || target.id}):`,
              execRes.error || execRes.body
            );
            return;
          }

          ctx.markItemsConsumed(payload.donorIds);
          payload.donorIds.forEach((id) => usedConsumedIds.add(id));
          const latestSnap = ctx.getState().lastCharacterSnapshot;
          if (!latestSnap) return;
          currentGold = latestSnap.gold;
          executedInPass = true;
          ctx.setState({ enhanceRoundRobinIndex: (idx + 1) % targets.length });

          ctx.logInfo(
            `Enhance executado [${target.slot}] ${target.name || target.id} (custo ${cost}, gold restante ${currentGold}):`,
            execRes.body
          );
        }

        if (!executedInPass) {
          ctx.logInfo(
            `Ciclo de enhance encerrado (gold=${currentGold}, raridade máx consumidos=${getRarityName(state.maxConsumedRarity)}).`
          );
          break;
        }
      }
    } finally {
      locks.isEnhancingItems = false;
    }
  }

  window.RiftStreamEnhance = {
    getEquippedTargets,
    pickAvailableConsumedItems,
    runEquipmentEnhanceLoop
  };
})();
