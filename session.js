/** @fileoverview Registra a sessão do interruptor geral e transições reais de versão. */
(() => {
  const api = globalThis.browser || chrome;
  const U = globalThis.RiftUpdates;
  const version = U.installed(api.runtime.getManifest());
  let serial = Promise.resolve();
  /** @param {Function} fn Tarefa de armazenamento. Preserva a ordem ao alternar o bot rapidamente. */
  function enqueue(fn) {
    serial = serial.then(fn).catch(() => console.warn("Não foi possível sincronizar a sessão do Rift Auto."));
  }
  /** @param {boolean} enabled Estado geral. @param {number} at Instante da alteração.
   * Mantém o início durante suspensões do service worker. */
  async function setStart(enabled, at) {
    const session = api.storage.session;
    if (!enabled) await session.remove("riftStartedAt");
    else if (!(await session.get("riftStartedAt")).riftStartedAt) await session.set({ riftStartedAt: at });
  }
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.masterEnabled) return;
    const at = Date.now();
    enqueue(() => setStart(changes.masterEnabled.newValue === true, at));
  });
  /** @param {string} [previous] Versão numérica conhecida pelo navegador no primeiro upgrade. */
  async function record(previous) {
    const { riftVersion: stored } = await api.storage.local.get("riftVersion");
    const from = stored?.current || previous;
    if (from === version || (!stored && !previous)) return;
    await migratePreferences();
    const notice = !!U.parse(from) && U.compare(version, from) > 0;
    await api.storage.local.set({ riftVersion: { current: version, from: notice ? from : null, notice } });
  }
  /**
   * Converte chaves anteriores durante a atualização. Valores atuais explícitos têm prioridade.
   * Só remove os originais após gravação bem-sucedida. Pode ser repetida após interrupção.
   * @returns {Promise<void>}
   */
  async function migratePreferences() {
    const replacements = {
      popupScale: ["settingsScale"],
      autoHighTierGems: ["autoSupremeGems", "autoPrismaticGems"],
      highGemsEnabled: ["supremeGemsEnabled", "prismaticGemsEnabled"],
      useHighGemLuckScroll: ["useSupremeGemLuckScroll", "usePrismaticGemLuckScroll"]
    };
    const local = api.storage.local;
    const values = await local.get([...Object.keys(replacements), ...Object.values(replacements).flat()]);
    const obsolete = Object.keys(replacements).filter((key) => Object.hasOwn(values, key));
    if (!obsolete.length) return;
    const patch = {};
    for (const key of obsolete) {
      for (const target of replacements[key]) {
        if (values[target] == null && values[key] != null) patch[target] = values[key];
      }
    }
    if (Object.keys(patch).length) await local.set(patch);
    await local.remove(obsolete);
  }

  api.runtime.onInstalled.addListener((details) =>
    enqueue(async () => {
      if (details.reason === "install") {
        await api.storage.local.set({ riftVersion: { current: version, from: null, notice: false } });
      } else if (details.reason === "update") {
        await record(details.previousVersion);
      }
    })
  );
  const opened = Date.now();
  enqueue(async () => {
    const { masterEnabled } = await api.storage.local.get("masterEnabled");
    await setStart(masterEnabled === true, opened);
  });
  // Uma falha no relógio de sessão não deve impedir a migração local.
  enqueue(() => record());
})();
