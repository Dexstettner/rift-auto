(() => {
  const STAT_ORDER = ["str", "vit", "def", "agi", "luk"];
  const DEFAULT_STATS = {
    str: false,
    vit: false,
    def: false,
    agi: false,
    luk: false
  };

  const EQUIPMENT_SLOTS = ["armor", "helmet", "weapon", "ring"];
  const DEFAULT_SLOTS = {
    armor: false,
    helmet: false,
    weapon: false,
    ring: false
  };

  const GEM_ORDER = ["topaz", "sapphire", "ruby", "emerald", "amethyst"];
  const DEFAULT_GEMS = {
    topaz: false,
    sapphire: false,
    ruby: false,
    emerald: false,
    amethyst: false
  };

  const GEM_PT_NAMES = {
    topaz: "Topázio",
    sapphire: "Safira",
    ruby: "Rubi",
    emerald: "Esmeralda",
    amethyst: "Ametista"
  };

  const GEM_TIER_LABELS = {
    1: "Lasca de/da {pedra}",
    2: "{pedra}",
    3: "{pedra} lapidada(o)",
    4: "{pedra} perfeita(o)",
    5: "{pedra} suprema(o)",
    6: "{pedra} prismática(o)"
  };

  const RARITY_LABELS = {
    0: "Comum",
    1: "Incomum",
    2: "Raro",
    3: "Épico",
    4: "Lendário",
    5: "Evento",
    6: "Imortal",
    7: "Arcano",
    8: "Celestial"
  };

  const MIN_RARITY = 0;
  const MAX_RARITY = 8;
  const CELESTIAL_RARITY = 8;

  const LUCK_SCROLL_CONFIGS = [
    {
      key: "supreme_25",
      tier: 3,
      rarity: 7,
      bonus: 0.25,
      label: "Pergaminho Supremo de Sorte (+25%)",
      names: ["pergaminho supremo de sorte"]
    },
    {
      key: "great_20",
      tier: 2,
      rarity: 6,
      bonus: 0.2,
      label: "Grande Pergaminho de Sorte (+20%)",
      names: ["grande pergaminho de sorte"]
    },
    {
      key: "normal_10",
      tier: 1,
      rarity: 4,
      bonus: 0.1,
      label: "Pergaminho de Sorte (+10%)",
      names: ["pergaminho de sorte"]
    }
  ];

  // Pergaminhos de itens só são permitidos em fusões de raridade normalizada >= 3 (Épico/Evento ou superior)
  const MIN_ELIGIBLE_ITEM_SCROLL_RARITY = 3;

  const DEFAULT_ITEM_SCROLL_MAP = {
    3: "any",
    4: "any",
    6: "any",
    7: "any",
    8: "any"
  };

  const DEFAULT_GEM_SCROLL_MAP = {
    supreme: "any",
    prismatic: "any"
  };

  const UPGRADE_AMOUNT = 10;
  const MAX_CONSUMED_PER_BATCH = 3;
  const REQUIRED_LOW_GEM_COUNT = 3;
  const MAX_LOW_GEM_TIER = 3;
  const DEFAULT_MAX_FUSE_RARITY = 3;
  const REQUIRED_HIGH_GEM_COUNT = 4;
  const BACKGROUND_POLL_INTERVAL_MS = 20000;
  const MISSIONS_BACKGROUND_POLL_INTERVAL_MS = 10 * 60 * 1000;
  const FOCUS_DEBOUNCE_MS = 300;
  const INFLIGHT_TTL_MS = 8000;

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

  const TARGET_URL = "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/character";
  const CHARACTER_SWITCH_URL =
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/character/switch";
  const FUSE_ENDPOINT = "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/items/fuse";
  const STAT_UPGRADE_BASE_URL =
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/character/stats";
  const GEM_COMBINE_ALL_URL =
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/gems/combine-all";
  const GEM_SUPREME_URL =
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/gems/supreme";
  const ENHANCE_PREVIEW_URL =
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/items/enhance/preview";
  const ENHANCE_EXECUTE_URL =
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/items/enhance";
  const MISSIONS_URL =
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/missions";
  const MISSIONS_CLAIM_URL =
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/missions/claim";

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

  function clampRarity(value, fallback = DEFAULT_MAX_FUSE_RARITY) {
    const num = Number(value);
    if (Number.isNaN(num)) return fallback;
    return Math.min(MAX_RARITY, Math.max(MIN_RARITY, num));
  }

  function supportsRarityForSlot(rarity, slot) {
    if (typeof rarity !== "number" || Number.isNaN(rarity)) return false;
    if (rarity === CELESTIAL_RARITY) {
      return slot === "weapon";
    }
    return rarity >= MIN_RARITY && rarity < CELESTIAL_RARITY;
  }

  function isItemUnavailable(itemId) {
    if (!itemId) return true;
    return inflightItemIds.has(itemId) || consumedItemIds.has(itemId);
  }

  function markItemsInflight(ids, ttlMs = INFLIGHT_TTL_MS) {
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

  function getRarityName(rarity) {
    if (typeof rarity !== "number" || !(rarity in RARITY_LABELS)) {
      return "Desconhecida";
    }
    return RARITY_LABELS[rarity];
  }

  function formatGemTierLabel(gemType, tier) {
    const stone = GEM_PT_NAMES[gemType] || gemType;
    const template = GEM_TIER_LABELS[tier];
    if (!template) return stone;
    return template.replace("{pedra}", stone);
  }

  function normalizeFusionRarity(rarity, slot = null) {
    if (typeof rarity !== "number" || Number.isNaN(rarity)) return null;
    if (rarity === 5) return 3;
    if (rarity === CELESTIAL_RARITY && slot && slot !== "weapon") {
      return null;
    }
    return rarity;
  }

  function getRequiredCountByFusionBucket(fusionRarity) {
    if (typeof fusionRarity !== "number" || Number.isNaN(fusionRarity)) return null;
    if (fusionRarity >= 0 && fusionRarity <= 1) return 3;
    if (fusionRarity >= 2) return 4;
    return null;
  }

  function formatFusionLabel(slot, fusionRarity) {
    const slotLabel = slot || "?";
    if (fusionRarity === 3) {
      return `${slotLabel} | ${getRarityName(3)} / ${getRarityName(5)}`;
    }
    return `${slotLabel} | ${getRarityName(fusionRarity)}`;
  }

  function resolveLuckScrollConfig(item) {
    if (!item || typeof item !== "object") return null;

    const lowerName = typeof item.name === "string" ? item.name.trim().toLowerCase() : "";
    const isScrollKindOrSlot =
      item.kind === "luckscroll" ||
      item.slot === "consumable" ||
      lowerName.includes("pergaminho") ||
      lowerName.includes("scroll");

    if (!isScrollKindOrSlot) return null;

    for (const cfg of LUCK_SCROLL_CONFIGS) {
      if (cfg.names.includes(lowerName)) return cfg;
    }

    const bonusNum = Number(item.bonus);
    if (!Number.isNaN(bonusNum) && bonusNum > 0) {
      const normalizedBonus = bonusNum > 1 ? bonusNum / 100 : bonusNum;
      const byBonus = LUCK_SCROLL_CONFIGS.find(
        (cfg) => Math.abs(cfg.bonus - normalizedBonus) < 0.001
      );
      if (byBonus) return byBonus;
    }

    const rarityNum = Number(item.rarity);
    if (!Number.isNaN(rarityNum)) {
      const byRarity = LUCK_SCROLL_CONFIGS.find((cfg) => cfg.rarity === rarityNum);
      if (byRarity) return byRarity;
    }

    if (item.kind === "luckscroll" || lowerName.includes("pergaminho de sorte")) {
      return {
        key: "normal_10",
        tier: 1,
        rarity: rarityNum || 4,
        bonus: 0.1,
        label: item.name || "Pergaminho de Sorte",
        names: lowerName ? [lowerName] : []
      };
    }

    return null;
  }

  function extractAvailableScrollPool(characterOrItems) {
    const items = Array.isArray(characterOrItems)
      ? characterOrItems
      : Array.isArray(characterOrItems?.items)
        ? characterOrItems.items
        : [];

    const extraConsumables =
      !Array.isArray(characterOrItems) && Array.isArray(characterOrItems?.consumables)
        ? characterOrItems.consumables
        : [];

    const combined = [...items, ...extraConsumables];
    const pool = [];

    for (const item of combined) {
      if (!item || !item.id || item.equipped === true) continue;
      if (isItemUnavailable(item.id)) continue;

      const cfg = resolveLuckScrollConfig(item);
      if (!cfg) continue;

      const count = Math.max(1, Number(item.count ?? item.quantity ?? 1) || 1);
      pool.push({
        id: item.id,
        name: item.name || cfg.label,
        rarity: Number(item.rarity ?? cfg.rarity),
        bonus: Number(item.bonus ?? cfg.bonus),
        config: cfg,
        remainingCount: count
      });
    }

    pool.sort((a, b) => b.bonus - a.bonus || b.rarity - a.rarity);
    return pool;
  }

  function pickScrollFromPool(pool, allowedScrollKey, reservedCounts) {
    if (!Array.isArray(pool) || pool.length === 0) return null;
    if (!allowedScrollKey || allowedScrollKey === "none") return null;

    const useAny = allowAnyScrollEverywhere || allowedScrollKey === "any";

    for (const entry of pool) {
      if (!entry || !entry.id) continue;
      const alreadyUsed = reservedCounts.get(entry.id) || 0;
      if (alreadyUsed >= entry.remainingCount) continue;

      if (!useAny && entry.config.key !== allowedScrollKey) continue;

      reservedCounts.set(entry.id, alreadyUsed + 1);
      if (alreadyUsed + 1 >= entry.remainingCount) {
        markItemsInflight([entry.id]);
      }
      return entry;
    }

    return null;
  }

  function releaseScrollReservation(scrollId, reservedCounts) {
    if (!scrollId || !reservedCounts) return;
    const prev = reservedCounts.get(scrollId) || 0;
    if (prev <= 1) {
      reservedCounts.delete(scrollId);
      releaseItemsInflight([scrollId]);
    } else {
      reservedCounts.set(scrollId, prev - 1);
    }
  }

  function isItemFusionEligibleForScroll(batchRarity, slot = null) {
    const normalizedBatchRarity = normalizeFusionRarity(batchRarity, slot);
    if (typeof normalizedBatchRarity !== "number") return false;
    if (!supportsRarityForSlot(normalizedBatchRarity, slot)) return false;
    return normalizedBatchRarity >= MIN_ELIGIBLE_ITEM_SCROLL_RARITY;
  }

  function getAllowedScrollForItemFusion(batchRarity, slot = null) {
    if (!useLuckScroll) return "none";
    if (!isItemFusionEligibleForScroll(batchRarity, slot)) return "none";

    const normalizedBatchRarity = normalizeFusionRarity(batchRarity, slot);
    const effectiveMinRarity = Math.max(
      MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
      normalizeFusionRarity(minScrollRarity, slot) ?? MIN_ELIGIBLE_ITEM_SCROLL_RARITY
    );

    if (normalizedBatchRarity < effectiveMinRarity) {
      return "none";
    }

    if (allowAnyScrollEverywhere) return "any";
    return itemScrollMap[normalizedBatchRarity] || "any";
  }

  function getAllowedScrollForHighGem(fromTier) {
    if (!useHighGemLuckScroll) return "none";
    if (allowAnyScrollEverywhere) return "any";
    const stageKey = fromTier === 0 ? "supreme" : "prismatic";
    return gemScrollMap[stageKey] || "any";
  }

  function extractCharacterSnapshot(data) {
    if (!data || typeof data !== "object") return null;
    if (typeof data.gold === "number" && data.statCosts && typeof data.statCosts === "object") {
      return data;
    }
    if (
      data.character &&
      typeof data.character === "object" &&
      typeof data.character.gold === "number" &&
      data.character.statCosts &&
      typeof data.character.statCosts === "object"
    ) {
      return data.character;
    }
    return null;
  }

  function extractGoldOnly(data) {
    if (!data || typeof data !== "object") return null;
    if (typeof data.gold === "number" && !Number.isNaN(data.gold)) return data.gold;
    if (data.character && typeof data.character.gold === "number") return data.character.gold;
    return null;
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

  function isPageUnfocusedOrHidden() {
    if (Boolean(document.hidden)) return true;
    if (typeof document.hasFocus === "function" && !document.hasFocus()) return true;
    return false;
  }

  function triggerBackgroundCharacterPoll() {
    if (isReloadingOn401) return;
    window.postMessage({ type: "RIFTSTREAM_POLL_CHARACTER" }, "*");
  }

  function triggerBackgroundMissionsPoll() {
    if (isReloadingOn401) return;
    window.postMessage({ type: "RIFTSTREAM_POLL_MISSIONS" }, "*");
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

  document.addEventListener("visibilitychange", evaluateBackgroundPolling);
  window.addEventListener("blur", evaluateBackgroundPolling);
  window.addEventListener("focus", evaluateBackgroundPolling);
  setTimeout(applyBackgroundPollingState, 1500);

  function isStatSelectedForRoundRobin(stat) {
    const anyExplicitlySelected = STAT_ORDER.some((k) => Boolean(statsEnabled[k]));
    if (!anyExplicitlySelected) return true;
    return Boolean(statsEnabled[stat]);
  }

  function pickNextAffordableStat(character) {
    const gold = character?.gold;
    const costs = character?.statCosts;
    if (typeof gold !== "number" || Number.isNaN(gold) || !costs || typeof costs !== "object") {
      return null;
    }

    const total = STAT_ORDER.length;
    for (let offset = 0; offset < total; offset++) {
      const idx = (statRoundRobinIndex + offset) % total;
      const stat = STAT_ORDER[idx];

      if (!isStatSelectedForRoundRobin(stat)) continue;

      const cost = costs[stat];
      if (typeof cost !== "number" || Number.isNaN(cost) || cost <= 0) continue;

      if (gold >= cost) {
        statRoundRobinIndex = (idx + 1) % total;
        return { stat, cost, gold };
      }
    }

    return null;
  }

  async function requestStatUpgrade(stat, epoch) {
    return postAndWait(
      "RIFTSTREAM_TRIGGER_STAT_UPGRADE",
      "RIFTSTREAM_STAT_UPGRADE_RESULT",
      {
        stat,
        payload: { amount: UPGRADE_AMOUNT }
      },
      10000,
      epoch
    );
  }

  async function runStatUpgradeLoop(initialCharacter, epoch = characterEpoch) {
    if (!autoStatLevelUp || !isEpochCurrent(epoch)) return;
    if (isUpgradingStats) return;

    let currentCharacter = extractCharacterSnapshot(initialCharacter) || lastCharacterSnapshot;
    if (!currentCharacter) return;

    isUpgradingStats = true;
    try {
      while (autoStatLevelUp && isEpochCurrent(epoch)) {
        const candidate = pickNextAffordableStat(currentCharacter);
        if (!candidate) {
          logInfo("Level up de stats encerrado: sem gold suficiente ou nenhum atributo elegível.", {
            gold: currentCharacter.gold,
            statCosts: currentCharacter.statCosts,
            statsEnabled
          });
          break;
        }

        const result = await requestStatUpgrade(candidate.stat, epoch);
        if (checkUnauthorizedResult(result)) break;
        if (!isEpochCurrent(epoch) || result.aborted) {
          logInfo("Loop de stats interrompido.");
          break;
        }

        const label = `stat ${candidate.stat} (custo ${candidate.cost}, gold ${candidate.gold})`;

        if (result.error) {
          logError(`Falha de rede no upgrade (${label}):`, {
            payload: result.payload,
            error: result.error
          });
          break;
        }

        if (!result.ok) {
          logError(`Upgrade (${label}) retornou erro (HTTP ${result.status}):`, {
            payload: result.payload,
            response: result.body
          });
          break;
        }

        logInfo(`Upgrade (${label}) enviado (HTTP ${result.status}):`, {
          payload: result.payload,
          response: result.body
        });

        const updatedCharacter = extractCharacterSnapshot(result.body);
        if (!updatedCharacter) {
          logInfo(
            "Resposta do upgrade não trouxe snapshot atualizado de gold/statCosts; aguardando próximo GET."
          );
          break;
        }

        currentCharacter = updatedCharacter;
        if (isEpochCurrent(epoch)) {
          lastCharacterSnapshot = updatedCharacter;
        }
      }
    } finally {
      isUpgradingStats = false;
    }
  }

  function resolveGemTypeFromEntry(entry, fallbackKey = null) {
    if (fallbackKey && GEM_ORDER.includes(String(fallbackKey).toLowerCase())) {
      return String(fallbackKey).toLowerCase();
    }
    if (!entry || typeof entry !== "object") return null;

    const candidates = [
      entry.gemType,
      entry.type,
      entry.kind,
      entry.subType,
      entry.stone,
      entry.name
    ]
      .filter((v) => typeof v === "string")
      .map((v) => v.toLowerCase());

    const directMatch = candidates.find((v) => GEM_ORDER.includes(v));
    if (directMatch) return directMatch;

    for (const gemKey of GEM_ORDER) {
      if (candidates.some((c) => c.includes(gemKey))) {
        return gemKey;
      }
    }

    return null;
  }

  function hasLowTierTripleMatch(character) {
    const counts = new Map();
    let hasInspectableEntries = false;

    const recordGem = (gemType, tier, qty) => {
      if (!gemType || !GEM_ORDER.includes(gemType)) return;
      const parsedTier = Number(tier);
      if (Number.isNaN(parsedTier)) return;
      const amount = typeof qty === "number" && !Number.isNaN(qty) ? qty : 1;
      hasInspectableEntries = true;

      if (parsedTier > MAX_LOW_GEM_TIER) return;
      const key = `${gemType}::${parsedTier}`;
      counts.set(key, (counts.get(key) || 0) + amount);
    };

    const rawGems = character?.gems ?? character?.character?.gems;
    if (Array.isArray(rawGems)) {
      for (const g of rawGems) {
        if (!g || typeof g !== "object") continue;
        if (g.equipped === true) continue;
        const gType = resolveGemTypeFromEntry(g);
        const gTier = g.tier ?? g.level ?? g.rarity;
        const gQty = Number(g.count ?? g.quantity ?? g.amount ?? 1);
        recordGem(gType, gTier, gQty);
      }
    } else if (rawGems && typeof rawGems === "object") {
      for (const [key, val] of Object.entries(rawGems)) {
        const gType = resolveGemTypeFromEntry(val, key);
        if (!gType) continue;

        if (Array.isArray(val)) {
          val.forEach((entry, idx) => {
            if (typeof entry === "number") {
              recordGem(gType, idx + 1, entry);
            } else if (entry && typeof entry === "object") {
              recordGem(
                gType,
                entry.tier ?? entry.level ?? idx + 1,
                Number(entry.count ?? entry.quantity ?? entry.amount ?? 1)
              );
            }
          });
        } else if (val && typeof val === "object") {
          for (const [tierKey, qtyVal] of Object.entries(val)) {
            const parsedQty = Number(
              typeof qtyVal === "object" && qtyVal !== null
                ? (qtyVal.count ?? qtyVal.quantity ?? qtyVal.amount ?? 0)
                : qtyVal
            );
            recordGem(gType, tierKey, parsedQty);
          }
        }
      }
    }

    const items = Array.isArray(character?.items)
      ? character.items
      : Array.isArray(character?.character?.items)
        ? character.character.items
        : [];

    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      if (item.equipped === true) continue;
      if (isItemUnavailable(item.id)) continue;

      const isGemSlotOrType =
        item.slot === "gem" ||
        item.type === "gem" ||
        item.kind === "gem" ||
        typeof item.gemType === "string";

      const gType = resolveGemTypeFromEntry(item);
      if (!isGemSlotOrType && !gType) continue;

      const gTier = item.tier ?? item.level ?? item.rarity;
      const gQty = Number(item.count ?? item.quantity ?? item.amount ?? 1);
      recordGem(gType, gTier, gQty);
    }

    if (!hasInspectableEntries) {
      return { shouldRun: true, inspected: false, matches: [] };
    }

    const matches = [];
    for (const [key, qty] of counts.entries()) {
      if (qty >= REQUIRED_LOW_GEM_COUNT) {
        const [gemType, tierStr] = key.split("::");
        matches.push({ gemType, tier: Number(tierStr), qty });
      }
    }

    return {
      shouldRun: matches.length > 0,
      inspected: true,
      matches
    };
  }

  async function runGemCombineAll(character, epoch = characterEpoch) {
    if (!autoGemCombine || !isEpochCurrent(epoch)) return;
    if (isCombiningGems) return;

    const check = hasLowTierTripleMatch(character || lastCharacterSnapshot);
    if (!check.shouldRun) {
      logInfo(
        `Combine-all de gemas (baixo tier) ignorado: necessário ao menos ${REQUIRED_LOW_GEM_COUNT} gemas iguais de tier até ${MAX_LOW_GEM_TIER}.`
      );
      return;
    }

    if (check.inspected) {
      logInfo("Gemas de baixo tier elegíveis para combine-all encontradas:", check.matches);
    }

    isCombiningGems = true;
    try {
      const preview = await postAndWait(
        "RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW",
        "RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW_RESULT",
        {},
        10000,
        epoch
      );

      if (checkUnauthorizedResult(preview)) return;
      if (!isEpochCurrent(epoch) || preview.aborted) {
        logInfo("Combine-all de gemas interrompido.");
        return;
      }

      if (preview.error) {
        logError("Falha de rede ao consultar combine-all de gemas:", preview.error);
        return;
      }

      if (!preview.ok) {
        logError(`GET combine-all de gemas retornou erro (HTTP ${preview.status}):`, preview.body);
        return;
      }

      const info = preview.body && typeof preview.body === "object" ? preview.body : null;
      const merges = typeof info?.merges === "number" ? info.merges : 0;
      const cost = typeof info?.cost === "number" ? info.cost : 0;
      const canAfford = Boolean(info?.canAfford);

      logInfo("Preview combine-all de gemas:", { cost, merges, canAfford, raw: info });

      if (!canAfford || merges <= 0) {
        logInfo("Nenhuma fusão de gemas executada (canAfford ou merges insuficientes).");
        return;
      }

      const snap = extractCharacterSnapshot(character) || lastCharacterSnapshot;
      if (snap && typeof snap.gold === "number" && cost > 0 && snap.gold < cost) {
        logInfo("Fusão de gemas ignorada: gold do personagem abaixo do custo informado.", {
          gold: snap.gold,
          cost
        });
        return;
      }

      const execResult = await postAndWait(
        "RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE",
        "RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE_RESULT",
        {},
        10000,
        epoch
      );

      if (checkUnauthorizedResult(execResult)) return;
      if (!isEpochCurrent(epoch) || execResult.aborted) {
        logInfo("Execução de combine-all interrompida.");
        return;
      }

      if (execResult.error) {
        logError("Falha de rede ao executar POST combine-all de gemas:", execResult.error);
        return;
      }

      if (execResult.ok) {
        logInfo(`Fusão de gemas (combine-all) executada (HTTP ${execResult.status}):`, {
          preview: info,
          response: execResult.body
        });
      } else {
        logError(`POST combine-all de gemas retornou erro (HTTP ${execResult.status}):`, {
          preview: info,
          response: execResult.body
        });
      }
    } finally {
      isCombiningGems = false;
    }
  }

  function hasAnyExplicitHighGemSelected() {
    return GEM_ORDER.some((k) => Boolean(highGemsEnabled[k]));
  }

  function isHighGemSelectedForRoundRobin(gemType) {
    if (!hasAnyExplicitHighGemSelected()) return true;
    return Boolean(highGemsEnabled[gemType]);
  }

  function collectGemInventoryMap(character) {
    const entries = new Map();
    let hasInspectableGems = false;

    const addEntry = (type, tier, qty, meta = {}) => {
      if (!type || typeof tier !== "number" || Number.isNaN(tier)) return;
      const normalizedType = String(type).toLowerCase();
      const amount = typeof qty === "number" && !Number.isNaN(qty) ? qty : 1;
      const key = `${normalizedType}::${tier}`;
      const existing = entries.get(key) || {
        type: normalizedType,
        tier,
        count: 0,
        combineCost: null,
        name: null
      };
      existing.count += amount;
      if (typeof meta.combineCost === "number" && !Number.isNaN(meta.combineCost)) {
        existing.combineCost = meta.combineCost;
      }
      if (typeof meta.name === "string" && meta.name.trim()) {
        existing.name = meta.name.trim();
      }
      entries.set(key, existing);
      hasInspectableGems = true;
    };

    const rawGems = character?.gems ?? character?.character?.gems;
    if (Array.isArray(rawGems)) {
      for (const g of rawGems) {
        if (!g || typeof g !== "object") continue;
        const gType = g.type || g.gemType || g.kind;
        const gTier = Number(g.tier ?? g.level ?? g.rarity);
        const gQty = Number(g.count ?? g.quantity ?? g.amount ?? 1);
        addEntry(gType, gTier, gQty, {
          combineCost: g.combineCost,
          name: g.name
        });
      }
    } else if (rawGems && typeof rawGems === "object") {
      for (const [key, val] of Object.entries(rawGems)) {
        const lowerKey = key.toLowerCase();
        if (GEM_ORDER.includes(lowerKey)) {
          if (Array.isArray(val)) {
            val.forEach((entry, idx) => {
              if (typeof entry === "number") {
                addEntry(lowerKey, idx + 1, entry);
              } else if (entry && typeof entry === "object") {
                addEntry(
                  lowerKey,
                  Number(entry.tier ?? entry.level ?? idx + 1),
                  Number(entry.count ?? entry.quantity ?? entry.amount ?? 1),
                  { combineCost: entry.combineCost, name: entry.name }
                );
              }
            });
          } else if (val && typeof val === "object") {
            for (const [tierKey, qtyVal] of Object.entries(val)) {
              const parsedTier = Number(tierKey);
              const isObj = typeof qtyVal === "object" && qtyVal !== null;
              const parsedQty = Number(
                isObj ? (qtyVal.count ?? qtyVal.quantity ?? qtyVal.amount ?? 0) : qtyVal
              );
              addEntry(lowerKey, parsedTier, parsedQty, isObj ? qtyVal : {});
            }
          }
        }
      }
    }

    return { hasInspectableGems, entries };
  }

  function getRequiredInventoryTierForSupremeFromTier(fromTier) {
    if (fromTier === 0) return 4;
    if (fromTier === 5) return 5;
    return null;
  }

  async function runHighTierGemsLoop(character, epoch = characterEpoch) {
    if (!autoHighTierGems || !isEpochCurrent(epoch)) return;
    if (isCombiningHighGems) return;

    isCombiningHighGems = true;
    try {
      const tiersToAttempt = [0, 5];
      const totalGems = GEM_ORDER.length;
      const snap = extractCharacterSnapshot(character) || lastCharacterSnapshot;
      let currentGold = typeof snap?.gold === "number" ? snap.gold : null;
      const { hasInspectableGems, entries } = collectGemInventoryMap(
        character || lastCharacterSnapshot
      );
      const scrollPool = extractAvailableScrollPool(character || lastCharacterSnapshot);
      const reservedScrollCounts = new Map();
      const explicitFilter = hasAnyExplicitHighGemSelected();
      const startIndex = highGemRoundRobinIndex;
      let nextRoundRobinIndex = (startIndex + 1) % totalGems;

      for (let offset = 0; offset < totalGems; offset++) {
        if (!autoHighTierGems || !isEpochCurrent(epoch)) break;

        const idx = (startIndex + offset) % totalGems;
        const gemType = GEM_ORDER[idx];

        if (!isHighGemSelectedForRoundRobin(gemType)) {
          if (explicitFilter) {
            logInfo(
              `Gema [${GEM_PT_NAMES[gemType] || gemType}] pulada: não selecionada no filtro de gemas de tier superior.`
            );
          }
          continue;
        }

        for (const fromTier of tiersToAttempt) {
          if (!autoHighTierGems || !isEpochCurrent(epoch)) break;

          const invTier = getRequiredInventoryTierForSupremeFromTier(fromTier);
          const gemEntry =
            typeof invTier === "number" ? entries.get(`${gemType}::${invTier}`) : null;
          const sourceName =
            gemEntry?.name ||
            (typeof invTier === "number"
              ? formatGemTierLabel(gemType, invTier)
              : GEM_PT_NAMES[gemType] || gemType);
          const targetName =
            fromTier === 0
              ? formatGemTierLabel(gemType, 5)
              : formatGemTierLabel(gemType, 6);
          const stageLabel = `${REQUIRED_HIGH_GEM_COUNT}x ${sourceName} -> ${targetName}`;

          if (hasInspectableGems && typeof invTier === "number") {
            const available = gemEntry?.count || 0;
            if (available < REQUIRED_HIGH_GEM_COUNT) {
              logInfo(
                `Gema [${stageLabel}] pulada (tier ${invTier}): disponíveis=${available}, necessárias=${REQUIRED_HIGH_GEM_COUNT}${currentGold !== null ? `, gold=${currentGold}` : ""}.`
              );
              continue;
            }
          }

          const combineCost =
            typeof gemEntry?.combineCost === "number" ? gemEntry.combineCost : null;
          if (currentGold !== null && combineCost !== null && currentGold < combineCost) {
            logInfo(
              `Gema [${stageLabel}] pulada: gold insuficiente (custo=${combineCost}, disponível=${currentGold}).`
            );
            continue;
          }

          const allowedScrollKey = getAllowedScrollForHighGem(fromTier);
          const pickedScroll = pickScrollFromPool(
            scrollPool,
            allowedScrollKey,
            reservedScrollCounts
          );
          const scrollItemId = pickedScroll ? pickedScroll.id : null;

          const payload = {
            type: gemType,
            scrollItemId,
            fromTier
          };

          const scrollNote = pickedScroll ? ` [scroll: ${pickedScroll.name}]` : "";
          const res = await postAndWait(
            "RIFTSTREAM_GEM_SUPREME_EXECUTE",
            "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT",
            { payload },
            10000,
            epoch
          );

          if (checkUnauthorizedResult(res)) {
            if (scrollItemId) releaseScrollReservation(scrollItemId, reservedScrollCounts);
            return;
          }

          if (!isEpochCurrent(epoch) || res.aborted) {
            if (scrollItemId) releaseScrollReservation(scrollItemId, reservedScrollCounts);
            logInfo("Loop de gemas tier alto interrompido.");
            return;
          }

          if (res.error) {
            if (scrollItemId) releaseScrollReservation(scrollItemId, reservedScrollCounts);
            logError(`Falha de rede na fusão de gema [${stageLabel}]${scrollNote}:`, res.error);
          } else if (res.ok) {
            if (scrollItemId) markItemsConsumed([scrollItemId]);
            if (currentGold !== null && combineCost !== null) {
              currentGold = Math.max(0, currentGold - combineCost);
            }
            nextRoundRobinIndex = (idx + 1) % totalGems;
            logInfo(`Fusão de gema [${stageLabel}]${scrollNote} enviada (HTTP ${res.status}):`, {
              payload,
              response: res.body
            });
          } else {
            if (scrollItemId) releaseScrollReservation(scrollItemId, reservedScrollCounts);
            logInfo(
              `Gema [${stageLabel}]${scrollNote} não fundida/falhou (HTTP ${res.status}${currentGold !== null ? `, gold=${currentGold}` : ""}):`,
              res.body
            );
          }
        }
      }

      if (isEpochCurrent(epoch)) {
        highGemRoundRobinIndex = nextRoundRobinIndex;
      }
    } finally {
      isCombiningHighGems = false;
    }
  }

  function isSlotSelectedForEnhance(slot) {
    const anyExplicitlySelected = EQUIPMENT_SLOTS.some((k) => Boolean(enhanceSlotsEnabled[k]));
    if (!anyExplicitlySelected) return true;
    return Boolean(enhanceSlotsEnabled[slot]);
  }

  function getEquippedTargets(items) {
    if (!Array.isArray(items)) return [];
    const bySlot = new Map();
    for (const item of items) {
      if (!item || !item.id || item.equipped !== true) continue;
      if (consumedItemIds.has(item.id)) continue;
      if (!EQUIPMENT_SLOTS.includes(item.slot)) continue;
      if (!isSlotSelectedForEnhance(item.slot)) continue;
      if (!bySlot.has(item.slot)) {
        bySlot.set(item.slot, item);
      }
    }
    return EQUIPMENT_SLOTS.map((slot) => bySlot.get(slot)).filter(Boolean);
  }

  function pickAvailableConsumedItems(items, targetItem, usedConsumedIds) {
    if (!Array.isArray(items) || !targetItem || !targetItem.id || !targetItem.slot) return [];
    const consumedItems = [];

    for (const item of items) {
      if (!item || !item.id) continue;
      if (item.id === targetItem.id) continue;
      if (item.equipped === true) continue;
      if (item.favorite === true) continue;
      if (item.slot !== targetItem.slot) continue;
      if (resolveLuckScrollConfig(item)) continue;
      if (isItemUnavailable(item.id) || usedConsumedIds.has(item.id)) continue;

      const rarity = Number(item.rarity);
      if (Number.isNaN(rarity) || rarity > maxConsumedRarity) continue;
      if (!supportsRarityForSlot(rarity, item.slot)) continue;

      consumedItems.push(item);
      if (consumedItems.length >= MAX_CONSUMED_PER_BATCH) break;
    }

    return consumedItems;
  }

  async function runEquipmentEnhanceLoop(character, epoch = characterEpoch) {
    if (!autoEnhance || !isEpochCurrent(epoch)) return;
    if (isEnhancingItems) return;

    const items = Array.isArray(character?.items) ? character.items : null;
    let currentGold = extractGoldOnly(character) ?? extractGoldOnly(lastCharacterSnapshot);
    if (!items || typeof currentGold !== "number" || Number.isNaN(currentGold)) return;

    const targets = getEquippedTargets(items);
    if (targets.length === 0) return;

    isEnhancingItems = true;
    const usedConsumedIds = new Set();

    try {
      while (autoEnhance && isEpochCurrent(epoch)) {
        let executedInPass = false;

        for (let offset = 0; offset < targets.length; offset++) {
          if (!autoEnhance || !isEpochCurrent(epoch)) break;

          const idx = (enhanceRoundRobinIndex + offset) % targets.length;
          const target = targets[idx];
          const consumedItems = pickAvailableConsumedItems(items, target, usedConsumedIds);

          if (consumedItems.length === 0) continue;

          const payload = {
            targetId: target.id,
            donorIds: consumedItems.map((d) => d.id)
          };

          const previewRes = await postAndWait(
            "RIFTSTREAM_ENHANCE_PREVIEW",
            "RIFTSTREAM_ENHANCE_PREVIEW_RESULT",
            { payload },
            10000,
            epoch
          );

          if (checkUnauthorizedResult(previewRes)) return;
          if (!isEpochCurrent(epoch) || previewRes.aborted) {
            logInfo("Enhance interrompido.");
            return;
          }

          if (previewRes.error || !previewRes.ok || !previewRes.body) {
            logError(
              `Falha no preview de enhance (${target.slot} - ${target.name || target.id}):`,
              previewRes.error || previewRes.body
            );
            continue;
          }

          const preview = previewRes.body;
          const cost = typeof preview.gold === "number" ? preview.gold : 0;

          logInfo(
            `Preview enhance [${target.slot}] ${target.name || target.id}: custo=${cost}, gold=${currentGold}, consumidos=${consumedItems.length} (slot=${target.slot})`,
            preview
          );

          if (currentGold < cost) {
            logInfo(
              `Gold insuficiente para enhance em [${target.slot}] (necessário ${cost}, disponível ${currentGold}).`
            );
            continue;
          }

          markItemsInflight(payload.donorIds);
          const execRes = await postAndWait(
            "RIFTSTREAM_ENHANCE_EXECUTE",
            "RIFTSTREAM_ENHANCE_EXECUTE_RESULT",
            { payload },
            10000,
            epoch
          );

          if (checkUnauthorizedResult(execRes)) {
            releaseItemsInflight(payload.donorIds);
            return;
          }

          if (!isEpochCurrent(epoch) || execRes.aborted) {
            releaseItemsInflight(payload.donorIds);
            logInfo("Execução de enhance interrompida.");
            return;
          }

          if (execRes.error || !execRes.ok) {
            releaseItemsInflight(payload.donorIds);
            logError(
              `Falha ao executar enhance (${target.slot} - ${target.name || target.id}):`,
              execRes.error || execRes.body
            );
            continue;
          }

          markItemsConsumed(payload.donorIds);
          payload.donorIds.forEach((id) => usedConsumedIds.add(id));
          currentGold = Math.max(0, currentGold - cost);
          enhanceRoundRobinIndex = (idx + 1) % targets.length;
          executedInPass = true;

          if (
            isEpochCurrent(epoch) &&
            lastCharacterSnapshot &&
            typeof lastCharacterSnapshot.gold === "number"
          ) {
            lastCharacterSnapshot = {
              ...lastCharacterSnapshot,
              gold: currentGold
            };
          }

          logInfo(
            `Enhance executado [${target.slot}] ${target.name || target.id} (custo ${cost}, gold restante ~${currentGold}):`,
            execRes.body
          );
        }

        if (!executedInPass) {
          logInfo(
            `Ciclo de enhance encerrado (gold=${currentGold}, raridade máx consumidos=${getRarityName(maxConsumedRarity)}).`
          );
          break;
        }
      }
    } finally {
      isEnhancingItems = false;
    }
  }

  function extractClaimableMissionsFromData(data) {
    if (!data || typeof data !== "object") return [];
    const daily = Array.isArray(data?.daily) ? data.daily : [];
    const weekly = Array.isArray(data?.weekly) ? data.weekly : [];
    const allMissions = [...daily, ...weekly];

    return allMissions.filter(
      (m) => m && m.done === true && m.claimed === false && m.period && typeof m.slot === "number"
    );
  }

  async function claimMissionList(claimable, epoch = characterEpoch) {
    if (!Array.isArray(claimable) || claimable.length === 0) {
      logInfo("Nenhuma missão pronta para resgate (done=true e claimed=false).");
      return;
    }

    for (const mission of claimable) {
      if (!isEpochCurrent(epoch)) {
        logInfo("Resgate de missões interrompido.");
        return;
      }

      const payload = {
        period: mission.period,
        slot: mission.slot
      };

      const claimRes = await postAndWait(
        "RIFTSTREAM_MISSIONS_CLAIM",
        "RIFTSTREAM_MISSIONS_CLAIM_RESULT",
        { payload },
        10000,
        epoch
      );

      if (checkUnauthorizedResult(claimRes)) return;
      if (!isEpochCurrent(epoch) || claimRes.aborted) {
        logInfo("Resgate de missão interrompido.");
        return;
      }

      if (claimRes.error || !claimRes.ok) {
        logError(
          `Falha ao resgatar missão [${mission.period}:${mission.slot}] ${mission.title || ""}:`,
          claimRes.error || claimRes.body
        );
      } else {
        logInfo(
          `Missão resgatada [${mission.period}:${mission.slot}] ${mission.title || ""}:`,
          claimRes.body
        );
      }
    }
  }

  async function runAutoMissions(preFetchedMissionsData = null, epoch = characterEpoch) {
    if (!autoMissions || !isEpochCurrent(epoch)) return;
    if (isClaimingMissions) return;

    isClaimingMissions = true;
    try {
      let data = preFetchedMissionsData;
      if (!data) {
        const fetchRes = await postAndWait(
          "RIFTSTREAM_MISSIONS_FETCH",
          "RIFTSTREAM_MISSIONS_FETCH_RESULT",
          {},
          10000,
          epoch
        );

        if (checkUnauthorizedResult(fetchRes)) return;
        if (!isEpochCurrent(epoch) || fetchRes.aborted) {
          logInfo("Busca de missões interrompida.");
          return;
        }

        if (fetchRes.error || !fetchRes.ok || !fetchRes.body) {
          logError("Falha ao buscar missões (GET /api/missions):", fetchRes.error || fetchRes.body);
          return;
        }
        data = fetchRes.body;
      }

      const claimable = extractClaimableMissionsFromData(data);
      await claimMissionList(claimable, epoch);
    } finally {
      isClaimingMissions = false;
    }
  }

  function buildFusionBatches(characterOrItems) {
    const items = Array.isArray(characterOrItems)
      ? characterOrItems
      : Array.isArray(characterOrItems?.items)
        ? characterOrItems.items
        : [];

    const groupedBySlotAndRarity = new Map();
    const clampedMaxFuse = clampRarity(maxFuseRarity, DEFAULT_MAX_FUSE_RARITY);

    for (const item of items) {
      if (!item || !item.id || !item.slot) continue;
      if (item.equipped === true) continue;
      if (resolveLuckScrollConfig(item)) continue;
      if (isItemUnavailable(item.id)) continue;

      const rawRarity = Number(item.rarity);
      if (Number.isNaN(rawRarity)) continue;
      if (!supportsRarityForSlot(rawRarity, item.slot)) continue;

      const effectiveSlotMax =
        item.slot === "weapon"
          ? clampedMaxFuse
          : Math.min(clampedMaxFuse, CELESTIAL_RARITY - 1);

      const fusionRarity = normalizeFusionRarity(rawRarity, item.slot);
      if (typeof fusionRarity !== "number" || fusionRarity > effectiveSlotMax) continue;

      const requiredCount = getRequiredCountByFusionBucket(fusionRarity);
      if (!requiredCount) continue;

      const groupKey = `${item.slot}::${fusionRarity}`;
      if (!groupedBySlotAndRarity.has(groupKey)) {
        groupedBySlotAndRarity.set(groupKey, {
          slot: item.slot,
          rarity: fusionRarity,
          requiredCount,
          items: []
        });
      }

      groupedBySlotAndRarity.get(groupKey).items.push(item);
    }

    const scrollPool = extractAvailableScrollPool(characterOrItems);
    const reservedScrollCounts = new Map();
    const batches = [];

    for (const group of groupedBySlotAndRarity.values()) {
      const availableGroupItems = group.items.filter((i) => !isItemUnavailable(i.id));
      if (availableGroupItems.length >= group.requiredCount) {
        const selected = availableGroupItems.slice(0, group.requiredCount);
        const selectedIds = selected.map((i) => i.id);

        markItemsInflight(selectedIds);

        let scrollItemId = null;
        let scrollName = null;
        const allowedScrollKey = getAllowedScrollForItemFusion(group.rarity, group.slot);
        const pickedScroll = pickScrollFromPool(
          scrollPool,
          allowedScrollKey,
          reservedScrollCounts
        );
        if (pickedScroll) {
          scrollItemId = pickedScroll.id;
          scrollName = pickedScroll.name;
        }

        batches.push({
          slot: group.slot,
          rarity: group.rarity,
          itemIds: selectedIds,
          scrollItemId,
          scrollName
        });
      }
    }

    return batches;
  }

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
        runGemCombineAll(lastCharacterSnapshot, characterEpoch);
      }
    }

    if (changes.autoHighTierGems) {
      autoHighTierGems = Boolean(changes.autoHighTierGems.newValue);
      logInfo(`Gemas de tier superior alteradas para: ${autoHighTierGems}`);
      if (autoHighTierGems && lastCharacterSnapshot && !isReloadingOn401) {
        runHighTierGemsLoop(lastCharacterSnapshot, characterEpoch);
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
        runStatUpgradeLoop(lastCharacterSnapshot, characterEpoch);
      }
    }

    if (changes.statsEnabled) {
      statsEnabled = { ...DEFAULT_STATS, ...(changes.statsEnabled.newValue || {}) };
      logInfo("Atributos habilitados para level up atualizados:", statsEnabled);
      if (autoStatLevelUp && lastCharacterSnapshot && !isReloadingOn401) {
        runStatUpgradeLoop(lastCharacterSnapshot, characterEpoch);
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
      const epochAtArrival =
        typeof msg.epoch === "number" ? msg.epoch : characterEpoch;
      if (!isEpochCurrent(epochAtArrival)) {
        logInfo("GET /api/missions de epoch obsoleta ignorado.");
        return;
      }
      logInfo(`GET /api/missions interceptado (${msg.source || "page"}):`, msg.payload);
      if (autoMissions) {
        runAutoMissions(msg.payload, epochAtArrival);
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
    logInfo(
      `Character recebido (${msg.source || "page"}, epoch=${currentEpoch}):`,
      msg.payload
    );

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
      runGemCombineAll(character, currentEpoch);
    } else {
      logInfo("Fusão automática de gemas pausada.");
    }

    if (autoHighTierGems) {
      runHighTierGemsLoop(character, currentEpoch);
    } else {
      logInfo("Gemas de tier superior pausadas.");
    }

    if (autoEnhance) {
      runEquipmentEnhanceLoop(character, currentEpoch);
    } else {
      logInfo("Upgrade automático de equipamentos pausado.");
    }

    if (autoStatLevelUp) {
      runStatUpgradeLoop(character, currentEpoch);
    } else {
      logInfo("Level up automático de stats pausado.");
    }

    if (!Array.isArray(character.items)) return;

    if (!autoFuse) {
      logInfo("Fusão automática de itens pausada; nenhuma fusão disparada.");
      return;
    }

    const batches = buildFusionBatches(character);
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