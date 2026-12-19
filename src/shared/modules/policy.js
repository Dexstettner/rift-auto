/** @fileoverview Políticas sem estado compartilhadas entre os contextos da extensão. */
export const actions = Object.freeze({
  autoGemCombine: "Gemas básicas",
  autoSupremeGems: "Supremas",
  autoPrismaticGems: "Prismáticas",
  autoEnhance: "Aprimoramento",
  autoStatLevelUp: "Atributos",
  alchemy: "Alquimia",
  autoFuse: "Forja"
});
export const order = Object.freeze(Object.keys(actions));
export const flags = Object.freeze(order.filter((k) => k !== "alchemy"));
export const timing = Object.freeze({
  request: 10000,
  transport: 15000,
  workshop: 12000,
  character: 20000,
  missions: 600000,
  focus: 300,
  reservation: 30000,
  quiet: 60000,
  balance: 60000,
  recent: 30000,
  stale: 90000,
  watch: 15000,
  handoff: 20000,
  maxWait: 30000,
  retryCap: 300000,
  permit: 15000,
  labInterval: 30000,
  recycle: 90000,
  presetEdit: 30000,
  presetCache: 60000
});
export const block = Object.freeze({
  disabled: "DISABLED",
  session: "SESSION",
  observer: "OBSERVER",
  switching: "SWITCHING",
  snapshot: "NO_CHARACTER",
  goal: "GOAL_REACHED",
  losses: "LOSS_LIMIT",
  presets: "PRESETS_PENDING",
  candidate: "NO_CANDIDATE"
});
/** @param {{enabled:boolean,session:boolean,observer:boolean,switching:boolean,snapshot:boolean}} input Condições do ciclo.
 * @returns {string|null} Primeiro bloqueio comum. */
export function gate(input) {
  if (!input.session) return block.session;
  if (input.observer) return block.observer;
  if (input.switching) return block.switching;
  if (!input.enabled) return block.disabled;
  return input.snapshot ? null : block.snapshot;
}

export const rules = Object.freeze({
  chance: "chance",
  cost: "cost",
  contract: "contract",
  notice: "notice",
  invalidCost: "invalidCost"
});
