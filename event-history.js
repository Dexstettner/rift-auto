/** @fileoverview Tabela do histórico de chamadas. */
(() => {
  const H = globalThis.RiftHistory;
  const { el, node, date, format, labels, button } = globalThis.RiftInsightsView;
  const size = 10;
  /** Pagina os resultados mantendo os totais da janela.
   * @param {object} state Amostra, filtros e página solicitada.
   * @param {Function} selectResult Altera o resultado selecionado.
   * @returns {number} Página efetivamente exibida.
   */
  function render({ events, totals, kind, eligible, page }, selectResult) {
    const counts = { all: events.length, ok: 0, loss: 0, error: 0, ...totals };
    const length = counts[kind];
    el("eventFilters").replaceChildren(
      ...["all", "error", "loss", "kept", "ok"]
        .filter((k) => (k === "kept" ? counts.kept : eligible || k !== "loss"))
        .map((k) =>
          button((labels[k] || "Todos os eventos") + " (" + format(counts[k]) + ")", kind === k, () =>
            selectResult(k)
          )
        )
    );
    page = Math.min(Math.max(0, page), Math.max(0, Math.ceil(length / size) - 1));
    const offset = page * size;
    const visible = [];
    if (kind === "all") visible.push(...events.slice(offset, offset + size));
    else if (length) {
      let index = 0;
      for (const e of events) {
        if (e.result !== kind) continue;
        if (index++ >= offset) visible.push(e);
        if (visible.length === size) break;
      }
    }
    const rows = visible.map((e) => {
      const [name, path] = H.routes[e.op],
        tr = node("tr"),
        op = node("td", name);
      op.append(node("small", e.legacyForge ? H.routes.FORGE[1] : path));
      if (e.op === "POLL_CHARACTER") {
        const details = [{ focused: "Com foco", blurred: "Sem foco", hidden: "Oculta" }[e.visibility]];
        const { durationLabel } = globalThis.RiftInsightsView;
        if (e.gapMs != null) details.push("Intervalo " + durationLabel(e.gapMs));
        if (e.delayMs != null) details.push("Atraso " + durationLabel(e.delayMs));
        if (details.some(Boolean)) op.append(node("small", details.filter(Boolean).join(" · ")));
      }
      const result = node(
        "td",
        { ok: "Sucesso", error: "Erro", kept: "Falha protegida", loss: "Perda na roleta" }[e.result],
        e.result
      );
      if (e.reason) result.append(node("small", e.reason));
      tr.append(
        node("td", date(e.at)),
        op,
        node("td", e.status || "Sem HTTP"),
        node("td", format(e.ms) + " ms"),
        result
      );
      return tr;
    });
    el("eventRows").replaceChildren(...rows);
    el("range").textContent = length
      ? format(offset + 1) + "–" + format(offset + rows.length) + " de " + format(length)
      : "Nenhum evento neste filtro";
    el("prevEvents").disabled = page === 0;
    el("nextEvents").disabled = offset + size >= length;
    return page;
  }
  globalThis.RiftEventHistory = Object.freeze({ render });
})();
