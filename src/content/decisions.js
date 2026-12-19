/** @fileoverview Decisões locais por classe. O simulador só consulta a fotografia já recebida. */
(() => {
  const H = window.RiftStreamHelpersCore,
    C = window.RiftStreamConstants;
  const order = [
    "autoGemCombine",
    "autoSupremeGems",
    "autoPrismaticGems",
    "autoEnhance",
    "autoStatLevelUp",
    "alchemy",
    "autoFuse"
  ];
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
   * @returns {boolean} Meta atingida até a próxima redefinição. */
  function reached(s, k, value) {
    const target = s.options?.[k];
    if (!target) return false;
    const id = key(s, k);
    if (s.achievements?.[id]) return true;
    if (!Number.isFinite(value) || (k === "goalGold" ? value > target : value < target)) return false;
    s.achievements = { ...s.achievements, [id]: Date.now() };
    void window.RiftStreamStorage.set({ riftGoals: s.achievements }).catch(() =>
      window.RiftStreamContentState.logError("Meta registrada apenas nesta aba.")
    );
    return true;
  }
  /** @param {object} s Estado. @param {string} action Automação. @returns {boolean} Interrupção seletiva. */
  function paused(s, action) {
    const ch = s.lastCharacterSnapshot;
    if (!ch) return false;
    if (action === "autoFuse")
      return (
        !!(s.options?.lossLimit && s.forgeLosses >= s.options.lossLimit) ||
        (!!s.options?.goalForge &&
          reached(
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
        reached(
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
    if (action === "autoStatLevelUp") return reached(s, "goalGold", ch.gold);
    if (action === "autoPrismaticGems" || action === "autoSupremeGems" || action === "autoGemCombine") {
      const tier = action === "autoPrismaticGems" ? 6 : action === "autoSupremeGems" ? 5 : 4;
      if (!s.options?.["goalGem" + tier]) return false;
      const entries = window.RiftStreamGemsHigh.collectGemInventoryMap(ch).entries;
      return reached(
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
  /** @param {object} s Estado. @param {object} ctx Contexto original. @param {object} [alchemy] Última leitura de receitas. @returns {string[]} Projeção sem chamadas, reservas reais ou resultados hipotéticos. */
  function simulate(s, ctx, alchemy) {
    const ch = s.lastCharacterSnapshot,
      lines = [],
      used = new Set();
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
      if (s[action] && ["autoGemCombine", "autoSupremeGems", "autoPrismaticGems"].includes(action)) {
        const high = Object.values(C.HIGH_GEM_STAGES).find((stage) => stage.enabled === action);
        for (const g of gems.values()) {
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
  window.RiftDecisions = { forgePaused, limit, rank, paused, reached, reserved, simulate, chance };
})();
