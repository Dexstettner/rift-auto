/**
 * @fileoverview Consulta e resgate automático de missões diárias e semanais concluídas.
 * @module RiftStreamMissions
 */
(() => {
  /**
   * Filtra missões diárias e semanais prontas para resgate (`done === true && claimed === false`).
   * @param {Object} data Payload de `/api/missions`.
   * @returns {Array<Object>} Lista de missões resgatáveis.
   */
  function extractClaimableMissionsFromData(data) {
    if (!data || typeof data !== "object") return [];
    const daily = Array.isArray(data?.daily) ? data.daily : [];
    const weekly = Array.isArray(data?.weekly) ? data.weekly : [];

    return [...daily, ...weekly].filter(
      (m) => m && m.done === true && m.claimed === false && m.period && typeof m.slot === "number"
    );
  }

  /**
   * Envia o resgate sequencial de cada missão elegível.
   * @param {Array<Object>} claimable Missões prontas para resgate.
   * @param {number} epoch Época atual da sessão.
   * @param {Object} ctx Contexto compartilhado do bot.
   * @returns {Promise<void>}
   */
  async function claimMissionList(claimable, epoch, ctx) {
    if (!Array.isArray(claimable) || claimable.length === 0) {
      ctx.logInfo("Nenhuma missão pronta para resgate (done=true e claimed=false).");
      return;
    }

    for (const mission of claimable) {
      if (!ctx.isEpochCurrent(epoch)) {
        ctx.logInfo("Resgate de missões interrompido.");
        return;
      }

      const payload = { period: mission.period, slot: mission.slot };
      const claimRes = await ctx.postAndWait(
        "RIFTSTREAM_MISSIONS_CLAIM",
        "RIFTSTREAM_MISSIONS_CLAIM_RESULT",
        { payload },
        10000,
        epoch
      );

      if (ctx.checkUnauthorizedResult(claimRes)) return;
      if (!ctx.isEpochCurrent(epoch) || claimRes.aborted) {
        ctx.logInfo("Resgate de missão interrompido.");
        return;
      }

      if (claimRes.error || !claimRes.ok) {
        ctx.logError(
          `Falha ao resgatar missão [${mission.period}:${mission.slot}] ${mission.title || ""}:`,
          claimRes.error || claimRes.body
        );
      } else {
        ctx.logInfo(
          `Missão resgatada [${mission.period}:${mission.slot}] ${mission.title || ""}:`,
          claimRes.body
        );
      }
    }
  }

  /**
   * Busca missões (quando necessário) e executa o resgate automático das concluídas.
   * @param {Object|null} preFetchedMissionsData Payload já interceptado ou `null`.
   * @param {number} epoch Época atual da sessão.
   * @param {Object} ctx Contexto compartilhado do bot.
   * @param {{ isClaimingMissions: boolean }} locks Controle de concorrência.
   * @returns {Promise<void>}
   */
  async function runAutoMissions(preFetchedMissionsData, epoch, ctx, locks) {
    const state = ctx.getState();
    if (!state.autoMissions || !ctx.isEpochCurrent(epoch)) return;
    if (locks.isClaimingMissions) return;

    locks.isClaimingMissions = true;
    try {
      let data = preFetchedMissionsData;
      if (!data) {
        const fetchRes = await ctx.postAndWait(
          "RIFTSTREAM_MISSIONS_FETCH",
          "RIFTSTREAM_MISSIONS_FETCH_RESULT",
          {},
          10000,
          epoch
        );

        if (ctx.checkUnauthorizedResult(fetchRes)) return;
        if (!ctx.isEpochCurrent(epoch) || fetchRes.aborted) {
          ctx.logInfo("Busca de missões interrompida.");
          return;
        }

        if (fetchRes.error || !fetchRes.ok || !fetchRes.body) {
          ctx.logError("Falha ao buscar missões (GET /api/missions):", fetchRes.error || fetchRes.body);
          return;
        }
        data = fetchRes.body;
      }

      const claimable = extractClaimableMissionsFromData(data);
      await claimMissionList(claimable, epoch, ctx);
    } finally {
      locks.isClaimingMissions = false;
    }
  }

  window.RiftStreamMissions = {
    extractClaimableMissionsFromData,
    runAutoMissions
  };
})();
