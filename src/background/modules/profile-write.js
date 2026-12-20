/** @fileoverview Controle de alterações no escritor serial, inclusive edições do perfil ativo. */
import { stage, committedBook } from "../../shared/modules/profile-journal.js";
const same = (a, b) =>
  a === b ||
  !!(
    a &&
    b &&
    typeof a === "object" &&
    typeof b === "object" &&
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
  );
const portable = ({ settingsScale: _scale, debug: _debug, ...options }) => options;
/** @param {object} local Área local da extensão. @param {object} patch Gravação proposta.
 * @param {number} revision Revisão a publicar. @returns {Promise<object>} Gravação com índice ou erro antes da publicação. */
export async function prepareProfiles(local, patch, revision) {
  const { riftProfiles: projection, riftProfileJournal: journal } = await local.get({
    riftProfiles: null,
    riftProfileJournal: { entries: [] }
  });
  const { riftUnlockId, ...output } = patch;
  if (!patch.riftProfiles && !projection?.active) return output;
  const old = await committedBook(journal, projection);
  const before = old?.items ?? [];
  if (!before.length && !patch.riftProfiles?.items?.length) return output;
  const active = before.find((i) => i.name === old.active);
  if (active)
    active.settings = {
      ...active.settings,
      ...Object.fromEntries(
        Object.entries(await local.get(active.settings)).filter(([k]) => Object.hasOwn(active.settings, k))
      )
    };
  const book = globalThis.structuredClone(patch.riftProfiles ?? old);
  const after = book.items ?? [];
  const current = after.find((i) => i.name === book.active);
  if (current) {
    for (const k of Object.keys(portable(current.settings)))
      if (Object.hasOwn(patch, k)) current.settings[k] = patch[k];
  }
  const changes = [];
  for (const item of before) {
    if (!item.id) continue;
    const next = after.find((i) => i.id === item.id);
    if (next && item.scope) next.scope = item.scope;
    if (next && item.name !== next.name) next.scope = item.scope ?? item.name;
    const modified =
      !next ||
      next.name !== item.name ||
      next.cls !== item.cls ||
      !same(portable(item.settings), portable(next.settings));
    if (item.locked && (modified || (!next?.locked && riftUnlockId !== item.id)))
      throw Error("PROFILE_LOCKED");
    if (modified)
      changes.push({
        item,
        kind: !next
          ? "Exclusão"
          : next.name !== item.name
            ? "Renomeação"
            : item.cls !== next.cls
              ? "Vínculo"
              : patch.riftImportBackup
                ? "Importação"
                : patch.masterEnabled === false
                  ? "Restauração"
                  : "Edição"
      });
  }
  if (!patch.riftProfiles && !changes.length) return output;
  for (const item of after) {
    if (!item.id || item.scope) continue;
    const existing = before.find((i) => i.id === item.id || (!i.id && i.name === item.name));
    if (!existing) item.scope = "rift-profile-id:" + item.id;
  }
  output.riftProfiles = book;
  output.riftProfileJournal = await stage(journal, changes, book, revision);
  return output;
}
