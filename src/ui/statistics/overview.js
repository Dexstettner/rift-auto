import { feedback, busyState } from "../modules/feedback.js";
import { sessionStart } from "../../shared/modules/session-clock.js";
/** @fileoverview Visão por aba e relatórios do perfil do navegador. Nunca solicita ações do jogo. */
(() => {
  const api = globalThis.browser || chrome,
    H = window.RiftHistory,
    M = window.RiftMonitoring;
  const el = (id) => document.getElementById(id);
  const node = (tag, text, cls = "") => {
    const x = document.createElement(tag);
    x.textContent = text;
    x.className = cls;
    return x;
  };
  const number = (n) => (n == null ? "—" : n.toLocaleString("pt-BR"));
  const time = (t) => new Date(t).toLocaleString("pt-BR");
  const duration = (s) =>
    [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, "0")).join(":");
  const countdown = (t) => duration(Math.max(0, Math.ceil((t - Date.now()) / 1000)));
  const scroll = {
    none: "Sem pergaminho",
    library: "Biblioteca",
    luck: "Sorte",
    normal_10: "Sorte +10%",
    great_20: "Sorte +20%",
    supreme_25: "Sorte +25%"
  };
  const result = { ok: "Sucesso", error: "Erro", loss: "Perda", kept: "Protegida" };
  const specs = {
    sessions: [
      "Até 200 sessões do interruptor. Ouro/h usa a variação líquida observada. Chamadas e recursos do bot cobrem apenas o histórico disponível. Um asterisco indica fim estimado após interrupção.",
      {
        start: "Início",
        seconds: "Duração",
        coverage: "Cobertura %",
        availability: "Disponibilidade %",
        operational: "Operacional",
        recovering: "Recuperação",
        unavailable: "Indisponível",
        unknown: "Sem dados",
        checks: "Leituras",
        recoveries: "Recuperações",
        maxDelay: "Atraso máx. (ms)",
        forges: "Forjas comuns",
        highForges: "Forjas superiores",
        losses: "Perdas na roleta",
        httpErrors: "Erros HTTP",
        net: "Ouro líquido",
        perHour: "Ouro/h",
        consumed: "Peças usadas",
        created: "Criadas",
        gems: "Gemas usadas",
        rolls: "Roletas",
        missions: "Missões",
        duels: "Duelos",
        calls: "Chamadas",
        errors: "Erros",
        errorRate: "Erro %",
        end: "Fim"
      }
    ],
    calls: [
      "Chamadas efetivas em ordem de recebimento, sem amostras de cache ou tráfego auxiliar.",
      {
        at: "Horário",
        op: "Operação",
        source: "Origem",
        status: "HTTP",
        result: "Resultado",
        ms: "ms",
        reason: "Detalhe"
      }
    ],
    finance: [
      "Saldo observado por hora. Sem origem é a saída observada menos custos explícitos na mesma hora, até zero. Estimativas não são descontadas. Sem preço conta ações sem valor informado.",
      {
        operation: "Operação",
        at: "Hora",
        income: "Entrou",
        spent: "Saiu",
        confirmed: "Confirmado",
        estimated: "Estimado",
        unattributed: "Sem origem",
        unknown: "Sem preço"
      }
    ],
    luck: [
      "Por operação, equipamento, destino e pergaminho. Vitórias esperadas e observadas usam só as chances conhecidas. IC de Wilson de 95% sobre todas as tentativas. Sequência negativa inclui proteção. Custo por sucesso inclui estimativas e exige todos os preços.",
      {
        op: "Operação",
        slot: "Tipo",
        tier: "Destino",
        scroll: "Pergaminho",
        n: "Tentativas",
        wins: "Vitórias",
        losses: "Perdas",
        kept: "Protegidas",
        percent: "Sucesso %",
        low: "IC mín. %",
        high: "IC máx. %",
        known: "Com chance",
        expected: "Esperadas",
        actual: "Observadas",
        run: "Sequência",
        best: "Máx. vitórias",
        worst: "Máx. falhas",
        paid: "Confirmado",
        estimated: "Estimado",
        cost: "Ouro/sucesso"
      }
    ],
    duels: [
      "Combates iniciados pelo bot. Resultado e honra aparecem quando disponíveis na resposta.",
      { at: "Horário", status: "HTTP", won: "Vitória", honor: "Honra", ms: "ms", reason: "Detalhe" }
    ]
  };
  const format = (k, r) => {
    const v = r[k];
    if (k === "end") return v ? time(v) + (r.interrupted ? " *" : "") : "Em curso";
    if (v == null || v === "") return "—";
    if (k === "at" || k === "start") return time(v);
    if (["seconds", "operational", "recovering", "unavailable", "unknown"].includes(k)) return duration(v);
    if (k === "op") return M.label(v);
    if (k === "tier") return window.RiftStreamConstants.RARITY_LABELS[v];
    if (k === "slot") return window.RiftProfiles.slots[v];
    if (k === "scroll") return scroll[v];
    if (k === "result") return result[v];
    if (typeof v === "boolean") return v ? "Sim" : "Não";
    return number(v);
  };
  const size = 12;
  let cache = {},
    events = [],
    runs = [],
    hours = [],
    page = 0,
    revision = 0,
    liveRev = 0,
    started = 0,
    arena;
  const kind = () => el("reportKind").value;
  const rows = () =>
    ({
      calls: () => events,
      sessions: () => M.sessions(runs, events, Date.now()),
      finance: () => M.finance(events, hours),
      luck: () => M.luck(events),
      duels: () => events.filter((e) => e.op === "DUEL_FIGHT")
    })[kind()]();
  /** @param {object[]} data Sessões da mais recente à mais antiga. */
  function summary(data) {
    const pick = el("sessionPick"),
      grid = el("sessionMetrics");
    el("sessionSummary").hidden = !data.length;
    if (!data.length) return;
    const selected = pick.value;
    if (
      pick.options.length !== data.length + 1 ||
      data.some((r, i) => pick.options[i + 1]?.value !== String(r.start))
    ) {
      pick.replaceChildren(
        node("option", "Mais recente"),
        ...data.map((r) => {
          const opt = node("option", time(r.start));
          opt.value = String(r.start);
          return opt;
        })
      );
      pick.options[0].value = "";
      pick.value = data.some((r) => String(r.start) === selected) ? selected : "";
    }
    const r = data.find((row) => String(row.start) === pick.value) ?? data[0];
    const value = (k) => format(k, r);
    const percent = (k) => (r[k] == null ? "—" : value(k) + "%");
    grid.replaceChildren();
    const metric = (title, main, detail) => {
      const card = node("article", "");
      card.append(node("small", title), node("strong", main), node("small", detail));
      grid.append(card);
    };
    metric("Duração", value("seconds"), value("start") + " · " + value("end"));
    metric("Disponibilidade", percent("availability"), "Operacional · " + value("operational"));
    metric("Cobertura", percent("coverage"), "Sem dados · " + value("unknown"));
    metric("Em recuperação", value("recovering"), "Indisponível · " + value("unavailable"));
    metric("Ouro líquido", value("net"), "Por hora · " + value("perHour"));
    metric("Chamadas", value("calls"), "Erros · " + value("errors") + " · HTTP " + value("httpErrors"));
    metric("Forjas comuns", value("forges"), "Superiores · " + value("highForges"));
    metric("Perdas na roleta", value("losses"), "Roletas · " + value("rolls"));
  }
  el("sessionPick").onchange = () => summary(rows());
  /** Monta apenas a página exibida. */
  function render() {
    const data = rows(),
      [hint, columns] = specs[kind()],
      total = Math.max(1, Math.ceil(data.length / size));
    page = Math.max(0, Math.min(page, total - 1));
    el("reportHint").textContent = hint;
    summary(kind() === "sessions" ? data : []);
    const grid = el("reportGrid"),
      table = document.createElement("table"),
      head = table.createTHead().insertRow(),
      body = table.createTBody();
    for (const name of Object.values(columns)) head.append(node("th", name));
    for (let i = page * size; i < Math.min(data.length, (page + 1) * size); i++) {
      const r = data[["calls", "duels"].includes(kind()) ? data.length - 1 - i : i],
        tr = body.insertRow();
      for (const k of Object.keys(columns)) tr.append(node("td", format(k, r)));
    }
    grid.replaceChildren();
    feedback(
      grid,
      "empty",
      data.length
        ? ""
        : "Nenhum registro para este relatório. Escolha outro relatório ou aguarde novas operações."
    );
    if (data.length) grid.append(table);
    el("reportCount").textContent =
      number(data.length) +
      (data.length === 1 ? " registro · " : " registros · ") +
      (page + 1) +
      " / " +
      total;
    for (const id of ["saveCsv", "saveJson"]) el(id).disabled = !data.length;
    el("reportBack").disabled = page === 0;
    el("reportNext").disabled = page + 1 >= total;
  }
  /** Atualiza contadores locais entre leituras. */
  function tick() {
    if (el("runningClock"))
      el("runningClock").textContent = started
        ? duration(Math.max(0, Math.floor((Date.now() - started) / 1000)))
        : "—";
    if (el("nextFight"))
      el("nextFight").textContent = arena?.dueling
        ? arena.next > Date.now()
          ? countdown(arena.next)
          : "Em curso"
        : "Inativo";
  }
  /** Obtém o diagnóstico apenas da aba selecionada. */
  async function live() {
    const rev = ++liveRev,
      id = Number(el("gameTab").value);
    const [data, clock, h] = await Promise.all([
      api.storage.local.get(["masterEnabled"]),
      sessionStart(api.storage),
      id
        ? window.RiftGameConnection.send(id, { channel: "rift-health", action: "overview" }, 2200).catch(
            () => null
          )
        : null
    ]);
    if (rev !== liveRev || id !== Number(el("gameTab").value)) return;
    const now = Date.now(),
      enabled = data.masterEnabled;
    started = enabled && clock;
    arena = h;
    const alerts = [],
      entries = Object.entries(h?.entries || {});

    const grid = el("liveGrid");
    grid.replaceChildren();
    const card = (title, value, sub, tag = "", color = "") => {
      const box = document.createElement("article"),
        strong = node("strong", value, color);
      if (tag) strong.id = tag;
      box.append(node("small", title), strong, node("small", sub));
      grid.append(box);
    };
    const stale = !h?.updated || now - h.updated > 90000;
    const message =
      "Aba selecionada · " +
      (h?.role || "Sem resposta") +
      " · " +
      (h?.updated ? "Personagem lido em " + time(h.updated) : "Aguardando personagem");
    feedback(
      el("liveInfo"),
      !id ? "empty" : !h ? "error" : stale || !h.online ? "warning" : "success",
      !id
        ? "Abra o RiftStream e selecione uma aba para ver o personagem. Os relatórios locais continuam disponíveis."
        : !h
          ? "A aba selecionada não respondeu. Abra o jogo e clique em Atualizar."
          : !h.online
            ? "Sem rede. " + message
            : stale
              ? "Leitura pendente ou desatualizada. " + message
              : message
    );
    card(
      "Personagem",
      window.RiftProfiles.classes[h?.cls] || h?.cls || "—",
      h?.profile || (h?.cls ? "Perfil geral" : "Sem leitura")
    );
    card(
      "Conexão",
      !h ? "Sem resposta" : !h.online ? "Sem rede" : h.role,
      h?.lastResponse
        ? "Resposta às " + new Date(h.lastResponse).toLocaleTimeString("pt-BR")
        : "Sem resposta recente",
      "",
      stale || !h?.online ? "warn" : "good"
    );
    card(
      "Tempo ligado",
      "—",
      enabled ? (clock ? "Sessão atual" : "Relógio indisponível") : "Bot desligado",
      "runningClock"
    );
    card("Saldo", number(h?.gold), "Ouro observado");
    card(
      "Mochila",
      number(h?.bag) + (h?.occupancy?.capacity ? " / " + number(h.occupancy.capacity) : ""),
      "Itens não equipados",
      "",
      h?.occupancy?.paused ? "warn" : ""
    );
    if (h?.occupancy?.paused)
      alerts.push(
        h.occupancy.capacity
          ? "Mochila no limite. Criação automática pausada."
          : "Capacidade desconhecida. Criação automática pausada."
      );
    card(
      "Automações",
      number(
        entries.length ? entries.filter(([, v]) => v !== "Desativada").length + Number(!!h.dueling) : null
      ),
      "Inclui missões e duelos ativos"
    );
    card("Próximo duelo", "—", h?.dueling ? "Sessão da arena" : "Sem sessão", "nextFight");
    card(
      "Missões",
      h?.done ? "Resgatadas" : h?.reset ? "Monitorando" : "Aguardando",
      h?.reset ? "Renovação · " + time(h.reset) : "Sem horário de renovação"
    );
    tick();
    if (h?.profilePending) alerts.push("Aguardando confirmação do perfil. Consumo suspenso.");
    if (!h) alerts.push(id ? "Dados do personagem indisponíveis." : "Nenhuma aba selecionada.");
    else if (!h.online) alerts.push("Navegador sem rede.");
    else if (enabled && h.role !== "Principal") alerts.push("Confira a aba principal em Debug.");
    else if (enabled && stale) alerts.push("Inventário ausente ou com mais de 90 segundos.");
    if (h?.reconciling) alerts.push("Aguardando nova leitura do personagem antes de retomar as operações.");
    for (const p of h?.pauses || []) alerts.push(p.type + " · pausa até " + time(p.until));
    const recent = events.slice(-5).reverse();
    if (recent.some((e) => e.result === "error" && now - e.at < 300000))
      alerts.push("Há erros entre as últimas cinco chamadas. Consulte Histórico.");
    el("liveAlerts").replaceChildren(
      ...(alerts.length ? alerts : ["Sem alertas recentes."]).map((t) =>
        node("p", t, alerts.length ? "warn" : "good")
      )
    );
    el("liveSummary").textContent = "Últimas chamadas";
    feedback(
      el("liveRules"),
      "empty",
      recent.length ? "" : "As últimas chamadas aparecerão aqui após a primeira operação."
    );
    if (recent.length)
      el("liveRules").replaceChildren(
        ...recent.map((e) => node("p", time(e.at) + " · " + M.label(e.op) + " · " + result[e.result]))
      );
  }
  /** Mantém o cache incremental restrito à área visível.
   * @param {boolean} [silent] Mantém o texto atual durante a consulta periódica. */
  async function refresh(silent = false) {
    const rev = ++revision;
    ++liveRev;
    busyState(el("liveGrid"), true);
    if (!silent) feedback(el("liveInfo"), "loading", "Atualizando personagem e relatórios…");
    try {
      const [rows, data] = await Promise.all([
        H.transact("read", cache, undefined, 168),
        api.storage.local.get(["riftSessions", "riftLedger"])
      ]);
      if (rev !== revision) return;
      events = rows.filter((r) => !r.sample);
      runs = data.riftSessions || [];
      hours = (data.riftLedger?.hours || []).filter((h) => h.at > Date.now() - 604800000);
      render();
      await live();
    } catch {
      if (rev !== revision) return;
      el("sessionSummary").hidden = true;
      el("liveGrid").replaceChildren();
      el("liveRules").replaceChildren();
      el("liveAlerts").replaceChildren();
      feedback(
        el("liveInfo"),
        "error",
        "Falha na leitura local. Os relatórios anteriores podem estar desatualizados. Clique em Atualizar."
      );
    } finally {
      if (rev === revision) busyState(el("liveGrid"), false);
    }
  }
  el("saveCsv").onclick = () => M.save("csv", kind(), rows());
  el("saveJson").onclick = () => M.save("json", kind(), rows());
  el("reportKind").onchange = () => {
    page = 0;
    render();
    el("reportGrid").scrollLeft = 0;
  };
  el("reportBack").onclick = () => {
    page--;
    render();
  };
  el("reportNext").onclick = () => {
    page++;
    render();
  };
  api.storage.onChanged.addListener((changes, area) => {
    if (
      location.hash === "#visao" &&
      !document.hidden &&
      ((area === "local" &&
        (changes.masterEnabled ||
          changes.riftSessions?.newValue?.at(-1)?.end !== changes.riftSessions?.oldValue?.at(-1)?.end)) ||
        (area === "session" && changes.riftStartedAt))
    )
      void refresh();
  });
  window.RiftOverview = { refresh };
  window.RiftPanels.register({
    sections: ["#visao"],
    tasks: [
      [tick, 1000],
      [() => refresh(true), 10000]
    ],
    start: () => {
      if (el("gameTab").value) void refresh();
    },
    stop() {
      busyState(el("liveGrid"), false);
      revision++;
      liveRev++;
      cache = {};
      events = [];
    }
  });
})();
