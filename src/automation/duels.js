/** @fileoverview Sessão de duelos da aba. Uma luta por recarga, sem compra de adversários. */
(() => {
  const { state, botCtx: ctx } = window.RiftStreamContentState;
  const api = globalThis.browser || chrome;
  let session = null,
    snapshot = null,
    timer,
    busy = false,
    permit = null,
    status = "Consulte a arena para começar.";
  /** @param {object} s Estado do servidor. @returns {boolean} Recarga e custo válidos. */
  function valid(s) {
    return (
      !!s &&
      ["energy", "energyMax", "energyCost", "secondsToNext", "regenSeconds", "wins", "losses"].every(
        (k) => Number.isSafeInteger(s[k]) && s[k] >= 0
      ) &&
      s.energyCost > 0 &&
      s.energyCost <= s.energyMax &&
      s.energy <= s.energyMax &&
      s.regenSeconds > 0 &&
      s.secondsToNext <= s.regenSeconds
    );
  }
  /** @param {object} s Estado confirmado. @param {number} target Energia desejada.
   * @returns {number} Segundos até a primeira unidade mais os intervalos restantes. */
  function wait(s, target) {
    if (!valid(s) || target > s.energyMax) throw Error("Energia ou recarga incompatível com a reserva.");
    return target <= s.energy ? 0 : s.secondsToNext + (target - s.energy - 1) * s.regenSeconds;
  }
  /** @param {object[]} rows Lista atual. @param {string} order Critério de escolha.
   * @param {string[]} [classes] Classes preferidas antes da ordenação.
   * @returns {object|undefined} Primeiro elegível, sem inferir probabilidade de vitória. */
  function choose(rows, order, classes = []) {
    const validRows = rows.filter(
      (r) =>
        typeof r?.userId === "string" &&
        /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(r.userId) &&
        Number.isFinite(r.level) &&
        Number.isFinite(r.loseLoss) &&
        Number.isFinite(r.winGain)
    );
    const preferred = validRows.filter((r) => classes.includes(r.cls));
    return (preferred.length ? preferred : validRows).sort(
      (a, b) => a[order] - b[order] || a.level - b.level || b.winGain - a.winGain
    )[0];
  }
  /** @param {object[]} rows Histórico do servidor. @returns {object[]} Apenas campos exibidos, sem replays ou IDs de contas. */
  function history(rows) {
    const unique = new Map();
    for (const r of rows) {
      if (!r?.id || typeof r.won !== "boolean" || !Number.isFinite(Date.parse(r.at))) continue;
      unique.set(r.id, {
        at: Date.parse(r.at),
        won: r.won,
        mine: r.mine === true,
        name: String(r.oppName || "—"),
        delta: r.delta,
        honor: r.myHonor
      });
    }
    return [...unique.values()].sort((a, b) => b.at - a.at);
  }
  /** @param {string} message Motivo da interrupção. Libera a trava compartilhada pelas abas. */
  function stop(message) {
    clearTimeout(timer);
    permit = null;
    session?.release();
    session = null;
    status = message;
  }
  /** Desvincula os dados do personagem anterior ao alternar conta, aba ou sessão. */
  function reset() {
    stop("Sessão encerrada. Consulte a arena novamente.");
    snapshot = null;
  }
  /** @returns {object} Modelo restrito para configurações. */
  function view() {
    return {
      snapshot,
      status,
      busy,
      active: !!session,
      next: session?.next,
      classes: session?.classes,
      order: session?.order,
      reserve: session?.reserve
    };
  }
  /** @param {object} extra Dados internos da fila. @returns {boolean} Permissão vigente para um único adversário. */
  function authorized(extra) {
    return (
      !!session &&
      !!permit &&
      permit === extra &&
      ctx.isEpochCurrent(session.epoch) &&
      Date.now() <= permit.until
    );
  }
  /** @param {number} epoch Sessão atual. @returns {Promise<object>} Consulta agregada oficial, incluindo histórico. */
  async function read(epoch) {
    const r = await ctx.postAndWait("RIFTSTREAM_DUELS", "RIFTSTREAM_DUELS_RESULT", {}, 15000, epoch);
    if (!ctx.isEpochCurrent(epoch) || !r.ok)
      throw Error("Consulta indisponível. Abra o jogo e verifique a sessão.");
    const body = r.body;
    if (!valid(body?.state) || !Array.isArray(body.history) || !Array.isArray(body.opponents))
      throw Error("Dados de duelos incompletos.");
    const { state: s, opponents } = body;
    snapshot = {
      at: Date.now(),
      state: s,
      history: history(body.history),
      opponents: opponents.filter(Boolean).map(({ name, cls, level, honor, winGain, loseLoss }) => ({
        name,
        cls,
        level,
        honor,
        winGain,
        loseLoss
      }))
    };
    return body;
  }
  /** @param {object} run Sessão autorizada. @param {number} seconds Espera calculada. @param {string} message Situação. */
  function schedule(run, seconds, message) {
    if (session !== run) return;
    const delay = Math.max(5, seconds + 1) * 1000;
    if (!Number.isSafeInteger(delay) || delay > 2147483647) throw Error("Intervalo de recarga inválido.");
    run.next = Date.now() + delay;
    status = message;
    timer = setTimeout(() => void cycle(run), delay);
  }
  /** @param {object} run Sessão contínua com reserva. @returns {Promise<void>} Nunca repete um POST incerto. */
  async function cycle(run) {
    if (session !== run) return;
    if (busy) return schedule(run, 5, "Aguardando consulta em andamento.");
    busy = true;
    try {
      const { state: s, opponents } = await read(run.epoch);
      if (session !== run) return;
      if (window.RiftDecisions?.reached(state, "goalHonor", s.honor)) return stop("Meta de honra atingida.");
      const target = s.energyCost + run.reserve;
      const seconds = wait(s, target);
      if (s.energy < target) return schedule(run, seconds, "Aguardando energia.");
      const opp = choose(opponents, run.order, run.classes);
      if (!opp) return stop("Sem adversário válido. Nenhum cristal foi gasto.");
      permit = { payload: { opponentId: opp.userId }, until: Date.now() + 15000 };
      status = "Duelo em andamento.";
      const r = await ctx.postAndWait(
        "RIFTSTREAM_DUEL_FIGHT",
        "RIFTSTREAM_DUEL_FIGHT_RESULT",
        permit,
        15000,
        run.epoch
      );
      permit = null;
      if (session !== run) return;
      const after = r.body?.state;
      if (!r.ok || !r.body?.id || !valid(after) || after.energy >= s.energy)
        throw Error("Resultado incerto. Confira o histórico antes de iniciar outra sessão.");
      snapshot = { ...snapshot, state: after, at: Date.now(), opponents: [] };
      if (r.body.drop) ctx.invalidateSnapshot(true);
      await read(run.epoch);
      if (session !== run) return;
      if (window.RiftDecisions?.reached(state, "goalHonor", snapshot.state.honor))
        return stop("Meta de honra atingida.");
      const recharge = wait(after, Math.min(after.energyMax, after.energy + after.energyCost));
      schedule(run, recharge, "Duelo concluído. Aguardando a reposição do custo.");
    } catch (e) {
      if (session === run) stop(e.message);
    } finally {
      busy = false;
    }
  }
  /** @param {object} msg Configuração da sessão. @returns {Promise<object>} Estado inicial da aba. */
  async function handle(msg) {
    if (msg.action === "active") return { active: !!session };
    if (msg.action === "status") return view();
    if (msg.action === "stop") {
      stop("Sessão interrompida. Ações já enviadas podem ser concluídas.");
      return view();
    }
    const epoch = state.characterEpoch;
    if (state.observer) throw Error("Aba em observação. Escolha a aba principal em Debug.");
    if (msg.action === "refresh" && busy && ctx.isEpochCurrent(epoch)) return view();
    if (!ctx.isEpochCurrent(epoch) || busy)
      throw Error("Confira se o bot está ligado e aguarde a operação atual.");
    if (msg.action === "refresh") {
      busy = true;
      try {
        await read(epoch);
        if (!session) status = "Arena atualizada.";
      } finally {
        busy = false;
      }
      return view();
    }
    if (
      msg.action !== "start" ||
      session ||
      !snapshot ||
      !["level", "loseLoss"].includes(msg.order) ||
      !Array.isArray(msg.classes) ||
      msg.classes.some((cls) => !["warrior", "archer", "cleric"].includes(cls)) ||
      !Number.isInteger(msg.reserve) ||
      msg.reserve < 0
    )
      throw Error("Atualize a arena e confira as opções.");
    wait(snapshot.state, snapshot.state.energyCost + msg.reserve);
    if (!globalThis.navigator?.locks) throw Error("Bloqueio entre abas indisponível.");
    return new Promise((resolve, reject) => {
      globalThis.navigator.locks
        .request("rift-auto-duels", { ifAvailable: true }, async (lock) => {
          if (!lock || !ctx.isEpochCurrent(epoch) || session || busy)
            throw Error("Já existe uma sessão ou a aba mudou.");
          let release;
          const done = new Promise((end) => {
            release = end;
          });
          session = {
            epoch,
            release,
            classes: [...new Set(msg.classes)],
            order: msg.order,
            reserve: msg.reserve
          };
          status = "Consultando energia.";
          void cycle(session);
          resolve(view());
          await done;
        })
        .catch(reject);
    });
  }
  window.RiftDuels = { view, authorized, reset, wait, choose, history };
  api.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== api.runtime.id || msg?.channel !== "duels") return;
    handle(msg).then(reply, (e) => reply({ error: e.message }));
    return true;
  });
})();
