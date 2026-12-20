/** @fileoverview Detecção local, sem solicitar permissões nem abrir seletores. */
/** @param {object} api API da extensão. @returns {object} Capacidades do contexto atual. */
export function capabilities(api) {
  const locks = typeof globalThis.navigator?.locks?.request === "function";
  const local =
    typeof api?.storage?.local?.get === "function" && typeof api?.storage?.local?.set === "function";
  const messaging = typeof api?.runtime?.sendMessage === "function";
  const session = typeof api?.storage?.session?.get === "function";
  const database = typeof globalThis.indexedDB?.open === "function";
  const picker = typeof globalThis.window?.showDirectoryPicker === "function";
  const digest = typeof globalThis.crypto?.subtle?.digest === "function";
  const deadlines = typeof globalThis.AbortSignal?.timeout === "function";
  const uuid = typeof globalThis.crypto?.randomUUID === "function";
  return {
    locks,
    local,
    messaging,
    session,
    database,
    picker,
    digest,
    deadlines,
    uuid,
    install: locks && database && picker && digest && deadlines
  };
}
/** @param {object} api API do navegador. @returns {string[]} Diagnóstico da página de configurações. */
export function describeCapabilities(api) {
  const c = capabilities(api);
  const missing = [
    [c.local, "armazenamento local"],
    [c.messaging, "mensagens internas"],
    [c.locks, "Web Locks"],
    [c.uuid, "identificadores de operação"]
  ]
    .filter(([ok]) => !ok)
    .map(([, label]) => label);
  const lines = [
    missing.length
      ? "Requisitos ausentes para automação · " + missing.join(", ")
      : "APIs essenciais disponíveis nas configurações. Confira a aba executora abaixo."
  ];
  if (!c.session)
    lines.push("Sem storage.session · relógio de sessão e proteção contra descarte indisponíveis.");
  if (!c.database) lines.push("Sem IndexedDB · histórico local indisponível.");
  if (!c.install)
    lines.push(
      "Atualização manual por ZIP · faltam " +
        [
          [c.picker, "seletor de pasta"],
          [c.database, "IndexedDB"],
          [c.locks, "Web Locks"],
          [c.digest, "Web Crypto"],
          [c.deadlines, "AbortSignal.timeout"]
        ]
          .filter(([ok]) => !ok)
          .map(([, label]) => label)
          .join(", ") +
        "."
    );
  return lines;
}
