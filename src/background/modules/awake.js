/** @fileoverview Solicitação temporária de energia. A permissão persistente não autoriza reativação em outra sessão. */
import { canAsk, canApply, durations, permission } from "../../shared/modules/awake.js";
const alarm = "rift-awake-until";
/** @param {object} api APIs da extensão. @param {Function} owner Consulta sem efeitos à eleição de abas.
 * @returns {object} Controlador serial de ativação, encerramento e reconciliação. */
export function awakeController(api, owner) {
  const session = api.storage?.session;
  let queue = Promise.resolve(),
    applied = false;
  const unsupported = { ok: false, error: "Proteção de energia indisponível neste navegador." };
  const read = async () => (await session.get("riftAwake")).riftAwake;
  /** @param {string} reason Motivo visível no painel. @returns {Promise<object>} Estado encerrado. */
  async function release(reason) {
    if (api.power?.releaseKeepAwake) await api.power.releaseKeepAwake();
    applied = false;
    await session.set({ riftAwake: { until: 0, reason } });
    await api.alarms.clear(alarm);
    return { ok: true };
  }
  /** @param {object} msg Ação validada. @returns {Promise<object>} Resultado da transição. */
  async function run(msg) {
    let saved = await read();
    const start = msg.action === "start";
    if (msg.action === "stop") return release(msg.reason ?? "Desativada pelo usuário.");
    if (!start && !saved?.until) return { ok: true };
    if (start && !durations.includes(msg.minutes)) return { ok: false, error: "Duração inválida." };
    const now = Date.now();
    if (
      saved?.until &&
      (!Number.isSafeInteger(saved.until) || saved.until <= now || saved.until > now + 1440 * 60000)
    ) {
      const ended = await release("Prazo encerrado.");
      if (!start) return ended;
      saved = null;
    }
    if (msg.action === "expire") {
      await api.alarms.create(alarm, { when: saved.until });
      return { ok: true };
    }
    if (!(await api.permissions.contains(permission)) || !canApply(api)) {
      if (saved?.until) await release("Permissão ou API indisponível.");
      return unsupported;
    }
    const tab = start ? await owner() : msg.tab;
    const { masterEnabled, riftEnergy } = await api.storage.local.get({
      masterEnabled: false,
      riftEnergy: null
    });
    if (
      !masterEnabled ||
      riftEnergy?.mode !== "long" ||
      !Number.isInteger(tab) ||
      tab < 0 ||
      (!start && tab !== saved.tab)
    ) {
      if (saved?.until) await release("Bot pausado, modo alterado ou executora indisponível.");
      return { ok: false, error: "Ligue o bot no modo Prolongado e aguarde uma única aba principal." };
    }
    if (start && saved?.until > Date.now())
      return { ok: false, error: "Já existe uma proteção ativa. Encerre-a antes de iniciar outra." };
    const state = start ? { tab, until: Date.now() + msg.minutes * 60000 } : saved;
    if (state.until <= Date.now()) return release("Prazo encerrado.");
    if (!applied || start) {
      await api.alarms.create(alarm, { when: state.until });
      await api.power.requestKeepAwake("system");
      applied = true;
      if (start) await session.set({ riftAwake: state });
    }
    return { ok: true };
  }
  /** @param {object} msg Evento local. @returns {Promise<object>} A falha não bloqueia o próximo pedido. */
  function dispatch(msg) {
    if (!canAsk(api)) return Promise.resolve(unsupported);
    const task = queue
      .then(() => run(msg))
      .catch(async () => {
        try {
          await release("Falha ao aplicar a proteção.");
        } catch {
          console.warn("Confira a permissão de energia do Rift Auto.");
        }
        return { ok: false, error: "Falha na proteção de energia. Confira a permissão do navegador." };
      });
    queue = task;
    return task;
  }
  const sync = (tab) => dispatch({ action: "sync", tab });
  if (canAsk(api)) {
    api.alarms.onAlarm.addListener((a) => {
      if (a.name === alarm) void dispatch({ action: "expire" });
    });
    api.permissions.onRemoved?.addListener((change) => {
      if (change.permissions?.includes("power"))
        void dispatch({ action: "stop", reason: "Permissão revogada." });
    });
    api.storage.onChanged.addListener((changes, area) => {
      if (
        area === "local" &&
        ((changes.masterEnabled && changes.masterEnabled.newValue !== true) ||
          (changes.riftEnergy && changes.riftEnergy.newValue?.mode !== "long"))
      )
        void sync(null);
    });
  }
  return { sync, dispatch };
}
