/** Intercepta chamadas nativas fetch e XHR. @param {object} deps Adaptadores do documento. */
export function installInterception({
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
}) {
  const originalXhrOpen = XMLHttpRequest.prototype.open;
  const originalXhrSend = XMLHttpRequest.prototype.send;
  const originalXhrSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
  /** @param {string} path Rota validada da API. @param {string} method Verbo HTTP.
   * @param {unknown} raw Corpo JSON original ou promessa de leitura de uma cópia.
   * @returns {Function|null} Registra só os metadados da retirada feita pelo jogo. */
  function observeRemoval(path, method, raw) {
    if (method.toUpperCase() !== "POST" || !/^\/api\/me\/items\/[^/]+\/unsocket$/.test(path)) return null;
    const start = Date.now();
    const mode = Promise.resolve(raw)
      .then((text) => parseJsonSafely(text)?.gamble)
      .catch(() => undefined);
    return (status, data) => {
      const ms = Math.max(0, Date.now() - start);
      void mode.then((gamble) => {
        const roll = gamble === true;
        const event = {
          source: "game",
          visibility: globalThis.document?.hidden
            ? "hidden"
            : globalThis.document?.hasFocus?.()
              ? "focused"
              : "blurred",
          op: roll ? "UNSOCKET_ROLL" : "UNSOCKET",
          status,
          ms,
          unknown:
            typeof gamble !== "boolean" || !data || !!data.errors || (roll && typeof data.kept !== "boolean"),
          lost: roll && data?.kept === false,
          chance: roll && Number.isFinite(data?.chance) ? data.chance : undefined
        };
        window.postMessage({ type: "RIFTSTREAM_CALL_RECORDED", event }, window.location.origin);
      });
    };
  }
  window.fetch = async function (...args) {
    const [input, init] = args;
    const url = typeof input === "string" ? input : input?.url || String(input);
    const method = init?.method || input?.method || "GET";
    const path = apiPath(url);
    if (!path) return originalFetch.apply(this, args);
    maybeCaptureAuthHeader(input, init);
    const req = beginRequest(path, method, true);
    let raw = init?.body;
    if (path.endsWith("/unsocket") && raw === undefined && input?.clone) {
      try {
        raw = input.clone().text();
      } catch {
        raw = null;
      }
    }
    const removal = observeRemoval(path, method, raw) ?? measureNative(path, method);
    let response, body;
    try {
      response = await originalFetch.apply(this, args);
      if (response.status === 401 && req.epoch === session.epoch) suspendSession();
      if (response.ok && (req.mutating || req.isCharacter || req.isMissions)) {
        try {
          body = parseJsonSafely(await response.clone().text());
        } catch (err) {
          logError("Leitura de snapshot:", err);
        }
      }
    } finally {
      endRequest(req);
      removal?.(response?.status ?? 0, body);
    }
    if (response?.ok) {
      trackNativeView(req, body);
      observeResponse(req, body, "fetch");
    }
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
    if (
      !session.sessionExpired &&
      xhrRequests.has(this) &&
      String(header).toLowerCase() === "authorization" &&
      value
    ) {
      if (!session.authorization)
        window.postMessage({ type: "RIFTSTREAM_AUTH_READY" }, window.location.origin);
      session.authorization =
        "Bearer " +
        String(value)
          .replace(/^Bearer\s+/i, "")
          .trim();
    }
    return originalXhrSetRequestHeader.call(this, header, value);
  };
  XMLHttpRequest.prototype.send = function (body) {
    const info = xhrRequests.get(this);
    if (!info) return originalXhrSend.call(this, body);
    const { path, method } = info;
    const req = beginRequest(path, method, true);
    const removal = observeRemoval(path, method, body) ?? measureNative(path, method);
    const finish = () => {
      endRequest(req);
      if (this.status === 401 && req.epoch === session.epoch) suspendSession();
      if (this.status < 200 || this.status >= 300) return removal?.(this.status, null);
      try {
        const data =
          this.responseType === "json"
            ? this.response
            : !this.responseType || this.responseType === "text"
              ? parseJsonSafely(this.responseText)
              : null;
        removal?.(this.status, data);
        observeResponse(req, data, "xhr");
      } catch (err) {
        logError("Leitura XHR:", err);
      }
    };
    this.addEventListener("loadend", finish, { once: true });
    try {
      return originalXhrSend.call(this, body);
    } catch (err) {
      removal?.(0, null);
      this.removeEventListener("loadend", finish);
      endRequest(req);
      throw err;
    }
  };
}
