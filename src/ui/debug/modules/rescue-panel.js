/** @fileoverview Preferências globais de recuperação e histórico local sem URLs. */
import { settings, reloadBounds, reasons } from "../../../shared/modules/reload-policy.js";
/** @param {object} api Navegador. @param {Function} el Busca por ID. @param {object} store Preferências locais. @returns {Function|undefined} Renderização reativa. */
export function rescuePanel(api, el, store) {
  const root = el("rescuePanel");
  if (!root?.querySelectorAll) return;
  const fields = [...root.querySelectorAll("[data-rescue]")],
    buttons = [...root.querySelectorAll("[data-repair]")];
  const notice = el("rescueNotice");
  for (const input of fields) {
    const key = input.dataset.rescue;
    input.onchange = async () => {
      const range = reloadBounds[key],
        value = range ? input.valueAsNumber : input.checked;
      if (range && (!Number.isSafeInteger(value) || value < range[0] || value > range[1])) {
        notice.textContent = "Informe um inteiro de " + range[0] + " a " + range[1] + ".";
        return;
      }
      input.disabled = true;
      try {
        const { riftRescue } = await store.get({ riftRescue: {} });
        await store.set({ riftRescue: { ...settings(riftRescue), [key]: value } });
        notice.textContent = "Preferência salva neste navegador.";
      } catch (error) {
        store.report(error);
        notice.textContent = "Falha ao salvar. Confira a preferência.";
      } finally {
        input.disabled = false;
      }
    };
  }
  for (const button of buttons)
    button.onclick = async () => {
      const action = button.dataset.repair;
      if (
        action === "reload" &&
        !window.confirm(
          "Recarregar a última aba principal, inclusive se estiver em uso? Alterações não salvas no jogo podem ser perdidas."
        )
      )
        return;
      for (const b of buttons) b.disabled = true;
      notice.textContent = "Verificando…";
      try {
        notice.textContent = await api.runtime.sendMessage({ channel: "rift-rescue", action });
      } catch {
        notice.textContent = "Serviço de recuperação indisponível.";
      } finally {
        for (const b of buttons) b.disabled = false;
      }
    };
  const time = (t) => (t ? new Date(t).toLocaleString("pt-BR") : "—");
  const list = (id, entries) =>
    el(id).replaceChildren(
      ...entries.map((text) => {
        const li = document.createElement("li");
        li.textContent = text;
        return li;
      })
    );
  return (raw, log) => {
    const o = settings(raw);
    for (const input of fields) {
      if (input === document.activeElement || input.disabled) continue;
      const v = o[input.dataset.rescue];
      if (input.type === "checkbox") input.checked = v;
      else input.value = v;
    }
    const history = (log?.events || []).filter((e) => Date.now() - e.at < 604800000);
    const rows = history.filter((e) => Date.now() - e.at < 86400000);
    const count = (k) => rows.filter((e) => e.kind === k).length;
    const mean = rows.reduce((n, e) => n + (e.ms || 0), 0) / count("success");
    el("rescueSummary").textContent =
      "24 h · " +
      count("read") +
      " leituras recuperadas · " +
      count("transfer") +
      " transferências · " +
      count("reload") +
      " recargas · " +
      count("success") +
      " confirmadas · " +
      count("failed") +
      " falhas" +
      (Number.isFinite(mean) ? " · média " + Math.round(mean / 1000) + " s" : "");
    el("rescueState").textContent = log?.note || "";
    list(
      "rescueTabs",
      log?.tabs?.length
        ? log.tabs.map(
            (t) =>
              "Aba " +
              t.id +
              " · " +
              (reasons[t.key] || t.role) +
              " · falhas seguidas " +
              t.count +
              " · resposta da extensão " +
              time(t.reply) +
              " · servidor " +
              time(t.response) +
              " · ciclo " +
              time(t.cycle) +
              " · ação " +
              time(t.success) +
              " · leitura " +
              time(t.reading) +
              " · duelo " +
              time(t.duel) +
              " · próxima verificação de duelo " +
              time(t.next)
          )
        : ["Nenhuma aba monitorada."]
    );
    const filter = el("rescueFilter");
    const show = () => {
      const items = history
        .filter((e) => !filter.value || e.kind === filter.value)
        .map((e) => time(e.at) + " · Aba " + e.id + " · " + e.text);
      list("rescueHistory", items.length ? items : ["Nenhum registro neste filtro."]);
    };
    filter.onchange = show;
    show();
  };
}
