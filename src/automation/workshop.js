/** @fileoverview Alquimia, presets e inventário. Usa a mesma fila das automações. */
import { timing } from "../shared/modules/policy.js";
import { createPresets } from "./modules/presets.js";
import { createCrafting } from "./modules/crafting.js";
import { createRecycling } from "./modules/recycling.js";
(() => {
  const { state: s, botCtx: ctx } = window.RiftStreamContentState;
  const { safeDonor } = window.RiftStreamHelpersCore;
  const slots = window.RiftStreamConstants.EQUIPMENT_SLOTS;
  const availableForForge = (i) =>
    !blocked(i.id) && !ctx.isItemUnavailable(i.id) && !window.RiftDecisions.reserved(s, i, "autoFuse");
  const stalled = new Map();
  const metrics = { goldSpent: 0, goldReceived: 0 };

  let pendingCraft,
    idleKey,
    reevaluateAt = 0,
    busy = false,
    nextAlchemy = 0,
    nextRecycle = 0,
    creating = true,
    running = false;
  const presets = createPresets({ s, request, reset });
  const { ready, reserves, blocked, prepare, presetChange, protectedIds } = presets;
  const crafting = createCrafting({ s, slots, ready, availableForForge, stalled });
  const { tiers, selected, canCraft, recipe, fragments } = crafting;
  const { recyclable, allowRecycle } = createRecycling({ s, ctx, safeDonor, blocked, selected });
  /** Invalida dados ao alterar um preset ou trocar de personagem. */
  function reset() {
    presets.invalidate();
    stalled.clear();
    pendingCraft = null;

    idleKey = null;
    reevaluateAt = 0;

    crafting.advance(0);
    creating = true;
    nextAlchemy = 0;
  }
  /** @param {string} action Chave fixa. @param {object} payload Corpo validado.
   * @param {string} [id] ID para rotas por equipamento.
   * @param {number} [price] Custo previsto do nível.
   * @param {boolean} [manual] Ação confirmada no painel. @returns {Promise<object>} Dados confirmados. */
  async function request(action, payload = {}, id, price, manual = false) {
    const epoch = s.characterEpoch;
    const type = "RIFTSTREAM_" + action;
    const res = await ctx.postAndWait(
      type,
      type + "_RESULT",
      { payload, id, seq: s.snapshotSeq, price, manual },
      timing.workshop,
      epoch
    );
    if (
      res.aborted &&
      !manual &&
      ctx.isEpochCurrent(epoch) &&
      ["LEVEL_EXECUTE", "RECYCLE_EXECUTE", "CRAFT_EXECUTE"].includes(action)
    )
      return null;
    if (!res.ok || !ctx.isEpochCurrent(epoch))
      throw Error(res.body?.message || res.error || "Ação indisponível. Atualize os dados.");
    return res.body;
  }
  /** @param {object} a Estado de alquimia. @param {object} [state] Saldo observado ou projetado. @returns {boolean} Respeita nível, XP e reserva. */
  function canUpgrade(a, state = s) {
    return a?.enabled && a.level < a.maxLevel && a.xpReady && window.RiftPlan.canSpend(state, a.levelCost);
  }
  /** @param {object} a Alquimia confirmada. @param {Set<string>} [used] Insumos já projetados. @param {object} [state] Saldo da projeção.
   * @returns {object} Próxima ação, sem avançar o rodízio. */
  function nextStep(a, used, state = s) {
    const o = s.options;
    if (o.autoAlchemyLevel && canUpgrade(a, state)) return { upgrade: true };
    let plan = recipe(a, state);
    if (plan) {
      const qty = crafting.quantity(a, plan, state);
      plan = qty ? { ...plan, qty } : null;
    }
    const item =
      o.recycle &&
      allowRecycle(a) &&
      (o.continuousRecycle === true || Date.now() >= nextRecycle) &&
      s.lastCharacterSnapshot.items
        .filter((i) => !used?.has(i.id) && recyclable(i))
        .sort((x, y) => x.itemLevel - y.itemLevel)[0];

    return plan && (!item || creating) ? { plan } : { item };
  }
  /** @returns {Promise<void>} Alterna operações em lotes curtos e revalida cada retorno antes de continuar. */
  async function automate() {
    const o = s.options,
      epoch = s.characterEpoch,
      gen = presets.generation;
    if (
      busy ||
      running ||
      !s.lastCharacterSnapshot ||
      !(o?.recycle || o?.autoCraft || o?.autoAlchemyLevel) ||
      Date.now() < nextAlchemy
    )
      return;
    running = true;
    const active = () =>
      ctx.isEpochCurrent(epoch) && gen === presets.generation && o === s.options && s.lastCharacterSnapshot;
    const continuous = o.autoCraft || o.continuousRecycle;
    nextAlchemy = Date.now() + timing.labInterval;
    try {
      if (o.recycle || o.craftMode === 1) await prepare();
      if (!active()) return;
      const seq = s.snapshotSeq;
      const inventory = s.lastCharacterSnapshot;
      const key = JSON.stringify([
        o,
        inventory.cls,
        o.autoAlchemyLevel ? inventory.gold : null,
        inventory.fragments,
        o.autoCraft
          ? [
              inventory.capacity,
              inventory.chests,
              inventory.items?.map((i) => i.id),
              s.autoFuse,
              s.fuseSlotsEnabled,
              s.maxFuseRarity
            ]
          : null,
        inventory.items?.filter(recyclable).map((i) => i.id)
      ]);
      if (key === idleKey && Date.now() < reevaluateAt) {
        window.RiftStreamContentMain?.avoided?.("ALCHEMY");
        return;
      }
      idleKey = null;
      let a = await request("ALCHEMY");
      if (!active() || seq !== s.snapshotSeq) return;
      for (let i = 0; i < (continuous ? 10 : 1) && active(); i++) {
        window.RiftControl?.alchemy(a);
        if (a?.enabled !== true || window.RiftDecisions?.reached(s, "goalAlchemy", a.level)) return;
        const { plan, item, upgrade } = nextStep(a);
        const prev = s.snapshotSeq;
        let res;
        if (upgrade) {
          res = await request("LEVEL_EXECUTE", {}, undefined, a.levelCost);
          if (!(res?.state?.level > a.level)) return;
        } else if (plan) {
          pendingCraft = { lab: a, options: o };
          try {
            res = await request(
              "CRAFT_EXECUTE",
              { slot: plan.slot, rarity: plan.rarity, qty: plan.qty },
              undefined,
              0
            );
          } finally {
            pendingCraft = null;
          }
          if (
            !res?.state ||
            !Array.isArray(res.state.fragments) ||
            fragments(res.state, plan.rarity) !== fragments(a, plan.rarity) - a.fragNeed * plan.qty ||
            (plan.qty > 1 && res.craftedAll?.length !== plan.qty)
          )
            return;
          if (!active() || !res.character || s.lastCharacterSnapshot !== res.character) return;
          if (plan.available != null) {
            const demand = o.craftMode === 1;
            const amount = res.character.items.filter(
              (i) =>
                !i.equipped &&
                i.slot === plan.slot &&
                (demand
                  ? window.RiftStreamHelpersCore.normalizeFusionRarity(i.rarity, i.slot) === plan.rarity &&
                    availableForForge(i)
                  : i.rarity === plan.rarity)
            ).length;
            if (amount < plan.available + plan.qty) {
              if (demand) stalled.set(plan.slot + plan.rarity, amount);
              return;
            }
            stalled.delete(plan.slot + plan.rarity);
          }
          crafting.advance(plan.index + 1);
          creating = false;
        } else if (item) {
          nextRecycle = Date.now() + timing.labInterval;
          res = await request("RECYCLE_EXECUTE", { itemIds: [item.id] });
          if (!res?.state || !active() || s.lastCharacterSnapshot.items.some((x) => x.id === item.id)) return;
          creating = true;
        } else {
          if (i === 0) {
            idleKey = key;
            reevaluateAt = Date.now() + timing.recycle;
          }
          return;
        }
        if (!active() || s.snapshotSeq <= prev || !res.character || s.lastCharacterSnapshot !== res.character)
          return;
        a = res.state;
        window.RiftControl?.alchemy(a);
        if (continuous) nextAlchemy = Date.now() + 3000;
      }
    } finally {
      running = false;
    }
  }
  const protectedChest = () =>
    Object.entries(s.options || {}).some(([key, on]) => /^protectChest\d+$/.test(key) && on === true);
  let nextMove = 0,
    moving = false;
  /** @returns {object|null} Recalcula cada baú com os dados da fila. */
  function transfer() {
    return ready()
      ? window.RiftStock?.move?.(s, (i) => !blocked(i.id) && !ctx.isItemUnavailable(i.id))
      : null;
  }
  /** Executa um lote por passagem, após conferir as proteções. */
  async function organize() {
    if (!s.options?.sortChests || busy || moving || running || Date.now() < nextMove) return;
    const batch = transfer();
    if (!batch) return;
    moving = true;
    nextMove = Date.now() + 15000;
    try {
      await request("MOVE_EXECUTE", batch);
      const items = s.lastCharacterSnapshot?.items;
      if (!items || !batch.itemIds.every((id) => items.some((i) => i.id === id && i.chest === batch.chest))) {
        nextMove = Date.now() + 60000;
        window.RiftStreamContentState.polls?.request("CHARACTER");
        throw Error("Transferência sem confirmação. Aguardando nova leitura do inventário.");
      }
    } finally {
      moving = false;
    }
  }
  /** @param {string} type Comando. @param {object} extra Dados da operação. @returns {boolean} Revalidação na fila. */
  function validate(type, extra) {
    if (!s.lastCharacterSnapshot || extra.seq !== s.snapshotSeq) return false;
    const p = extra.payload;
    const find = (id) => s.lastCharacterSnapshot.items.find((i) => i.id === id);
    switch (type) {
      case "RIFTSTREAM_RECYCLE_EXECUTE":
        return s.options?.recycle && p.itemIds.length === 1 && recyclable(find(p.itemIds[0]));
      case "RIFTSTREAM_COMPARE":
        return !!find(extra.id);
      case "RIFTSTREAM_MOVE_EXECUTE":
        return moving && s.options?.sortChests === true && JSON.stringify(transfer()) === JSON.stringify(p);
      case "RIFTSTREAM_ORGANIZE_EXECUTE":
        return busy && !protectedChest() && ["level", "type", "rarity", "recent"].includes(p.by);
      case "RIFTSTREAM_CRAFT_EXECUTE": {
        if (!slots.includes(p.slot) || !tiers.includes(p.rarity)) return false;
        if (extra.manual) return busy && (p.qty ?? 1) === 1;
        if (!running || !pendingCraft || pendingCraft.options !== s.options) return false;
        const current = recipe(pendingCraft.lab);
        return (
          current?.slot === p.slot &&
          current.rarity === p.rarity &&
          crafting.quantity(pendingCraft.lab, current) === p.qty
        );
      }
      case "RIFTSTREAM_LEVEL_EXECUTE":
        return busy || s.options?.autoAlchemyLevel;
      default:
        return ["RIFTSTREAM_PRESETS", "RIFTSTREAM_ALCHEMY", "RIFTSTREAM_REFRESH"].includes(type);
    }
  }
  /** @param {object} msg Pedido do popup. @returns {Promise<object>} Modelo para exibição. */
  async function handle(msg) {
    if (s.sessionExpired) throw Error("Sessão expirada. Entre novamente no jogo e recarregue a aba.");
    if (s.observer) throw Error("Aba em observação. Escolha a aba principal em Debug.");
    if (!s.masterEnabled) throw Error("Ligue o bot pelo ícone da extensão.");
    if (msg.action === "odds") {
      if (s.switching || msg.epoch !== s.characterEpoch || !s.lastCharacterSnapshot)
        throw Error("Personagem alterado. Atualize o inventário.");
      const result = await window.RiftPlan.loadOdds(ctx, msg.epoch, true);
      if (!result || s.switching || msg.epoch !== s.characterEpoch)
        throw Error("Consulta interrompida. Use Atualizar.");
      return result;
    }
    if (!["refresh", "compare", "organize", "craft", "upgrade"].includes(msg.action))
      throw Error("Ação desconhecida.");
    if (busy || running || s.switching) throw Error("Aguarde a operação em curso.");
    busy = true;
    try {
      if (msg.action === "refresh") {
        const epoch = s.characterEpoch;
        const res = await ctx.postAndWait(
          "RIFTSTREAM_REFRESH",
          "RIFTSTREAM_REFRESH_RESULT",
          {},
          timing.workshop,
          epoch
        );
        if (!res.ok || !ctx.acceptSnapshot(res.body, epoch, res.seq, res.revision))
          throw Error("Abra Personagem e atualize novamente.");
        await prepare();
        const ch = s.lastCharacterSnapshot;
        const a = await request("ALCHEMY").catch(() => null);
        if (!ch || ch !== s.lastCharacterSnapshot || !ready())
          throw Error("Inventário mudou. Atualize novamente.");
        window.RiftControl?.publish();
        return {
          cls: ch.cls,
          transfer: transfer(),
          stock: window.RiftStock?.describe(s, ctx, reserves()),
          occupancy: window.RiftStock?.occupancy(s),
          cheap: s.options?.cheap === true,
          limits: Object.fromEntries(
            slots.map((slot) => [slot, window.RiftDecisions?.limit(s, "maxFuseRarity", slot)])
          ),

          simulation: window.RiftDecisions?.simulate(s, ctx, a),
          prefRevision: s.prefRevision,
          seq: s.snapshotSeq,
          epoch,
          metrics,
          gold: ch.gold,
          protected: presets.size,
          items: ch.items
            .filter((i) => slots.includes(i.slot) && !i.equipped)
            .map((i) => ({
              id: i.id,
              name: i.name,
              level: i.itemLevel,
              rarity: i.rarity,
              chest: i.chest ?? 0,
              protected: blocked(i.id) || !safeDonor(i),
              recycle: recyclable(i)
            })),
          alchemy: a && {
            level: a.level,
            xp: a.xp,
            need: a.xpNeed,
            cost: a.levelCost,
            enabled: a.enabled,
            craftable: tiers.filter((r) => canCraft(a, r)),
            upgrade: canUpgrade(a)
          }
        };
      }
      const fresh = () =>
        s.lastCharacterSnapshot && msg.epoch === s.characterEpoch && msg.seq === s.snapshotSeq;
      if (!fresh()) throw Error("Dados antigos. Atualize o painel.");
      if (msg.action === "compare") {
        const c = await request("COMPARE", {}, msg.id);
        return {
          text: "Força de combate " + c.power + " → " + c.newPower + " (Δ " + (c.newPower - c.power) + ")"
        };
      }
      if (msg.action === "organize" && protectedChest())
        throw Error("Organização geral indisponível enquanto houver um baú protegido.");
      if (msg.action === "organize")
        await request("ORGANIZE_EXECUTE", { by: msg.by }, undefined, undefined, true);
      else {
        const a = await request("ALCHEMY");
        if (!fresh()) throw Error("Inventário alterado.");
        if (msg.action === "craft" && slots.includes(msg.slot) && canCraft(a, msg.rarity))
          await request(
            "CRAFT_EXECUTE",
            { slot: msg.slot, rarity: msg.rarity, qty: 1 },
            undefined,
            undefined,
            true
          );
        else if (msg.action === "upgrade" && canUpgrade(a))
          await request("LEVEL_EXECUTE", {}, undefined, a.levelCost, true);
        else throw Error("Recursos insuficientes ou operação indisponível.");
      }
      return { text: "Operação concluída. Atualize para conferir o resultado." };
    } finally {
      busy = false;
    }
  }
  /** @param {object} pending Pedido anterior. @param {object} msg Resposta. Registra apenas agregados da aba. */
  function record(pending, msg) {
    if (!msg.ok || !pending.mutatingRequest) return;
    const snapshot = window.RiftStreamHelpersCore.extractInventorySnapshot(msg.body);
    if (!snapshot) return;
    const delta = snapshot.gold - s.lastCharacterSnapshot?.gold;
    if (Number.isFinite(delta)) metrics[delta < 0 ? "goldSpent" : "goldReceived"] += Math.abs(delta);
  }
  window.RiftWorkshop = {
    organize,
    ready,
    recyclable,
    prepare,
    blocked,
    reset,
    automate,
    validate,
    record,
    presetChange,
    protectedIds,
    recipe,
    nextStep,
    allowRecycle,
    canCraft
  };
  const runtime = (globalThis.browser || globalThis.chrome)?.runtime;
  runtime?.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== runtime.id || msg?.channel !== "workshop") return;
    if (msg.action === "ping") {
      reply({ ready: true, observer: !!s.observer, enabled: s.masterEnabled, expired: s.sessionExpired });
      return;
    }
    handle(msg).then(reply, (e) =>
      reply({
        error: e.message,
        retryRead:
          msg.action === "refresh" && /operação em curso|Inventário mudou|presets alterados/i.test(e.message)
      })
    );
    return true;
  });
})();
