/**
 * @fileoverview Fusão round-robin de gemas de tier superior (Suprema e Prismática) com suporte a Pergaminho de Sorte.
 * @module RiftStreamGemsHigh
 */
(() => {
  const { GEM_ORDER, GEM_PT_NAMES, REQUIRED_HIGH_GEM_COUNT } = window.RiftStreamConstants;
  const { formatGemTierLabel, extractCharacterSnapshot } = window.RiftStreamHelpersCore;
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
    if (!hasAnyExplicitHighGemSelected(highGemsEnabled)) return true;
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
        addEntry(
          g.type || g.gemType || g.kind,
          Number(g.tier ?? g.level ?? g.rarity),
          Number(g.count ?? g.quantity ?? g.amount ?? 1),
          { combineCost: g.combineCost, name: g.name }
        );
      }
    } else if (rawGems && typeof rawGems === "object") {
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

    return { hasInspectableGems, entries };
  }

  /**
   * Converte o parâmetro `fromTier` da API no tier de inventário consumido.
   * @param {number} fromTier `0` (Perfeita -> Suprema) ou `5` (Suprema -> Prismática).
   * @returns {number|null} Tier consumido (`4` ou `5`).
   */
  function getRequiredInventoryTierForSupremeFromTier(fromTier) {
    if (fromTier === 0) return 4;
    if (fromTier === 5) return 5;
    return null;
  }

  /**
   * Executa o loop round-robin de criação de gemas Supremas e Prismáticas.
   * @param {Object} character Snapshot do personagem.
   * @param {number} epoch Época atual da sessão.
   * @param {Object} ctx Contexto compartilhado do bot.
   * @param {{ isCombiningHighGems: boolean }} locks Controle de concorrência.
   * @returns {Promise<void>}
   */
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
          const payload = { type: gemType, scrollItemId, fromTier };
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

  window.RiftStreamGemsHigh = {
    collectGemInventoryMap,
    runHighTierGemsLoop
  };
})();
