(() => {
  const { STAT_ORDER, UPGRADE_AMOUNT } = window.RiftStreamConstants;
  const { extractCharacterSnapshot } = window.RiftStreamHelpers;

  function isStatSelectedForRoundRobin(stat, statsEnabled) {
    const anyExplicitlySelected = STAT_ORDER.some((k) => Boolean(statsEnabled[k]));
    if (!anyExplicitlySelected) return true;
    return Boolean(statsEnabled[stat]);
  }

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

      if (!isStatSelectedForRoundRobin(stat, statsEnabled)) continue;

      const cost = costs[stat];
      if (typeof cost !== "number" || Number.isNaN(cost) || cost <= 0) continue;

      if (gold >= cost) {
        return { stat, cost, gold, nextIndex: (idx + 1) % total };
      }
    }

    return null;
  }

  async function requestStatUpgrade(stat, epoch, ctx) {
    return ctx.postAndWait(
      "RIFTSTREAM_TRIGGER_STAT_UPGRADE",
      "RIFTSTREAM_STAT_UPGRADE_RESULT",
      {
        stat,
        payload: { amount: UPGRADE_AMOUNT }
      },
      10000,
      epoch
    );
  }

  async function runStatUpgradeLoop(initialCharacter, epoch, ctx, locks) {
    const state = ctx.getState();
    if (!state.autoStatLevelUp || !ctx.isEpochCurrent(epoch)) return;
    if (locks.isUpgradingStats) return;

    let currentCharacter = extractCharacterSnapshot(initialCharacter) || state.lastCharacterSnapshot;
    if (!currentCharacter) return;

    locks.isUpgradingStats = true;
    try {
      while (ctx.getState().autoStatLevelUp && ctx.isEpochCurrent(epoch)) {
        const currentState = ctx.getState();
        const candidate = pickNextAffordableStat(
          currentCharacter,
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

        const updatedCharacter = extractCharacterSnapshot(result.body);
        if (!updatedCharacter) {
          ctx.logInfo(
            "Resposta do upgrade não trouxe snapshot atualizado de gold/statCosts; aguardando próximo GET."
          );
          break;
        }

        currentCharacter = updatedCharacter;
        if (ctx.isEpochCurrent(epoch)) {
          ctx.setState({ lastCharacterSnapshot: updatedCharacter });
        }
      }
    } finally {
      locks.isUpgradingStats = false;
    }
  }

  window.RiftStreamStats = {
    runStatUpgradeLoop
  };
})();
