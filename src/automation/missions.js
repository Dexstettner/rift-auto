/** @fileoverview Resgate sequencial de missões e pausa temporária até a renovação diária. */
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
    return missions
      ? [...missions.daily, ...missions.weekly].filter(
          (m) =>
            m?.done === true && m.claimed === false && m.period && Number.isSafeInteger(m.slot) && m.slot >= 0
        )
      : [];
  }

  /**
   * Confirma que todas as missões dos dois períodos foram concluídas e resgatadas.
   * Não confia em ready nem em respostas vazias/incompletas.
   * @param {Object} data Resposta da API.
   * @returns {boolean} Se não resta nenhuma missão.
   */
  function allMissionsClaimed(data) {
    const missions = extractMissions(data);
    return Boolean(
      missions?.daily.length &&
      missions?.weekly.length &&
      [...missions.daily, ...missions.weekly].every((m) => m?.done === true && m.claimed === true)
    );
  }

  /** @param {object} m Missão na lista do jogo. @returns {string} Chave única no período atual. */
  const key = (m) => m.period + ":" + m.slot;
  /** @param {object} missions Dados do jogo. @returns {number} Instante absoluto ou zero se ausente. */
  function resetTime(missions) {
    const value = missions?.dailyResetsAt;
    return typeof value === "string" ? Date.parse(value) || 0 : 0;
  }
  /**
   * Usa as listas do jogo e as confirmações dos resgates. O próprio jogo pode devolver
   * o slot recém-resgatado ainda com claimed=false. O ready não determina a conclusão.
   * @param {object} data Resposta interceptada.
   * @param {number} epoch Época atual.
   * @param {object} ctx Contexto da fila.
   * @param {object} locks Travas locais.
   * @returns {Promise<void>}
   */
  async function runAutoMissions(data, epoch, ctx, locks) {
    const state = ctx.getState();
    const active = () => ctx.isEpochCurrent(epoch) && !(state.missionsResumeAt > Date.now());
    let missions = extractMissions(data);
    if (!active() || !missions) return;
    const { request, exclusive } = window.RiftAutomation;
    return exclusive(locks, "isClaimingMissions", async () => {
      let resetAt = resetTime(missions);
      if (resetAt && resetAt <= Date.now()) return;
      // A mesma resposta pode chegar por mais de uma leitura. Só reaproveita
      // confirmações de uma janela identificada, na mesma época do personagem.
      const previous = state.missionReceipts;
      const confirmed =
        resetAt && previous?.epoch === epoch && previous.resetAt === resetAt ? previous.slots : new Set();
      while (active() && missions) {
        const stamp = resetTime(missions);
        if (stamp && resetAt && stamp !== resetAt) return;
        resetAt = stamp || resetAt;
        if (resetAt && resetAt <= Date.now()) return;
        if (resetAt && state.missionResetAt !== resetAt) {
          ctx.setState({ missionResetAt: resetAt });
          window.RiftControl?.publish();
        }
        const mark = (m) => (m && confirmed.has(key(m)) ? { ...m, done: true, claimed: true } : m);
        const current = { daily: missions.daily.map(mark), weekly: missions.weekly.map(mark) };
        if (window.RiftDuelPolicy?.objective)
          ctx.setState({
            duelMission: {
              epoch,
              until: resetAt || Date.now() + 300000,
              kind: window.RiftDuelPolicy.objective([...current.daily, ...current.weekly])
            }
          });
        if (allMissionsClaimed(current)) {
          if (resetAt > Date.now()) {
            ctx.setState({ missionsResumeAt: resetAt });
            window.RiftStreamContentPolling?.applyBackgroundPollingState();
            window.RiftControl?.publish();
          }
          return;
        }
        const mission = extractClaimableMissionsFromData(current)[0];
        if (!mission) return;
        const result = await request(ctx, epoch, "MISSIONS_CLAIM", {
          payload: { period: mission.period, slot: mission.slot },
          resetAt
        });
        if (!active() || !result.ok || result.body?.errors || result.body?.success === false) return;
        missions = extractMissions(result.body);
        if (missions) {
          confirmed.add(key(mission));
          if (resetAt) ctx.setState({ missionReceipts: { epoch, resetAt, slots: confirmed } });
        } else {
          // Só reconcilia uma resposta parcial. Uma falha nunca dispara repetição do POST.
          const fresh = await request(ctx, epoch, "MISSIONS_FETCH", { resetAt });
          if (!fresh.ok || !active()) return;
          missions = extractMissions(fresh.body);
          if (
            !missions ||
            ![...missions.daily, ...missions.weekly].some(
              (m) => m?.claimed === true && key(m) === key(mission)
            )
          )
            return;
        }
      }
    });
  }

  window.RiftStreamMissions = {
    extractClaimableMissionsFromData,
    allMissionsClaimed,
    runAutoMissions
  };
})();
