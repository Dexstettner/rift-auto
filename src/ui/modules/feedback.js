/** @fileoverview Estados visuais comuns às leituras e ações do painel de configurações. */
/** @param {HTMLElement} node Região da mensagem.
 * @param {"loading"|"empty"|"success"|"warning"|"error"} state Estado observado pelo chamador.
 * @param {string} text Mensagem em texto simples. Uma mensagem vazia remove o estilo.
 */
export function feedback(node, state, text) {
  if (!node) return;
  const message = text || "";
  if (node.dataset) {
    if (message) node.dataset.feedback = state;
    else delete node.dataset.feedback;
  }
  if (node.textContent !== message) node.textContent = message;
}
/** @param {HTMLElement} node Região de dados. @param {boolean} value Leitura ou gravação em curso. */
export function busyState(node, value) {
  node?.setAttribute?.("aria-busy", String(value));
}
