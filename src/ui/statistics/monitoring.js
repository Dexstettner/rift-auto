/** @fileoverview Métricas por sessão e por combinação de roleta, sem dados de autenticação. */
(() => {
  const H = globalThis.RiftHistory;
  const round = (n) => Math.round(n * 100) / 100;
  const label = (op) => H.routes[op]?.[0] || "Outros";
  /** @param {number} wins Sucessos. @param {number} n Tentativas concluídas. @returns {number[]} Intervalo de Wilson de 95%, em percentual. */
  function wilson(wins, n) {
    if (!n) return [];
    const z = 1.96,
      p = wins / n,
      d = 1 + (z * z) / n,
      m = p + (z * z) / (2 * n),
      r = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n);
    return [round(Math.max(0, (m - r) / d) * 100), round(Math.min(1, (m + r) / d) * 100)];
  }
  /** @param {object[]} rows Eventos cronológicos. @returns {object[]} Grupos comparáveis, incluindo falhas protegidas. */
  function luck(rows) {
    const groups = new Map();
    for (const e of rows) {
      if (!H.rolls(e.op) || e.result === "error") continue;
      const key = [e.op, e.slot, e.tier, e.scroll].join("|");
      if (!groups.has(key))
        groups.set(key, {
          op: e.op,
          slot: e.slot,
          tier: e.tier,
          scroll: e.scroll,
          n: 0,
          wins: 0,
          losses: 0,
          kept: 0,
          run: 0,
          best: 0,
          worst: 0,
          known: 0,
          expected: 0,
          actual: 0,
          paid: 0,
          estimated: 0,
          prices: 0
        });
      const g = groups.get(key),
        win = e.result === "ok";
      g.n++;
      if (win) g.wins++;
      else if (e.result === "kept") g.kept++;
      else g.losses++;
      g.run = win ? Math.max(0, g.run) + 1 : Math.min(0, g.run) - 1;
      g.best = Math.max(g.best, g.run);
      g.worst = Math.max(g.worst, -g.run);
      if (Number.isFinite(e.chance)) {
        g.known++;
        g.expected += e.chance;
        g.actual += Number(win);
      }
      if (e.confirmed != null) {
        g.paid += e.confirmed;
        g.prices++;
      } else if (e.estimate != null) {
        g.estimated += e.estimate;
        g.prices++;
      }
    }
    return [...groups.values()]
      .sort((a, b) => b.n - a.n)
      .map((g) => {
        const [low, high] = wilson(g.wins, g.n);
        return {
          ...g,
          expected: g.known ? round(g.expected) : null,
          percent: round((100 * g.wins) / g.n),
          low,
          high,
          cost: g.wins && g.prices === g.n ? round((g.paid + g.estimated) / g.wins) : null
        };
      });
  }
  /** @param {object[]} runs Intervalos do interruptor geral. @param {object[]} rows Chamadas ordenadas. @param {number} now Instante de leitura. @returns {object[]} Sessões mais recentes primeiro. */
  function sessions(runs, rows, now) {
    let i = 0;
    return runs
      .filter((r) => !r.end || r.end > now - 604800000)
      .map((r) => {
        const end = r.end ?? now,
          seconds = Math.max(0, Math.floor((end - r.start) / 1000));
        const h = r.health;
        const covered = h ? h.operational + h.recovering + h.unavailable : 0;
        const operational = covered ? Math.floor(h.operational / 1000) : null;
        const recovering = covered ? Math.floor(h.recovering / 1000) : null;
        const measured = Math.floor(covered / 1000);
        const totals = {
          start: r.start,
          operational,
          recovering,
          unavailable: covered ? measured - operational - recovering : null,
          unknown: Math.max(0, seconds - measured),
          coverage: end > r.start ? round((100 * covered) / (end - r.start)) : null,
          availability: covered ? round((100 * h.operational) / covered) : null,
          checks: h?.checks ?? null,
          recoveries: h?.recoveries ?? null,
          maxDelay: h?.maxDelay ?? null,
          forges: 0,
          highForges: 0,
          losses: 0,
          httpErrors: 0,
          end: r.end ?? null,
          interrupted: !!r.interrupted,
          seconds,
          net: r.samples ? r.net : null,
          perHour: r.samples && seconds ? round((r.net * 3600) / seconds) : null,
          calls: 0,
          errors: 0,
          consumed: 0,
          created: 0,
          gems: 0,
          rolls: 0,
          missions: 0,
          duels: 0
        };
        while (i < rows.length && rows[i].at < r.start) i++;
        while (i < rows.length && (r.end ? rows[i].at < end : rows[i].at <= end)) {
          const e = rows[i++];
          if (e.source !== "bot" || e.sample) continue;
          totals.calls++;
          if (e.result === "error") {
            totals.errors++;
            if (e.status >= 400 && e.status < 600) totals.httpErrors++;
            continue;
          }
          for (const k of ["consumed", "created", "gems"]) totals[k] += e[k] ?? 0;
          if (H.rolls(e.op)) {
            totals.rolls++;
            if (e.result === "loss") totals.losses++;
          }
          if (e.op === "FORGE") totals.forges++;
          if (e.op === "HIGH_FORGE") totals.highForges++;
          if (e.op === "MISSIONS_CLAIM") totals.missions++;
          if (e.op === "DUEL_FIGHT") totals.duels++;
        }
        return { ...totals, errorRate: totals.calls ? round((100 * totals.errors) / totals.calls) : null };
      })
      .reverse();
  }
  /** @param {object[]} rows Chamadas. @param {object[]} hours Saldos observados, por hora. @returns {object[]} Valores informados e estimados em colunas exclusivas. */
  function finance(rows, hours) {
    const data = new Map();
    for (const h of hours)
      data.set(h.at, {
        at: h.at,
        income: h.income,
        spent: h.spent,
        unattributed: h.spent,
        operation: "Saldo observado"
      });
    const ops = new Map();
    for (const e of rows) {
      if (e.result === "error" || e.sample || e.source !== "bot" || H.routes[e.op]?.[2] !== "write") continue;
      const at = new Date(e.at).setMinutes(0, 0, 0),
        key = at + "-" + e.op;
      if (!ops.has(key)) ops.set(key, { at, operation: label(e.op), confirmed: 0, estimated: 0, unknown: 0 });
      const row = ops.get(key);
      if (e.confirmed != null) {
        row.confirmed += e.confirmed;
        const h = data.get(at);
        if (h) h.unattributed = Math.max(0, h.unattributed - e.confirmed);
      } else if (e.estimate != null) row.estimated += e.estimate;
      else row.unknown++;
    }
    return [...data.values(), ...ops.values()].sort((a, b) => b.at - a.at);
  }
  /** @param {object[]} rows Linhas planas. @returns {string} CSV para planilhas em português, com proteção de fórmulas. */
  function csv(rows) {
    const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    const cell = (x) => {
      let v = String(x ?? "");
      if (typeof x === "string" && /^[\s]*[=+@-]/.test(v)) v = "'" + v;
      return '"' + v.replaceAll('"', '""') + '"';
    };
    return (
      "\ufeff" +
      [keys.map(cell).join(";"), ...rows.map((r) => keys.map((k) => cell(r[k])).join(";"))].join("\r\n")
    );
  }
  /** @param {string} ext Formato do relatório. @param {string} report Nome da exportação. @param {object[]|object} data Registros da tabela ou diagnóstico de suporte em JSON. */
  function save(ext, report, data) {
    const a = document.createElement("a"),
      json = ext === "json";
    a.download = "rift-auto-" + report + "-" + new Date().toISOString().slice(0, 10) + "." + ext;
    a.href = URL.createObjectURL(
      new globalThis.Blob([json ? JSON.stringify(data, null, 2) : csv(data)], {
        type: json ? "application/json" : "text/csv;charset=utf-8"
      })
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  globalThis.RiftMonitoring = { save, sessions, luck, finance, csv, label, wilson };
})();
