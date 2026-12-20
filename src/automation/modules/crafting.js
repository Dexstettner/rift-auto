/** Escolha da receita e verificação de saldo de fragmentos. @param {object} deps Dependências locais. @returns {object} Operações deste módulo. */
export function createCrafting({ s, slots, ready, availableForForge, stalled }) {
  const tiers = [0, 1, 2, 3, 4, 6, 7, 8];
  let cursor = 0;
  /** @param {object} o Opções atuais. @param {string} slot Tipo. @param {number} rarity Raridade de saída.
   * @returns {boolean} Combinação marcada para criação automática. */
  function selected(o, slot, rarity) {
    return (
      o?.autoCraft === true &&
      slots.includes(slot) &&
      tiers.includes(rarity) &&
      o["craft_" + slot] === true &&
      o["craftTier_" + rarity] === true
    );
  }
  /** @param {object} a Estado da alquimia. @param {number} rarity Raridade comum a todos os tipos.
   * @returns {number} Saldo confirmado para a receita. */
  function fragments(a, rarity) {
    if (!Array.isArray(a?.fragments)) return 0;
    return a.fragments.reduce(
      (n, f) => (f?.rarity === rarity && Number.isSafeInteger(f.count) && f.count > 0 ? n + f.count : n),
      0
    );
  }
  /** @param {object} a Estado da alquimia. @param {number} rarity Raridade.
   * @param {number} [reserve] Saldo mínimo por raridade. @returns {boolean} Receita liberada e pagável. */
  function canCraft(a, rarity, reserve = 0) {
    return (
      a?.enabled === true &&
      tiers.includes(rarity) &&
      Number.isInteger(a.maxRarity) &&
      rarity <= a.maxRarity &&
      Number.isSafeInteger(a.fragNeed) &&
      a.fragNeed > 0 &&
      Number.isSafeInteger(reserve) &&
      reserve >= 0 &&
      fragments(a, rarity) >= a.fragNeed + reserve
    );
  }
  /** @param {object} a Dados confirmados. @param {object} [state] Estoque real ou virtual. @returns {object|null} Próxima combinação em rodízio. */
  function recipe(a, state = s) {
    const o = s.options;
    const plans = [];
    if (o?.craftMode === 1 && (!ready() || window.RiftDecisions?.forgePaused(s))) return null;
    const count = tiers.length * slots.length;
    for (let i = 0; i < count; i++) {
      const index = (cursor + i) % count,
        slot = slots[index % slots.length],
        rarity = tiers[Math.floor(index / slots.length)];
      if (
        selected(o, slot, rarity) &&
        !window.RiftDiagnostics?.blocked("CRAFT_EXECUTE", { payload: { slot, rarity } }) &&
        canCraft(a, rarity, o.fragmentReserve ?? 0)
      )
        plans.push({ index, slot, rarity });
    }
    if (!window.RiftStock) return plans[0] || null;
    return window.RiftStock.choose(state, plans, availableForForge, stalled);
  }

  return {
    tiers,
    selected,
    canCraft,
    recipe,
    fragments,
    advance(index) {
      cursor = index;
    }
  };
}
