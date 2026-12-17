/**
 * @fileoverview Script injetado no contexto MAIN da página para interceptar fetch/XHR, capturar token Authorization e executar chamadas autenticadas.
 * @module RiftStreamPageHook
 */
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

  const originalFetch = window.fetch;
  const originalXhrOpen = XMLHttpRequest.prototype.open;
  const originalXhrSend = XMLHttpRequest.prototype.send;
  const originalXhrSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;

  /**
   * Registra log informativo do hook quando debug está ativo.
   * @param {...unknown} args Argumentos do log.
   * @returns {void}
   */
  function logDebug(...args) {
    if (debug) console.log("[RiftStream Hook]", ...args);
  }

  /**
   * Registra log de erro do hook quando debug está ativo.
   * @param {...unknown} args Argumentos do erro.
   * @returns {void}
   */
  function logError(...args) {
    if (debug) console.error("[RiftStream Hook]", ...args);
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
      capturedAuthHeader = "Bearer " + auth.replace(/^Bearer\s+/i, "").trim();
      logDebug("Authorization capturado.");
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
   * @returns {Object} Metadados imutáveis da requisição.
   */
  function beginRequest(path, method, external = false) {
    const verb = method.toUpperCase();
    const isSwitch = path === paths.switch && verb !== "GET";
    const isCharacter = verb === "GET" && path === paths.character;
    const isMissions = verb === "GET" && path === paths.missions;
    const isClaim = path === paths.claim;
    const mutating =
      !!path &&
      !["GET", "HEAD", "OPTIONS"].includes(verb) &&
      (isClaim || /^\/api\/me\/(?:items|gems|character|alchemy|presets)(?:\/|$)/.test(path)) &&
      !path.endsWith("/preview");
    if (isSwitch) {
      currentEpoch++;
      switching++;
      window.postMessage(
        { type: "RIFTSTREAM_CHARACTER_SWITCH_DETECTED", epoch: currentEpoch },
        window.location.origin
      );
    }
    if (mutating) {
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

  /**
   * Classifica a chamada para o histórico, sem modificar o corpo enviado à API.
   * @param {object} msg Lote com raridade de entrada e previsão opcional de 0 a 1.
   * @param {object} result Resposta HTTP ou falha de transporte.
   * @returns {string} Categoria estatística. O histórico agrupa casos incertos em Outros.
   */
  function forgeOperation(msg, result) {
    const body = result.ok ? result.body : null;
    if (body?.success === false) return "HIGH_FORGE";
    for (const chance of [body?.chance, msg.estimatedChance]) {
      if (Number.isFinite(chance) && chance >= 0 && chance <= 1) return chance < 1 ? "HIGH_FORGE" : "FORGE";
    }
    if ([0, 1, 2].includes(msg.rarity)) return "FORGE";
    if ([3, 4, 5, 6, 7].includes(msg.rarity)) return "HIGH_FORGE";
    return "TRIGGER_FUSE";
  }

  /**
   * Executa somente endpoints conhecidos, com token já capturado da API oficial.
   * @param {Object} msg Comando.
   * @returns {Promise<void>}
   */
  async function dispatch(msg) {
    const route = resolve(msg);
    if (!route) return;
    const { url, method, resultType, payload, poll, op: operation } = route;
    const reply = (result) => {
      if (!poll)
        window.postMessage(
          { type: resultType, requestId: msg.requestId, epoch: msg.epoch, ...result },
          window.location.origin
        );
      else if (!result.ok)
        window.postMessage(
          {
            type:
              operation === "POLL_CHARACTER"
                ? "RIFTSTREAM_CHARACTER_FETCH_ERROR"
                : "RIFTSTREAM_MISSIONS_FETCH_RESULT",
            source: "poll",
            epoch: msg.epoch,
            requestId: msg.requestId,
            error: result.error,
            status: result.status,
            ok: false
          },
          window.location.origin
        );
    };
    if (
      sessionExpired ||
      switching ||
      writes ||
      (msg.epoch !== undefined && msg.epoch !== currentEpoch) ||
      !capturedAuthHeader ||
      (!poll && msg.snapshotRevision !== undefined && msg.snapshotRevision !== revision)
    ) {
      reply({
        status: 0,
        ok: false,
        aborted: true,
        error: "Sessão indisponível, troca ou operação em andamento."
      });
      return;
    }
    const req = beginRequest(route.path, method);
    if (poll) req.requestId = msg.requestId;
    const start = Date.now();
    const timing = operation === "POLL_CHARACTER" ? measurePoll(msg, start) : undefined;
    let logged = false;
    /** @param {object} result Resposta efetiva ou timeout. Registra uma vez por envio. */
    function report(result) {
      if (logged) return;
      logged = true;
      const body = result.body,
        text = String(body?.message ?? body?.title ?? "");
      let op = operation;
      if (op === "GEM_SUPREME_EXECUTE" && payload.fromTier === 5) op = "PRISMATIC";
      const forge = op === "TRIGGER_FUSE";
      if (forge) op = forgeOperation(msg, result);
      const roll = ["HIGH_FORGE", "GEM_SUPREME_EXECUTE", "PRISMATIC"].includes(op);
      const reason = result.timeout
        ? "timeout"
        : /item não encontrado|item not found/i.test(text)
          ? "missing"
          : /ouro insuficiente|insufficient gold/i.test(text)
            ? "gold"
            : body?.errors
              ? "validation"
              : "";
      const unknown =
        result.ok &&
        (reason !== "" ||
          ((forge || roll) && typeof body?.success !== "boolean" && !body?.result) ||
          (result.status !== 204 && body == null));
      window.postMessage(
        {
          type: "RIFTSTREAM_CALL_RECORDED",
          event: {
            op,
            ...timing,
            status: result.status,
            ms: Math.max(0, Date.now() - start),
            reason,
            unknown,
            lost: roll && body?.success === false,
            kept: forge && body?.itemsKept === true,
            chance: roll ? body?.chance : undefined,
            shield: forge && msg.protectedForge === true,
            materials: forge ? payload.itemIds?.length : undefined
          }
        },
        window.location.origin
      );
    }
    // Cancela apenas a consulta automática. Uma escrita pode já ter sido processada.
    const controller = poll && globalThis.AbortController ? new AbortController() : null;
    const timer = setTimeout(() => {
      report({ status: 0, timeout: true });
      controller?.abort();
    }, msg.timeoutMs || 15000);
    let result;
    try {
      const response = await originalFetch.call(window, url, {
        ...buildRequestInit(
          method,
          method === "POST" && payload !== undefined,
          method === "POST" ? JSON.stringify(payload) : undefined
        ),
        ...(controller ? { signal: controller.signal } : {})
      });
      const body = parseJsonSafely(await response.text());
      result = { status: response.status, ok: response.ok, body, seq: req.seq, revision: req.revision };
      if (response.status === 401 && req.epoch === currentEpoch) suspendSession();
    } catch (err) {
      result = { status: 0, ok: false, outcomeUnknown: req.mutating, error: String(err) };
    } finally {
      clearTimeout(timer);
      report(result || { status: 0 });
      endRequest(req);
    }
    if (!isFresh(req))
      result = {
        status: 0,
        ok: false,
        aborted: true,
        outcomeUnknown: req.mutating,
        error: "Resposta obsoleta."
      };
    if (poll && result.ok) observeResponse(req, result.body, "poll");
    else reply(result);
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== window.location.origin || !event.data) return;
    const msg = event.data;
    if (msg.type === "RIFTSTREAM_SET_DEBUG") {
      debug = Boolean(msg.debug);
      return;
    }
    void dispatch(msg);
  });

  window.fetch = async function (...args) {
    const [input, init] = args;
    const url = typeof input === "string" ? input : input?.url || String(input);
    const method = init?.method || input?.method || "GET";
    const path = apiPath(url);
    if (!path) return originalFetch.apply(this, args);
    maybeCaptureAuthHeader(input, init);
    const req = beginRequest(path, method, true);
    let response, body;
    try {
      response = await originalFetch.apply(this, args);
      if (response.status === 401 && req.epoch === currentEpoch) suspendSession();
      if (response.ok && (req.mutating || req.isCharacter || req.isMissions)) {
        try {
          body = parseJsonSafely(await response.clone().text());
        } catch (err) {
          logError("Leitura de snapshot:", err);
        }
      }
    } finally {
      endRequest(req);
    }
    if (response?.ok) observeResponse(req, body, "fetch");
    return response;
  };

  // Mantém os metadados fora das propriedades públicas do XHR da página.
  const xhrRequests = new WeakMap();
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    const result = originalXhrOpen.call(this, method, url, ...rest);
    const path = apiPath(url);
    if (path) xhrRequests.set(this, { method, path });
    else xhrRequests.delete(this);
    return result;
  };
  XMLHttpRequest.prototype.setRequestHeader = function (header, value) {
    if (!sessionExpired && xhrRequests.has(this) && String(header).toLowerCase() === "authorization" && value)
      capturedAuthHeader =
        "Bearer " +
        String(value)
          .replace(/^Bearer\s+/i, "")
          .trim();
    return originalXhrSetRequestHeader.call(this, header, value);
  };
  XMLHttpRequest.prototype.send = function (body) {
    const info = xhrRequests.get(this);
    if (!info) return originalXhrSend.call(this, body);
    const { path, method } = info;
    const req = beginRequest(path, method, true);
    const finish = () => {
      endRequest(req);
      if (this.status === 401 && req.epoch === currentEpoch) suspendSession();
      if (this.status < 200 || this.status >= 300) return;
      try {
        const data =
          this.responseType === "json"
            ? this.response
            : !this.responseType || this.responseType === "text"
              ? parseJsonSafely(this.responseText)
              : null;
        observeResponse(req, data, "xhr");
      } catch (err) {
        logError("Leitura XHR:", err);
      }
    };
    this.addEventListener("loadend", finish, { once: true });
    try {
      return originalXhrSend.call(this, body);
    } catch (err) {
      this.removeEventListener("loadend", finish);
      endRequest(req);
      throw err;
    }
  };
  logDebug("Page hook inicializado.");
})();
