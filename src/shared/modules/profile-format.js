/** @fileoverview Formato portátil V2. A ativação local continua compatível com o executor por nome. */
const pattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const validUUID = (id) => typeof id === "string" && pattern.test(id);
/** @returns {string} Identificador de um novo perfil local. */
export function newId() {
  if (!globalThis.crypto?.randomUUID)
    throw Error("O navegador não permite gerar identificadores. Os perfis foram preservados.");
  return globalThis.crypto.randomUUID();
}
/** @param {object} rules Validadores compartilhados com o formato legado. @returns {object} Conversores sem escrita local. */
export function profileFormat({ check, shape, validate, validateBook, consistent, defaults }) {
  const { debug, settingsScale, ...fields } = defaults;
  const globalFields = { debug, settingsScale };
  const markers = (i) =>
    Object.fromEntries(["locked", "favorite"].filter((k) => Object.hasOwn(i, k)).map((k) => [k, i[k]]));
  const strip = (settings) => Object.fromEntries(Object.keys(fields).map((k) => [k, settings[k]]));
  /** @param {object} state Preferências efetivas. @returns {object} Cópia isolada e identificada. */
  function identify(state) {
    validate(state.settings);
    validateBook(state.book);
    consistent(state);
    const next = globalThis.structuredClone({ settings: state.settings, book: state.book });
    for (const item of next.book.items) item.id ??= newId();
    validateBook(next.book);
    return next;
  }
  /** @param {object} state Dados locais. @returns {object} Documento sem duplicar configurações ativas. */
  function exportV2(state) {
    const { settings, book } = identify(state);
    return {
      format: "rift-auto-preferences",
      schemaVersion: 2,
      appVersion: (globalThis.browser || globalThis.chrome)?.runtime?.getManifest?.().version ?? "5.2.0",
      exportedAt: new Date().toISOString(),
      global: { debug: settings.debug, settingsScale: settings.settingsScale },
      baseSettings: strip(book.base ?? settings),
      profiles: book.items.map((i) => ({
        id: i.id,
        name: i.name,
        settings: strip(i.settings),
        ...markers(i)
      })),
      bindings: book.items
        .filter((i) => i.cls)
        .map((i) => ({ profileId: i.id, value: i.cls, scope: "class" })),
      activeId: book.items.find((i) => i.name === book.active)?.id ?? null
    };
  }
  /** @param {object} raw Documento completo. @returns {object} Estado compatível com a troca de classe. */
  function decodeV2(raw) {
    shape(raw, {
      format: 1,
      schemaVersion: 1,
      appVersion: 1,
      exportedAt: 1,
      global: 1,
      baseSettings: 1,
      profiles: 1,
      bindings: 1,
      activeId: 1
    });
    check(
      raw.format === "rift-auto-preferences" &&
        raw.schemaVersion === 2 &&
        typeof raw.appVersion === "string" &&
        /^\d+\.\d+\.\d+$/.test(raw.appVersion) &&
        typeof raw.exportedAt === "string" &&
        Number.isFinite(Date.parse(raw.exportedAt)),
      "formato V2"
    );
    shape(raw.global, globalFields);
    check(
      Array.isArray(raw.profiles) &&
        raw.profiles.length <= 40 &&
        Array.isArray(raw.bindings) &&
        raw.bindings.length <= 3,
      "perfis e vínculos"
    );
    const expand = (data) => {
      shape(data, fields);
      return validate({ ...data, ...raw.global });
    };
    const base = expand(raw.baseSettings);
    const items = raw.profiles.map((p) => {
      shape(p, { id: 1, name: 1, settings: 1, ...markers(p) });
      check(validUUID(p.id), "UUID do perfil");
      return { id: p.id, name: p.name, cls: "", settings: expand(p.settings), ...markers(p) };
    });
    for (const b of raw.bindings) {
      shape(b, { profileId: 1, value: 1, scope: 1 });
      const item = items.find((i) => i.id === b.profileId);
      check(b.scope === "class" && item && !item.cls && b.value, "vínculo de classe");
      item.cls = b.value;
    }
    const current = items.find((i) => i.id === raw.activeId);
    check(raw.activeId === null || current?.cls, "perfil ativo");
    const book = { items, active: current?.name ?? "", base: current ? base : null };
    validateBook(book);
    return globalThis.structuredClone({ settings: current?.settings ?? base, book });
  }
  /** @param {object} item Modelo individual. @returns {object} Exportação sem vínculos, ID ou preferências globais. */
  function single(item) {
    validateBook({ items: [item], active: "", base: null });
    return globalThis.structuredClone({
      format: "rift-auto-profile",
      schemaVersion: 2,
      name: item.name,
      settings: strip(item.settings)
    });
  }
  /** @param {object} state Estado atual. @param {object} raw Modelo portátil. @returns {object} Prévia de inclusão sem sobrescrita. */
  function appendModel(state, raw) {
    shape(raw, { format: 1, schemaVersion: 1, name: 1, settings: 1 });
    check(raw.format === "rift-auto-profile" && raw.schemaVersion === 2, "formato do perfil");
    shape(raw.settings, fields);
    const next = identify(state);
    const { debug, settingsScale } = next.settings;
    const item = {
      name: raw.name,
      id: newId(),
      cls: "",
      settings: globalThis.structuredClone({ ...raw.settings, debug, settingsScale })
    };
    validateBook({ items: [item], active: "", base: null });
    let n = 1;
    while (next.book.items.some((i) => i.name.toLowerCase() === item.name.toLowerCase()))
      item.name = Array.from(raw.name).slice(0, 16).join("").trimEnd() + " (cópia " + n++ + ")";
    next.book.items.push(item);
    validateBook(next.book);
    return next;
  }
  /** @param {object} state Leitura anterior. @param {object} saved Revisão confirmada.
   * @returns {object} Prévia de recuperação, com vínculo atual ou manual para excluídos. */
  function restoreVersion(state, saved) {
    const next = identify(state);
    const item = globalThis.structuredClone(saved);
    const index = next.book.items.findIndex((i) => i.id === item.id);
    const current = next.book.items[index];
    if (current?.locked) throw Error("Desproteja o perfil antes de restaurar.");
    if (next.book.items.some((i) => i.id !== item.id && i.name.toLowerCase() === item.name.toLowerCase()))
      throw Error("Já existe outro perfil com o nome anterior. Renomeie-o antes de recuperar.");
    item.settings.debug = state.settings.debug;
    item.settings.settingsScale = state.settings.settingsScale;
    item.cls = current?.cls ?? "";
    if (current) {
      if (current.name === next.book.active) {
        next.book.active = item.name;
        next.settings = item.settings;
      }
      next.book.items[index] = item;
    } else {
      item.scope ??= item.name;
      next.book.items.push(item);
    }
    validateBook(next.book);
    return next;
  }
  return { identify, exportV2, decodeV2, single, appendModel, restoreVersion };
}
