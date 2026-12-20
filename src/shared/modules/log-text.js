/** @fileoverview O console, o hook e o painel recebem o mesmo texto sanitizado. */
const fields = ["target", "chance", "cost", "type", "status"];
/** @param {unknown} value Argumento do bot. @returns {string} Texto limitado, sem objetos de rede ou pilhas. */
function describe(value) {
  if (value && typeof value === "object") {
    if (Array.isArray(value))
      return value
        .slice(0, 16)
        .filter((k) => typeof k === "string")
        .join(", ");
    const record = /** @type {Record<string,unknown>} */ (value);
    if (typeof record.message === "string") return record.message;
    return fields
      .filter((k) => ["number", "boolean", "string"].includes(typeof record[k]))
      .map((k) => k + "=" + record[k])
      .join(" ");
  }
  return ["string", "boolean", "number"].includes(typeof value) ? String(value) : "";
}

/** @param {unknown[]} args Argumentos do log. @returns {string} Mensagem limitada sem credenciais ou endereços. */
export function logText(args) {
  try {
    return args
      .slice(0, 32)
      .map(describe)
      .filter(Boolean)
      .join(" ")
      .slice(0, 1500)
      .replace(/[\r\n\t]+/g, " ")
      .replace(/(?:https?|wss?):\/\/\S+/gi, "[URL]")
      .replace(
        /\b(?:authorization|bearer|cookie|secret|client[_-]?secret|session[_-]?id|id[_-]?token|(?:access|refresh)[_-]?token|token|password|senha|api[_-]?key)\b[\s"':=]+.*/gi,
        "[credencial omitida]"
      )
      .replace(/[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[credencial omitida]")
      .slice(0, 500);
  } catch {
    return "";
  }
}
