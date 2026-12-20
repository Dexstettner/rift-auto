/** @fileoverview Contrato da solicitação opcional de energia. O prazo é absoluto e limitado à sessão. */
export const durations = Object.freeze([30, 60, 120, 240, 480, 720, 1440]);
export const permission = { permissions: ["power"] };
/** @param {object} api API de extensão. @returns {boolean} Requisitos disponíveis antes do consentimento. */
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
/** @param {object} api API após a concessão. @returns {boolean} A solicitação pode ser aplicada e liberada. */
export function canApply(api) {
  return (
    typeof api.power?.requestKeepAwake === "function" && typeof api.power?.releaseKeepAwake === "function"
  );
}
