import { timing } from "../shared/modules/policy.js";
/** @fileoverview Orçamento, seleção de gemas e previsão da forja. */
(() => {
  /** @param {object} state Estado local. @returns {number} Ouro disponível depois da reserva. */
  function available(state) {
    const gold = state.lastCharacterSnapshot?.gold;
    const reserve = state.options?.reserve ?? 0;
    if (!Number.isFinite(gold) || !Number.isFinite(reserve) || reserve < 0) return -Infinity;
    return gold - reserve;
  }

  /**
   * @param {object} state Estado atual.
   * @param {number|null} price Custo calculado ou informado pelo servidor.
   * @param {boolean} [optional] Permite custo ausente só para gemas altas sem reserva.
   * @returns {boolean} Indica se o custo respeita o orçamento.
   */
  function canSpend(state, price, optional = false) {
    if (price == null) return optional && !state.options?.reserve && available(state) >= 0;
    return Number.isFinite(price) && price >= 0 && price <= available(state);
  }

  /** @param {object[]} items Insumos. @param {number} target Saída. @returns {number} Nível médio previsto. */
  function outputLevel(items, target) {
    if (!items.length || items.some((i) => !Number.isFinite(i.itemLevel) || i.itemLevel < 0)) return Infinity;
    const mean = items.reduce((sum, i) => sum + i.itemLevel, 0) / items.length;
    const floor = { 6: 100, 7: 130, 8: 140 }[target] || 1;
    const level = Math.floor(
      (Math.max(floor, Math.floor(mean * 1.15)) + Math.max(floor, Math.floor(mean * 1.3))) / 2
    );
    return level;
  }
  /** @param {object[]} items Insumos. @param {number} target Destino. @returns {number} Custo previsto em ouro. */
  function cost(items, target) {
    const level = outputLevel(items, target);
    return Math.round((5 + 2 * level) * [1, 1.35, 1.8, 2.5, 4, 3, 7, 11, 16][target] * 2);
  }

  /** @param {object} wiki Configuração. @param {object} streaks Histórico por slot.
   * @param {number} target Saída. @param {string} slot Equipamento. @returns {number|null} Chance sem pergaminho. */
  function chance(wiki, streaks, target, slot) {
    if (target < 4) return 1;
    const base =
      wiki?.[
        { 4: "fuseEpicChance", 6: "fuseImmortalChance", 7: "fuseArcaneChance", 8: "fuseCelestialChance" }[
          target
        ]
      ];
    if (!Number.isFinite(base) || base < 0 || base > 1) return null;
    const bonus = streakBonus(streaks, target, slot);
    return Number.isFinite(bonus) ? Math.min(1, base + bonus) : null;
  }
  /** @param {object} streaks Histórico atual. @param {number} target Destino. @param {string} slot Tipo.
   * @returns {number} Bônus em fração, limitado a cinco falhas. */
  function streakBonus(streaks, target, slot) {
    const row = streaks?.items?.find((s) => s?.target === target && s.slot === slot);
    return Math.min(5, Math.max(0, row?.fails ?? 0)) * (streaks?.step ?? 0.02);
  }

  /** @param {object} state Estado. @returns {object|undefined} Próxima pilha selecionada e acessível. */
  function low(state) {
    const o = state.options;
    return state.lastCharacterSnapshot?.gems?.find(
      (g) =>
        o[g.type] === true &&
        !window.RiftDiagnostics?.blocked("LOW_EXECUTE", { payload: g }) &&
        window.RiftStreamConstants.GEM_ORDER.includes(g.type) &&
        [1, 2, 3].includes(g.tier) &&
        g.tier <= o.tier &&
        g.count >= 3 &&
        canSpend(state, g.combineCost)
    );
  }

  let streaks,
    until = 0,
    generation = 0;
  /** @param {object} [body] Resposta confirmada com histórico completo, se disponível. */
  function invalidate(body) {
    generation++;
    streaks = null;
    until = 0;
    if (Array.isArray(body?.fuseStreaks?.items)) {
      streaks = body.fuseStreaks;
      until = Date.now() + timing.permit;
    }
  }
  let cached,
    expires = 0;
  /** @param {object} ctx Contexto. @param {number} epoch Sessão. @param {object} batch Lote.
   * @returns {Promise<boolean>} Autorização após custo, chance e seleção econômica de pergaminho. */
  async function plan(ctx, epoch, batch) {
    const s = ctx.getState(),
      snap = s.lastCharacterSnapshot,
      o = s.options,
      seq = s.snapshotSeq;
    batch.seq = seq;
    const target = window.RiftStreamHelpersCore.forgeTarget(batch.rarity, batch.slot);
    if (
      !window.RiftStreamHelpersCore.withinForgeLimit(
        batch.rarity,
        batch.slot,
        window.RiftDecisions?.limit(s, "maxFuseRarity", batch.slot) ?? s.maxFuseRarity
      )
    )
      return false;
    batch.cost = cost(
      snap.items.filter((i) => batch.itemIds.includes(i.id)),
      target
    );
    if (!canSpend(s, batch.cost)) {
      window.RiftControl?.reason("forge", "Saldo ou reserva insuficiente para o lote");
      return false;
    }
    if (target < 4) return true;
    const history = await loadOdds(ctx, epoch);
    if (!history || seq !== s.snapshotSeq || o !== s.options) return false;
    const base = chance(cached, history.ok ? history.body : null, target, batch.slot);
    const reason = applyOdds(ctx, batch, base);
    if (reason) window.RiftControl?.reason("forge", reason);
    s.forgePreview = { seq, chance: batch.estimatedChance ?? null };
    ctx.logInfo("Previsão da forja", { target, cost: batch.cost, chance: batch.estimatedChance });
    return !reason;
  }
  /** @param {object} ctx Contexto real ou cópia da prévia. @param {object} batch Lote em avaliação.
   * @param {number|null} base Chance antes do pergaminho. @returns {string|null} Bloqueio do lote. */
  function applyOdds(ctx, batch, base) {
    const s = ctx.getState(),
      snap = s.lastCharacterSnapshot,
      o = s.options;
    const min = (window.RiftDecisions?.chance(s, batch.slot) ?? o?.minChance ?? 0) / 100;
    if (min && base == null) {
      return "Chance da forja indisponível";
    }
    if (min && batch.scrollItemId && !batch.protectedForge) {
      const S = window.RiftStreamHelpersScrolls;
      ctx.releaseItemsInflight([batch.scrollItemId]);
      const key = S.getAllowedScrollForItemFusion(batch.rarity, batch.slot, ctx);
      const pool = S.extractAvailableScrollPool(snap, ctx)
        .filter((i) => base + i.bonus >= min)
        .sort((a, b) => a.bonus - b.bonus);
      const selected = base >= min ? null : S.pickScrollFromPool(pool, key, new Map(), ctx);
      batch.scrollItemId = selected?.id ?? null;
      batch.scrollName = selected?.name ?? null;
    }
    const bonus = batch.protectedForge
      ? -0.05
      : ([...snap.items, ...(snap.consumables || [])].find((i) => i.id === batch.scrollItemId)?.bonus ?? 0);
    const total =
      base == null
        ? null
        : Math.max(0, Math.min(1, base + (Number.isFinite(bonus) && bonus <= 1 ? bonus : 0)));
    batch.estimatedChance = total;

    return min && total + 1e-10 < min ? "Chance inferior ao mínimo configurado" : null;
  }
  /** @param {object} ctx Contexto de simulação. @param {object} batch Lote virtual.
   * @param {number} target Destino. @returns {string|null} Motivo da interrupção local. */
  function previewOdds(ctx, batch, target) {
    const now = Date.now();
    const base = chance(now < expires ? cached : null, now < until ? streaks : null, target, batch.slot);
    batch.partial = now >= until;
    return applyOdds(ctx, batch, base);
  }
  /** @param {object} ctx Contexto. @param {number} epoch Sessão. @param {boolean} [manual] Leitura solicitada pelo simulador. @returns {Promise<object|false>} Histórico da automação ou probabilidades detalhadas do simulador. */
  async function loadOdds(ctx, epoch, manual = false) {
    const s = ctx.getState(),
      seq = s.snapshotSeq,
      o = s.options;
    const rev = generation;
    const read = async (op) => {
      if (!manual) return window.RiftAutomation.request(ctx, epoch, op);
      try {
        return await window.RiftAutomation.request(ctx, epoch, op, { manual: true });
      } catch {
        return { ok: false };
      }
    };
    let wikiFailed = false;
    if (Date.now() >= expires) {
      const res = await read("WIKI");
      if (res.aborted || rev !== generation || !ctx.isEpochCurrent(epoch)) return false;
      if (res.ok) {
        cached = res.body;
        expires = Date.now() + 1800000;
      } else {
        cached = null;
        wikiFailed = true;
      }
    } else window.RiftStreamContentMain?.avoided?.("WIKI");
    let history;
    if (streaks && Date.now() < until) {
      history = { ok: true, body: streaks };
      window.RiftStreamContentMain?.avoided?.("STREAKS");
    } else {
      history = await read("STREAKS");
      if (history.ok && rev === generation && Array.isArray(history.body?.items)) {
        streaks = history.body;
        until = Date.now() + timing.permit;
      }
    }
    if (rev !== generation) return false;
    if (manual && ctx.isEpochCurrent(epoch)) return forecastOdds(wikiFailed, !history.ok);
    if (history.aborted || !ctx.isEpochCurrent(epoch) || seq !== s.snapshotSeq || o !== s.options)
      return false;
    return history;
  }
  /** @param {object} g Grupo elegível. @param {object} o Opções. @param {Function} price Custo de um grupo. @returns {number} Maior valor primeiro. */
  function score(g, o, price) {
    const t = window.RiftStreamHelpersCore.forgeTarget(g.rarity, g.slot);
    if (o.forgeOrder === 1) return -price(g);
    if (o.forgeOrder === 4) return o.goalForge ? -Math.abs(o.goalForge - t) : t;
    const history = Date.now() < until ? streaks : null;
    if (o.forgeOrder === 3)
      return Math.min(5, history?.items?.find((r) => r.slot === g.slot && r.target === t)?.fails || 0);
    return chance(Date.now() < expires ? cached : null, history, t, g.slot) ?? -1;
  }
  /** @param {boolean} wikiFailed É falha de consulta em vez de regra ausente.
   * @param {boolean} historyFailed Falha ao consultar o histórico.
   * @returns {object} Componentes da chance, sem expor respostas integrais. */
  function forecastOdds(wikiFailed, historyFailed) {
    const odds = {},
      bonuses = {};
    const now = Date.now();
    for (const slot of window.RiftStreamConstants.EQUIPMENT_SLOTS) {
      for (const t of [4, 6, 7, 8]) {
        odds[slot + t] = now < expires ? chance(cached, null, t, slot) : null;
        const bonus = now < until ? streakBonus(streaks, t, slot) : null;
        bonuses[slot + t] = Number.isFinite(bonus) ? bonus : null;
      }
    }
    return { odds, bonuses, wikiFailed, historyFailed };
  }
  window.RiftPlan = {
    outputLevel,
    previewOdds,
    loadOdds,
    score,
    available,
    canSpend,
    cost,
    chance,
    low,
    plan,
    invalidate
  };
})();
