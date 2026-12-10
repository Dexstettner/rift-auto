(() => {
  const {
    GEM_ORDER,
    GEM_PT_NAMES,
    GEM_TIER_LABELS,
    RARITY_LABELS,
    MIN_RARITY,
    MAX_RARITY,
    CELESTIAL_RARITY,
    LUCK_SCROLL_CONFIGS,
    MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
    DEFAULT_MAX_FUSE_RARITY
  } = window.RiftStreamConstants;

  function clampRarity(value, fallback = DEFAULT_MAX_FUSE_RARITY) {
    const num = Number(value);
    if (Number.isNaN(num)) return fallback;
    return Math.min(MAX_RARITY, Math.max(MIN_RARITY, num));
  }

  function supportsRarityForSlot(rarity, slot) {
    if (typeof rarity !== "number" || Number.isNaN(rarity)) return false;
    if (rarity === CELESTIAL_RARITY) {
      return slot === "weapon";
    }
    return rarity >= MIN_RARITY && rarity < CELESTIAL_RARITY;
  }

  function getRarityName(rarity) {
    if (typeof rarity !== "number" || !(rarity in RARITY_LABELS)) {
      return "Desconhecida";
    }
    return RARITY_LABELS[rarity];
  }

  function formatGemTierLabel(gemType, tier) {
    const stone = GEM_PT_NAMES[gemType] || gemType;
    const template = GEM_TIER_LABELS[tier];
    if (!template) return stone;
    return template.replace("{pedra}", stone);
  }

  function normalizeFusionRarity(rarity, slot = null) {
    if (typeof rarity !== "number" || Number.isNaN(rarity)) return null;
    if (rarity === 5) return 3;
    if (rarity === CELESTIAL_RARITY && slot && slot !== "weapon") {
      return null;
    }
    return rarity;
  }

  function getRequiredCountByFusionBucket(fusionRarity) {
    if (typeof fusionRarity !== "number" || Number.isNaN(fusionRarity)) return null;
    if (fusionRarity >= 0 && fusionRarity <= 1) return 3;
    if (fusionRarity >= 2) return 4;
    return null;
  }

  function formatFusionLabel(slot, fusionRarity) {
    const slotLabel = slot || "?";
    if (fusionRarity === 3) {
      return `${slotLabel} | ${getRarityName(3)} / ${getRarityName(5)}`;
    }
    return `${slotLabel} | ${getRarityName(fusionRarity)}`;
  }

  function resolveLuckScrollConfig(item) {
    if (!item || typeof item !== "object") return null;

    const lowerName = typeof item.name === "string" ? item.name.trim().toLowerCase() : "";
    const isScrollKindOrSlot =
      item.kind === "luckscroll" ||
      item.slot === "consumable" ||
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

    const combined = [...items, ...extraConsumables];
    const pool = [];

    for (const item of combined) {
      if (!item || !item.id || item.equipped === true) continue;
      if (ctx.isItemUnavailable(item.id)) continue;

      const cfg = resolveLuckScrollConfig(item);
      if (!cfg) continue;

      const count = Math.max(1, Number(item.count ?? item.quantity ?? 1) || 1);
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

  function pickScrollFromPool(pool, allowedScrollKey, reservedCounts, ctx) {
    if (!Array.isArray(pool) || pool.length === 0) return null;
    if (!allowedScrollKey || allowedScrollKey === "none") return null;

    const { allowAnyScrollEverywhere } = ctx.getState();
    const useAny = allowAnyScrollEverywhere || allowedScrollKey === "any";

    for (const entry of pool) {
      if (!entry || !entry.id) continue;
      const alreadyUsed = reservedCounts.get(entry.id) || 0;
      if (alreadyUsed >= entry.remainingCount) continue;

      if (!useAny && entry.config.key !== allowedScrollKey) continue;

      reservedCounts.set(entry.id, alreadyUsed + 1);
      if (alreadyUsed + 1 >= entry.remainingCount) {
        ctx.markItemsInflight([entry.id]);
      }
      return entry;
    }

    return null;
  }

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

  function isItemFusionEligibleForScroll(batchRarity, slot = null) {
    const normalizedBatchRarity = normalizeFusionRarity(batchRarity, slot);
    if (typeof normalizedBatchRarity !== "number") return false;
    if (!supportsRarityForSlot(normalizedBatchRarity, slot)) return false;
    return normalizedBatchRarity >= MIN_ELIGIBLE_ITEM_SCROLL_RARITY;
  }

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

    if (normalizedBatchRarity < effectiveMinRarity) {
      return "none";
    }

    if (allowAnyScrollEverywhere) return "any";
    return itemScrollMap[normalizedBatchRarity] || "any";
  }

  function getAllowedScrollForHighGem(fromTier, ctx) {
    const { useHighGemLuckScroll, allowAnyScrollEverywhere, gemScrollMap } = ctx.getState();
    if (!useHighGemLuckScroll) return "none";
    if (allowAnyScrollEverywhere) return "any";
    const stageKey = fromTier === 0 ? "supreme" : "prismatic";
    return gemScrollMap[stageKey] || "any";
  }

  function extractCharacterSnapshot(data) {
    if (!data || typeof data !== "object") return null;
    if (typeof data.gold === "number" && data.statCosts && typeof data.statCosts === "object") {
      return data;
    }
    if (
      data.character &&
      typeof data.character === "object" &&
      typeof data.character.gold === "number" &&
      data.character.statCosts &&
      typeof data.character.statCosts === "object"
    ) {
      return data.character;
    }
    return null;
  }

  function extractGoldOnly(data) {
    if (!data || typeof data !== "object") return null;
    if (typeof data.gold === "number" && !Number.isNaN(data.gold)) return data.gold;
    if (data.character && typeof data.character.gold === "number") return data.character.gold;
    return null;
  }

  function isPageUnfocusedOrHidden() {
    if (Boolean(document.hidden)) return true;
    if (typeof document.hasFocus === "function" && !document.hasFocus()) return true;
    return false;
  }

  function resolveGemTypeFromEntry(entry, fallbackKey = null) {
    if (fallbackKey && GEM_ORDER.includes(String(fallbackKey).toLowerCase())) {
      return String(fallbackKey).toLowerCase();
    }
    if (!entry || typeof entry !== "object") return null;

    const candidates = [
      entry.gemType,
      entry.type,
      entry.kind,
      entry.subType,
      entry.stone,
      entry.name
    ]
      .filter((v) => typeof v === "string")
      .map((v) => v.toLowerCase());

    const directMatch = candidates.find((v) => GEM_ORDER.includes(v));
    if (directMatch) return directMatch;

    for (const gemKey of GEM_ORDER) {
      if (candidates.some((c) => c.includes(gemKey))) {
        return gemKey;
      }
    }

    return null;
  }

  window.RiftStreamHelpers = {
    clampRarity,
    supportsRarityForSlot,
    getRarityName,
    formatGemTierLabel,
    normalizeFusionRarity,
    getRequiredCountByFusionBucket,
    formatFusionLabel,
    resolveLuckScrollConfig,
    extractAvailableScrollPool,
    pickScrollFromPool,
    releaseScrollReservation,
    isItemFusionEligibleForScroll,
    getAllowedScrollForItemFusion,
    getAllowedScrollForHighGem,
    extractCharacterSnapshot,
    extractGoldOnly,
    isPageUnfocusedOrHidden,
    resolveGemTypeFromEntry
  };
})();
