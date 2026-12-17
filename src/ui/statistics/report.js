/** @fileoverview Visão local de ouro, inventário, diagnósticos e resultados das roletas. */
(() => {
  const el = (id) => document.getElementById(id),
    fmt = (n) => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  const names = { weapon: "Arma", helmet: "Capacete", armor: "Armadura", ring: "Anel", cosmetic: "Aura" };
  /** @param {string} tag Elemento. @param {string} value Texto local. @returns {HTMLElement} Nó sem HTML interpretado. */
  function node(tag, value) {
    const element = document.createElement(tag);
    element.textContent = value;
    return element;
  }
  /** @param {HTMLElement} root Seção. @param {string[]} headers Títulos. @param {Array[]} rows Linhas. */
  function table(root, headers, rows) {
    const wrap = document.createElement("div"),
      grid = document.createElement("table");
    wrap.className = "table-wrap";
    for (const [i, values] of [headers, ...rows].entries()) {
      const tr = document.createElement("tr");
      for (const v of values) tr.append(node(i ? "td" : "th", v));
      grid.append(tr);
    }
    wrap.append(grid);
    root.append(wrap);
  }
  /** @param {object[]} rows Amostra filtrada. @returns {object} Sucessos e soma das probabilidades por grupo. */
  function summarize(rows) {
    const groups = {};
    let kept = 0,
      shields = 0,
      excluded = 0;
    for (const r of rows) {
      if (r.result === "error" || !globalThis.RiftHistory.rolls(r.op)) continue;
      if (r.shield) shields++;
      if (r.result === "kept") kept += r.materials || 0;
      if (!Number.isFinite(r.chance)) {
        excluded++;
        continue;
      }
      const g = (groups[r.op] ??= { count: 0, wins: 0, expected: 0 });
      g.count++;
      g.wins += Number(r.result === "ok");
      g.expected += r.chance;
    }
    return { groups, kept, shields, excluded };
  }
  /** @param {object[]} rows Mesma janela, filtro e quantidade dos gráficos. */
  function luck(rows) {
    const box = el("luckReport"),
      { groups, kept, shields, excluded } = summarize(rows);
    const lines = Object.entries(groups).map(([op, g]) => [
      globalThis.RiftHistory.routes[op]?.[0] || "Forja",
      fmt(g.count),
      fmt(g.expected) + " · " + fmt((100 * g.expected) / g.count) + "%",
      fmt(g.wins) + " · " + fmt((100 * g.wins) / g.count) + "%",
      fmt((100 * (g.wins - g.expected)) / g.count) + " p.p."
    ]);
    box.hidden = !lines.length && !shields && !excluded;
    box.replaceChildren(
      node("h3", "Sorte nas roletas"),
      node(
        "p",
        fmt(shields) +
          " usos da Biblioteca · " +
          fmt(kept) +
          " peças preservadas · " +
          fmt(excluded) +
          " resultados sem chance informada, fora do cálculo"
      )
    );
    if (lines.length)
      table(box, ["Operação", "Tentativas", "Sucessos esperados", "Sucessos reais", "Diferença"], lines);
  }
  /** Atualiza somente com dados locais e não força chamadas do jogo. */
  async function render() {
    const {
      riftMonitor: m,
      riftLedger: b,
      advanced: o,
      masterEnabled: on
    } = await window.RiftStreamStorage.get({
      riftMonitor: null,
      riftLedger: { hours: [] },
      advanced: {},
      masterEnabled: false
    });
    const now = new Date(),
      start = new Date(now),
      period = [1, 6, 24].includes(o.period) ? o.period : 1;
    start.setHours(Math.floor(now.getHours() / period) * period, 0, 0, 0);
    const current = b.hours.filter((h) => h.at >= start.getTime());
    el("budgetNow").textContent = o.conservative
      ? ["gold", "items", "gems", "scrolls"]
          .map(
            (key, i) =>
              ["Ouro", "Peças", "Gemas", "Pergaminhos"][i] +
              " " +
              fmt(current.reduce((n, h) => n + h[key], 0)) +
              " / " +
              fmt(o["cap_" + key] || 0)
          )
          .join(" · ")
      : "Limites desligados";
    el("monitorTime").textContent =
      (on ? "" : "Bot desligado · ") +
      (m
        ? (now - m.at > 90000 ? "Dados antigos · " : "") +
          "Última leitura da aba do jogo em " +
          new Date(m.at).toLocaleString("pt-BR")
        : "Aguardando a aba do jogo. Abra Personagem ou use Atualizar personagem em Inventário.");
    const stock = el("stockTable"),
      diag = el("diagnosis");
    stock.replaceChildren();
    diag.replaceChildren();
    if (m) {
      const rows = Object.entries(m.rows).map(([key, r]) => [
        names[key],
        r.free,
        r.protected,
        r.eligible,
        r.waiting
      ]);
      if (rows.length) table(stock, ["Tipo", "Disponíveis", "Protegidos", "Elegíveis", "Em espera"], rows);
      else
        stock.textContent =
          "Sem equipamentos na última leitura. Atualize o personagem para carregar os presets.";
      table(diag, ["Automação", "Estado na última leitura"], Object.entries(m.entries));
    }
    const recent = b.hours
      .filter((h) => h.at > new Date(now).setMinutes(0, 0, 0) - 86400000)
      .sort((a, z) => z.at - a.at);
    const sum = (key) => recent.reduce((n, h) => n + h[key], 0),
      income = sum("income"),
      spent = sum("spent");
    el("cashTotals").replaceChildren(
      ...["Recebido", "Consumido", "Saldo líquido"].map((s, i) =>
        node("strong", s + " · " + fmt([income, spent, income - spent][i]))
      )
    );
    const cash = el("cashTable");
    cash.replaceChildren();
    if (!recent.length) cash.textContent = "Aguardando a primeira leitura de saldo.";
    else
      table(
        cash,
        ["Hora local", "Recebido", "Consumido", "Saldo"],
        recent.map((h) => [
          new Date(h.at).toLocaleString("pt-BR", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit"
          }),
          fmt(h.income),
          fmt(h.spent),
          fmt(h.income - h.spent)
        ])
      );
  }
  globalThis.RiftReport = { luck, summarize };
  window.RiftStreamStorage.onChanged((changes) => {
    if (["riftMonitor", "riftLedger", "advanced", "masterEnabled"].some((k) => changes[k])) void render();
  });
  window.addEventListener("hashchange", render);
  void render();
})();
