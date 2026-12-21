/** @fileoverview Visão local de ouro, inventário, diagnósticos e resultados das roletas. */
import { chartFocus } from "../modules/chart-focus.js";
import { feedback, busyState } from "../modules/feedback.js";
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
  /** @param {object[]} hours Registros horários. @param {Date} now Referência local.
   * @returns {object[]} 24 intervalos consecutivos, inclusive a hora atual. */
  function cashHours(hours, now) {
    const end = new Date(now).setMinutes(0, 0, 0);
    const index = new Map(hours.map((h) => [h.at, h]));
    return Array.from({ length: 24 }, (_, i) => {
      const at = end - (23 - i) * 3600000;
      const h = index.get(at);
      return { at, income: h?.income ?? 0, spent: h?.spent ?? 0, observed: !!h };
    });
  }
  /** @param {object[]} hours Série temporal com as lacunas preservadas. */
  function drawCash(hours) {
    const box = el("cashChart");
    const peak = Math.max(1, ...hours.flatMap((h) => [h.income, h.spent]));
    const chart = node("div", ""),
      labels = node("div", ""),
      readout = node("div", "");
    chart.className = "cash-bars";
    labels.className = "cash-labels";
    readout.className = "cash-readout";
    const amount = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
    for (const ratio of [0, 0.5, 1]) {
      const line = node("span", amount.format(peak * ratio));
      line.className = "cash-grid";
      line.style.bottom = 100 * ratio + "%";
      chart.append(line);
    }
    const clock = (at) => new Date(at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const describe = (h) =>
      clock(h.at) +
      (h.observed
        ? " · Recebido " +
          fmt(h.income) +
          " · Consumido " +
          fmt(h.spent) +
          " · Saldo " +
          fmt(h.income - h.spent)
        : " · Sem registro");
    const initial = describe(hours.findLast((h) => h.observed) ?? hours.at(-1));
    readout.textContent = initial;
    const pairs = [];
    for (const h of hours) {
      const pair = node("button", "");
      pair.type = "button";
      pair.className = "cash-pair";
      pair.title = describe(h);
      pair.setAttribute("aria-label", pair.title);
      pair.onmouseenter = pair.onclick = () => {
        readout.textContent = pair.title;
      };
      for (const key of ["income", "spent"]) {
        const bar = node("span", "");
        bar.className = h[key] ? key : "empty";
        bar.style.height = (100 * h[key]) / peak + "%";
        pair.append(bar);
      }
      pairs.push(pair);
      chart.append(pair);
    }
    for (const i of [0, 6, 12, 18, 23]) labels.append(node("span", i === 23 ? "Agora" : clock(hours[i].at)));
    chartFocus(
      box,
      pairs,
      hours.findLastIndex((h) => h.observed),
      () => box.replaceChildren(chart, labels, readout),
      (item) => {
        readout.textContent = item.title;
      }
    );
  }
  let records = [],
    revision = 0,
    selected = null;
  /** @param {object} data Última leitura para a tabela e os dois formatos de exportação. */
  function showDiagnosis(data) {
    const root = el("diagnosis");
    root.replaceChildren();
    records = Object.entries(data?.entries || {}).map(([name, detail]) => ({ name, detail, at: data.at }));
    feedback(
      el("debugTime"),
      data?.loading ? "loading" : !records.length ? "empty" : data?.label ? "success" : "warning",
      data?.label ||
        (records.length
          ? "Último diagnóstico salvo · " + el("monitorTime").textContent
          : "Sem diagnóstico disponível. Selecione a aba principal e clique em Atualizar.")
    );
    if (records.length)
      table(
        root,
        ["Automação", "Estado na última leitura"],
        records.map((r) => [r.name, r.detail])
      );
    for (const ext of ["Csv", "Json"]) {
      const button = el("diag" + ext);
      button.disabled = !records.length;
      button.onclick = () => globalThis.RiftMonitoring.save(ext.toLowerCase(), "diagnosis", records);
    }
  }
  /** Consulta apenas o estado local da aba selecionada, ignorando respostas de uma seleção anterior. */
  async function refreshDiagnosis() {
    const id = Number(el("gameTab").value),
      rev = ++revision;
    selected = null;
    void window.RiftSupport?.refresh(id);
    if (!id) return render();
    showDiagnosis({ label: "Lendo a aba selecionada…", loading: true });
    const h = await window.RiftGameConnection.send(
      id,
      { channel: "rift-health", action: "overview" },
      2200
    ).catch(() => null);
    if (rev !== revision || location.hash !== "#debug" || id !== Number(el("gameTab").value)) return;
    if (h?.role === "Principal" && h.entries) {
      selected = {
        entries: h.entries,
        at: Date.now(),
        label: "Aba principal · " + new Date().toLocaleString("pt-BR")
      };
      showDiagnosis(selected);
    } else {
      await render();
    }
  }
  let renderId = 0;
  /** Descarta leituras locais superadas e identifica dados antigos em caso de falha. */
  async function render() {
    const id = ++renderId;
    try {
      if (typeof document !== "undefined") busyState(el("stockTable"), true);
      await readReport(id);
    } catch {
      if (id !== renderId) return;
      feedback(
        el("monitorTime"),
        "error",
        "Não foi possível atualizar o monitor. Dados anteriores podem estar desatualizados. Clique em Atualizar."
      );
      if (!selected) {
        showDiagnosis(null);
        feedback(
          el("debugTime"),
          "error",
          "Falha ao consultar o diagnóstico salvo. Selecione a aba principal e clique em Atualizar."
        );
      }
    } finally {
      if (id === renderId && typeof document !== "undefined") busyState(el("stockTable"), false);
    }
  }
  /** @param {number} id Sequência da consulta ao armazenamento local. */
  async function readReport(id) {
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
    if (id !== renderId) return;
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
    feedback(
      el("monitorTime"),
      !m ? "empty" : now - m.at > 90000 ? "warning" : "success",
      (on ? "" : "Bot desligado · ") +
        (m
          ? (now - m.at > 90000 ? "Dados antigos · " : "") +
            "Última leitura da aba do jogo em " +
            new Date(m.at).toLocaleString("pt-BR")
          : "Aguardando a aba do jogo. Abra Personagem ou use Atualizar em Inventário.")
    );
    if (m?.at >= selected?.at) selected = null;
    showDiagnosis(selected || m);
    const stock = el("stockTable");
    stock.replaceChildren();
    feedback(
      stock,
      "empty",
      m ? "" : "Aguardando o primeiro inventário. Abra Inventário e alquimia para consultar o personagem."
    );
    if (m) {
      const rows = Object.entries(m.rows || {}).map(([key, r]) => [
        names[key],
        r.free,
        r.protected,
        r.eligible,
        r.waiting
      ]);
      if (rows.length) table(stock, ["Tipo", "Disponíveis", "Protegidos", "Elegíveis", "Em espera"], rows);
      else
        feedback(
          stock,
          "empty",
          "Sem equipamentos na última leitura. Atualize o personagem para carregar os presets."
        );
    }
    const hours = cashHours(b.hours, now);
    drawCash(hours);
    const recent = hours.filter((h) => h.observed).reverse();
    const sum = (key) => recent.reduce((n, h) => n + h[key], 0),
      income = sum("income"),
      spent = sum("spent");
    el("cashTotals").replaceChildren(
      ...["Recebido", "Consumido", "Saldo líquido"].map((s, i) => {
        const total = [income, spent, income - spent][i];
        const compact = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
        const unit = [
          [1e9, "B"],
          [1e6, "M"],
          [1e3, "K"]
        ].find(([scale]) => Math.abs(total) >= scale);
        const text = unit ? compact.format(total / unit[0]) + unit[1] : fmt(total);
        const label = node("strong", s + " · " + text);
        label.title = fmt(total);
        return label;
      })
    );
    const cash = el("cashTable");
    cash.replaceChildren();
    feedback(cash, "empty", recent.length ? "" : "Aguardando a primeira leitura de saldo.");
    if (recent.length)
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
  globalThis.RiftReport = { luck, summarize, cashHours, render, refreshDiagnosis };
  window.RiftStreamStorage.onChanged((changes) => {
    if (["riftMonitor", "riftLedger", "advanced", "masterEnabled"].some((k) => changes[k])) void render();
  });
  window.addEventListener("hashchange", render);
  void render();
})();
