/**
 * @fileoverview Fusão round-robin de gemas de tier superior (Suprema e Prismática) com suporte a Pergaminho de Sorte.
 * @module RiftStreamGemsHigh
 */
(() => {
  const { GEM_ORDER, REQUIRED_HIGH_GEM_COUNT, getHighGemStage } = window.RiftStreamConstants;
  const { formatGemTierLabel, resolveGemTypeFromEntry } = window.RiftStreamHelpersCore;
  const { extractAvailableScrollPool, pickScrollFromPool, getAllowedScrollForHighGem } =
    window.RiftStreamHelpersScrolls;

  /**
   * Mapeia o inventário de gemas por `tipo::tier` com contagem e custo de combinação.
   * @param {Object} character Snapshot do personagem.
   * @returns {{ hasInspectableGems: boolean, entries: Map<string, Object> }} Mapa de gemas inspecionadas.
   */
  function collectGemInventoryMap(character) {
    const entries = new Map();
    let hasInspectableGems = false;

    const addEntry = (type, tier, qty, meta = {}) => {
      if (!GEM_ORDER.includes(String(type).toLowerCase()) || !Number.isInteger(tier) || tier < 1 || tier > 6)
        return;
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
        if (
          !item ||
          item.equipped ||
          !(item.slot === "gem" || item.type === "gem" || item.kind === "gem" || item.gemType)
        )
          continue;
        addEntry(
          resolveGemTypeFromEntry(item),
          Number(item.tier ?? item.level ?? item.rarity),
          Number(item.count ?? item.quantity ?? 1),
          item
        );
      }
    }
    return { hasInspectableGems, entries };
  }

  /** @param {object} state Preferências e saldo atuais. @param {number} fromTier Código do estágio.
   * @param {string} type Família da gema. @param {Map} entries Pilhas da fotografia atual.
   * @returns {object|null} Pilha permitida na simulação e na execução. */
  function eligibleStack(state, fromTier, type, entries) {
    const stage = getHighGemStage(fromTier);
    if (
      !stage ||
      !state[stage.filter]?.[type] ||
      window.RiftDiagnostics?.blocked("GEM_SUPREME_EXECUTE", { payload: { type, fromTier } })
    )
      return null;
    const g = entries.get(type + "::" + stage.inputTier);
    return g?.count >= REQUIRED_HIGH_GEM_COUNT && window.RiftPlan.canSpend(state, g.combineCost, true)
      ? g
      : null;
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
    if (!stage || !ctx.getState()[stage.enabled] || !ctx.isEpochCurrent(epoch)) return;
    const { exclusive, roundRobin, request, withReservations } = window.RiftAutomation;
    return exclusive(locks, "isCombiningHighGems", async () => {
      const startIndex = ctx.getState()[stage.index];
      for (const { value: gemType, next } of roundRobin(GEM_ORDER, startIndex)) {
        const state = ctx.getState();
        if (
          window.RiftDecisions?.paused(state, stage.enabled) ||
          !state[stage.enabled] ||
          !ctx.isEpochCurrent(epoch)
        )
          break;
        const latest = state.lastCharacterSnapshot;
        if (!latest) return;
        const gemEntry = eligibleStack(state, fromTier, gemType, collectGemInventoryMap(latest).entries);
        if (!gemEntry) continue;
        const stageLabel = `${REQUIRED_HIGH_GEM_COUNT}x ${gemEntry.name || formatGemTierLabel(gemType, stage.inputTier)} -> ${formatGemTierLabel(gemType, stage.outputTier)}`;

        const pickedScroll = pickScrollFromPool(
          extractAvailableScrollPool(latest, ctx),
          getAllowedScrollForHighGem(fromTier, ctx),
          new Map(),
          ctx
        );
        const scrollItemId = pickedScroll?.id || null;
        const payload = { type: gemType, scrollItemId, fromTier };
        const res = await withReservations(
          ctx,
          epoch,
          () => [scrollItemId],
          () =>
            request(ctx, epoch, "GEM_SUPREME_EXECUTE", {
              payload,
              price: gemEntry.combineCost,
              seq: state.snapshotSeq
            })
        );
        if (!res.ok || !ctx.isEpochCurrent(epoch)) return;
        const outcome = window.RiftStreamHelpersCore.outcome(res.body);
        ctx.logInfo(stageLabel, outcome, res.body?.chance);
        if (outcome === "indeterminado") {
          ctx.invalidateSnapshot?.();
          return;
        }
        ctx.setState({ [stage.index]: next });
        if (!ctx.getState().lastCharacterSnapshot) return;
      }
    });
  }

  /**
   * Executa exclusivamente Perfeita (4) → Suprema (5).
   * @param {number} epoch Época da sessão.
   * @param {Object} ctx Contexto do bot.
   * @param {Object} locks Travas compartilhadas.
   * @returns {Promise<void>}
   */
  function runSupremeGemsLoop(epoch, ctx, locks) {
    return runHighGemStage(0, epoch, ctx, locks);
  }

  /**
   * Executa exclusivamente Suprema (5) → Prismática (6).
   * @param {number} epoch Época da sessão.
   * @param {Object} ctx Contexto do bot.
   * @param {Object} locks Travas compartilhadas.
   * @returns {Promise<void>}
   */
  function runPrismaticGemsLoop(epoch, ctx, locks) {
    return runHighGemStage(5, epoch, ctx, locks);
  }

  window.RiftStreamGemsHigh = {
    eligibleStack,
    collectGemInventoryMap,
    runSupremeGemsLoop,
    runPrismaticGemsLoop
  };
})();
