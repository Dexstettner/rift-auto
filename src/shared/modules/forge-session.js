/** @fileoverview Sequência de roletas por personagem e perfil na sessão do navegador. */
/** @param {object} book Modelos locais. @returns {string} Referência estável, compatível com metas anteriores. */
export function profileScope(book) {
  return book?.items?.find((i) => i.name === book.active)?.scope ?? book?.active ?? "";
}
/** @param {object} ch Personagem observado. @returns {string|null} Identificador fornecido pelo jogo. */
export function identity(ch) {
  for (const id of [ch?.characterId, ch?.id])
    if ((typeof id === "string" && id.trim() && id.length <= 128) || Number.isSafeInteger(id))
      return String(id);
  return null;
}
/** @param {object} s Estado local. @returns {string} Sem identificador estável, a classe compartilha a proteção. */
export function forgeScope(s) {
  const ch = s.lastCharacterSnapshot;
  const id = identity(ch) ?? (s.forgeIdentity?.cls === ch?.cls ? s.forgeIdentity?.id : null);
  return JSON.stringify([id ?? null, ch?.cls ?? "", s.temporary?.scope ?? profileScope(s.profileBook)]);
}
/** @param {object} s Estado local. @returns {number} Falhas consecutivas confirmadas. */
export function losses(s) {
  return s.forgeStreaks?.[forgeScope(s)] ?? 0;
}
