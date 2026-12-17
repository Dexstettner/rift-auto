/**
 * @fileoverview Evolução automática round-robin dos atributos do personagem (`str`, `vit`, `def`, `agi`, `luk`).
 * @module RiftStreamStats
 */
(() => {
  const { STAT_ORDER, UPGRADE_AMOUNT } = window.RiftStreamConstants;
  const { extractCharacterSnapshot } = window.RiftStreamHelpersCore;

  /**
   * Verifica se um atributo está selecionado para upgrade round-robin.
   * @param {string} stat Nome do atributo (`str`, `vit`, `def`, `agi`, `luk`).
   * @param {Record<string, boolean>} statsEnabled Mapa de atributos habilitados.
   * @returns {boolean} Verdadeiro se elegível.
   */
  function isStatSelectedForRoundRobin(stat, statsEnabled) {
    return Boolean(statsEnabled[stat]);
  }

  /**
   * Seleciona o próximo atributo elegível cujo custo cabe no saldo atual de gold.
   * @param {Object} character Snapshot do personagem com `gold` e `statCosts`.
   * @param {Record<string, boolean>} statsEnabled Mapa de atributos habilitados.
   * @param {number} roundRobinIndex Índice inicial de busca.
   * @returns {{ stat: string, cost: number, gold: number, nextIndex: number }|null} Próximo candidato ou `null`.
   */
  function pickNextAffordableStat(character, statsEnabled, roundRobinIndex) {
    const gold = character?.gold;
    const costs = character?.statCosts;
    if (typeof gold !== "number" || Number.isNaN(gold) || !costs || typeof costs !== "object") {
      return null;
    }

    for (const { value: stat, next } of window.RiftAutomation.roundRobin(STAT_ORDER, roundRobinIndex)) {
      if (stat === "luk" && character.statLevels?.luk >= (character.lukCap ?? 100)) continue;
      if (!isStatSelectedForRoundRobin(stat, statsEnabled)) continue;

      const cost = costs[stat];
      if (typeof cost !== "number" || Number.isNaN(cost) || cost <= 0) continue;

      if (gold >= cost) {
        return { stat, cost, gold, nextIndex: next };
      }
    }

    return null;
  }

  /**
   * Executa upgrades contínuos de atributos em round-robin enquanto houver gold suficiente.
   * @param {Object} initialCharacter Snapshot inicial do personagem.
   * @param {number} epoch Época atual da sessão.
   * @param {Object} ctx Contexto compartilhado do bot.
   * @param {{ isUpgradingStats: boolean }} locks Controle de concorrência.
   * @returns {Promise<void>}
   */
  async function runStatUpgradeLoop(initialCharacter, epoch, ctx, locks) {
    const { exclusive, request } = window.RiftAutomation;
    if (!ctx.getState().autoStatLevelUp || !ctx.isEpochCurrent(epoch)) return;
    if (!extractCharacterSnapshot(initialCharacter) && !ctx.getState().lastCharacterSnapshot) return;
    return exclusive(locks, "isUpgradingStats", async () => {
      for (let attempt = 0; attempt < 50 && ctx.isEpochCurrent(epoch); attempt++) {
        const state = ctx.getState();
        const current = state.lastCharacterSnapshot;
        if (!state.autoStatLevelUp || !current) break;
        const candidate = pickNextAffordableStat(
          { ...current, gold: window.RiftPlan.available(state) },
          state.statsEnabled,
          state.statRoundRobinIndex
        );
        if (!candidate) break;
        const amount = state.options?.reserve ? 1 : UPGRADE_AMOUNT;
        const result = await request(ctx, epoch, "TRIGGER_STAT_UPGRADE", {
          stat: candidate.stat,
          payload: { amount },
          seq: state.snapshotSeq
        });
        if (!result.ok) break;
        ctx.setState({ statRoundRobinIndex: candidate.nextIndex });
        const updated = ctx.getState().lastCharacterSnapshot;
        if (
          !updated ||
          (updated.gold === current.gold &&
            JSON.stringify(updated.statCosts) === JSON.stringify(current.statCosts))
        )
          break;
      }
    });
  }

  window.RiftStreamStats = {
    pickNextAffordableStat,
    runStatUpgradeLoop
  };
})();
