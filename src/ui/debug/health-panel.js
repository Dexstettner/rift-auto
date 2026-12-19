/** @fileoverview Estado das abas por mensagem local, sem acordar páginas descartadas. */
(() => {
  const api = globalThis.browser || chrome;
  const root = document.getElementById("healthTabs"),
    feedback = document.getElementById("healthFeedback");
  let seq = 0;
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
  /** @param {object} tab Dados públicos da aba. @returns {Promise<HTMLElement>} Diagnóstico local. */
  async function row(tab) {
    const h = tab.discarded || tab.frozen ? null : await send(tab.id, "read");
    const box = document.createElement("article");
    const title = document.createElement("strong");
    const role = h?.role || (tab.discarded || tab.frozen ? "Suspensa" : "Sem resposta · recarregue o jogo");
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
          time(h.lastRecovery)
      );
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
    if (h.canTake) {
      const take = document.createElement("button");
      take.textContent = "Assumir controle";
      take.type = "button";
      take.onclick = async () => {
        take.disabled = true;
        const response = await send(tab.id, "take");
        feedback.textContent = response?.requested
          ? "Transferência solicitada para a aba " + tab.id + ". Aguarde a liberação da aba principal."
          : "Não foi possível transferir. Confira a aba.";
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
      const rows = await Promise.all(tabs.map(row));
      if (rev !== seq) return;
      root.replaceChildren(...rows);
      if (!rows.length) root.textContent = "Abra uma aba do RiftStream.";
    } catch {
      if (rev === seq) root.textContent = "Não foi possível consultar as abas.";
    }
  }
  document.getElementById("checkHealth").onclick = refresh;
  globalThis.RiftPanels.register({
    sections: ["#debug"],
    tasks: [[refresh, 5000]],
    start: refresh,
    stop() {
      seq++;
    }
  });
})();
