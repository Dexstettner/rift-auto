/** @fileoverview Painel da arena. O temporizador da interface só consulta o estado local da aba. */
(() => {
  const api = globalThis.browser || chrome;
  const el = (key) => document.getElementById("arena" + key);
  const picker = el("Tab");
  const controls = ["Order", "Reserve", "Classes"];
  const picks = [...el("Classes").querySelectorAll("input")];
  const selected = () => picks.filter((input) => input.checked).map((input) => input.value);
  const applyClasses = (classes) => {
    for (const input of picks) input.checked = classes.includes(input.value);
  };
  let saved = [];
  for (const input of picks)
    input.onchange = async () => {
      saved = selected();
      await window.RiftStreamStorage.set({ duelClasses: saved });
    };
  let view = {},
    pending = false,
    polling = false,
    revision = 0;
  const fmt = (n) => (Number.isFinite(n) ? n.toLocaleString("pt-BR") : "—");
  const duration = (n) =>
    [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60].map((x) => String(x).padStart(2, "0")).join(":");
  /** @param {string} tag Elemento. @param {string} text Conteúdo textual. @returns {HTMLElement} Nó seguro. */
  function node(tag, text) {
    const n = document.createElement(tag);
    n.textContent = text;
    return n;
  }
  /** @param {string} key Destino. @param {string[]} headings Cabeçalhos. @param {Array[]} rows Registros. */
  function table(key, headings, rows) {
    const box = el(key);
    if (!rows.length) {
      box.textContent = "Sem registros.";
      return;
    }
    const grid = node("table", "");
    for (const [i, values] of [headings, ...rows].entries()) {
      const tr = node("tr", "");
      for (const value of values) {
        const cell = node(i ? "td" : "th", value);
        if (i && (value === "Vitória" || value === "Derrota"))
          cell.className = value === "Vitória" ? "arenaWin" : "arenaLoss";
        tr.append(cell);
      }
      grid.append(tr);
    }
    box.replaceChildren(grid);
  }
  /** @param {object[]} rows Histórico do jogo. Agrega por dia do calendário local. */
  function chart(rows) {
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - 6 + i);
      const list = rows.filter((r) => new Date(r.at).setHours(0, 0, 0, 0) === +d);
      const wins = list.filter((r) => r.won).length;
      return {
        date: i === 6 ? "Hoje" : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }),
        wins,
        losses: list.length - wins
      };
    });
    const peak = Math.max(1, ...days.map((d) => d.wins + d.losses));
    el("Chart").replaceChildren(
      ...days.map((d) => {
        const col = node("div", "");
        const stack = node("div", "");
        stack.className = "arenaStack";
        for (const k of ["losses", "wins"]) {
          const bar = node("span", "");
          bar.style.height = (100 * d[k]) / peak + "%";
          stack.append(bar);
        }
        const counts = node("div", "");
        counts.append(node("b", d.wins), " / ", node("b", d.losses));
        col.append(counts, stack, node("small", d.date));
        col.title = d.date + " · " + d.wins + " vitórias · " + d.losses + " derrotas";
        return col;
      })
    );
  }
  /** Mostra horários, resultado pessoal e variação de honra, inclusive em defesas. */
  function history() {
    const filter = el("Filter").value;
    const rows = (view.snapshot?.history || []).filter(
      (r) => filter === "all" || r.won === (filter === "won")
    );
    table(
      "Log",
      ["Data", "Iniciativa", "Adversário", "Resultado", "Honra", "Total"],
      rows.map((r) => [
        new Date(r.at).toLocaleString("pt-BR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit"
        }),
        r.mine ? "Ataque" : "Defesa",
        r.name,
        r.won ? "Vitória" : "Derrota",
        (r.delta > 0 ? "+" : "") + fmt(r.delta),
        fmt(r.honor)
      ])
    );
  }
  /** Atualiza a estimativa local sem disparar chamadas ao jogo. */
  function plan() {
    const data = view.snapshot,
      s = data?.state;
    const reserve = el("Reserve").valueAsNumber;
    const ok = s && Number.isInteger(reserve) && reserve >= 0 && reserve + s.energyCost <= s.energyMax;
    el("Start").disabled = !ok || pending || !!view.active || !!view.busy;
    el("Read").disabled = pending || !!view.busy;
    el("Stop").disabled = !view.active;
    for (const key of controls) el(key).disabled = !!view.active || pending;
    if (!s) {
      el("Plan").textContent = "Consulte a arena para verificar o custo.";
      return;
    }
    if (!ok) {
      el("Plan").textContent = "Informe uma reserva entre 0 e " + (s.energyMax - s.energyCost) + ".";
      return;
    }
    const seconds = view.active
      ? Math.max(0, Math.ceil((view.next - Date.now()) / 1000))
      : Math.max(
          0,
          s.secondsToNext +
            (reserve + s.energyCost - s.energy - 1) * s.regenSeconds -
            Math.floor((Date.now() - data.at) / 1000)
        );
    el("Plan").textContent =
      s.energyCost +
      " de energia por duelo · +1 a cada " +
      s.regenSeconds +
      " s · " +
      (view.active ? "Sessão contínua · " : "") +
      (seconds > 0 ? "Próxima verificação em " + duration(seconds) : "Energia será conferida antes da luta.");
  }
  /** Mostra somente dados confirmados pela aba selecionada. */
  function render() {
    el("Note").textContent = view.status || "Abra o jogo, ligue o bot e atualize a arena.";
    const snap = view.snapshot,
      s = snap?.state;
    el("Totals").replaceChildren();
    if (s) {
      const n = s.wins + s.losses;
      for (const [label, value] of [
        ["Energia", s.energy + "/" + s.energyMax],
        ["Honra", fmt(s.honor)],
        ["Posição", fmt(s.rank)],
        ["Vitórias", fmt(s.wins)],
        ["Derrotas", fmt(s.losses)],
        ["Aproveitamento", n ? fmt(Math.round((1000 * s.wins) / n) / 10) + "%" : "—"]
      ]) {
        const block = node("div", label);
        block.append(node("strong", value));
        el("Totals").append(block);
      }
    }
    if (view.active) {
      el("Order").value = view.order;
      el("Reserve").value = view.reserve;
    }
    applyClasses(view.active ? view.classes : saved);
    table(
      "Opp",
      ["Nome", "Classe", "Nível", "Honra", "Vitória", "Derrota"],
      (snap?.opponents || []).map((o) => [
        o.name,
        { archer: "Arqueiro", warrior: "Guerreiro", cleric: "Clérigo" }[o.cls] ?? o.cls,
        fmt(o.level),
        fmt(o.honor),
        "+" + fmt(o.winGain),
        "−" + fmt(o.loseLoss)
      ])
    );
    history();
    chart(snap?.history || []);
    plan();
  }
  /** @param {string} action Comando explícito ou consulta do estado em memória. */
  async function send(action) {
    const passive = action === "status";
    if (!picker.value || pending || (passive && polling)) return;
    const id = Number(picker.value),
      rev = ++revision;
    if (passive) polling = true;
    else pending = true;
    plan();
    try {
      const result = await globalThis.RiftGameConnection.send(
        id,
        {
          channel: "duels",
          action,
          order: el("Order").value,
          reserve: el("Reserve").valueAsNumber,
          classes: selected()
        },
        20000
      );
      if (rev !== revision) return;
      if (result.error) {
        el("Note").textContent = result.error;
        return;
      }
      const changed =
        view.snapshot?.at !== result.snapshot?.at ||
        result.status !== view.status ||
        view.active !== result.active;
      view = result;
      if (changed || !passive) render();
    } catch {
      if (rev === revision) {
        view = { status: "Aba indisponível. Confira o jogo e atualize a arena." };
        render();
      }
    } finally {
      if (passive) polling = false;
      else pending = false;
      plan();
    }
  }
  /** Atualiza a seleção de abas sem escolher entre várias contas. */
  async function tabs() {
    if (location.hash !== "#duelos") return;
    const games = await api.tabs.query({ url: "https://riftstream.com.br/*" });
    const chosen = picker.value;
    picker.replaceChildren(...games.map((g) => new Option((g.title || "RiftStream") + " · " + g.id, g.id)));
    if (games.length !== 1)
      picker.prepend(new Option(games.length ? "Selecione a aba" : "Nenhuma aba do jogo", ""));
    picker.value = games.some((g) => String(g.id) === chosen)
      ? chosen
      : games.length === 1
        ? String(games[0].id)
        : "";
    picker.onchange();
  }
  picker.onchange = () => {
    revision++;
    view = {};
    render();
    void send("status");
  };
  el("Filter").onchange = history;
  el("Reserve").oninput = plan;
  el("Read").onclick = async () => {
    if (!picker.value) await tabs();
    await send("refresh");
  };
  el("Stop").onclick = () => send("stop");
  el("Start").onclick = () => {
    if (
      confirm(
        "Iniciar duelos contínuos até a sessão ser interrompida? Cada luta consome energia e pode reduzir sua honra."
      )
    )
      void send("start");
  };
  window.addEventListener("hashchange", tabs);
  setInterval(() => {
    if (location.hash === "#duelos" && !document.hidden) {
      plan();
      if (view.active || view.busy) void send("status");
    }
  }, 2000);
  void window.RiftStreamStorage.get({ duelClasses: [] }).then(({ duelClasses }) => {
    saved = Array.isArray(duelClasses) ? duelClasses : [];
    if (!view.active) applyClasses(saved);
  });
  void tabs();
})();
