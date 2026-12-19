/** Filtros de doadores para reciclagem. @param {object} deps Dependências locais. @returns {object} Operações deste módulo. */
export function createRecycling({ s, ctx, safeDonor, blocked, selected }) {
  /** @param {object} item Item do inventário. @param {boolean} [ignoreReservation] Evita consultar reservas recursivamente. @returns {boolean} Elegibilidade para reciclagem. */
  function recyclable(item, ignoreReservation = false) {
    return (
      (ignoreReservation === true || !window.RiftDecisions?.reserved(s, item, "alchemy")) &&
      safeDonor(item) &&
      !blocked(item.id) &&
      !selected(s.options, item.slot, item.rarity) &&
      (!s.options?.recycleLevel ||
        (Number.isFinite(item.itemLevel) && item.itemLevel <= s.options.recycleLevel)) &&
      [0, 1, 2, 3, 4, 5, 6].includes(item.rarity) &&
      (item.rarity === 5 ? 3 : item.rarity) <= Math.min(6, s.options?.recycleMax || 0) &&
      s.options?.["recycle_" + item.slot] === true &&
      !ctx.isItemUnavailable(item.id)
    );
  }
  /** @param {object} a Estado atual. @returns {boolean} Evita ampliar permissões de versões anteriores. */
  function allowRecycle(a) {
    return s.options?.continuousRecycle === true || (!a.xpReady && a.level < a.maxLevel);
  }

  return { recyclable, allowRecycle };
}
