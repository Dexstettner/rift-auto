/** @fileoverview Métricas da janela completa, independentes da amostra de resultados do bot. */
(() => {
  const fmt = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  /** @param {object[]} rows Eventos da janela local. @param {number} now Agora em ms.
   * @param {number} hours Janela em horas. @param {string} source Origem ou todas.
   * @param {string} visibility Estado da aba ou todos. @returns {object} Métricas e séries por rota e hora. */
  function summarize(rows, now, hours, source = "all", visibility = "all") {
    const start = now - hours * 3600000,
      mid = (start + now) / 2;
    const routes = new Map(),
      errors = new Map(),
      times = [];
    let saved = 0,
      sum = 0,
      failed = 0;
    for (const r of rows) {
      if (r.at <= start || r.at > now || !r.source || (source !== "all" && r.source !== source)) continue;
      if (
        visibility !== "all" &&
        (visibility === "visible"
          ? !["focused", "blurred"].includes(r.visibility)
          : r.visibility !== "hidden")
      )
        continue;
      const path = globalThis.RiftHistory.routes[r.op]?.[1] || "Outros";
      const group = routes.get(path) ?? { path, first: 0, last: 0, saved: 0, errors: 0 };
      routes.set(path, group);
      if (r.sample === "cache") {
        saved++;
        group.saved++;
        continue;
      }
      group[r.at < mid ? "first" : "last"]++;
      times.push(r.ms);
      sum += r.ms;
      if (r.result === "error") {
        group.errors++;
        failed++;
        const hour = new Date(r.at).setMinutes(0, 0, 0);
        errors.set(hour, (errors.get(hour) || 0) + 1);
      }
    }
    times.sort((a, b) => a - b);
    const n = times.length;
    return {
      n,
      saved,
      failed,
      sum,
      rpm: n / (hours * 60),
      mean: n ? sum / n : null,
      median: n ? (times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2 : null,
      p95: n ? times[Math.ceil(n * 0.95) - 1] : null,
      errors,
      routes: [...routes.values()].sort((a, b) => b.first + b.last - a.first - a.last)
    };
  }
  let current;
  /** @param {string} tag Elemento da tabela. @param {string} text Rótulo seguro. @returns {HTMLElement} Nó preenchido. */
  function node(tag, text) {
    const result = document.createElement(tag);
    result.textContent = text;
    return result;
  }
  /** @param {object[]} rows Histórico já carregado. @param {number} now Relógio da janela. @param {number} hours Período selecionado. */
  function render(rows, now, hours) {
    current = { rows, now, hours };
    if (!document.getElementById("performancePanel").open) return;
    const data = summarize(
      rows,
      now,
      hours,
      document.getElementById("metricSource").value,
      document.getElementById("metricVisibility").value
    );
    const ms = (v) => (v === null ? "—" : fmt.format(v) + " ms");
    const values = [
      ["Chamadas", fmt.format(data.n)],
      ["Evitadas", fmt.format(data.saved)],
      ["Por minuto", fmt.format(data.rpm)],
      ["Erros", fmt.format(data.failed)],
      ["Média", ms(data.mean)],
      ["Mediana", ms(data.median)],
      ["P95", ms(data.p95)],
      ["Espera somada", fmt.format(data.sum / 1000) + " s"]
    ];
    document.getElementById("metricTotals").replaceChildren(
      ...values.map(([k, v]) => {
        const cell = node("div", k);
        cell.append(node("strong", v));
        return cell;
      })
    );
    const list = document.getElementById("metricRoutes");
    list.replaceChildren(
      ...data.routes.map((g) => {
        const tr = document.createElement("tr");
        for (const v of [g.path, g.first, g.last, g.saved, g.errors]) tr.append(node("td", v));
        return tr;
      })
    );
    document.getElementById("metricHours").textContent = data.failed
      ? "Erros por hora · " +
        [...data.errors]
          .map(
            ([at, n]) =>
              new Date(at).toLocaleString("pt-BR", {
                day: "2-digit",
                month: "2-digit",
                hour: "2-digit",
                minute: "2-digit"
              }) +
              " (" +
              n +
              ")"
          )
          .join(" · ")
      : data.n
        ? "Nenhum erro no período."
        : "Sem chamadas registradas para este filtro.";
  }
  globalThis.RiftPerformance = {
    summarize,
    render,
    clear() {
      current = null;
    }
  };
  if (globalThis.document)
    document.getElementById("performancePanel").ontoggle = () => {
      if (current) render(current.rows, current.now, current.hours);
    };
  if (globalThis.document)
    for (const id of ["metricSource", "metricVisibility"])
      document.getElementById(id).onchange = () => {
        if (current) render(current.rows, current.now, current.hours);
      };
})();
