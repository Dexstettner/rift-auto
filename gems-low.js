/**
 * @fileoverview Verificação e execução de fusão em lote de gemas de baixo tier (`combine-all`).
 * @module RiftStreamGemsLow
 */
(() => {
  const { GEM_ORDER, REQUIRED_LOW_GEM_COUNT, MAX_LOW_GEM_TIER } = window.RiftStreamConstants;
  const { resolveGemTypeFromEntry } = window.RiftStreamHelpersCore;

  /**
   * Verifica no inventário/gemas se há pelo menos `REQUIRED_LOW_GEM_COUNT` unidades de mesma pedra até `MAX_LOW_GEM_TIER`.
   * @param {Object} character Snapshot do personagem.
   * @param {Object} ctx Contexto de execução do bot.
   * @returns {{ shouldRun: boolean, inspected: boolean, matches: Array<Object> }} Resultado da verificação.
   */
  function hasLowTierTripleMatch(character, ctx) {
    const counts = new Map();
    let hasInspectableEntries = false;

    const recordGem = (gemType, tier, qty) => {
      if (!gemType || !GEM_ORDER.includes(gemType)) return;
      const parsedTier = Number(tier);
      if (Number.isNaN(parsedTier)) return;
      const amount = typeof qty === "number" && !Number.isNaN(qty) ? qty : 1;
      hasInspectableEntries = true;

      if (parsedTier > MAX_LOW_GEM_TIER) return;
      const key = `${gemType}::${parsedTier}`;
      counts.set(key, (counts.get(key) || 0) + amount);
    };

    const rawGems = character?.gems ?? character?.character?.gems;
    if (Array.isArray(rawGems)) {
      for (const g of rawGems) {
        if (!g || typeof g !== "object" || g.equipped === true) continue;
        recordGem(
          resolveGemTypeFromEntry(g),
          g.tier ?? g.level ?? g.rarity,
          Number(g.count ?? g.quantity ?? g.amount ?? 1)
        );
      }
    } else if (rawGems && typeof rawGems === "object") {
      for (const [key, val] of Object.entries(rawGems)) {
        const gType = resolveGemTypeFromEntry(val, key);
        if (!gType) continue;

        if (Array.isArray(val)) {
          val.forEach((entry, idx) => {
            if (typeof entry === "number") {
              recordGem(gType, idx + 1, entry);
            } else if (entry && typeof entry === "object") {
              recordGem(
                gType,
                entry.tier ?? entry.level ?? idx + 1,
                Number(entry.count ?? entry.quantity ?? entry.amount ?? 1)
              );
            }
          });
        } else if (val && typeof val === "object") {
          for (const [tierKey, qtyVal] of Object.entries(val)) {
            const parsedQty = Number(
              typeof qtyVal === "object" && qtyVal !== null
                ? (qtyVal.count ?? qtyVal.quantity ?? qtyVal.amount ?? 0)
                : qtyVal
            );
            recordGem(gType, tierKey, parsedQty);
          }
        }
      }
    }

    const items = Array.isArray(character?.items)
      ? character.items
      : Array.isArray(character?.character?.items)
        ? character.character.items
        : [];

    // A representação gems é prioritária: items pode repetir a mesma quantidade.
    if (rawGems && typeof rawGems === "object") hasInspectableEntries = true;
    for (const item of hasInspectableEntries ? [] : items) {
      if (!item || typeof item !== "object" || item.equipped === true) continue;
      if (ctx.isItemUnavailable(item.id)) continue;

      const isGemSlotOrType =
        item.slot === "gem" || item.type === "gem" || item.kind === "gem" || typeof item.gemType === "string";

      const gType = resolveGemTypeFromEntry(item);
      if (!isGemSlotOrType && !gType) continue;

      recordGem(
        gType,
        item.tier ?? item.level ?? item.rarity,
        Number(item.count ?? item.quantity ?? item.amount ?? 1)
      );
    }

    if (!hasInspectableEntries) {
      return { shouldRun: true, inspected: false, matches: [] };
    }

    const matches = [];
    for (const [key, qty] of counts.entries()) {
      if (qty >= REQUIRED_LOW_GEM_COUNT) {
        const [gemType, tierStr] = key.split("::");
        matches.push({ gemType, tier: Number(tierStr), qty });
      }
    }

    return { shouldRun: matches.length > 0, inspected: true, matches };
  }

  /**
   * Consulta o preview de `combine-all` e executa a fusão de gemas de baixo tier caso haja saldo e merges.
   * @param {Object} character Snapshot atual do personagem.
   * @param {number} epoch Época atual da sessão/personagem.
   * @param {Object} ctx Contexto compartilhado do bot.
   * @param {{ isCombiningGems: boolean }} locks Controle de concorrência.
   * @returns {Promise<void>}
   */
  async function runGemCombineAll(character, epoch, ctx, locks) {
    const { exclusive, request } = window.RiftAutomation;
    const state = ctx.getState();
    const active = () => state.autoGemCombine && ctx.isEpochCurrent(epoch);
    if (!active()) return;
    return exclusive(locks, "isCombiningGems", async () => {
      if (state.options?.single) {
        for (let i = 0; i < 20 && active() && state.options?.single; i++) {
          const gem = window.RiftPlan.low(state);
          if (!gem) break;
          const result = await request(ctx, epoch, "LOW_EXECUTE", {
            payload: { type: gem.type, tier: gem.tier },
            seq: state.snapshotSeq
          });
          if (!result.ok || !state.lastCharacterSnapshot) break;
        }
        return;
      }
      const seq = state.snapshotSeq;
      if (!hasLowTierTripleMatch(state.lastCharacterSnapshot ?? character, ctx).shouldRun) return;
      const preview = await request(ctx, epoch, "GEM_COMBINE_ALL_PREVIEW");
      if (!preview.ok || !active() || state.options?.single || seq !== state.snapshotSeq) return;
      const { cost, merges, canAfford } = preview.body ?? {};
      if (!canAfford || !Number.isFinite(merges) || merges <= 0 || !window.RiftPlan.canSpend(state, cost))
        return;
      await request(ctx, epoch, "GEM_COMBINE_ALL_EXECUTE", { cost, seq });
    });
  }

  window.RiftStreamGemsLow = {
    hasLowTierTripleMatch,
    runGemCombineAll
  };
})();
