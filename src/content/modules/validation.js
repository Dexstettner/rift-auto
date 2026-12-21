/** Revalida recursos e preferências imediatamente antes do envio. @param {object} deps Dependências locais. @returns {object} Operações deste módulo. */
export function createValidation({ state, sync, inventoryEntries, consumedItemIds, rejectedItemIds }) {
  const context = { getState: () => state };
  /**
   * Revalida IDs e configurações imediatamente antes de enviar, não ao montar a fila.
   * @param {string} type Comando.
   * @param {Object} extra Campos do comando.
   * @returns {boolean} Se ainda pode executar.
   */
  function validateOperation(type, extra) {
    if (window.RiftDiagnostics?.blocked(type, extra)) return false;
    if (type === "RIFTSTREAM_DUELS" || type === "RIFTSTREAM_DUEL_PREVIEW") return true;
    if (type === "RIFTSTREAM_DUEL_FIGHT") return window.RiftDuels?.authorized(extra) === true;
    if (type === "RIFTSTREAM_REFRESH") return true;
    if (
      /^RIFTSTREAM_(PRESETS|ALCHEMY|COMPARE|RECYCLE_EXECUTE|MOVE_EXECUTE|ORGANIZE_EXECUTE|CRAFT_EXECUTE|LEVEL_EXECUTE)$/.test(
        type
      )
    )
      return window.RiftWorkshop?.validate(type, extra) === true;
    const p = extra.payload || {};
    const C = window.RiftStreamConstants,
      H = window.RiftStreamHelpersCore;
    const flags = {
      RIFTSTREAM_TRIGGER_FUSE: "autoFuse",
      RIFTSTREAM_ENHANCE_PREVIEW: "autoEnhance",
      RIFTSTREAM_ENHANCE_EXECUTE: "autoEnhance",
      RIFTSTREAM_TRIGGER_STAT_UPGRADE: "autoStatLevelUp",
      RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW: "autoGemCombine",
      RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE: "autoGemCombine"
    };
    if (flags[type] && (!state[flags[type]] || window.RiftDecisions?.paused(state, flags[type])))
      return false;
    if (p?.scrollItemId && state.options?.saveLuck && !extra.protectedForge) return false;
    if (type === "RIFTSTREAM_MISSIONS_CLAIM" || type === "RIFTSTREAM_MISSIONS_FETCH")
      return !(state.missionsResumeAt > Date.now()) && !(extra.resetAt && extra.resetAt <= Date.now());
    if (["RIFTSTREAM_WIKI", "RIFTSTREAM_STREAKS"].includes(type))
      return state.autoFuse || extra.manual === true;
    if (extra.seq !== undefined && extra.seq !== state.snapshotSeq) return false;
    if (type === "RIFTSTREAM_LOW_EXECUTE") {
      const g = state.lastCharacterSnapshot && state.options?.single && window.RiftPlan.low(state);
      return !!(state.autoGemCombine && g && g.type === p.type && g.tier === p.tier);
    }
    if (!Object.hasOwn(flags, type) && type !== "RIFTSTREAM_GEM_SUPREME_EXECUTE") return false;
    if (!state.lastCharacterSnapshot || sync.uncertainMutationPending) return false;
    const { canSpend } = window.RiftPlan;
    if (extra.cost !== undefined && !canSpend(state, extra.cost)) return false;
    if (type.includes("COMBINE_ALL") && state.options?.single) return false;
    const items = inventoryEntries();
    const find = (id) => items.find((item) => item?.id === id);
    const donor = (id) => {
      const i = find(id);
      return i && !i.equipped && !i.favorite && !consumedItemIds.has(id) && !rejectedItemIds.has(id);
    };
    const selected = (map, slot) => Boolean(map?.[slot]);
    if (type === "RIFTSTREAM_TRIGGER_FUSE") {
      if (
        (extra.protectedForge && state.options?.shieldPrice > extra.cost) ||
        (extra.rarity >= 3 &&
          window.RiftDecisions?.chance(state, extra.slot) > 0 &&
          !(extra.estimatedChance * 100 + 1e-8 >= window.RiftDecisions.chance(state, extra.slot))) ||
        !Array.isArray(p.itemIds) ||
        new Set(p.itemIds).size !== p.itemIds.length ||
        !H.withinForgeLimit(
          extra.rarity,
          extra.slot,
          window.RiftDecisions?.limit(state, "maxFuseRarity", extra.slot) ?? state.maxFuseRarity
        ) ||
        !(extra.slot === "cosmetic" ? state.options?.auras : selected(state.fuseSlotsEnabled, extra.slot)) ||
        p.itemIds.length !== H.getRequiredCountByFusionBucket(extra.rarity) ||
        !p.itemIds.every(
          (id) =>
            donor(id) &&
            !window.RiftWorkshop?.blocked(id) &&
            !window.RiftDecisions?.reserved(state, find(id), "autoFuse") &&
            find(id).slot === extra.slot &&
            H.forgeBucket(
              find(id),
              window.RiftDecisions?.limit(state, "maxFuseRarity", extra.slot) ?? state.maxFuseRarity
            ) === extra.rarity &&
            items.filter((i) => i.id === id).length === 1
        )
      )
        return false;
    }
    if (type.startsWith("RIFTSTREAM_ENHANCE_")) {
      const target = find(p.targetId);
      if (
        !target?.equipped ||
        !selected(state.enhanceSlotsEnabled, target.slot) ||
        !Array.isArray(p.donorIds) ||
        !p.donorIds.length ||
        p.donorIds.length > Math.min(30, state.options?.batch || C.MAX_CONSUMED_PER_BATCH) ||
        new Set(p.donorIds).size !== p.donorIds.length ||
        !p.donorIds.every(
          (id) =>
            donor(id) &&
            !window.RiftWorkshop?.blocked(id) &&
            H.safeDonor(find(id)) &&
            find(id).slot === target.slot &&
            !window.RiftDecisions?.reserved(state, find(id), "autoEnhance") &&
            Number(find(id).rarity) <=
              (window.RiftDecisions?.limit(state, "maxDonorRarity", target.slot) ?? state.maxDonorRarity)
        )
      )
        return false;
    }
    if (p.scrollItemId) {
      const scroll = find(p.scrollItemId);
      const S = window.RiftStreamHelpersScrolls;
      const cover = S.library(scroll);
      if (
        cover &&
        !(
          type === "RIFTSTREAM_TRIGGER_FUSE" &&
          extra.protectedForge === true &&
          S.enabled(state, extra.rarity, extra.slot)
        )
      )
        return false;
      if (!cover && extra.protectedForge) return false;
      const config = S.resolveLuckScrollConfig(scroll);
      const allowed =
        type === "RIFTSTREAM_TRIGGER_FUSE"
          ? S.getAllowedScrollForItemFusion(extra.rarity, extra.slot, context)
          : S.getAllowedScrollForHighGem(p.fromTier, context);
      if (
        !donor(p.scrollItemId) ||
        (!cover && (!config || allowed === "none" || (allowed !== "any" && allowed !== config.key))) ||
        Number(scroll.count ?? scroll.quantity ?? 1) <= 0
      )
        return false;
    }
    if (type === "RIFTSTREAM_GEM_SUPREME_EXECUTE") {
      const gems = window.RiftStreamGemsHigh.collectGemInventoryMap(state.lastCharacterSnapshot);
      const stage = C.getHighGemStage(p.fromTier);
      if (
        !stage ||
        !state[stage.enabled] ||
        !C.GEM_ORDER.includes(p.type) ||
        !selected(state[stage.filter], p.type)
      )
        return false;
      const entry = gems.entries.get(p.type + "::" + stage.inputTier);
      if (!entry || entry.count < C.REQUIRED_HIGH_GEM_COUNT || !canSpend(state, entry.combineCost, true))
        return false;
    }
    if (type === "RIFTSTREAM_TRIGGER_STAT_UPGRADE") {
      if ((state.options?.reserve || state.options?.conservative) && p.amount !== 1) return false;
      if (
        extra.stat === "luk" &&
        state.lastCharacterSnapshot.statLevels?.luk >= (state.lastCharacterSnapshot.lukCap ?? 100)
      )
        return false;
      const cost = state.lastCharacterSnapshot.statCosts?.[extra.stat];
      if (
        !selected(state.statsEnabled, extra.stat) ||
        !Number.isFinite(cost) ||
        cost <= 0 ||
        !canSpend(state, cost)
      )
        return false;
    }
    return true;
  }

  return { validateOperation };
}
