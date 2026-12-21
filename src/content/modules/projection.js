/** @fileoverview Simulação local. Nunca envia comandos, grava metas ou reserva itens reais. */
import { budget } from "../../shared/modules/budget.js";
import { order, actions, block } from "../../shared/modules/policy.js";

/** @param {object} state Estado original. @param {object} ctx Contexto da aba.
 * @param {object} alchemy Última consulta de alquimia. @param {object} decisions Planejador compartilhado.
 * @returns {string[]} Projeção por prioridade sem fabricar resultados de operações. */
export function project(state, ctx, alchemy, { plan, rank, reached, chance }) {
  const H = window.RiftStreamHelpersCore,
    C = window.RiftStreamConstants,
    P = window.RiftPlan,
    S = window.RiftStreamHelpersScrolls,
    W = window.RiftWorkshop;
  const ch = { ...state.lastCharacterSnapshot },
    o = state.options || {};
  const s = { ...state, masterEnabled: true, observer: false, lastCharacterSnapshot: ch };
  const used = new Set(),
    held = new Set(),
    scrolls = new Map();
  const copy = {
    ...ctx,
    getState: () => s,
    isItemUnavailable: (id) => used.has(id) || held.has(id) || ctx.isItemUnavailable(id),
    markItemsInflight: (ids) => ids.forEach((id) => held.add(id)),
    releaseItemsInflight: (ids) => ids.forEach((id) => held.delete(id))
  };
  const now = Date.now(),
    total = { at: now, gold: 0, items: 0, gems: 0, scrolls: 0 };
  const book = { hours: [...(state.ledger?.hours || []), total] };
  const protectedCount = ch.items.filter((i) => W.blocked(i.id) || !H.forgeable(i)).length;
  const fmt = (n) => (Number.isFinite(n) ? n.toLocaleString("pt-BR") : "—");
  const lines = [protectedCount + " peças protegidas ou inelegíveis · " + fmt(ch.gold ?? 0) + " ouro"];
  if (s.reconciling) return [...lines, "Aguardando reconciliação do inventário."];
  let partial = false;
  /** @param {string} label Proposta. @param {object} costs Quantidades previstas.
   * @param {string|null} [reason] Bloqueio prévio. @returns {boolean} Consumo virtual aceito. */
  function take(label, costs, reason = null) {
    const units = { gold: 0, gems: 0, items: 0, scrolls: 0, ...costs };
    if (!reason && units.gold !== null && units.gold !== 0 && !P.canSpend(s, units.gold))
      reason = "Saldo ou reserva insuficiente";
    if (!reason && o.conservative) reason = budget(o, book, { ...units, gold: units.gold ?? 0 }, now).error;
    if (reason) {
      lines.push(label + " · bloqueado · " + reason);
      held.clear();
      return false;
    }
    lines.push(label + (partial ? " · previsão parcial" : ""));
    if (units.gold === null) partial = true;
    for (const k of Object.keys(units)) total[k] += units[k] ?? 0;
    if (units.gold) ch.gold -= units.gold;
    for (const id of held) {
      const item = [...ch.items, ...(ch.consumables || [])].find((i) => i.id === id);
      if (item?.slot === "consumable") {
        const n = (scrolls.get(id) ?? 0) + 1;
        scrolls.set(id, n);
        if (n < (item.count ?? item.quantity ?? 1)) continue;
      }
      used.add(id);
    }
    if (units.items) ch.items = ch.items.filter((i) => !used.has(i.id));
    held.clear();
    return true;
  }
  for (const action of [...order].sort((a, b) => rank(s, a) - rank(s, b))) {
    const proposal = plan(s, copy, action);
    if (proposal.code === block.goal || proposal.code === block.losses)
      lines.push(
        actions[action] +
          " · " +
          (proposal.code === block.goal ? "meta atingida" : "limite de perdas atingido")
      );
    if (proposal.code === block.presets) lines.push(actions[action] + " · aguardando presets");
    if (proposal.code === block.switching || proposal.code === block.session) {
      lines.push("Prévia interrompida · confira o personagem, o perfil e a sessão.");
      break;
    }
    if (proposal.code) continue;
    const candidate = proposal.candidate;
    if (action === "autoStatLevelUp")
      take("Atributo · " + candidate.stat + " · " + fmt(candidate.cost) + " ouro", { gold: candidate.cost });
    if (action === "autoGemCombine") {
      if (!o.single) {
        lines.push("Gemas básicas · quantidade e custo dependem da prévia do servidor");
        partial = true;
      } else
        take(
          H.formatGemTierLabel(candidate.type, candidate.tier) +
            " · 3 gemas · " +
            fmt(candidate.combineCost) +
            " ouro",
          { gold: candidate.combineCost, gems: 3 }
        );
    }
    const stage = Object.values(C.HIGH_GEM_STAGES).find((v) => v.enabled === action);
    if (stage) {
      const fromTier = stage.inputTier === 4 ? 0 : 5;
      for (const { value } of window.RiftAutomation.roundRobin(C.GEM_ORDER, s[stage.index])) {
        const g = candidate.find((entry) => entry.type === value);
        if (!g) continue;
        const picked = S.pickScrollFromPool(
          S.extractAvailableScrollPool(ch, copy),
          S.getAllowedScrollForHighGem(fromTier, copy),
          new Map(),
          copy
        );
        const cost = Number.isFinite(g.combineCost) ? g.combineCost : null;
        const label =
          H.formatGemTierLabel(g.type, g.tier) +
          " · 4 gemas · " +
          (cost === null ? "custo desconhecido" : fmt(cost) + " ouro") +
          " · roleta" +
          (picked ? " · " + picked.name : "") +
          " · " +
          Math.floor(g.count / 4) +
          " lote(s) em estoque";
        if (
          !take(
            label,
            { gold: cost, gems: 4, scrolls: Number(!!picked) },
            cost === null && o.conservative ? "Custo desconhecido em ouro" : null
          )
        )
          break;
      }
    }
    if (action === "alchemy") {
      if (!alchemy?.enabled) {
        lines.push("Alquimia · " + (alchemy ? "indisponível" : "aguardando consulta"));
        continue;
      }
      if (reached(s, "goalAlchemy", alchemy.level, false)) {
        lines.push("Alquimia · meta atingida");
        continue;
      }
      const { upgrade, plan: recipe, item } = W.nextStep(alchemy, used, s);
      if (upgrade)
        take("Nível de alquimia · " + fmt(alchemy.levelCost) + " ouro", { gold: alchemy.levelCost });
      else if (recipe)
        take(
          "Criação · " +
            (recipe.qty ?? 1) +
            " × " +
            window.RiftProfiles.slots[recipe.slot] +
            " · " +
            C.RARITY_LABELS[recipe.rarity] +
            " · " +
            (recipe.qty ?? 1) * alchemy.fragNeed +
            " fragmentos",
          {}
        );
      else if (item) {
        held.add(item.id);
        take("Reciclagem · " + (item.name || item.slot), { items: 1 });
      } else lines.push("Alquimia · sem ação elegível agora");
    }
    if (action === "autoFuse") {
      for (let n = 0; n < 20; n++) {
        const b = window.RiftStreamFusion.buildFusionBatches(ch, copy, 1)[0];
        if (!b) break;
        const inputs = ch.items.filter((i) => b.itemIds.includes(i.id)),
          target = H.forgeTarget(b.rarity, b.slot),
          cost = P.cost(inputs, target);
        const reason = target >= 4 ? P.previewOdds(copy, b, target) : null;
        const odds =
          b.estimatedChance == null
            ? "chance indisponível"
            : fmt(Math.round(b.estimatedChance * 1000) / 10) + "%" + (b.partial ? " (sem histórico)" : "");
        const label =
          "Forja → " +
          C.RARITY_LABELS[target] +
          " · " +
          inputs.map((i) => i.name || i.slot).join(" + ") +
          " · " +
          (Number.isFinite(cost) ? fmt(cost) + " ouro" : "custo desconhecido") +
          (target >= 4 ? " · roleta " + odds + " · mínimo " + chance(s, b.slot) + "%" : "") +
          (b.scrollName ? " · " + b.scrollName : "");
        if (!take(label, { gold: cost, items: inputs.length, scrolls: Number(!!b.scrollItemId) }, reason))
          break;
        if (target >= 4) {
          lines.push("Próximo lote de forja depende do resultado da roleta.");
          break;
        }
      }
    }
    if (action === "autoEnhance") {
      const E = window.RiftStreamEnhance,
        targets = E.getEquippedTargets(ch.items, s.enhanceSlotsEnabled);
      for (const { value: t } of window.RiftAutomation.roundRobin(targets, s.enhanceRoundRobinIndex)) {
        if (window.RiftDiagnostics?.blocked("ENHANCE_EXECUTE", { slot: t.slot })) continue;
        const donors = E.pickAvailableConsumedItems(ch.items, t, used, s.maxDonorRarity, copy);
        if (!donors.length) continue;
        copy.markItemsInflight(donors.map((i) => i.id));
        if (
          !take(
            "Aprimorar " +
              t.name +
              " com " +
              donors.map((i) => i.name).join(", ") +
              " · custo depende da prévia",
            { gold: null, items: donors.length }
          )
        )
          break;
      }
    }
  }
  if (total.gold || partial)
    lines.push(
      "Custos conhecidos · " +
        fmt(total.gold) +
        " ouro · saldo estimado " +
        fmt(ch.gold ?? 0) +
        (partial ? " · parcial" : "")
    );
  return lines;
}
