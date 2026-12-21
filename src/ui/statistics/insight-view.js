/** @fileoverview Gráficos de volume, taxas por operação e detalhes da amostra. */
import { chartFocus } from "../modules/chart-focus.js";
(() => {
  const el = (id) => document.getElementById(id);
  const H = globalThis.RiftHistory;
  const keys = ["ok", "error", "loss", "kept"];
  const labels = { ok: "Sucessos", error: "Erros", kept: "Falhas protegidas", loss: "Perdas na roleta" };
  const format = (n) => n.toLocaleString("pt-BR");
  const total = (c) => c.ok + c.error + c.loss + (c.kept || 0);
  const date = (ms) =>
    new Date(ms).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });

  /** @param {string} tag Tag HTML. @param {string} text Conteúdo textual. @param {string} cls Estilo. @returns {HTMLElement} */
  function node(tag, text = "", cls = "") {
    const n = document.createElement(tag);
    n.textContent = text;
    n.className = cls;
    return n;
  }
  /** @param {number} value Parte. @param {number} n Total. @returns {string} Percentual local. */
  function percent(value, n) {
    if (!n) return "—";
    if (value && value / n < 0.0005) return "<0,1%";
    return ((100 * value) / n).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
  }
  /** @param {object} c Totais. @param {boolean} roll Há roleta. @returns {string} Rótulo da barra. */
  function description(c, roll) {
    return keys
      .filter((k) => (k === "kept" ? c.kept : roll || k !== "loss"))
      .map((k) => labels[k] + " " + format(c[k]))
      .join(" · ");
  }
  /** @param {object} c Totais. @param {number} max Escala. @param {string} caption Legenda.
   * @param {boolean} vertical Orientação. @returns {HTMLElement} Barra empilhada. */
  function bar(c, max, caption, vertical) {
    const track = node("span", "", vertical ? "hour" + (total(c) ? "" : " zero") : "track");
    track.title = caption;
    track.setAttribute("aria-label", caption);
    track.setAttribute("role", "img");

    for (const k of keys) {
      if (!c[k]) continue;
      const part = node("span", "", k);
      part.style[vertical ? "height" : "width"] = (100 * c[k]) / max + "%";
      track.append(part);
    }
    return track;
  }
  /** @param {string} text Rótulo. @param {boolean} active Seleção. @param {Function} click Ação.
   * @returns {HTMLButtonElement} Filtro acessível por teclado. */
  function button(text, active, click) {
    const b = node("button", text);
    b.type = "button";
    b.setAttribute("aria-pressed", String(active));
    b.onclick = click;
    return b;
  }
  /** @param {object} data Amostra. @param {number} now Instante de referência em ms. @param {number} hours Janela em horas. */
  function timeline(data, now, hours) {
    const { step, unit, label } = H.windows[hours];
    const peak = Math.max(...data.buckets.map(total));
    const base = 10 ** Math.floor(Math.log10(Math.max(1, peak / 4)));
    const tick = base * [1, 2, 5, 10].find((n) => n * base * 4 >= peak);
    const max = tick * 4;
    el("volumeTitle").textContent = "Chamadas a cada " + unit;
    const hint =
      "Pico de " +
      format(peak) +
      " chamadas por intervalo · Use ← e → ou passe o mouse nas barras para ver os totais.";
    el("peak").textContent = hint;
    el("emptyChart").hidden = data.total > 0;
    el("grid").replaceChildren(
      ...Array.from({ length: 5 }, (_, i) => {
        const line = node("span");
        line.append(node("b", format(i * tick)));
        line.style.bottom = i * 25 + "%";
        return line;
      })
    );
    el("timeAxis").replaceChildren(
      node("span", label + " atrás"),
      node(
        "span",
        hours === 1 ? "30 min atrás" : hours === 168 ? "3 dias e 12 h atrás" : hours / 2 + " h atrás"
      ),
      node("span", "Agora")
    );
    const root = el("timeline");
    const items = data.buckets.map((c, i) => {
      const start = now - (data.buckets.length - i) * step;
      return bar(
        c,
        max,
        date(start) + " – " + date(start + step) + " · " + description(c, c.roll === true),
        true
      );
    });
    const show = (item) => {
      el("peak").textContent = item.title;
    };
    for (const item of items) {
      item.onmouseenter = () => show(item);
      item.onmouseleave = () => {
        const active = root.ownerDocument?.activeElement;
        el("peak").textContent = items.includes(active) ? active.title : hint;
      };
      item.onblur = () => {
        el("peak").textContent = hint;
      };
    }
    chartFocus(root, items, items.length - 1, () => root.replaceChildren(...items), show);
  }
  /**
   * @param {object} c Contagens da Forja Superior. Erros sem resultado ficam fora da taxa.
   * @returns {string} Frequências observadas nas roletas resolvidas.
   */
  function forgeRates(c) {
    const resolved = c.ok + c.loss + (c.kept || 0);
    if (!resolved) return "Nenhuma roleta concluída";
    return (
      format(resolved) +
      " roletas concluídas · " +
      percent(c.ok, resolved) +
      " de sucesso · " +
      percent(c.loss, resolved) +
      " de perda" +
      (c.kept ? " · " + percent(c.kept, resolved) + " protegidas" : "")
    );
  }

  let expanded = false;
  /** @param {Map} entries Contagens por operação. @returns {object} Grupos de exibição sem alterar o histórico. */
  function partition(entries) {
    const all = [...entries].sort((a, b) => total(b[1]) - total(a[1]));
    const volume = all.reduce((sum, [, c]) => sum + total(c), 0);
    const main = [],
      rest = [];
    for (const pair of all) {
      const [op, c] = pair;
      if (op !== "OTHER" && main.length < 8 && (main.length < 3 || total(c) * 100 >= volume)) main.push(pair);
      else rest.push(pair);
    }
    if (rest.length < 2) return { all, compact: all, hidden: 0 };
    const combined = { ok: 0, error: 0, loss: 0, kept: 0 };
    for (const [, c] of rest) for (const key of keys) combined[key] += c[key] || 0;
    return { all, compact: [...main, ["OTHER", combined]], hidden: rest.length };
  }
  /** @param {object} data Amostra por operação. @param {string} selected Operação selecionada. @param {Function} onSelect Altera o filtro. */
  function breakdown(data, selected, onSelect) {
    const { all, compact, hidden } = partition(data.groups);
    const groups = expanded ? all : compact;
    const maximum = Math.max(...groups.map(([, c]) => total(c)), 1);
    const root = el("breakdown");
    const focusToggle = document.activeElement?.classList?.contains("operations-toggle");
    const toggle = () => {
      expanded = !expanded;
      breakdown(data, selected, onSelect);
      root.querySelector?.(".operations-toggle")?.focus({ preventScroll: true });
      if (!expanded) root.scrollIntoView?.({ block: "nearest" });
    };
    root.replaceChildren(
      ...groups.map(([op, c]) => {
        const merged = hidden && !expanded && op === "OTHER";
        const name = H.routes[op][0],
          n = total(c),
          desc = description(c, H.rolls(op) || c.loss > 0);
        const row = button("", selected === op, merged ? toggle : () => onSelect(op, c));
        row.className = "operation";
        if (merged) {
          row.title = "Expandir para consultar as operações agrupadas";
          row.setAttribute("aria-expanded", "false");
        }
        const heading = node("span", "", "series");
        heading.append(node("b", name + " · " + format(n)), node("span", desc, "details"));
        for (const k of ["error", "loss"])
          if (c[k] && !((merged || op === "HIGH_FORGE") && k === "loss"))
            heading.append(
              node("span", percent(c[k], n) + (k === "loss" ? " perda" : " erro"), "badge " + k)
            );
        row.append(heading, bar(c, maximum, name + " · " + desc, false));
        if (op === "HIGH_FORGE") row.append(node("span", forgeRates(c), "forgeRates"));
        return row;
      })
    );
    if (hidden) {
      const more = node(
        "button",
        expanded ? "Recolher operações" : "Mostrar todas as operações (" + all.length + ")",
        "operations-toggle"
      );
      more.type = "button";
      more.onclick = toggle;
      more.setAttribute("aria-expanded", String(expanded));
      root.append(more);
      if (focusToggle) more.focus({ preventScroll: true });
    }
  }
  /** @param {object} data Eventos filtrados, mais recentes primeiro, e tamanho da amostra.
   * Calcula a média sobre a mesma amostra usada nos gráficos, incluindo erros e perdas. */
  function callDetails(data) {
    const last = data.events[0];
    const sum = data.duration;
    el("averageMs").textContent = data.total ? format(Math.round(sum / data.total)) + " ms" : "—";
    el("lastOperation").textContent = last ? H.routes[last.op][0] : "—";
    const outcome = el("lastOutcome");
    outcome.textContent = last
      ? { ok: "Sucesso", error: "Erro", kept: "Falha protegida", loss: "Perda na roleta" }[last.result] +
        " · " +
        (last.status ? "HTTP " + last.status : "Sem HTTP")
      : "—";
    outcome.className = last?.result || "";
  }

  /** @param {number} ms Intervalo em milissegundos. @returns {string} Duração legível. */
  function durationLabel(ms) {
    if (ms < 1000) return format(Math.round(ms)) + " ms";
    if (ms < 60000) return (ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " s";
    return format(Math.floor(ms / 60000)) + " min " + Math.floor((ms % 60000) / 1000) + " s";
  }

  /** @param {object} timing Indicadores da amostra.
   * @param {number} duplicates Reentregas ignoradas em todo o perfil desde a limpeza.
   */
  function diagnostics(timing, duplicates) {
    el("pollAge").textContent = timing.ageMs == null ? "—" : durationLabel(timing.ageMs);
    el("pollAverage").textContent = timing.intervals ? durationLabel(timing.sum / timing.intervals) : "—";
    el("pollLongest").textContent = timing.intervals ? durationLabel(timing.longest) : "—";
    el("pollWorst").textContent = timing.measured ? durationLabel(timing.worst) : "—";
    el("pollLate").textContent = timing.measured
      ? format(timing.late) + " de " + format(timing.measured)
      : "—";
    el("pollLate").className = timing.late ? "warn" : "";
    el("pollNote").textContent =
      timing.intervals || timing.measured
        ? format(timing.intervals) +
          (timing.intervals === 1 ? " intervalo" : " intervalos") +
          " na amostra. Dados recentes do jogo podem adiar consultas. O atraso mede o tempo além do agendamento e não identifica a causa."
        : "Sem medições neste filtro. Selecione Consulta de personagem e aguarde duas consultas automáticas na mesma aba a partir da versão 3.6.9.";
    el("repeatNote").textContent =
      duplicates === undefined
        ? ""
        : "Reenvios de histórico ignorados desde a última limpeza · " +
          format(duplicates) +
          " em todo o perfil";
  }
  globalThis.RiftInsightsView = Object.freeze({
    diagnostics,
    durationLabel,
    el,
    keys,
    labels,
    format,
    date,
    node,
    button,
    percent,
    timeline,
    partition,
    breakdown,
    callDetails
  });
})();
