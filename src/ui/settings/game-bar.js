import { feedback, busyState } from "../modules/feedback.js";
/** @fileoverview Seletor único. Uma troca de seção apenas consulta dados. */
(() => {
  const api = globalThis.browser || chrome;
  const picker = document.getElementById("gameTab"),
    button = document.getElementById("gameRefresh"),
    note = document.getElementById("gameNotice");
  let revision = 0,
    selected = "",
    lost = false,
    timer;
  try {
    selected = window.sessionStorage.getItem("riftGameTab") || "";
  } catch {}
  /** @param {string} message Aviso local sem dados sensíveis.
   * @param {string} [state] Estado visual do aviso. */
  function notice(message, state = "empty") {
    clearTimeout(timer);
    feedback(note, state, message);
    note.hidden = !message;
    if (message)
      timer = setTimeout(() => {
        note.hidden = true;
      }, 5500);
  }
  /** @param {object[]} tabs Candidatas. @returns {Promise<object|undefined>} Aba principal ou única. */
  async function primary(tabs) {
    if (tabs.length === 1) return tabs[0];
    const statuses = await Promise.all(
      tabs.map((t) =>
        t.discarded || t.frozen
          ? null
          : window.RiftGameConnection.send(t.id, { channel: "rift-health", action: "read" }, 1500).catch(
              () => null
            )
      )
    );
    return tabs.find((_, i) => statuses[i]?.role === "Principal");
  }
  /** @param {boolean} [manual] Um clique explícito permite oferecer recarga de aba inacessível. */
  async function reload(manual = false) {
    const rev = ++revision,
      section = location.hash;
    button.disabled = true;
    busyState(button, true);
    button.textContent = "Atualizando…";
    notice("");
    const panel = document.getElementById(
      { "#inventario": "stockStatus", "#duelos": "arenaNote", "#visao": "liveInfo" }[section] || "gameNotice"
    );
    const unavailable = (state, message) => {
      if (panel && panel !== note) feedback(panel, state, message);
      else notice(message, state);
    };
    if (section !== "#debug") window.RiftConsole.detach();
    try {
      const games = await api.tabs.query({ url: "https://riftstream.com.br/*" });
      if (rev !== revision) return;
      let game = games.find((t) => String(t.id) === selected);
      if (!game && selected) {
        lost = true;
        selected = "";
      }
      if (!game && !lost) game = await primary(games);
      if (rev !== revision) return;
      picker.replaceChildren(...games.map((t) => new Option((t.title || "RiftStream") + " · " + t.id, t.id)));
      if (!game)
        picker.prepend(
          new Option(
            !games.length
              ? "Nenhuma aba do RiftStream"
              : lost
                ? "Aba fechada · selecione outra"
                : "Selecione a aba do jogo",
            ""
          )
        );
      const id = String(game?.id ?? "");
      if (id !== selected || !game) {
        window.RiftDashboard.clear();
        window.RiftArena.clear();
        window.RiftConsole.detach();
      }
      picker.value = selected = id;
      try {
        window.sessionStorage.setItem("riftGameTab", id);
      } catch {}
      if (
        game &&
        (game.discarded || game.frozen) &&
        !manual &&
        ["#duelos", "#inventario"].includes(section)
      ) {
        window.RiftDashboard.clear();
        window.RiftArena.clear();
        unavailable("warning", "Aba suspensa. Abra o jogo e clique em Atualizar.");
        return;
      }
      if (section === "#visao") {
        await window.RiftOverview.refresh();
      } else if (section === "#debug") {
        window.RiftConsole.connect();
        await Promise.all([window.RiftReport?.refreshDiagnosis?.(), manual && window.RiftHealth.refresh()]);
      } else if (section === "#estatisticas") {
        if (manual) await window.RiftStatsRefresh();
      } else if (section === "#inventario" || section === "#duelos") {
        if (!game) {
          unavailable(
            "empty",
            games.length
              ? "Selecione uma aba do jogo no cabeçalho."
              : "Abra o RiftStream e clique em Atualizar."
          );
          return;
        }
        if (section === "#duelos") await window.RiftArena.refresh();
        else await window.RiftDashboard.refresh(game, manual);
      } else if (manual) {
        if (section === "#monitor") await window.RiftReport.render();
        if (section !== "#monitor" && rev === revision) notice("Lista de abas atualizada.", "success");
      }
    } catch {
      if (rev === revision)
        unavailable("error", "Não foi possível atualizar. Confira a aba do jogo e tente novamente.");
    } finally {
      if (rev === revision) {
        busyState(button, false);
        button.disabled = false;
        button.textContent = "Atualizar";
      }
    }
  }
  picker.onchange = () => {
    lost = false;
    window.RiftDashboard.clear();
    window.RiftArena.clear();
    window.RiftConsole.detach();
    selected = picker.value;
    void reload();
  };
  button.onclick = () => void reload(true);
  window.addEventListener("hashchange", () => void reload());
  api.tabs.onRemoved?.addListener((id) => {
    if (String(id) === selected) {
      window.RiftDashboard.clear();
      window.RiftArena.clear();
      window.RiftConsole.detach();
      void reload();
    }
  });
  api.tabs.onUpdated?.addListener((id, change, tab) => {
    if (String(id) === selected && change.status === "loading") {
      revision++;
      window.RiftDashboard.clear();
      window.RiftArena.clear();
      window.RiftConsole.detach();
      busyState(button, false);
      button.disabled = false;
      button.textContent = "Atualizar";
    }
    if (
      change.status === "complete" &&
      String(id) === selected &&
      !tab.url?.startsWith("https://riftstream.com.br/")
    ) {
      void reload();
      return;
    }
    if (
      change.status === "complete" &&
      tab.url?.startsWith("https://riftstream.com.br/") &&
      (!selected || String(id) === selected)
    )
      void reload();
  });
  window.RiftGameBar = { reload };
  void reload();
})();
