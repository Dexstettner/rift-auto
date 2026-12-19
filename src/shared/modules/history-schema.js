const DAY = 86400000;
const windows = {
  1: { step: 300000, count: 12, unit: "5 min", label: "1 h" },
  6: { step: 900000, count: 24, unit: "15 min", label: "6 h" },
  24: { step: 3600000, count: 24, unit: "1 h", label: "24 h" },
  168: { step: 21600000, count: 28, unit: "6 h", label: "7 dias" }
};
/** @param {string} op Código da operação. @returns {boolean} Usa roleta no hook do jogo. */
const rolls = (op) =>
  ["HIGH_FORGE", "TRIGGER_FUSE", "GEM_SUPREME_EXECUTE", "PRISMATIC", "UNSOCKET_ROLL"].includes(op);
const routes = globalThis.RiftRoutes.history;
const reasons = {
  missing: "Item não encontrado",
  gold: "Ouro insuficiente",
  validation: "Dados rejeitados pela API",
  timeout: "Tempo limite excedido",
  network: "Falha de conexão",
  unknown: "Resposta sem resultado reconhecível",
  400: "Requisição inválida",
  401: "Sessão expirada",
  403: "Acesso negado",
  404: "Recurso não encontrado",
  409: "Conflito de estado",
  422: "Operação rejeitada",
  429: "Limite de chamadas atingido"
};

export { DAY, windows, rolls, routes, reasons };
