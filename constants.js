/**
 * @fileoverview Constantes globais, tabelas de raridade/gemas/pergaminhos e endpoints da API RiftStream.
 * @module RiftStreamConstants
 */
(() => {
  /** @type {readonly string[]} */
  const STAT_ORDER = ["str", "vit", "def", "agi", "luk"];

  /** @type {Record<string, boolean>} */
  const DEFAULT_STATS = { str: false, vit: false, def: false, agi: false, luk: false };

  /** @type {readonly string[]} */
  const EQUIPMENT_SLOTS = ["armor", "helmet", "weapon", "ring"];

  /** @type {Record<string, boolean>} */
  const DEFAULT_SLOTS = { armor: false, helmet: false, weapon: false, ring: false };

  /** @type {readonly string[]} */
  const GEM_ORDER = ["topaz", "sapphire", "ruby", "emerald", "amethyst"];

  /** @type {Record<string, boolean>} */
  const DEFAULT_GEMS = {
    topaz: false,
    sapphire: false,
    ruby: false,
    emerald: false,
    amethyst: false
  };

  /** Configurações independentes dos dois estágios do endpoint /gems/supreme. */
  const HIGH_GEM_STAGES = Object.freeze({
    0: Object.freeze({ key: "supreme", inputTier: 4, outputTier: 5, enabled: "autoSupremeGems", filter: "supremeGemsEnabled", scroll: "useSupremeGemLuckScroll", index: "supremeGemRoundRobinIndex" }),
    5: Object.freeze({ key: "prismatic", inputTier: 5, outputTier: 6, enabled: "autoPrismaticGems", filter: "prismaticGemsEnabled", scroll: "usePrismaticGemLuckScroll", index: "prismaticGemRoundRobinIndex" })
  });

  /** Chaves anteriores são lidas apenas para migração de preferências existentes. */
  const HIGH_GEM_STORAGE_DEFAULTS = {
    autoHighTierGems: false, highGemsEnabled: DEFAULT_GEMS, useHighGemLuckScroll: false,
    autoSupremeGems: null, autoPrismaticGems: null,
    supremeGemsEnabled: null, prismaticGemsEnabled: null,
    useSupremeGemLuckScroll: null, usePrismaticGemLuckScroll: null
  };

  /**
   * Identifica o estágio pelo valor exato esperado no payload da API.
   * @param {number} fromTier 0 para Suprema; 5 para Prismática.
   * @returns {Object|null} Configuração do estágio ou null para valor inválido.
   */
  function getHighGemStage(fromTier) {
    return fromTier === 0 || fromTier === 5 ? HIGH_GEM_STAGES[fromTier] : null;
  }

  /**
   * Resolve as preferências novas sem perder a configuração anterior.
   * Valores explícitos (inclusive false e mapas vazios) têm precedência.
   * @param {Object} [stored={}] Configurações persistidas.
   * @returns {Object} Flags e filtros independentes, prontos para uso.
   */
  function resolveHighGemSettings(stored = {}) {
    const settings = {};
    for (const stage of Object.values(HIGH_GEM_STAGES)) {
      settings[stage.enabled] = Boolean(stored[stage.enabled] ?? stored.autoHighTierGems);
      settings[stage.scroll] = Boolean(stored[stage.scroll] ?? stored.useHighGemLuckScroll);
      const source = stored[stage.filter] ?? stored.highGemsEnabled ?? {};
      settings[stage.filter] = Object.fromEntries(GEM_ORDER.map(gem => [gem, Boolean(source[gem])]));
    }
    return settings;
  }

  /** @type {Record<string, string>} */
  const GEM_PT_NAMES = {
    topaz: "Topázio",
    sapphire: "Safira",
    ruby: "Rubi",
    emerald: "Esmeralda",
    amethyst: "Ametista"
  };

  /** @type {Record<number, string>} */
  const GEM_TIER_LABELS = {
    1: "Lasca de/da {pedra}",
    2: "{pedra}",
    3: "{pedra} lapidada(o)",
    4: "{pedra} perfeita(o)",
    5: "{pedra} suprema(o)",
    6: "{pedra} prismática(o)"
  };

  /** @type {Record<number, string>} */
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

  /**
   * @typedef {Object} LuckScrollConfig
   * @property {string} key Identificador interno do pergaminho.
   * @property {number} tier Nível do pergaminho (1 a 3).
   * @property {number} rarity Raridade numérica do item consumível.
   * @property {number} bonus Bônus percentual normalizado (ex.: 0.25 = 25%).
   * @property {string} label Rótulo legível.
   * @property {string[]} names Nomes em minúsculo reconhecidos no inventário.
   */

  /** @type {LuckScrollConfig[]} */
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

  const MIN_ELIGIBLE_ITEM_SCROLL_RARITY = 3;

  /** @type {Record<number, string>} */
  const DEFAULT_ITEM_SCROLL_MAP = { 3: "any", 4: "any", 6: "any", 7: "any", 8: "any" };

  /** @type {Record<string, string>} */
  const DEFAULT_GEM_SCROLL_MAP = { supreme: "any", prismatic: "any" };

  const UPGRADE_AMOUNT = 10;
  const MAX_CONSUMED_PER_BATCH = 3;
  const REQUIRED_LOW_GEM_COUNT = 3;
  const MAX_LOW_GEM_TIER = 3;
  const DEFAULT_MAX_FUSE_RARITY = 3;
  const REQUIRED_HIGH_GEM_COUNT = 4;
  const BACKGROUND_POLL_INTERVAL_MS = 20000;
  const MISSIONS_BACKGROUND_POLL_INTERVAL_MS = 10 * 60 * 1000;
  const FOCUS_DEBOUNCE_MS = 300;
  // Safety-net TTL: normal release occurs on definitive response or inventory refresh.
  const INFLIGHT_TTL_MS = 30000;

  const API_BASE_URL = "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com";
  const TARGET_URL = `${API_BASE_URL}/api/me/character`;
  const CHARACTER_SWITCH_URL = `${API_BASE_URL}/api/me/character/switch`;
  const FUSE_ENDPOINT = `${API_BASE_URL}/api/me/items/fuse`;
  const STAT_UPGRADE_BASE_URL = `${API_BASE_URL}/api/me/character/stats`;
  const GEM_COMBINE_ALL_URL = `${API_BASE_URL}/api/me/gems/combine-all`;
  const GEM_SUPREME_URL = `${API_BASE_URL}/api/me/gems/supreme`;
  const ENHANCE_PREVIEW_URL = `${API_BASE_URL}/api/me/items/enhance/preview`;
  const ENHANCE_EXECUTE_URL = `${API_BASE_URL}/api/me/items/enhance`;
  const MISSIONS_URL = `${API_BASE_URL}/api/missions`;
  const MISSIONS_CLAIM_URL = `${API_BASE_URL}/api/missions/claim`;

  window.RiftStreamConstants = {
    STAT_ORDER,
    DEFAULT_STATS,
    EQUIPMENT_SLOTS,
    DEFAULT_SLOTS,
    GEM_ORDER,
    DEFAULT_GEMS,
    HIGH_GEM_STAGES,
    HIGH_GEM_STORAGE_DEFAULTS,
    getHighGemStage,
    resolveHighGemSettings,
    GEM_PT_NAMES,
    GEM_TIER_LABELS,
    RARITY_LABELS,
    MIN_RARITY,
    MAX_RARITY,
    CELESTIAL_RARITY,
    LUCK_SCROLL_CONFIGS,
    MIN_ELIGIBLE_ITEM_SCROLL_RARITY,
    DEFAULT_ITEM_SCROLL_MAP,
    DEFAULT_GEM_SCROLL_MAP,
    UPGRADE_AMOUNT,
    MAX_CONSUMED_PER_BATCH,
    REQUIRED_LOW_GEM_COUNT,
    MAX_LOW_GEM_TIER,
    DEFAULT_MAX_FUSE_RARITY,
    REQUIRED_HIGH_GEM_COUNT,
    BACKGROUND_POLL_INTERVAL_MS,
    MISSIONS_BACKGROUND_POLL_INTERVAL_MS,
    FOCUS_DEBOUNCE_MS,
    INFLIGHT_TTL_MS,
    API_BASE_URL,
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
  };
})();
