import { feedback, busyState } from "../modules/feedback.js";
/** @fileoverview Coordenação dos filtros e das leituras do histórico local. */
(() => {
  const H = globalThis.RiftHistory;
  const { el, keys, labels, format, date, node, button, percent, timeline, breakdown, callDetails } =
    globalThis.RiftInsightsView;
  const scope = el("scope"),
    sample = el("sample");
  for (const [op, [label]] of Object.entries(H.routes).sort((a, b) =>
    a[1][0].localeCompare(b[1][0], "pt-BR")
  ))
    scope.add(new Option(label, op));

  let hours = 24,
    kind = "all",
    page = 0,
    revision = 0,
    cache = {},
    totals = {},
    events = [],
    eligible = false;
  /** Leva a leitura ao histórico sem animar se o usuário preferir movimento reduzido. */
  function jump() {
    const target = el("eventHistory");
    target.focus?.({ preventScroll: true });
    target.scrollIntoView?.({
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
    });
  }
  /** @param {string} next Resultado a exibir. */
  function selectResult(next) {
    kind = next;
    page = 0;
    for (const card of el("outcomes").children)
      card.setAttribute("aria-pressed", String(card.value === kind));
    renderEvents();
  }
  /** Atualiza a página ao mudar de filtro ou reduzir a amostra. */
  function renderEvents() {
    if (!eligible && ["loss", "kept"].includes(kind)) kind = "all";
    page = globalThis.RiftEventHistory.render({ events, totals, kind, eligible, page }, selectResult);
  }
  /** @param {string} op Operação escolhida. @param {object} c Contagens. */
  async function selectOperation(op, c) {
    scope.value = op;
    page = 0;
    if (["loss", "kept"].includes(kind) && !H.rolls(op) && !c.loss) kind = "all";
    await refresh();
    jump();
  }
  /** Consulta somente a janela selecionada. Descarta leituras superadas por novos filtros.
   * @param {boolean} [silent] Mantém o texto atual durante a consulta periódica. */
  async function refresh(silent = false) {
    if (location.hash !== "#estatisticas" || document.hidden) return;
    const token = ++revision;
    busyState(el("outcomes"), true);
    if (!silent) feedback(el("summary"), "loading", "Lendo histórico local…");
    try {
      const next = { ...cache };
      const rows = await H.transact("read", next, undefined, hours);
      if (token !== revision) return;
      const now = Date.now(),
        limit = Math.max(0, Math.floor(sample.valueAsNumber || 0));
      globalThis.RiftPerformance?.render(rows, now, hours);
      const data = H.summarize(rows, scope.value, limit, now, hours);
      cache = next;
      events = data.events;
      totals = data.totals;
      eligible = data.eligible;
      if (kind === "kept" && !totals.kept) kind = "all";
      globalThis.RiftInsightsView.diagnostics(data.timing, cache.duplicates ?? 0);
      if (!eligible && ["loss", "kept"].includes(kind)) kind = "all";
      const summary =
        format(data.matched) +
        " chamadas em " +
        H.windows[hours].label +
        (limit ? " · " + format(data.total) + " na amostra" : "") +
        (data.last ? " · Última chamada em " + date(data.last) : "") +
        " · Painel atualizado às " +
        new Date(now).toLocaleTimeString("pt-BR");
      feedback(
        el("summary"),
        data.matched ? "success" : "empty",
        data.matched
          ? summary
          : scope.value === "all"
            ? "Nenhuma chamada neste período. Amplie a janela ou aguarde a próxima operação."
            : "Nenhuma chamada para este filtro. Limpe o filtro ou amplie a janela."
      );
      el("outcomes").replaceChildren(
        ...keys
          .filter((k) => (k === "kept" ? data.counts.kept : eligible || k !== "loss"))
          .map((k) => {
            const card = button(labels[k], kind === k, () => {
              selectResult(k);
              jump();
            });
            card.value = k;
            card.className = k;
            const resolvedOnly = scope.value === "HIGH_FORGE" && k !== "error";
            const base = resolvedOnly
              ? data.counts.ok + data.counts.loss + (data.counts.kept || 0)
              : data.total;
            card.append(
              node("strong", format(data.counts[k])),
              node("span", percent(data.counts[k], base) + (resolvedOnly ? " das roletas concluídas" : ""))
            );
            return card;
          })
      );
      globalThis.RiftReport?.luck(data.events.slice(0, data.total));
      callDetails(data);
      timeline(data, now, hours);
      breakdown(data, scope.value, selectOperation);
      el("historyTitle").textContent =
        "Histórico · " +
        (H.routes[scope.value]?.[0] ||
          { all: "Todas as chamadas", read: "Consultas e prévias", write: "Ações do bot" }[scope.value]) +
        " · " +
        H.windows[hours].label;
      el("clearScope").hidden = scope.value === "all";
      renderEvents();
    } catch {
      if (token !== revision) return;
      feedback(
        el("summary"),
        "error",
        "Não foi possível ler o histórico local. Clique em Atualizar para tentar novamente."
      );
      for (const id of ["timeline", "grid", "breakdown", "outcomes", "peak", "timeAxis"])
        el(id).replaceChildren();
      globalThis.RiftPerformance?.render([], Date.now(), hours);
      globalThis.RiftReport?.luck([]);
      callDetails({ events: [], total: 0 });
      cache = {};
      totals = {};
      globalThis.RiftInsightsView.diagnostics({});
      events = [];
      eligible = false;
      renderEvents();
    } finally {
      if (token === revision) busyState(el("outcomes"), false);
    }
  }
  for (const [value, period] of Object.entries(H.windows)) {
    const choice = button(period.label, Number(value) === hours, () => {
      hours = Number(value);
      page = 0;
      for (const b of el("period").children) b.setAttribute("aria-pressed", String(b === choice));
      refresh();
    });
    el("period").append(choice);
  }
  /** Apaga o histórico inteiro deste perfil somente após confirmação explícita.
   * @returns {Promise<void>} Conclui após atualizar a visualização.
   */
  async function clearHistory() {
    const button = el("clearHistory");
    if (
      button.disabled ||
      !confirm(
        "Apagar o histórico de todas as abas deste perfil, inclusive fora dos filtros atuais? Esta ação não pode ser desfeita. As configurações serão mantidas."
      )
    )
      return;
    button.disabled = true;
    busyState(el("outcomes"), false);
    feedback(el("clearStatus"), "loading", "Apagando histórico…");
    ++revision;
    try {
      await H.transact("clear");
      cache = {};
      kind = "all";
      page = 0;
      feedback(
        el("clearStatus"),
        "success",
        "Histórico apagado às " +
          new Date().toLocaleTimeString("pt-BR") +
          ". Novas chamadas continuam sendo registradas."
      );
      await refresh();
    } catch {
      feedback(
        el("clearStatus"),
        "error",
        "Não foi possível apagar o histórico. Confira os registros antes de tentar novamente."
      );
      await refresh();
    } finally {
      button.disabled = false;
    }
  }
  el("clearHistory").onclick = clearHistory;
  el("clearScope").onclick = () => {
    scope.value = "all";
    page = 0;
    refresh();
  };
  el("prevEvents").onclick = () => {
    page--;
    renderEvents();
  };
  el("nextEvents").onclick = () => {
    page++;
    renderEvents();
  };
  scope.onchange =
    sample.onchange =
    globalThis.RiftStatsRefresh =
      () => {
        sample.value = String(Math.max(0, Math.trunc(sample.valueAsNumber || 0)));
        page = 0;
        return refresh();
      };
  globalThis.RiftPanels.register({
    sections: ["#estatisticas"],
    tasks: [[() => refresh(true), 15000]],
    start: refresh,
    stop() {
      busyState(el("outcomes"), false);
      globalThis.RiftPerformance?.clear();
      ++revision;
      cache = {};
      events = [];
      totals = {};
    }
  });
})();
