/** @fileoverview Escritor único para preferências e transições de perfil. */
import { counter } from "../../shared/modules/bridge.js";
const keys = new Set([
  "autoFuse",
  "fuseSlotsEnabled",
  "maxFuseRarity",
  "useLuckScroll",
  "minScrollRarity",
  "allowAnyScrollEverywhere",
  "itemScrollMap",
  "gemScrollMap",
  "autoGemCombine",
  "autoSupremeGems",
  "autoPrismaticGems",
  "supremeGemsEnabled",
  "prismaticGemsEnabled",
  "useSupremeGemLuckScroll",
  "usePrismaticGemLuckScroll",
  "autoEnhance",
  "enhanceSlotsEnabled",
  "maxDonorRarity",
  "autoStatLevelUp",
  "statsEnabled",
  "debug",
  "settingsScale",
  "advanced",
  "duelClasses",
  "duelStrategy",
  "riftProfiles",
  "riftMigrationBackup",
  "riftImportBackup",
  "masterEnabled"
]);
/** @typedef {{patch: Record<string,unknown>,revision:number}} Change */
/** @typedef {{get:(defaults:{riftPrefRevision:number})=>Promise<{riftPrefRevision:number}>,set:(values:object)=>Promise<unknown>}} LocalStorageArea */
/** @param {LocalStorageArea} local Área local.
 * @returns {(change: Change)=>Promise<{ok:boolean, conflict?:boolean}>} Transação serial por instalação. */
export function createPreferenceWriter(local) {
  let queue = Promise.resolve();
  return ({ patch, revision }) => {
    const run = queue.then(async () => {
      if (
        !patch ||
        typeof patch !== "object" ||
        Array.isArray(patch) ||
        !Object.keys(patch).length ||
        Object.keys(patch).some((k) => !keys.has(k)) ||
        ("masterEnabled" in patch && patch.masterEnabled !== false) ||
        !counter(revision) ||
        revision >= Number.MAX_SAFE_INTEGER
      )
        return { ok: false };
      const current = await local.get({ riftPrefRevision: 0 });
      if (current.riftPrefRevision !== revision) return { ok: false, conflict: true };
      await local.set({ ...patch, riftPrefRevision: revision + 1 });
      return { ok: true };
    });
    queue = run.then(
      () => {},
      () => {}
    );
    return run;
  };
}
