/** @fileoverview Alquimia, presets e inventário. Usa a mesma fila das automações. */
(() => {
  const { state: s, botCtx: ctx } = window.RiftStreamContentState;
  const { safeDonor } = window.RiftStreamHelpersCore;
  const slots = window.RiftStreamConstants.EQUIPMENT_SLOTS;
  const metrics = { goldSpent: 0, goldReceived: 0 };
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
    protection = null;
    nextAlchemy = 0;
  }
  /** @returns {boolean} Presets atuais disponíveis. */
  function ready() {
    return !!protection && owner === s.lastCharacterSnapshot?.cls && Date.now() < validUntil;
  }
  /** @param {string} id ID candidato. @returns {boolean} Bloqueio por preset ou falta de dados. */
  function blocked(id) {
    return !ready() || protection.has(id);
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
      ["LEVEL_EXECUTE", "RECYCLE_EXECUTE"].includes(action)
    )
      return null;
    if (!res.ok || !ctx.isEpochCurrent(epoch))
      throw Error(res.body?.message || res.error || "Ação indisponível. Atualize os dados.");
    return res.body;
  }
  /** Carrega a proteção antes de qualquer consumo. @returns {Promise<void>} */
  async function prepare() {
    if (ready()) return;
    const before = generation,
      cls = s.lastCharacterSnapshot?.cls;
    const ids = protectedIds(await request("PRESETS"));
    if (before !== generation || cls !== s.lastCharacterSnapshot?.cls)
      throw Error("Personagem ou presets alterados.");
    protection = ids;
    owner = cls;
    validUntil = Date.now() + 60000;
  }
  /** @param {object} item Item do inventário. @returns {boolean} Elegibilidade para reciclagem. */
  function recyclable(item) {
    return (
      safeDonor(item) &&
      !blocked(item.id) &&
      [0, 1, 2, 3, 4, 5, 6].includes(item.rarity) &&
      (item.rarity === 5 ? 3 : item.rarity) <= Math.min(6, s.options?.recycleMax || 0) &&
      s.options?.["recycle_" + item.slot] === true &&
      !ctx.isItemUnavailable(item.id)
    );
  }
  /** @param {object} a Estado da alquimia. @param {number} rarity Raridade. @returns {boolean} Fragmentos suficientes. */
  function canCraft(a, rarity) {
    return (
      a?.enabled &&
      Number.isInteger(rarity) &&
      rarity >= 0 &&
      rarity !== 5 &&
      rarity <= a.maxRarity &&
      a.fragNeed > 0 &&
      a.fragments.filter((f) => f.rarity === rarity).reduce((n, f) => n + f.count, 0) >= a.fragNeed
    );
  }
  /** @param {object} a Estado de alquimia. @returns {boolean} Respeita nível, XP e reserva. */
  function canUpgrade(a) {
    return a?.enabled && a.level < a.maxLevel && a.xpReady && window.RiftPlan.canSpend(s, a.levelCost);
  }
  /** @returns {Promise<void>} No máximo uma escrita automática a cada 30 segundos. */
  async function automate() {
    const o = s.options;
    if (busy || !s.lastCharacterSnapshot || !(o?.recycle || o?.autoAlchemyLevel) || Date.now() < nextAlchemy)
      return;
    nextAlchemy = Date.now() + 30000;
    const epoch = s.characterEpoch;
    if (o.recycle) await prepare();
    const a = await request("ALCHEMY");
    if (!ctx.isEpochCurrent(epoch) || !s.lastCharacterSnapshot || o !== s.options) return;
    window.RiftControl?.alchemy(a);
    if (!a.enabled) return;
    if (o.autoAlchemyLevel && canUpgrade(a)) await request("LEVEL_EXECUTE", {}, undefined, a.levelCost);
    else if (o.recycle && !a.xpReady && a.level < a.maxLevel) {
      const item = s.lastCharacterSnapshot.items
        .filter(recyclable)
        .sort((x, y) => x.itemLevel - y.itemLevel)[0];
      if (item) await request("RECYCLE_EXECUTE", { itemIds: [item.id] });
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
      case "RIFTSTREAM_CRAFT_EXECUTE":
        return busy && slots.includes(p.slot);
      case "RIFTSTREAM_LEVEL_EXECUTE":
        return busy || s.options?.autoAlchemyLevel;
      default:
        return ["RIFTSTREAM_PRESETS", "RIFTSTREAM_ALCHEMY", "RIFTSTREAM_REFRESH"].includes(type);
    }
  }
  /** @param {object} msg Pedido do popup. @returns {Promise<object>} Modelo para exibição. */
  async function handle(msg) {
    if (s.sessionExpired) throw Error("Sessão expirada. Entre novamente no jogo e recarregue a aba.");
    if (!s.masterEnabled) throw Error("Ligue o bot pelo ícone da extensão.");
    if (!["refresh", "compare", "organize", "craft", "upgrade"].includes(msg.action))
      throw Error("Ação desconhecida.");
    if (busy || s.switching) throw Error("Aguarde a operação em curso.");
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
        reset();
        await prepare();
        const ch = s.lastCharacterSnapshot;
        const a = await request("ALCHEMY").catch(() => null);
        if (!ch || ch !== s.lastCharacterSnapshot || !ready())
          throw Error("Inventário mudou. Atualize novamente.");
        window.RiftControl?.publish();
        return {
          cls: ch.cls,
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
            craftable: [0, 1, 2, 3, 4, 6, 7, 8].filter((r) => canCraft(a, r)),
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
        if (msg.action === "craft" && canCraft(a, msg.rarity))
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
    protectedIds,
    canCraft
  };
  const runtime = (globalThis.browser || globalThis.chrome)?.runtime;
  runtime?.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== runtime.id || msg?.channel !== "workshop") return;
    if (msg.action === "ping") {
      reply({ ready: true, enabled: s.masterEnabled, expired: s.sessionExpired });
      return;
    }
    handle(msg).then(reply, (e) => reply({ error: e.message }));
    return true;
  });
})();
