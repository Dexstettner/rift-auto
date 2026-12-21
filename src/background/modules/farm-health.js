/** @fileoverview Monitor independente de timers do jogo. Não envia comandos de escrita ao servidor. */
import { recoveryMonitor } from "./auto-reload.js";
import { energy, classify, record } from "../../shared/modules/energy.js";
const alarm = "rift-farm-health",
  prefix = "rift-protected-";
/** @param {object} api API de extensão. @param {object} tab Aba candidata. @param {boolean|string} recover Permitir inspeção de leitura.
 * @returns {Promise<object>} Resultado mesmo se o documento não responder. */
async function probe(api, tab, recover) {
  const info = { id: tab.id, discarded: !!tab.discarded, frozen: !!tab.frozen };
  if (info.discarded || info.frozen) return info;
  let timer;
  try {
    info.health = await Promise.race([
      api.tabs.sendMessage(
        tab.id,
        { channel: "rift-health", action: recover === "read" ? "read" : recover ? "watchdog" : "status" },
        { frameId: 0 }
      ),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), 2500);
      })
    ]);
  } catch {
    info.health = null;
  } finally {
    clearTimeout(timer);
  }
  return info;
}
/** @param {object} api API do navegador. @returns {Promise<number|null>} Reconfirma a única executora sem consultar o jogo. */
export async function currentOwner(api) {
  const tabs = await api.tabs.query({ url: "https://riftstream.com.br/*" });
  const results = await Promise.all(tabs.map((t) => probe(api, t, false)));
  return classify(results, false, Date.now()).tab;
}
/** @param {object} api API local. @param {number|null} target Única aba elegível.
 * @returns {Promise<string>} Estado efetivo da proteção. */
export async function protectTab(api, target) {
  const area = api.storage.session;
  if (!area?.get || !area.set || !area.remove || !api.tabs.update) return "Indisponível";
  const owned = await area.get(null);
  for (const key of Object.keys(owned)) {
    if (!key.startsWith(prefix) || !owned[key]) continue;
    const id = Number(key.slice(prefix.length));
    if (id === target) continue;
    let tab;
    try {
      tab = await api.tabs.get(id);
    } catch {
      await area.remove(key);
      continue;
    }
    if (tab.autoDiscardable === false) await api.tabs.update(id, { autoDiscardable: true });
    await area.remove(key);
  }
  if (target === null) return "Inativa";
  const tab = await api.tabs.get(target);
  if (!tab.url?.startsWith("https://riftstream.com.br/") || tab.discarded) return "Inativa";
  const key = prefix + target;
  if (tab.autoDiscardable === false) return owned[key] ? "Ativa" : "Já protegida pelo navegador";
  if (tab.autoDiscardable !== true) return "Indisponível";
  await area.set({ [key]: true });
  try {
    await api.tabs.update(target, { autoDiscardable: false });
  } catch (error) {
    await area.remove(key);
    throw error;
  }
  return "Ativa";
}
/** @param {object} api APIs da extensão. @param {Function} [onOwner] Reconcilia a proteção da sessão. @param {Function} [exclusive] Fila de intenções. @returns {Function} Solicita verificação agrupada. */
export function farmHealth(api, onOwner, exclusive) {
  if (!api.tabs?.query || !api.storage?.local?.get || !api.storage.local.set) return () => {};
  const local = api.storage.local;
  const monitor = exclusive ? recoveryMonitor(api, probe, exclusive) : null;
  let known = new Set();
  let dirty = false,
    running = false,
    sample = false;
  const config = () => local.get({ masterEnabled: false, riftEnergy: null });
  /** @param {boolean} scheduled Alarme independente. @param {string} action Comando do painel. */
  async function check(scheduled, action) {
    const data = await config(),
      mode = energy(data.riftEnergy);
    const current = await api.alarms.get(alarm);
    if (!data.masterEnabled) {
      if (current) await api.alarms.clear(alarm);
      known.clear();
      if (monitor) {
        await api.storage.session?.remove?.("riftRescueOwner");
        const { riftRescueLog: log } = await local.get({ riftRescueLog: null });
        if (log && (log.owner != null || log.tabs?.length || log.pending))
          await local.set({ riftRescueLog: { ...log, owner: null, tabs: [], pending: null } });
      }
      await onOwner?.(null);
      await protectTab(api, null);
      return;
    }
    if (current?.periodInMinutes !== mode.minutes)
      await api.alarms.create(alarm, { periodInMinutes: mode.minutes });
    const tabs = await api.tabs.query({ url: "https://riftstream.com.br/*" });
    known = new Set(tabs.map((t) => t.id));
    const results = await Promise.all(tabs.map((t) => probe(api, t, scheduled)));
    const latest = await local.get({
      masterEnabled: false,
      riftEnergy: null,
      riftFarmHealth: null,
      riftPendingWrite: null
    });
    if (
      !latest.masterEnabled ||
      dirty ||
      JSON.stringify(latest.riftEnergy) !== JSON.stringify(data.riftEnergy)
    ) {
      dirty = true;
      sample ||= scheduled;
      return;
    }
    const now = Date.now();
    const state = classify(results, latest.riftPendingWrite, now);
    state.periodMs = scheduled ? mode.minutes * 60000 : 0;
    await onOwner?.(state.tab);
    try {
      state.protection = await protectTab(api, mode.protect ? state.tab : null);
    } catch {
      state.protection = "Não foi possível alterar a proteção";
    }
    await local.set({ riftFarmHealth: record(latest.riftFarmHealth, state, scheduled) });
    return monitor?.(results, state.periodMs, action);
  }
  /** @param {boolean} [scheduled] Chamado pelo alarme de saúde. @param {string} [action] Ação explícita da interface. */
  async function refresh(scheduled = false, action = "") {
    let message;
    dirty = true;
    sample ||= scheduled;
    if (running) return "Verificação em andamento. Tente novamente em instantes.";
    running = true;
    try {
      while (dirty) {
        dirty = false;
        const tick = sample;
        sample = false;
        try {
          message = (await check(tick, action)) ?? message;
          action = "";
        } catch {
          await onOwner?.(null);
          console.warn("Verificação de execução pendente.");
        }
      }
    } finally {
      running = false;
    }
    return message;
  }
  api.alarms.onAlarm.addListener((a) => {
    if (a.name === "rift-reload-confirm") void refresh();
    if (a.name === alarm) void refresh(true);
  });
  api.storage.onChanged.addListener((changes, area) => {
    if (
      area === "local" &&
      (changes.masterEnabled || changes.riftEnergy) &&
      [changes.masterEnabled, changes.riftEnergy].some(
        (c) => c && JSON.stringify(c.oldValue) !== JSON.stringify(c.newValue)
      )
    )
      void refresh();
  });
  api.tabs.onRemoved.addListener((id) => {
    if (known.has(id)) void refresh();
  });
  api.tabs.onUpdated.addListener((id, change, tab) => {
    if (
      (change.status === "complete" ||
        change.discarded !== undefined ||
        change.frozen !== undefined ||
        change.url) &&
      (known.has(id) || tab?.url?.startsWith("https://riftstream.com.br/"))
    )
      void refresh();
  });
  void refresh();
  return refresh;
}
