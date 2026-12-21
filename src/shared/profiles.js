/** @fileoverview Esquema portátil de preferências e modelos. Nunca inclui sessão, credenciais ou inventário. */
import { profileFormat, validUUID } from "./modules/profile-format.js";
import { actions } from "./modules/policy.js";
(() => {
  const C = window.RiftStreamConstants,
    H = window.RiftStreamHelpersCore;
  const classes = { warrior: "Guerreiro", cleric: "Clérigo", archer: "Arqueiro" };
  const limits = {
    keepBest: [0, 999],
    keepLevel: [0, 999999],
    stockMin: [0, 999],
    craftTarget: [0, 999],
    bagThreshold: [0, 100],
    cap_gold: [0, 999999999999],
    cap_items: [0, 999999999999],
    cap_scrolls: [0, 999999999999],
    cap_gems: [0, 999999999999],
    reserve: [0, 1e12],
    fragmentReserve: [0, 999999],
    recycleLevel: [0, 999999],
    minChance: [0, 100],
    tier: [1, 3],
    batch: [1, 30]
  };
  const choices = { craftMode: [0, 1, 2, 3], recycleMax: [0, 1, 2, 3, 4, 6], period: [1, 6, 24] };
  const flags = [
    "warnOnlyChance",
    "warnOnlyCost",
    "keepBetter",
    "bagPriority",
    "conservative",
    "library",
    "preferProtection",
    "auras",
    "monitor",
    "cheap",
    "single",
    "recycle",
    "continuousRecycle",
    "autoCraft",
    "autoAlchemyLevel",
    ...C.GEM_ORDER,
    ...[4, 6, 7, 8, ...C.EQUIPMENT_SLOTS, "cosmetic"].map((v) => "protect_" + v),
    ...[0, 1, 2, 3, 4, 6, 7, 8].map((v) => "craftTier_" + v),
    ...C.EQUIPMENT_SLOTS.flatMap((v) => ["craft_" + v, "recycle_" + v])
  ];
  const goals = {
    goalForge: "Forja · raridade obtida",
    goalGold: "Atributos · saldo até (ouro)",
    goalGem4: "Gemas básicas · estoque tier 4",
    goalGem5: "Supremas em estoque",
    goalGem6: "Prismáticas em estoque",
    goalLevel: "Aprimoramento · nível da peça",
    goalAlchemy: "Alquimia · nível",
    goalHonor: "Duelos · honra"
  };
  const slots = { weapon: "Arma", armor: "Armadura", helmet: "Capacete", ring: "Anel", cosmetic: "Aura" };
  for (const k of Object.keys(actions)) limits["rank_" + k] = [1, Object.keys(actions).length];
  for (const k of Object.keys(goals)) limits[k] = [0, 1e12];
  choices.goalForge = [0, 1, 2, 3, 4, 6, 7, 8];
  for (const slot of Object.keys(slots)) {
    choices["maxFuseRarity_" + slot] = [-1, ...choices.goalForge];
    if (slot !== "cosmetic") limits["maxDonorRarity_" + slot] = [-1, 8];
    limits["chance_" + slot] = [0, 100];
  }
  limits.shieldPrice = [0, 1e12];
  limits.lossLimit = [0, 100];
  limits.forgeOrder = [0, 4];
  flags.push("reservePriority", "saveLuck");
  flags.push(
    "batchCraft",
    "sortChests",
    "duelInspect",
    "duelRank",
    "duelMissions",
    "duelHistory",
    "duelAvoid"
  );
  for (let i = 1; i <= 10; i++) flags.push("protectChest" + i);
  for (const slot of [...Object.keys(slots), "rare"]) limits["chest_" + slot] = [0, 10];
  Object.assign(limits, {
    craftLot: [1, 100],
    chestTier: [0, 8],
    chestReserve: [0, 49],
    duelCandidates: [1, 5],
    duelGain: [0, 9999],
    duelLoss: [0, 9999]
  });
  const advanced = Object.fromEntries(
    [...flags, ...Object.keys(limits), ...Object.keys(choices)].map((k) => [k, true])
  );
  const defaults = { ...C.DEFAULT_SETTINGS, advanced: {}, duelClasses: [], settingsScale: 100 };
  const empty = () => ({ items: [], active: "", base: null });
  const keys = { ...defaults, riftProfiles: empty(), riftTemporary: null, riftPrefRevision: 0 };
  const object = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const validName = (x) =>
    typeof x === "string" && x.length > 0 && x.length <= 48 && x.trim() === x && !/[\x00-\x1f]/.test(x);
  /** @param {boolean} ok Condição do contrato. @param {string} key Nome conhecido. */
  function check(ok, key) {
    if (!ok) throw Error("Configuração inválida ou incompatível · " + key);
  }
  /** @param {object} data Registro. @param {object} allowed Chaves reconhecidas. @param {boolean} [all] Exigir completude. */
  function shape(data, allowed, all = true) {
    check(
      object(data) &&
        Object.keys(data).every((k) => Object.hasOwn(allowed, k)) &&
        (!all || Object.keys(data).length === Object.keys(allowed).length),
      "estrutura"
    );
  }
  /** @param {object} raw Preferências portáteis completas. @returns {object} Configuração validada. */
  function validate(raw) {
    shape(raw, defaults);
    const normalized = H.normalizeSettings(raw);
    const scrolls = ["none", "any", ...C.LUCK_SCROLL_CONFIGS.map((v) => v.key)];
    for (const [key, initial] of Object.entries(C.DEFAULT_SETTINGS)) {
      const v = raw[key];
      if (object(initial)) {
        shape(v, initial);
        for (const [name, base] of Object.entries(initial))
          check(typeof base === "boolean" ? typeof v[name] === "boolean" : scrolls.includes(v[name]), key);
      } else check(v === normalized[key] && (typeof v !== "number" || Number.isSafeInteger(v)), key);
    }
    check(
      Number.isInteger(raw.settingsScale) && raw.settingsScale >= 90 && raw.settingsScale <= 130,
      "escala"
    );
    check(
      Array.isArray(raw.duelClasses) &&
        raw.duelClasses.every((c) => typeof c === "string" && Object.hasOwn(classes, c)) &&
        new Set(raw.duelClasses).size === raw.duelClasses.length,
      "duelos"
    );
    shape(raw.advanced, advanced, false);
    for (const [key, v] of Object.entries(raw.advanced)) {
      if (flags.includes(key)) check(typeof v === "boolean", key);
      else if (choices[key]) check(choices[key].includes(v), key);
      else check(Number.isSafeInteger(v) && v >= limits[key][0] && v <= limits[key][1], key);
    }
    return raw;
  }
  /** @param {object} book Modelos e configuração anterior à ativação por classe. */
  function validateBook(book) {
    shape(book, empty());
    check(Array.isArray(book.items) && book.items.length <= 40, "até 40 perfis");
    const ids = new Set(),
      names = new Set(),
      bindings = new Set();
    for (const item of book.items) {
      const identified = Object.hasOwn(item, "id");
      const meta = {};
      for (const key of ["locked", "favorite", "scope"])
        if (Object.hasOwn(item, key)) {
          check(
            identified &&
              (key === "scope"
                ? validName(item.scope) || item.scope === "rift-profile-id:" + item.id
                : typeof item[key] === "boolean"),
            key
          );
          meta[key] = true;
        }
      shape(item, { name: 1, cls: 1, settings: 1, ...meta, ...(identified ? { id: 1 } : {}) });
      if (identified) {
        check(validUUID(item.id) && !ids.has(item.id), "UUID do perfil");
        ids.add(item.id);
      }
      check(validName(item.name) && !names.has(item.name.toLowerCase()), "nome do perfil");
      names.add(item.name.toLowerCase());
      if (item.cls !== "") {
        check(
          typeof item.cls === "string" && Object.hasOwn(classes, item.cls) && !bindings.has(item.cls),
          "vínculo de classe"
        );
        bindings.add(item.cls);
      }
      validate(item.settings);
    }
    if (book.active) {
      check(
        book.items.some((i) => i.name === book.active && i.cls),
        "perfil ativo"
      );
      validate(book.base);
    } else check(book.active === "" && book.base === null, "perfil geral");
  }
  /** @param {object} local Estado persistido. @returns {object} Apenas dados conhecidos, com alterações do perfil em uso. */
  function snapshot(local) {
    if (local.riftTemporary) local = { ...local, ...local.riftTemporary.base };
    const settings = validate({
      ...H.normalizeSettings(local),
      settingsScale: local.settingsScale ?? 100,
      duelClasses: local.duelClasses ?? [],
      advanced: Object.fromEntries(
        Object.entries(local.advanced || {}).filter(([k]) => Object.hasOwn(advanced, k))
      )
    });
    const book = globalThis.structuredClone(local.riftProfiles ?? empty());
    validateBook(book);
    const current = book.items.find((i) => i.name === book.active);
    if (current) current.settings = settings;
    return Object.defineProperty({ settings, book }, "revision", { value: local.riftPrefRevision ?? 0 });
  }
  /** @param {object} data Estado portátil. @param {string} cls Classe confirmada pela aba principal. @returns {object|null} Uma escrita única ou nenhuma. */
  function transition({ settings, book }, cls) {
    const next = book.items.find((i) => i.cls && i.cls === cls);
    if ((next?.name || "") === book.active) return null;
    const target = next?.settings ?? book.base;
    return {
      ...target,
      debug: settings.debug,
      settingsScale: settings.settingsScale,
      riftProfiles: {
        items: book.items,
        active: next?.name || "",
        base: next ? (book.base ?? settings) : null
      }
    };
  }
  /** @param {unknown} a Valor salvo. @param {unknown} b Valor efetivo. @returns {boolean} Igualdade sem depender da ordem das chaves. */
  function equal(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b))
      return false;
    return (
      Object.keys(a).length === Object.keys(b).length &&
      Object.keys(a).every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]))
    );
  }
  /** @param {object} data Documento validado do schema 1. */
  function consistent({ settings, book }) {
    const active = book.items.find((i) => i.name === book.active);
    if (active && !equal(settings, active.settings))
      throw Error(
        "As configurações do backup divergem do perfil ativo. Corrija o arquivo antes de importar."
      );
  }
  /** @param {object} live Estado confirmado. @param {string} name Perfil escolhido.
   * @param {string} [destination] Perfil de destino confirmado na ação de cópia.
   * @returns {object} Prévia reversível. */
  function applyModel(live, name, destination = "") {
    const next = globalThis.structuredClone(live);
    const saved = next.book.items.find((i) => i.name === name);
    if (!saved) throw Error("Perfil indisponível.");
    const active = next.book.items.find((i) => i.name === next.book.active);
    if (active && active !== saved) {
      if (destination !== active.name)
        throw Error("Use na sessão ou confirme o perfil de destino antes de copiar.");
      if (active.locked) throw Error("O perfil de destino está protegido.");
    } else if (destination) throw Error("O perfil ativo mudou. Refaça a prévia.");
    next.settings = {
      ...globalThis.structuredClone(saved.settings),
      debug: live.settings.debug,
      settingsScale: live.settings.settingsScale
    };
    if (active && !equal(active.settings, next.settings)) {
      if (next.book.items.length >= 40)
        throw Error("Libere espaço para preservar uma cópia do perfil ativo.");
      let n = 1,
        copy;
      do {
        copy = active.name.slice(0, 32).trimEnd() + " (cópia " + n++ + ")";
      } while (next.book.items.some((i) => i.name.toLowerCase() === copy.toLowerCase()));
      next.book.items.push({ name: copy, cls: "", settings: active.settings });
      active.settings = next.settings;
    }
    validateBook(next.book);
    return next;
  }
  /** @param {object} data Estado validado. @returns {object} Documento de backup. */
  function pack(data) {
    validate(data.settings);
    validateBook(data.book);
    consistent(data);
    return {
      format: "rift-auto-preferences",
      schema: 1,
      version: (globalThis.browser || globalThis.chrome)?.runtime?.getManifest?.().version ?? "5.2.0",
      created: new Date().toISOString(),
      ...data
    };
  }
  /** @param {object} raw Documento JSON. @returns {object} Dados selecionados para prévia. */
  function unpack(raw) {
    if (raw?.schemaVersion === 2) return format.decodeV2(raw);
    shape(raw, { format: 1, schema: 1, version: 1, created: 1, settings: 1, book: 1 });
    check(
      raw.format === "rift-auto-preferences" &&
        raw.schema === 1 &&
        typeof raw.version === "string" &&
        /^[45]\.\d+\.\d+$/.test(raw.version) &&
        Number.isFinite(Date.parse(raw.created)),
      "versão"
    );
    validate(raw.settings);
    validateBook(raw.book);
    consistent(raw);
    return { settings: raw.settings, book: raw.book };
  }
  /** @param {object} raw Backup externo. @returns {object} A classe local será confirmada pela aba executora. */
  function importBook(raw) {
    const data = format.identify(unpack(raw));
    if (!data.book.active) return data;
    return snapshot(transition(data, ""));
  }
  const format = profileFormat({ check, shape, validate, validateBook, consistent, defaults });
  /** @param {object} live Leitura validada. @param {object|null} previous Cópia original opcional.
   * @returns {object|null} Alteração única, protegida pela revisão do escritor. */
  function migration(live, previous) {
    if (!live.book.items.some((i) => !i.id)) return null;
    const { book } = format.identify(live);
    return { riftProfiles: book, ...(previous ? {} : { riftMigrationBackup: pack(live) }) };
  }
  window.RiftProfiles = {
    migration,
    importBook,
    ...format,
    actions,
    editor: { flags, limits, choices },
    goals,
    slots,
    classes,
    defaults,
    keys,
    validate,
    validateBook,
    snapshot,
    transition,
    pack,
    unpack,
    applyModel,
    validName
  };
})();
