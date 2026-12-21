/** @fileoverview Contratos comuns ao hook e aos módulos isolados, sem dependência de globais. */
const character = "/api/me/character";
const missions = "/api/missions";
const combine = "/api/me/gems/combine-all";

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
  const write = category === "write";
  const claim = op === "MISSIONS_CLAIM",
    arena = op === "DUEL_FIGHT";
  commands["RIFTSTREAM_" + op] = Object.freeze({
    op,
    method,
    path,
    resultType,
    poll,
    empty,
    metric,
    write,
    inventory: write && !arena,
    budget: write && !claim && !arena && op !== "MOVE_EXECUTE",
    requiresProfile: write && !claim
  });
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
register("DUEL_PREVIEW", "Comparar adversário", "/api/duels/preview/{id}");
register("DUEL_FIGHT", "Desafiar oponente", "/api/duels/fight", "POST");
register("PRESETS", "Presets", "/api/me/presets");
register("COMPARE", "Comparar equipamento", "/api/me/items/{id}/compare");
register("ALCHEMY", "Consultar alquimia", "/api/me/alchemy");
register("RECYCLE_EXECUTE", "Reciclagem", "/api/me/alchemy/destroy", "POST");
register("LEVEL_EXECUTE", "Nível de alquimia", "/api/me/alchemy/upgrade", "POST", { empty: true });
register("CRAFT_EXECUTE", "Criação", "/api/me/alchemy/craft", "POST");
register("MOVE_EXECUTE", "Transferir entre baús", "/api/me/items/move-selected", "POST");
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
register("GEM_COMBINE_ALL_EXECUTE", "Gemas em lote", combine, "POST");
register("GEM_SUPREME_EXECUTE", "Gema Suprema", "/api/me/gems/supreme", "POST");
alias("PRISMATIC", "Gema Prismática", "GEM_SUPREME_EXECUTE");
register("ENHANCE_PREVIEW", "Prévia de aprimoramento", "/api/me/items/enhance/preview", "POST", {
  category: "read"
});
register("ENHANCE_EXECUTE", "Aprimoramento", "/api/me/items/enhance", "POST");
register("MISSIONS_CLAIM", "Resgatar missão", missions + "/claim", "POST");

Object.freeze(commands);
Object.freeze(history);
export { commands, history, character, missions };
