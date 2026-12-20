/** @fileoverview Limites de consumo comuns à projeção e à autorização. */
export const resources = { gold: "ouro", items: "equipamentos", gems: "gemas", scrolls: "pergaminhos" };
/** Calcula os débitos somente depois de validar todos os limites.
 * @param {object} options Preferências gravadas. @param {object} book Histórico financeiro.
 * @param {object} units Custos projetados. @param {number} now Instante da autorização.
 * @returns {object} Custos validados ou motivo do bloqueio. */
export function budget(options, book, units, now) {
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
