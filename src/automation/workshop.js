/** @fileoverview Alquimia, presets e inventário. Usa a mesma fila das automações. */
(() => {
  const { state: s, botCtx: ctx } = window.RiftStreamContentState;
  const { safeDonor } = window.RiftStreamHelpersCore;
  const slots = window.RiftStreamConstants.EQUIPMENT_SLOTS;
  const availableForForge = (i) =>
    !blocked(i.id) && !ctx.isItemUnavailable(i.id) && !window.RiftDecisions.reserved(s, i, "autoFuse");
  const stalled = new Map();
  const metrics = { goldSpent: 0, goldReceived: 0 };
  let pendingCraft,
    preparing,
    idleKey,
    reevaluateAt = 0;
  let protection = null,
    validUntil = 0,
    owner,
    generation = 0,
    busy = false,
    nextAlchemy = 0;
  /** @param {object} data Lista de presets. @returns {Set<string>} IDs a preservar. */
  function protectedIds(data) {
    if (!Array.isArray(data?.slots)) throw Error("Resposta de presets incompleta.");
    const result = new Set();
    for (const row of data.slots) {
      if (!Array.isArray(row.items) && row.saved !== false) throw Error("Preset incompleto.");
      for (const entry of row.items || []) {
        if (entry.item && !entry.item.id) throw Error("Item de preset sem ID.");
        if (entry.item) result.add(entry.item.id);
      }
    }
    return result;
  }
  /** Invalida dados ao alterar um preset ou trocar de personagem. */
  function reset() {
    generation++;
    stalled.clear();
    pendingCraft = null;
    preparing = null;
    idleKey = null;
    reevaluateAt = 0;
    protection = null;
    cursor = 0;
    creating = true;
    nextAlchemy = 0;
  }
  const editing = new Map();
  /** @param {object} change Escrita observada em qualquer aba do jogo. */
  function presetChange(change) {
    if (!change?.id) return;
    reset();
    if (change.pending) editing.set(change.id, change.at + 30000);
    else editing.delete(change.id);
  }
  /** @returns {boolean} Presets atuais disponíveis. */
  function ready() {
    return !!protection && owner === s.lastCharacterSnapshot?.cls && Date.now() < validUntil;
  }
  let previousSnapshot, previousOptions, previousPresets, held;
  /** @returns {Map} Reservas válidas somente para a fotografia, preferências e presets atuais. */
  function reserves() {
    if (
      previousSnapshot !== s.lastCharacterSnapshot ||
      previousOptions !== s.options ||
      previousPresets !== protection ||
      !held
    ) {
      held = window.RiftStock?.protections(s, protection || new Set()) ?? new Map();
      previousSnapshot = s.lastCharacterSnapshot;
      previousOptions = s.options;
      previousPresets = protection;
    }
    return held;
  }
  /** @param {string} id ID candidato. @returns {boolean} Bloqueio por preset ou falta de dados. */
  function blocked(id) {
    return !ready() || protection.has(id) || reserves().has(id) || !!window.RiftDiagnostics?.unsafe(id);
  }

  /** @param {string} action Chave fixa. @param {object} payload Corpo validado.
   * @param {boolean} [manual] Ação confirmada no painel.
   * @param {number} [price] Custo previsto do nível.
   * @param {string} id ID para rotas por equipamento. @returns {Promise<object>} Dados confirmados. */
  async function request(action, payload = {}, id, price, manual = false) {
    const epoch = s.characterEpoch;
    const type = "RIFTSTREAM_" + action;
    const res = await ctx.postAndWait(
      type,
      type + "_RESULT",
      { payload, id, seq: s.snapshotSeq, price, manual },
      12000,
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
  /** Carrega a proteção antes de qualquer consumo. @returns {Promise<void>} */
  async function prepare() {
    for (const [key, until] of editing) if (until <= Date.now()) editing.delete(key);
    if (editing.size) throw Error("Presets alterados. Aguardando confirmação.");
    if (ready() || preparing) {
      window.RiftStreamContentMain?.avoided?.("PRESETS");
      return preparing;
    }
    const task = loadPresets();
    preparing = task;
    try {
      await task;
    } finally {
      if (task === preparing) preparing = null;
    }
  }
  /** Confirma classe e geração antes de conceder autorização de consumo. */
  async function loadPresets() {
    protection = null;
    const before = generation,
      cls = s.lastCharacterSnapshot?.cls;
    const ids = protectedIds(await request("PRESETS"));
    if (before !== generation || cls !== s.lastCharacterSnapshot?.cls)
      throw Error("Personagem ou presets alterados.");
    protection = ids;
    owner = cls;
    validUntil = Date.now() + 60000;
  }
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
  const tiers = [0, 1, 2, 3, 4, 6, 7, 8];
  let cursor = 0,
    nextRecycle = 0,
    creating = true,
    running = false;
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
  /** @param {object} a Dados confirmados. @returns {object|null} Próxima combinação em rodízio. */
  function recipe(a) {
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
    return window.RiftStock.choose(s, plans, availableForForge, stalled);
  }
  /** @param {object} a Estado de alquimia. @returns {boolean} Respeita nível, XP e reserva. */
  function canUpgrade(a) {
    return a?.enabled && a.level < a.maxLevel && a.xpReady && window.RiftPlan.canSpend(s, a.levelCost);
  }
  /** @param {object} a Estado atual. @returns {boolean} Evita ampliar permissões de versões anteriores. */
  function allowRecycle(a) {
    return s.options?.continuousRecycle === true || (!a.xpReady && a.level < a.maxLevel);
  }
  /** @returns {Promise<void>} Alterna operações em lotes curtos e revalida cada retorno antes de continuar. */
  async function automate() {
    const o = s.options,
      epoch = s.characterEpoch,
      gen = generation;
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
      ctx.isEpochCurrent(epoch) && gen === generation && o === s.options && s.lastCharacterSnapshot;
    const continuous = o.autoCraft || o.continuousRecycle;
    nextAlchemy = Date.now() + 30000;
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
        const plan = recipe(a);
        const item =
          o.recycle &&
          allowRecycle(a) &&
          (o.continuousRecycle === true || Date.now() >= nextRecycle) &&
          s.lastCharacterSnapshot.items.filter(recyclable).sort((x, y) => x.itemLevel - y.itemLevel)[0];
        const prev = s.snapshotSeq;
        let res;
        if (o.autoAlchemyLevel && canUpgrade(a)) {
          res = await request("LEVEL_EXECUTE", {}, undefined, a.levelCost);
          if (!(res?.state?.level > a.level)) return;
        } else if (plan && (!item || creating)) {
          pendingCraft = { lab: a, options: o };
          try {
            res = await request("CRAFT_EXECUTE", { slot: plan.slot, rarity: plan.rarity }, undefined, 0);
          } finally {
            pendingCraft = null;
          }
          if (
            !res?.state ||
            !Array.isArray(res.state.fragments) ||
            fragments(res.state, plan.rarity) > fragments(a, plan.rarity) - a.fragNeed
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
            if (amount <= plan.available) {
              if (demand) stalled.set(plan.slot + plan.rarity, amount);
              return;
            }
            stalled.delete(plan.slot + plan.rarity);
          }
          cursor = plan.index + 1;
          creating = false;
        } else if (item) {
          nextRecycle = Date.now() + 30000;
          res = await request("RECYCLE_EXECUTE", { itemIds: [item.id] });
          if (!res?.state || !active() || s.lastCharacterSnapshot.items.some((x) => x.id === item.id)) return;
          creating = true;
        } else {
          if (i === 0) {
            idleKey = key;
            reevaluateAt = Date.now() + 90000;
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
      case "RIFTSTREAM_ORGANIZE_EXECUTE":
        return busy && ["level", "type", "rarity", "recent"].includes(p.by);
      case "RIFTSTREAM_CRAFT_EXECUTE": {
        if (!slots.includes(p.slot) || !tiers.includes(p.rarity)) return false;
        if (extra.manual) return busy;
        if (!running || !pendingCraft || pendingCraft.options !== s.options) return false;
        const current = recipe(pendingCraft.lab);
        return current?.slot === p.slot && current.rarity === p.rarity;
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
          12000,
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
          stock: window.RiftStock?.describe(s, ctx, reserves()),
          occupancy: window.RiftStock?.occupancy(s),
          cheap: s.options?.cheap === true,
          limits: Object.fromEntries(
            slots.map((slot) => [slot, window.RiftDecisions?.limit(s, "maxFuseRarity", slot)])
          ),

          simulation: window.RiftDecisions?.simulate(s, ctx, a),
          seq: s.snapshotSeq,
          epoch,
          metrics,
          gold: ch.gold,
          protected: protection.size,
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
      if (msg.action === "organize")
        await request("ORGANIZE_EXECUTE", { by: msg.by }, undefined, undefined, true);
      else {
        const a = await request("ALCHEMY");
        if (!fresh()) throw Error("Inventário alterado.");
        if (msg.action === "craft" && slots.includes(msg.slot) && canCraft(a, msg.rarity))
          await request("CRAFT_EXECUTE", { slot: msg.slot, rarity: msg.rarity }, undefined, undefined, true);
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
