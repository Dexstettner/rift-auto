import { windows, rolls, routes } from "./history-schema.js";
/** @param {object[]} rows Chamadas em ordem crescente. @param {string} filter Categoria ou operação.
 * @param {number} limit Quantidade máxima, zero para todas. @param {number} now Horário de referência.
 * @param {number} hours Janela em horas.
 * @returns {object} Gráficos da amostra e eventos do período inteiro em ordem decrescente. */
function summarize(rows, filter = "all", limit = 100, now = Date.now(), hours = 24) {
  const { step, count } = windows[hours];
  const events = [],
    groups = new Map();
  const counts = { ok: 0, error: 0, loss: 0 },
    totals = { ok: 0, error: 0, loss: 0 };
  const buckets = Array.from({ length: count }, () => ({ ok: 0, error: 0, loss: 0 }));
  const max = Math.max(0, Math.trunc(limit)) || Infinity;
  const cutoff = now - step * count;
  const timing = { intervals: 0, sum: 0, longest: 0, measured: 0, late: 0, worst: 0 };
  let total = 0,
    duration = 0,
    eligible = rolls(filter);
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.sample || row.at <= cutoff || row.at > now) continue;
    const legacy = row.op === "TRIGGER_FUSE";
    const op = Object.hasOwn(routes, row.op) ? row.op : "OTHER";
    if (filter !== "all" && filter !== op && filter !== (legacy ? "write" : routes[op][2])) continue;
    events.push(row.op === op ? row : { ...row, op, legacyForge: legacy });
    const result = row.result;
    totals[result] = (totals[result] || 0) + 1;
    const roll = rolls(op) || result === "loss";
    eligible ||= roll;
    if (total >= max) continue;
    total++;
    duration += row.ms;
    counts[result] = (counts[result] || 0) + 1;
    let group = groups.get(op);
    if (!group) {
      group = { ok: 0, error: 0, loss: 0 };
      groups.set(op, group);
    }
    group[result] = (group[result] || 0) + 1;
    const bucket = buckets[count - 1 - Math.floor((now - row.at) / step)];
    bucket[result] = (bucket[result] || 0) + 1;
    if (roll) bucket.roll = true;
    if (op === "POLL_CHARACTER") {
      timing.ageMs ??= now - row.at;
      if (Number.isFinite(row.gapMs)) {
        timing.intervals++;
        timing.sum += row.gapMs;
        timing.longest = Math.max(timing.longest, row.gapMs);
      }
      if (Number.isFinite(row.delayMs)) {
        timing.measured++;
        if (row.delayMs >= 5000) timing.late++;
        timing.worst = Math.max(timing.worst, row.delayMs);
      }
    }
  }
  return {
    counts,
    groups,
    buckets,
    matched: events.length,
    last: events[0]?.at,
    total,
    events,
    totals,
    eligible,
    duration,
    timing
  };
}

export { summarize };
