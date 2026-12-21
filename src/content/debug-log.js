/** @fileoverview Registro transitório do modo DEBUG, isolado por documento do jogo. */
import { logText } from "../shared/modules/log-text.js";
(() => {
  const api = globalThis.browser || globalThis.chrome;
  const entries = [],
    ports = new Set();
  /** @param {object} event Mensagem para os painéis conectados a esta aba. */
  function notify(event) {
    for (const port of ports) {
      try {
        port.postMessage(event);
      } catch {
        ports.delete(port);
      }
    }
  }
  /** @param {string} source Origem fixa. @param {string} level Severidade.
   * @param {unknown[]} args Dados emitidos pelo logger da extensão. */
  function append(source, level, args) {
    if (!window.RiftStreamContentState.state.debug) return;
    try {
      const text = logText(args);
      if (!text) return;
      const entry = { at: Date.now(), source, level: level === "error" ? "error" : "info", text };
      entries.push(entry);
      if (entries.length > 300) entries.shift();
      notify({ entry });
    } catch {
      // Um argumento inesperado não deve interromper uma operação do bot.
    }
  }
  /** @param {object} msg Evento da página. Só admite os textos estáticos emitidos pelo hook. */
  function hook(msg) {
    if (
      ![
        "Autenticação capturada.",
        "HTTP 401, automação suspensa.",
        "Sincronização visual indisponível nesta versão do jogo.",
        "Leitura antiga da página ignorada.",
        "Leitura de snapshot:",
        "Leitura XHR:",
        "Page hook inicializado."
      ].includes(msg.text)
    )
      return;
    append("Hook", msg.level, [msg.text]);
  }
  /** @returns {object[]} Resumo por categoria. Nunca transmite texto livre no relatório. */
  function summary() {
    return entries.slice(-100).map(({ at, source, level, text }) => ({
      at,
      source: source === "Hook" ? "Hook" : "Bot",
      level,
      category: /HTTP 401|Autenticação/i.test(text)
        ? "Sessão"
        : /forja|fuse/i.test(text)
          ? "Forja"
          : /gem/i.test(text)
            ? "Gemas"
            : /miss/i.test(text)
              ? "Missões"
              : /duel/i.test(text)
                ? "Duelos"
                : /recarga|sincroniza|inventário|snapshot/i.test(text)
                  ? "Sincronização"
                  : "Execução"
    }));
  }
  window.RiftDebugLog = { append, hook, summary };
  api?.runtime?.onConnect?.addListener((port) => {
    if (port.name !== "rift-debug" || port.sender?.id !== api.runtime.id) return;
    ports.add(port);
    port.onDisconnect.addListener(() => ports.delete(port));
    port.onMessage.addListener((msg) => {
      if (msg?.action !== "clear") return;
      entries.length = 0;
      notify({ entries: [] });
    });
    port.postMessage({ entries: entries.slice() });
  });
})();
