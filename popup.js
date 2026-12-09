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

function clampScale(value) {
  const num = Number(value);
  if (Number.isNaN(num)) return DEFAULT_POPUP_SCALE;
  return Math.min(MAX_POPUP_SCALE, Math.max(MIN_POPUP_SCALE, num));
}

function clampRarity(value, fallback = DEFAULT_MAX_FUSE_RARITY) {
  const num = Number(value);
  if (Number.isNaN(num)) return fallback;
  return Math.min(7, Math.max(0, num));
}

function applyPopupScale(scalePercent) {
  const clamped = clampScale(scalePercent);
  const factor = clamped / 100;
  document.documentElement.style.setProperty("--popup-scale", String(factor));

  const scaler = document.getElementById("popupScaler");
  if (scaler) {
    document.body.style.width = `${Math.round(BASE_POPUP_WIDTH * factor + BASE_POPUP_PADDING)}px`;
  }

  popupScaleRange.value = String(clamped);
  popupScaleValue.textContent = `${clamped}%`;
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

function renderState(state) {
  applyPopupScale(state.popupScale ?? DEFAULT_POPUP_SCALE);
  autoFuseToggle.checked = Boolean(state.autoFuse);
  maxFuseRaritySelect.value = String(clampRarity(state.maxFuseRarity, DEFAULT_MAX_FUSE_RARITY));
  useLuckScrollToggle.checked = Boolean(state.useLuckScroll);
  minScrollRaritySelect.value = String(state.minScrollRarity ?? 3);
  autoGemToggle.checked = Boolean(state.autoGemCombine);
  autoHighGemToggle.checked = Boolean(state.autoHighTierGems);
  autoEnhanceToggle.checked = Boolean(state.autoEnhance);
  maxConsumedRaritySelect.value = String(state.maxDonorRarity ?? 1);
  autoStatToggle.checked = Boolean(state.autoStatLevelUp);
  autoMissionsToggle.checked = Boolean(state.autoMissions);
  debugToggle.checked = Boolean(state.debug);

  for (const cb of statCheckboxes) {
    cb.checked = Boolean(state.statsEnabled?.[cb.dataset.stat]);
  }
  for (const cb of slotCheckboxes) {
    cb.checked = Boolean(state.enhanceSlotsEnabled?.[cb.dataset.slot]);
  }
  for (const cb of gemCheckboxes) {
    cb.checked = Boolean(state.highGemsEnabled?.[cb.dataset.gem]);
  }
}

function loadState() {
  chrome.storage.local.get(
    {
      popupScale: DEFAULT_POPUP_SCALE,
      autoFuse: false,
      maxFuseRarity: DEFAULT_MAX_FUSE_RARITY,
      useLuckScroll: false,
      minScrollRarity: 3,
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
      const parsedConsumedRarity = Number(stored.maxDonorRarity);
      const parsedScrollRarity = Number(stored.minScrollRarity);

      renderState({
        popupScale: clampScale(stored.popupScale),
        autoFuse: Boolean(stored.autoFuse),
        maxFuseRarity: clampRarity(stored.maxFuseRarity, DEFAULT_MAX_FUSE_RARITY),
        useLuckScroll: Boolean(stored.useLuckScroll),
        minScrollRarity: Number.isNaN(parsedScrollRarity) ? 3 : parsedScrollRarity,
        autoGemCombine: Boolean(stored.autoGemCombine),
        autoHighTierGems: Boolean(stored.autoHighTierGems),
        highGemsEnabled: { ...DEFAULT_GEMS, ...(stored.highGemsEnabled || {}) },
        autoEnhance: Boolean(stored.autoEnhance),
        enhanceSlotsEnabled: { ...DEFAULT_SLOTS, ...(stored.enhanceSlotsEnabled || {}) },
        maxDonorRarity: Number.isNaN(parsedConsumedRarity) ? 1 : parsedConsumedRarity,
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
  const parsedConsumedRarity = Number(maxConsumedRaritySelect.value);
  const parsedScrollRarity = Number(minScrollRaritySelect.value);
  const currentScale = clampScale(popupScaleRange.value);
  const currentMaxFuseRarity = clampRarity(maxFuseRaritySelect.value, DEFAULT_MAX_FUSE_RARITY);

  const nextState = {
    popupScale: currentScale,
    autoFuse: Boolean(autoFuseToggle.checked),
    maxFuseRarity: currentMaxFuseRarity,
    useLuckScroll: Boolean(useLuckScrollToggle.checked),
    minScrollRarity: Number.isNaN(parsedScrollRarity) ? 3 : parsedScrollRarity,
    autoGemCombine: Boolean(autoGemToggle.checked),
    autoHighTierGems: Boolean(autoHighGemToggle.checked),
    highGemsEnabled: getMapStateFromDom(gemCheckboxes, "gem", DEFAULT_GEMS),
    autoEnhance: Boolean(autoEnhanceToggle.checked),
    enhanceSlotsEnabled: getMapStateFromDom(slotCheckboxes, "slot", DEFAULT_SLOTS),
    maxDonorRarity: Number.isNaN(parsedConsumedRarity) ? 1 : parsedConsumedRarity,
    autoStatLevelUp: Boolean(autoStatToggle.checked),
    statsEnabled: getMapStateFromDom(statCheckboxes, "stat", DEFAULT_STATS),
    autoMissions: Boolean(autoMissionsToggle.checked),
    debug: Boolean(debugToggle.checked)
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

popupScaleRange.addEventListener("input", () => {
  applyPopupScale(popupScaleRange.value);
});

for (const el of [
  popupScaleRange,
  autoFuseToggle,
  maxFuseRaritySelect,
  useLuckScrollToggle,
  minScrollRaritySelect,
  autoGemToggle,
  autoHighGemToggle,
  autoEnhanceToggle,
  maxConsumedRaritySelect,
  autoStatToggle,
  autoMissionsToggle,
  debugToggle,
  ...statCheckboxes,
  ...slotCheckboxes,
  ...gemCheckboxes
]) {
  el.addEventListener("change", persistCurrentState);
}

loadState();