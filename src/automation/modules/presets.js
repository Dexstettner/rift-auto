import { timing } from "../../shared/modules/policy.js";
/** Carregamento e invalidação dos presets e reservas. @param {object} deps Dependências locais. @returns {object} Operações deste módulo. */
export function createPresets({ s, request, reset }) {
  let preparing,
    protection = null,
    validUntil = 0,
    owner,
    generation = 0;
  /** @param {object} data Lista de presets. @returns {Set<string>} IDs a preservar. */
  function protectedIds(data) {
    if (!Array.isArray(data?.slots)) throw Error("Resposta de presets incompleta.");
    const result = new Set();
    for (const row of data.slots) {
      if (!Array.isArray(row.items) && row.saved !== false) throw Error("Preset incompleto.");
      for (const entry of row.items || []) {
        if (entry.item && !entry.item.id) throw Error("Item de preset sem ID.");
        if (entry.item) result.add(entry.item.id);
      }
    }
    return result;
  }
  const editing = new Map();
  /** @param {object} change Escrita observada em qualquer aba do jogo. */
  function presetChange(change) {
    if (!change?.id) return;
    reset();
    if (change.pending) editing.set(change.id, change.at + timing.presetEdit);
    else editing.delete(change.id);
  }
  /** @returns {boolean} Presets atuais disponíveis. */
  function ready() {
    return !!protection && owner === s.lastCharacterSnapshot?.cls && Date.now() < validUntil;
  }
  let previousSnapshot, previousOptions, previousPresets, held;
  /** @returns {Map} Reservas válidas somente para a fotografia, preferências e presets atuais. */
  function reserves() {
    if (
      previousSnapshot !== s.lastCharacterSnapshot ||
      previousOptions !== s.options ||
      previousPresets !== protection ||
      !held
    ) {
      held = window.RiftStock?.protections(s, protection || new Set()) ?? new Map();
      previousSnapshot = s.lastCharacterSnapshot;
      previousOptions = s.options;
      previousPresets = protection;
    }
    return held;
  }
  /** @param {string} id ID candidato. @returns {boolean} Bloqueio por preset ou falta de dados. */
  function blocked(id) {
    return !ready() || protection.has(id) || reserves().has(id) || !!window.RiftDiagnostics?.unsafe(id);
  }

  /** Carrega a proteção antes de qualquer consumo. @returns {Promise<void>} */
  async function prepare() {
    for (const [key, until] of editing) if (until <= Date.now()) editing.delete(key);
    if (editing.size) throw Error("Presets alterados. Aguardando confirmação.");
    if (ready() || preparing) {
      window.RiftStreamContentMain?.avoided?.("PRESETS");
      return preparing;
    }
    const task = loadPresets();
    preparing = task;
    try {
      await task;
    } finally {
      if (task === preparing) preparing = null;
    }
  }
  /** Confirma classe e geração antes de conceder autorização de consumo. */
  async function loadPresets() {
    protection = null;
    const before = generation,
      cls = s.lastCharacterSnapshot?.cls;
    const ids = protectedIds(await request("PRESETS"));
    if (before !== generation || cls !== s.lastCharacterSnapshot?.cls)
      throw Error("Personagem ou presets alterados.");
    protection = ids;
    owner = cls;
    validUntil = Date.now() + timing.presetCache;
  }

  return {
    ready,
    reserves,
    blocked,
    prepare,
    presetChange,
    protectedIds,
    get generation() {
      return generation;
    },
    get size() {
      return protection?.size ?? 0;
    },
    invalidate() {
      generation++;
      preparing = null;
      protection = null;
    }
  };
}
