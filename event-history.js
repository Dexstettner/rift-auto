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
  function render({ events, kind, eligible, page }, selectResult) {
    const groups = { all: events, ok: [], loss: [], error: [] };
    for (const e of events) groups[e.result].push(e);
    const list = groups[kind];
    el("eventFilters").replaceChildren(
      ...["all", "error", "loss", "ok"]
        .filter((k) => eligible || k !== "loss")
        .map((k) =>
          button((labels[k] || "Todos os eventos") + " (" + format(groups[k].length) + ")", kind === k, () =>
            selectResult(k)
          )
        )
    );
    page = Math.min(Math.max(0, page), Math.max(0, Math.ceil(list.length / size) - 1));
    const offset = page * size;
    const rows = list.slice(offset, offset + size).map((e) => {
      const [name, path] = H.routes[e.op],
        tr = node("tr"),
        op = node("td", name);
      op.append(node("small", e.legacyForge ? H.routes.FORGE[1] : path));
      const result = node(
        "td",
        { ok: "Sucesso", error: "Erro", loss: "Perda na roleta" }[e.result],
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
    el("range").textContent = list.length
      ? format(offset + 1) + "–" + format(offset + rows.length) + " de " + format(list.length)
      : "Nenhum evento neste filtro";
    el("prevEvents").disabled = page === 0;
    el("nextEvents").disabled = offset + size >= list.length;
    return page;
  }
  globalThis.RiftEventHistory = Object.freeze({ render });
})();
