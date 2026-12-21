/** @fileoverview Validação estrutural da ponte. A origem da página não autentica o emissor. */
/** @param {unknown} value Sequência recebida. @returns {value is number} Inteiro não negativo. */
export function counter(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
/** @param {Record<string,unknown>} msg Comando recebido. @returns {boolean} Correlação e prazos válidos. */
export function validCommand(msg) {
  const { requestId, epoch, timeoutMs, snapshotRevision, dispatchUntil } = msg;
  return (
    typeof requestId === "string" &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(requestId) &&
    counter(epoch) &&
    (timeoutMs === undefined || (counter(timeoutMs) && timeoutMs > 0 && timeoutMs <= 60000)) &&
    (snapshotRevision === undefined || counter(snapshotRevision)) &&
    (dispatchUntil === undefined || counter(dispatchUntil))
  );
}
/** @param {Record<string,unknown>} msg Resposta correlacionada. @returns {boolean} Status HTTP coerente ou erro local. */
export function validReply(msg) {
  const { status, ok, seq, revision } = msg;
  return (
    counter(status) &&
    (status === 0 || (status >= 100 && status <= 599)) &&
    ok === (status >= 200 && status < 300) &&
    (seq === undefined || counter(seq)) &&
    (revision === undefined || counter(revision)) &&
    !(ok && (msg.aborted || msg.outcomeUnknown))
  );
}
/** @param {Record<string,unknown>} data Plano de execução. @returns {Record<string,unknown>} Somente argumentos usados na página. */
export function pageFields(data) {
  const fields = [
    "id",
    "stat",
    "slot",
    "rarity",
    "cost",
    "price",
    "units",
    "protectedForge",
    "estimatedChance"
  ];
  const allowed = [
    "amount",
    "targetId",
    "donorIds",
    "itemIds",
    "scrollItemId",
    "type",
    "tier",
    "fromTier",
    "period",
    "slot",
    "by",
    "rarity",
    "qty",
    "chest",
    "opponentId"
  ];
  /** @param {object} source Dados internos. @param {string[]} names Chaves permitidas. @returns {Record<string,unknown>} Cópia filtrada. */
  function pick(source, names) {
    return Object.fromEntries(
      Object.entries(source).filter(
        ([key, value]) =>
          names.includes(key) &&
          (value === null ||
            ["string", "number", "boolean"].includes(typeof value) ||
            (Array.isArray(value) && value.every((i) => typeof i === "string")))
      )
    );
  }
  const selected = pick(data, fields);
  if (data.payload && typeof data.payload === "object") selected.payload = pick(data.payload, allowed);
  return selected;
}
