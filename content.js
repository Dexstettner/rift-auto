(() => {
  const {
    STAT_ORDER,
    DEFAULT_STATS,
    EQUIPMENT_SLOTS,
    DEFAULT_SLOTS,
    GEM_ORDER,
    DEFAULT_GEMS,
    MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
    DEFAULT_ITEM_SCROLL_MAP,
    DEFAULT_GEM_SCROLL_MAP,
    DEFAULT_MAX_FUSE_RARITY,
    BACKGROUND_POLL_INTERVAL_MS,
    MISSIONS_BACKGROUND_POLL_INTERVAL_MS,
    FOCUS_DEBOUNCE_MS,
    TARGET_URL,
    CHARACTER_SWITCH_URL,
    FUSE_ENDPOINT,
    STAT_UPGRADE_BASE_URL,
    GEM_COMBINE_ALL_URL,
    GEM_SUPREME_URL,
    ENHANCE_PREVIEW_URL,
    ENHANCE_EXECUTE_URL,
    MISSIONS_URL,
    MISSIONS_CLAIM_URL
  } = window.RiftStreamConstants;

  const {
    clampRarity,
    supportsRarityForSlot,
    getRarityName,
    normalizeFusionRarity,
    getRequiredCountByFusionBucket,
    formatFusionLabel,
    resolveLuckScrollConfig,
    extractCharacterSnapshot,
    extractGoldOnly,
    isPageUnfocusedOrHidden
  } = window.RiftStreamHelpers;

  let debug = false;
  let autoFuse = false;
  let maxFuseRarity = DEFAULT_MAX_FUSE_RARITY;
  let useLuckScroll = false;
  let minScrollRarity = MIN_ELIGIBLE_ITEM_SCROLL_RARITY;
  let useHighGemLuckScroll = false;
  let allowAnyScrollEverywhere = false;
  let itemScrollMap = { ...DEFAULT_ITEM_SCROLL_MAP };
  let gemScrollMap = { ...DEFAULT_GEM_SCROLL_MAP };
  let autoGemCombine = false;
  let autoHighTierGems = false;
  let highGemsEnabled = { ...DEFAULT_GEMS };
  let autoEnhance = false;
  let enhanceSlotsEnabled = { ...DEFAULT_SLOTS };
  let maxConsumedRarity = 1;
  let autoStatLevelUp = false;
  let statsEnabled = { ...DEFAULT_STATS };
  let autoMissions = false;

  let statRoundRobinIndex = 0;
  let enhanceRoundRobinIndex = 0;
  let highGemRoundRobinIndex = 0;

  let characterEpoch = 0;
  let isReloadingOn401 = false;
  let isUpgradingStats = false;
  let isCombiningGems = false;
  let isCombiningHighGems = false;
  let isEnhancingItems = false;
  let isClaimingMissions = false;
  let lastCharacterSnapshot = null;
  let backgroundPollTimer = null;
  let missionsBackgroundPollTimer = null;
  let focusDebounceTimer = null;
  let pageHookInjected = false;

  const inflightItemIds = new Set();
  const consumedItemIds = new Set();
  const inflightTimers = new Map();
  const pendingMessageResolvers = new Map();

  function logInfo(...args) {
    if (debug) console.log("[RiftStream Bot]", ...args);
  }

  function logError(...args) {
    if (debug) console.error("[RiftStream Bot]", ...args);
  }

  function clearAllTrackingState() {
    inflightItemIds.clear();
    consumedItemIds.clear();
    for (const timer of inflightTimers.values()) {
      clearTimeout(timer);
    }
    inflightTimers.clear();
  }

  function cancelPendingWaits(reason = "Operação interrompida") {
    for (const [requestId, pending] of pendingMessageResolvers.entries()) {
      pendingMessageResolvers.delete(requestId);
      pending.resolve({
        status: 0,
        ok: false,
        aborted: true,
        body: null,
        error: reason
      });
    }
  }

  function handleUnauthorized401(detail = {}) {
    if (isReloadingOn401) return;
    isReloadingOn401 = true;
    characterEpoch += 1;
    lastCharacterSnapshot = null;

    clearAllTrackingState();
    cancelPendingWaits("HTTP 401 detectado: recarregando página para renovar token.");

    logInfo("Erro 401 detectado: recarregando a página para obter novo token.", detail);
    window.postMessage({ type: "RIFTSTREAM_FORCE_RELOAD_401" }, "*");
    setTimeout(() => {
      try {
        window.location.reload();
      } catch (_) {}
    }, 25);
  }

  function checkUnauthorizedResult(result) {
    if (result && Number(result.status) === 401) {
      handleUnauthorized401({ status: 401, body: result.body });
      return true;
    }
    return false;
  }

  function handleCharacterSwitchDetected(detail = {}) {
    if (isReloadingOn401) return;

    const nextEpoch =
      typeof detail.epoch === "number" && detail.epoch > characterEpoch
        ? detail.epoch
        : characterEpoch + 1;

    characterEpoch = nextEpoch;
    lastCharacterSnapshot = null;
    statRoundRobinIndex = 0;
    enhanceRoundRobinIndex = 0;
    highGemRoundRobinIndex = 0;

    clearAllTrackingState();
    cancelPendingWaits("Chamada em /api/me/character/switch interrompeu chamadas encadeadas.");

    logInfo(
      `Troca de personagem detectada (/api/me/character/switch, epoch=${characterEpoch}): pausando chamadas encadeadas e aguardando novo retorno do switch/character.`,
      detail
    );
  }

  function isEpochCurrent(epoch) {
    return !isReloadingOn401 && epoch === characterEpoch;
  }

  function isItemUnavailable(itemId) {
    if (!itemId) return true;
    return inflightItemIds.has(itemId) || consumedItemIds.has(itemId);
  }

  function markItemsInflight(ids, ttlMs = 8000) {
    for (const id of ids) {
      if (!id) continue;
      inflightItemIds.add(id);
      if (inflightTimers.has(id)) {
        clearTimeout(inflightTimers.get(id));
      }
      const timer = setTimeout(() => {
        inflightItemIds.delete(id);
        inflightTimers.delete(id);
      }, ttlMs);
      inflightTimers.set(id, timer);
    }
  }

  function releaseItemsInflight(ids) {
    for (const id of ids) {
      if (!id) continue;
      inflightItemIds.delete(id);
      if (inflightTimers.has(id)) {
        clearTimeout(inflightTimers.get(id));
        inflightTimers.delete(id);
      }
    }
  }

  function markItemsConsumed(ids) {
    for (const id of ids) {
      if (!id) continue;
      releaseItemsInflight([id]);
      consumedItemIds.add(id);
    }
  }

  function syncConsumedIdsWithFreshItems(items) {
    if (!Array.isArray(items)) return;
    consumedItemIds.clear();
    const presentIds = new Set(items.filter((i) => i && i.id).map((i) => i.id));
    for (const id of Array.from(inflightItemIds)) {
      if (!presentIds.has(id)) {
        releaseItemsInflight([id]);
      }
    }
  }

  function syncDebugToPage(enabled) {
    window.postMessage({ type: "RIFTSTREAM_SET_DEBUG", debug: Boolean(enabled) }, "*");
  }

  function postAndWait(
    requestType,
    resultType,
    extraPayload = {},
    timeoutMs = 10000,
    epoch = characterEpoch
  ) {
    return new Promise((resolve) => {
      if (!isEpochCurrent(epoch)) {
        resolve({
          status: 0,
          ok: false,
          aborted: true,
          body: null,
          error: "Operação cancelada por troca de personagem ou 401."
        });
        return;
      }

      const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      pendingMessageResolvers.set(requestId, { expectedType: resultType, epoch, resolve });

      window.postMessage(
        {
          type: requestType,
          requestId,
          epoch,
          ...extraPayload
        },
        "*"
      );

      setTimeout(() => {
        if (pendingMessageResolvers.has(requestId)) {
          pendingMessageResolvers.delete(requestId);
          resolve({
            status: 0,
            ok: false,
            body: null,
            error: `Timeout aguardando resposta de ${resultType}`
          });
        }
      }, timeoutMs);
    });
  }

  const getRuntimeState = () => ({
    debug,
    autoFuse,
    maxFuseRarity,
    useLuckScroll,
    minScrollRarity,
    useHighGemLuckScroll,
    allowAnyScrollEverywhere,
    itemScrollMap,
    gemScrollMap,
    autoGemCombine,
    autoHighTierGems,
    highGemsEnabled,
    autoEnhance,
    enhanceSlotsEnabled,
    maxConsumedRarity,
    autoStatLevelUp,
    statsEnabled,
    autoMissions,
    statRoundRobinIndex,
    enhanceRoundRobinIndex,
    highGemRoundRobinIndex,
    characterEpoch,
    lastCharacterSnapshot
  });

  const setRuntimeState = (patch = {}) => {
    if ("statRoundRobinIndex" in patch) statRoundRobinIndex = patch.statRoundRobinIndex;
    if ("enhanceRoundRobinIndex" in patch) enhanceRoundRobinIndex = patch.enhanceRoundRobinIndex;
    if ("highGemRoundRobinIndex" in patch) highGemRoundRobinIndex = patch.highGemRoundRobinIndex;
    if ("lastCharacterSnapshot" in patch) lastCharacterSnapshot = patch.lastCharacterSnapshot;
  };

  const botCtx = {
    getState: getRuntimeState,
    setState: setRuntimeState,
    logInfo,
    logError,
    isEpochCurrent,
    isItemUnavailable,
    markItemsInflight,
    releaseItemsInflight,
    markItemsConsumed,
    checkUnauthorizedResult,
    postAndWait
  };

  function triggerBackgroundCharacterPoll() {
    if (isReloadingOn401) return;
    window.postMessage({ type: "RIFTSTREAM_POLL_CHARACTER" }, "*");
  }

  function triggerBackgroundMissionsPoll() {
    if (isReloadingOn401) return;
    window.postMessage({ type: "RIFTSTREAM_POLL_MISSIONS" }, "*");
  }

  function stopBackgroundPolling() {
    if (backgroundPollTimer) {
      clearInterval(backgroundPollTimer);
      backgroundPollTimer = null;
      logInfo("Página ativa/focada novamente: encerrando poll de character em segundo plano.");
    }
  }

  function stopMissionsBackgroundPolling() {
    if (missionsBackgroundPollTimer) {
      clearInterval(missionsBackgroundPollTimer);
      missionsBackgroundPollTimer = null;
      logInfo("Encerrando poll de missões (10m) em segundo plano.");
    }
  }

  function applyBackgroundPollingState() {
    if (isReloadingOn401) return;
    const shouldPoll = isPageUnfocusedOrHidden();
    if (shouldPoll) {
      if (!backgroundPollTimer) {
        logInfo("Página inativa/minimizada/sem foco: iniciando poll de 20s em /api/me/character.");
        triggerBackgroundCharacterPoll();
        backgroundPollTimer = setInterval(() => {
          if (isReloadingOn401) return;
          if (isPageUnfocusedOrHidden()) {
            logInfo("Poll em segundo plano (20s): disparando GET /api/me/character.");
            triggerBackgroundCharacterPoll();
          } else {
            stopBackgroundPolling();
          }
        }, BACKGROUND_POLL_INTERVAL_MS);
      }

      if (autoMissions && !missionsBackgroundPollTimer) {
        logInfo("Página inativa/sem foco com missões ativas: iniciando poll de 10m em /api/missions.");
        triggerBackgroundMissionsPoll();
        missionsBackgroundPollTimer = setInterval(() => {
          if (isReloadingOn401) return;
          if (isPageUnfocusedOrHidden() && autoMissions) {
            logInfo("Poll em segundo plano (10m): disparando GET /api/missions.");
            triggerBackgroundMissionsPoll();
          } else {
            stopMissionsBackgroundPolling();
          }
        }, MISSIONS_BACKGROUND_POLL_INTERVAL_MS);
      }
    } else {
      stopBackgroundPolling();
      stopMissionsBackgroundPolling();
    }
  }

  function evaluateBackgroundPolling() {
    if (focusDebounceTimer) {
      clearTimeout(focusDebounceTimer);
    }
    focusDebounceTimer = setTimeout(() => {
      focusDebounceTimer = null;
      applyBackgroundPollingState();
    }, FOCUS_DEBOUNCE_MS);
  }

  document.addEventListener("visibilitychange", evaluateBackgroundPolling);
  window.addEventListener("blur", evaluateBackgroundPolling);
  window.addEventListener("focus", evaluateBackgroundPolling);
  setTimeout(applyBackgroundPollingState, 1500);

  function injectPageHook(initialDebug) {
    if (pageHookInjected || window.__RIFTSTREAM_HOOK_INSTALLED__) return;
    pageHookInjected = true;
    window.__RIFTSTREAM_HOOK_INSTALLED__ = true;

    const script = document.createElement("script");
    script.src = chrome.runtime.getURL("page-hook.js");
    script.dataset.targetUrl = TARGET_URL;
    script.dataset.switchUrl = CHARACTER_SWITCH_URL;
    script.dataset.fuseUrl = FUSE_ENDPOINT;
    script.dataset.statBaseUrl = STAT_UPGRADE_BASE_URL;
    script.dataset.gemCombineAllUrl = GEM_COMBINE_ALL_URL;
    script.dataset.gemSupremeUrl = GEM_SUPREME_URL;
    script.dataset.enhancePreviewUrl = ENHANCE_PREVIEW_URL;
    script.dataset.enhanceExecuteUrl = ENHANCE_EXECUTE_URL;
    script.dataset.missionsUrl = MISSIONS_URL;
    script.dataset.missionsClaimUrl = MISSIONS_CLAIM_URL;
    script.dataset.debug = String(initialDebug);
    (document.documentElement || document.head).appendChild(script);
    script.onload = () => script.remove();
  }

  chrome.storage.local.get(
    {
      autoFuse: false,
      maxFuseRarity: DEFAULT_MAX_FUSE_RARITY,
      useLuckScroll: false,
      minScrollRarity: MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
      useHighGemLuckScroll: false,
      allowAnyScrollEverywhere: false,
      itemScrollMap: DEFAULT_ITEM_SCROLL_MAP,
      gemScrollMap: DEFAULT_GEM_SCROLL_MAP,
      autoGemCombine: false,
      autoHighTierGems: false,
      highGemsEnabled: DEFAULT_GEMS,
      autoEnhance: false,
      enhanceSlotsEnabled: DEFAULT_SLOTS,
      maxDonorRarity: 1,
      autoStatLevelUp: false,
      statsEnabled: DEFAULT_STATS,
      autoMissions: false,
      debug: false
    },
    (stored) => {
      autoFuse = Boolean(stored.autoFuse);
      maxFuseRarity = clampRarity(stored.maxFuseRarity, DEFAULT_MAX_FUSE_RARITY);
      useLuckScroll = Boolean(stored.useLuckScroll);
      const parsedScrollRarity = Number(stored.minScrollRarity);
      minScrollRarity = Number.isNaN(parsedScrollRarity)
        ? MIN_ELIGIBLE_ITEM_SCROLL_RARITY
        : Math.max(
            MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
            clampRarity(parsedScrollRarity, MIN_ELIGIBLE_ITEM_SCROLL_RARITY)
          );
      useHighGemLuckScroll = Boolean(stored.useHighGemLuckScroll);
      allowAnyScrollEverywhere = Boolean(stored.allowAnyScrollEverywhere);
      itemScrollMap = { ...DEFAULT_ITEM_SCROLL_MAP, ...(stored.itemScrollMap || {}) };
      gemScrollMap = { ...DEFAULT_GEM_SCROLL_MAP, ...(stored.gemScrollMap || {}) };
      autoGemCombine = Boolean(stored.autoGemCombine);
      autoHighTierGems = Boolean(stored.autoHighTierGems);
      highGemsEnabled = { ...DEFAULT_GEMS, ...(stored.highGemsEnabled || {}) };
      autoEnhance = Boolean(stored.autoEnhance);
      enhanceSlotsEnabled = { ...DEFAULT_SLOTS, ...(stored.enhanceSlotsEnabled || {}) };
      maxConsumedRarity = clampRarity(stored.maxDonorRarity, 1);
      autoStatLevelUp = Boolean(stored.autoStatLevelUp);
      statsEnabled = { ...DEFAULT_STATS, ...(stored.statsEnabled || {}) };
      autoMissions = Boolean(stored.autoMissions);
      debug = Boolean(stored.debug);
      injectPageHook(debug);
      applyBackgroundPollingState();
    }
  );

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;

    if (changes.debug) {
      debug = Boolean(changes.debug.newValue);
      syncDebugToPage(debug);
      logInfo(`DEBUG alterado pelo popup para: ${debug}`);
    }

    if (changes.autoFuse) {
      autoFuse = Boolean(changes.autoFuse.newValue);
      logInfo(`Fusão automática de itens alterada para: ${autoFuse}`);
    }

    if (changes.maxFuseRarity) {
      const parsed = Number(changes.maxFuseRarity.newValue);
      if (!Number.isNaN(parsed)) {
        maxFuseRarity = clampRarity(parsed, DEFAULT_MAX_FUSE_RARITY);
        logInfo(`Raridade máxima para fusão de itens alterada para: ${getRarityName(maxFuseRarity)}`);
      }
    }

    if (changes.useLuckScroll) {
      useLuckScroll = Boolean(changes.useLuckScroll.newValue);
      logInfo(`Uso de Pergaminho de Sorte (itens) alterado para: ${useLuckScroll}`);
    }

    if (changes.minScrollRarity) {
      const parsed = Number(changes.minScrollRarity.newValue);
      if (!Number.isNaN(parsed)) {
        minScrollRarity = Math.max(
          MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
          clampRarity(parsed, MIN_ELIGIBLE_ITEM_SCROLL_RARITY)
        );
        logInfo(
          `Raridade mínima para pergaminho (itens) alterada para: ${getRarityName(minScrollRarity)}`
        );
      }
    }

    if (changes.useHighGemLuckScroll) {
      useHighGemLuckScroll = Boolean(changes.useHighGemLuckScroll.newValue);
      logInfo(`Uso de Pergaminho de Sorte (gemas tier alto) alterado para: ${useHighGemLuckScroll}`);
    }

    if (changes.allowAnyScrollEverywhere) {
      allowAnyScrollEverywhere = Boolean(changes.allowAnyScrollEverywhere.newValue);
      logInfo(`Usar qualquer pergaminho em fusão compatível: ${allowAnyScrollEverywhere}`);
    }

    if (changes.itemScrollMap) {
      itemScrollMap = { ...DEFAULT_ITEM_SCROLL_MAP, ...(changes.itemScrollMap.newValue || {}) };
      logInfo("Mapeamento de pergaminhos para fusão de itens atualizado:", itemScrollMap);
    }

    if (changes.gemScrollMap) {
      gemScrollMap = { ...DEFAULT_GEM_SCROLL_MAP, ...(changes.gemScrollMap.newValue || {}) };
      logInfo("Mapeamento de pergaminhos para gemas de tier alto atualizado:", gemScrollMap);
    }

    if (changes.autoGemCombine) {
      autoGemCombine = Boolean(changes.autoGemCombine.newValue);
      logInfo(`Fusão automática de gemas alterada para: ${autoGemCombine}`);
      if (autoGemCombine && lastCharacterSnapshot && !isReloadingOn401) {
        window.RiftStreamGems.runGemCombineAll(lastCharacterSnapshot, characterEpoch, botCtx, {
          get isCombiningGems() {
            return isCombiningGems;
          },
          set isCombiningGems(v) {
            isCombiningGems = v;
          }
        });
      }
    }

    if (changes.autoHighTierGems) {
      autoHighTierGems = Boolean(changes.autoHighTierGems.newValue);
      logInfo(`Gemas de tier superior alteradas para: ${autoHighTierGems}`);
      if (autoHighTierGems && lastCharacterSnapshot && !isReloadingOn401) {
        window.RiftStreamGems.runHighTierGemsLoop(lastCharacterSnapshot, characterEpoch, botCtx, {
          get isCombiningHighGems() {
            return isCombiningHighGems;
          },
          set isCombiningHighGems(v) {
            isCombiningHighGems = v;
          }
        });
      }
    }

    if (changes.highGemsEnabled) {
      highGemsEnabled = { ...DEFAULT_GEMS, ...(changes.highGemsEnabled.newValue || {}) };
      logInfo("Pedras para tier superior atualizadas:", highGemsEnabled);
    }

    if (changes.autoEnhance) {
      autoEnhance = Boolean(changes.autoEnhance.newValue);
      logInfo(`Upgrade automático de equipamentos alterado para: ${autoEnhance}`);
    }

    if (changes.enhanceSlotsEnabled) {
      enhanceSlotsEnabled = { ...DEFAULT_SLOTS, ...(changes.enhanceSlotsEnabled.newValue || {}) };
      logInfo("Slots habilitados para upgrade de equipamentos atualizados:", enhanceSlotsEnabled);
    }

    if (changes.maxDonorRarity) {
      const parsedRarity = Number(changes.maxDonorRarity.newValue);
      if (!Number.isNaN(parsedRarity)) {
        maxConsumedRarity = clampRarity(parsedRarity, 1);
        logInfo(
          `Raridade máxima dos itens consumidos alterada para: ${getRarityName(maxConsumedRarity)}`
        );
      }
    }

    if (changes.autoStatLevelUp) {
      autoStatLevelUp = Boolean(changes.autoStatLevelUp.newValue);
      logInfo(`Level up automático de stats alterado para: ${autoStatLevelUp}`);
      if (autoStatLevelUp && lastCharacterSnapshot && !isReloadingOn401) {
        window.RiftStreamStats.runStatUpgradeLoop(lastCharacterSnapshot, characterEpoch, botCtx, {
          get isUpgradingStats() {
            return isUpgradingStats;
          },
          set isUpgradingStats(v) {
            isUpgradingStats = v;
          }
        });
      }
    }

    if (changes.statsEnabled) {
      statsEnabled = { ...DEFAULT_STATS, ...(changes.statsEnabled.newValue || {}) };
      logInfo("Atributos habilitados para level up atualizados:", statsEnabled);
      if (autoStatLevelUp && lastCharacterSnapshot && !isReloadingOn401) {
        window.RiftStreamStats.runStatUpgradeLoop(lastCharacterSnapshot, characterEpoch, botCtx, {
          get isUpgradingStats() {
            return isUpgradingStats;
          },
          set isUpgradingStats(v) {
            isUpgradingStats = v;
          }
        });
      }
    }

    if (changes.autoMissions) {
      autoMissions = Boolean(changes.autoMissions.newValue);
      logInfo(`Resgate automático de missões alterado para: ${autoMissions}`);
      applyBackgroundPollingState();
    }
  });

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg) return;

    if (msg.type === "RIFTSTREAM_UNAUTHORIZED_401") {
      handleUnauthorized401(msg);
      return;
    }

    if (isReloadingOn401) return;

    if (msg.type === "RIFTSTREAM_CHARACTER_SWITCH_DETECTED") {
      handleCharacterSwitchDetected(msg);
      return;
    }

    if (msg.requestId && pendingMessageResolvers.has(msg.requestId)) {
      const pending = pendingMessageResolvers.get(msg.requestId);
      if (msg.type === pending.expectedType) {
        pendingMessageResolvers.delete(msg.requestId);
        if (Number(msg.status) === 401) {
          handleUnauthorized401({ status: 401, body: msg.body, requestType: msg.type });
          return;
        }
        pending.resolve(msg);
      }
      return;
    }

    if (msg.type === "RIFTSTREAM_CHARACTER_FETCH_ERROR") {
      if (Number(msg.error?.status) === 401) {
        handleUnauthorized401({ status: 401, error: msg.error });
        return;
      }
      logError("Erro na requisição GET /api/me/character:", msg.error);
      return;
    }

    if (msg.type === "RIFTSTREAM_MISSIONS_FETCHED") {
      const epochAtArrival = typeof msg.epoch === "number" ? msg.epoch : characterEpoch;
      if (!isEpochCurrent(epochAtArrival)) {
        logInfo("GET /api/missions de epoch obsoleta ignorado.");
        return;
      }
      logInfo(`GET /api/missions interceptado (${msg.source || "page"}):`, msg.payload);
      if (autoMissions) {
        window.RiftStreamMissions.runAutoMissions(msg.payload, epochAtArrival, botCtx, {
          get isClaimingMissions() {
            return isClaimingMissions;
          },
          set isClaimingMissions(v) {
            isClaimingMissions = v;
          }
        });
      } else {
        logInfo("Resgate automático de missões pausado.");
      }
      return;
    }

    if (msg.type === "RIFTSTREAM_FUSE_RESULT") {
      const { slot, rarity, payload, status, ok, body, error, epoch } = msg;
      const usedIds = [
        ...(Array.isArray(payload?.itemIds) ? payload.itemIds : []),
        ...(payload?.scrollItemId ? [payload.scrollItemId] : [])
      ];

      if (Number(status) === 401) {
        releaseItemsInflight(usedIds);
        handleUnauthorized401({ status: 401, body, slot, rarity });
        return;
      }

      if (typeof epoch === "number" && !isEpochCurrent(epoch)) {
        releaseItemsInflight(usedIds);
        logInfo(
          `Resultado de fusão ignorado após troca de personagem (epoch=${epoch}, atual=${characterEpoch}).`
        );
        return;
      }

      const label = formatFusionLabel(slot, rarity);
      const scrollInfo = payload?.scrollItemId ? ` (scroll: ${payload.scrollItemId})` : "";

      if (error) {
        releaseItemsInflight(usedIds);
        logError(`Falha de rede na fusão (${label})${scrollInfo}:`, { payload, error });
      } else if (ok) {
        markItemsConsumed(usedIds);
        logInfo(`Fusão (${label})${scrollInfo} enviada (HTTP ${status}):`, {
          payload,
          response: body
        });
      } else {
        releaseItemsInflight(usedIds);
        logError(`Fusão (${label})${scrollInfo} retornou erro (HTTP ${status}):`, {
          payload,
          response: body
        });
      }
      return;
    }

    if (msg.type !== "RIFTSTREAM_CHARACTER_FETCHED") return;

    const payloadEpoch = typeof msg.epoch === "number" ? msg.epoch : characterEpoch;
    if (!isEpochCurrent(payloadEpoch)) {
      logInfo(
        `Payload de character (${msg.source || "page"}) ignorado por epoch obsoleta (${payloadEpoch} != ${characterEpoch}).`
      );
      return;
    }

    const currentEpoch = characterEpoch;
    logInfo(`Character recebido (${msg.source || "page"}, epoch=${currentEpoch}):`, msg.payload);

    const character = msg.payload;
    if (!character || typeof character !== "object") return;

    if (Array.isArray(character.items)) {
      syncConsumedIdsWithFreshItems(character.items);
    }

    const snapshot = extractCharacterSnapshot(character);
    if (snapshot) {
      lastCharacterSnapshot = snapshot;
    }

    if (autoGemCombine) {
      window.RiftStreamGems.runGemCombineAll(character, currentEpoch, botCtx, {
        get isCombiningGems() {
          return isCombiningGems;
        },
        set isCombiningGems(v) {
          isCombiningGems = v;
        }
      });
    } else {
      logInfo("Fusão automática de gemas pausada.");
    }

    if (autoHighTierGems) {
      window.RiftStreamGems.runHighTierGemsLoop(character, currentEpoch, botCtx, {
        get isCombiningHighGems() {
          return isCombiningHighGems;
        },
        set isCombiningHighGems(v) {
          isCombiningHighGems = v;
        }
      });
    } else {
      logInfo("Gemas de tier superior pausadas.");
    }

    if (autoEnhance) {
      window.RiftStreamEnhance.runEquipmentEnhanceLoop(character, currentEpoch, botCtx, {
        get isEnhancingItems() {
          return isEnhancingItems;
        },
        set isEnhancingItems(v) {
          isEnhancingItems = v;
        }
      });
    } else {
      logInfo("Upgrade automático de equipamentos pausado.");
    }

    if (autoStatLevelUp) {
      window.RiftStreamStats.runStatUpgradeLoop(character, currentEpoch, botCtx, {
        get isUpgradingStats() {
          return isUpgradingStats;
        },
        set isUpgradingStats(v) {
          isUpgradingStats = v;
        }
      });
    } else {
      logInfo("Level up automático de stats pausado.");
    }

    if (!Array.isArray(character.items)) return;

    if (!autoFuse) {
      logInfo("Fusão automática de itens pausada; nenhuma fusão disparada.");
      return;
    }

    const batches = window.RiftStreamFusion.buildFusionBatches(character, botCtx);
    if (batches.length === 0) return;

    for (const batch of batches) {
      if (!isEpochCurrent(currentEpoch)) break;
      window.postMessage(
        {
          type: "RIFTSTREAM_TRIGGER_FUSE",
          epoch: currentEpoch,
          slot: batch.slot,
          rarity: batch.rarity,
          payload: {
            itemIds: batch.itemIds,
            scrollItemId: batch.scrollItemId
          }
        },
        "*"
      );
    }
  });
})();
