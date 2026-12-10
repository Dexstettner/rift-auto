const STAT_KEYS = ["str", "vit", "def", "agi", "luk"];
const DEFAULT_STATS = {
  str: false,
  vit: false,
  def: false,
  agi: false,
  luk: false
};

const SLOT_KEYS = ["armor", "helmet", "weapon", "ring"];
const DEFAULT_SLOTS = {
  armor: false,
  helmet: false,
  weapon: false,
  ring: false
};

const GEM_KEYS = ["topaz", "sapphire", "ruby", "emerald", "amethyst"];
const DEFAULT_GEMS = {
  topaz: false,
  sapphire: false,
  ruby: false,
  emerald: false,
  amethyst: false
};

const MIN_RARITY = 0;
const MAX_RARITY = 8;
const CELESTIAL_RARITY = 8;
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

const DEFAULT_POPUP_SCALE = 100;
const MIN_POPUP_SCALE = 90;
const MAX_POPUP_SCALE = 130;
const BASE_POPUP_WIDTH = 340;
const BASE_POPUP_PADDING = 24;
const DEFAULT_MAX_FUSE_RARITY = 3;

const popupScaleRange = document.getElementById("popupScaleRange");
const popupScaleValue = document.getElementById("popupScaleValue");
const autoFuseToggle = document.getElementById("autoFuseToggle");
const maxFuseRaritySelect = document.getElementById("maxFuseRaritySelect");
const useLuckScrollToggle = document.getElementById("useLuckScrollToggle");
const minScrollRaritySelect = document.getElementById("minScrollRaritySelect");
const useHighGemLuckScrollToggle = document.getElementById("useHighGemLuckScrollToggle");
const allowAnyScrollEverywhereToggle = document.getElementById("allowAnyScrollEverywhereToggle");
const autoGemToggle = document.getElementById("autoGemToggle");
const autoHighGemToggle = document.getElementById("autoHighGemToggle");
const autoEnhanceToggle = document.getElementById("autoEnhanceToggle");
const maxConsumedRaritySelect = document.getElementById("maxConsumedRaritySelect");
const autoStatToggle = document.getElementById("autoStatToggle");
const autoMissionsToggle = document.getElementById("autoMissionsToggle");
const debugToggle = document.getElementById("debugToggle");

const statCheckboxes = Array.from(document.querySelectorAll('input[type="checkbox"][data-stat]'));
const slotCheckboxes = Array.from(document.querySelectorAll('input[type="checkbox"][data-slot]'));
const gemCheckboxes = Array.from(document.querySelectorAll('input[type="checkbox"][data-gem]'));
const itemScrollSelects = Array.from(document.querySelectorAll("select[data-item-scroll-rarity]"));
const gemScrollSelects = Array.from(document.querySelectorAll("select[data-gem-scroll-stage]"));

function clampScale(value) {
  const num = Number(value);
  if (Number.isNaN(num)) return DEFAULT_POPUP_SCALE;
  return Math.min(MAX_POPUP_SCALE, Math.max(MIN_POPUP_SCALE, num));
}

function clampRarity(value, fallback = DEFAULT_MAX_FUSE_RARITY) {
  const num = Number(value);
  if (Number.isNaN(num)) return fallback;
  return Math.min(MAX_RARITY, Math.max(MIN_RARITY, num));
}

function normalizeScrollRarity(value) {
  const num = Number(value);
  if (Number.isNaN(num)) return MIN_ELIGIBLE_ITEM_SCROLL_RARITY;
  const clamped = clampRarity(num, MIN_ELIGIBLE_ITEM_SCROLL_RARITY);
  const normalized = clamped === 5 ? 3 : clamped;
  return Math.max(MIN_ELIGIBLE_ITEM_SCROLL_RARITY, normalized);
}

function applyPopupScale(scalePercent) {
  const clamped = clampScale(scalePercent);
  const factor = clamped / 100;
  document.documentElement.style.setProperty("--popup-scale", String(factor));

  const scaler = document.getElementById("popupScaler");
  if (scaler) {
    document.body.style.width = `${Math.round(BASE_POPUP_WIDTH * factor + BASE_POPUP_PADDING)}px`;
  }

  if (popupScaleRange) popupScaleRange.value = String(clamped);
  if (popupScaleValue) popupScaleValue.textContent = `${clamped}%`;
}

function getMapStateFromDom(checkboxes, attrName, defaultMap) {
  const result = { ...defaultMap };
  for (const cb of checkboxes) {
    const key = cb.dataset[attrName];
    if (key && key in result) {
      result[key] = Boolean(cb.checked);
    }
  }
  return result;
}

function getItemScrollMapFromDom() {
  const result = { ...DEFAULT_ITEM_SCROLL_MAP };
  for (const sel of itemScrollSelects) {
    const rarityKey = sel.dataset.itemScrollRarity;
    if (rarityKey && rarityKey in result) {
      result[rarityKey] = sel.value || "any";
    }
  }
  return result;
}

function getGemScrollMapFromDom() {
  const result = { ...DEFAULT_GEM_SCROLL_MAP };
  for (const sel of gemScrollSelects) {
    const stageKey = sel.dataset.gemScrollStage;
    if (stageKey && stageKey in result) {
      result[stageKey] = sel.value || "any";
    }
  }
  return result;
}

function renderState(state) {
  applyPopupScale(state.popupScale ?? DEFAULT_POPUP_SCALE);
  if (autoFuseToggle) autoFuseToggle.checked = Boolean(state.autoFuse);
  if (maxFuseRaritySelect) {
    maxFuseRaritySelect.value = String(clampRarity(state.maxFuseRarity, DEFAULT_MAX_FUSE_RARITY));
  }
  if (useLuckScrollToggle) useLuckScrollToggle.checked = Boolean(state.useLuckScroll);
  if (minScrollRaritySelect) {
    minScrollRaritySelect.value = String(normalizeScrollRarity(state.minScrollRarity));
  }
  if (useHighGemLuckScrollToggle) {
    useHighGemLuckScrollToggle.checked = Boolean(state.useHighGemLuckScroll);
  }
  if (allowAnyScrollEverywhereToggle) {
    allowAnyScrollEverywhereToggle.checked = Boolean(state.allowAnyScrollEverywhere);
  }
  if (autoGemToggle) autoGemToggle.checked = Boolean(state.autoGemCombine);
  if (autoHighGemToggle) autoHighGemToggle.checked = Boolean(state.autoHighTierGems);
  if (autoEnhanceToggle) autoEnhanceToggle.checked = Boolean(state.autoEnhance);
  if (maxConsumedRaritySelect) {
    maxConsumedRaritySelect.value = String(clampRarity(state.maxDonorRarity, 1));
  }
  if (autoStatToggle) autoStatToggle.checked = Boolean(state.autoStatLevelUp);
  if (autoMissionsToggle) autoMissionsToggle.checked = Boolean(state.autoMissions);
  if (debugToggle) debugToggle.checked = Boolean(state.debug);

  for (const cb of statCheckboxes) {
    cb.checked = Boolean(state.statsEnabled?.[cb.dataset.stat]);
  }
  for (const cb of slotCheckboxes) {
    cb.checked = Boolean(state.enhanceSlotsEnabled?.[cb.dataset.slot]);
  }
  for (const cb of gemCheckboxes) {
    cb.checked = Boolean(state.highGemsEnabled?.[cb.dataset.gem]);
  }
  for (const sel of itemScrollSelects) {
    const k = sel.dataset.itemScrollRarity;
    sel.value = state.itemScrollMap?.[k] || DEFAULT_ITEM_SCROLL_MAP[k] || "any";
  }
  for (const sel of gemScrollSelects) {
    const k = sel.dataset.gemScrollStage;
    sel.value = state.gemScrollMap?.[k] || DEFAULT_GEM_SCROLL_MAP[k] || "any";
  }
}

function loadState() {
  chrome.storage.local.get(
    {
      popupScale: DEFAULT_POPUP_SCALE,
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
      if (chrome.runtime.lastError) return;

      renderState({
        popupScale: clampScale(stored.popupScale),
        autoFuse: Boolean(stored.autoFuse),
        maxFuseRarity: clampRarity(stored.maxFuseRarity, DEFAULT_MAX_FUSE_RARITY),
        useLuckScroll: Boolean(stored.useLuckScroll),
        minScrollRarity: normalizeScrollRarity(stored.minScrollRarity),
        useHighGemLuckScroll: Boolean(stored.useHighGemLuckScroll),
        allowAnyScrollEverywhere: Boolean(stored.allowAnyScrollEverywhere),
        itemScrollMap: { ...DEFAULT_ITEM_SCROLL_MAP, ...(stored.itemScrollMap || {}) },
        gemScrollMap: { ...DEFAULT_GEM_SCROLL_MAP, ...(stored.gemScrollMap || {}) },
        autoGemCombine: Boolean(stored.autoGemCombine),
        autoHighTierGems: Boolean(stored.autoHighTierGems),
        highGemsEnabled: { ...DEFAULT_GEMS, ...(stored.highGemsEnabled || {}) },
        autoEnhance: Boolean(stored.autoEnhance),
        enhanceSlotsEnabled: { ...DEFAULT_SLOTS, ...(stored.enhanceSlotsEnabled || {}) },
        maxDonorRarity: clampRarity(stored.maxDonorRarity, 1),
        autoStatLevelUp: Boolean(stored.autoStatLevelUp),
        statsEnabled: { ...DEFAULT_STATS, ...(stored.statsEnabled || {}) },
        autoMissions: Boolean(stored.autoMissions),
        debug: Boolean(stored.debug)
      });
    }
  );
}

let saveQueue = Promise.resolve();

function persistCurrentState() {
  const currentScale = clampScale(popupScaleRange?.value);
  const currentMaxFuseRarity = clampRarity(maxFuseRaritySelect?.value, DEFAULT_MAX_FUSE_RARITY);
  const currentMinScrollRarity = normalizeScrollRarity(minScrollRaritySelect?.value);
  const currentMaxDonorRarity = clampRarity(maxConsumedRaritySelect?.value, 1);

  const nextState = {
    popupScale: currentScale,
    autoFuse: Boolean(autoFuseToggle?.checked),
    maxFuseRarity: currentMaxFuseRarity,
    useLuckScroll: Boolean(useLuckScrollToggle?.checked),
    minScrollRarity: currentMinScrollRarity,
    useHighGemLuckScroll: Boolean(useHighGemLuckScrollToggle?.checked),
    allowAnyScrollEverywhere: Boolean(allowAnyScrollEverywhereToggle?.checked),
    itemScrollMap: getItemScrollMapFromDom(),
    gemScrollMap: getGemScrollMapFromDom(),
    autoGemCombine: Boolean(autoGemToggle?.checked),
    autoHighTierGems: Boolean(autoHighGemToggle?.checked),
    highGemsEnabled: getMapStateFromDom(gemCheckboxes, "gem", DEFAULT_GEMS),
    autoEnhance: Boolean(autoEnhanceToggle?.checked),
    enhanceSlotsEnabled: getMapStateFromDom(slotCheckboxes, "slot", DEFAULT_SLOTS),
    maxDonorRarity: currentMaxDonorRarity,
    autoStatLevelUp: Boolean(autoStatToggle?.checked),
    statsEnabled: getMapStateFromDom(statCheckboxes, "stat", DEFAULT_STATS),
    autoMissions: Boolean(autoMissionsToggle?.checked),
    debug: Boolean(debugToggle?.checked)
  };

  applyPopupScale(currentScale);

  saveQueue = saveQueue.then(
    () =>
      new Promise((resolve) => {
        chrome.storage.local.set(nextState, () => {
          resolve();
        });
      })
  );
}

if (popupScaleRange) {
  popupScaleRange.addEventListener("input", () => {
    applyPopupScale(popupScaleRange.value);
  });
}

for (const el of [
  popupScaleRange,
  autoFuseToggle,
  maxFuseRaritySelect,
  useLuckScrollToggle,
  minScrollRaritySelect,
  useHighGemLuckScrollToggle,
  allowAnyScrollEverywhereToggle,
  autoGemToggle,
  autoHighGemToggle,
  autoEnhanceToggle,
  maxConsumedRaritySelect,
  autoStatToggle,
  autoMissionsToggle,
  debugToggle,
  ...statCheckboxes,
  ...slotCheckboxes,
  ...gemCheckboxes,
  ...itemScrollSelects,
  ...gemScrollSelects
]) {
  if (el) {
    el.addEventListener("change", persistCurrentState);
  }
}

loadState();