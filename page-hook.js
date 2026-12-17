/**
 * @fileoverview Script injetado no contexto MAIN da página para interceptar fetch/XHR, capturar token Authorization e executar chamadas autenticadas.
 * @module RiftStreamPageHook
 */
(() => {
  const scriptEl = document.currentScript;
  const BASE_API = 'https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api';
  const getUrl = (key, path) => scriptEl?.dataset[key] || `${BASE_API}${path}`;

  const API = {
    target: getUrl('targetUrl', '/me/character'),
    switch: getUrl('switchUrl', '/me/character/switch'),
    fuse: getUrl('fuseUrl', '/me/items/fuse'),
    statBase: getUrl('statBaseUrl', '/me/character/stats'),
    gemCombineAll: getUrl('gemCombineAllUrl', '/me/gems/combine-all'),
    gemSupreme: getUrl('gemSupremeUrl', '/me/gems/supreme'),
    enhancePreview: getUrl('enhancePreviewUrl', '/me/items/enhance/preview'),
    enhanceExecute: getUrl('enhanceExecuteUrl', '/me/items/enhance'),
    missions: getUrl('missionsUrl', '/missions'),
    missionsClaim: getUrl('missionsClaimUrl', '/missions/claim'),
  };

  let debug = scriptEl?.dataset.debug === "true";
  let currentEpoch = 0;
  let reloadTriggered = false;
  let capturedAuthHeader = null;
  let switching = 0;
  let writes = 0;
  let revision = 0;
  let sequence = 0;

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
    const url = typeof input === "string" ? input : input?.url || String(input);
    if (!isRiftStreamApiUrl(url)) return;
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
        Accept: "application/json",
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

  /** Só considera 401 da API oficial da aplicação; 401 de terceiros não encerra a sessão. */
  function isRiftStreamApiUrl(value) {
    try {
      const url = new URL(value, window.location.href);
      return url.origin === new URL(API.target).origin && url.pathname.startsWith("/api/");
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
    logDebug("HTTP 401 -> automação suspensa:", meta);
    window.postMessage({ type: "RIFTSTREAM_UNAUTHORIZED_401", status: 401, ...meta }, "*");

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
      const expected = new URL(API.switch);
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
      const expected = new URL(API.target);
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
      const expected = new URL(API.missions);
      return candidate.origin === expected.origin && candidate.pathname === expected.pathname;
    } catch (_) { return false; }
  }

  /**
   * Registra a época e a revisão ANTES da requisição; snapshots atrasados não
   * podem substituir o inventário de outro personagem ou anterior a uma mutação.
   * @param {string} url URL solicitada.
   * @param {string} method Método HTTP.
   * @param {boolean} [external=false] Chamada feita pela página.
   * @returns {Object} Metadados imutáveis da requisição.
   */
  function beginRequest(url, method, external = false) {
    const isSwitch = isSwitchUrl(url) && method.toUpperCase() !== "GET";
    const mutating = isRiftStreamApiUrl(url) && /\/api\/(?:me\/(?:items|gems|character|alchemy|presets)(?:\/|$)|missions\/claim)/.test(url) && !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())
      && !url.split("?")[0].endsWith("/preview");
    if (isSwitch) {
      currentEpoch++;
      switching++;
      window.postMessage({ type: "RIFTSTREAM_CHARACTER_SWITCH_DETECTED", epoch: currentEpoch }, "*");
    }
    if (mutating) {
      writes++;
      revision++;
      if (external && !isSwitch) window.postMessage({ type: "RIFTSTREAM_INVENTORY_INVALIDATED", epoch: currentEpoch }, "*");
    }
    return { epoch: currentEpoch, revision, seq: ++sequence, isSwitch, mutating,
      readable: !switching && !writes };
  }

  /**
   * Finaliza a contabilidade de requisições inclusive em erro de transporte.
   * @param {Object} req Metadados de beginRequest.
   * @returns {void}
   */
  function endRequest(req) {
    if (req.mutating) writes--;
    if (req.isSwitch && --switching === 0) {
      window.postMessage({ type: "RIFTSTREAM_CHARACTER_SWITCH_FINISHED", epoch: currentEpoch }, "*");
    }
  }

  /**
   * Valida se um resultado representa a época e revisão vigentes.
   * @param {Object} req Metadados de beginRequest.
   * @returns {boolean}
   */
  function isFresh(req) {
    return !reloadTriggered && !switching && !writes && req.epoch === currentEpoch &&
      req.revision === revision && (req.mutating || req.readable);
  }

  /**
   * Publica snapshots observados sem atribuir a época na chegada.
   * @param {Object} req Metadados capturados no início.
   * @param {string} url URL original.
   * @param {string} method Método HTTP.
   * @param {unknown} body Resposta JSON.
   * @param {string} source Transporte.
   * @returns {void}
   */
  function observeResponse(req, url, method, body, source) {
    if (!isFresh(req)) return;
    if (isCharacterGetUrl(url, method) || req.isSwitch ||
        (req.mutating && (Array.isArray(body?.items) || Array.isArray(body?.character?.items)))) {
      window.postMessage({ type: "RIFTSTREAM_CHARACTER_FETCHED", source, epoch: req.epoch, seq: req.seq, revision: req.revision, payload: body }, "*");
    } else if (isMissionsGetUrl(url, method) || (req.mutating && url.split("?")[0] === API.missionsClaim && body?.missions)) {
      window.postMessage({ type: "RIFTSTREAM_MISSIONS_FETCHED", source, epoch: req.epoch, seq: req.seq, revision: req.revision, payload: body }, "*");
    }
  }

  const routes = {
    RIFTSTREAM_REFRESH:[API.target,"GET","RIFTSTREAM_REFRESH_RESULT"],
    RIFTSTREAM_PRESETS:[BASE_API+"/me/presets","GET","RIFTSTREAM_PRESETS_RESULT"],
    RIFTSTREAM_COMPARE:[BASE_API+"/me/items/","GET","RIFTSTREAM_COMPARE_RESULT"],
    RIFTSTREAM_ALCHEMY:[BASE_API+"/me/alchemy","GET","RIFTSTREAM_ALCHEMY_RESULT"],
    RIFTSTREAM_RECYCLE_EXECUTE:[BASE_API+"/me/alchemy/destroy","POST","RIFTSTREAM_RECYCLE_EXECUTE_RESULT"],
    RIFTSTREAM_LEVEL_EXECUTE:[BASE_API+"/me/alchemy/upgrade","POST","RIFTSTREAM_LEVEL_EXECUTE_RESULT"],
    RIFTSTREAM_CRAFT_EXECUTE:[BASE_API+"/me/alchemy/craft","POST","RIFTSTREAM_CRAFT_EXECUTE_RESULT"],
    RIFTSTREAM_ORGANIZE_EXECUTE:[BASE_API+"/me/items/organize","POST","RIFTSTREAM_ORGANIZE_EXECUTE_RESULT"],
    RIFTSTREAM_WIKI: [BASE_API+"/wiki","GET","RIFTSTREAM_WIKI_RESULT"],
    RIFTSTREAM_STREAKS: [BASE_API+"/me/items/fuse-streaks","GET","RIFTSTREAM_STREAKS_RESULT"],
    RIFTSTREAM_LOW_EXECUTE: [BASE_API+"/me/gems/combine","POST","RIFTSTREAM_LOW_EXECUTE_RESULT"],
    RIFTSTREAM_MISSIONS_FETCH: [API.missions, "GET", "RIFTSTREAM_MISSIONS_FETCH_RESULT"],
    RIFTSTREAM_TRIGGER_FUSE: [API.fuse, "POST", "RIFTSTREAM_FUSE_RESULT"],
    RIFTSTREAM_TRIGGER_STAT_UPGRADE: [API.statBase, "POST", "RIFTSTREAM_STAT_UPGRADE_RESULT"],
    RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW: [API.gemCombineAll, "GET", "RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW_RESULT"],
    RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE: [API.gemCombineAll, "POST", "RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE_RESULT"],
    RIFTSTREAM_GEM_SUPREME_EXECUTE: [API.gemSupreme, "POST", "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT"],
    RIFTSTREAM_ENHANCE_PREVIEW: [API.enhancePreview, "POST", "RIFTSTREAM_ENHANCE_PREVIEW_RESULT"],
    RIFTSTREAM_ENHANCE_EXECUTE: [API.enhanceExecute, "POST", "RIFTSTREAM_ENHANCE_EXECUTE_RESULT"],
    RIFTSTREAM_MISSIONS_CLAIM: [API.missionsClaim, "POST", "RIFTSTREAM_MISSIONS_CLAIM_RESULT"]
  };

  /** @param {unknown} id Identificador. @returns {boolean} ID válido. */
  function validId(id) { return typeof id === "string" && id.length > 0 && id.length <= 128; }

  /**
   * Valida comandos da bridge e constrói rotas fixas. Nunca aceita token ou URL arbitrários.
   * @param {Object} msg Mensagem do content script.
   * @returns {Array|null} Rota, método, tipo de resposta e payload.
   */
  function resolveRoute(msg) {
    if (!Object.hasOwn(routes, msg.type) || !validId(msg.requestId) || !Number.isSafeInteger(msg.epoch)) return null;
    const [baseUrl, method, resultType] = routes[msg.type];
    let url = baseUrl;
    let payload = msg.payload || {};
    if(msg.type==="RIFTSTREAM_COMPARE"){
      if(!validId(msg.id) || !/^[a-zA-Z0-9_-]+$/.test(msg.id)) return null;
      url+=encodeURIComponent(msg.id)+"/compare?simGems=true";
    }
    if(msg.type==="RIFTSTREAM_LEVEL_EXECUTE") payload=undefined;
    if(msg.type==="RIFTSTREAM_RECYCLE_EXECUTE" &&
       (!Array.isArray(payload.itemIds)||payload.itemIds.length!==1||!validId(payload.itemIds[0]))) return null;
    if(msg.type==="RIFTSTREAM_ORGANIZE_EXECUTE" && !["level","type","recent","rarity"].includes(payload.by)) return null;
    if(msg.type==="RIFTSTREAM_CRAFT_EXECUTE" && (!["armor","helmet","weapon","ring"].includes(payload.slot) ||
       ![0,1,2,3,4,6,7,8].includes(payload.rarity))) return null;
    if (msg.type==="RIFTSTREAM_LOW_EXECUTE" && (![1,2,3].includes(payload.tier) ||
        !["ruby","sapphire","topaz","emerald","amethyst"].includes(payload.type))) return null;
    if (msg.type==="RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE") payload=undefined;
    if (msg.type === "RIFTSTREAM_TRIGGER_FUSE" &&
        (!Array.isArray(payload.itemIds) || payload.itemIds.length < 3 || payload.itemIds.length > 4 ||
         !payload.itemIds.every(validId) || new Set(payload.itemIds).size !== payload.itemIds.length)) return null;
    if (msg.type === "RIFTSTREAM_TRIGGER_STAT_UPGRADE") {
      if (!["str", "vit", "def", "agi", "luk"].includes(msg.stat)) return null;
      url += "/" + encodeURIComponent(msg.stat);
    }
    if (msg.type === "RIFTSTREAM_GEM_SUPREME_EXECUTE" &&
        (![0, 5].includes(payload.fromTier) || !["topaz", "sapphire", "ruby", "emerald", "amethyst"].includes(payload.type))) return null;
    return [url, method, resultType, payload];
  }

  /**
   * Classifica a chamada para o histórico, sem modificar o corpo enviado à API.
   * @param {object} msg Lote com raridade de entrada e previsão opcional de 0 a 1.
   * @param {object} result Resposta HTTP ou falha de transporte.
   * @returns {string} Categoria estatística. Sem dados suficientes, mantém a categoria antiga.
   */
  function forgeOperation(msg,result) {
    const body=result.ok ? result.body : null;
    if(body?.success===false) return "HIGH_FORGE";
    for(const chance of [body?.chance,msg.estimatedChance]){
      if(Number.isFinite(chance) && chance>=0 && chance<=1)
        return chance<1 ? "HIGH_FORGE" : "FORGE";
    }
    if([0,1,2].includes(msg.rarity)) return "FORGE";
    if([3,4,5,6,7].includes(msg.rarity)) return "HIGH_FORGE";
    return "TRIGGER_FUSE";
  }

  /**
   * Executa somente endpoints conhecidos, com token já capturado da API oficial.
   * @param {Object} msg Comando.
   * @returns {Promise<void>}
   */
  async function dispatch(msg) {
    const poll = msg.type === "RIFTSTREAM_POLL_CHARACTER" || msg.type === "RIFTSTREAM_POLL_MISSIONS";
    const route = poll ? [msg.type.endsWith("CHARACTER") ? API.target : API.missions, "GET", null, {}] : resolveRoute(msg);
    if (!route) return;
    const [url, method, resultType, payload] = route;
    const reply = (result) => {
      if (!poll) window.postMessage({ type: resultType, requestId: msg.requestId, epoch: msg.epoch, ...result }, "*");
      else if (!result.ok) window.postMessage({ type: url === API.target ? "RIFTSTREAM_CHARACTER_FETCH_ERROR" : "RIFTSTREAM_MISSIONS_FETCH_RESULT", source: "poll", epoch: currentEpoch, error: result.error, status: result.status, ok: false }, "*");
    };
    if (reloadTriggered || switching || writes || (!poll && msg.epoch !== currentEpoch) || !capturedAuthHeader ||
        (!poll && msg.snapshotRevision !== undefined && msg.snapshotRevision !== revision)) {
      reply({ status: 0, ok: false, aborted: true, error: "Sessão indisponível, troca ou operação em andamento." });
      return;
    }
    const req = beginRequest(url, method);
    const start=Date.now();
    let logged=false;
    /** @param {object} result Resposta efetiva ou timeout. Registra uma vez por envio. */
    function report(result) {
      if(logged) return;
      logged=true;
      const body=result.body, text=String(body?.message ?? body?.title ?? "");
      let op=msg.type.slice("RIFTSTREAM_".length);
      if(op==="GEM_SUPREME_EXECUTE" && payload.fromTier===5) op="PRISMATIC";
      const forge=op==="TRIGGER_FUSE";
      if(forge) op=forgeOperation(msg,result);
      const roll=["HIGH_FORGE","GEM_SUPREME_EXECUTE","PRISMATIC"].includes(op);
      const reason=result.timeout ? "timeout" : /item não encontrado|item not found/i.test(text) ? "missing" :
        /ouro insuficiente|insufficient gold/i.test(text) ? "gold" : body?.errors ? "validation" : "";
      const unknown=result.ok && (reason!=="" || ((forge || roll) && typeof body?.success!=="boolean" && !body?.result) ||
        (result.status!==204 && body==null));
      window.postMessage({type:"RIFTSTREAM_CALL_RECORDED",event:{op,status:result.status,
        ms:Math.max(0,Date.now()-start),reason,unknown,lost:roll && body?.success===false}},window.location.origin);
    }
    const timer=setTimeout(()=>report({status:0,timeout:true}),msg.timeoutMs || 15000);
    let result;
    try {
      const response = await originalFetch.call(window, url, buildRequestInit(method, method === "POST" && payload !== undefined,
        method === "POST" ? JSON.stringify(payload) : undefined));
      const body = parseJsonSafely(await response.text());
      result = { status: response.status, ok: response.ok, body, seq: req.seq, revision: req.revision };
      if (response.status === 401 && req.epoch === currentEpoch) triggerReloadOn401({ url });
    } catch (err) {
      result = { status: 0, ok: false, outcomeUnknown: req.mutating, error: String(err) };
    } finally {
      clearTimeout(timer);
      report(result || {status:0});
      endRequest(req);
    }
    if (!isFresh(req)) result = { status: 0, ok: false, aborted: true, outcomeUnknown: req.mutating, error: "Resposta obsoleta." };
    if (poll && result.ok) observeResponse(req, url, method, result.body, "poll");
    else reply(result);
  }

  window.addEventListener("message", event => {
    if (event.source !== window || event.origin !== window.location.origin || !event.data) return;
    const msg = event.data;
    if (msg.type === "RIFTSTREAM_SET_DEBUG") { debug = Boolean(msg.debug); return; }
    if (msg.type === "RIFTSTREAM_FORCE_RELOAD_401") { triggerReloadOn401({ source: "content" }); return; }
    void dispatch(msg);
  });

  window.fetch = async function (...args) {
    const [input, init] = args;
    maybeCaptureAuthHeader(input, init);
    const url = typeof input === "string" ? input : input?.url || String(input);
    const method = init?.method || input?.method || "GET";
    if (!isRiftStreamApiUrl(url)) return originalFetch.apply(this, args);
    const req = beginRequest(url, method, true);
    let response, body;
    try {
      response = await originalFetch.apply(this, args);
      if (response.status === 401 && req.epoch === currentEpoch) triggerReloadOn401({ url });
      if (response.ok && (req.mutating || isCharacterGetUrl(url, method) || isMissionsGetUrl(url, method))) {
        try { body = parseJsonSafely(await response.clone().text()); } catch (err) { logError("Leitura de snapshot:", err); }
      }
    } finally { endRequest(req); }
    if (response?.ok) observeResponse(req, url, method, body, "fetch");
    return response;
  };

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__riftstreamMethod = method;
    this.__riftstreamUrl = String(url);
    return originalXhrOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.setRequestHeader = function (header, value) {
    if (isRiftStreamApiUrl(this.__riftstreamUrl) && String(header).toLowerCase() === "authorization" && value)
      capturedAuthHeader = "Bearer " + String(value).replace(/^Bearer\s+/i, "").trim();
    return originalXhrSetRequestHeader.call(this, header, value);
  };
  XMLHttpRequest.prototype.send = function (body) {
    const url = this.__riftstreamUrl;
    const method = this.__riftstreamMethod || "GET";
    if (!isRiftStreamApiUrl(url)) return originalXhrSend.call(this, body);
    const req = beginRequest(url, method, true);
    const finish = () => {
      endRequest(req);
      if (this.status === 401 && req.epoch === currentEpoch) triggerReloadOn401({ url });
      if (this.status < 200 || this.status >= 300) return;
      try {
        const data = this.responseType === "json" ? this.response :
          (!this.responseType || this.responseType === "text") ? parseJsonSafely(this.responseText) : null;
        observeResponse(req, url, method, data, "xhr");
      } catch (err) { logError("Leitura XHR:", err); }
    };
    this.addEventListener("loadend", finish, { once: true });
    try { return originalXhrSend.call(this, body); }
    catch (err) { this.removeEventListener("loadend", finish); endRequest(req); throw err; }
  };
  logDebug("Page hook inicializado.");
})();
