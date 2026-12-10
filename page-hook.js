/**
 * @fileoverview Script injetado no contexto MAIN da página para interceptar fetch/XHR, capturar token Authorization e executar chamadas autenticadas.
 * @module RiftStreamPageHook
 */
(() => {
  const scriptEl = document.currentScript;
  const TARGET_URL =
    scriptEl?.dataset.targetUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/character";
  const SWITCH_URL =
    scriptEl?.dataset.switchUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/character/switch";
  const FUSE_ENDPOINT =
    scriptEl?.dataset.fuseUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/items/fuse";
  const STAT_UPGRADE_BASE_URL =
    scriptEl?.dataset.statBaseUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/character/stats";
  const GEM_COMBINE_ALL_URL =
    scriptEl?.dataset.gemCombineAllUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/gems/combine-all";
  const GEM_SUPREME_URL =
    scriptEl?.dataset.gemSupremeUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/gems/supreme";
  const ENHANCE_PREVIEW_URL =
    scriptEl?.dataset.enhancePreviewUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/items/enhance/preview";
  const ENHANCE_EXECUTE_URL =
    scriptEl?.dataset.enhanceExecuteUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/items/enhance";
  const MISSIONS_URL =
    scriptEl?.dataset.missionsUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/missions";
  const MISSIONS_CLAIM_URL =
    scriptEl?.dataset.missionsClaimUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/missions/claim";

  let debug = scriptEl?.dataset.debug === "true";
  let currentEpoch = 0;
  let reloadTriggered = false;
  let capturedAuthHeader = null;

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
      const found = headers.find(
        ([k]) => typeof k === "string" && k.toLowerCase() === "authorization"
      );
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
    const auth =
      extractAuthFromHeaders(init?.headers) ||
      (typeof Request !== "undefined" && input instanceof Request
        ? extractAuthFromHeaders(input.headers)
        : null);
    if (auth && auth.trim()) {
      capturedAuthHeader = auth.trim();
      logDebug("Authorization capturado.");
    }
  }

  /**
   * Monta os cabeçalhos HTTP autenticados para as requisições disparadas pelo bot.
   * @param {boolean} [includeJsonContentType=false] Indica se deve incluir `Content-Type: application/json`.
   * @returns {Record<string, string>} Objeto de headers.
   */
  function buildAuthHeaders(includeJsonContentType = false) {
    const headers = {};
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

  /** Só considera 401 da API oficial da aplicação; 401 de terceiros não encerra a sessão. */
  function isRiftStreamApiUrl(value) {
    try {
      const url = new URL(value, window.location.href);
      return url.origin === new URL(TARGET_URL).origin && url.pathname.startsWith("/api/");
    } catch (_) {
      return false;
    }
  }

  /**
   * Notifica o content script sobre HTTP 401 e agenda reload da página para renovação de token.
   * @param {Object} [meta={}] Metadados da requisição que falhou.
   * @returns {boolean} Sempre retorna `true`.
   */
  function triggerReloadOn401(meta = {}) {
    if (reloadTriggered) return true;
    reloadTriggered = true;
    currentEpoch += 1;
    logDebug("HTTP 401 -> recarregando página:", meta);
    window.postMessage({ type: "RIFTSTREAM_UNAUTHORIZED_401", status: 401, ...meta }, "*");
    setTimeout(() => {
      try {
        window.location.reload();
      } catch (_) {}
    }, 25);
    return true;
  }

  /**
   * Verifica se a URL corresponde ao endpoint de troca de personagem (`/switch`).
   * @param {string} url URL da requisição.
   * @returns {boolean} Verdadeiro se for rota de switch.
   */
  function isSwitchUrl(url) {
    if (typeof url !== "string") return false;
    try {
      const candidate = new URL(url, window.location.href);
      const expected = new URL(SWITCH_URL);
      return candidate.origin === expected.origin && candidate.pathname === expected.pathname;
    } catch (_) { return false; }
  }

  /**
   * Verifica se a requisição é um GET no endpoint principal `/api/me/character`.
   * @param {string} url URL da requisição.
   * @param {string} method Método HTTP.
   * @returns {boolean} Verdadeiro se for GET de personagem.
   */
  function isCharacterGetUrl(url, method) {
    if (typeof url !== "string" || isSwitchUrl(url) || (method || "GET").toUpperCase() !== "GET") return false;
    try {
      const candidate = new URL(url, window.location.href);
      const expected = new URL(TARGET_URL);
      return candidate.origin === expected.origin && candidate.pathname === expected.pathname;
    } catch (_) { return false; }
  }

  /**
   * Verifica se a requisição é um GET na listagem de missões (`/api/missions`).
   * @param {string} url URL da requisição.
   * @param {string} method Método HTTP.
   * @returns {boolean} Verdadeiro se for GET de missões.
   */
  function isMissionsGetUrl(url, method) {
    if (typeof url !== "string" || (method || "GET").toUpperCase() !== "GET") return false;
    try {
      const candidate = new URL(url, window.location.href);
      const expected = new URL(MISSIONS_URL);
      return candidate.origin === expected.origin && candidate.pathname === expected.pathname;
    } catch (_) { return false; }
  }

  /**
   * Incrementa a época local e avisa o content script que uma troca de personagem começou.
   * @param {Object} [meta={}] Metadados do transporte.
   * @returns {number} Nova época iniciada.
   */
  function notifyCharacterSwitchStarted(meta = {}) {
    if (reloadTriggered) return currentEpoch;
    currentEpoch += 1;
    logDebug(`Switch iniciado (epoch=${currentEpoch}):`, meta);
    window.postMessage(
      { type: "RIFTSTREAM_CHARACTER_SWITCH_DETECTED", epoch: currentEpoch, ...meta },
      "*"
    );
    return currentEpoch;
  }

  /**
   * Envia o payload do personagem ao content script via `window.postMessage`.
   * @param {Object} data Dados do personagem.
   * @param {string} source Origem da captura (`fetch`, `xhr`, `switch`, `poll`).
   * @param {number} epoch Época associada ao payload.
   * @returns {void}
   */
  function emitCharacterPayload(data, source, epoch) {
    if (reloadTriggered) return;
    if (!data || typeof data !== "object") return;
    window.postMessage(
      { type: "RIFTSTREAM_CHARACTER_FETCHED", source, epoch, payload: data },
      "*"
    );
  }

  /**
   * Executa uma chamada `fetch` interna do hook tratando automaticamente 401 e parse JSON.
   * @param {string} url Endpoint de destino.
   * @param {RequestInit} init Opções da requisição.
   * @param {function(Response, unknown): void} onSuccess Callback de resposta HTTP recebida.
   * @param {function(unknown): void} [onError] Callback de erro de rede.
   * @returns {Promise<void>}
   */
  async function runHookFetch(url, init, onSuccess, onError) {
    if (reloadTriggered) return;
    try {
      const response = await originalFetch.call(window, url, init);
      if (Number(response.status) === 401 && isRiftStreamApiUrl(url)) {
        triggerReloadOn401({ url, status: 401 });
        return;
      }
      if (reloadTriggered) return;
      const rawText = await response.text();
      const parsedBody = parseJsonSafely(rawText);
      onSuccess(response, parsedBody);
    } catch (err) {
      if (reloadTriggered) return;
      if (onError) onError(err);
    }
  }

  const ALLOWED_BRIDGE_COMMANDS = new Set([
    "RIFTSTREAM_SET_DEBUG", "RIFTSTREAM_FORCE_RELOAD_401", "RIFTSTREAM_POLL_CHARACTER",
    "RIFTSTREAM_POLL_MISSIONS", "RIFTSTREAM_MISSIONS_FETCH", "RIFTSTREAM_TRIGGER_FUSE",
    "RIFTSTREAM_TRIGGER_STAT_UPGRADE", "RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW",
    "RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE", "RIFTSTREAM_GEM_SUPREME_EXECUTE",
    "RIFTSTREAM_ENHANCE_PREVIEW", "RIFTSTREAM_ENHANCE_EXECUTE", "RIFTSTREAM_MISSIONS_CLAIM"
  ]);

  function isValidBridgeMessage(msg) {
    if (!msg || typeof msg !== "object" || !ALLOWED_BRIDGE_COMMANDS.has(msg.type)) return false;
    if (msg.type === "RIFTSTREAM_SET_DEBUG" || msg.type === "RIFTSTREAM_FORCE_RELOAD_401" ||
        msg.type === "RIFTSTREAM_POLL_CHARACTER" || msg.type === "RIFTSTREAM_POLL_MISSIONS") return true;
    if (msg.epoch !== undefined && (!Number.isSafeInteger(msg.epoch) || msg.epoch < 0)) return false;
    if (msg.requestId !== undefined && (typeof msg.requestId !== "string" || msg.requestId.length > 100)) return false;
    if (msg.type === "RIFTSTREAM_TRIGGER_FUSE") {
      return msg.payload && Array.isArray(msg.payload.itemIds) && msg.payload.itemIds.length >= 2 &&
        msg.payload.itemIds.length <= 10 && msg.payload.itemIds.every(id => typeof id === "string" && id.length <= 128);
    }
    if (msg.payload !== undefined && (typeof msg.payload !== "object" || msg.payload === null || Array.isArray(msg.payload))) return false;
    return true;
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== window.location.origin || !isValidBridgeMessage(event.data)) return;
    const msg = event.data;

    if (msg.type === "RIFTSTREAM_SET_DEBUG") {
      debug = Boolean(msg.debug);
      return;
    }

    if (msg.type === "RIFTSTREAM_FORCE_RELOAD_401") {
      triggerReloadOn401({ source: "content" });
      return;
    }

    if (reloadTriggered) return;

    if (msg.type === "RIFTSTREAM_POLL_CHARACTER") {
      const pollEpoch = currentEpoch;
      runHookFetch(
        TARGET_URL,
        buildRequestInit("GET", false),
        (res, body) => {
          if (res.ok) {
            emitCharacterPayload(body, "poll", pollEpoch);
          } else {
            window.postMessage(
              { type: "RIFTSTREAM_CHARACTER_FETCH_ERROR", error: { status: res.status, body } },
              "*"
            );
          }
        },
        (err) => {
          window.postMessage(
            { type: "RIFTSTREAM_CHARACTER_FETCH_ERROR", error: String(err) },
            "*"
          );
        }
      );
      return;
    }

    if (msg.type === "RIFTSTREAM_POLL_MISSIONS" || msg.type === "RIFTSTREAM_MISSIONS_FETCH") {
      runHookFetch(
        MISSIONS_URL,
        buildRequestInit("GET", false),
        (res, body) => {
          if (msg.requestId) {
            window.postMessage(
              {
                type: "RIFTSTREAM_MISSIONS_FETCH_RESULT",
                requestId: msg.requestId,
                epoch: msg.epoch,
                status: res.status,
                ok: res.ok,
                body
              },
              "*"
            );
          } else {
            window.postMessage(
              res.ok
                ? { type: "RIFTSTREAM_MISSIONS_FETCHED", source: "poll", epoch: currentEpoch, payload: body }
                : { type: "RIFTSTREAM_MISSIONS_FETCH_RESULT", epoch: currentEpoch, status: res.status, ok: false, body },
              "*"
            );
          }
        },
        (err) => {
          if (msg.requestId) {
            window.postMessage(
              {
                type: "RIFTSTREAM_MISSIONS_FETCH_RESULT",
                requestId: msg.requestId,
                epoch: msg.epoch,
                status: 0,
                ok: false,
                body: null,
                error: String(err)
              },
              "*"
            );
          } else {
            window.postMessage({ type: "RIFTSTREAM_MISSIONS_FETCH_RESULT", epoch: currentEpoch, status: 0, ok: false, error: String(err) }, "*");
          }
        }
      );
      return;
    }

    if (msg.type === "RIFTSTREAM_TRIGGER_FUSE") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      runHookFetch(
        FUSE_ENDPOINT,
        buildRequestInit("POST", true, JSON.stringify(msg.payload || {})),
        (res, body) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_FUSE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              slot: msg.slot,
              rarity: msg.rarity,
              payload: msg.payload,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        },
        (err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_FUSE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              slot: msg.slot,
              rarity: msg.rarity,
              payload: msg.payload,
              status: 0,
              ok: false,
              body: null,
              error: err instanceof Error ? err.message : String(err)
            },
            "*"
          );
        }
      );
      return;
    }

    if (msg.type === "RIFTSTREAM_TRIGGER_STAT_UPGRADE") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      const endpoint = `${STAT_UPGRADE_BASE_URL}/${encodeURIComponent(msg.stat)}`;
      runHookFetch(
        endpoint,
        buildRequestInit("POST", true, JSON.stringify(msg.payload || {})),
        (res, body) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_STAT_UPGRADE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              payload: msg.payload,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        },
        (err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_STAT_UPGRADE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              payload: msg.payload,
              status: 0,
              ok: false,
              body: null,
              error: err instanceof Error ? err.message : String(err)
            },
            "*"
          );
        }
      );
      return;
    }

    if (msg.type === "RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      runHookFetch(
        GEM_COMBINE_ALL_URL,
        buildRequestInit("GET", false),
        (res, body) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        },
        (err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: 0,
              ok: false,
              body: null,
              error: err instanceof Error ? err.message : String(err)
            },
            "*"
          );
        }
      );
      return;
    }

    if (msg.type === "RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      runHookFetch(
        GEM_COMBINE_ALL_URL,
        buildRequestInit("POST", true, JSON.stringify({})),
        (res, body) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        },
        (err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: 0,
              ok: false,
              body: null,
              error: err instanceof Error ? err.message : String(err)
            },
            "*"
          );
        }
      );
      return;
    }

    if (msg.type === "RIFTSTREAM_GEM_SUPREME_EXECUTE") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      runHookFetch(
        GEM_SUPREME_URL,
        buildRequestInit("POST", true, JSON.stringify(msg.payload || {})),
        (res, body) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        },
        (err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: 0,
              ok: false,
              body: null,
              error: err instanceof Error ? err.message : String(err)
            },
            "*"
          );
        }
      );
      return;
    }

    if (msg.type === "RIFTSTREAM_ENHANCE_PREVIEW") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      runHookFetch(
        ENHANCE_PREVIEW_URL,
        buildRequestInit("POST", true, JSON.stringify(msg.payload || {})),
        (res, body) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_ENHANCE_PREVIEW_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        },
        (err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_ENHANCE_PREVIEW_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: 0,
              ok: false,
              body: null,
              error: err instanceof Error ? err.message : String(err)
            },
            "*"
          );
        }
      );
      return;
    }

    if (msg.type === "RIFTSTREAM_ENHANCE_EXECUTE") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      runHookFetch(
        ENHANCE_EXECUTE_URL,
        buildRequestInit("POST", true, JSON.stringify(msg.payload || {})),
        (res, body) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_ENHANCE_EXECUTE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        },
        (err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_ENHANCE_EXECUTE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: 0,
              ok: false,
              body: null,
              error: err instanceof Error ? err.message : String(err)
            },
            "*"
          );
        }
      );
      return;
    }

    if (msg.type === "RIFTSTREAM_MISSIONS_CLAIM") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      runHookFetch(
        MISSIONS_CLAIM_URL,
        buildRequestInit("POST", true, JSON.stringify(msg.payload || {})),
        (res, body) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_MISSIONS_CLAIM_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        },
        (err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_MISSIONS_CLAIM_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: 0,
              ok: false,
              body: null,
              error: err instanceof Error ? err.message : String(err)
            },
            "*"
          );
        }
      );
    }
  });

  window.fetch = async function (...args) {
    const [input, init] = args;
    maybeCaptureAuthHeader(input, init);

    const url =
      typeof input === "string"
        ? input
        : input && typeof input.url === "string"
          ? input.url
          : "";
    const method = init?.method || (input && input.method) || "GET";

    const isSwitch = isSwitchUrl(url);
    const switchEpoch = isSwitch
      ? notifyCharacterSwitchStarted({ transport: "fetch", method, url })
      : currentEpoch;

    const response = await originalFetch.apply(this, args);

    if (Number(response.status) === 401 && isRiftStreamApiUrl(url)) {
      triggerReloadOn401({ transport: "fetch", method, url, status: 401 });
      return response;
    }

    if (reloadTriggered) return response;

    try {
      if (isSwitch && response.ok) {
        const cloned = response.clone();
        const text = await cloned.text();
        emitCharacterPayload(parseJsonSafely(text), "switch", switchEpoch);
      } else if (isCharacterGetUrl(url, method) && response.ok) {
        const cloned = response.clone();
        const text = await cloned.text();
        emitCharacterPayload(parseJsonSafely(text), "fetch", currentEpoch);
      } else if (isMissionsGetUrl(url, method) && response.ok) {
        const cloned = response.clone();
        const text = await cloned.text();
        window.postMessage(
          {
            type: "RIFTSTREAM_MISSIONS_FETCHED",
            source: "fetch",
            url,
            epoch: currentEpoch,
            payload: parseJsonSafely(text)
          },
          "*"
        );
      }
    } catch (err) {
      logError("Erro ao ler resposta do fetch:", err);
    }

    return response;
  };

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__riftstreamMethod = method;
    this.__riftstreamUrl = typeof url === "string" ? url : String(url || "");
    return originalXhrOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.setRequestHeader = function (header, value) {
    if (typeof header === "string" && header.toLowerCase() === "authorization" && value) {
      capturedAuthHeader = String(value).trim();
    }
    return originalXhrSetRequestHeader.call(this, header, value);
  };

  XMLHttpRequest.prototype.send = function (body) {
    const url = this.__riftstreamUrl || "";
    const method = this.__riftstreamMethod || "GET";
    const isSwitch = isSwitchUrl(url);
    const switchEpoch = isSwitch
      ? notifyCharacterSwitchStarted({ transport: "xhr", method, url })
      : currentEpoch;

    this.addEventListener("load", function () {
      if (Number(this.status) === 401 && isRiftStreamApiUrl(url)) {
        triggerReloadOn401({ transport: "xhr", method, url, status: 401 });
        return;
      }
      if (reloadTriggered) return;

      if (this.status >= 200 && this.status < 300) {
        const data = parseJsonSafely(this.responseText);
        if (isSwitch) {
          emitCharacterPayload(data, "switch", switchEpoch);
        } else if (isCharacterGetUrl(url, method)) {
          emitCharacterPayload(data, "xhr", currentEpoch);
        } else if (isMissionsGetUrl(url, method)) {
          window.postMessage(
            {
              type: "RIFTSTREAM_MISSIONS_FETCHED",
              source: "xhr",
              url,
              epoch: currentEpoch,
              payload: data
            },
            "*"
          );
        }
      } else if (isCharacterGetUrl(url, method)) {
        window.postMessage(
          {
            type: "RIFTSTREAM_CHARACTER_FETCH_ERROR",
            source: "xhr",
            url,
            error: `HTTP ${this.status}`
          },
          "*"
        );
      }
    });

    this.addEventListener("error", function () {
      if (isCharacterGetUrl(url, method)) {
        window.postMessage(
          {
            type: "RIFTSTREAM_CHARACTER_FETCH_ERROR",
            source: "xhr",
            url,
            error: "XHR network error"
          },
          "*"
        );
      }
    });

    return originalXhrSend.call(this, body);
  };

  logDebug("Page hook inicializado. Alvo:", TARGET_URL, "| Missões:", MISSIONS_URL);
})();
