/** @fileoverview Gerenciamento da interface e persistência de preferências da página (compatível com Chrome, Opera GX e Firefox). */
(() => {
  const { DEFAULT_SETTINGS, LUCK_SCROLL_CONFIGS } = window.RiftStreamConstants;
  const { normalizeSettings } = window.RiftStreamHelpersCore;
  const storage = window.RiftStreamStorage;
  const status = document.getElementById("saveStatus");
  const labels = {
    saving: "Salvando…",
    saved: "Alterações salvas",
    failed: "Falha ao salvar",
    conflict: "Conflito ao salvar",
    locked: "Edição bloqueada"
  };
  if (status)
    storage.onSave((state) => {
      status.dataset.state = state;
      status.textContent = labels[state];
    });
  const DEFAULT_SETTINGS_SCALE = 100;
  const MIN_SETTINGS_SCALE = 90;
  const MAX_SETTINGS_SCALE = 130;

  const settingsScaleRange = document.getElementById("settingsScaleRange");
  const settingsScaleValue = document.getElementById("settingsScaleValue");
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

    if (settingsScaleRange) {
      settingsScaleRange.value = String(clamped);
      settingsScaleRange.setAttribute?.("aria-valuetext", clamped + "%");
    }
    if (settingsScaleValue) settingsScaleValue.textContent = `${clamped}%`;
  }

  /** @param {number} limit Teto de saída. @param {boolean} [saved] Confirmação da escrita. */
  function displayLimit(limit, saved = true) {
    const note = document.getElementById("forgeLimitNote");
    if (!note) return;
    const names = window.RiftStreamConstants.RARITY_LABELS;
    const allowed = [0, 1, 2, 3, 4, 6, 7].filter((r) =>
      window.RiftStreamHelpersCore.withinForgeLimit(r, "weapon", limit)
    );
    note.textContent = !saved
      ? "Não foi possível confirmar o limite. Pause o bot e confira a configuração."
      : !allowed.length
        ? "Forja de itens pausada."
        : "Teto geral · Produz até " +
          names[limit] +
          " · Consome até " +
          names[allowed.at(-1)] +
          (limit >= 4 ? " (Evento conta como Épico)." : ".") +
          " Prevalece o menor limite entre o geral e o do equipamento.";
  }
  const fields = {
    autoFuse: "autoFuseToggle",
    useLuckScroll: "useLuckScrollToggle",
    useSupremeGemLuckScroll: "useSupremeGemLuckScrollToggle",
    usePrismaticGemLuckScroll: "usePrismaticGemLuckScrollToggle",
    allowAnyScrollEverywhere: "allowAnyScrollEverywhereToggle",
    autoGemCombine: "autoGemToggle",
    autoSupremeGems: "autoSupremeGemToggle",
    autoPrismaticGems: "autoPrismaticGemToggle",
    autoEnhance: "autoEnhanceToggle",
    autoStatLevelUp: "autoStatToggle",
    debug: "debugToggle",
    maxFuseRarity: "maxFuseRaritySelect",
    maxDonorRarity: "maxDonorRaritySelect",
    minScrollRarity: "minScrollRaritySelect"
  };
  const groups = [
    ["statsEnabled", 'input[type="checkbox"][data-stat]', "stat"],
    ["fuseSlotsEnabled", "input[data-fuse-slot]", "fuseSlot"],
    ["enhanceSlotsEnabled", 'input[type="checkbox"][data-slot]', "slot"],
    ["supremeGemsEnabled", 'input[data-gem-stage="supreme"]', "gem"],
    ["prismaticGemsEnabled", 'input[data-gem-stage="prismatic"]', "gem"],
    ["itemScrollMap", "select[data-item-scroll-rarity]", "itemScrollRarity"],
    ["gemScrollMap", "select[data-gem-scroll-stage]", "gemScrollStage"]
  ];
  const scrolls = [
    { key: "any", label: "Qualquer disponível" },
    ...[...LUCK_SCROLL_CONFIGS].sort((a, b) => a.tier - b.tier),
    { key: "none", label: "Não usar pergaminho" }
  ];
  const defaults = { ...DEFAULT_SETTINGS, advanced: {}, settingsScale: DEFAULT_SETTINGS_SCALE };
  const renderers = new Map([["settingsScale", applySettingsScale]]);
  const pending = new Map();
  const confirmed = { ...defaults };
  let active = "";
  const initialChanges = {};
  let loading = true;

  /** Atualiza apenas controles modificados, preservando edições ainda na fila.
   * @param {object} patch Preferências recebidas do armazenamento.
   */
  function render(patch) {
    const normalized = normalizeSettings(patch);
    for (const key of Object.keys(patch)) {
      if (!pending.has(key) && Object.hasOwn(defaults, key)) {
        confirmed[key] = key === "settingsScale" || key === "advanced" ? patch[key] : normalized[key];
        renderers.get(key)?.(confirmed[key]);
      }
    }
    displayOverrides();
  }
  /** Identifica tetos individuais mais restritivos sem alterar a preferência do perfil. */
  function displayOverrides() {
    const box = document.getElementById("forgeOverrides");
    if (!box || !window.RiftProfiles?.slots) return;
    const { advanced, maxFuseRarity: globalLimit, fuseSlotsEnabled } = confirmed;
    const groups = new Map();
    for (const [slot, label] of Object.entries(window.RiftProfiles.slots)) {
      if (!(slot === "cosmetic" ? advanced.auras : fuseSlotsEnabled[slot])) continue;
      const limit = advanced["maxFuseRarity_" + slot];
      if (!Number.isInteger(limit) || limit < 0 || limit >= globalLimit) continue;
      if (!groups.has(limit)) groups.set(limit, []);
      groups.get(limit).push(label);
    }
    box.hidden = !groups.size;
    if (box.hidden) return;
    document.getElementById("forgeOverrideText").textContent =
      Array.from(
        groups,
        ([limit, labels]) =>
          labels.join(", ") +
          " · " +
          (limit ? "até " + window.RiftStreamConstants.RARITY_LABELS[limit] : "forja pausada")
      ).join(". ") + ". Para seguir o teto geral, escolha Global nesses tipos.";
  }
  const editLimits = document.getElementById("editForgeLimits");
  if (editLimits)
    editLimits.onclick = (event) => {
      event.preventDefault();
      const details = document.getElementById("gearLimits");
      details.open = true;
      window.addEventListener(
        "hashchange",
        () =>
          window.requestAnimationFrame(() => {
            if (location.hash === "#estrategias") {
              details.querySelector("summary").focus({ preventScroll: true });
              details.scrollIntoView({ block: "start" });
            }
          }),
        { once: true }
      );
      location.hash = "#estrategias";
    };
  storage.onChanged((changes) => {
    const patch = {};
    if (changes.riftProfiles) active = changes.riftProfiles.newValue?.active || "";
    for (const [key, change] of Object.entries(changes)) {
      if (Object.hasOwn(defaults, key)) patch[key] = change.newValue ?? defaults[key];
    }
    if (!Object.keys(patch).length) return;
    if (loading) Object.assign(initialChanges, patch);
    else render(patch);
  });
  let queue = storage
    .get({ ...defaults, riftProfiles: null })
    .catch((error) => {
      storage.report(error);
      return defaults;
    })
    .then((stored) => {
      active = stored.riftProfiles?.active || active;
      loading = false;
      render({ ...stored, ...initialChanges });
    });

  /** Serializa a escrita de uma chave sem reenviar preferências de outros controles.
   * @param {string} key Preferência alterada.
   * @param {unknown} value Valor capturado no evento.
   * @param {string|null} [member] Campo de um mapa.
   */
  function save(key, value, member = null) {
    const previous = member ? confirmed[key][member] : confirmed[key],
      profile = active;
    confirmed[key] = value;
    const ticket = Symbol(key);
    pending.set(key, ticket);
    const previousSave = queue;
    queue = storage
      .track(() =>
        previousSave.then(async () => {
          try {
            await storage.edit(key, member, member ? value[member] : value, previous, defaults[key], profile);
          } finally {
            if (pending.get(key) === ticket) {
              pending.delete(key);
              const saved = await storage.get({ [key]: defaults[key] });
              if (!pending.has(key)) {
                render({ [key]: saved[key] });
                if (key === "maxFuseRarity") displayLimit(confirmed[key], confirmed[key] === value);
              }
            }
          }
        })
      )
      .catch(storage.report);
  }

  for (const [key, id] of Object.entries(fields)) {
    const field = document.getElementById(id);
    const toggle = typeof defaults[key] === "boolean";
    renderers.set(key, (value) => {
      if (toggle) field.checked = value;
      else field.value = String(value);
      if (key === "maxFuseRarity") displayLimit(value);
    });
    field.addEventListener("change", () =>
      save(key, toggle ? field.checked : normalizeSettings({ [key]: field.value })[key])
    );
  }

  for (const [key, selector, attr] of groups) {
    const controls = Array.from(document.querySelectorAll(selector)).filter((c) =>
      Object.hasOwn(defaults[key], c.dataset[attr])
    );
    const isScroll = selector.startsWith("select");
    // Evita salvar o grupo com valores padrão enquanto a primeira leitura está pendente.
    for (const c of controls) c.disabled = true;
    let values = { ...defaults[key] };
    renderers.set(key, (state) => {
      values = { ...state };
      for (const c of controls) {
        c.disabled = false;
        const name = c.dataset[attr];
        if (isScroll) c.value = values[name];
        else c.checked = values[name];
      }
    });
    for (const c of controls) {
      if (isScroll) c.replaceChildren(...scrolls.map(({ label, key }) => new Option(label, key)));
      c.addEventListener("change", () => {
        values = { ...values, [c.dataset[attr]]: isScroll ? c.value : c.checked };
        save(key, values, c.dataset[attr]);
      });
    }
  }
  settingsScaleRange.addEventListener("input", () => applySettingsScale(settingsScaleRange.value));
  settingsScaleRange.addEventListener("change", () =>
    save("settingsScale", clampScale(settingsScaleRange.value))
  );
})();
