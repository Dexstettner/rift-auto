import { timing } from "../shared/modules/policy.js";
/**
 * @fileoverview Agrupamento de equipamentos elegíveis e montagem de lotes para fusão automática.
 * @module RiftStreamFusion
 */
(() => {
  const retryAfter = new Map();
  /**
   * Pausa somente a combinação de slot e raridade rejeitada.
   * @param {object} batch Lote enviado.
   * @param {number} status Código HTTP da resposta.
   */
  function noteRejection(batch, status) {
    if ([400, 422].includes(status))
      retryAfter.set(batch.slot + "::" + batch.rarity, Date.now() + timing.retryCap);
  }

  const { EQUIPMENT_SLOTS } = window.RiftStreamConstants;
  const { forgeBucket, getRequiredCountByFusionBucket } = window.RiftStreamHelpersCore;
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
   * @property {boolean} protectedForge Biblioteca selecionada para esta tentativa.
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

    for (const item of items) {
      if (
        !item ||
        !item.id ||
        (!EQUIPMENT_SLOTS.includes(item.slot) && item.slot !== "cosmetic") ||
        seen.has(item.id)
      )
        continue;
      seen.add(item.id);
      if (!(item.slot === "cosmetic" ? ctx.getState().options?.auras : fuseSlotsEnabled[item.slot])) continue;
      if (window.RiftWorkshop?.blocked(item.id)) continue;
      if (resolveLuckScrollConfig(item)) continue;
      if (ctx.isItemUnavailable(item.id)) continue;

      if (window.RiftDecisions?.reserved(ctx.getState(), item, "autoFuse")) continue;
      const fusionRarity = forgeBucket(
        item,
        window.RiftDecisions?.limit(ctx.getState(), "maxFuseRarity", item.slot) ?? maxFuseRarity
      );
      if (
        fusionRarity == null ||
        window.RiftDiagnostics?.blocked("TRIGGER_FUSE", { slot: item.slot, rarity: fusionRarity })
      )
        continue;

      if (retryAfter.get(item.slot + "::" + fusionRarity) > Date.now()) continue;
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

    const groups = [...groupedBySlotAndRarity.values()];
    const options = ctx.getState().options;
    const price = (g) =>
      window.RiftPlan.cost(
        g.items.slice(0, g.requiredCount),
        window.RiftStreamHelpersCore.forgeTarget(g.rarity, g.slot)
      );
    for (const g of groups) g.items.sort((a, b) => (options?.cheap ? 1 : -1) * (a.itemLevel - b.itemLevel));
    if (options?.forgeOrder)
      groups.sort(
        (a, b) => window.RiftPlan.score(b, options, price) - window.RiftPlan.score(a, options, price)
      );
    for (const group of groups) {
      const availableGroupItems = group.items.filter((i) => !ctx.isItemUnavailable(i.id));
      if (availableGroupItems.length >= group.requiredCount) {
        const selected = availableGroupItems.slice(0, group.requiredCount);
        const selectedIds = selected.map((i) => i.id);

        ctx.markItemsInflight(selectedIds);

        let scrollItemId = null;
        let scrollName = null;
        const allowedScrollKey =
          group.rarity < 3 ? "none" : getAllowedScrollForItemFusion(group.rarity, group.slot, ctx);
        const S = window.RiftStreamHelpersScrolls,
          o = ctx.getState().options;
        const cover =
          (!o?.shieldPrice || price(group) >= o.shieldPrice) &&
          S.enabled(ctx.getState(), group.rarity, group.slot)
            ? S.shield(characterOrItems, ctx)
            : null;
        const pickedScroll =
          (o?.preferProtection && cover) ||
          pickScrollFromPool(scrollPool, allowedScrollKey, reservedScrollCounts, ctx) ||
          cover;
        if (cover && pickedScroll === cover) ctx.markItemsInflight([cover.id]);
        if (pickedScroll) {
          scrollItemId = pickedScroll.id;
          scrollName = pickedScroll.name;
        }

        batches.push({
          slot: group.slot,
          rarity: group.rarity,
          itemIds: selectedIds,
          scrollItemId,
          scrollName,
          protectedForge: Boolean(cover && pickedScroll === cover)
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
        if (
          window.RiftDecisions?.paused(state, "autoFuse") ||
          !state.autoFuse ||
          !state.lastCharacterSnapshot
        )
          break;
        if ([2, 3].includes(state.options?.forgeOrder)) {
          const probe = buildFusionBatches(
            state.lastCharacterSnapshot,
            { ...ctx, markItemsInflight() {} },
            Infinity
          );
          if (
            probe.length > 1 &&
            probe.some((b) => b.rarity >= 3) &&
            !(await window.RiftPlan.loadOdds(ctx, epoch))
          )
            break;
        }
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
              {
                slot,
                rarity,
                estimatedChance,
                cost,
                seq,
                protectedForge: batch.protectedForge,
                payload: { itemIds, scrollItemId }
              },
              timing.transport
            );
          }
        );
        if (result && ctx.isEpochCurrent(epoch)) window.RiftPlan.invalidate?.(result.ok ? result.body : null);
        if (!result || result.aborted || !ctx.isEpochCurrent(epoch)) break;
        if (!result.ok) {
          noteRejection(batch, result.status);
          break;
        }
        if (batch.rarity >= 3) {
          if (result.body?.success === false) state.forgeLosses = (state.forgeLosses || 0) + 1;
          else if (window.RiftStreamHelpersCore.outcome(result.body) === "sucesso") state.forgeLosses = 0;
          if (state.options?.lossLimit && state.forgeLosses >= state.options.lossLimit)
            window.RiftControl?.reason("forge", "Limite de perdas atingido. Retome em Estratégias.");
        }
        if (result.body?.itemsKept === true) {
          ctx.logInfo("Falha protegida", batch.slot);
          if (!window.RiftStreamHelpersCore.extractInventorySnapshot(result.body)) ctx.invalidateSnapshot();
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
