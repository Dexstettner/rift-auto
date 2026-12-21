/** @fileoverview Política de energia e observações do monitor do navegador. */
import { rescuePanel } from "./rescue-panel.js";
import { feedback, busyState } from "../../modules/feedback.js";
import { awakePanel } from "./awake-panel.js";
import { tone, legend } from "./status.js";
import { energy } from "../../../shared/modules/energy.js";
/** @param {object} api API do navegador. Não acorda abas ocultas do painel. */
export function energyPanel(api) {
  const el = (id) => document.getElementById(id);
  const root = el("energia");
  if (!root) return;
  legend(el("energyMetrics"));
  legend(el("farmSummary"));
  legend(el("healthTabs"));
  const store = window.RiftStreamStorage;
  const powerState = awakePanel(api, el);
  const rescue = rescuePanel(api, el, store);
  const time = (at) => (at ? new Date(at).toLocaleTimeString("pt-BR") : "—");
  let seq = 0,
    visible = () => false;
  /** Atualiza o painel apenas com dados locais e descarta respostas fora de ordem. */
  async function render() {
    const run = ++seq;
    try {
      const {
        riftRescue,
        riftRescueLog,
        riftEnergy,
        masterEnabled,
        riftFarmHealth: h
      } = await store.get({
        riftRescue: {},
        riftRescueLog: {},
        riftEnergy: null,
        masterEnabled: false,
        riftFarmHealth: null
      });
      if (run !== seq) return;
      rescue?.(riftRescue, riftRescueLog);
      const config = energy(riftEnergy);
      const stale = h && Date.now() - h.at > (config.minutes * 60 + 30) * 1000;
      const status = !masterEnabled
        ? "Bot desligado"
        : !h
          ? "Aguardando verificação"
          : stale
            ? "Verificação atrasada"
            : h.status;
      tone(el("farmSummary"), status);
      el("farmSummary").textContent = [
        config.label,
        status,
        masterEnabled && h?.tab != null ? "Aba " + h.tab : "",
        h ? "Última verificação às " + time(h.at) : ""
      ]
        .filter(Boolean)
        .join(" · ");
      el("energyMode").value = config.mode;
      el("protectOwner").checked = config.protect;
      el("energyPolicy").textContent =
        "Personagem a cada " +
        config.character / 1000 +
        " s · Monitor da aba a cada " +
        config.watch / 1000 +
        " s · Verificação independente a cada " +
        config.minutes +
        " min.";
      const samples = (h?.samples ?? []).filter((s) => s.at > Date.now() - 86400000);
      const good = samples.filter((s) => s.ok).length;
      const readings = [
        ["Estado", status],
        ["Executora", masterEnabled && h?.tab != null ? "Aba " + h.tab : "—"],
        ["Proteção contra descarte", masterEnabled ? (h?.protection ?? "Aguardando") : "Inativa"],
        ["Última resposta", time(h?.lastResponse)],
        ["Último ciclo", time(h?.lastCycle)],
        ["Última ação bem-sucedida", time(h?.lastSuccess)],
        ["Última recuperação", h?.lastRecovery ? time(h.lastRecovery) : "Nenhuma registrada"],
        ["Atraso do temporizador", h?.delay == null ? "—" : (h.delay / 1000).toLocaleString("pt-BR") + " s"],
        ["Operação pendente na leitura", !h ? "—" : h.pending ? "Sim" : "Não"],
        [
          "Disponibilidade amostral · 24 h",
          samples.length
            ? ((100 * good) / samples.length).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) +
              "% · " +
              good +
              "/" +
              samples.length
            : "Sem amostras"
        ]
      ];
      el("energyMetrics").replaceChildren(
        ...readings.map(([name, value]) => {
          const box = document.createElement("article"),
            title = document.createElement("span"),
            v = document.createElement("strong");
          title.textContent = name;
          v.textContent = value;
          if (name === "Estado") tone(v, status);
          box.append(title, v);
          return box;
        })
      );
      const events = (h?.events ?? []).filter((e) => e.at > Date.now() - 86400000);
      el("energyHistory").replaceChildren(
        ...events.map((e) => {
          const row = document.createElement("li");
          tone(row, e.status);
          row.textContent = time(e.at) + " · " + e.status + (e.tab == null ? "" : " · Aba " + e.tab);
          return row;
        })
      );
      feedback(
        el("energyEmpty"),
        "empty",
        events.length ? "" : "Nenhuma mudança de estado nas últimas 24 horas."
      );
      el("energyEmpty").hidden = !!events.length;
      feedback(el("energyReadError"), "error", "");
    } catch {
      if (run !== seq) return;
      feedback(
        el("energyReadError"),
        "error",
        "Falha ao consultar os dados de execução. A última leitura pode estar desatualizada. Reabra o painel."
      );
      tone(el("farmSummary"), "Sem resposta da extensão");
      el("farmSummary").textContent = "Dados de execução indisponíveis. Reabra o painel de energia.";
    }
  }
  /** @param {boolean} reset Usa a proteção inicial do modo escolhido. */
  async function save(reset) {
    const mode = el("energyMode").value,
      protect = reset ? energy({ mode }).protect : el("protectOwner").checked;
    el("energyMode").disabled = el("protectOwner").disabled = true;
    busyState(el("energyMode"), true);
    feedback(el("energyNotice"), "loading", "Salvando preferência…");
    try {
      await store.set({ riftEnergy: { mode, protect } });
      feedback(el("energyNotice"), "success", "Preferência salva neste navegador.");
    } catch {
      feedback(el("energyNotice"), "error", "Falha ao salvar a preferência.");
    } finally {
      busyState(el("energyMode"), false);
      el("energyMode").disabled = el("protectOwner").disabled = false;
      await render();
    }
  }
  el("energyMode").onchange = () => save(true);
  el("protectOwner").onchange = () => save(false);
  const probe = () => {
    void powerState();
    if (location.hash === "#energia")
      api.runtime.sendMessage({ channel: "rift-farm-check" }).catch(() => {
        feedback(el("energyNotice"), "error", "Serviço de verificação indisponível.");
      });
  };
  visible = globalThis.RiftPanels.register({
    sections: ["#visao", "#energia"],
    tasks: [[render, 30000]],
    start: render,
    stop() {
      seq++;
    }
  });
  globalThis.RiftPanels.register({ sections: ["#energia"], tasks: [], start: probe, stop() {} });
  store.onChanged((changes) => {
    if (visible() && location.hash === "#energia" && (changes.riftEnergy || changes.masterEnabled))
      void powerState();
    if (
      visible() &&
      (changes.riftEnergy ||
        changes.masterEnabled ||
        changes.riftFarmHealth ||
        changes.riftRescue ||
        changes.riftRescueLog)
    )
      void render();
  });
}
