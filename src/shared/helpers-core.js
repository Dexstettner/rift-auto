/**
 * @fileoverview Funções utilitárias base: raridade, formatação, snapshots de personagem e foco de aba.
 * @module RiftStreamHelpersCore
 */
(() => {
  const {
    GEM_ORDER,
    GEM_PT_NAMES,
    GEM_TIER_LABELS,
    MIN_RARITY,
    MAX_RARITY,
    EQUIPMENT_SLOTS,
    DEFAULT_MAX_FUSE_RARITY,
    DEFAULT_SETTINGS,
    MIN_ELIGIBLE_ITEM_SCROLL_RARITY
  } = window.RiftStreamConstants;

  /**
   * Limita um valor numérico de raridade ao intervalo válido [MIN_RARITY, MAX_RARITY].
   * @param {unknown} value Valor bruto recebido do storage ou payload.
   * @param {number} [fallback=DEFAULT_MAX_FUSE_RARITY] Valor padrão caso seja NaN.
   * @returns {number} Raridade normalizada dentro dos limites.
   */
  function clampRarity(value, fallback = DEFAULT_MAX_FUSE_RARITY) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(MAX_RARITY, Math.max(MIN_RARITY, Math.trunc(num)));
  }

  /**
   * Verifica se uma raridade é suportada para determinado slot de equipamento.
   * Celestial (8) é permitida em todos os slots de equipamento.
   * @param {number} rarity Raridade do item.
   * @param {string} slot Slot do item (`weapon`, `armor`, `helmet`, `ring`).
   * @returns {boolean} Verdadeiro se o slot suportar a raridade.
   */
  function supportsRarityForSlot(rarity, slot) {
    return (
      Number.isInteger(rarity) &&
      rarity >= MIN_RARITY &&
      rarity <= MAX_RARITY &&
      (slot == null || EQUIPMENT_SLOTS.includes(slot) || (slot === "cosmetic" && [3, 4, 6].includes(rarity)))
    );
  }

  /**
   * Formata o rótulo legível de uma gema conforme tipo e tier.
   * @param {string} gemType Identificador da pedra (`topaz`, `ruby`, etc.).
   * @param {number} tier Tier da gema (1 a 6).
   * @returns {string} Nome formatado em português.
   */
  function formatGemTierLabel(gemType, tier) {
    const stone = GEM_PT_NAMES[gemType] || gemType;
    const template = GEM_TIER_LABELS[tier];
    if (!template) return stone;
    return template.replace("{pedra}", stone);
  }

  /**
   * Normaliza raridade para agrupamento de fusão (Evento=5 agrupa no bucket de Épico=3).
   * @param {number} rarity Raridade original do item.
   * @param {string|null} [slot=null] Slot opcional para validação de equipamento.
   * @returns {number|null} Raridade de fusão normalizada ou `null` se inválida.
   */
  function normalizeFusionRarity(rarity, slot = null) {
    if (!supportsRarityForSlot(rarity, slot)) return null;
    if (rarity === 5) return 3;
    return rarity;
  }

  /** @param {unknown} value Limite salvo. @returns {number} Evento usa o mesmo grupo de Épico. */
  function normalizeScrollRarity(value) {
    const rarity = clampRarity(value, MIN_ELIGIBLE_ITEM_SCROLL_RARITY);
    return Math.max(MIN_ELIGIBLE_ITEM_SCROLL_RARITY, normalizeFusionRarity(rarity));
  }

  /**
   * Converte somente preferências conhecidas e cria mapas independentes para cada automação.
   * @param {object} [stored] Dados locais, possivelmente parciais.
   * @returns {object} Preferências normalizadas para a interface e o estado em memória.
   */
  function normalizeSettings(stored = {}) {
    const settings = {};
    for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS)) {
      const value = stored[key] ?? fallback;
      if (typeof fallback === "boolean") settings[key] = value === true;
      else if (typeof fallback === "number") {
        settings[key] =
          key === "maxFuseRarity"
            ? forgeLimit(value)
            : key === "minScrollRarity"
              ? normalizeScrollRarity(value)
              : clampRarity(value, fallback);
      } else {
        settings[key] = Object.fromEntries(
          Object.entries(fallback).map(([name, initial]) => [
            name,
            typeof initial === "boolean" ? value[name] === true : (value[name] ?? initial)
          ])
        );
      }
    }
    return settings;
  }

  /**
   * Retorna a quantidade de itens exigida para fundir determinado bucket de raridade.
   * @param {number} fusionRarity Raridade normalizada de fusão.
   * @returns {number|null} 3 itens para raridades 0–1, 4 itens para raridades >= 2.
   */
  function getRequiredCountByFusionBucket(fusionRarity) {
    if (typeof fusionRarity !== "number" || Number.isNaN(fusionRarity)) return null;
    if (fusionRarity >= 0 && fusionRarity <= 1) return 3;
    if (Number.isInteger(fusionRarity) && fusionRarity >= 2 && fusionRarity <= 7) return 4;
    return null;
  }

  /**
   * Reconhece apenas snapshots completos de inventário, sem confundir respostas de preview.
   * @param {unknown} data Resposta direta ou envelopada em character.
   * @returns {Object|null} Snapshot utilizável para operações de inventário.
   */
  function extractInventorySnapshot(data) {
    const snapshot = Array.isArray(data?.character?.items) ? data.character : data;
    return snapshot && Number.isFinite(snapshot.gold) && Array.isArray(snapshot.items) ? snapshot : null;
  }

  /**
   * Indica se a aba atual está oculta, minimizada ou sem foco do usuário.
   * @returns {boolean} Verdadeiro se a página não estiver focada/visível.
   */
  function isPageUnfocusedOrHidden() {
    if (Boolean(document.hidden)) return true;
    if (typeof document.hasFocus === "function" && !document.hasFocus()) return true;
    return false;
  }

  /**
   * Identifica o tipo de gema (`topaz`, `sapphire`, etc.) a partir de um item ou chave.
   * @param {unknown} entry Objeto da gema ou item.
   * @param {string|null} [fallbackKey=null] Chave candidata quando `gems` vem como mapa.
   * @returns {string|null} Chave normalizada da gema ou `null`.
   */
  function resolveGemTypeFromEntry(entry, fallbackKey = null) {
    if (fallbackKey && GEM_ORDER.includes(String(fallbackKey).toLowerCase())) {
      return String(fallbackKey).toLowerCase();
    }
    if (!entry || typeof entry !== "object") return null;

    const candidates = [entry.gemType, entry.type, entry.kind, entry.subType, entry.stone, entry.name]
      .filter((v) => typeof v === "string")
      .map((v) => v.toLowerCase());

    const directMatch = candidates.find((v) => GEM_ORDER.includes(v));
    if (directMatch) return directMatch;

    for (const gemKey of GEM_ORDER) {
      if (candidates.some((c) => c.includes(gemKey))) return gemKey;
    }
    return null;
  }

  /** @param {object} i Equipamento. @returns {boolean} Pode ser sacrificado. */
  function safeDonor(i) {
    return Boolean(
      i?.id &&
      EQUIPMENT_SLOTS.includes(i.slot) &&
      !i.favorite &&
      !i.equipped &&
      !i.passive &&
      (i.gems == null || (Array.isArray(i.gems) && !i.gems.length))
    );
  }

  /** @param {object} i Candidato à forja. @returns {boolean} Auras válidas ficam restritas à forja. */
  function forgeable(i) {
    return (
      safeDonor(i) ||
      Boolean(
        i?.id &&
        i.slot === "cosmetic" &&
        [3, 4, 6].includes(i.rarity) &&
        i.kind &&
        !["vipaura", "promoaura"].includes(i.kind) &&
        !i.equipped &&
        !i.favorite &&
        !i.passive &&
        (!i.gems || (Array.isArray(i.gems) && !i.gems.length))
      )
    );
  }
  /** @param {number} r Entrada normalizada. @param {string} slot Slot. @returns {number|null} Saída suportada. */
  function forgeTarget(r, slot) {
    if (!supportsRarityForSlot(r, slot)) return null;
    if (r === 7) return EQUIPMENT_SLOTS.includes(slot) ? 8 : null;
    return [1, 2, 3, 4, 6, 4, 7][r] ?? null;
  }

  /** @param {unknown} value Teto de saída salvo. @returns {number} Zero suspende. Evento legado equivale ao destino Lendário. */
  function forgeLimit(value) {
    const limit = typeof value === "string" && /^[0-8]$/.test(value) ? Number(value) : value;
    if (!Number.isInteger(limit) || limit < 0 || limit > 8) return 0;
    return limit === 5 ? 4 : limit;
  }
  /** @param {number} input Origem do lote. @param {string} slot Tipo. @param {unknown} limit Teto de saída.
   * @returns {boolean} Confere o destino real, inclusive os saltos de Lendário a Imortal. */
  function withinForgeLimit(input, slot, limit) {
    const target = forgeTarget(input, slot);
    return Number.isInteger(target) && target > input && target <= forgeLimit(limit);
  }
  /** @param {object} item Peça observada. @param {unknown} limit Teto de saída. @returns {number|null} Grupo autorizado ou bloqueio. */
  function forgeBucket(item, limit) {
    if (!forgeable(item) || !Number.isInteger(item.rarity)) return null;
    const r = normalizeFusionRarity(item.rarity, item.slot);
    return withinForgeLimit(r, item.slot, limit) ? r : null;
  }
  /** @param {object} data Resposta da tentativa. @returns {string} Resultado da roleta. */
  function outcome(data) {
    if (data?.success === false) return data.itemsKept === true ? "protegida" : "perda";
    return data?.success === true || data?.result ? "sucesso" : "indeterminado";
  }
  window.RiftStreamHelpersCore = {
    safeDonor,
    forgeable,
    forgeTarget,
    forgeBucket,
    forgeLimit,
    withinForgeLimit,
    outcome,
    clampRarity,
    normalizeScrollRarity,
    normalizeSettings,
    supportsRarityForSlot,
    formatGemTierLabel,
    normalizeFusionRarity,
    getRequiredCountByFusionBucket,
    extractInventorySnapshot,
    isPageUnfocusedOrHidden,
    resolveGemTypeFromEntry
  };
})();
