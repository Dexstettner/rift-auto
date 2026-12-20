import { logText } from "../shared/modules/log-text.js";
/**
 * @fileoverview Script injetado no contexto MAIN da página para interceptar fetch/XHR, capturar token Authorization e executar chamadas autenticadas.
 * @module RiftStreamPageHook
 */
import { createViewSync } from "./modules/view-sync.js";
import { createCommunication } from "./modules/communication.js";
import { installInterception } from "./modules/interception.js";
(() => {
  const { resolve, apiPath, paths } = globalThis.RiftRoutes;
  let debug = false;
  let currentEpoch = 0;
  let sessionExpired = false;
  let capturedAuthHeader = null;
  let switching = 0;
  let writes = 0;
  let revision = 0;
  let sequence = 0;
  let lastPoll;
  /** Mede inícios de consultas na mesma página, execução e personagem.
   * @param {object} msg Metadados do agendador.
   * @param {number} start Instante de envio em ms.
   * @returns {object} Medições locais sem identificadores persistentes.
   */
  function measurePoll(msg, start) {
    const previous = lastPoll;
    lastPoll = { epoch: currentEpoch, run: msg.run, start };
    const same = previous && previous.epoch === currentEpoch && previous.run === msg.run;
    return {
      gapMs: same ? start - previous.start : undefined,
      delayMs: msg.delayMs,
      visibility: document.hidden ? "hidden" : document.hasFocus?.() ? "focused" : "blurred"
    };
  }

  /** @param {string} path Caminho da API. @param {string} method Método original.
   * @returns {Function} Finaliza a amostra sem transmitir URLs, IDs ou corpos. */
  function measureNative(path, method) {
    const start = Date.now(),
      verb = method.toUpperCase(),
      visibility = globalThis.document?.hidden
        ? "hidden"
        : globalThis.document?.hasFocus?.()
          ? "focused"
          : "blurred";
    const command = Object.values(globalThis.RiftRoutes.commands).find(
      (c) => c.method === verb && c.path === path
    );
    const op = command?.op === "REFRESH" ? "POLL_CHARACTER" : (command?.metric ?? "OTHER");
    const preset = verb !== "GET" && /^\/api\/me\/presets(?:\/|$)/.test(path);
    const key = preset ? String(sequence) : "";
    const notify = (pending) =>
      window.postMessage({ type: "RIFTSTREAM_PRESETS_CHANGED", key, pending }, window.location.origin);
    if (preset) notify(true);
    return (status) => {
      if (preset) notify(false);
      window.postMessage(
        {
          type: "RIFTSTREAM_SAMPLE",
          event: { op, status, source: "game", visibility, ms: Math.max(0, Date.now() - start) }
        },
        window.location.origin
      );
    };
  }
  const originalFetch = window.fetch;
  /**
   * Registra log informativo do hook quando debug está ativo.
   * @param {...unknown} args Argumentos do log.
   * @returns {void}
   */
  function logDebug(...args) {
    if (debug) {
      console.log("[RiftStream Hook]", logText(args));
      window.postMessage(
        { type: "RIFTSTREAM_DEBUG_LOG", level: "info", text: logText([args[0]]) },
        window.location.origin
      );
    }
  }

  /**
   * Registra log de erro do hook quando debug está ativo.
   * @param {...unknown} args Argumentos do erro.
   * @returns {void}
   */
  function logError(...args) {
    if (debug) {
      console.error("[RiftStream Hook]", logText(args));
      window.postMessage(
        { type: "RIFTSTREAM_DEBUG_LOG", level: "error", text: logText([args[0]]) },
        window.location.origin
      );
    }
  }

  /**
   * Extrai o valor do cabeçalho `Authorization` de um objeto Headers, array de pares ou objeto literal.
   * @param {Headers|Array<[string, string]>|Record<string, string>|null|undefined} headers Cabeçalhos da requisição.
   * @returns {string|null} Valor do cabeçalho Authorization ou `null`.
   */
  function extractAuthFromHeaders(headers) {
    if (!headers) return null;
    if (typeof headers.get === "function") {
      return headers.get("Authorization") || headers.get("authorization") || null;
    }
    if (Array.isArray(headers)) {
      const found = headers.find(([k]) => typeof k === "string" && k.toLowerCase() === "authorization");
      return found ? found[1] : null;
    }
    if (typeof headers === "object") {
      for (const [k, v] of Object.entries(headers)) {
        if (k.toLowerCase() === "authorization" && typeof v === "string") {
          return v;
        }
      }
    }
    return null;
  }

  /**
   * Captura e armazena em memória o cabeçalho `Authorization` enviado pela aplicação original.
   * @param {RequestInfo|URL} input Recurso passado ao `fetch`.
   * @param {RequestInit} [init] Opções passadas ao `fetch`.
   * @returns {void}
   */
  function maybeCaptureAuthHeader(input, init) {
    if (sessionExpired) return;
    const auth =
      extractAuthFromHeaders(init?.headers) ||
      (typeof Request !== "undefined" && input instanceof Request
        ? extractAuthFromHeaders(input.headers)
        : null);
    if (auth && auth.trim()) {
      if (!capturedAuthHeader) window.postMessage({ type: "RIFTSTREAM_AUTH_READY" }, window.location.origin);
      capturedAuthHeader = "Bearer " + auth.replace(/^Bearer\s+/i, "").trim();
      logDebug("Autenticação capturada.");
    }
  }

  /**
   * Monta os cabeçalhos HTTP autenticados para as requisições disparadas pelo bot.
   * @param {boolean} [includeJsonContentType=false] Indica se deve incluir `Content-Type: application/json`.
   * @returns {Record<string, string>} Objeto de headers.
   */
  function buildAuthHeaders(includeJsonContentType = false) {
    const headers = {
      Accept: "application/json"
    };

    if (includeJsonContentType) {
      headers["Content-Type"] = "application/json";
    }
    if (capturedAuthHeader) {
      headers["Authorization"] = capturedAuthHeader;
    }

    return headers;
  }

  /**
   * Constrói o objeto `RequestInit` padronizado para evitar falhas de CORS e enviar o Bearer token capturado.
   * @param {string} method Método HTTP (`GET`, `POST`).
   * @param {boolean} [includeJsonContentType=false] Inclui Content-Type JSON quando verdadeiro.
   * @param {string|undefined} [body=undefined] Corpo serializado da requisição.
   * @returns {RequestInit} Configuração pronta para `originalFetch`.
   */
  function buildRequestInit(method, includeJsonContentType = false, body = undefined) {
    const init = {
      method,
      headers: buildAuthHeaders(includeJsonContentType),
      referrerPolicy: "strict-origin-when-cross-origin",
      credentials: capturedAuthHeader ? "same-origin" : "include"
    };
    if (body !== undefined) {
      init.body = body;
    }
    return init;
  }

  /**
   * Faz o parse seguro de uma string JSON, retornando o texto bruto caso falhe.
   * @param {string} text Texto da resposta HTTP.
   * @returns {unknown} Objeto parseado, texto ou `null`.
   */
  function parseJsonSafely(text) {
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  /** Suspende a sessão uma única vez quando a API oficial responde 401. */
  function suspendSession() {
    if (sessionExpired) return;
    sessionExpired = true;
    capturedAuthHeader = null;
    view.clear();
    currentEpoch += 1;
    logDebug("HTTP 401, automação suspensa.");
    window.postMessage({ type: "RIFTSTREAM_UNAUTHORIZED_401", status: 401 }, window.location.origin);
  }

  /**
   * Registra a época e a revisão ANTES da requisição; snapshots atrasados não
   * podem substituir o inventário de outro personagem ou anterior a uma mutação.
   * @param {string} path Caminho da API sem parâmetros.
   * @param {string} method Método HTTP.
   * @param {boolean} [external=false] Chamada feita pela página.
   * @param {boolean} [inventory] Efeito do comando interno no inventário.
   * @returns {Object} Metadados imutáveis da requisição.
   */
  function beginRequest(path, method, external = false, inventory = undefined) {
    const verb = method.toUpperCase();
    const isSwitch = path === paths.switch && verb !== "GET";
    const isCharacter = verb === "GET" && path === paths.character;
    const isMissions = verb === "GET" && path === paths.missions;
    const isClaim = path === paths.claim;
    const mutating =
      inventory ??
      (!!path &&
        !["GET", "HEAD", "OPTIONS"].includes(verb) &&
        (isClaim || /^\/api\/me\/(?:items|gems|character|alchemy|presets)(?:\/|$)/.test(path)) &&
        !path.endsWith("/preview"));
    if (isSwitch) {
      currentEpoch++;
      switching++;
      window.postMessage(
        { type: "RIFTSTREAM_CHARACTER_SWITCH_DETECTED", epoch: currentEpoch },
        window.location.origin
      );
    }
    if (mutating) {
      view.clear();
      writes++;
      revision++;
      if (external && !isSwitch)
        window.postMessage(
          { type: "RIFTSTREAM_INVENTORY_INVALIDATED", epoch: currentEpoch },
          window.location.origin
        );
    }
    return {
      epoch: currentEpoch,
      revision,
      seq: ++sequence,
      isSwitch,
      mutating,
      isCharacter,
      isMissions,
      isClaim,
      alchemy: path?.startsWith("/api/me/alchemy/"),
      readable: !switching && !writes
    };
  }

  /**
   * Finaliza a contabilidade de requisições inclusive em erro de transporte.
   * @param {Object} req Metadados de beginRequest.
   * @returns {void}
   */
  function endRequest(req) {
    if (req.mutating) writes--;
    if (req.isSwitch && --switching === 0) {
      window.postMessage(
        { type: "RIFTSTREAM_CHARACTER_SWITCH_FINISHED", epoch: currentEpoch },
        window.location.origin
      );
    }
  }

  /**
   * Valida se um resultado representa a época e revisão vigentes.
   * @param {Object} req Metadados de beginRequest.
   * @returns {boolean}
   */
  function isFresh(req) {
    return (
      !sessionExpired &&
      !switching &&
      !writes &&
      req.epoch === currentEpoch &&
      req.revision === revision &&
      (req.mutating || req.readable)
    );
  }

  const session = {
    get epoch() {
      return currentEpoch;
    },
    get switching() {
      return switching;
    },
    get writes() {
      return writes;
    },
    get revision() {
      return revision;
    },
    get sessionExpired() {
      return sessionExpired;
    },
    get authorization() {
      return capturedAuthHeader;
    },
    set authorization(value) {
      capturedAuthHeader = value;
    }
  };
  const view = createViewSync({ isFresh, logDebug, session });
  const { syncView, trackNativeView } = view;
  const { dispatch } = createCommunication({
    session,
    resolve,
    beginRequest,
    measurePoll,
    originalFetch,
    buildRequestInit,
    parseJsonSafely,
    suspendSession,
    endRequest,
    isFresh,
    syncView,
    observeResponse
  });
  /**
   * Publica snapshots observados sem atribuir a época na chegada.
   * @param {Object} req Metadados capturados no início.
   * @param {unknown} body Resposta JSON.
   * @param {string} source Transporte.
   * @returns {void}
   */
  function observeResponse(req, body, source) {
    if (!isFresh(req)) return;
    if (
      req.isCharacter ||
      req.isSwitch ||
      (req.mutating && (Array.isArray(body?.items) || Array.isArray(body?.character?.items)))
    ) {
      window.postMessage(
        {
          type: "RIFTSTREAM_CHARACTER_FETCHED",
          source,
          requestId: req.requestId,
          epoch: req.epoch,
          seq: req.seq,
          revision: req.revision,
          payload: body
        },
        window.location.origin
      );
    } else if (req.isMissions || (req.mutating && req.isClaim && body?.missions)) {
      window.postMessage(
        {
          type: "RIFTSTREAM_MISSIONS_FETCHED",
          source,
          requestId: req.requestId,
          epoch: req.epoch,
          seq: req.seq,
          revision: req.revision,
          payload: body
        },
        window.location.origin
      );
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== window.location.origin || !event.data) return;
    const msg = event.data;
    if (msg.type === "RIFTSTREAM_SET_DEBUG") {
      if (typeof msg.debug !== "boolean") return;
      debug = msg.debug;
      if (capturedAuthHeader) window.postMessage({ type: "RIFTSTREAM_AUTH_READY" }, window.location.origin);
      return;
    }
    void dispatch(msg);
  });

  installInterception({
    session,
    parseJsonSafely,
    apiPath,
    originalFetch,
    maybeCaptureAuthHeader,
    beginRequest,
    measureNative,
    suspendSession,
    logError,
    endRequest,
    trackNativeView,
    observeResponse
  });
  logDebug("Page hook inicializado.");
})();
