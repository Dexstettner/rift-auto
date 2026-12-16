/**
 * @fileoverview Resgate sequencial de missões e desativação persistente ao concluir todos os períodos.
 * @module RiftStreamMissions
 */
(() => {
  /**
   * Normaliza respostas de GET /missions e POST /claim, exigindo ambas as listas.
   * @param {Object} data Resposta da API.
   * @returns {Object|null} Listas válidas ou null.
   */
  function extractMissions(data) {
    const missions = data?.missions ?? data;
    return Array.isArray(missions?.daily) && Array.isArray(missions?.weekly) ? missions : null;
  }

  /**
   * Seleciona missões concluídas ainda não coletadas.
   * @param {Object} data Resposta da API.
   * @returns {Object[]} Missões elegíveis.
   */
  function extractClaimableMissionsFromData(data) {
    const missions = extractMissions(data);
    return missions ? [...missions.daily, ...missions.weekly].filter(m =>
      m?.done === true && m.claimed === false && m.period &&
      Number.isSafeInteger(m.slot) && m.slot >= 0) : [];
  }

  /**
   * Confirma que todas as missões dos dois períodos foram concluídas e resgatadas.
   * Não confia em ready nem em respostas vazias/incompletas.
   * @param {Object} data Resposta da API.
   * @returns {boolean} Se não resta nenhuma missão.
   */
  function allMissionsClaimed(data) {
    const missions = extractMissions(data);
    return Boolean(missions?.daily.length && missions?.weekly.length &&
      [...missions.daily, ...missions.weekly].every(m => m?.done === true && m.claimed === true));
  }

  /**
   * Atualiza as missões a cada resgate e interrompe imediatamente se desativado ou se mudar o personagem.
   * @param {Object|null} data Snapshot interceptado, ou null para consultar a API.
   * @param {number} epoch Época do personagem.
   * @param {Object} ctx Contexto de execução.
   * @param {Object} locks Travas de execução.
   * @returns {Promise<void>}
   */
  async function runAutoMissions(data, epoch, ctx, locks) {
    const active = () => ctx.getState().autoMissions && ctx.isEpochCurrent(epoch);
    if (!active() || locks.isClaimingMissions) return;
    locks.isClaimingMissions = true;
    try {
      const attempted = new Set();
      while (active()) {
        if (!extractMissions(data)) {
          const result = await ctx.postAndWait("RIFTSTREAM_MISSIONS_FETCH", "RIFTSTREAM_MISSIONS_FETCH_RESULT", {}, 10000, epoch);
          if (ctx.checkUnauthorizedResult(result) || !result.ok || !active()) return;
          data = result.body;
          if (!extractMissions(data)) return;
        }
        if (allMissionsClaimed(data)) {
          ctx.setState({ autoMissions: false });
          await ctx.disableMissions();
          ctx.logInfo("Todas as missões diárias e semanais resgatadas. Automação desativada.");
          return;
        }
        const mission = extractClaimableMissionsFromData(data).find(m => !attempted.has(m.period + ":" + m.slot));
        if (!mission) return;
        attempted.add(mission.period + ":" + mission.slot);
        const result = await ctx.postAndWait("RIFTSTREAM_MISSIONS_CLAIM", "RIFTSTREAM_MISSIONS_CLAIM_RESULT",
          { payload: { period: mission.period, slot: mission.slot } }, 10000, epoch);
        if (ctx.checkUnauthorizedResult(result) || !active() || result.aborted || result.outcomeUnknown) return;
        if (!result.ok) { ctx.logError("Falha ao resgatar missão:", result.body || result.error); return; }
        data = extractMissions(result.body); // caso ausente, reconcilia com GET antes de outro claim
      }
    } finally { locks.isClaimingMissions = false; }
  }

  window.RiftStreamMissions = { extractMissions, extractClaimableMissionsFromData, allMissionsClaimed, runAutoMissions };
})();
