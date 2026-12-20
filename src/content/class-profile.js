/** @fileoverview Aplica modelos somente após confirmar a classe em um inventário válido da aba principal. */
(() => {
  const { state: s, botCtx } = window.RiftStreamContentState;
  const P = window.RiftProfiles,
    storage = window.RiftStreamStorage;
  let pending = false,
    retries = 0;
  /** Suspende consumo durante a troca e descarta leituras de uma época anterior. */
  function evaluate() {
    if (s.temporary) {
      s.profilePending = false;
      return;
    }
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
    const current = () =>
      !s.temporary && botCtx.isEpochCurrent(epoch) && s.lastCharacterSnapshot?.cls === cls;
    void (async () => {
      try {
        const local = await storage.get(P.keys);
        if (!current() || local.riftTemporary) return;
        const patch = P.transition(P.snapshot(local), cls);
        if (patch) await storage.commit(patch, local.riftPrefRevision);
        if (!current()) return;
        const fresh = patch || local;
        s.profileBook = fresh.riftProfiles;
        Object.assign(s, window.RiftStreamHelpersCore.normalizeSettings(fresh));
        s.options = { tier: 3, ...fresh.advanced };
        window.RiftDiagnostics?.reconcile();
        retries = 0;
        s.profilePending = false;
        window.RiftWorkshop?.reset();
        window.RiftStreamContentPolling.applyBackgroundPollingState();
        void window.RiftStreamContentMain?.runCharacterCycle();
      } catch (error) {
        if (error.conflict && current() && retries++ < 3) {
          void Promise.resolve().then(evaluate);
          return;
        }
        window.RiftStreamContentState.logError("Falha ao carregar perfil. Consumo suspenso.");
      } finally {
        pending = false;
        if (!current()) evaluate();
      }
    })();
  }
  window.RiftClassProfile = { evaluate };
})();
