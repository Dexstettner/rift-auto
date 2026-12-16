/**
 * @fileoverview Utilitários de detecção, pool, reserva e regras de elegibilidade de Pergaminhos de Sorte.
 * @module RiftStreamHelpersScrolls
 */
(() => {
  const { LUCK_SCROLL_CONFIGS, MIN_ELIGIBLE_ITEM_SCROLL_RARITY } = window.RiftStreamConstants;
  const { supportsRarityForSlot, normalizeFusionRarity } = window.RiftStreamHelpersCore;

  /**
   * Identifica a configuração de Pergaminho de Sorte correspondente a um item do inventário.
   * @param {Object} item Item do inventário ou consumível.
   * @returns {import("./constants.js").LuckScrollConfig|null} Configuração do pergaminho ou `null`.
   */
  function resolveLuckScrollConfig(item) {
    if (!item || typeof item !== "object") return null;

    const lowerName = typeof item.name === "string" ? item.name.trim().toLowerCase() : "";
    const isScrollKindOrSlot =
      item.kind === "luckscroll" ||
      lowerName.includes("pergaminho") ||
      lowerName.includes("scroll");

    if (!isScrollKindOrSlot) return null;

    for (const cfg of LUCK_SCROLL_CONFIGS) {
      if (cfg.names.includes(lowerName)) return cfg;
    }

    const bonusNum = Number(item.bonus);
    if (!Number.isNaN(bonusNum) && bonusNum > 0) {
      const normalizedBonus = bonusNum > 1 ? bonusNum / 100 : bonusNum;
      const byBonus = LUCK_SCROLL_CONFIGS.find(
        (cfg) => Math.abs(cfg.bonus - normalizedBonus) < 0.001
      );
      if (byBonus) return byBonus;
    }

    const rarityNum = Number(item.rarity);
    if (!Number.isNaN(rarityNum)) {
      const byRarity = LUCK_SCROLL_CONFIGS.find((cfg) => cfg.rarity === rarityNum);
      if (byRarity) return byRarity;
    }

    if (item.kind === "luckscroll" || lowerName.includes("pergaminho de sorte")) {
      return {
        key: "normal_10",
        tier: 1,
        rarity: rarityNum || 4,
        bonus: 0.1,
        label: item.name || "Pergaminho de Sorte",
        names: lowerName ? [lowerName] : []
      };
    }

    return null;
  }

  /**
   * Extrai todos os Pergaminhos de Sorte disponíveis (não equipados e não indisponíveis) ordenados por bônus.
   * @param {Object|Array} characterOrItems Objeto do personagem ou lista de itens.
   * @param {Object} ctx Contexto de rastreamento do bot.
   * @returns {Array<Object>} Pool ordenado de pergaminhos utilizáveis.
   */
  function extractAvailableScrollPool(characterOrItems, ctx) {
    const items = Array.isArray(characterOrItems)
      ? characterOrItems
      : Array.isArray(characterOrItems?.items)
        ? characterOrItems.items
        : [];

    const extraConsumables =
      !Array.isArray(characterOrItems) && Array.isArray(characterOrItems?.consumables)
        ? characterOrItems.consumables
        : [];

    const pool = [];
    const seen = new Set();
    for (const item of [...items, ...extraConsumables]) {
      if (!item || !item.id || item.equipped || item.favorite || seen.has(item.id)) continue;
      seen.add(item.id);
      if (ctx.isItemUnavailable(item.id)) continue;

      if (item.slot!=="consumable" || item.kind!=="luckscroll") continue;
      const cfg = resolveLuckScrollConfig(item);
      if (!cfg) continue;

      const count = Number(item.count ?? item.quantity ?? 1);
      if (!Number.isFinite(count) || count <= 0) continue;
      pool.push({
        id: item.id,
        name: item.name || cfg.label,
        rarity: Number(item.rarity ?? cfg.rarity),
        bonus: Number(item.bonus ?? cfg.bonus),
        config: cfg,
        remainingCount: count
      });
    }

    pool.sort((a, b) => b.bonus - a.bonus || b.rarity - a.rarity);
    return pool;
  }

  /**
   * Seleciona e reserva uma unidade de pergaminho do pool compatível com a chave permitida.
   * @param {Array<Object>} pool Pool de pergaminhos disponíveis.
   * @param {string} allowedScrollKey Chave permitida (`"none"`, `"any"` ou chave específica).
   * @param {Map<string, number>} reservedCounts Mapa de reservas por ID de item.
   * @param {Object} ctx Contexto de execução do bot.
   * @returns {Object|null} Entrada do pergaminho selecionado ou `null`.
   */
  function pickScrollFromPool(pool, allowedScrollKey, reservedCounts, ctx) {
    if (!Array.isArray(pool) || pool.length === 0) return null;
    if (!allowedScrollKey || allowedScrollKey === "none") return null;

    const { allowAnyScrollEverywhere } = ctx.getState();
    const useAny = allowAnyScrollEverywhere || allowedScrollKey === "any";

    for (const entry of pool) {
      if (!entry || !entry.id || ctx.isItemUnavailable(entry.id)) continue;
      const alreadyUsed = reservedCounts.get(entry.id) || 0;
      if (alreadyUsed >= entry.remainingCount) continue;
      if (!useAny && entry.config.key !== allowedScrollKey) continue;

      reservedCounts.set(entry.id, alreadyUsed + 1);
      ctx.markItemsInflight([entry.id]);
      return entry;
    }
    return null;
  }

  /**
   * Libera a reserva de um pergaminho caso a requisição falhe ou seja abortada.
   * @param {string} scrollId ID do pergaminho reservado.
   * @param {Map<string, number>} reservedCounts Mapa de reservas ativas.
   * @param {Object} ctx Contexto de execução do bot.
   * @returns {void}
   */
  function releaseScrollReservation(scrollId, reservedCounts, ctx) {
    if (!scrollId || !reservedCounts) return;
    const prev = reservedCounts.get(scrollId) || 0;
    if (prev <= 1) {
      reservedCounts.delete(scrollId);
      ctx.releaseItemsInflight([scrollId]);
    } else {
      reservedCounts.set(scrollId, prev - 1);
    }
  }

  /**
   * Verifica se uma fusão de item é elegível ao uso de Pergaminho de Sorte.
   * @param {number} batchRarity Raridade do lote.
   * @param {string|null} [slot=null] Slot do equipamento.
   * @returns {boolean} Verdadeiro se a raridade normalizada for >= `MIN_ELIGIBLE_ITEM_SCROLL_RARITY`.
   */
  function isItemFusionEligibleForScroll(batchRarity, slot = null) {
    const normalizedBatchRarity = normalizeFusionRarity(batchRarity, slot);
    if (typeof normalizedBatchRarity !== "number") return false;
    if (!supportsRarityForSlot(normalizedBatchRarity, slot)) return false;
    return normalizedBatchRarity >= MIN_ELIGIBLE_ITEM_SCROLL_RARITY;
  }

  /**
   * Determina qual chave de pergaminho pode ser usada em uma fusão de item.
   * @param {number} batchRarity Raridade do lote.
   * @param {string} slot Slot do equipamento.
   * @param {Object} ctx Contexto do bot.
   * @returns {string} Chave de pergaminho (`"none"`, `"any"` ou específica).
   */
  function getAllowedScrollForItemFusion(batchRarity, slot, ctx) {
    const { useLuckScroll, minScrollRarity, allowAnyScrollEverywhere, itemScrollMap } =
      ctx.getState();

    if (!useLuckScroll) return "none";
    if (!isItemFusionEligibleForScroll(batchRarity, slot)) return "none";

    const normalizedBatchRarity = normalizeFusionRarity(batchRarity, slot);
    const effectiveMinRarity = Math.max(
      MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
      normalizeFusionRarity(minScrollRarity, slot) ?? MIN_ELIGIBLE_ITEM_SCROLL_RARITY
    );

    if (normalizedBatchRarity < effectiveMinRarity) return "none";
    if (allowAnyScrollEverywhere) return "any";
    return itemScrollMap[normalizedBatchRarity] || "any";
  }

  /**
   * Determina qual chave de pergaminho pode ser usada na fusão de gemas de tier alto.
   * @param {number} fromTier Tier de origem (`0` para Suprema, `5` para Prismática).
   * @param {Object} ctx Contexto do bot.
   * @returns {string} Chave de pergaminho (`"none"`, `"any"` ou específica).
   */
  function getAllowedScrollForHighGem(fromTier, ctx) {
    const stage = window.RiftStreamConstants.getHighGemStage(fromTier);
    const state = ctx.getState();
    if (!stage || !state[stage.scroll]) return "none";
    const choice = state.gemScrollMap?.[stage.key] || "any";
    if (choice === "none") return "none";
    return state.allowAnyScrollEverywhere ? "any" : choice;
  }

  window.RiftStreamHelpersScrolls = {
    resolveLuckScrollConfig,
    extractAvailableScrollPool,
    pickScrollFromPool,
    releaseScrollReservation,
    isItemFusionEligibleForScroll,
    getAllowedScrollForItemFusion,
    getAllowedScrollForHighGem
  };
})();
