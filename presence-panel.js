/** @fileoverview Presença por aba, sem enviar requisições HTTP nem acordar abas descartadas. */
(() => {
  const api = globalThis.browser || chrome;
  const panel = document.getElementById("presencePanel");
  const list = document.getElementById("presenceList");
  const labels = {
    online: "Online",
    offline: "Sem canal",
    afk: "AFK",
    paused: "Bot desligado",
    expired: "Sessão expirada",
    switching: "Trocando personagem",
    waiting: "Aguardando personagem",
    unknown: "Dados incompletos",
    stale: "Dados desatualizados",
    missing: "Sem conexão com a aba",
    sleeping: "Aba suspensa"
  };
  let generation = 0,
    entries = [];
  const clock = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  /** @param {number} ms Tempo até AFK. @returns {string} Contagem em horas, minutos e segundos. */
  function countdown(ms) {
    const s = Math.ceil(ms / 1000);
    return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
  }
  /** @param {string} tag Nome da tag. @param {string} value Texto sem HTML. @returns {HTMLElement} */
  function node(tag, value) {
    const item = document.createElement(tag);
    item.textContent = value;
    return item;
  }
  /** Atualiza o relógio usando os horários originais, sem depender da frequência do temporizador. */
  function tick() {
    if (panel.hidden || document.hidden) return;
    for (const { data, badge, remaining } of entries) {
      const state = window.RiftPresence.evaluate(data);
      badge.textContent = labels[state.status];
      badge.className = "activity-state " + state.status;
      remaining.textContent = state.remaining == null ? "—" : countdown(state.remaining);
    }
  }
  /** @param {object} tab Aba do jogo. @param {object} data Metadados de presença.
   * @returns {HTMLElement} Quadro de atividade da aba. */
  function card(tab, data) {
    const box = node("div", ""),
      header = node("div", ""),
      badge = node("span", ""),
      details = node("dl", "");
    const name = data.name || "RiftStream";
    header.append(node("strong", name + " · Aba " + tab.id), badge);
    const remaining = node("dd", "");
    const fields = [
      ["Última atividade", node("dd", data.activeAt == null ? "—" : clock.format(data.activeAt))],
      ["Limite de AFK", node("dd", data.minutes == null ? "—" : data.minutes + " min")],
      ["Tempo até AFK", remaining],
      ["Última sincronização", node("dd", data.syncedAt == null ? "—" : clock.format(data.syncedAt))]
    ];
    for (const [label, value] of fields) {
      const pair = node("div", "");
      pair.append(node("dt", label), value);
      details.append(pair);
    }
    box.append(header, details);
    entries.push({ data, badge, remaining });
    return box;
  }
  /** @param {object} tab Aba do jogo. @returns {Promise<object>} Última leitura local da aba. */
  async function query(tab) {
    if (tab.discarded || tab.frozen) return { status: "sleeping" };
    let timer;
    try {
      const result = await Promise.race([
        api.tabs.sendMessage(tab.id, { channel: "rift-presence" }),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), 2000);
        })
      ]);
      if (result) return result;
    } catch {
      /* A aba pode ter sido fechada ou a extensão recarregada. */
    } finally {
      clearTimeout(timer);
    }
    return { status: "missing" };
  }
  /** Busca somente metadados locais das abas enquanto o painel está visível. */
  async function refresh() {
    const seq = ++generation;

    if (panel.hidden || document.hidden) return;
    try {
      const tabs = await api.tabs.query({ url: "https://riftstream.com.br/*" });
      if (seq !== generation) return;
      const results = await Promise.all(tabs.map(query));
      if (seq !== generation) return;
      entries = [];
      list.replaceChildren(...tabs.map((t, i) => card(t, results[i])));
      if (!tabs.length) list.textContent = "Abra o RiftStream para acompanhar a atividade.";
      tick();
    } catch {
      if (seq === generation) {
        entries = [];
        list.textContent = "Reabra Configurações para recuperar a conexão.";
      }
    }
  }
  const visible = globalThis.RiftPanels.register({
    sections: ["#estatisticas", "#inventario"],
    tasks: [
      [refresh, 5000],
      [tick, 1000]
    ],
    start() {
      panel.hidden = false;
      void refresh();
    },
    stop() {
      generation++;
      entries = [];
      panel.hidden = true;
      list.replaceChildren();
    }
  });
  api.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.masterEnabled && visible()) void refresh();
  });
})();
