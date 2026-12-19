/** @fileoverview Limites de tentativas, observação de saldo e diagnóstico local sem dados de autenticação. */
(() => {
  const api = globalThis.browser || globalThis.chrome;
  const H = window.RiftStreamHelpersCore,
    C = window.RiftStreamConstants;
  const statuses = new Map();
  let owner,
    epoch,
    cls,
    lastGold,
    at = 0,
    lab;
  /** @param {object} snapshot Inventário validado. @param {object} state Estado da aba. */
  function observe(snapshot, state) {
    const now = Date.now();
    if (epoch !== state.characterEpoch || cls !== snapshot.cls) {
      epoch = state.characterEpoch;
      cls = snapshot.cls;
      owner = crypto.randomUUID();
      lastGold = null;
      lab = null;
      statuses.clear();
    }
    if (snapshot.gold === lastGold && now - at < 60000) return;
    at = now;
    lastGold = snapshot.gold;
    try {
      api.runtime
        .sendMessage({ channel: "rift-ledger", action: "balance", owner, gold: lastGold })
        .catch(() => {
          lastGold = null;
        });
    } catch {
      lastGold = null;
    }
  }
  /** @param {string} key Automação. @param {string} message Estado transitório. */
  function reason(key, message) {
    statuses.set(key, { message, at: Date.now() });
  }
  /** @param {string} type Comando. @param {object} x Dados locais. @returns {string} Grupo de execução. */
  function group(type, x) {
    if (type.includes("SUPREME")) return x.payload.fromTier === 5 ? "prism" : "supreme";
    if (type.includes("FUSE")) return "forge";
    if (type.includes("STAT_UPGRADE")) return "stats";
    if (type.includes("ENHANCE")) return "enhance";
    if (type.includes("RECYCLE")) return "recycle";
    if (type.includes("CRAFT")) return "craft";
    if (type.includes("LEVEL")) return "level";
    if (type.includes("MISSIONS")) return "missions";
    return "low";
  }
  /** @param {string} type Comando. @param {object} x Custos obtidos no planejamento. @returns {object} Recursos em risco, inclusive nas roletas. */
  function units(type, x) {
    const p = x.payload || {};
    return {
      gold: type.endsWith("RECYCLE_EXECUTE") ? 0 : (x.cost ?? x.price ?? null),
      items: p.itemIds?.length ?? p.donorIds?.length ?? 0,
      scrolls: p.scrollItemId ? 1 : 0,
      gems: type.endsWith("GEM_SUPREME_EXECUTE")
        ? 4
        : type.endsWith("LOW_EXECUTE")
          ? 3
          : type.endsWith("COMBINE_ALL_EXECUTE")
            ? (x.units ?? null)
            : 0
    };
  }
  /** @param {string} type Comando. @param {object} x Dados da tentativa. @returns {Promise<boolean>} A reserva deve preceder o POST. */
  async function authorize(type, x) {
    let response, timer;
    try {
      response = await Promise.race([
        api.runtime.sendMessage({ channel: "rift-ledger", action: "reserve", units: units(type, x) }),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), 5000);
        })
      ]);
    } catch {
      response = null;
    } finally {
      clearTimeout(timer);
    }
    if (response?.ok === true) return true;
    reason(group(type, x), response?.error || "Controle de gastos indisponível");
    return false;
  }
  /** @param {object} pending Pedido em curso. @param {object} msg Retorno da operação. */
  function result(pending, msg) {
    if (!pending.mutatingRequest || pending.extraPayload.manual) return;
    const key = group(pending.expectedType, pending.extraPayload);
    if (!msg.ok) reason(key, "Última tentativa recusada · HTTP " + msg.status);
    else if (msg.body?.itemsKept) reason(key, "Falha protegida · aguardando novo inventário");
    else statuses.delete(key);
  }
  /** @param {object} s Estado. @param {object} ctx Contexto de reservas. @returns {object} Contagens sem identificadores ou nomes de personagem. */
  function inventory(s, ctx) {
    const rows = {},
      groups = new Map(),
      seen = new Set(),
      o = s.options || {};
    for (const i of s.lastCharacterSnapshot?.items || []) {
      if (!i?.id || seen.has(i.id) || (!C.EQUIPMENT_SLOTS.includes(i.slot) && i.slot !== "cosmetic"))
        continue;
      seen.add(i.id);
      const row = (rows[i.slot] ??= { free: 0, protected: 0, eligible: 0, waiting: 0 });
      if (i.favorite || i.equipped || i.passive || i.gems?.length) {
        row.protected++;
        continue;
      }
      if (!window.RiftWorkshop.ready() || ctx.isItemUnavailable(i.id)) {
        row.waiting++;
        continue;
      }
      if (window.RiftWorkshop.blocked(i.id)) {
        row.protected++;
        continue;
      }
      row.free++;
      if (window.RiftDecisions?.reserved(s, i, "autoFuse")) continue;
      const r = H.forgeBucket(i, window.RiftDecisions?.limit(s, "maxFuseRarity", i.slot) ?? s.maxFuseRarity);
      if (r == null || !(i.slot === "cosmetic" ? o.auras : s.fuseSlotsEnabled[i.slot])) continue;
      const key = i.slot + "-" + r,
        n = H.getRequiredCountByFusionBucket(r);
      groups.set(key, (groups.get(key) || 0) + 1);
      if (groups.get(key) % n === 0) row.eligible += n;
    }
    return rows;
  }
  /** @param {object} s Estado da extensão. @param {object} ctx Contexto. @param {object} rows Monitor de equipamentos. @returns {object} Motivos por automação. */
  function diagnose(s, ctx, rows) {
    const snap = s.lastCharacterSnapshot,
      o = s.options || {},
      w = window.RiftWorkshop;
    const entries = {},
      any = (map) => Object.values(map || {}).some(Boolean);
    const check = (key, label, on, inspect) => {
      const recent = statuses.get(key);
      entries[label] = s.sessionExpired
        ? "Sessão expirada"
        : !s.masterEnabled
          ? "Bot desligado"
          : !on
            ? "Desativada"
            : s.switching
              ? "Trocando personagem"
              : recent && Date.now() - recent.at < 30000
                ? recent.message
                : !snap && key !== "missions"
                  ? "Aguardando personagem"
                  : inspect() || "Pronta para o próximo ciclo";
    };
    check("forge", "Forja", s.autoFuse, () =>
      o.lossLimit && s.forgeLosses >= o.lossLimit
        ? "Pausada por perdas consecutivas"
        : !H.forgeLimit(s.maxFuseRarity)
          ? "Teto da forja bloqueado"
          : !any(s.fuseSlotsEnabled) && !o.auras
            ? "Nenhuma peça marcada"
            : !w.ready()
              ? "Aguardando presets"
              : !Object.values(rows).some((r) => r.eligible)
                ? "Sem lote completo para produzir até " + C.RARITY_LABELS[s.maxFuseRarity]
                : null
    );
    check("enhance", "Aprimoramento", s.autoEnhance, () => {
      if (!w.ready()) return "Aguardando presets";
      const E = window.RiftStreamEnhance,
        targets = E.getEquippedTargets(snap.items, s.enhanceSlotsEnabled);
      return !targets.length
        ? "Sem alvo equipado selecionado"
        : !targets.some(
              (t) => E.pickAvailableConsumedItems(snap.items, t, new Set(), s.maxDonorRarity, ctx).length
            )
          ? "Sem doador compatível"
          : null;
    });
    check("stats", "Atributos", s.autoStatLevelUp, () =>
      !any(s.statsEnabled)
        ? "Nenhum atributo selecionado"
        : !Object.entries(snap.statCosts || {}).some(
              ([k, v]) => s.statsEnabled[k] && v > 0 && window.RiftPlan.canSpend(s, v)
            )
          ? "Saldo, reserva ou limite do atributo"
          : null
    );
    check("low", "Gemas comuns", s.autoGemCombine, () =>
      o.single
        ? !window.RiftPlan.low(s) && "Verifique o tipo, tier, quantidade e saldo"
        : !window.RiftStreamGemsLow.shouldPreviewLowGems(snap, ctx) && "Sem trio disponível"
    );
    for (const tier of [0, 5]) {
      const stage = C.getHighGemStage(tier);
      check(tier ? "prism" : "supreme", tier ? "Prismáticas" : "Supremas", s[stage.enabled], () => {
        if (!any(s[stage.filter])) return "Nenhum tipo marcado";
        const map = window.RiftStreamGemsHigh.collectGemInventoryMap(snap).entries;
        const list = C.GEM_ORDER.filter((k) => s[stage.filter][k])
          .map((k) => map.get(k + "::" + stage.inputTier))
          .filter((g) => g?.count >= 4);
        return !list.length
          ? "Faltam quatro gemas iguais do tier " + stage.inputTier
          : !list.some((g) => window.RiftPlan.canSpend(s, g.combineCost, true))
            ? "Saldo ou reserva insuficiente"
            : null;
      });
    }
    check("recycle", "Reciclagem", o.recycle, () =>
      !lab?.enabled
        ? "Aguardando alquimia"
        : !w.allowRecycle(lab)
          ? "XP completo ou nível máximo"
          : !snap.items.some(w.recyclable)
            ? "Sem item elegível"
            : null
    );
    check("craft", "Criação automática", o.autoCraft, () =>
      window.RiftStock?.occupancy(s).paused
        ? "Criação pausada por ocupação ou capacidade desconhecida"
        : !lab?.enabled
          ? "Aguardando alquimia"
          : !w.recipe(lab)
            ? "Sem receita disponível. Confira os tipos, raridades, nível e reserva de fragmentos."
            : null
    );
    check("level", "Nível de alquimia", o.autoAlchemyLevel, () =>
      !lab?.enabled
        ? "Aguardando alquimia"
        : lab.level >= lab.maxLevel
          ? "Nível máximo"
          : !lab.xpReady
            ? "XP insuficiente"
            : !window.RiftPlan.canSpend(s, lab.levelCost)
              ? "Saldo ou reserva insuficiente"
              : null
    );
    check("missions", "Missões", true, () =>
      s.missionsResumeAt > Date.now()
        ? "Resgates concluídos · próxima renovação em " + new Date(s.missionsResumeAt).toLocaleString("pt-BR")
        : "Aguardando consulta ou recompensa disponível"
    );
    return entries;
  }
  /** Publica somente agregados da última aba ativa. */
  function publish() {
    if (window.RiftStreamContentState.state.observer && window.RiftStreamContentState.state.masterEnabled)
      return;
    try {
      const { state: s, botCtx: ctx } = window.RiftStreamContentState;
      const rows = inventory(s, ctx);
      void window.RiftStreamStorage.set({
        riftMonitor: {
          at: Date.now(),
          cls: s.lastCharacterSnapshot?.cls || null,
          gold: s.lastCharacterSnapshot?.gold,
          forgeChance: s.forgePreview?.seq === s.snapshotSeq ? s.forgePreview?.chance : null,
          profilePending: !!s.profilePending,
          missionResetAt: s.missionResetAt || 0,
          rows,
          entries: diagnose(s, ctx, rows)
        }
      }).catch(() => {});
    } catch (e) {
      window.RiftStreamContentState.logError("Diagnóstico indisponível", e.message);
    }
  }
  window.RiftControl = {
    observe,
    units,
    authorize,
    reason,
    result,
    inventory,
    diagnose,
    publish,
    alchemy: (data) => {
      lab = data;
    }
  };
})();
