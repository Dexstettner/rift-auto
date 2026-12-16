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

    const total = STAT_ORDER.length;
    for (let offset = 0; offset < total; offset++) {
      const idx = (roundRobinIndex + offset) % total;
      const stat = STAT_ORDER[idx];

      if (stat === "luk" && character.statLevels?.luk >= (character.lukCap ?? 100)) continue;
      if (!isStatSelectedForRoundRobin(stat, statsEnabled)) continue;

      const cost = costs[stat];
      if (typeof cost !== "number" || Number.isNaN(cost) || cost <= 0) continue;

      if (gold >= cost) {
        return { stat, cost, gold, nextIndex: (idx + 1) % total };
      }
    }

    return null;
  }

  /**
   * Dispara a requisição POST de incremento de atributo via bridge do `page-hook.js`.
   * @param {string} stat Identificador do atributo.
   * @param {number} epoch Época atual da sessão.
   * @param {Object} ctx Contexto compartilhado do bot.
   * @returns {Promise<Object>} Resposta da requisição.
   */
  async function requestStatUpgrade(stat, epoch, ctx) {
    return ctx.postAndWait(
      "RIFTSTREAM_TRIGGER_STAT_UPGRADE",
      "RIFTSTREAM_STAT_UPGRADE_RESULT",
      { stat, payload: { amount: ctx.getState().options?.reserve ? 1 : UPGRADE_AMOUNT } },
      10000,
      epoch
    );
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
    const state = ctx.getState();
    if (!state.autoStatLevelUp || !ctx.isEpochCurrent(epoch)) return;
    if (locks.isUpgradingStats) return;

    let currentCharacter = extractCharacterSnapshot(initialCharacter) || state.lastCharacterSnapshot;
    if (!currentCharacter) return;

    locks.isUpgradingStats = true;
    try {
      for (let attempt = 0; attempt < 50 && ctx.getState().autoStatLevelUp && ctx.isEpochCurrent(epoch); attempt++) {
        if (!ctx.getState().lastCharacterSnapshot) break;
        currentCharacter = ctx.getState().lastCharacterSnapshot;
        const currentState = ctx.getState();
        const candidate = pickNextAffordableStat(
          {...currentCharacter,gold:currentCharacter.gold-(currentState.options?.reserve||0)},
          currentState.statsEnabled,
          currentState.statRoundRobinIndex
        );
        if (!candidate) {
          ctx.logInfo("Level up de stats encerrado: sem gold suficiente ou nenhum atributo elegível.", {
            gold: currentCharacter.gold,
            statCosts: currentCharacter.statCosts,
            statsEnabled: currentState.statsEnabled
          });
          break;
        }

        ctx.setState({ statRoundRobinIndex: candidate.nextIndex });

        const result = await requestStatUpgrade(candidate.stat, epoch, ctx);
        if (ctx.checkUnauthorizedResult(result)) break;
        if (!ctx.isEpochCurrent(epoch) || result.aborted) {
          ctx.logInfo("Loop de stats interrompido.");
          break;
        }

        const label = `stat ${candidate.stat} (custo ${candidate.cost}, gold ${candidate.gold})`;

        if (result.error) {
          ctx.logError(`Falha de rede no upgrade (${label}):`, {
            payload: result.payload,
            error: result.error
          });
          break;
        }

        if (!result.ok) {
          ctx.logError(`Upgrade (${label}) retornou erro (HTTP ${result.status}):`, {
            payload: result.payload,
            response: result.body
          });
          break;
        }

        ctx.logInfo(`Upgrade (${label}) enviado (HTTP ${result.status}):`, {
          payload: result.payload,
          response: result.body
        });

        const updatedCharacter = ctx.getState().lastCharacterSnapshot;
        if (!updatedCharacter) {
          ctx.logInfo(
            "Resposta do upgrade não trouxe snapshot atualizado de gold/statCosts; aguardando próximo GET."
          );
          break;
        }

        if (updatedCharacter.gold === currentCharacter.gold &&
            JSON.stringify(updatedCharacter.statCosts) === JSON.stringify(currentCharacter.statCosts)) break;
        currentCharacter = updatedCharacter;

      }
    } finally {
      locks.isUpgradingStats = false;
    }
  }

  window.RiftStreamStats = {
    pickNextAffordableStat,
    runStatUpgradeLoop
  };
})();
