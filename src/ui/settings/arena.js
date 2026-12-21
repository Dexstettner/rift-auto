/** @fileoverview Painel da arena. O temporizador da interface só consulta o estado local da aba. */
import { feedback, busyState } from "../modules/feedback.js";
(() => {
  const el = (key) => document.getElementById("arena" + key);
  const picker = document.getElementById("gameTab");
  const controls = ["Order", "Reserve", "Classes", "LossLimit", "Excluded"];
  const policy = window.RiftDuelPolicy;
  const label = (cls) =>
    ({ archer: "Arqueiro", warrior: "Guerreiro", cleric: "Clérigo" })[cls] ?? "Desconhecida";
  const excluded = () => [
    ...new Set(
      el("Excluded")
        .value.split(",")
        .map((n) => n.trim())
        .filter(Boolean)
    )
  ];
  const defaults = { Order: "level", Reserve: 0, LossLimit: 0, Excluded: "" };
  let options = {};
  let preferences = { ...defaults },
    ready = false,
    enabled = false,
    saving = false;
  const picks = [...el("Classes").querySelectorAll("input")];
  const selected = () => picks.filter((input) => input.checked).map((input) => input.value);
  const applyClasses = (classes) => {
    for (const input of picks) input.checked = classes.includes(input.value);
  };
  let saved = [],
    active = "";
  /** Recupera a estratégia local sem alterar uma sessão em andamento. */
  function restore() {
    if (view.active) return;
    for (const key of Object.keys(defaults)) {
      if (document.activeElement !== el(key)) el(key).value = preferences[key] ?? defaults[key];
    }
    applyClasses(saved);
  }
  window.RiftStreamStorage.onChanged((changes) => {
    if (changes.advanced) {
      options = changes.advanced.newValue || {};
      plan();
    }
    if (changes.riftAutoDuels) {
      enabled = changes.riftAutoDuels.newValue === true;
      plan();
      void send("status");
    }
    if (changes.riftProfiles) active = changes.riftProfiles.newValue?.active || "";
    if (!changes.duelStrategy && !changes.duelClasses) return;
    if (changes.duelStrategy) preferences = { ...defaults, ...changes.duelStrategy.newValue };
    if (changes.duelClasses) saved = changes.duelClasses.newValue || [];
    restore();
    plan();
  });
  for (const input of picks)
    input.onchange = async () => {
      const value = selected();
      try {
        await window.RiftStreamStorage.edit("duelClasses", null, value, saved, [], active);
      } catch (error) {
        applyClasses(saved);
        window.RiftStreamStorage.report(error);
      }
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
      feedback(
        box,
        "empty",
        !view.snapshot
          ? "Consulte a arena para carregar os dados."
          : key === "Opp"
            ? "Nenhum adversário disponível. Atualize a arena mais tarde."
            : key === "Log"
              ? "Nenhum duelo neste filtro. Selecione Todos os resultados para ampliar a busca."
              : "Aguardando o primeiro duelo registrado."
      );
      return;
    }
    feedback(box, "empty", "");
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
  /** Agrupa ataques e defesas pela identidade presente no histórico da aba. */
  function stats() {
    const field = el("Group").value;
    const rows = policy.totals(view.snapshot?.history || [], field);
    table(
      "Stats",
      [
        field === "cls" ? "Classe adversária" : "Adversário",
        "Duelos",
        "Vitórias",
        "Derrotas",
        "Aproveitamento"
      ],
      rows.map((r) => [
        field === "cls" ? label(r.name) : r.name,
        r.wins + r.losses,
        r.wins,
        r.losses,
        fmt(Math.round((1000 * r.wins) / (r.wins + r.losses)) / 10) + "%"
      ])
    );
  }
  /** Atualiza a estimativa local sem disparar chamadas ao jogo. */
  function plan() {
    const data = view.snapshot,
      s = data?.state;
    const reserve = el("Reserve").valueAsNumber;
    const pick = policy.choose(data?.opponents || [], {
      order: el("Order").value,
      classes: selected(),
      excluded: excluded(),
      options,
      honor: s?.honor,
      mission: data?.mission
    });
    const limit = el("LossLimit").valueAsNumber;
    const ok = s && Number.isInteger(reserve) && reserve >= 0 && reserve + s.energyCost <= s.energyMax;
    const validLoss = Number.isSafeInteger(limit) && limit >= 0;
    el("Pick").textContent = !s
      ? ""
      : view.busy
        ? "Conferindo a arena…"
        : pick
          ? (options.duelInspect ? "Candidato antes da comparação · " : "Próximo alvo previsto · ") +
            (pick.name || "Sem nome") +
            " · " +
            label(pick.cls) +
            " · risco " +
            (pick.analysis?.risk || "sem dados").toLowerCase() +
            " · honra +" +
            fmt(pick.winGain) +
            " / −" +
            fmt(pick.loseLoss)
          : "Nenhum adversário elegível na lista atual.";
    el("Enabled").checked = enabled;
    el("Enabled").disabled =
      !ready ||
      saving ||
      (!enabled && (!validLoss || !Number.isSafeInteger(reserve) || reserve < 0 || (s && !ok)));
    for (const key of controls) el(key).disabled = !!view.active || pending;
    if (!s) {
      el("Plan").textContent = "Consulte a arena para verificar o custo.";
      return;
    }
    if (!validLoss) {
      el("Plan").textContent = "Informe um número inteiro de derrotas a partir de zero.";
      return;
    }
    if (!ok) {
      el("Plan").textContent = "Informe uma reserva entre 0 e " + (s.energyMax - s.energyCost) + ".";
      return;
    }
    const seconds = view.active
      ? Math.max(0, Math.ceil(((view.next || 0) - Date.now()) / 1000))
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
      (view.active
        ? "Sessão contínua · " +
          (limit ? "Derrotas seguidas " + (view.streak || 0) + "/" + limit + " · " : "")
        : "") +
      (seconds > 0 && pick
        ? "Previsão às " + new Date(Date.now() + seconds * 1000).toLocaleTimeString("pt-BR") + " · "
        : "") +
      (seconds > 0 ? "Próxima verificação em " + duration(seconds) : "Energia será conferida antes da luta.");
  }
  /** Mostra somente dados confirmados pela aba selecionada. */
  function render() {
    feedback(
      el("Note"),
      view.error ? "error" : view.busy ? "loading" : view.snapshot ? "success" : "empty",
      view.status || "Abra o jogo, ligue o bot e atualize a arena."
    );
    const snap = view.snapshot,
      s = snap?.state;
    const progress = el("Progress");
    if (progress) {
      const rank = policy.rank(s?.honor);
      progress.replaceChildren();
      if (rank) {
        const own = snap.history.filter((r) => r.mine && r.at >= snap.started && Number.isFinite(r.delta));
        const gained = own.reduce((sum, r) => sum + Math.max(0, r.delta), 0),
          lost = own.reduce((sum, r) => sum + Math.max(0, -r.delta), 0);
        const net = gained - lost,
          elapsed = Date.now() - snap.started,
          rate = elapsed >= 60000 && own.length ? (net * 3600000) / elapsed : null;
        progress.append(
          node(
            "strong",
            rank.name +
              " · " +
              fmt(s.honor) +
              (rank.next
                ? " · faltam " + fmt(rank.next - s.honor) + " para " + policy.rank(rank.next).name
                : " · patente máxima")
          )
        );
        if (rank.next) {
          const bar = node("progress", "");
          bar.max = rank.next - rank.min;
          bar.value = s.honor - rank.min;
          bar.setAttribute("aria-label", "Progresso da patente");
          progress.append(bar);
        }
        const num = (n) => (Number.isFinite(n) ? fmt(Math.round(n * 10) / 10) : "—");
        progress.append(
          node(
            "p",
            "Nesta aba · pico " +
              (policy.rank(snap.peak)?.name || rank.name) +
              " · ganhos +" +
              fmt(gained) +
              " · perdas −" +
              fmt(lost) +
              " · saldo " +
              fmt(net) +
              " · média por ataque " +
              num(own.length ? net / own.length : null) +
              " · honra/h " +
              num(rate) +
              (rank.next && rate > 0
                ? " · próxima patente em ≈ " + num((rank.next - s.honor) / rate) + " h"
                : "")
          )
        );
        if (options.duelMissions)
          progress.append(
            node(
              "small",
              "Prioridade de missão · " +
                ({ higher: "vencer acima da sua honra", win: "vencer", play: "participar" }[snap.mission] ||
                  "nenhum objetivo reconhecido")
            )
          );
      }
    }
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
      el("LossLimit").value = view.lossLimit ?? 0;
      el("Excluded").value = (view.excluded || []).join(", ");
      applyClasses(view.classes);
    } else restore();
    const signed = (n) => (n > 0 ? "+" + fmt(n) : fmt(n));

    table(
      "Opp",
      [
        "Nome",
        "Classe",
        "Nível",
        "Honra",
        "Δ nível",
        "Δ poder",
        "Últimos ataques",
        "Risco",
        "Vitória",
        "Derrota"
      ],
      (snap?.opponents || []).map((o) => [
        o.name,
        label(o.cls),
        fmt(o.level),
        fmt(o.honor),
        signed(o.analysis?.level),
        signed(o.analysis?.power),
        o.analysis?.count ? o.analysis.wins + " V / " + (o.analysis.count - o.analysis.wins) + " D" : "—",
        o.analysis?.risk || "—",
        "+" + fmt(o.winGain),
        "−" + fmt(o.loseLoss)
      ])
    );
    stats();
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
    else {
      polling = false;
      pending = true;
      busyState(el("Totals"), true);
      feedback(el("Note"), "loading", "Consultando arena…");
    }
    plan();
    try {
      const result = await globalThis.RiftGameConnection.send(id, { channel: "duels", action }, 20000);
      if (rev !== revision) return;
      if (result.error) {
        if (action === "refresh" && !view.active) {
          view = { status: result.error, error: true };
          render();
        } else feedback(el("Note"), "error", result.error);
        return;
      }
      const changed =
        view.snapshot?.at !== result.snapshot?.at ||
        result.status !== view.status ||
        view.active !== result.active ||
        view.streak !== result.streak ||
        view.busy !== result.busy;
      const recovering = el("Note").dataset?.feedback === "error";
      view = result;
      if (changed || !passive || recovering) render();
    } catch {
      if (rev === revision) {
        view = { error: true, status: "Aba indisponível. Confira o jogo e atualize a arena." };
        render();
      }
    } finally {
      if (rev === revision) {
        if (passive) polling = false;
        else {
          pending = false;
          busyState(el("Totals"), false);
        }
      }
      plan();
    }
  }
  /** Limpa o personagem anterior e invalida respostas tardias. */
  function clear() {
    revision++;
    view = {};
    pending = polling = false;
    busyState(el("Totals"), false);
    render();
  }
  window.RiftArena = { clear, refresh: () => send("refresh") };
  el("Filter").onchange = history;
  el("Group").onchange = stats;
  for (const name of ["Order", "Reserve", "LossLimit", "Excluded", "Classes"])
    el(name).addEventListener("input", plan);
  for (const key of Object.keys(defaults))
    el(key).onchange = async () => {
      const field = el(key);
      const value = field.type === "number" ? field.valueAsNumber : field.value;
      if (field.type === "number" && (!Number.isSafeInteger(value) || value < 0)) return;
      try {
        await window.RiftStreamStorage.edit("duelStrategy", key, value, preferences[key], defaults, active);
      } catch (error) {
        field.value = preferences[key];
        window.RiftStreamStorage.report(error);
        feedback(el("Note"), "error", "Não foi possível salvar a estratégia neste navegador.");
      }
    };
  el("Enabled").onchange = async () => {
    const value = el("Enabled").checked;
    saving = true;
    el("Enabled").disabled = true;
    try {
      await window.RiftStreamStorage.set(
        value ? { riftAutoDuels: true, riftDuelPending: false, riftDuelStreak: 0 } : { riftAutoDuels: false }
      );
      enabled = value;
    } catch (error) {
      window.RiftStreamStorage.report(error);
      feedback(el("Note"), "error", "Não foi possível salvar os duelos.");
    } finally {
      saving = false;
      plan();
      void send("status");
    }
  };
  setInterval(() => {
    if (location.hash === "#duelos" && !document.hidden) {
      plan();
      if (enabled || view.active || view.busy) void send("status");
    }
  }, 2000);
  void window.RiftStreamStorage.get({
    advanced: {},
    riftAutoDuels: false,
    duelClasses: [],
    duelStrategy: defaults,
    riftProfiles: null
  })
    .then(({ advanced, riftAutoDuels, duelClasses, duelStrategy, riftProfiles }) => {
      options = advanced || {};
      enabled = riftAutoDuels === true;
      active = riftProfiles?.active || "";
      preferences = { ...defaults, ...duelStrategy };
      ready = true;
      saved = Array.isArray(duelClasses) ? duelClasses : [];
      restore();
      plan();
    })
    .catch(() => {
      feedback(
        el("Note"),
        "error",
        "Não foi possível ler as exclusões. Reabra as configurações antes de iniciar."
      );
    });
})();
