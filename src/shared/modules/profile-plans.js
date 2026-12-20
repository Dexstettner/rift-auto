/** @fileoverview Planos isolados de edição, comparação e mesclagem por UUID. */
/** @param {object} state Leitura local. @param {object} item Modelo recebido.
 * @returns {object} Destinos em conflito, sem usar a posição na lista. */
export function conflicts(state, item) {
  const byId = state.book.items.find((i) => i.id === item.id);
  const byName = state.book.items.find((i) => i.name.toLowerCase() === item.name.toLowerCase());
  const target = byId ?? byName;
  return {
    target,
    canReplace:
      !!target && !(byId && byName && byId !== byName) && !target.locked && target.name !== state.book.active
  };
}
/** @param {object} P Contrato de perfis. @param {object} live Estado confirmado.
 * @param {Array} selections Modelos e políticas escolhidas. @returns {object} Prévia sem alteração da execução. */
export function mergeModels(P, live, selections) {
  let next = P.identify(live);
  const used = new Set();
  for (const { item, mode } of selections) {
    if (mode === "skip") continue;
    const raw = P.single(item);
    if (mode === "copy") {
      next = P.appendModel(next, raw);
      continue;
    }
    const { target, canReplace } = conflicts(live, item);
    if (mode !== "replace" || !canReplace || used.has(target.id))
      throw Error("Destino indisponível ou repetido. Escolha copiar ou ignorar.");
    used.add(target.id);
    const current = next.book.items.find((i) => i.id === target.id);
    current.settings = {
      ...raw.settings,
      debug: live.settings.debug,
      settingsScale: live.settings.settingsScale
    };
  }
  P.validateBook(next.book);
  return next;
}
/** @param {object} P Contrato. @param {object} live Leitura inicial. @param {string} id Perfil.
 * @param {object} settings Rascunho. @returns {object} Prévia com cópia obrigatória para modelos em uso ou bloqueados. */
export function editPlan(P, live, id, settings) {
  const selected = live.book.items.find((i) => i.id === id);
  if (!selected) throw Error("O perfil foi removido.");
  const item = { ...selected, settings };
  return mergeModels(P, live, [
    { item, mode: selected.locked || selected.name === live.book.active ? "copy" : "replace" }
  ]);
}
