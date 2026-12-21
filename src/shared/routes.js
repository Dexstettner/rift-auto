/** @fileoverview Catálogo imutável de comandos, validações e rótulos do histórico. */
import { validCommand } from "./modules/bridge.js";
import { commands, history, character, missions } from "./modules/operations.js";
(() => {
  const origin = "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com";
  const gems = ["ruby", "sapphire", "topaz", "emerald", "amethyst"];
  /** @param {unknown} id Identificador. @returns {boolean} Valor textual dentro do limite. */
  function validId(id) {
    return typeof id === "string" && id.length > 0 && id.length <= 128;
  }

  /** @param {object} msg Comando recebido. @returns {object|null} Rota validada, sem aceitar URLs externas. */
  function resolve(msg) {
    if (typeof msg?.type !== "string") return null;
    const route = commands[msg.type];
    if (!route || !validCommand(msg)) return null;
    let path = route.path;
    const payload =
      route.op === "GEM_COMBINE_ALL_EXECUTE"
        ? { includeSupreme: false }
        : route.empty || route.method === "GET"
          ? undefined
          : (msg.payload ?? {});
    if (payload !== undefined) {
      const keys = {
        MISSIONS_CLAIM: ["period", "slot"],
        DUEL_FIGHT: ["opponentId"],
        TRIGGER_STAT_UPGRADE: ["amount"],
        TRIGGER_FUSE: ["itemIds", "scrollItemId"],
        ENHANCE_PREVIEW: ["targetId", "donorIds"],
        ENHANCE_EXECUTE: ["targetId", "donorIds"],
        RECYCLE_EXECUTE: ["itemIds"],
        ORGANIZE_EXECUTE: ["by"],
        CRAFT_EXECUTE: ["slot", "rarity", "qty"],
        MOVE_EXECUTE: ["itemIds", "chest"],
        GEM_COMBINE_ALL_EXECUTE: ["includeSupreme"],
        LOW_EXECUTE: ["type", "tier"],
        GEM_SUPREME_EXECUTE: ["type", "fromTier", "scrollItemId"]
      };
      if (
        typeof payload !== "object" ||
        Array.isArray(payload) ||
        !keys[route.op] ||
        Object.keys(payload).some((k) => !keys[route.op].includes(k))
      )
        return null;
      if (payload.scrollItemId != null && !validId(payload.scrollItemId)) return null;
    }
    switch (route.op) {
      case "MISSIONS_CLAIM":
        if (!["d", "w"].includes(payload.period) || !Number.isSafeInteger(payload.slot) || payload.slot < 0)
          return null;
        break;
      case "ENHANCE_PREVIEW":
      case "ENHANCE_EXECUTE": {
        const { targetId, donorIds } = payload;
        if (
          !validId(targetId) ||
          !Array.isArray(donorIds) ||
          donorIds.length < 1 ||
          donorIds.length > 30 ||
          !donorIds.every(validId) ||
          new Set([targetId, ...donorIds]).size !== donorIds.length + 1
        )
          return null;
        break;
      }
      case "DUEL_PREVIEW":
        if (typeof msg.id !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(msg.id))
          return null;
        path = path.replace("{id}", msg.id);
        break;
      case "MOVE_EXECUTE":
        if (
          !Number.isSafeInteger(payload.chest) ||
          payload.chest < 0 ||
          payload.chest >= 10 ||
          !Array.isArray(payload.itemIds) ||
          !payload.itemIds.length ||
          payload.itemIds.length > 50 ||
          !payload.itemIds.every(validId) ||
          new Set(payload.itemIds).size !== payload.itemIds.length
        )
          return null;
        break;
      case "DUEL_FIGHT":
        if (
          typeof payload.opponentId !== "string" ||
          !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(payload.opponentId) ||
          Object.keys(payload).length !== 1
        )
          return null;
        break;
      case "COMPARE":
        if (!validId(msg.id) || !/^[a-zA-Z0-9_-]+$/.test(msg.id)) return null;
        path = path.replace("{id}", encodeURIComponent(msg.id)) + "?simGems=true";
        break;
      case "TRIGGER_STAT_UPGRADE":
        if (![1, 10].includes(payload.amount) || !["str", "vit", "def", "agi", "luk"].includes(msg.stat))
          return null;
        path = path.replace("{atributo}", msg.stat);
        break;
      case "RECYCLE_EXECUTE":
        if (!Array.isArray(payload.itemIds) || payload.itemIds.length !== 1 || !validId(payload.itemIds[0]))
          return null;
        break;
      case "ORGANIZE_EXECUTE":
        if (!["level", "type", "recent", "rarity"].includes(payload.by)) return null;
        break;
      case "CRAFT_EXECUTE":
        if (
          payload.qty !== undefined &&
          (!Number.isSafeInteger(payload.qty) || payload.qty < 1 || payload.qty > 100)
        )
          return null;
        if (
          !["armor", "helmet", "weapon", "ring"].includes(payload.slot) ||
          ![0, 1, 2, 3, 4, 6, 7, 8].includes(payload.rarity)
        )
          return null;
        break;
      case "LOW_EXECUTE":
        if (![1, 2, 3].includes(payload.tier) || !gems.includes(payload.type)) return null;
        break;
      case "TRIGGER_FUSE": {
        const ids = payload.itemIds;
        if (
          !Array.isArray(ids) ||
          ids.length < 3 ||
          ids.length > 4 ||
          !ids.every(validId) ||
          new Set(ids).size !== ids.length
        )
          return null;
        break;
      }
      case "GEM_SUPREME_EXECUTE":
        if (![0, 5].includes(payload.fromTier) || !gems.includes(payload.type)) return null;
        break;
    }
    return { ...route, url: origin + path, payload };
  }

  /** @param {string} value Endereço observado. @returns {string|null} Caminho da API sem consulta ou fragmento. */
  function apiPath(value) {
    try {
      const url = new URL(value, window.location.href);
      return url.origin === origin && url.pathname.startsWith("/api/") ? url.pathname : null;
    } catch {
      return null;
    }
  }

  const paths = Object.freeze({
    character,
    missions,
    switch: character + "/switch",
    claim: commands.RIFTSTREAM_MISSIONS_CLAIM.path
  });
  Object.defineProperty(globalThis, "RiftRoutes", {
    value: Object.freeze({
      commands: Object.freeze(commands),
      history: Object.freeze(history),
      resolve,
      apiPath,
      paths
    })
  });
})();
