/** @fileoverview Verificação periódica de metadados públicos. Não baixa nem executa código remoto. */
(() => {
  const api = globalThis.browser || chrome;
  const U = globalThis.RiftUpdates;
  const alarm = "rift-updates",
    key = "riftUpdates",
    current = U.installed(api.runtime.getManifest());
  const defaults = {
    auto: true,
    beta: false,
    hours: 6,
    ignored: null,
    checked: 0,
    attempt: 0,
    release: null,
    error: ""
  };
  let queue = Promise.resolve();
  /** @returns {Promise<object>} Preferências locais e cache da última consulta. */
  async function load() {
    return { ...defaults, ...(await api.storage.local.get(key))[key] };
  }
  /** @param {object} state Opções locais. Preserva o agendamento ao reiniciar o worker. */
  async function schedule(state) {
    const existing = await api.alarms.get(alarm);
    if (!state.auto) {
      if (existing) await api.alarms.clear(alarm);
    } else if (existing?.periodInMinutes !== state.hours * 60) {
      await api.alarms.create(alarm, { periodInMinutes: state.hours * 60 });
    }
  }
  /** @param {object} state Estado a exibir no ícone da extensão. */
  async function badge(state) {
    const visible = U.view(state, current).available;
    if (visible) await api.action.setBadgeBackgroundColor({ color: "#2859B0" });
    await api.action.setBadgeText({ text: visible ? "NEW" : "" });
  }
  /** @param {object} state Estado local. Mantém a última consulta válida em falhas temporárias. */
  async function check(state) {
    state.attempt = Date.now();
    try {
      const response = await fetch(state.beta ? U.endpoint : U.apiRoot + "/latest", {
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        headers: { Accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(12000)
      });
      if (!state.beta && response.status === 404) {
        state.release = null;
        state.checked = Date.now();
        state.error = "";
        return;
      }
      if (!response.ok) {
        state.error = [403, 429].includes(response.status)
          ? "GitHub recusou a consulta ou atingiu o limite. Tente mais tarde."
          : "Falha ao consultar o GitHub (HTTP " + response.status + ").";
        return;
      }
      const body = await response.json();
      state.release = U.latest(state.beta ? body : [body], state.beta);
      state.checked = Date.now();
      state.error = "";
      if (state.ignored && U.compare(current, state.ignored) >= 0) state.ignored = null;
    } catch {
      state.error = "Não foi possível consultar o GitHub. Verifique a conexão e tente novamente.";
    }
  }
  /** @param {string} action Comando local. @param {object} input Parâmetros validados pelo worker.
   * @returns {Promise<object>} Estado após a operação. */
  async function execute(action, input) {
    const state = await load();
    if (action === "init" || action === "configure") {
      if (action === "configure") {
        if (typeof input.auto === "boolean") state.auto = input.auto;
        if ([1, 6, 12, 24].includes(input.hours)) state.hours = input.hours;
        if (typeof input.beta === "boolean" && input.beta !== state.beta) {
          state.beta = input.beta;
          state.release = null;
          state.checked = 0;
          state.attempt = 0;
          state.error = "";
        }
      }
      await schedule(state);
    }
    if (action === "ignore") {
      if (input.version === state.release?.version && U.view(state, current).newer)
        state.ignored = input.undo ? null : input.version;
    }
    const due = state.auto && (!state.attempt || Date.now() - state.attempt >= state.hours * 3600000);
    if (
      action === "check" ||
      (action === "alarm" && state.auto && Date.now() - state.attempt > 60000) ||
      (due && ["init", "configure"].includes(action))
    )
      await check(state);
    const available = U.view(state, current).available;
    if (action !== "init" || due || state.available !== available) {
      state.available = available;
      await api.storage.local.set({ [key]: state });
    }
    await badge(state);
    return state;
  }
  /** @param {string} action Operação. @param {object} input Parâmetros. @returns {Promise<object>} Resultado em ordem. */
  function enqueue(action, input = {}) {
    const result = queue.then(() => execute(action, input));
    queue = result.catch(() => console.warn("Verificação de atualizações indisponível."));
    return result;
  }
  api.runtime.onMessage.addListener((msg, sender, reply) => {
    if (
      msg?.channel !== "rift-updates" ||
      sender.id !== api.runtime.id ||
      sender.url?.split("#")[0] !== api.runtime.getURL("settings.html") ||
      !["configure", "check", "ignore"].includes(msg.action)
    )
      return;
    enqueue(msg.action, msg).then(reply, () => reply(null));
    return true;
  });
  api.alarms.onAlarm.addListener((a) => {
    if (a.name === alarm) void enqueue("alarm");
  });
  api.runtime.onInstalled.addListener(() => void enqueue("init"));
  api.runtime.onStartup.addListener(() => void enqueue("init"));
  void enqueue("init");
})();
