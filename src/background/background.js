/** @fileoverview Gravação assíncrona e expiração do histórico no contexto da extensão. */
import { awakeController } from "./modules/awake.js";
import { currentOwner, farmHealth } from "./modules/farm-health.js";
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
  const awake = awakeController(api, () => currentOwner(api));
  let ledgerQueue = Promise.resolve();
  const refreshHealth = farmHealth(api, awake.sync, (fn) => {
    const run = ledgerQueue.then(fn);
    ledgerQueue = run.catch(() => undefined);
    return run;
  });
  api.runtime.onMessage.addListener((msg, sender, reply) => {
    if (
      msg?.channel === "rift-rescue" &&
      sender.id === api.runtime.id &&
      sender.url?.split(/[?#]/)[0] === api.runtime.getURL("settings.html") &&
      ["check", "recover", "reload"].includes(msg.action)
    ) {
      Promise.resolve(refreshHealth(false, msg.action)).then(
        (answer) => reply(answer || "Verifique o bot e a disponibilidade da aba."),
        () => reply("Falha ao verificar a aba.")
      );
      return true;
    }
    if (msg?.channel === "rift-awake") {
      if (
        sender.id !== api.runtime.id ||
        sender.url?.split(/[?#]/)[0] !== api.runtime.getURL("settings.html") ||
        !["start", "stop"].includes(msg.action)
      )
        return;
      awake.dispatch({ action: msg.action, minutes: msg.minutes }).then(reply);
      return true;
    }
    if (
      msg?.channel === "rift-farm-check" &&
      sender.id === api.runtime.id &&
      (sender.url?.split(/[?#]/)[0] === api.runtime.getURL("settings.html") ||
        (sender.frameId === 0 && sender.tab && sender.url?.startsWith("https://riftstream.com.br/")))
    ) {
      Promise.resolve(refreshHealth()).then(
        () => reply(true),
        () => reply(false)
      );
      return true;
    }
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
      riftRescueLog: rescue,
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
            "riftRescueLog",
            "riftClosedWrites"
          ]
    );
    if (msg.action === "reserve" && rescue?.pending?.id === tab && rescue?.pending?.at + 5000 > Date.now())
      return { ok: false, error: "Recarga em andamento." };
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
})();
