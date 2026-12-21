/** @fileoverview Limites e decisões locais da recuperação. Tempos de configuração em minutos, salvo indicação contrária. */
export const reloadDefaults = Object.freeze({
  enabled: false,
  silent: true,
  frozen: true,
  discarded: true,
  stale: true,
  progress: false,
  foreground: false,
  handoff: true,
  silentMin: 5,
  frozenMin: 3,
  staleMin: 10,
  progressMin: 15,
  failures: 3,
  cooldown: 15,
  hour: 2,
  day: 6,
  verify: 90
});
export const reloadBounds = {
  silentMin: [1, 120],
  frozenMin: [1, 120],
  staleMin: [2, 180],
  progressMin: [5, 240],
  failures: [2, 12],
  cooldown: [5, 240],
  hour: [1, 6],
  day: [1, 24],
  verify: [60, 300]
};
export const reasons = {
  frozen: "Aba congelada",
  discarded: "Aba descartada",
  silent: "Sem resposta",
  stale: "Leitura travada",
  progress: "Ciclo atrasado"
};
/** @param {object} raw Preferências locais. @returns {object} Valores dentro dos limites operacionais. */
export function settings(raw) {
  const o = { ...reloadDefaults };
  for (const [key, initial] of Object.entries(o)) {
    const value = raw?.[key],
      range = reloadBounds[key];
    if (
      range
        ? Number.isSafeInteger(value) && value >= range[0] && value <= range[1]
        : typeof value === typeof initial
    )
      o[key] = value;
  }
  return o;
}
/** @param {object} t Sondagem. @param {number} now Relógio. @returns {string} Falha atual, sem confundir espera por recursos e ausência de resposta. */
export function problem(t, now) {
  const h = t.health;
  if (t.discarded) return "discarded";
  if (t.frozen || h?.role === "Suspensa") return "frozen";
  if (!h) return "silent";
  if (h.role !== "Principal" || !h.online || h.switching || h.reconciling || h.pauses?.length) return "";
  if (h.stalled && !h.idle) return "stale";
  if (h.dueling && h.nextDuel && now > h.nextDuel + 90000 && !h.duelBusy) return "progress";
  if (
    !h.idle &&
    h.lastReading > h.startedAt &&
    now - (h.lastCycle || h.startedAt) > 90000 &&
    h.lastReading > (h.lastCycle || 0)
  )
    return "progress";
  return "";
}
/** @param {object} t Sondagem. @param {object} prev Último estado. @param {number} now Relógio. @param {number} period Intervalo ou zero para leitura manual. @returns {object} Amostra sem dados de conta. */
export function sampleTab(t, prev, now, period) {
  const h = t.health,
    key = problem(t, now);
  const same = key && prev?.key === key && now >= prev.at && (!period || now - prev.at <= period * 2 + 30000);
  const count = same ? prev.count : 0;
  const tick = period && (!same || now - prev.at >= period * 0.75);
  return {
    id: t.id,
    key,
    role: h?.role || reasons[key],
    handoff: !!(same && prev.handoff),
    at: tick ? now : same ? prev.at : 0,
    count: key ? count + (tick ? 1 : 0) : 0,
    since: key ? (same ? prev.since : now) : 0,
    reply: h ? now : prev?.reply || 0,
    reading: h?.lastReading || prev?.reading || 0,
    cycle: h?.lastCycle || prev?.cycle || 0,
    success: h?.lastSuccess || prev?.success || 0,
    response: h?.lastResponse || prev?.response || 0,
    next: h?.nextDuel || 0,
    duel: h?.lastDuel || prev?.duel || 0,
    healthy:
      h?.role === "Principal" && h.online && !key && !h.reconciling && !h.pauses?.length
        ? now
        : prev?.healthy || 0
  };
}
/** @param {object} row Última amostra. @param {object} o Política. @param {number} now Relógio. @returns {boolean} Cumpriu ambos os limites. */
export function due(row, o, now) {
  if (!row?.key || !o.enabled || !o[row.key] || row.count < o.failures) return false;
  const minutes = o[(row.key === "discarded" ? "frozen" : row.key) + "Min"];
  return now - row.since >= minutes * 60000;
}
/** @param {number[]} attempts Recargas sobrevivem ao reinício. @param {object} o Limites. @param {number} now Relógio. @returns {boolean} Intervalo e tetos móveis. */
export function withinLimits(attempts, o, now) {
  return (
    !attempts.some((at) => now - at < o.cooldown * 60000) &&
    attempts.filter((at) => now - at < 3600000).length < o.hour &&
    attempts.filter((at) => now - at < 86400000).length < o.day
  );
}
