(() => {
  const { CELESTIAL_RARITY, DEFAULT_MAX_FUSE_RARITY } = window.RiftStreamConstants;
  const {
    clampRarity,
    supportsRarityForSlot,
    normalizeFusionRarity,
    getRequiredCountByFusionBucket,
    resolveLuckScrollConfig,
    extractAvailableScrollPool,
    pickScrollFromPool,
    getAllowedScrollForItemFusion
  } = window.RiftStreamHelpers;

  function buildFusionBatches(characterOrItems, ctx) {
    const { maxFuseRarity } = ctx.getState();
    const items = Array.isArray(characterOrItems)
      ? characterOrItems
      : Array.isArray(characterOrItems?.items)
        ? characterOrItems.items
        : [];

    const groupedBySlotAndRarity = new Map();
    const clampedMaxFuse = clampRarity(maxFuseRarity, DEFAULT_MAX_FUSE_RARITY);

    for (const item of items) {
      if (!item || !item.id || !item.slot) continue;
      if (item.equipped === true) continue;
      if (resolveLuckScrollConfig(item)) continue;
      if (ctx.isItemUnavailable(item.id)) continue;

      const rawRarity = Number(item.rarity);
      if (Number.isNaN(rawRarity)) continue;
      if (!supportsRarityForSlot(rawRarity, item.slot)) continue;

      const effectiveSlotMax =
        item.slot === "weapon"
          ? clampedMaxFuse
          : Math.min(clampedMaxFuse, CELESTIAL_RARITY - 1);

      const fusionRarity = normalizeFusionRarity(rawRarity, item.slot);
      if (typeof fusionRarity !== "number" || fusionRarity > effectiveSlotMax) continue;

      const requiredCount = getRequiredCountByFusionBucket(fusionRarity);
      if (!requiredCount) continue;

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
        const selected = availableGroupItems.slice(0, group.requiredCount);
        const selectedIds = selected.map((i) => i.id);

        ctx.markItemsInflight(selectedIds);

        let scrollItemId = null;
        let scrollName = null;
        const allowedScrollKey = getAllowedScrollForItemFusion(group.rarity, group.slot, ctx);
        const pickedScroll = pickScrollFromPool(
          scrollPool,
          allowedScrollKey,
          reservedScrollCounts,
          ctx
        );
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
      }
    }

    return batches;
  }

  window.RiftStreamFusion = {
    buildFusionBatches
  };
})();
