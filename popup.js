/**
 * @fileoverview Gerenciamento da interface e persistência de preferências do popup (compatível com Chrome, Opera GX e Firefox).
 * @module RiftStreamPopup
 */
(() => {
  const { HIGH_GEM_STORAGE_DEFAULTS, resolveHighGemSettings } = window.RiftStreamConstants;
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
  const useSupremeGemLuckScrollToggle = document.getElementById("useSupremeGemLuckScrollToggle");
  const usePrismaticGemLuckScrollToggle = document.getElementById("usePrismaticGemLuckScrollToggle");
  const allowAnyScrollEverywhereToggle = document.getElementById("allowAnyScrollEverywhereToggle");
  const autoGemToggle = document.getElementById("autoGemToggle");
  const autoSupremeGemToggle = document.getElementById("autoSupremeGemToggle");
  const autoPrismaticGemToggle = document.getElementById("autoPrismaticGemToggle");
  const autoEnhanceToggle = document.getElementById("autoEnhanceToggle");
  const maxConsumedRaritySelect = document.getElementById("maxConsumedRaritySelect");
  const autoStatToggle = document.getElementById("autoStatToggle");
  const autoMissionsToggle = document.getElementById("autoMissionsToggle");
  const debugToggle = document.getElementById("debugToggle");

  const statCheckboxes = Array.from(document.querySelectorAll('input[type="checkbox"][data-stat]'));
  const fuseSlotCheckboxes = Array.from(document.querySelectorAll('input[data-fuse-slot]'));
  const slotCheckboxes = Array.from(document.querySelectorAll('input[type="checkbox"][data-slot]'));
  const supremeGemCheckboxes = Array.from(document.querySelectorAll('input[data-gem-stage="supreme"]'));
  const prismaticGemCheckboxes = Array.from(document.querySelectorAll('input[data-gem-stage="prismatic"]'));
  const itemScrollSelects = Array.from(document.querySelectorAll("select[data-item-scroll-rarity]"));
  const gemScrollSelects = Array.from(document.querySelectorAll("select[data-gem-scroll-stage]"));

  /**
   * Resolve a área `storage.local` compatível com Chrome, Opera GX e Firefox.
   * @returns {Object|null} Área de armazenamento local ou `null`.
   */
  function getLocalStorageArea() {
    if (typeof browser !== "undefined" && browser?.storage?.local) {
      return browser.storage.local;
    }
    if (typeof chrome !== "undefined" && chrome?.storage?.local) {
      return chrome.storage.local;
    }
    return null;
  }

  /**
   * Obtém erro de runtime da extensão, se disponível.
   * @returns {unknown|null} Erro de runtime ou `null`.
   */
  function getRuntimeLastError() {
    if (typeof chrome !== "undefined" && chrome.runtime?.lastError) {
      return chrome.runtime.lastError;
    }
    if (typeof browser !== "undefined" && browser.runtime?.lastError) {
      return browser.runtime.lastError;
    }
    return null;
  }

  /**
   * Lê dados do storage local suportando retorno via Promise ou callback.
   * @param {Object} storageArea Área `storage.local` resolvida.
   * @param {Record<string, unknown>} defaults Chaves e valores padrão.
   * @returns {Promise<Record<string, unknown>>} Dados recuperados.
   */
  function storageGetLocal(storageArea, defaults) {
    if (typeof browser !== "undefined" && storageArea === browser.storage.local) return storageArea.get(defaults);
    return new Promise((resolve, reject) => {
      let settled = false;
      try {
        const maybePromise = storageArea.get(defaults, (result) => {
          if (settled) return;
          settled = true;
          const err = getRuntimeLastError();
          if (err) {
            reject(err);
            return;
          }
          resolve(result || {});
        });

        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then(
            (result) => {
              if (!settled) {
                settled = true;
                resolve(result || {});
              }
            },
            (err) => {
              if (!settled) {
                settled = true;
                reject(err);
              }
            }
          );
        }
      } catch (err) {
        if (!settled) {
          settled = true;
          reject(err);
        }
      }
    });
  }

  /**
   * Grava dados no storage local suportando retorno via Promise ou callback.
   * @param {Object} storageArea Área `storage.local` resolvida.
   * @param {Record<string, unknown>} data Objeto a persistir.
   * @returns {Promise<void>}
   */
  function storageSetLocal(storageArea, data) {
    if (typeof browser !== "undefined" && storageArea === browser.storage.local) return storageArea.set(data);
    return new Promise((resolve, reject) => {
      let settled = false;
      try {
        const maybePromise = storageArea.set(data, () => {
          if (settled) return;
          settled = true;
          const err = getRuntimeLastError();
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });

        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then(
            () => {
              if (!settled) {
                settled = true;
                resolve();
              }
            },
            (err) => {
              if (!settled) {
                settled = true;
                reject(err);
              }
            }
          );
        }
      } catch (err) {
        if (!settled) {
          settled = true;
          reject(err);
        }
      }
    });
  }

  /**
   * Limita o percentual de escala do popup ao intervalo permitido.
   * @param {unknown} value Valor bruto da escala.
   * @returns {number} Escala normalizada entre `MIN_POPUP_SCALE` e `MAX_POPUP_SCALE`.
   */
  function clampScale(value) {
    const num = Number(value);
    if (Number.isNaN(num)) return DEFAULT_POPUP_SCALE;
    return Math.min(MAX_POPUP_SCALE, Math.max(MIN_POPUP_SCALE, num));
  }

  /**
   * Limita uma raridade numérica ao intervalo válido `[MIN_RARITY, MAX_RARITY]`.
   * @param {unknown} value Valor bruto da raridade.
   * @param {number} [fallback=DEFAULT_MAX_FUSE_RARITY] Valor padrão caso inválido.
   * @returns {number} Raridade normalizada.
   */
  function clampRarity(value, fallback = DEFAULT_MAX_FUSE_RARITY) {
    const num = Number(value);
    if (Number.isNaN(num)) return fallback;
    return Math.min(MAX_RARITY, Math.max(MIN_RARITY, num));
  }

  /**
   * Normaliza a raridade mínima elegível para uso de Pergaminho de Sorte em itens.
   * @param {unknown} value Valor bruto da raridade.
   * @returns {number} Raridade elegível normalizada.
   */
  function normalizeScrollRarity(value) {
    const num = Number(value);
    if (Number.isNaN(num)) return MIN_ELIGIBLE_ITEM_SCROLL_RARITY;
    const clamped = clampRarity(num, MIN_ELIGIBLE_ITEM_SCROLL_RARITY);
    const normalized = clamped === 5 ? 3 : clamped;
    return Math.max(MIN_ELIGIBLE_ITEM_SCROLL_RARITY, normalized);
  }

  /**
   * Aplica a escala visual do popup e atualiza o indicador textual.
   * @param {number|string} scalePercent Percentual de escala desejado.
   * @returns {void}
   */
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

  /**
   * Lê o estado booleano de um grupo de checkboxes a partir de um atributo `data-*`.
   * @param {HTMLInputElement[]} checkboxes Lista de elementos checkbox.
   * @param {string} attrName Nome camelCase do dataset (`stat`, `slot` ou `gem`).
   * @param {Record<string, boolean>} defaultMap Mapa base de chaves.
   * @returns {Record<string, boolean>} Mapa atualizado.
   */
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

  /**
   * Lê do DOM o mapeamento de pergaminhos por raridade de item.
   * @returns {Record<number, string>} Mapa de raridade para chave de pergaminho.
   */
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

  /**
   * Lê do DOM o mapeamento de pergaminhos por estágio de gema de tier superior.
   * @returns {Record<string, string>} Mapa de estágio (`supreme` / `prismatic`) para chave de pergaminho.
   */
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

  /**
   * Atualiza todos os controles visuais do popup com base no estado carregado.
   * @param {Record<string, unknown>} state Estado consolidado das preferências.
   * @returns {void}
   */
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
    if (useSupremeGemLuckScrollToggle) useSupremeGemLuckScrollToggle.checked = Boolean(state.useSupremeGemLuckScroll);
    if (usePrismaticGemLuckScrollToggle) usePrismaticGemLuckScrollToggle.checked = Boolean(state.usePrismaticGemLuckScroll);
    if (allowAnyScrollEverywhereToggle) {
      allowAnyScrollEverywhereToggle.checked = Boolean(state.allowAnyScrollEverywhere);
    }
    if (autoGemToggle) autoGemToggle.checked = Boolean(state.autoGemCombine);
    if (autoSupremeGemToggle) autoSupremeGemToggle.checked = Boolean(state.autoSupremeGems);
    if (autoPrismaticGemToggle) autoPrismaticGemToggle.checked = Boolean(state.autoPrismaticGems);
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
    for (const cb of fuseSlotCheckboxes) cb.checked = Boolean(state.fuseSlotsEnabled?.[cb.dataset.fuseSlot]);
    for (const cb of slotCheckboxes) {
      cb.checked = Boolean(state.enhanceSlotsEnabled?.[cb.dataset.slot]);
    }
    for (const cb of supremeGemCheckboxes) cb.checked = Boolean(state.supremeGemsEnabled?.[cb.dataset.gem]);
    for (const cb of prismaticGemCheckboxes) cb.checked = Boolean(state.prismaticGemsEnabled?.[cb.dataset.gem]);
    for (const sel of itemScrollSelects) {
      const k = sel.dataset.itemScrollRarity;
      sel.value = state.itemScrollMap?.[k] || DEFAULT_ITEM_SCROLL_MAP[k] || "any";
    }
    for (const sel of gemScrollSelects) {
      const k = sel.dataset.gemScrollStage;
      sel.value = state.gemScrollMap?.[k] || DEFAULT_GEM_SCROLL_MAP[k] || "any";
    }
  }

  /**
   * Carrega as preferências salvas no storage local e renderiza o popup.
   * @returns {void}
   */
  function loadState() {
    const defaults = {
      popupScale: DEFAULT_POPUP_SCALE,
      autoFuse: false,
      fuseSlotsEnabled: DEFAULT_SLOTS,
      maxFuseRarity: DEFAULT_MAX_FUSE_RARITY,
      useLuckScroll: false,
      minScrollRarity: MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
      allowAnyScrollEverywhere: false,
      itemScrollMap: DEFAULT_ITEM_SCROLL_MAP,
      gemScrollMap: DEFAULT_GEM_SCROLL_MAP,
      autoGemCombine: false,
      ...HIGH_GEM_STORAGE_DEFAULTS,
      autoEnhance: false,
      enhanceSlotsEnabled: DEFAULT_SLOTS,
      maxDonorRarity: 1,
      autoStatLevelUp: false,
      statsEnabled: DEFAULT_STATS,
      autoMissions: false,
      debug: false
    };

    const storageArea = getLocalStorageArea();
    if (!storageArea) {
      renderState(defaults);
      return;
    }

    storageGetLocal(storageArea, defaults)
      .then((stored) => {
        renderState({
          popupScale: clampScale(stored.popupScale),
          autoFuse: Boolean(stored.autoFuse),
          fuseSlotsEnabled: { ...DEFAULT_SLOTS, ...(stored.fuseSlotsEnabled || {}) },
          maxFuseRarity: clampRarity(stored.maxFuseRarity, DEFAULT_MAX_FUSE_RARITY),
          useLuckScroll: Boolean(stored.useLuckScroll),
          minScrollRarity: normalizeScrollRarity(stored.minScrollRarity),
          allowAnyScrollEverywhere: Boolean(stored.allowAnyScrollEverywhere),
          itemScrollMap: { ...DEFAULT_ITEM_SCROLL_MAP, ...(stored.itemScrollMap || {}) },
          gemScrollMap: { ...DEFAULT_GEM_SCROLL_MAP, ...(stored.gemScrollMap || {}) },
          autoGemCombine: Boolean(stored.autoGemCombine),
          ...resolveHighGemSettings(stored),
          autoEnhance: Boolean(stored.autoEnhance),
          enhanceSlotsEnabled: { ...DEFAULT_SLOTS, ...(stored.enhanceSlotsEnabled || {}) },
          maxDonorRarity: clampRarity(stored.maxDonorRarity, 1),
          autoStatLevelUp: Boolean(stored.autoStatLevelUp),
          statsEnabled: { ...DEFAULT_STATS, ...(stored.statsEnabled || {}) },
          autoMissions: Boolean(stored.autoMissions),
          debug: Boolean(stored.debug)
        });
      })
      .catch(() => {
        renderState(defaults);
      });
  }

  let saveQueue = Promise.resolve();

  /**
   * Persiste somente a preferência alterada, evitando reativar missões por estado obsoleto do popup.
   * @param {Event} event Evento do controle.
   * @returns {void}
   */
  function persistCurrentState(event) {
    const currentScale = clampScale(popupScaleRange?.value);
    const currentMaxFuseRarity = clampRarity(maxFuseRaritySelect?.value, DEFAULT_MAX_FUSE_RARITY);
    const currentMinScrollRarity = normalizeScrollRarity(minScrollRaritySelect?.value);
    const currentMaxDonorRarity = clampRarity(maxConsumedRaritySelect?.value, 1);

    const nextState = {
      popupScale: currentScale,
      autoFuse: Boolean(autoFuseToggle?.checked),
      fuseSlotsEnabled: getMapStateFromDom(fuseSlotCheckboxes, "fuseSlot", DEFAULT_SLOTS),
      maxFuseRarity: currentMaxFuseRarity,
      useLuckScroll: Boolean(useLuckScrollToggle?.checked),
      minScrollRarity: currentMinScrollRarity,
      useSupremeGemLuckScroll: Boolean(useSupremeGemLuckScrollToggle?.checked),
      usePrismaticGemLuckScroll: Boolean(usePrismaticGemLuckScrollToggle?.checked),
      allowAnyScrollEverywhere: Boolean(allowAnyScrollEverywhereToggle?.checked),
      itemScrollMap: getItemScrollMapFromDom(),
      gemScrollMap: getGemScrollMapFromDom(),
      autoGemCombine: Boolean(autoGemToggle?.checked),
      autoSupremeGems: Boolean(autoSupremeGemToggle?.checked),
      autoPrismaticGems: Boolean(autoPrismaticGemToggle?.checked),
      supremeGemsEnabled: getMapStateFromDom(supremeGemCheckboxes, "gem", DEFAULT_GEMS),
      prismaticGemsEnabled: getMapStateFromDom(prismaticGemCheckboxes, "gem", DEFAULT_GEMS),
      autoEnhance: Boolean(autoEnhanceToggle?.checked),
      enhanceSlotsEnabled: getMapStateFromDom(slotCheckboxes, "slot", DEFAULT_SLOTS),
      maxDonorRarity: currentMaxDonorRarity,
      autoStatLevelUp: Boolean(autoStatToggle?.checked),
      statsEnabled: getMapStateFromDom(statCheckboxes, "stat", DEFAULT_STATS),
      autoMissions: Boolean(autoMissionsToggle?.checked),
      debug: Boolean(debugToggle?.checked)
    };

    applyPopupScale(currentScale);

    const storageArea = getLocalStorageArea();
    if (!storageArea) return;

    const el = event.target;
    const keys = new Map([
      [popupScaleRange, "popupScale"], [autoFuseToggle, "autoFuse"], [maxFuseRaritySelect, "maxFuseRarity"],
      [useLuckScrollToggle, "useLuckScroll"], [minScrollRaritySelect, "minScrollRarity"],
      [useSupremeGemLuckScrollToggle, "useSupremeGemLuckScroll"], [usePrismaticGemLuckScrollToggle, "usePrismaticGemLuckScroll"],
      [allowAnyScrollEverywhereToggle, "allowAnyScrollEverywhere"],
      [autoGemToggle, "autoGemCombine"], [autoSupremeGemToggle, "autoSupremeGems"], [autoPrismaticGemToggle, "autoPrismaticGems"],
      [autoEnhanceToggle, "autoEnhance"],
      [maxConsumedRaritySelect, "maxDonorRarity"], [autoStatToggle, "autoStatLevelUp"],
      [autoMissionsToggle, "autoMissions"], [debugToggle, "debug"]
    ]);
    const key = keys.get(el) || (el.dataset.fuseSlot ? "fuseSlotsEnabled" : el.dataset.slot ? "enhanceSlotsEnabled" :
      el.dataset.gemStage === "supreme" ? "supremeGemsEnabled" : el.dataset.gemStage === "prismatic" ? "prismaticGemsEnabled" :
      el.dataset.stat ? "statsEnabled" :
      el.dataset.itemScrollRarity ? "itemScrollMap" : el.dataset.gemScrollStage ? "gemScrollMap" : null);
    if (key) saveQueue = saveQueue.then(() => storageSetLocal(storageArea, { [key]: nextState[key] }).catch(console.error));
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
    useSupremeGemLuckScrollToggle,
    usePrismaticGemLuckScrollToggle,
    allowAnyScrollEverywhereToggle,
    autoGemToggle,
    autoSupremeGemToggle,
    autoPrismaticGemToggle,
    autoEnhanceToggle,
    maxConsumedRaritySelect,
    autoStatToggle,
    autoMissionsToggle,
    debugToggle,
    ...statCheckboxes,
    ...slotCheckboxes,
    ...fuseSlotCheckboxes,
    ...supremeGemCheckboxes,
    ...prismaticGemCheckboxes,
    ...itemScrollSelects,
    ...gemScrollSelects
  ]) {
    if (el) {
      el.addEventListener("change", persistCurrentState);
    }
  }

  const webext = typeof browser !== "undefined" ? browser : chrome;
  webext.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.autoMissions) autoMissionsToggle.checked = Boolean(changes.autoMissions.newValue);
  });

  loadState();
})();
