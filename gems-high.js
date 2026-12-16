/**
 * @fileoverview Fusão round-robin de gemas de tier superior (Suprema e Prismática) com suporte a Pergaminho de Sorte.
 * @module RiftStreamGemsHigh
 */
(() => {
  const { GEM_ORDER, GEM_PT_NAMES, REQUIRED_HIGH_GEM_COUNT, getHighGemStage } = window.RiftStreamConstants;
  const { formatGemTierLabel, resolveGemTypeFromEntry } = window.RiftStreamHelpersCore;
  const {
    extractAvailableScrollPool,
    pickScrollFromPool,
    releaseScrollReservation,
    getAllowedScrollForHighGem
  } = window.RiftStreamHelpersScrolls;

  /**
   * Verifica se há filtro explícito de pedras habilitadas para tier superior.
   * @param {Record<string, boolean>} highGemsEnabled Mapa de pedras habilitadas.
   * @returns {boolean} Verdadeiro se ao menos uma pedra estiver marcada.
   */
  function hasAnyExplicitHighGemSelected(highGemsEnabled) {
    return GEM_ORDER.some((k) => Boolean(highGemsEnabled[k]));
  }

  /**
   * Indica se uma gema deve participar do round-robin de tier superior.
   * @param {string} gemType Identificador da gema.
   * @param {Record<string, boolean>} highGemsEnabled Mapa de pedras habilitadas.
   * @returns {boolean} Verdadeiro se elegível.
   */
  function isHighGemSelectedForRoundRobin(gemType, highGemsEnabled) {

    return Boolean(highGemsEnabled[gemType]);
  }

  /**
   * Mapeia o inventário de gemas por `tipo::tier` com contagem e custo de combinação.
   * @param {Object} character Snapshot do personagem.
   * @returns {{ hasInspectableGems: boolean, entries: Map<string, Object> }} Mapa de gemas inspecionadas.
   */
  function collectGemInventoryMap(character) {
    const entries = new Map();
    let hasInspectableGems = false;

    const addEntry = (type, tier, qty, meta = {}) => {
      if (!GEM_ORDER.includes(String(type).toLowerCase()) || !Number.isInteger(tier) || tier < 1 || tier > 6) return;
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
      hasInspectableGems = true;
      for (const g of rawGems) {
        if (!g || typeof g !== "object") continue;
        addEntry(
          g.type || g.gemType || g.kind,
          Number(g.tier ?? g.level ?? g.rarity),
          Number(g.count ?? g.quantity ?? g.amount ?? 1),
          { combineCost: g.combineCost, name: g.name }
        );
      }
    } else if (rawGems && typeof rawGems === "object") {
      hasInspectableGems = true;
      for (const [key, val] of Object.entries(rawGems)) {
        const lowerKey = key.toLowerCase();
        if (!GEM_ORDER.includes(lowerKey)) continue;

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

    if (!hasInspectableGems && Array.isArray(character?.items)) {
      for (const item of character.items) {
        if (!item || item.equipped || !(item.slot === "gem" || item.type === "gem" || item.kind === "gem" || item.gemType)) continue;
        addEntry(resolveGemTypeFromEntry(item), Number(item.tier ?? item.level ?? item.rarity),
          Number(item.count ?? item.quantity ?? 1), item);
      }
    }
    return { hasInspectableGems, entries };
  }

  /**
   * Executa somente um estágio de fusão em rotação, relendo inventário, filtro e
   * pergaminhos antes de cada tentativa. Ambos os estágios compartilham a mesma trava.
   * @param {number} fromTier 0 = Perfeita → Suprema; 5 = Suprema → Prismática.
   * @param {number} epoch Época atual da sessão.
   * @param {Object} ctx Contexto compartilhado do bot.
   * @param {{ isCombiningHighGems: boolean }} locks Controle de concorrência.
   * @returns {Promise<void>}
   */
  async function runHighGemStage(fromTier, epoch, ctx, locks) {
    const stage = getHighGemStage(fromTier);
    if (!stage || !ctx.getState()[stage.enabled] || !ctx.isEpochCurrent(epoch) || locks.isCombiningHighGems) return;
    const totalGems = GEM_ORDER.length;
    const startIndex = ctx.getState()[stage.index] || 0;
    let nextIndex = (startIndex + 1) % totalGems;

    locks.isCombiningHighGems = true;
    try {
      for (let offset = 0; offset < totalGems; offset++) {
        const state = ctx.getState();
        if (!state[stage.enabled] || !ctx.isEpochCurrent(epoch)) break;
        const idx = (startIndex + offset) % totalGems;
        const gemType = GEM_ORDER[idx];
        if (!isHighGemSelectedForRoundRobin(gemType, state[stage.filter])) continue;

        const latest = state.lastCharacterSnapshot;
        if (!latest) return;
        const { hasInspectableGems, entries } = collectGemInventoryMap(latest);
        if (!hasInspectableGems) return;
        const gemEntry = entries.get(`${gemType}::${stage.inputTier}`);
        if (!gemEntry || gemEntry.count < REQUIRED_HIGH_GEM_COUNT) continue;
        if ((state.options?.reserve && !Number.isFinite(gemEntry.combineCost)) || (Number.isFinite(gemEntry.combineCost) && latest.gold-(state.options?.reserve||0) < gemEntry.combineCost)) continue;

        const stageLabel = `${REQUIRED_HIGH_GEM_COUNT}x ${gemEntry.name || formatGemTierLabel(gemType, stage.inputTier)} -> ${formatGemTierLabel(gemType, stage.outputTier)}`;
        const reservedScrollCounts = new Map();
        const pickedScroll = pickScrollFromPool(extractAvailableScrollPool(latest, ctx),
          getAllowedScrollForHighGem(fromTier, ctx), reservedScrollCounts, ctx);
        const scrollItemId = pickedScroll?.id || null;
        const payload = { type: gemType, scrollItemId, fromTier };
        const scrollNote = pickedScroll ? ` [scroll: ${pickedScroll.name}]` : "";

        const res = await ctx.postAndWait("RIFTSTREAM_GEM_SUPREME_EXECUTE",
          "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT", { payload }, 10000, epoch);
        // Libera a reserva somente na mesma época; a troca já limpa a anterior.
        if (!ctx.isEpochCurrent(epoch)) return;
        if (scrollItemId) releaseScrollReservation(scrollItemId, reservedScrollCounts, ctx);
        if (ctx.checkUnauthorizedResult(res) || res.aborted) return;
        if (res.error || !res.ok) {
          ctx.logError(`Fusão de gema [${stageLabel}]${scrollNote} interrompida:`, res.error || res.body);
          return;
        }
        const outcome = window.RiftStreamHelpersCore.outcome(res.body);
        ctx.logInfo(stageLabel, outcome, res.body?.chance);
        if (outcome === "indeterminado") { ctx.invalidateSnapshot?.(); return; }
        nextIndex = (idx + 1) % totalGems;
        ctx.logInfo(`Fusão de gema [${stageLabel}]${scrollNote} enviada (HTTP ${res.status})`, {
          payload, response: res.body
        });
        // A camada de estado já aplicou o snapshot da mutação, quando disponível.
        if (!ctx.getState().lastCharacterSnapshot) return;
      }
    } finally {
      if (ctx.isEpochCurrent(epoch)) ctx.setState({ [stage.index]: nextIndex });
      locks.isCombiningHighGems = false;
    }
  }

  /**
   * Executa exclusivamente Perfeita (4) → Suprema (5).
   * @param {Object} character Snapshot inicial (a execução lê o mais recente no contexto).
   * @param {number} epoch Época da sessão.
   * @param {Object} ctx Contexto do bot.
   * @param {Object} locks Travas compartilhadas.
   * @returns {Promise<void>}
   */
  function runSupremeGemsLoop(character, epoch, ctx, locks) {
    return runHighGemStage(0, epoch, ctx, locks);
  }

  /**
   * Executa exclusivamente Suprema (5) → Prismática (6).
   * @param {Object} character Snapshot inicial (a execução lê o mais recente no contexto).
   * @param {number} epoch Época da sessão.
   * @param {Object} ctx Contexto do bot.
   * @param {Object} locks Travas compartilhadas.
   * @returns {Promise<void>}
   */
  function runPrismaticGemsLoop(character, epoch, ctx, locks) {
    return runHighGemStage(5, epoch, ctx, locks);
  }

  window.RiftStreamGemsHigh = {
    collectGemInventoryMap,
    runSupremeGemsLoop,
    runPrismaticGemsLoop
  };
})();
