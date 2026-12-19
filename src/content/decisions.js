import { actions, order, block, gate } from "../shared/modules/policy.js";
/** @fileoverview Decisões locais por classe. O simulador só consulta a fotografia já recebida. */
(() => {
  const H = window.RiftStreamHelpersCore,
    C = window.RiftStreamConstants;

  const rank = (s, k) =>
    k === "autoFuse" && s.options?.bagPriority && window.RiftStock?.occupancy(s).high
      ? 0
      : s.options?.["rank_" + k] || order.indexOf(k) + 1;
  const limit = (s, k, slot) =>
    Math.min(s[k], s.options?.[k + "_" + slot] >= 0 ? s.options[k + "_" + slot] : 8);
  const chance = (s, slot) => Math.max(s.options?.minChance || 0, s.options?.["chance_" + slot] || 0);
  const key = (s, k) =>
    [s.lastCharacterSnapshot?.cls || "geral", s.profileBook?.active || "", k, s.options?.[k]].join("/");
  /** @param {object} s Estado da aba. @param {string} k Meta. @param {number} value Valor observado.
   * @param {boolean} [commit] Registra a meta somente no ciclo real.
   * @returns {boolean} Meta atingida até a próxima redefinição. */
  function reached(s, k, value, commit = true) {
    const target = s.options?.[k];
    if (!target) return false;
    const id = key(s, k);
    if (s.achievements?.[id]) return true;
    if (!Number.isFinite(value) || (k === "goalGold" ? value > target : value < target)) return false;
    if (!commit) return true;
    s.achievements = { ...s.achievements, [id]: Date.now() };
    void window.RiftStreamStorage.set({ riftGoals: s.achievements }).catch(() =>
      window.RiftStreamContentState.logError("Meta registrada apenas nesta aba.")
    );
    return true;
  }
  /** @param {object} s Estado. @param {string} action Automação. @param {boolean} [commit] Grava a meta. @returns {boolean} Interrupção seletiva. */
  function paused(s, action, commit = true) {
    const hit = (state, k, value) => reached(state, k, value, commit);
    const ch = s.lastCharacterSnapshot;
    if (!ch) return false;
    if (action === "autoFuse")
      return (
        !!(s.options?.lossLimit && s.forgeLosses >= s.options.lossLimit) ||
        (!!s.options?.goalForge &&
          hit(
            s,
            "goalForge",
            Math.max(
              -1,
              ...ch.items
                .filter((i) => C.EQUIPMENT_SLOTS.includes(i.slot) || i.slot === "cosmetic")
                .map((i) => (i.rarity === 5 ? 3 : i.rarity))
            )
          ))
      );
    if (action === "autoEnhance")
      return (
        !!s.options?.goalLevel &&
        hit(
          s,
          "goalLevel",
          Math.max(
            0,
            ...ch.items
              .filter((i) => i.equipped && s.enhanceSlotsEnabled?.[i.slot])
              .map((i) => i.itemLevel || 0)
          )
        )
      );
    if (action === "autoStatLevelUp") return hit(s, "goalGold", ch.gold);
    if (action === "autoPrismaticGems" || action === "autoSupremeGems" || action === "autoGemCombine") {
      const tier = action === "autoPrismaticGems" ? 6 : action === "autoSupremeGems" ? 5 : 4;
      if (!s.options?.["goalGem" + tier]) return false;
      const entries = window.RiftStreamGemsHigh.collectGemInventoryMap(ch).entries;
      return hit(
        s,
        "goalGem" + tier,
        [...entries].reduce((n, [id, g]) => n + (id.endsWith("::" + tier) ? g.count : 0), 0)
      );
    }
    return false;
  }
  /** @param {object} s Estado. @param {object} i Material. @param {string} action Consumidor. @returns {boolean} Reserva independente do lote. */
  function reserved(s, i, action) {
    if (!i || !s.options?.reservePriority) return false;
    const higher = (k) =>
      order.includes(k) &&
      (rank(s, k) < rank(s, action) ||
        (rank(s, k) === rank(s, action) && order.indexOf(k) < order.indexOf(action)));
    const slot = i.slot;
    return !!(
      (higher("autoFuse") &&
        s.autoFuse &&
        s.fuseSlotsEnabled?.[slot] &&
        H.forgeBucket(i, limit(s, "maxFuseRarity", slot)) != null) ||
      (higher("autoEnhance") &&
        s.autoEnhance &&
        s.enhanceSlotsEnabled?.[slot] &&
        H.safeDonor(i) &&
        i.rarity <= limit(s, "maxDonorRarity", slot) &&
        s.lastCharacterSnapshot?.items.some((t) => t.equipped && t.slot === slot)) ||
      (higher("alchemy") && s.options.recycle && window.RiftWorkshop.recyclable(i, true))
    );
  }

  /** Seleciona o próximo trabalho sem reservar insumos. A execução revalida os dados após cada resposta.
   * @param {object} s Estado da aba. @param {object} ctx Contexto de inventário.
   * @param {string} action Chave do catálogo. @param {boolean} [commit] Permite persistir metas no ciclo real.
   * @returns {object} Código de bloqueio ou candidato local para a etapa. */
  function plan(s, ctx, action, commit = false) {
    const o = s.options || {},
      ch = s.lastCharacterSnapshot;
    const code = gate({
      enabled: action === "alchemy" ? !!(o.recycle || o.autoCraft || o.autoAlchemyLevel) : !!s[action],
      session: !s.sessionExpired && s.masterEnabled !== false,
      observer: !!s.observer,
      switching: !!(s.switching || s.profilePending),
      snapshot: !!ch
    });
    if (code) return { code };
    if (action === "autoFuse" && o.lossLimit && s.forgeLosses >= o.lossLimit) return { code: block.losses };
    if (paused(s, action, commit)) return { code: block.goal };
    if (["autoFuse", "autoEnhance"].includes(action) && window.RiftWorkshop?.ready?.() === false)
      return { code: block.presets };
    let candidate;
    switch (action) {
      case "autoFuse":
        candidate = window.RiftStreamFusion.buildFusionBatches(
          ch,
          { ...ctx, markItemsInflight: () => {} },
          1
        )[0];
        break;
      case "autoEnhance": {
        const E = window.RiftStreamEnhance;
        candidate = E.getEquippedTargets(ch.items, s.enhanceSlotsEnabled).find(
          (t) =>
            !window.RiftDiagnostics?.blocked("ENHANCE_EXECUTE", { slot: t.slot }) &&
            E.pickAvailableConsumedItems(ch.items, t, new Set(), s.maxDonorRarity, ctx).length
        );
        break;
      }
      case "autoStatLevelUp":
        candidate = window.RiftStreamStats.pickNextAffordableStat(
          { ...ch, gold: window.RiftPlan.available(s) },
          s.statsEnabled,
          s.statRoundRobinIndex ?? 0
        );
        break;
      case "autoGemCombine":
        candidate = o.single
          ? window.RiftPlan.low(s)
          : window.RiftStreamGemsLow.shouldPreviewLowGems(ch, ctx);
        break;
      case "alchemy":
        // A primeira etapa é uma leitura. Uma receita antiga nunca impede a atualização.
        candidate = true;
        break;
      case "autoSupremeGems":
      case "autoPrismaticGems": {
        const fromTier = action === "autoSupremeGems" ? 0 : 5;
        const G = window.RiftStreamGemsHigh;
        const gems = G.collectGemInventoryMap(ch).entries;
        candidate = C.GEM_ORDER.map((type) => G.eligibleStack(s, fromTier, type, gems)).filter(Boolean);
        if (!candidate.length) candidate = null;
      }
    }
    return candidate ? { code: null, candidate } : { code: block.candidate };
  }
  /** @param {object} s Estado. @param {object} ctx Contexto original. @param {object} [alchemy] Última leitura de receitas. @returns {string[]} Projeção sem chamadas, reservas reais ou resultados hipotéticos. */
  function simulate(s, ctx, alchemy) {
    const ch = s.lastCharacterSnapshot,
      lines = [],
      used = new Set();
    // Mesmo com o bot desligado, projeta o ciclo de uma aba executora.
    const preview = { ...s, masterEnabled: true, observer: false };
    const copy = {
      ...ctx,
      isItemUnavailable: (id) => used.has(id) || ctx.isItemUnavailable(id),
      markItemsInflight: (ids) => ids.forEach((id) => used.add(id))
    };
    const protectedCount = ch.items.filter(
      (i) => window.RiftWorkshop.blocked(i.id) || !H.forgeable(i)
    ).length;
    lines.push(
      protectedCount +
        " peças protegidas ou inelegíveis · " +
        (ch.gold ?? 0).toLocaleString("pt-BR") +
        " ouro"
    );
    const gems = window.RiftStreamGemsHigh.collectGemInventoryMap(ch).entries;
    for (const action of [...order].sort((a, b) => rank(s, a) - rank(s, b))) {
      const proposal = plan(preview, copy, action);
      if (proposal.code === block.goal || proposal.code === block.losses)
        lines.push(
          actions[action] +
            " · " +
            (proposal.code === block.goal ? "meta atingida" : "limite de perdas atingido")
        );
      if (proposal.code) continue;
      if (action === "autoStatLevelUp")
        lines.push(
          "Atributo · " +
            proposal.candidate.stat +
            " · " +
            proposal.candidate.cost.toLocaleString("pt-BR") +
            " ouro"
        );
      if (["autoGemCombine", "autoSupremeGems", "autoPrismaticGems"].includes(action)) {
        const high = Object.values(C.HIGH_GEM_STAGES).find((stage) => stage.enabled === action);
        for (const g of high ? proposal.candidate : gems.values()) {
          const count = high ? 4 : 3;
          if (g.count < count) continue;
          if (
            high
              ? high.inputTier !== g.tier || !s[high.filter]?.[g.type]
              : g.tier > 3 || (s.options.single && (!s.options[g.type] || g.tier > s.options.tier))
          )
            continue;
          const n = Math.floor(g.count / count);
          lines.push(
            H.formatGemTierLabel(g.type, g.tier) +
              " · " +
              n +
              " × " +
              count +
              " gemas · " +
              (Number.isFinite(g.combineCost)
                ? (n * g.combineCost).toLocaleString("pt-BR") + " ouro"
                : "custo depende da prévia") +
              (high ? " · roleta" : "")
          );
        }
      }
      if (action === "alchemy" && alchemy?.enabled) {
        const plan = s.options.autoCraft && window.RiftWorkshop.recipe(alchemy);
        if (plan)
          lines.push(
            "Criação · " +
              window.RiftProfiles.slots[plan.slot] +
              " · " +
              C.RARITY_LABELS[plan.rarity] +
              " · " +
              alchemy.fragNeed +
              " fragmentos"
          );
        if (s.options.autoAlchemyLevel && alchemy.xpReady)
          lines.push("Nível de alquimia · " + (alchemy.levelCost ?? "—") + " ouro");
      }
      if (action === "autoFuse" && s.autoFuse) {
        for (let n = 0; n < ch.items.length; n++) {
          const b = window.RiftStreamFusion.buildFusionBatches(ch, copy, 1)[0];
          if (!b) break;
          const inputs = ch.items.filter((i) => b.itemIds.includes(i.id)),
            target = H.forgeTarget(b.rarity, b.slot),
            cost = window.RiftPlan.cost(inputs, target);
          lines.push(
            "Forja → " +
              C.RARITY_LABELS[target] +
              " · " +
              inputs.map((i) => i.name || i.slot).join(" + ") +
              " · " +
              (Number.isFinite(cost) ? cost.toLocaleString("pt-BR") + " ouro" : "custo desconhecido") +
              (target >= 4 ? " · roleta, mínimo " + chance(s, b.slot) + "%" : "") +
              (b.scrollName ? " · " + b.scrollName : "") +
              (window.RiftPlan.canSpend(s, cost) ? "" : " · saldo insuficiente")
          );
        }
      }
      if (action === "autoEnhance" && s.autoEnhance) {
        for (const t of window.RiftStreamEnhance.getEquippedTargets(ch.items, s.enhanceSlotsEnabled)) {
          if (window.RiftDiagnostics?.blocked("ENHANCE_EXECUTE", { slot: t.slot })) continue;
          const donors = window.RiftStreamEnhance.pickAvailableConsumedItems(
            ch.items,
            t,
            used,
            s.maxDonorRarity,
            copy
          );
          if (donors.length)
            lines.push(
              "Aprimorar " +
                t.name +
                " com " +
                donors.map((i) => i.name).join(", ") +
                " · custo depende da prévia"
            );
          donors.forEach((i) => used.add(i.id));
        }
      }
      if (action === "alchemy" && s.options?.recycle)
        for (const i of ch.items)
          if (!used.has(i.id) && window.RiftWorkshop.recyclable(i)) {
            used.add(i.id);
            lines.push("Reciclagem · " + i.name);
          }
    }
    return lines;
  }
  /** @param {object} s Estado. @returns {boolean} Consulta as pausas já registradas sem gravar metas. */
  function forgePaused(s) {
    return !!(
      (s.options?.lossLimit && s.forgeLosses >= s.options.lossLimit) ||
      (s.options?.goalForge && s.achievements?.[key(s, "goalForge")])
    );
  }
  window.RiftDecisions = { plan, forgePaused, limit, rank, paused, reached, reserved, simulate, chance };
})();
