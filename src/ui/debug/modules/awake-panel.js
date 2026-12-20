/** @fileoverview Consentimento de energia solicitado exclusivamente no clique da página de configurações. */
import { canAsk, canApply, durations, permission } from "../../../shared/modules/awake.js";
/** @param {object} api API do navegador. @param {Function} el Busca por identificador.
 * @returns {Function} Atualiza controles e duração usando o estado da sessão. */
export function awakePanel(api, el) {
  const start = el("awakeStart"),
    stop = el("awakeStop"),
    remove = el("awakeRemove"),
    duration = el("awakeDuration"),
    status = el("awakeStatus"),
    notice = el("awakeNotice");
  const supported = canAsk(api);
  if (!supported) {
    status.textContent =
      "Este navegador não oferece a integração opcional de energia. O monitor de execução continua disponível.";
    el("awakeControls").hidden = true;
    return () => {};
  }
  for (const n of durations)
    duration.add(new Option(n < 60 ? n + " minutos" : n === 60 ? "1 hora" : n / 60 + " horas", String(n)));
  duration.value = "60";
  let seq = 0,
    busy = false;
  const send = (action, minutes) => api.runtime.sendMessage({ channel: "rift-awake", action, minutes });
  /** Mostra o vencimento absoluto mesmo se o navegador atrasar um alarme. */
  async function render() {
    const id = ++seq;
    try {
      const [granted, { riftAwake: state }, { masterEnabled, riftEnergy }] = await Promise.all([
        api.permissions.contains(permission),
        api.storage.session.get("riftAwake"),
        api.storage.local.get({ masterEnabled: false, riftEnergy: null })
      ]);
      if (id !== seq) return;
      const active = !!state?.until,
        ready = masterEnabled && riftEnergy?.mode === "long";
      start.disabled = busy || active || !ready || (granted && !canApply(api));
      duration.disabled = busy || active;
      stop.disabled = busy;
      stop.hidden = !active;
      remove.disabled = busy;
      remove.hidden = !granted || !api.permissions.remove;
      const reason = active
        ? state.until <= Date.now()
          ? "Prazo vencido. Aguardando liberação."
          : "Proteção solicitada até " + new Date(state.until).toLocaleString("pt-BR") + " · Aba " + state.tab
        : state?.reason || "Proteção desligada.";
      status.textContent = [
        reason,
        granted
          ? canApply(api)
            ? "Permissão concedida."
            : "API indisponível após a concessão."
          : "Sem permissão.",
        ready ? "" : "Requer modo Prolongado e bot ligado."
      ]
        .filter(Boolean)
        .join(" ");
    } catch {
      status.textContent = "Não foi possível consultar o estado de energia.";
      start.disabled = true;
      stop.hidden = false;
      stop.disabled = busy;
    }
  }
  /** @param {string} action Iniciar, parar ou retirar a permissão. */
  async function act(action) {
    if (busy) return;
    busy = true;
    ++seq;
    start.disabled = stop.disabled = remove.disabled = true;
    notice.textContent = "";
    try {
      const minutes = Number(duration.value);
      // A solicitação deve ser a primeira chamada assíncrona deste clique.
      if (action === "start" && !(await api.permissions.request(permission))) {
        notice.textContent = "Permissão recusada. O bot continua sem solicitar energia.";
        return;
      }
      const result = await send(action === "start" ? "start" : "stop", minutes);
      if (!result?.ok) throw Error(result?.error || "O serviço não confirmou a ação.");
      if (action === "remove") {
        const removed = await api.permissions.remove(permission);
        notice.textContent = removed
          ? "Permissão revogada."
          : "Proteção encerrada. Confira a permissão no navegador.";
      }
    } catch (error) {
      notice.textContent = error.message || "Falha na solicitação de energia.";
    } finally {
      busy = false;
      await render();
    }
  }
  start.onclick = () => act("start");
  stop.onclick = () => act("stop");
  remove.onclick = () => act("remove");
  api.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes.riftAwake && !document.hidden && location.hash === "#energia")
      void render();
  });
  const changed = () => {
    if (!document.hidden && location.hash === "#energia") void render();
  };
  api.permissions.onRemoved?.addListener(changed);
  api.permissions.onAdded?.addListener(changed);
  return render;
}
