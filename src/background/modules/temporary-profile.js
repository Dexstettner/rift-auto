/** @fileoverview A projeção temporária só autoriza gastos enquanto a chave da sessão estiver válida. */
/** @param {object} storage Áreas do navegador. @param {object} temp Projeção local.
 * @returns {Promise<boolean>} A instalação ainda está na sessão que ativou o modelo. */
export async function sessionValid(storage, temp) {
  return !!(
    temp?.key &&
    storage.session?.get &&
    (await storage.session.get("riftTemporaryKey")).riftTemporaryKey === temp.key
  );
}
/** @param {object} storage Áreas do navegador. @param {object} patch Solicitação da página.
 * @returns {Promise<object|null>} Alterações da projeção sem escrita no repositório de perfis. */
export async function temporaryPatch(storage, patch) {
  const { riftTemporary: temp } = await storage.local.get({ riftTemporary: null });
  const action = patch.riftSessionAction;
  if (!action && !temp) return null;
  if (!action && Object.keys(patch).every((k) => ["debug", "settingsScale"].includes(k))) return patch;
  if (action === "stop" && temp) return { ...temp.base, riftTemporary: null, masterEnabled: false };
  if (temp || action?.type !== "start" || !storage.session?.set) throw Error("SESSION_BUSY");
  const { riftProfiles, riftPendingWrite, masterEnabled } = await storage.local.get({
    riftProfiles: null,
    riftPendingWrite: null,
    masterEnabled: false
  });
  const item = riftProfiles?.items?.find((i) => i.id === action.id);
  if (!item || masterEnabled || riftPendingWrite) throw Error("SESSION_BUSY");
  const base = globalThis.structuredClone(action.base);
  delete base.debug;
  delete base.settingsScale;
  const settings = Object.fromEntries(
    Object.keys(base).map((k) => {
      if (!Object.hasOwn(item.settings, k) || ["masterEnabled", "riftProfiles", "riftTemporary"].includes(k))
        throw Error("SESSION_BUSY");
      return [k, item.settings[k]];
    })
  );
  if (Object.keys(settings).length !== Object.keys(item.settings).length - 2) throw Error("SESSION_BUSY");
  if (item.name === riftProfiles.active) Object.assign(settings, base);
  const key = globalThis.crypto.randomUUID();
  await storage.session.set({ riftTemporaryKey: key });
  return {
    ...settings,
    masterEnabled: false,
    riftTemporary: { key, id: item.id, name: item.name, scope: item.scope ?? item.name, base }
  };
}
/** @param {object} storage Áreas da extensão. @param {Function} write Escritor serial por revisão.
 * @returns {Promise<void>} Restaura uma sessão vencida mantendo o bot parado. */
export async function recoverTemporary(storage, write) {
  const { riftTemporary: temp, riftPrefRevision: revision } = await storage.local.get({
    riftTemporary: null,
    riftPrefRevision: 0
  });
  if (temp && !(await sessionValid(storage, temp))) {
    const result = await write({ patch: { riftSessionAction: "stop" }, revision });
    if (!result.ok) throw Error("Sessão alterada.");
  }
}
