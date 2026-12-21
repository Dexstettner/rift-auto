/** @fileoverview Estado das abas por mensagem local, sem acordar páginas descartadas. */
import { tone } from "./modules/status.js";
import { energyPanel } from "./modules/energy-panel.js";
import { describeCapabilities } from "../../shared/modules/capabilities.js";
(() => {
  const api = globalThis.browser || chrome;
  if (document.getElementById("energyMode")?.tagName === "SELECT") energyPanel(api);
  const root = document.getElementById("healthTabs"),
    feedback = document.getElementById("healthFeedback");
  const notice = document.getElementById("browserCapabilities");
  if (notice) notice.textContent = describeCapabilities(api).join(" ");
  let seq = 0,
    pending = null,
    retry;
  const time = (t) => (t ? new Date(t).toLocaleTimeString("pt-BR") : "—");
  /** @param {number} id Aba selecionada. @param {string} action Consulta ou pedido de transferência.
   * @returns {Promise<object|null>} Resposta limitada por prazo. */
  async function send(id, action) {
    let timer;
    try {
      return await Promise.race([
        api.tabs.sendMessage(id, { channel: "rift-health", action }, { frameId: 0 }),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), 2200);
        })
      ]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  /** @param {object} tab Aba. @param {object|null} h Diagnóstico. @param {boolean} stable Eleição confirmada.
   * @returns {HTMLElement} Linha da leitura conjunta. */
  function row(tab, h, stable) {
    const box = document.createElement("article");
    const title = document.createElement("strong");
    const role = h?.role || (tab.discarded || tab.frozen ? "Suspensa" : "Sem resposta · recarregue o jogo");
    tone(title, !h && !tab.discarded && !tab.frozen ? "Sem resposta da extensão" : role);
    title.textContent = "Aba " + tab.id + " · " + role;
    box.append(title);
    if (!h?.queue) return box;
    const detail = document.createElement("p");
    const q = h.queue;
    const lines = [
      !h.online ? "Sem conexão de rede" : h.stalled ? "Sem leitura do personagem há mais de 90 s" : ""
    ];
    if (h.role === "Principal") {
      lines.push(
        "Último ciclo " +
          time(h.lastCycle) +
          " · Resposta " +
          time(h.lastResponse) +
          " · Ação bem-sucedida " +
          time(h.lastSuccess),
        "Na fila " +
          q.queued +
          " · " +
          (q.type
            ? q.type + " há " + Math.max(0, Math.floor((Date.now() - q.started) / 1000)) + " s"
            : "Sem operação em andamento") +
          " · Recuperação " +
          (h.lastRecovery ? time(h.lastRecovery) : "nenhuma registrada")
      );
      if (h.reconciling)
        lines.push("Operações pausadas até confirmar o inventário após uma tentativa pendente.");
      for (const p of h.pauses)
        lines.push(
          (p.status === 429 ? "Chamadas automáticas" : p.type) +
            " · " +
            (p.status ? "HTTP " + p.status : "Falha de comunicação") +
            " · Pausa até " +
            time(p.until)
        );
    }
    detail.textContent = lines.filter(Boolean).join("\n");
    if (detail.textContent) box.append(detail);
    if (stable && h.canTake && h.role === "Observadora") {
      const take = document.createElement("button");
      take.textContent = "Assumir controle";
      take.type = "button";
      take.onclick = async () => {
        if (pending || !root.contains(take)) return;
        const request = { id: tab.id, until: Date.now() + 23000 };
        pending = request;
        seq++;
        clearTimeout(retry);
        for (const button of root.querySelectorAll("button")) button.disabled = true;
        feedback.textContent = "Transferindo para a aba " + tab.id + "…";
        const response = await send(tab.id, "take");
        if (request !== pending) return;
        if (!response?.requested) {
          pending = null;
          feedback.textContent = "Não foi possível confirmar a transferência.";
        }
        await refresh();
      };
      box.append(take);
    }
    return box;
  }
  /** Descarta leituras atrasadas depois de navegar para outra área. */
  async function refresh() {
    const rev = ++seq;
    try {
      const tabs = await api.tabs.query({ url: "https://riftstream.com.br/*" });
      const states = await Promise.all(
        tabs.map((t) => (t.discarded || t.frozen ? null : send(t.id, "read")))
      );
      if (rev !== seq) return;
      const leaders = tabs.filter((_, i) => states[i]?.role === "Principal");
      if (pending) {
        if (leaders.length === 1 && leaders[0].id === pending.id) {
          feedback.textContent = "Controle confirmado na aba " + pending.id + ".";
          pending = null;
        } else if (Date.now() >= pending.until || !tabs.some((t) => t.id === pending.id)) {
          feedback.textContent = "Transferência não confirmada. Confira a aba do jogo.";
          pending = null;
        }
      }
      const stable = !pending && leaders.length === 1;
      const rows = tabs.map((tab, i) => row(tab, states[i], stable));
      clearTimeout(retry);
      if (!stable && (pending || states.some((h) => h?.canTake) || leaders.length > 1)) {
        retry = setTimeout(refresh, pending ? 300 : 1000);
      }
      root.replaceChildren(...rows);
      if (!rows.length) root.textContent = "Abra uma aba do RiftStream.";
    } catch {
      if (rev === seq) root.textContent = "Não foi possível consultar as abas.";
    }
  }
  window.RiftStreamStorage.onChanged((changes) => {
    if (!changes.riftHandoff || location.hash !== "#debug" || document.hidden) return;
    clearTimeout(retry);
    retry = setTimeout(refresh, 80);
  });
  window.RiftHealth = { refresh };
  globalThis.RiftPanels.register({
    sections: ["#debug"],
    tasks: [[refresh, 5000]],
    start: refresh,
    stop() {
      clearTimeout(retry);
      seq++;
    }
  });
})();
