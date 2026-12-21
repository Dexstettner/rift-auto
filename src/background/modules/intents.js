/** @fileoverview Uma intenção por instalação, serializada pela fila financeira. */
import { budget, resources } from "../../shared/modules/budget.js";
/** Registra a intenção junto do débito. Uma confirmação nunca devolve a reserva.
 * @param {object} context Estado relido dentro da fila do background.
 * @returns {Promise<object>} Resultado local sem dados do personagem. */
export async function transactIntent({ area, msg, tab, now, options, book, row, pending, closed, streaks }) {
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
    const forge = msg.forge;
    if (forge) {
      if (
        typeof forge.scope !== "string" ||
        !forge.scope.startsWith("[") ||
        forge.scope.length > 1024 ||
        typeof forge.roll !== "boolean"
      )
        return { ok: false };
      if (options.lossLimit && (streaks[forge.scope] ?? 0) >= options.lossLimit)
        return { ok: false, error: "Pausada por perdas consecutivas" };
    }
    const patch = {
      riftPendingWrite: {
        id,
        tab,
        forge: forge ?? null,
        until: msg.until,
        hour: row.at,
        costs: costs ?? null
      }
    };
    if (costs) {
      for (const key of Object.keys(resources)) row[key] += costs[key];
      patch.riftLedger = book;
    }
    await area.set(patch);
    return { ok: true };
  }
  if (!["cancel", "finish", "reconcile"].includes(action)) return { ok: false };
  if (!pending || pending.id !== id) {
    // Uma confirmação antiga não pode liberar o ciclo se já existe outra reserva.
    if (action === "reconcile" && pending) return { ok: false };
    // Um cancelamento pode chegar antes da autorização atrasada.
    if (action === "cancel" && !closed.includes(id))
      await area.set({ riftClosedWrites: [...closed.slice(-127), id] });
    return { ok: action === "cancel" || closed.includes(id) };
  }
  if (action === "reconcile" ? now < pending.until : !same) return { ok: false };
  const patch = { riftPendingWrite: null, riftClosedWrites: [...closed.slice(-127), id] };
  if (action === "finish" && pending.forge?.roll) {
    const { scope } = pending.forge;
    if (["perda", "protegida"].includes(msg.forgeResult)) streaks[scope] = (streaks[scope] ?? 0) + 1;
    else if (msg.forgeResult === "sucesso") delete streaks[scope];
    patch.riftForgeStreaks = streaks;
  }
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
