/** @fileoverview Regras puras de estoque. Nenhuma consulta ou escrita no jogo. */
(() => {
  const H = window.RiftStreamHelpersCore,
    C = window.RiftStreamConstants;
  const gear = (i) => C.EQUIPMENT_SLOTS.includes(i.slot) || i.slot === "cosmetic";
  /** @param {object} s Estado atual. @returns {object} Capacidade total informada e bloqueio de criação. */
  function occupancy(s) {
    const ch = s.lastCharacterSnapshot,
      limit = s.options?.bagThreshold || 0;
    const used = ch?.items?.filter((i) => i && !i.equipped).length ?? 0;
    const total = Number.isSafeInteger(ch?.capacity) && ch.capacity > 0 ? ch.capacity : Infinity;
    const spaces = Number.isSafeInteger(ch?.chests) && ch.chests > 0 ? 50 * ch.chests : Infinity;
    const capacity = Math.min(total, spaces) === Infinity ? null : Math.min(total, spaces);
    const full = !!capacity && used >= capacity;
    const high = !!capacity && !!limit && 100 * used >= capacity * limit;
    return { used, capacity, limit, high, full, paused: full || high || (!!limit && !capacity) };
  }
  /** @param {object} o Preferências. @param {number} index Índice de baú do servidor. @returns {boolean} Bloqueio de origem e consumo. */
  function locked(o, index) {
    return o["protectChest" + (index + 1)] === true;
  }
  /** Planeja uma única transferência determinística por ciclo sem consumir recursos.
   * @param {object} s Estado atual. @param {Function} free Verifica reservas e presets. @returns {object|null} Lote elegível. */
  function move(s, free) {
    const ch = s.lastCharacterSnapshot,
      o = s.options || {};
    if (!Number.isSafeInteger(ch?.chests) || ch.chests < 2 || !Array.isArray(ch.items)) return null;
    const slots = new Map();
    for (const i of ch.items)
      if (i && !i.equipped) {
        const k = i.chest ?? 0;
        slots.set(k, (slots.get(k) || 0) + 1);
      }
    const batches = new Map();
    for (const i of ch.items) {
      if (!i?.id || !gear(i) || i.equipped || i.favorite || i.gems?.length || i.passive || !free(i)) continue;
      const from = i.chest ?? 0;
      const target =
        (o.chest_rare && i.rarity >= (o.chestTier ?? 6) ? o.chest_rare : o["chest_" + i.slot]) - 1;
      if (
        !Number.isInteger(target) ||
        target < 0 ||
        target >= ch.chests ||
        target === from ||
        locked(o, from)
      )
        continue;
      const group = batches.get(target) || [];
      if ((slots.get(target) || 0) + group.length >= 50 - (o.chestReserve || 0)) continue;
      group.push(i.id);
      batches.set(target, group);
    }
    const first = batches.entries().next().value;
    return first ? { chest: first[0], itemIds: first[1] } : null;
  }
  /** @param {object} s Estado da aba. @param {Set} presets IDs protegidos. @returns {Map} Um motivo prioritário por ID. */
  function protections(s, presets) {
    const items = s.lastCharacterSnapshot?.items || [],
      o = s.options || {},
      reasons = new Map(),
      groups = new Map();
    const equipped = new Map(items.filter((i) => i?.equipped).map((i) => [i.slot, i]));
    const tier = (i) => (i.rarity === 5 ? 3 : i.rarity);
    for (const i of items) {
      if (!i?.id || !gear(i)) continue;
      const worn = equipped.get(i.slot);
      const why = locked(o, i.chest ?? 0)
        ? "Baú protegido"
        : window.RiftDiagnostics?.unsafe(i.id)
          ? "Dados incompatíveis"
          : i.equipped
            ? "Equipado"
            : i.favorite
              ? "Favorito"
              : presets.has(i.id)
                ? "Preset"
                : i.gems?.length
                  ? "Gema engastada"
                  : i.passive
                    ? "Sigilo"
                    : !H.forgeable(i)
                      ? "Incompatível"
                      : o.keepLevel && (!Number.isFinite(i.itemLevel) || i.itemLevel >= o.keepLevel)
                        ? "Nível reservado"
                        : o.keepBetter &&
                            worn &&
                            (!Number.isFinite(i.itemLevel) ||
                              !Number.isFinite(worn.itemLevel) ||
                              i.itemLevel > worn.itemLevel)
                          ? "Nível superior ou incerto"
                          : null;
      if (why) {
        reasons.set(i.id, why);
        continue;
      }
      if (!groups.has(i.slot)) groups.set(i.slot, []);
      groups.get(i.slot).push(i);
    }
    for (const group of groups.values()) {
      group.sort(
        (a, b) => tier(b) - tier(a) || b.itemLevel - a.itemLevel || String(a.id).localeCompare(String(b.id))
      );
      const seen = new Map();
      for (const [index, i] of group.entries()) {
        const count = seen.get(i.rarity) || 0;
        if (index < o.keepBest) reasons.set(i.id, "Melhores do tipo");
        else if (count < o.stockMin) reasons.set(i.id, "Estoque mínimo");
        seen.set(i.rarity, count + 1);
      }
    }
    return reasons;
  }
  /** @param {object} s Estado da aba. @param {object[]} plans Receitas válidas em rodízio. @param {Function} free Material disponível. @param {Map} [stalled] Lotes sem progresso. @returns {object|null} Receita compatível com o estoque atual. */
  function choose(s, plans, free, stalled = new Map()) {
    const o = s.options || {},
      ch = s.lastCharacterSnapshot;
    if (!ch?.items || occupancy(s).paused) return null;
    const candidates = [];
    for (const plan of plans) {
      const { slot, rarity } = plan,
        stock = ch.items.filter((i) => !i.equipped && i.slot === slot && i.rarity === rarity).length;
      if (o.craftTarget && stock >= o.craftTarget) continue;
      if (o.craftMode === 2 && !o.craftTarget) continue;
      if (o.craftMode === 1) {
        if (
          !s.autoFuse ||
          window.RiftDiagnostics?.blocked("TRIGGER_FUSE", { slot, rarity }) ||
          !s.fuseSlotsEnabled?.[slot] ||
          !H.withinForgeLimit(rarity, slot, window.RiftDecisions.limit(s, "maxFuseRarity", slot))
        )
          continue;
        const n = ch.items.filter(
          (i) => i.slot === slot && H.normalizeFusionRarity(i.rarity, slot) === rarity && free(i)
        ).length;
        const count = H.getRequiredCountByFusionBucket(rarity);
        if (!n || n >= count || stalled.get(slot + rarity) === n) continue;
        candidates.push({ plan: { ...plan, available: n }, score: count - n });
      } else candidates.push({ plan: { ...plan, available: stock }, score: o.craftMode === 3 ? stock : 0 });
    }
    return candidates.sort((a, b) => a.score - b.score)[0]?.plan ?? null;
  }
  /** @param {object} s Estado. @param {object} ctx Contexto da aba. @param {Map} reasons Proteções. @returns {object[]} Destinos prováveis antes da validação final da fila. */
  function describe(s, ctx, reasons) {
    const D = window.RiftDecisions,
      W = window.RiftWorkshop,
      ch = s.lastCharacterSnapshot;
    const counts = new Map();
    const rows = ch.items
      .filter((i) => i?.id && gear(i))
      .map((i) => {
        const { id, name, slot, rarity, itemLevel: level } = i,
          reason = reasons.get(id) || (ctx.isItemUnavailable(id) ? "Indisponível" : null);
        const bucket = H.normalizeFusionRarity(rarity, slot);
        const actions = [];
        const row = {
          id,
          name,
          slot,
          rarity,
          level,
          chest: i.chest ?? 0,
          reason,
          protected: !!reason,
          bucket,
          equipped: !!i.equipped
        };
        if (!reason) {
          if (
            s.autoFuse &&
            !window.RiftDiagnostics?.blocked("TRIGGER_FUSE", { slot, rarity: bucket }) &&
            (slot === "cosmetic" ? s.options.auras : s.fuseSlotsEnabled?.[slot]) &&
            H.forgeBucket(i, D.limit(s, "maxFuseRarity", slot)) != null &&
            !D.reserved(s, i, "autoFuse")
          )
            actions.push("autoFuse");
          if (
            s.autoEnhance &&
            !window.RiftDiagnostics?.blocked("ENHANCE_EXECUTE", { slot }) &&
            s.enhanceSlotsEnabled?.[slot] &&
            rarity <= D.limit(s, "maxDonorRarity", slot) &&
            ch.items.some((t) => t.slot === slot && t.equipped) &&
            !D.reserved(s, i, "autoEnhance")
          )
            actions.push("autoEnhance");
          row.recycle = W.recyclable(i);
          if (row.recycle) actions.push("alchemy");
        }
        const action = actions.sort((a, b) => D.rank(s, a) - D.rank(s, b))[0];
        row.destination = reason
          ? "Protegido"
          : { autoFuse: "Forja", autoEnhance: "Aprimoramento", alchemy: "Reciclagem" }[action] || "Manter";
        if (action === "autoFuse") {
          const k = slot + bucket;
          counts.set(k, (counts.get(k) || 0) + 1);
        }
        return row;
      });
    for (const r of rows)
      if (r.destination === "Forja") {
        const need = H.getRequiredCountByFusionBucket(r.bucket);
        const missing = need - counts.get(r.slot + r.bucket);
        r.reason = missing > 0 ? "Faltam " + missing + " para o lote" : "Lote disponível";
      }
    return rows;
  }
  window.RiftStock = { occupancy, protections, choose, describe, move };
})();
