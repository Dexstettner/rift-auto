/** @fileoverview Registra a sessão do interruptor geral e transições reais de versão. */
(() => {
  const api = globalThis.browser || chrome;
  const U = globalThis.RiftUpdates;
  const version = U.installed(api.runtime.getManifest());
  let serial = Promise.resolve();
  /** @param {Function} fn Tarefa de armazenamento. Preserva a ordem ao alternar o bot rapidamente. */
  function enqueue(fn) {
    serial = serial.then(fn).catch(() => console.warn("Não foi possível sincronizar a sessão do Rift Auto."));
  }
  /** @param {boolean} enabled Estado geral. @param {number} at Instante da alteração.
   * Mantém o início durante suspensões do service worker. */
  async function setStart(enabled, at) {
    const session = api.storage.session;
    if (!session) return;
    const previous = (await session.get("riftStartedAt")).riftStartedAt;
    if (!enabled) await session.remove("riftStartedAt");
    else if (!previous) await session.set({ riftStartedAt: at });
    const start = enabled ? previous || at : null;
    const { riftSessions = [] } = await api.storage.local.get("riftSessions");
    const runs = riftSessions.filter((r) => (r.end || r.last) > at - 604800000).slice(-200);
    const last = runs.at(-1);
    if (last && !last.end && last.start !== start) {
      last.end = previous === last.start ? at : last.last;
      last.interrupted = previous !== last.start;
    }
    if (start && (!last || last.end || last.start !== start))
      runs.push({ start, last: at, net: 0, samples: 0 });
    await api.storage.local.set({ riftSessions: runs.slice(-200) });
  }
  /**
   * Acumula intervalos entre alarmes consecutivos, inclusive após reinício do worker.
   * @param {object} state Leitura de saúde gravada pelo monitor.
   */
  async function observe(state) {
    const { riftSessions = [] } = await api.storage.local.get("riftSessions");
    const run = riftSessions.at(-1);
    if (!run || run.end || !Number.isFinite(state.at) || state.at < run.start) return;
    const h = (run.health ??= { operational: 0, recovering: 0, unavailable: 0, checks: 0, recoveries: 0 });
    if (state.at <= (h.at ?? 0)) return;
    const recovery = state.lastRecovery;
    const fresh = recovery >= run.start && recovery <= state.at && recovery > (h.lastRecovery ?? 0);
    if (fresh) {
      h.lastRecovery = recovery;
      h.recoveries++;
    }
    const period = state.periodMs;
    if ([60000, 120000, 300000].includes(period)) {
      const elapsed = state.at - h.at;
      if (period === h.period && elapsed <= period * 1.5) h[h.bucket] += elapsed;
      h.bucket = state.ok
        ? "operational"
        : ["Recuperando leitura", "Reconciliando operação"].includes(state.status)
          ? "recovering"
          : "unavailable";
      h.period = period;
      h.at = state.at;
      h.checks++;
      if (Number.isFinite(state.delay)) h.maxDelay = Math.max(h.maxDelay ?? 0, state.delay);
    } else if (!fresh) return;
    run.last = Math.max(run.last, state.at);
    await api.storage.local.set({ riftSessions });
  }
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const health = changes.riftFarmHealth?.newValue;
    if (health?.periodMs || health?.lastRecovery) enqueue(() => observe(health));
    const balance = changes.riftLedger?.newValue?.last,
      old = changes.riftLedger?.oldValue?.last;
    if (balance && (balance.at !== old?.at || balance.gold !== old?.gold || balance.owner !== old?.owner))
      enqueue(async () => {
        const { riftSessions = [] } = await api.storage.local.get("riftSessions");
        const run = riftSessions.at(-1);
        if (!run || run.end || balance.at < run.start) return;
        if (
          old &&
          old.owner === balance.owner &&
          balance.at >= old.at &&
          old.at >= run.start &&
          balance.at - old.at < 300000
        ) {
          run.net += balance.gold - old.gold;
          run.samples++;
        }
        run.last = Math.max(run.last, balance.at);
        await api.storage.local.set({ riftSessions });
      });
    if (!changes.masterEnabled) return;
    const at = Date.now();
    enqueue(() => setStart(changes.masterEnabled.newValue === true, at));
  });
  /** @param {string} [previous] Versão numérica conhecida pelo navegador no primeiro upgrade. */
  async function record(previous) {
    const { riftVersion: stored } = await api.storage.local.get("riftVersion");
    const from = stored?.current || previous;
    if (from === version || (!stored && !previous)) return;
    await migratePreferences();
    const notice = !!U.parse(from) && U.compare(version, from) > 0;
    await api.storage.local.set({ riftVersion: { current: version, from: notice ? from : null, notice } });
  }
  /**
   * Converte chaves anteriores durante a atualização. Valores atuais explícitos têm prioridade.
   * Só remove os originais após gravação bem-sucedida. Pode ser repetida após interrupção.
   * @returns {Promise<void>}
   */
  async function migratePreferences() {
    const replacements = {
      popupScale: ["settingsScale"],
      autoHighTierGems: ["autoSupremeGems", "autoPrismaticGems"],
      highGemsEnabled: ["supremeGemsEnabled", "prismaticGemsEnabled"],
      useHighGemLuckScroll: ["useSupremeGemLuckScroll", "usePrismaticGemLuckScroll"]
    };
    const local = api.storage.local;
    const values = await local.get([...Object.keys(replacements), ...Object.values(replacements).flat()]);
    const obsolete = Object.keys(replacements).filter((key) => Object.hasOwn(values, key));
    if (!obsolete.length) return;
    const patch = {};
    for (const key of obsolete) {
      for (const target of replacements[key]) {
        if (values[target] == null && values[key] != null) patch[target] = values[key];
      }
    }
    if (Object.keys(patch).length) await local.set(patch);
    await local.remove(obsolete);
  }

  api.runtime.onInstalled.addListener((details) =>
    enqueue(async () => {
      if (details.reason === "install") {
        await api.storage.local.set({ riftVersion: { current: version, from: null, notice: false } });
      } else if (details.reason === "update") {
        await record(details.previousVersion);
      }
    })
  );
  const opened = Date.now();
  enqueue(async () => {
    const { masterEnabled } = await api.storage.local.get("masterEnabled");
    await setStart(masterEnabled === true, opened);
  });
  // Uma falha no relógio de sessão não deve impedir a migração local.
  enqueue(() => record());
})();
