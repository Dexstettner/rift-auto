/** @fileoverview Contrato da solicitação opcional de energia. O prazo é absoluto e limitado à sessão. */
export const durations = Object.freeze([30, 60, 120, 240, 480, 720, 1440]);
export const permission = { permissions: ["power"] };
/**
 * @typedef {object} PowerApi
 * @property {{request?:Function,contains?:Function}} [permissions] Consentimento opcional.
 * @property {{session?:{get?:Function,set?:Function}}} [storage] Prazo da sessão.
 * @property {{create?:Function,clear?:Function}} [alarms] Expiração da proteção.
 * @property {{getManifest?:()=>{optional_permissions?:string[]},getBrowserInfo?:Function}} [runtime] Ambiente.
 * @property {{requestKeepAwake?:(level:"system")=>void,releaseKeepAwake?:()=>void}} [power] Energia.
 */
/** @param {PowerApi} api API de extensão. @returns {boolean} Requisitos disponíveis antes do consentimento. */
export function canAsk(api) {
  return !!(
    api?.permissions?.request &&
    api.permissions.contains &&
    api.storage?.session?.get &&
    api.storage.session.set &&
    api.alarms?.create &&
    api.alarms.clear &&
    api.runtime?.getManifest?.().optional_permissions?.includes("power") &&
    (!api.runtime.getBrowserInfo || api.power?.requestKeepAwake)
  );
}
/** @param {PowerApi} api API após a concessão. @returns {boolean} A solicitação pode ser aplicada e liberada. */
export function canApply(api) {
  return (
    typeof api.power?.requestKeepAwake === "function" && typeof api.power?.releaseKeepAwake === "function"
  );
}
