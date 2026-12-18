/** @fileoverview Catálogo imutável de comandos, validações e rótulos do histórico. */
(() => {
  const origin = "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com";
  const character = "/api/me/character";
  const missions = "/api/missions";
  const combine = "/api/me/gems/combine-all";
  const gems = ["ruby", "sapphire", "topaz", "emerald", "amethyst"];
  const commands = Object.create(null);
  const history = {};

  /**
   * Registra a rota de execução e a representação sem identificadores usada no painel.
   * @param {string} op Nome do comando sem o prefixo RIFTSTREAM_.
   * @param {string} label Rótulo para estatísticas.
   * @param {string} path Caminho fixo ou modelo com identificador.
   * @param {"GET"|"POST"} [method] Método HTTP.
   * @param {object} [options] Categoria, nome estatístico e regras de consulta.
   */
  function register(op, label, path, method = "GET", options = {}) {
    const {
      category = method === "GET" ? "read" : "write",
      metric = op,
      poll = false,
      empty = false
    } = options;
    const resultType = poll ? null : "RIFTSTREAM_" + op.replace(/^TRIGGER_/, "") + "_RESULT";
    commands["RIFTSTREAM_" + op] = Object.freeze({ op, method, path, resultType, poll, empty, metric });
    history[metric] = Object.freeze([label, method + " " + path, category]);
  }

  /** @param {string} key Categoria alternativa. @param {string} label Rótulo. @param {string} source Operação original. */
  function alias(key, label, source) {
    const [, route, category] = history[source];
    history[key] = Object.freeze([label, route, category]);
  }

  register("REFRESH", "Atualizar personagem", character);
  register("POLL_CHARACTER", "Consulta de personagem", character, "GET", { poll: true });
  register("POLL_MISSIONS", "Consulta de missões", missions, "GET", { poll: true });
  register("DUELS", "Consultar duelos", "/api/duels");
  register("DUEL_FIGHT", "Desafiar oponente", "/api/duels/fight", "POST");
  register("PRESETS", "Presets", "/api/me/presets");
  register("COMPARE", "Comparar equipamento", "/api/me/items/{id}/compare");
  register("ALCHEMY", "Consultar alquimia", "/api/me/alchemy");
  register("RECYCLE_EXECUTE", "Reciclagem", "/api/me/alchemy/destroy", "POST");
  register("LEVEL_EXECUTE", "Nível de alquimia", "/api/me/alchemy/upgrade", "POST", { empty: true });
  register("CRAFT_EXECUTE", "Criação", "/api/me/alchemy/craft", "POST");
  register("ORGANIZE_EXECUTE", "Organizar baús", "/api/me/items/organize", "POST");
  register("WIKI", "Regras da forja", "/api/wiki");
  register("STREAKS", "Histórico de forja", "/api/me/items/fuse-streaks");
  register("LOW_EXECUTE", "Gemas individuais", "/api/me/gems/combine", "POST");
  register("MISSIONS_FETCH", "Listar missões", missions);
  register("TRIGGER_FUSE", "Forja", "/api/me/items/fuse", "POST", { metric: "FORGE" });
  alias("HIGH_FORGE", "Forja Superior", "FORGE");
  history.UNSOCKET = Object.freeze(["Retirada de gema", "POST /api/me/items/{id}/unsocket", "write"]);
  alias("UNSOCKET_ROLL", "Retirada de gema com roleta", "UNSOCKET");
  history.OTHER = Object.freeze(["Outros", "Rota não identificada", "other"]);
  register("TRIGGER_STAT_UPGRADE", "Atributos", character + "/stats/{atributo}", "POST");
  register("GEM_COMBINE_ALL_PREVIEW", "Prévia de gemas", combine);
  register("GEM_COMBINE_ALL_EXECUTE", "Gemas em lote", combine, "POST", { empty: true });
  register("GEM_SUPREME_EXECUTE", "Gema Suprema", "/api/me/gems/supreme", "POST");
  alias("PRISMATIC", "Gema Prismática", "GEM_SUPREME_EXECUTE");
  register("ENHANCE_PREVIEW", "Prévia de aprimoramento", "/api/me/items/enhance/preview", "POST", {
    category: "read"
  });
  register("ENHANCE_EXECUTE", "Aprimoramento", "/api/me/items/enhance", "POST");
  register("MISSIONS_CLAIM", "Resgatar missão", missions + "/claim", "POST");

  /** @param {unknown} id Identificador. @returns {boolean} Valor textual dentro do limite. */
  function validId(id) {
    return typeof id === "string" && id.length > 0 && id.length <= 128;
  }

  /** @param {object} msg Comando recebido. @returns {object|null} Rota validada, sem aceitar URLs externas. */
  function resolve(msg) {
    if (typeof msg?.type !== "string") return null;
    const route = commands[msg.type];
    if (!route || (!route.poll && (!validId(msg.requestId) || !Number.isSafeInteger(msg.epoch)))) return null;
    let path = route.path;
    const payload = route.empty || route.method === "GET" ? undefined : (msg.payload ?? {});
    switch (route.op) {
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
        if (!["str", "vit", "def", "agi", "luk"].includes(msg.stat)) return null;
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
