/** @fileoverview Uma intenção por instalação, serializada pela fila financeira. */
const resources = { gold: "ouro", items: "equipamentos", gems: "gemas", scrolls: "pergaminhos" };
/** Calcula os débitos somente depois de validar todos os limites.
 * @param {object} options Preferências gravadas. @param {object} book Histórico financeiro.
 * @param {object} units Custos projetados. @param {number} now Instante da autorização.
 * @returns {object} Custos validados ou motivo do bloqueio. */
function budget(options, book, units, now) {
  const period = [1, 6, 24].includes(options.period) ? options.period : 1;
  const boundary = new Date(now);
  boundary.setHours(Math.floor(boundary.getHours() / period) * period, 0, 0, 0);
  const used = book.hours.filter((h) => h.at >= boundary.getTime());
  const costs = {};
  for (const [key, label] of Object.entries(resources)) {
    const value = units?.[key],
      cap = options["cap_" + key] ?? 0;
    if (!Number.isFinite(value) || value < 0) return { error: "Custo desconhecido em " + label };
    if (!Number.isSafeInteger(cap) || cap < 0 || used.reduce((n, h) => n + h[key], 0) + value > cap)
      return { error: "Limite do período atingido para " + label };
    costs[key] = value;
  }
  return { costs };
}
/** Registra a intenção junto do débito. Uma confirmação nunca devolve a reserva.
 * @param {object} context Estado relido dentro da fila do background.
 * @returns {Promise<object>} Resultado local sem dados do personagem. */
export async function transactIntent({ area, msg, tab, now, options, book, row, pending, closed }) {
  const { id, action } = msg;
  if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id) || !Number.isInteger(tab)) return { ok: false };
  const same = pending?.id === id && pending.tab === tab;
  if (action === "reserve") {
    if (pending)
      return {
        ok: false,
        pending: { id: pending.id, until: pending.until },
        error: "Aguardando reconciliação da operação anterior."
      };
    if (
      closed.includes(id) ||
      !Number.isSafeInteger(msg.until) ||
      msg.until <= now ||
      msg.until > now + 65000
    )
      return { ok: false };
    if (msg.budget !== null && msg.budget !== !!options.conservative)
      return { ok: false, error: "Configuração alterada" };
    const { costs, error } = msg.budget ? budget(options, book, msg.units, now) : {};
    if (error) return { ok: false, error };
    const patch = { riftPendingWrite: { id, tab, until: msg.until, hour: row.at, costs: costs ?? null } };
    if (costs) {
      for (const key of Object.keys(resources)) row[key] += costs[key];
      patch.riftLedger = book;
    }
    await area.set(patch);
    return { ok: true };
  }
  if (!["cancel", "finish", "reconcile"].includes(action)) return { ok: false };
  if (!pending || pending.id !== id) {
    // Um cancelamento pode chegar antes da autorização atrasada.
    if (action === "cancel" && !closed.includes(id))
      await area.set({ riftClosedWrites: [...closed.slice(-127), id] });
    return { ok: action === "cancel" || closed.includes(id) };
  }
  if (action === "reconcile" ? now < pending.until : !same) return { ok: false };
  const patch = { riftPendingWrite: null, riftClosedWrites: [...closed.slice(-127), id] };
  if (action === "cancel" && pending.costs) {
    const original = book.hours.find((h) => h.at === pending.hour);
    if (original) {
      for (const key of Object.keys(resources))
        original[key] = Math.max(0, original[key] - pending.costs[key]);
      patch.riftLedger = book;
    }
  }
  await area.set(patch);
  return { ok: true };
}
