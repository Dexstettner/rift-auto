/**
 * @fileoverview Verificação e execução de fusão em lote de gemas de baixo tier (`combine-all`).
 * @module RiftStreamGemsLow
 */
(() => {
  const { GEM_ORDER, REQUIRED_LOW_GEM_COUNT, MAX_LOW_GEM_TIER } = window.RiftStreamConstants;
  const { extractCharacterSnapshot, resolveGemTypeFromEntry } = window.RiftStreamHelpersCore;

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
    for (const item of (hasInspectableEntries ? [] : items)) {
      if (!item || typeof item !== "object" || item.equipped === true) continue;
      if (ctx.isItemUnavailable(item.id)) continue;

      const isGemSlotOrType =
        item.slot === "gem" ||
        item.type === "gem" ||
        item.kind === "gem" ||
        typeof item.gemType === "string";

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
    const state = ctx.getState();
    if (!state.autoGemCombine || !ctx.isEpochCurrent(epoch)) return;
    if (locks.isCombiningGems) return;

    if (state.options?.single) {
      locks.isCombiningGems=true;
      try {
        for(let i=0;i<20 && state.autoGemCombine && state.options.single && ctx.isEpochCurrent(epoch);i++) {
          const g=window.RiftPlan.low(state);
          if (!g) break;
          const res=await ctx.postAndWait("RIFTSTREAM_LOW_EXECUTE","RIFTSTREAM_LOW_EXECUTE_RESULT",
            {payload:{type:g.type,tier:g.tier}},10000,epoch);
          if(!res.ok || !state.lastCharacterSnapshot) break;
        }
      } finally { locks.isCombiningGems=false; }
      return;
    }
    const seq=state.snapshotSeq;
    const check = hasLowTierTripleMatch(character || state.lastCharacterSnapshot, ctx);
    if (!check.shouldRun) {
      ctx.logInfo(
        `Combine-all de gemas (baixo tier) ignorado: necessário ao menos ${REQUIRED_LOW_GEM_COUNT} gemas iguais de tier até ${MAX_LOW_GEM_TIER}.`
      );
      return;
    }

    if (check.inspected) {
      ctx.logInfo("Gemas de baixo tier elegíveis para combine-all encontradas:", check.matches);
    }

    locks.isCombiningGems = true;
    try {
      const preview = await ctx.postAndWait(
        "RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW",
        "RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW_RESULT",
        {},
        10000,
        epoch
      );

      if (ctx.checkUnauthorizedResult(preview)) return;
      if (!ctx.isEpochCurrent(epoch) || preview.aborted) {
        ctx.logInfo("Combine-all de gemas interrompido.");
        return;
      }

      if (preview.error) {
        ctx.logError("Falha de rede ao consultar combine-all de gemas:", preview.error);
        return;
      }

      if (!preview.ok) {
        ctx.logError(`GET combine-all de gemas retornou erro (HTTP ${preview.status}):`, preview.body);
        return;
      }

      const info = preview.body && typeof preview.body === "object" ? preview.body : null;
      const merges = typeof info?.merges === "number" ? info.merges : 0;
      const cost = typeof info?.cost === "number" ? info.cost : 0;
      const canAfford = Boolean(info?.canAfford);

      ctx.logInfo("Preview combine-all de gemas:", { cost, merges, canAfford, raw: info });

      if (!canAfford || merges <= 0 || !Number.isFinite(info?.cost) || seq!==state.snapshotSeq || cost>window.RiftPlan.available(state)) {
        ctx.logInfo("Nenhuma fusão de gemas executada (canAfford ou merges insuficientes).");
        return;
      }

      const snap = extractCharacterSnapshot(character) || ctx.getState().lastCharacterSnapshot;
      if (snap && typeof snap.gold === "number" && cost > 0 && snap.gold < cost) {
        ctx.logInfo("Fusão de gemas ignorada: gold do personagem abaixo do custo informado.", {
          gold: snap.gold,
          cost
        });
        return;
      }

      const execResult = await ctx.postAndWait(
        "RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE",
        "RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE_RESULT",
        {cost,seq},
        10000,
        epoch
      );

      if (ctx.checkUnauthorizedResult(execResult)) return;
      if (!ctx.isEpochCurrent(epoch) || execResult.aborted) {
        ctx.logInfo("Execução de combine-all interrompida.");
        return;
      }

      if (execResult.error) {
        ctx.logError("Falha de rede ao executar POST combine-all de gemas:", execResult.error);
        return;
      }

      if (execResult.ok) {
        ctx.logInfo(`Fusão de gemas (combine-all) executada (HTTP ${execResult.status}):`, {
          preview: info,
          response: execResult.body
        });
      } else {
        ctx.logError(`POST combine-all de gemas retornou erro (HTTP ${execResult.status}):`, {
          preview: info,
          response: execResult.body
        });
      }
    } finally {
      locks.isCombiningGems = false;
    }
  }

  window.RiftStreamGemsLow = {
    hasLowTierTripleMatch,
    runGemCombineAll
  };
})();
