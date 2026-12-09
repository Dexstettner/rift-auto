(() => {
  const scriptEl = document.currentScript;
  const TARGET_URL =
    scriptEl?.dataset.targetUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/character";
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

  const originalFetch = window.fetch;
  const originalXhrOpen = XMLHttpRequest.prototype.open;
  const originalXhrSend = XMLHttpRequest.prototype.send;
  const originalXhrSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;

  let capturedAuthHeader = null;

  function logDebug(...args) {
    if (debug) console.log("[RiftStream Hook]", ...args);
  }

  function logError(...args) {
    if (debug) console.error("[RiftStream Hook]", ...args);
  }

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

  function maybeCaptureAuthHeader(input, init) {
    const auth =
      extractAuthFromHeaders(init?.headers) ||
      (typeof Request !== "undefined" && input instanceof Request
        ? extractAuthFromHeaders(input.headers)
        : null);
    if (auth && auth.trim()) {
      capturedAuthHeader = auth.trim();
    }
  }

  function getRequestUrl(input) {
    if (typeof input === "string") return input;
    if (input && typeof input.url === "string") return input.url;
    return "";
  }

  function isCharacterGet(url, method) {
    const upperMethod = (method || "GET").toUpperCase();
    return upperMethod === "GET" && url.includes("/api/me/character");
  }

  function isMissionsGet(url, method) {
    const upperMethod = (method || "GET").toUpperCase();
    return (
      upperMethod === "GET" &&
      url.includes("/api/missions") &&
      !url.includes("/api/missions/claim")
    );
  }

  function parseJsonSafely(text) {
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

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

  async function executeFuseRequest({ slot, rarity, payload, source = "autoFuse" }) {
    logDebug(`Disparando POST /api/me/items/fuse (${source}) para ${slot} (${rarity}):`, payload);

    try {
      const response = await originalFetch.call(
        window,
        FUSE_ENDPOINT,
        buildRequestInit("POST", true, JSON.stringify(payload))
      );

      const rawText = await response.text();
      const parsedBody = parseJsonSafely(rawText);

      window.postMessage(
        {
          type: "RIFTSTREAM_FUSE_RESULT",
          slot,
          rarity,
          payload,
          status: response.status,
          ok: response.ok,
          body: parsedBody
        },
        "*"
      );
    } catch (err) {
      logError(`Erro de rede ao executar POST /api/me/items/fuse (${source}):`, err);
      window.postMessage(
        {
          type: "RIFTSTREAM_FUSE_RESULT",
          slot,
          rarity,
          payload,
          status: 0,
          ok: false,
          body: null,
          error: err instanceof Error ? err.message : String(err)
        },
        "*"
      );
    }
  }

  async function executeStatUpgradeRequest({ requestId, stat, payload }) {
    const endpoint = `${STAT_UPGRADE_BASE_URL}/${encodeURIComponent(stat)}`;
    logDebug(`Disparando POST ${endpoint}:`, payload);

    try {
      const response = await originalFetch.call(
        window,
        endpoint,
        buildRequestInit("POST", true, JSON.stringify(payload))
      );

      const rawText = await response.text();
      const parsedBody = parseJsonSafely(rawText);

      window.postMessage(
        {
          type: "RIFTSTREAM_STAT_UPGRADE_RESULT",
          requestId,
          stat,
          payload,
          status: response.status,
          ok: response.ok,
          body: parsedBody
        },
        "*"
      );
    } catch (err) {
      logError(`Erro de rede ao executar POST ${endpoint}:`, err);
      window.postMessage(
        {
          type: "RIFTSTREAM_STAT_UPGRADE_RESULT",
          requestId,
          stat,
          payload,
          status: 0,
          ok: false,
          body: null,
          error: err instanceof Error ? err.message : String(err)
        },
        "*"
      );
    }
  }

  async function executeGemCombineAllPreview({ requestId }) {
    logDebug(`Disparando GET ${GEM_COMBINE_ALL_URL}`);
    try {
      const response = await originalFetch.call(
        window,
        GEM_COMBINE_ALL_URL,
        buildRequestInit("GET", false)
      );

      const rawText = await response.text();
      const parsedBody = parseJsonSafely(rawText);

      window.postMessage(
        {
          type: "RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW_RESULT",
          requestId,
          status: response.status,
          ok: response.ok,
          body: parsedBody
        },
        "*"
      );
    } catch (err) {
      logError(`Erro de rede ao executar GET ${GEM_COMBINE_ALL_URL}:`, err);
      window.postMessage(
        {
          type: "RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW_RESULT",
          requestId,
          status: 0,
          ok: false,
          body: null,
          error: err instanceof Error ? err.message : String(err)
        },
        "*"
      );
    }
  }

  async function executeGemCombineAllExecute({ requestId }) {
    logDebug(`Disparando POST ${GEM_COMBINE_ALL_URL}`);
    try {
      const response = await originalFetch.call(
        window,
        GEM_COMBINE_ALL_URL,
        buildRequestInit("POST", true, JSON.stringify({}))
      );

      const rawText = await response.text();
      const parsedBody = parseJsonSafely(rawText);

      window.postMessage(
        {
          type: "RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE_RESULT",
          requestId,
          status: response.status,
          ok: response.ok,
          body: parsedBody
        },
        "*"
      );
    } catch (err) {
      logError(`Erro de rede ao executar POST ${GEM_COMBINE_ALL_URL}:`, err);
      window.postMessage(
        {
          type: "RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE_RESULT",
          requestId,
          status: 0,
          ok: false,
          body: null,
          error: err instanceof Error ? err.message : String(err)
        },
        "*"
      );
    }
  }

  async function executeGemSupremeRequest({ requestId, payload }) {
    logDebug(`Disparando POST ${GEM_SUPREME_URL}:`, payload);
    try {
      const response = await originalFetch.call(
        window,
        GEM_SUPREME_URL,
        buildRequestInit("POST", true, JSON.stringify(payload))
      );

      const rawText = await response.text();
      const parsedBody = parseJsonSafely(rawText);

      window.postMessage(
        {
          type: "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT",
          requestId,
          payload,
          status: response.status,
          ok: response.ok,
          body: parsedBody
        },
        "*"
      );
    } catch (err) {
      logError(`Erro de rede ao executar POST ${GEM_SUPREME_URL}:`, err);
      window.postMessage(
        {
          type: "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT",
          requestId,
          payload,
          status: 0,
          ok: false,
          body: null,
          error: err instanceof Error ? err.message : String(err)
        },
        "*"
      );
    }
  }

  async function executeEnhancePreviewRequest({ requestId, payload }) {
    logDebug(`Disparando POST ${ENHANCE_PREVIEW_URL}:`, payload);
    try {
      const response = await originalFetch.call(
        window,
        ENHANCE_PREVIEW_URL,
        buildRequestInit("POST", true, JSON.stringify(payload))
      );

      const rawText = await response.text();
      const parsedBody = parseJsonSafely(rawText);

      window.postMessage(
        {
          type: "RIFTSTREAM_ENHANCE_PREVIEW_RESULT",
          requestId,
          payload,
          status: response.status,
          ok: response.ok,
          body: parsedBody
        },
        "*"
      );
    } catch (err) {
      logError(`Erro de rede ao executar POST ${ENHANCE_PREVIEW_URL}:`, err);
      window.postMessage(
        {
          type: "RIFTSTREAM_ENHANCE_PREVIEW_RESULT",
          requestId,
          payload,
          status: 0,
          ok: false,
          body: null,
          error: err instanceof Error ? err.message : String(err)
        },
        "*"
      );
    }
  }

  async function executeEnhanceExecuteRequest({ requestId, payload }) {
    logDebug(`Disparando POST ${ENHANCE_EXECUTE_URL}:`, payload);
    try {
      const response = await originalFetch.call(
        window,
        ENHANCE_EXECUTE_URL,
        buildRequestInit("POST", true, JSON.stringify(payload))
      );

      const rawText = await response.text();
      const parsedBody = parseJsonSafely(rawText);

      window.postMessage(
        {
          type: "RIFTSTREAM_ENHANCE_EXECUTE_RESULT",
          requestId,
          payload,
          status: response.status,
          ok: response.ok,
          body: parsedBody
        },
        "*"
      );
    } catch (err) {
      logError(`Erro de rede ao executar POST ${ENHANCE_EXECUTE_URL}:`, err);
      window.postMessage(
        {
          type: "RIFTSTREAM_ENHANCE_EXECUTE_RESULT",
          requestId,
          payload,
          status: 0,
          ok: false,
          body: null,
          error: err instanceof Error ? err.message : String(err)
        },
        "*"
      );
    }
  }

  async function executeMissionsFetchRequest({ requestId }) {
    logDebug(`Disparando GET ${MISSIONS_URL}`);
    try {
      const response = await originalFetch.call(
        window,
        MISSIONS_URL,
        buildRequestInit("GET", false)
      );

      const rawText = await response.text();
      const parsedBody = parseJsonSafely(rawText);

      window.postMessage(
        {
          type: "RIFTSTREAM_MISSIONS_FETCH_RESULT",
          requestId,
          status: response.status,
          ok: response.ok,
          body: parsedBody
        },
        "*"
      );
    } catch (err) {
      logError(`Erro de rede ao executar GET ${MISSIONS_URL}:`, err);
      window.postMessage(
        {
          type: "RIFTSTREAM_MISSIONS_FETCH_RESULT",
          requestId,
          status: 0,
          ok: false,
          body: null,
          error: err instanceof Error ? err.message : String(err)
        },
        "*"
      );
    }
  }

  async function executeMissionsClaimRequest({ requestId, payload }) {
    logDebug(`Disparando POST ${MISSIONS_CLAIM_URL}:`, payload);
    try {
      const response = await originalFetch.call(
        window,
        MISSIONS_CLAIM_URL,
        buildRequestInit("POST", true, JSON.stringify(payload))
      );

      const rawText = await response.text();
      const parsedBody = parseJsonSafely(rawText);

      window.postMessage(
        {
          type: "RIFTSTREAM_MISSIONS_CLAIM_RESULT",
          requestId,
          payload,
          status: response.status,
          ok: response.ok,
          body: parsedBody
        },
        "*"
      );
    } catch (err) {
      logError(`Erro de rede ao executar POST ${MISSIONS_CLAIM_URL}:`, err);
      window.postMessage(
        {
          type: "RIFTSTREAM_MISSIONS_CLAIM_RESULT",
          requestId,
          payload,
          status: 0,
          ok: false,
          body: null,
          error: err instanceof Error ? err.message : String(err)
        },
        "*"
      );
    }
  }

  async function pollCharacterInBackground() {
    if (!capturedAuthHeader) {
      logDebug("Poll ignorado: nenhuma requisição autenticada da API foi detectada nesta página ainda.");
      return;
    }

    logDebug(`Executando poll em segundo plano em GET ${TARGET_URL}`);
    try {
      const response = await originalFetch.call(
        window,
        TARGET_URL,
        buildRequestInit("GET", false)
      );

      const rawText = await response.text();
      const parsedBody = parseJsonSafely(rawText);

      if (!response.ok) {
        logError(`Poll GET /api/me/character falhou (HTTP ${response.status}):`, parsedBody);
        return;
      }

      window.postMessage(
        {
          type: "RIFTSTREAM_CHARACTER_FETCHED",
          source: "background-poll",
          url: TARGET_URL,
          payload: parsedBody
        },
        "*"
      );
    } catch (err) {
      logError("Erro de rede no poll em segundo plano de GET /api/me/character:", err);
    }
  }

  async function pollMissionsInBackground() {
    if (!capturedAuthHeader) {
      logDebug("Poll ignorado: nenhuma requisição autenticada da API foi detectada nesta página ainda.");
      return;
    }

    logDebug(`Executando poll em segundo plano (10m) em GET ${MISSIONS_URL}`);
    try {
      const response = await originalFetch.call(
        window,
        MISSIONS_URL,
        buildRequestInit("GET", false)
      );

      const rawText = await response.text();
      const parsedBody = parseJsonSafely(rawText);

      if (!response.ok) {
        logError(`Poll GET /api/missions falhou (HTTP ${response.status}):`, parsedBody);
        return;
      }

      window.postMessage(
        {
          type: "RIFTSTREAM_MISSIONS_FETCHED",
          source: "background-poll-10m",
          url: MISSIONS_URL,
          payload: parsedBody
        },
        "*"
      );
    } catch (err) {
      logError("Erro de rede no poll em segundo plano (10m) de GET /api/missions:", err);
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg) return;

    if (msg.type === "RIFTSTREAM_SET_DEBUG") {
      debug = Boolean(msg.debug);
      logDebug(`DEBUG atualizado no page-hook para: ${debug}`);
      return;
    }

    if (msg.type === "RIFTSTREAM_POLL_CHARACTER") {
      pollCharacterInBackground();
      return;
    }

    if (msg.type === "RIFTSTREAM_POLL_MISSIONS") {
      pollMissionsInBackground();
      return;
    }

    if (msg.type === "RIFTSTREAM_TRIGGER_FUSE") {
      executeFuseRequest({
        slot: msg.slot,
        rarity: msg.rarity,
        payload: msg.payload,
        source: "autoFuse"
      });
      return;
    }

    if (msg.type === "RIFTSTREAM_TRIGGER_STAT_UPGRADE") {
      executeStatUpgradeRequest({
        requestId: msg.requestId,
        stat: msg.stat,
        payload: msg.payload
      });
      return;
    }

    if (msg.type === "RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW") {
      executeGemCombineAllPreview({ requestId: msg.requestId });
      return;
    }

    if (msg.type === "RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE") {
      executeGemCombineAllExecute({ requestId: msg.requestId });
      return;
    }

    if (msg.type === "RIFTSTREAM_GEM_SUPREME_EXECUTE") {
      executeGemSupremeRequest({ requestId: msg.requestId, payload: msg.payload });
      return;
    }

    if (msg.type === "RIFTSTREAM_ENHANCE_PREVIEW") {
      executeEnhancePreviewRequest({ requestId: msg.requestId, payload: msg.payload });
      return;
    }

    if (msg.type === "RIFTSTREAM_ENHANCE_EXECUTE") {
      executeEnhanceExecuteRequest({ requestId: msg.requestId, payload: msg.payload });
      return;
    }

    if (msg.type === "RIFTSTREAM_MISSIONS_FETCH") {
      executeMissionsFetchRequest({ requestId: msg.requestId });
      return;
    }

    if (msg.type === "RIFTSTREAM_MISSIONS_CLAIM") {
      executeMissionsClaimRequest({ requestId: msg.requestId, payload: msg.payload });
    }
  });

  window.fetch = async function (...args) {
    const [input, init] = args;
    maybeCaptureAuthHeader(input, init);

    const url = getRequestUrl(input);
    const method = init?.method || (input && input.method) || "GET";

    const response = await originalFetch.apply(this, args);

    if (isCharacterGet(url, method)) {
      logDebug("Interceptado fetch GET /api/me/character:", url);
      try {
        const cloned = response.clone();
        const text = await cloned.text();
        const data = parseJsonSafely(text);

        window.postMessage(
          {
            type: "RIFTSTREAM_CHARACTER_FETCHED",
            source: "fetch",
            url,
            payload: data
          },
          "*"
        );
      } catch (err) {
        logError("Erro ao ler resposta do fetch /api/me/character:", err);
        window.postMessage(
          {
            type: "RIFTSTREAM_CHARACTER_FETCH_ERROR",
            source: "fetch",
            url,
            error: err instanceof Error ? err.message : String(err)
          },
          "*"
        );
      }
    } else if (isMissionsGet(url, method)) {
      logDebug("Interceptado fetch GET /api/missions:", url);
      try {
        const cloned = response.clone();
        const text = await cloned.text();
        const data = parseJsonSafely(text);

        window.postMessage(
          {
            type: "RIFTSTREAM_MISSIONS_FETCHED",
            source: "fetch",
            url,
            payload: data
          },
          "*"
        );
      } catch (err) {
        logError("Erro ao ler resposta do fetch /api/missions:", err);
      }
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

    if (isCharacterGet(url, method) || isMissionsGet(url, method)) {
      this.addEventListener("load", function () {
        if (this.status >= 200 && this.status < 300) {
          const data = parseJsonSafely(this.responseText);
          if (isCharacterGet(url, method)) {
            logDebug("Interceptado XHR GET /api/me/character:", url);
            window.postMessage(
              {
                type: "RIFTSTREAM_CHARACTER_FETCHED",
                source: "xhr",
                url,
                payload: data
              },
              "*"
            );
          } else if (isMissionsGet(url, method)) {
            logDebug("Interceptado XHR GET /api/missions:", url);
            window.postMessage(
              {
                type: "RIFTSTREAM_MISSIONS_FETCHED",
                source: "xhr",
                url,
                payload: data
              },
              "*"
            );
          }
        } else if (isCharacterGet(url, method)) {
          logError(`XHR GET /api/me/character retornou status ${this.status}`);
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
        if (isCharacterGet(url, method)) {
          logError("Erro de rede no XHR GET /api/me/character");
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
    }

    return originalXhrSend.call(this, body);
  };

  logDebug("Page hook inicializado. Alvo:", TARGET_URL, "| Missões:", MISSIONS_URL);
})();