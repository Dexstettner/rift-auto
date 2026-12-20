/** @fileoverview Gravação assíncrona e expiração do histórico no contexto da extensão. */
import { temporaryPatch, sessionValid, recoverTemporary } from "./modules/temporary-profile.js";
import { prepareProfiles } from "./modules/profile-write.js";
import { transactIntent } from "./modules/intents.js";
import { createPreferenceWriter } from "./modules/preference-writer.js";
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
  const writePreferences = createPreferenceWriter(
    api.storage?.local,
    async (patch, revision) =>
      (await temporaryPatch(api.storage, patch)) ?? prepareProfiles(api.storage.local, patch, revision)
  );
  const recover = () => {
    if (api.storage?.local?.get)
      void recoverTemporary(api.storage, writePreferences).catch(() =>
        console.warn("Confira o perfil temporário em Perfis e backup.")
      );
  };
  recover();
  api.runtime.onStartup?.addListener(recover);
  api.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg?.channel === "rift-preferences" && sender.id === api.runtime.id) {
      const settings = sender.url?.split(/[?#]/)[0] === api.runtime.getURL("settings.html");
      const game = sender.tab && sender.frameId === 0 && sender.url?.startsWith("https://riftstream.com.br/");
      if (
        !settings &&
        msg.patch &&
        typeof msg.patch === "object" &&
        ("riftSessionAction" in msg.patch ||
          "riftUnlockId" in msg.patch ||
          "riftMigrationBackup" in msg.patch ||
          "riftImportBackup" in msg.patch)
      )
        return;
      if (!settings && !(game && msg.patch?.riftProfiles && !("masterEnabled" in msg.patch))) return;
      writePreferences(msg).then(reply, (e) =>
        reply({
          ok: false,
          temporary: e?.message === "SESSION_BUSY",
          locked: e?.message === "PROFILE_LOCKED"
        })
      );
      return true;
    }
    if (
      msg?.channel === "rift-reset-forge" &&
      sender.id === api.runtime.id &&
      sender.url?.split(/[?#]/)[0] === api.runtime.getURL("settings.html")
    ) {
      resetForge().then(
        () => reply({ ok: true }),
        () => reply({ ok: false })
      );
      return true;
    }
    if (msg?.channel === "rift-ledger" && sender.id === api.runtime.id && sender.tab) {
      const run = ledgerQueue.then(() => ledger(msg, sender.tab.id));
      ledgerQueue = run.catch(() => undefined);
      run.then(reply, () => reply({ ok: false, error: "Controle de gastos indisponível" }));
      return true;
    }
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

  // Uma fila por perfil serializa reservas de todas as abas, inclusive no Firefox.
  let ledgerQueue = Promise.resolve();
  /** Enfileira a redefinição junto às confirmações para não perder resultados concorrentes.
   * @returns {Promise<void>} Persistência da nova sessão. */
  function resetForge() {
    const run = ledgerQueue.then(() => api.storage.local.set({ riftForgeStreaks: {} }));
    ledgerQueue = run.catch(() => undefined);
    return run;
  }
  api.runtime.onStartup?.addListener(
    () => void resetForge().catch(() => console.warn("Sequências anteriores mantidas."))
  );
  /** @param {object} msg Leitura de saldo ou reserva de uma tentativa. @param {number} tab Aba remetente.
   * @returns {Promise<object>} Autorização persistida antes do envio ao jogo. */
  async function ledger(msg, tab) {
    const area = api.storage.local;
    const {
      masterEnabled,
      riftTemporary,
      riftForgeStreaks: streaks = {},
      advanced: options = {},
      riftLedger: book = { hours: [] },
      riftPendingWrite: pending,
      riftClosedWrites: closed = []
    } = await area.get(
      msg.action === "balance"
        ? ["riftLedger"]
        : [
            "riftTemporary",
            "riftForgeStreaks",
            "masterEnabled",
            "advanced",
            "riftLedger",
            "riftPendingWrite",
            "riftClosedWrites"
          ]
    );
    if (msg.action === "reserve" && masterEnabled !== true) return { ok: false, error: "Bot desligado." };
    if (
      msg.action === "reserve" &&
      (msg.temporaryKey !== riftTemporary?.key ||
        (riftTemporary && !(await sessionValid(api.storage, riftTemporary))))
    )
      return { ok: false, error: "Sessão temporária alterada. Confira Perfis e backup." };
    const now = Date.now(),
      hour = 3600000,
      start = new Date(now).setMinutes(0, 0, 0);
    book.hours = book.hours.filter((h) => h.at > start - 168 * hour);
    let row = book.hours.find((h) => h.at === start);
    if (!row) {
      row = { at: start, income: 0, spent: 0, gold: 0, items: 0, gems: 0, scrolls: 0 };
      book.hours.push(row);
    }
    if (msg.action === "balance") {
      if (!Number.isFinite(msg.gold) || msg.gold < 0 || typeof msg.owner !== "string")
        throw Error("Saldo inválido");
      const last = book.last;
      if (last?.owner === msg.owner && now - last.at < 300000) {
        const delta = msg.gold - last.gold;
        row[delta < 0 ? "spent" : "income"] += Math.abs(delta);
      }
      book.last = { owner: msg.owner.slice(0, 100), gold: msg.gold, at: now };
    } else return transactIntent({ area, msg, tab, now, options, book, row, pending, closed, streaks });
    await area.set({ riftLedger: book });
    return { ok: true };
  }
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
