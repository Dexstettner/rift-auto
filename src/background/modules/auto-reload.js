/** @fileoverview Recuperação externa ao documento, com confirmação por uma nova executora. */
import {
  settings,
  sampleTab,
  due,
  withinLimits,
  reasons,
  problem
} from "../../shared/modules/reload-policy.js";
const day = 86400000;
const game = "https://riftstream.com.br/";
const busy = (h) =>
  h &&
  (h.queue?.type ||
    h.queue?.queued ||
    h.duelBusy ||
    h.switching ||
    h.reconciling ||
    h.pauses?.length ||
    !h.online);
/** Verifica a janela antes de tratar a aba selecionada como visível.
 * @param {object} api Navegador. @param {object} tab Última leitura da aba.
 * @param {boolean} allow Permissão de recarga em primeiro plano.
 * @returns {Promise<boolean>} Protege a janela em foco e casos sem sinal confiável. */
async function inUse(api, tab, allow) {
  if (allow || !tab.active) return false;
  if (!api.windows?.get || !Number.isInteger(tab.windowId)) return true;
  try {
    const win = await api.windows.get(tab.windowId);
    return win.state !== "minimized" && win.focused !== false;
  } catch {
    return true;
  }
}
/** @param {object} api APIs da extensão. @param {Function} probe Leitura da aba principal. @param {Function} exclusive Exclusão mútua com as reservas financeiras. @returns {Function} Coordenador de um único ciclo. */
export function recoveryMonitor(api, probe, exclusive) {
  const local = api.storage.local;
  let lastOwner;
  return async function monitor(results, period, action) {
    const now = Date.now();
    const data = await local.get({ riftRescue: {}, riftRescueLog: {}, masterEnabled: false });
    const o = settings(data.riftRescue),
      old = data.riftRescueLog || {};
    const events = (old.events || []).filter((e) => now - e.at < day * 7).slice(0, 500);
    const attempts = (old.attempts || []).filter((at) => now - at < day);
    const add = (kind, id, text, ms) => events.unshift({ kind, id, text, at: Date.now(), ms });
    const tabs = results.map((t) =>
      sampleTab(
        t,
        old.tabs?.find((p) => p.id === t.id),
        now,
        period
      )
    );
    const leaders = results.filter((t) => t.health?.role === "Principal");
    const tracked = api.storage.session
      ? (await api.storage.session.get("riftRescueOwner")).riftRescueOwner
      : lastOwner;
    const id =
      leaders.length === 1 ? leaders[0].id : leaders.length === 0 && tracked === old.owner ? tracked : null;
    const row = tabs.find((t) => t.id === id);
    const target = results.find((t) => t.id === id);
    let pending = old.pending,
      note = "";
    const save = () =>
      local.set({
        riftRescueLog: {
          tabs,
          owner: row?.id,
          events: events.slice(0, 500),
          attempts,
          pending: pending || null,
          note,
          at: now
        }
      });
    if (!data.masterEnabled) return "Bot desligado.";
    lastOwner = row?.id ?? null;
    if (api.storage.session && tracked !== lastOwner)
      await api.storage.session.set({ riftRescueOwner: lastOwner });
    if (leaders.length === 1 && old.owner != null && old.owner !== id)
      add("transfer", id, "Execução transferida");
    for (const t of results) {
      const recovered = t.health?.lastRecovery;
      if (recovered && recovered > (old.at || 0)) add("read", t.id, "Leitura ou reconciliação confirmada");
    }
    if (pending) {
      const h = target?.health;
      if (
        id === pending.id &&
        h?.role === "Principal" &&
        h.startedAt >= pending.at &&
        h.online &&
        !h.stalled &&
        !h.reconciling &&
        (h.idle || h.hasReading)
      ) {
        add("success", id, "Recarga confirmada", now - pending.at);
        pending = null;
      } else if (now >= pending.until) {
        add("failed", pending.id, "Recarga sem confirmação");
        pending = null;
      } else note = "Verificando automaticamente se o jogo voltou a responder.";
      await save();
      return note || events[0]?.text;
    }
    const wanted = action === "recover" || (period && due(row, o, now));
    const refuse = async (text) => {
      note = text;
      await save();
      return text;
    };
    if (!wanted) {
      await save();
      return "Diagnóstico atualizado.";
    }
    if (!target || !row || leaders.length > 1) return refuse("Sem executora identificada com segurança.");
    const h = target.health;

    if (
      busy(h) ||
      (h && !["Principal", "Suspensa"].includes(h.role)) ||
      globalThis.navigator?.onLine === false
    )
      return refuse("Aguardando conexão, sessão ou fila livre.");
    const other = results.find((t) => t.id !== id && t.health?.canTake && t.health.online && !busy(t.health));
    if (o.handoff && other && (action === "recover" || (!row.handoff && row.key))) {
      let timer;
      row.handoff = true;
      try {
        const answer = await Promise.race([
          api.tabs.sendMessage(other.id, { channel: "rift-health", action: "take" }, { frameId: 0 }),
          new Promise((resolve) => {
            timer = setTimeout(() => resolve(null), 2500);
          })
        ]);
        if (answer?.requested) return refuse("Transferência solicitada para a aba " + other.id + ".");
      } catch {
        /* A eleição normal continua disponível. */
      } finally {
        clearTimeout(timer);
      }
    }
    if (action === "recover") {
      if (h?.role !== "Principal") return refuse("Sem resposta para solicitar nova leitura.");
      await probe(api, { id }, "read");
      return refuse("Sondagem concluída. O monitor continuará avaliando a aba.");
    }
    if (!withinLimits(attempts, o, now)) return refuse("Intervalo ou limite de recargas atingido.");
    if (!api.tabs.reload || !api.tabs.get) return refuse("Recarga indisponível neste navegador.");
    const fresh = await api.tabs.get(id);
    if (
      !fresh.url?.startsWith(game) ||
      fresh.pendingUrl ||
      fresh.status === "loading" ||
      (await inUse(api, fresh, o.foreground))
    )
      return refuse("Aba em uso, carregando ou fora do jogo.");
    const check = await probe(api, fresh, false);
    if (
      busy(check.health) ||
      problem(check, Date.now()) !== row.key ||
      (check.health && !["Principal", "Suspensa"].includes(check.health.role))
    )
      return refuse("A condição mudou. Nova avaliação no próximo ciclo.");
    const otherTabs = await api.tabs.query({ url: game + "*" });
    const rest = await Promise.all(otherTabs.filter((t) => t.id !== id).map((t) => probe(api, t, false)));
    if (rest.some((t) => t.health?.role === "Principal")) return refuse("Outra aba assumiu a execução.");
    return exclusive(async () => {
      const last = await local.get({
        masterEnabled: false,
        riftPendingWrite: null,
        riftDuelPending: false,
        riftRateUntil: 0,
        riftRescue: {},
        riftHandoff: null
      });
      if (
        !last.masterEnabled ||
        last.riftPendingWrite ||
        last.riftDuelPending ||
        last.riftRateUntil > Date.now() ||
        last.riftHandoff?.until > Date.now() ||
        JSON.stringify(settings(last.riftRescue)) !== JSON.stringify(o)
      )
        return refuse("Recarga bloqueada por pendência ou alteração de estado.");
      const tab = await api.tabs.get(id);
      if (
        tab.url !== fresh.url ||
        tab.pendingUrl ||
        tab.status === "loading" ||
        (await inUse(api, tab, o.foreground))
      )
        return refuse("Aba alterada antes da recarga.");
      const at = Date.now();
      pending = { id, at, until: at + o.verify * 1000 };
      attempts.push(at);
      row.handoff = false;
      row.count = 0;
      row.since = at;
      add("reload", id, reasons[row.key]);
      await save();
      try {
        await api.alarms.create("rift-reload-confirm", { when: pending.until });
        await api.tabs.reload(id);
        return "Verificando a nova página automaticamente.";
      } catch {
        pending = null;
        add("failed", id, "Navegador recusou a recarga");
        return refuse("Falha ao recarregar.");
      }
    });
  };
}
