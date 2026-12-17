/** @fileoverview Gravação assíncrona e expiração do histórico no contexto da extensão. */
(() => {
  if (typeof importScripts === "function") importScripts("routes.js", "history.js");
  const { normalize, transact } = globalThis.RiftHistory;
  const api = globalThis.browser || globalThis.chrome;
  if (typeof importScripts === "function" && api.runtime.getManifest)
    importScripts("updates.js", "update-worker.js", "session.js");
  /** Remove dados vencidos após reinício e durante o uso. */
  function cleanup() {
    transact("expire").catch(() => console.warn("Limpeza do histórico pendente."));
  }
  api.alarms.onAlarm.addListener((a) => {
    if (a.name === "rift-expire") cleanup();
  });
  api.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg?.channel !== "rift-history" || sender.id !== api.runtime.id || !sender.tab) return;
    const row = normalize(msg.event);
    if (!row) return;
    const key = typeof msg.key === "string" && /^[a-f0-9-]{36}$/.test(msg.key) ? msg.key : undefined;
    if (key && Number.isSafeInteger(msg.at) && msg.at <= row.at && row.at - msg.at < 86400000)
      row.at = msg.at;
    transact("append", row, key).then(
      () => reply(true),
      () => reply(false)
    );
    return true;
  });
  api.alarms.get("rift-expire").then((alarm) => {
    if (!alarm) api.alarms.create("rift-expire", { periodInMinutes: 1 });
  });
  cleanup();

  // Só protege abas do jogo que o próprio serviço marcou. Preserva decisões anteriores do usuário.
  if (!api.tabs || !api.storage?.session) return;
  const session = api.storage.session;
  const prefix = "rift-protected-";
  const pending = new Set();
  let draining = false;
  /** @param {number} id Aba a reconciliar com a preferência atual. */
  async function reconcile(id) {
    const key = prefix + id;
    const owned = (await session.get(key))[key] === true;
    let tab;
    try {
      tab = await api.tabs.get(id);
    } catch {
      if (owned) await session.remove(key);
      return;
    }
    const game = tab.url?.startsWith("https://riftstream.com.br/");
    if (!game && !owned) return;
    const enabled = game && (await api.storage.local.get("masterEnabled")).masterEnabled === true;
    if (enabled && !tab.discarded && tab.autoDiscardable === true) {
      await api.tabs.update(id, { autoDiscardable: false });
      await session.set({ [key]: true });
    } else if (!enabled && owned) {
      if (tab.autoDiscardable === false) await api.tabs.update(id, { autoDiscardable: true });
      await session.remove(key);
    }
  }
  /** Agrupa notificações repetidas. Mudanças durante uma leitura geram uma nova verificação. */
  async function drain() {
    if (draining) return;
    draining = true;
    try {
      for (const id of pending) {
        pending.delete(id);
        try {
          await reconcile(id);
        } catch {
          console.warn("Não foi possível atualizar a proteção da aba.");
        }
      }
    } finally {
      draining = false;
    }
  }
  /** @param {number} id Identificador da aba atualizada ou removida. */
  function syncTab(id) {
    if (!Number.isInteger(id) || id < 0) return;
    pending.add(id);
    void drain();
  }
  /** Inclui abas já abertas ao iniciar o serviço. */
  function syncAll() {
    listTabs().catch(() => console.warn("Não foi possível consultar abas do jogo."));
  }
  /** Recupera também abas protegidas antes de uma suspensão do serviço. */
  async function listTabs() {
    const games = await api.tabs.query({ url: "https://riftstream.com.br/*" });
    const ids = new Set(games.map((t) => t.id));
    for (const k of Object.keys(await session.get(null)))
      if (k.startsWith(prefix)) ids.add(Number(k.slice(prefix.length)));
    for (const id of ids) syncTab(id);
  }
  api.tabs.onRemoved.addListener((id) => syncTab(id));
  api.tabs.onUpdated.addListener((id, change) => {
    if (change.status === "complete" || change.url || change.discarded === false) syncTab(id);
  });
  api.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.masterEnabled) void syncAll();
  });
  void syncAll();
})();
