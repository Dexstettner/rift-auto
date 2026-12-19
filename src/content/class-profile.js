/** @fileoverview Aplica modelos somente após confirmar a classe em um inventário válido da aba principal. */
(() => {
  const { state: s, botCtx } = window.RiftStreamContentState;
  const P = window.RiftProfiles,
    storage = window.RiftStreamStorage;
  let pending = false;
  /** Suspende consumo durante a troca e descarta leituras de uma época anterior. */
  function evaluate() {
    if (!botCtx.isEpochCurrent(s.characterEpoch) || !s.lastCharacterSnapshot) return;
    if (pending) {
      s.profilePending = true;
      return;
    }
    const cls = s.lastCharacterSnapshot.cls;
    const book = s.profileBook;
    const expected = book?.items?.find((i) => i.cls && i.cls === cls)?.name || "";
    const linked = !!(book?.active || book?.items?.some((i) => i.cls));
    s.profilePending = linked && (!cls || expected !== book.active);
    if (!s.profilePending || !cls) return;
    pending = true;
    const epoch = s.characterEpoch;
    const current = () => botCtx.isEpochCurrent(epoch) && s.lastCharacterSnapshot?.cls === cls;
    void (async () => {
      try {
        const local = await storage.get(P.keys);
        if (!current()) return;
        const patch = P.transition(P.snapshot(local), cls);
        if (patch) await storage.set(patch);
        if (!current()) return;
        const fresh = patch || local;
        s.profileBook = fresh.riftProfiles;
        Object.assign(s, window.RiftStreamHelpersCore.normalizeSettings(fresh));
        s.options = { tier: 3, ...fresh.advanced };
        window.RiftDiagnostics?.reconcile();
        s.profilePending = false;
        window.RiftWorkshop?.reset();
        window.RiftStreamContentPolling.applyBackgroundPollingState();
        void window.RiftStreamContentMain?.runCharacterCycle();
      } catch {
        window.RiftStreamContentState.logError("Falha ao carregar perfil. Consumo suspenso.");
      } finally {
        pending = false;
        if (!current()) evaluate();
      }
    })();
  }
  window.RiftClassProfile = { evaluate };
})();
