/** @fileoverview Duelos na aba principal com preferência persistente e uma luta por recarga. */
import { timing } from "../shared/modules/policy.js";
(() => {
  const { state, botCtx: ctx } = window.RiftStreamContentState;
  const api = globalThis.browser || chrome;
  const store = window.RiftStreamStorage;
  let generation = 0,
    starting = false,
    enabled,
    session = null,
    snapshot = null,
    timer,
    busy = false,
    paused = false,
    permit = null,
    permitOptions,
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
  const policy = window.RiftDuelPolicy;
  const validId = (id) => typeof id === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
  const ledger = new Map();
  let started = Date.now(),
    peak = 0;
  /** @param {object[]} rows Lista atual. @param {string} order Critério de escolha.
   * @param {string[]} [classes] Preferências. @param {string[]} [excluded] Nomes a ignorar.
   * @returns {object|undefined} Oponente original, mantendo IDs apenas na aba do jogo. */
  function choose(rows, order, classes = [], excluded = []) {
    return policy.choose(
      rows.filter((r) => validId(r?.userId)),
      { order, classes, excluded }
    );
  }
  /** @param {object[]} rows Histórico do servidor. @param {Map} [records] Registros por luta.
   * @returns {object[]} Últimos 500 resultados da aba, sem IDs de contas ou replays. */
  function history(rows, records = new Map()) {
    for (const r of rows) {
      if (!r?.id || typeof r.won !== "boolean" || !Number.isFinite(Date.parse(r.at))) continue;
      const prev = records.get(r.id);
      records.set(r.id, {
        at: Date.parse(r.at),
        won: r.won,
        mine: r.mine === true || !!prev?.mine,
        name: String(r.oppName || prev?.name || "—"),
        cls: r.oppCls || r.oppClass || prev?.cls || null,
        delta: r.delta,
        honor: r.myHonor
      });
    }
    const ordered = [...records].sort((a, b) => b[1].at - a[1].at);
    for (const [id] of ordered.slice(500)) records.delete(id);
    return ordered.slice(0, 500).map(([, row]) => row);
  }
  /** @param {object} body Resultado confirmado. @param {object} before Estado anterior.
   * @param {object} opp Oponente desafiado. @returns {boolean|null} Vitória ou resultado inconclusivo. */
  function record(body, before, opp) {
    const after = body.state,
      w = after.wins - before.wins,
      l = after.losses - before.losses;
    const won =
      typeof body.won === "boolean"
        ? body.won
        : w === 1 && l === 0
          ? true
          : l === 1 && w === 0
            ? false
            : null;
    if (won !== null)
      ledger.set(body.id, {
        at: Date.now(),
        name: opp.name || "—",
        cls: opp.cls,
        won,
        mine: true,
        delta:
          Number.isFinite(after.honor) && Number.isFinite(before.honor) ? after.honor - before.honor : null,
        honor: after.honor
      });
    return won;
  }
  /** @param {string} message Motivo da interrupção. @param {boolean} [pause] Preserva o aviso até o reinício manual. */
  function stop(message, pause = false) {
    generation++;
    paused = pause;
    clearTimeout(timer);
    permit = null;
    session?.release();
    session = null;
    status = message;
  }
  /** Desarma a preferência quando uma nova luta exige decisão do usuário. @param {string} message Motivo da pausa. */
  function halt(message) {
    const auto = session?.automatic;
    stop(message, true);
    if (auto) {
      enabled = false;
      void store.set({ riftAutoDuels: false }).catch(() => {
        status = "Falha ao salvar a pausa. Confira os duelos.";
      });
    }
  }
  /** Desvincula os dados do personagem anterior ao alternar conta, aba ou sessão. */
  function reset() {
    stop("Sessão encerrada. Consulte a arena novamente.");
    snapshot = null;
    ledger.clear();
    started = Date.now();
    peak = 0;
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
      reserve: session?.reserve,
      excluded: session?.excluded,
      lossLimit: session?.lossLimit,
      streak: session?.streak
    };
  }
  /** @param {object} extra Dados internos da fila. @returns {boolean} Permissão vigente para um único adversário. */
  function authorized(extra) {
    return (
      !!session &&
      !!permit &&
      permit === extra &&
      permitOptions === state.options &&
      ctx.isEpochCurrent(session.epoch) &&
      Date.now() <= permit.until
    );
  }
  /** @param {number} epoch Sessão atual. @returns {Promise<object>} Consulta agregada oficial, incluindo histórico. */
  async function read(epoch) {
    const r = await ctx.postAndWait(
      "RIFTSTREAM_DUELS",
      "RIFTSTREAM_DUELS_RESULT",
      {},
      timing.transport,
      epoch
    );
    if (!ctx.isEpochCurrent(epoch) || !r.ok)
      throw Error("Consulta indisponível. Abra o jogo e verifique a sessão.");
    const body = r.body;
    if (!valid(body?.state) || !Array.isArray(body.history) || !Array.isArray(body.opponents))
      throw Error("Dados de duelos incompletos.");
    const { state: s, opponents } = body;
    const character = state.lastCharacterSnapshot;
    const player = {
      level: s.level ?? s.myLevel ?? character?.level,
      power: s.power ?? s.myPower ?? character?.power,
      honor: s.honor
    };
    const recent = history(body.history, ledger);
    if (Number.isFinite(s.honor)) peak = Math.max(peak, s.honor);
    const goal = state.duelMission;
    const mission = goal?.epoch === epoch && goal.until > Date.now() ? goal.kind : "";
    const evaluated = opponents
      .filter(Boolean)
      .map((r) => ({ ...r, eligible: validId(r.userId), analysis: policy.assess(r, player, recent) }));
    snapshot = {
      at: Date.now(),
      state: s,
      history: recent,
      mission,
      started,
      peak,
      opponents: evaluated.map(({ name, cls, level, honor, winGain, loseLoss, eligible, analysis }) => ({
        eligible,
        analysis,
        name,
        cls,
        level,
        honor,
        winGain,
        loseLoss
      }))
    };
    return { state: s, opponents: evaluated };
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
  /** Compara somente a lista curta, sem divulgar identificadores na interface.
   * @param {object} run Sessão da executora. @param {object[]} rows Adversários atuais.
   * @param {object} s Estado da arena. @param {object} options Regras do perfil.
   * @returns {Promise<object|undefined>} Melhor candidato com custo confirmado. */
  async function select(run, rows, s, options) {
    const config = { ...run, options, honor: s.honor, mission: snapshot.mission };
    const pool = policy.ranked(
      rows.filter((r) => validId(r.userId)),
      config
    );
    if (!options.duelInspect) return pool[0];
    const results = [];
    for (const candidate of pool.slice(0, Math.min(5, options.duelCandidates ?? 3))) {
      if (session !== run || state.options !== options || state.profilePending) return;
      const reply = await ctx.postAndWait(
        "RIFTSTREAM_DUEL_PREVIEW",
        "RIFTSTREAM_DUEL_PREVIEW_RESULT",
        { id: candidate.userId },
        timing.transport,
        run.epoch
      );
      if (session !== run || !reply.ok || !snapshot) return;
      const { me, opp, winHonor, lossHonor } = reply.body ?? {};
      if (
        !me ||
        !opp ||
        !Number.isFinite(winHonor) ||
        !Number.isFinite(lossHonor) ||
        (opp.userId && opp.userId !== candidate.userId) ||
        (Number.isFinite(me.honor) && me.honor !== s.honor)
      )
        continue;
      const r = {
        ...candidate,
        winGain: winHonor,
        loseLoss: lossHonor,
        level: opp.level ?? candidate.level,
        power: opp.power ?? candidate.power,
        honor: opp.honor ?? candidate.honor
      };
      r.analysis = policy.assess(r, { ...me, honor: s.honor }, snapshot.history);
      results.push(r);
    }
    return policy.choose(results, config);
  }
  /** @param {object} run Sessão contínua com reserva. @returns {Promise<void>} Nunca repete um POST incerto. */
  async function cycle(run) {
    if (session !== run) return;
    if (busy) return schedule(run, 5, "Aguardando consulta em andamento.");
    busy = true;
    let reading = true;
    try {
      const { state: s, opponents } = await read(run.epoch);
      if (session !== run) return;
      reading = false;
      if (window.RiftDecisions?.reached(state, "goalHonor", s.honor)) return halt("Meta de honra atingida.");
      const target = s.energyCost + run.reserve;
      const seconds = wait(s, target);
      if (s.energy < target) return schedule(run, seconds, "Aguardando energia.");
      const options = state.options;
      reading = true;
      const opp = await select(run, opponents, s, options ?? {});
      if (session !== run || !ctx.isEpochCurrent(run.epoch)) return;
      if (options !== state.options || state.profilePending) return schedule(run, 5, "Reavaliando o perfil.");
      reading = false;
      if (!opp && run.automatic)
        return schedule(run, 60, "Sem adversário elegível. Aguardando nova consulta.");
      if (!opp) return stop("Sem adversário válido. Nenhum cristal foi gasto.");
      if (run.automatic) {
        await store.set({ riftDuelPending: true });
        if (session !== run || !ctx.isEpochCurrent(run.epoch)) return;
        if (options !== state.options || state.profilePending) {
          await store.set({ riftDuelPending: false });
          return schedule(run, 5, "Reavaliando o perfil.");
        }
      }
      permitOptions = options;
      permit = { payload: { opponentId: opp.userId }, until: Date.now() + timing.permit };
      status = "Duelo em andamento.";
      const r = await ctx.postAndWait(
        "RIFTSTREAM_DUEL_FIGHT",
        "RIFTSTREAM_DUEL_FIGHT_RESULT",
        permit,
        timing.transport,
        run.epoch
      );
      permit = null;
      if (session !== run) return;
      const after = r.body?.state;
      if (!r.ok || !r.body?.id || !valid(after) || after.energy >= s.energy)
        throw Error("Resultado incerto. Confira o histórico antes de reativar os duelos.");
      snapshot = { ...snapshot, state: after, at: Date.now(), opponents: [] };
      if (r.body.drop) ctx.invalidateSnapshot(true);
      state.lastDuel = Date.now();
      const won = record(r.body, s, opp);
      snapshot.history = history([], ledger);
      await read(run.epoch);
      if (session !== run) return;
      if (window.RiftDecisions?.reached(state, "goalHonor", snapshot.state.honor))
        return halt("Meta de honra atingida.");
      const confirmed = ledger.get(r.body.id);
      if (confirmed && !confirmed.cls) confirmed.cls = opp.cls;
      const result = confirmed?.won ?? won;
      if (result == null && run.lossLimit)
        return halt("Resultado não confirmado. Confira o histórico antes de retomar.");
      run.streak = result === false ? run.streak + 1 : 0;
      if (run.lossLimit && run.streak >= run.lossLimit)
        return halt(
          (run.streak === 1
            ? "Pausa após uma derrota."
            : "Pausa após " + run.streak + " derrotas consecutivas.") +
            " Confira o histórico e reative os duelos."
        );
      const recharge = wait(after, Math.min(after.energyMax, after.energy + after.energyCost));
      if (run.automatic) {
        await store.set({
          riftDuelPending: false,
          riftDuelStreak: run.streak,
          riftDuelNext: Date.now() + (recharge + 1) * 1000
        });
      }
      schedule(run, recharge, "Duelo concluído. Aguardando a reposição do custo.");
    } catch (e) {
      if (session === run) {
        if (reading && run.automatic) schedule(run, 30, "Consulta indisponível. Nova leitura em 30 s.");
        else halt(e.message);
      }
    } finally {
      busy = false;
    }
  }
  /** @param {object} msg Configuração da sessão. @param {object|null} [resume] Estado persistido pela executora. @returns {Promise<object>} Estado inicial da aba. */
  async function handle(msg, resume = null) {
    const token = generation;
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
        if (!session && !paused) status = "Arena atualizada.";
      } finally {
        busy = false;
        if (enabled) void sync();
      }
      return view();
    }
    const lossLimit = msg.lossLimit === undefined ? 0 : msg.lossLimit,
      excluded = msg.excluded === undefined ? [] : msg.excluded;
    if (
      !Number.isSafeInteger(lossLimit) ||
      lossLimit < 0 ||
      !Array.isArray(excluded) ||
      excluded.some((n) => typeof n !== "string" || !n.trim()) ||
      msg.action !== "start" ||
      session ||
      (!snapshot && !resume) ||
      !["level", "loseLoss", "adaptive"].includes(msg.order) ||
      !Array.isArray(msg.classes) ||
      msg.classes.some((cls) => !["warrior", "archer", "cleric"].includes(cls)) ||
      !Number.isInteger(msg.reserve) ||
      msg.reserve < 0
    )
      throw Error("Atualize a arena e confira as opções.");
    if (!resume) wait(snapshot.state, snapshot.state.energyCost + msg.reserve);
    if (!globalThis.navigator?.locks) throw Error("Bloqueio entre abas indisponível.");
    return new Promise((resolve, reject) => {
      globalThis.navigator.locks
        .request("rift-auto-duels", { ifAvailable: true }, async (lock) => {
          if (token !== generation || !lock || !ctx.isEpochCurrent(epoch) || session || busy)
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
            excluded: [...excluded],
            lossLimit,
            automatic: !!resume,
            streak: resume?.riftDuelStreak || 0,
            reserve: msg.reserve
          };
          paused = false;
          status = "Consultando energia.";
          const remaining = (resume?.riftDuelNext || 0) - Date.now();
          if (remaining > 0)
            schedule(session, Math.ceil(remaining / 1000), "Aguardando a reposição do custo.");
          else void cycle(session);
          resolve(view());
          await done;
        })
        .catch(reject);
    });
  }
  /** Retoma somente na executora válida. Uma luta pendente sobrevive à perda da aba. */
  async function sync() {
    if (
      !store?.get ||
      enabled === false ||
      starting ||
      session ||
      busy ||
      state.observer ||
      state.switching ||
      state.reconciling ||
      state.profilePending ||
      !ctx.isEpochCurrent(state.characterEpoch)
    )
      return;
    const token = generation;
    starting = true;
    try {
      const data = await store.get({
        riftAutoDuels: false,
        duelClasses: [],
        duelStrategy: {},
        riftDuelPending: false,
        riftDuelNext: 0,
        riftDuelStreak: 0
      });
      if (token !== generation) return;
      enabled = data.riftAutoDuels === true;
      if (!enabled) return;
      if (data.riftDuelPending) {
        stop("Luta pendente. Confira o histórico antes de reativar os duelos.", true);
        enabled = false;
        await store.set({ riftAutoDuels: false });
        return;
      }
      const { Order = "level", Reserve = 0, LossLimit = 0, Excluded = "" } = data.duelStrategy;
      await handle(
        {
          action: "start",
          classes: data.duelClasses,
          order: Order,
          reserve: Reserve,
          lossLimit: LossLimit,
          excluded: Excluded.split(",")
            .map((n) => n.trim())
            .filter(Boolean)
        },
        data
      );
    } catch (error) {
      if (generation === token && !session) status = error.message;
    } finally {
      starting = false;
    }
  }
  /** @param {object} changes Preferências recebidas pelo listener único da aba. */
  function changed(changes) {
    const change = changes.riftAutoDuels;
    if (!change || change.oldValue === change.newValue) return;
    enabled = change.newValue === true;
    generation++;
    if (!enabled) {
      if (!paused) stop("Duelos automáticos desligados.");
    } else void sync();
  }
  window.RiftDuels = { changed, sync, view, authorized, reset, wait, choose, history };
  api.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== api.runtime.id || msg?.channel !== "duels") return;
    handle(msg).then(reply, (e) => reply({ error: e.message }));
    return true;
  });
})();
