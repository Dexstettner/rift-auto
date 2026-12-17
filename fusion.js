/**
 * @fileoverview Agrupamento de equipamentos elegíveis e montagem de lotes para fusão automática.
 * @module RiftStreamFusion
 */
(() => {
  const retryAfter = new Map();
  /**
   * Evita reenviar transições que o servidor ainda não suporta.
   * @param {object} batch Lote enviado.
   * @param {number} status Código HTTP da resposta.
   */
  function noteRejection(batch, status) {
    if (batch.rarity === 7 && ["helmet", "armor"].includes(batch.slot) && [400, 422].includes(status))
      retryAfter.set(batch.slot, Date.now() + 300000);
  }

  const { EQUIPMENT_SLOTS, DEFAULT_MAX_FUSE_RARITY } = window.RiftStreamConstants;
  const { clampRarity, supportsRarityForSlot, normalizeFusionRarity, getRequiredCountByFusionBucket } =
    window.RiftStreamHelpersCore;
  const {
    resolveLuckScrollConfig,
    extractAvailableScrollPool,
    pickScrollFromPool,
    getAllowedScrollForItemFusion
  } = window.RiftStreamHelpersScrolls;

  /**
   * @typedef {Object} FusionBatch
   * @property {string} slot Slot dos itens do lote.
   * @property {number} rarity Raridade normalizada do lote.
   * @property {number|null} [estimatedChance] Previsão de sucesso de 0 a 1 para classificar a chamada localmente.
   * @property {string[]} itemIds IDs dos itens selecionados para fusão.
   * @property {string|null} scrollItemId ID do pergaminho anexado ou `null`.
   * @property {string|null} scrollName Nome do pergaminho anexado ou `null`.
   */

  /**
   * Agrupa itens não equipados por slot e raridade normalizada e monta os lotes prontos para disparo.
   * @param {Object|Array} characterOrItems Objeto do personagem ou lista de itens.
   * @param {Object} ctx Contexto de estado e rastreamento do bot.
   * @param {number} [limit=Infinity] Máximo de lotes a reservar.
   * @returns {FusionBatch[]} Lista de lotes elegíveis para fusão.
   */
  function buildFusionBatches(characterOrItems, ctx, limit = Infinity) {
    const { maxFuseRarity, fuseSlotsEnabled = {} } = ctx.getState();

    const seen = new Set();
    const items = Array.isArray(characterOrItems)
      ? characterOrItems
      : Array.isArray(characterOrItems?.items)
        ? characterOrItems.items
        : [];

    const groupedBySlotAndRarity = new Map();
    const clampedMaxFuse = clampRarity(maxFuseRarity, DEFAULT_MAX_FUSE_RARITY);

    for (const item of items) {
      if (!item || !item.id || !EQUIPMENT_SLOTS.includes(item.slot) || seen.has(item.id)) continue;
      seen.add(item.id);
      if (!fuseSlotsEnabled[item.slot]) continue;
      if (window.RiftWorkshop?.blocked(item.id) || !window.RiftStreamHelpersCore.safeDonor(item)) continue;
      if (resolveLuckScrollConfig(item)) continue;
      if (ctx.isItemUnavailable(item.id)) continue;

      const rawRarity = Number(item.rarity);
      if (Number.isNaN(rawRarity)) continue;
      if (!supportsRarityForSlot(rawRarity, item.slot)) continue;

      const fusionRarity = normalizeFusionRarity(rawRarity, item.slot);
      if (typeof fusionRarity !== "number" || fusionRarity > clampedMaxFuse) continue;

      if (fusionRarity === 7 && retryAfter.get(item.slot) > Date.now()) continue;
      const requiredCount = getRequiredCountByFusionBucket(fusionRarity);
      if (!window.RiftStreamHelpersCore.forgeTarget(fusionRarity, item.slot) || !requiredCount) continue;

      const groupKey = `${item.slot}::${fusionRarity}`;
      if (!groupedBySlotAndRarity.has(groupKey)) {
        groupedBySlotAndRarity.set(groupKey, {
          slot: item.slot,
          rarity: fusionRarity,
          requiredCount,
          items: []
        });
      }

      groupedBySlotAndRarity.get(groupKey).items.push(item);
    }

    const scrollPool = extractAvailableScrollPool(characterOrItems, ctx);
    const reservedScrollCounts = new Map();
    const batches = [];

    for (const group of groupedBySlotAndRarity.values()) {
      const availableGroupItems = group.items.filter((i) => !ctx.isItemUnavailable(i.id));
      if (availableGroupItems.length >= group.requiredCount) {
        availableGroupItems.sort(
          (a, b) => (ctx.getState().options?.cheap ? 1 : -1) * (a.itemLevel - b.itemLevel)
        );
        const selected = availableGroupItems.slice(0, group.requiredCount);
        const selectedIds = selected.map((i) => i.id);

        ctx.markItemsInflight(selectedIds);

        let scrollItemId = null;
        let scrollName = null;
        const allowedScrollKey =
          group.rarity < 3 ? "none" : getAllowedScrollForItemFusion(group.rarity, group.slot, ctx);
        const pickedScroll = pickScrollFromPool(scrollPool, allowedScrollKey, reservedScrollCounts, ctx);
        if (pickedScroll) {
          scrollItemId = pickedScroll.id;
          scrollName = pickedScroll.name;
        }

        batches.push({
          slot: group.slot,
          rarity: group.rarity,
          itemIds: selectedIds,
          scrollItemId,
          scrollName
        });
        if (batches.length >= limit) break;
      }
    }

    return batches;
  }

  /**
   * Recalcula um lote após cada resposta, sem reutilizar insumos de um inventário anterior.
   * @param {number} epoch Sessão do personagem.
   * @param {object} ctx Contexto do bot.
   * @param {object} locks Travas da aba.
   * @returns {Promise<void>}
   */
  function runForgeLoop(epoch, ctx, locks) {
    const { exclusive, request, withReservations } = window.RiftAutomation;
    return exclusive(locks, "isForging", async () => {
      for (let i = 0; i < 20 && ctx.isEpochCurrent(epoch); i++) {
        const state = ctx.getState();
        if (!state.autoFuse || !state.lastCharacterSnapshot) break;
        const batch = buildFusionBatches(state.lastCharacterSnapshot, ctx, 1)[0];
        if (!batch) break;
        const result = await withReservations(
          ctx,
          epoch,
          () => [...batch.itemIds, batch.scrollItemId],
          async () => {
            if (!(await window.RiftPlan.plan(ctx, epoch, batch)) || !ctx.getState().autoFuse) return null;
            const { slot, rarity, estimatedChance, cost, seq, itemIds, scrollItemId } = batch;
            return request(
              ctx,
              epoch,
              "TRIGGER_FUSE",
              { slot, rarity, estimatedChance, cost, seq, payload: { itemIds, scrollItemId } },
              15000
            );
          }
        );
        if (!result || result.aborted || !ctx.isEpochCurrent(epoch)) break;
        if (!result.ok) {
          noteRejection(batch, result.status);
          break;
        }
        ctx.markItemsConsumed(batch.itemIds);
        const outcome = window.RiftStreamHelpersCore.outcome(result.body);
        ctx.logInfo("Forja", outcome, result.body?.chance);
        if (outcome === "indeterminado") {
          ctx.invalidateSnapshot();
          break;
        }
      }
    });
  }

  window.RiftStreamFusion = {
    runForgeLoop,
    noteRejection,
    buildFusionBatches
  };
})();
