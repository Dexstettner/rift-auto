(() => {
  const {
    GEM_ORDER,
    GEM_PT_NAMES,
    REQUIRED_LOW_GEM_COUNT,
    MAX_LOW_GEM_TIER,
    REQUIRED_HIGH_GEM_COUNT
  } = window.RiftStreamConstants;

  const {
    formatGemTierLabel,
    extractAvailableScrollPool,
    pickScrollFromPool,
    releaseScrollReservation,
    getAllowedScrollForHighGem,
    extractCharacterSnapshot,
    resolveGemTypeFromEntry
  } = window.RiftStreamHelpersCore;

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
        if (!g || typeof g !== "object") continue;
        if (g.equipped === true) continue;
        const gType = resolveGemTypeFromEntry(g);
        const gTier = g.tier ?? g.level ?? g.rarity;
        const gQty = Number(g.count ?? g.quantity ?? g.amount ?? 1);
        recordGem(gType, gTier, gQty);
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

    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      if (item.equipped === true) continue;
      if (ctx.isItemUnavailable(item.id)) continue;

      const isGemSlotOrType =
        item.slot === "gem" ||
        item.type === "gem" ||
        item.kind === "gem" ||
        typeof item.gemType === "string";

      const gType = resolveGemTypeFromEntry(item);
      if (!isGemSlotOrType && !gType) continue;

      const gTier = item.tier ?? item.level ?? item.rarity;
      const gQty = Number(item.count ?? item.quantity ?? item.amount ?? 1);
      recordGem(gType, gTier, gQty);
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

    return {
      shouldRun: matches.length > 0,
      inspected: true,
      matches
    };
  }

  async function runGemCombineAll(character, epoch, ctx, locks) {
    const state = ctx.getState();
    if (!state.autoGemCombine || !ctx.isEpochCurrent(epoch)) return;
    if (locks.isCombiningGems) return;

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

      if (!canAfford || merges <= 0) {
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
        {},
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

  function hasAnyExplicitHighGemSelected(highGemsEnabled) {
    return GEM_ORDER.some((k) => Boolean(highGemsEnabled[k]));
  }

  function isHighGemSelectedForRoundRobin(gemType, highGemsEnabled) {
    if (!hasAnyExplicitHighGemSelected(highGemsEnabled)) return true;
    return Boolean(highGemsEnabled[gemType]);
  }

  function collectGemInventoryMap(character) {
    const entries = new Map();
    let hasInspectableGems = false;

    const addEntry = (type, tier, qty, meta = {}) => {
      if (!type || typeof tier !== "number" || Number.isNaN(tier)) return;
      const normalizedType = String(type).toLowerCase();
      const amount = typeof qty === "number" && !Number.isNaN(qty) ? qty : 1;
      const key = `${normalizedType}::${tier}`;
      const existing = entries.get(key) || {
        type: normalizedType,
        tier,
        count: 0,
        combineCost: null,
        name: null
      };
      existing.count += amount;
      if (typeof meta.combineCost === "number" && !Number.isNaN(meta.combineCost)) {
        existing.combineCost = meta.combineCost;
      }
      if (typeof meta.name === "string" && meta.name.trim()) {
        existing.name = meta.name.trim();
      }
      entries.set(key, existing);
      hasInspectableGems = true;
    };

    const rawGems = character?.gems ?? character?.character?.gems;
    if (Array.isArray(rawGems)) {
      for (const g of rawGems) {
        if (!g || typeof g !== "object") continue;
        const gType = g.type || g.gemType || g.kind;
        const gTier = Number(g.tier ?? g.level ?? g.rarity);
        const gQty = Number(g.count ?? g.quantity ?? g.amount ?? 1);
        addEntry(gType, gTier, gQty, {
          combineCost: g.combineCost,
          name: g.name
        });
      }
    } else if (rawGems && typeof rawGems === "object") {
      for (const [key, val] of Object.entries(rawGems)) {
        const lowerKey = key.toLowerCase();
        if (GEM_ORDER.includes(lowerKey)) {
          if (Array.isArray(val)) {
            val.forEach((entry, idx) => {
              if (typeof entry === "number") {
                addEntry(lowerKey, idx + 1, entry);
              } else if (entry && typeof entry === "object") {
                addEntry(
                  lowerKey,
                  Number(entry.tier ?? entry.level ?? idx + 1),
                  Number(entry.count ?? entry.quantity ?? entry.amount ?? 1),
                  { combineCost: entry.combineCost, name: entry.name }
                );
              }
            });
          } else if (val && typeof val === "object") {
            for (const [tierKey, qtyVal] of Object.entries(val)) {
              const parsedTier = Number(tierKey);
              const isObj = typeof qtyVal === "object" && qtyVal !== null;
              const parsedQty = Number(
                isObj ? (qtyVal.count ?? qtyVal.quantity ?? qtyVal.amount ?? 0) : qtyVal
              );
              addEntry(lowerKey, parsedTier, parsedQty, isObj ? qtyVal : {});
            }
          }
        }
      }
    }

    return { hasInspectableGems, entries };
  }

  function getRequiredInventoryTierForSupremeFromTier(fromTier) {
    if (fromTier === 0) return 4;
    if (fromTier === 5) return 5;
    return null;
  }

  async function runHighTierGemsLoop(character, epoch, ctx, locks) {
    const state = ctx.getState();
    if (!state.autoHighTierGems || !ctx.isEpochCurrent(epoch)) return;
    if (locks.isCombiningHighGems) return;

    locks.isCombiningHighGems = true;
    try {
      const tiersToAttempt = [0, 5];
      const totalGems = GEM_ORDER.length;
      const snap = extractCharacterSnapshot(character) || state.lastCharacterSnapshot;
      let currentGold = typeof snap?.gold === "number" ? snap.gold : null;
      const { hasInspectableGems, entries } = collectGemInventoryMap(
        character || state.lastCharacterSnapshot
      );
      const scrollPool = extractAvailableScrollPool(character || state.lastCharacterSnapshot, ctx);
      const reservedScrollCounts = new Map();
      const explicitFilter = hasAnyExplicitHighGemSelected(state.highGemsEnabled);
      const startIndex = state.highGemRoundRobinIndex;
      let nextRoundRobinIndex = (startIndex + 1) % totalGems;

      for (let offset = 0; offset < totalGems; offset++) {
        if (!ctx.getState().autoHighTierGems || !ctx.isEpochCurrent(epoch)) break;

        const idx = (startIndex + offset) % totalGems;
        const gemType = GEM_ORDER[idx];

        if (!isHighGemSelectedForRoundRobin(gemType, state.highGemsEnabled)) {
          if (explicitFilter) {
            ctx.logInfo(
              `Gema [${GEM_PT_NAMES[gemType] || gemType}] pulada: não selecionada no filtro de gemas de tier superior.`
            );
          }
          continue;
        }

        for (const fromTier of tiersToAttempt) {
          if (!ctx.getState().autoHighTierGems || !ctx.isEpochCurrent(epoch)) break;

          const invTier = getRequiredInventoryTierForSupremeFromTier(fromTier);
          const gemEntry =
            typeof invTier === "number" ? entries.get(`${gemType}::${invTier}`) : null;
          const sourceName =
            gemEntry?.name ||
            (typeof invTier === "number"
              ? formatGemTierLabel(gemType, invTier)
              : GEM_PT_NAMES[gemType] || gemType);
          const targetName =
            fromTier === 0
              ? formatGemTierLabel(gemType, 5)
              : formatGemTierLabel(gemType, 6);
          const stageLabel = `${REQUIRED_HIGH_GEM_COUNT}x ${sourceName} -> ${targetName}`;

          if (hasInspectableGems && typeof invTier === "number") {
            const available = gemEntry?.count || 0;
            if (available < REQUIRED_HIGH_GEM_COUNT) {
              ctx.logInfo(
                `Gema [${stageLabel}] pulada (tier ${invTier}): disponíveis=${available}, necessárias=${REQUIRED_HIGH_GEM_COUNT}${currentGold !== null ? `, gold=${currentGold}` : ""}.`
              );
              continue;
            }
          }

          const combineCost =
            typeof gemEntry?.combineCost === "number" ? gemEntry.combineCost : null;
          if (currentGold !== null && combineCost !== null && currentGold < combineCost) {
            ctx.logInfo(
              `Gema [${stageLabel}] pulada: gold insuficiente (custo=${combineCost}, disponível=${currentGold}).`
            );
            continue;
          }

          const allowedScrollKey = getAllowedScrollForHighGem(fromTier, ctx);
          const pickedScroll = pickScrollFromPool(
            scrollPool,
            allowedScrollKey,
            reservedScrollCounts,
            ctx
          );
          const scrollItemId = pickedScroll ? pickedScroll.id : null;

          const payload = {
            type: gemType,
            scrollItemId,
            fromTier
          };

          const scrollNote = pickedScroll ? ` [scroll: ${pickedScroll.name}]` : "";
          const res = await ctx.postAndWait(
            "RIFTSTREAM_GEM_SUPREME_EXECUTE",
            "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT",
            { payload },
            10000,
            epoch
          );

          if (ctx.checkUnauthorizedResult(res)) {
            if (scrollItemId) releaseScrollReservation(scrollItemId, reservedScrollCounts, ctx);
            return;
          }

          if (!ctx.isEpochCurrent(epoch) || res.aborted) {
            if (scrollItemId) releaseScrollReservation(scrollItemId, reservedScrollCounts, ctx);
            ctx.logInfo("Loop de gemas tier alto interrompido.");
            return;
          }

          if (res.error) {
            if (scrollItemId) releaseScrollReservation(scrollItemId, reservedScrollCounts, ctx);
            ctx.logError(`Falha de rede na fusão de gema [${stageLabel}]${scrollNote}:`, res.error);
          } else if (res.ok) {
            if (scrollItemId) ctx.markItemsConsumed([scrollItemId]);
            if (currentGold !== null && combineCost !== null) {
              currentGold = Math.max(0, currentGold - combineCost);
            }
            nextRoundRobinIndex = (idx + 1) % totalGems;
            ctx.logInfo(`Fusão de gema [${stageLabel}]${scrollNote} enviada (HTTP ${res.status}):`, {
              payload,
              response: res.body
            });
          } else {
            if (scrollItemId) releaseScrollReservation(scrollItemId, reservedScrollCounts, ctx);
            ctx.logInfo(
              `Gema [${stageLabel}]${scrollNote} não fundida/falhou (HTTP ${res.status}${currentGold !== null ? `, gold=${currentGold}` : ""}):`,
              res.body
            );
          }
        }
      }

      if (ctx.isEpochCurrent(epoch)) {
        ctx.setState({ highGemRoundRobinIndex: nextRoundRobinIndex });
      }
    } finally {
      locks.isCombiningHighGems = false;
    }
  }

  window.RiftStreamGems = {
    runGemCombineAll,
    runHighTierGemsLoop
  };
})();
