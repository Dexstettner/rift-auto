/**
 * @fileoverview Gerenciamento da interface e persistência de preferências da página (compatível com Chrome, Opera GX e Firefox).
 * @module RiftStreamSettings
 */
(() => {
  const { DEFAULT_SETTINGS } = window.RiftStreamConstants;
  const { normalizeSettings, normalizeScrollRarity, clampRarity } = window.RiftStreamHelpersCore;
  const storage = window.RiftStreamStorage;
  const DEFAULT_SETTINGS_SCALE = 100;
  const MIN_SETTINGS_SCALE = 90;
  const MAX_SETTINGS_SCALE = 130;

  const settingsScaleRange = document.getElementById("settingsScaleRange");
  const settingsScaleValue = document.getElementById("settingsScaleValue");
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
  const maxDonorRaritySelect = document.getElementById("maxDonorRaritySelect");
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
   * Limita o percentual de escala da página ao intervalo permitido.
   * @param {unknown} value Valor bruto da escala.
   * @returns {number} Escala normalizada entre `MIN_SETTINGS_SCALE` e `MAX_SETTINGS_SCALE`.
   */
  function clampScale(value) {
    const num = Number(value);
    if (Number.isNaN(num)) return DEFAULT_SETTINGS_SCALE;
    return Math.min(MAX_SETTINGS_SCALE, Math.max(MIN_SETTINGS_SCALE, num));
  }

  /**
   * Aplica a escala visual da página e atualiza o indicador textual.
   * @param {number|string} scalePercent Percentual de escala desejado.
   * @returns {void}
   */
  function applySettingsScale(scalePercent) {
    const clamped = clampScale(scalePercent);
    const factor = clamped / 100;
    document.documentElement.style.setProperty("--settings-scale", String(factor));

    if (settingsScaleRange) settingsScaleRange.value = String(clamped);
    if (settingsScaleValue) settingsScaleValue.textContent = `${clamped}%`;
  }

  /**
   * Lê os campos de uma preferência a partir das chaves reconhecidas.
   * @param {Array<HTMLInputElement|HTMLSelectElement>} controls Campos de um grupo.
   * @param {string} attr Nome do atributo no dataset.
   * @param {object} defaults Valores iniciais do grupo.
   * @returns {object} Cópia do mapa com as escolhas atuais.
   */
  function readGroup(controls, attr, defaults) {
    const result = { ...defaults };
    for (const control of controls) {
      const key = control.dataset[attr];
      if (!Object.hasOwn(defaults, key)) continue;
      result[key] = typeof defaults[key] === "boolean" ? control.checked : control.value || defaults[key];
    }
    return result;
  }

  /**
   * Atualiza todos os controles visuais da página com base no estado carregado.
   * @param {Record<string, unknown>} state Estado consolidado das preferências.
   * @returns {void}
   */
  function renderState(state) {
    applySettingsScale(state.settingsScale ?? DEFAULT_SETTINGS_SCALE);
    if (autoFuseToggle) autoFuseToggle.checked = Boolean(state.autoFuse);
    if (maxFuseRaritySelect) {
      maxFuseRaritySelect.value = String(state.maxFuseRarity);
    }
    if (useLuckScrollToggle) useLuckScrollToggle.checked = Boolean(state.useLuckScroll);
    if (minScrollRaritySelect) {
      minScrollRaritySelect.value = String(state.minScrollRarity);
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
    if (maxDonorRaritySelect) {
      maxDonorRaritySelect.value = String(state.maxDonorRarity);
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
      sel.value = state.itemScrollMap?.[k] || DEFAULT_SETTINGS.itemScrollMap[k] || "any";
    }
    for (const sel of gemScrollSelects) {
      const k = sel.dataset.gemScrollStage;
      sel.value = state.gemScrollMap?.[k] || DEFAULT_SETTINGS.gemScrollMap[k] || "any";
    }
  }

  /**
   * Carrega as preferências salvas no storage local e renderiza a página.
   * @returns {void}
   */
  function loadState() {
    const defaults = { ...DEFAULT_SETTINGS, settingsScale: DEFAULT_SETTINGS_SCALE };
    storage.get(defaults).catch(error => {
      console.error("Falha ao carregar preferências:", error);
      return defaults;
    }).then(stored => renderState({ ...normalizeSettings(stored), settingsScale: stored.settingsScale }));
  }

  let saveQueue = Promise.resolve();

  /**
   * Lê apenas o campo alterado antes de enfileirar a gravação. Evita reativar missões concluídas.
   * @param {HTMLElement[]} controls Campos da mesma preferência.
   * @param {string} key Chave local.
   * @param {Function} read Obtém o valor atual do campo ou grupo.
   */
  function bind(controls, key, read) {
    for (const control of controls) {
      control?.addEventListener("change", () => {
        const value = read(control);
        saveQueue = saveQueue.then(() => storage.set({ [key]: value })).catch(console.error);
      });
    }
  }

  for (const [key, input] of Object.entries({
    autoFuse: autoFuseToggle, useLuckScroll: useLuckScrollToggle,
    useSupremeGemLuckScroll: useSupremeGemLuckScrollToggle,
    usePrismaticGemLuckScroll: usePrismaticGemLuckScrollToggle,
    allowAnyScrollEverywhere: allowAnyScrollEverywhereToggle,
    autoGemCombine: autoGemToggle, autoSupremeGems: autoSupremeGemToggle,
    autoPrismaticGems: autoPrismaticGemToggle, autoEnhance: autoEnhanceToggle,
    autoStatLevelUp: autoStatToggle, autoMissions: autoMissionsToggle, debug: debugToggle
  })) bind([input], key, el => el.checked);

  for (const [key, controls, attr] of [
    ["statsEnabled", statCheckboxes, "stat"],
    ["fuseSlotsEnabled", fuseSlotCheckboxes, "fuseSlot"],
    ["enhanceSlotsEnabled", slotCheckboxes, "slot"],
    ["supremeGemsEnabled", supremeGemCheckboxes, "gem"],
    ["prismaticGemsEnabled", prismaticGemCheckboxes, "gem"],
    ["itemScrollMap", itemScrollSelects, "itemScrollRarity"],
    ["gemScrollMap", gemScrollSelects, "gemScrollStage"]
  ]) bind(controls, key, () => readGroup(controls, attr, DEFAULT_SETTINGS[key]));

  bind([maxFuseRaritySelect], "maxFuseRarity", el => clampRarity(el.value));
  bind([maxDonorRaritySelect], "maxDonorRarity", el => clampRarity(el.value, DEFAULT_SETTINGS.maxDonorRarity));
  bind([minScrollRaritySelect], "minScrollRarity", el => normalizeScrollRarity(el.value));
  bind([settingsScaleRange], "settingsScale", el => clampScale(el.value));
  settingsScaleRange?.addEventListener("input", () => applySettingsScale(settingsScaleRange.value));

  storage.onChanged(changes => {
    if (changes.autoMissions && autoMissionsToggle) autoMissionsToggle.checked = changes.autoMissions.newValue === true;
    if (changes.settingsScale) applySettingsScale(changes.settingsScale.newValue);
  });
  loadState();
})();
