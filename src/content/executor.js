/** @fileoverview Uma aba executora por origem e perfil. A preferência de transferência só ordena a eleição. */
import { energy } from "../shared/modules/energy.js";
import { capabilities } from "../shared/modules/capabilities.js";
import { timing } from "../shared/modules/policy.js";
(() => {
  const api = globalThis.browser || chrome;
  const { state: s, polls, queueStatus, resetExecution } = window.RiftStreamContentState;
  const storage = window.RiftStreamStorage;
  const features = capabilities(api);
  const id = features.uuid ? crypto.randomUUID() : null;
  const locks = features.locks && features.uuid ? globalThis.navigator.locks : null;
  let authenticated = false,
    frozen = false,
    loaded = false,
    waiting,
    release,
    hold,
    watch,
    recoveryTimer,
    preference,
    readFailures = 0,
    retryAt = 0,
    confirming = null,
    failed = false;
  s.observer = true;
  const eligible = () =>
    loaded &&
    authenticated &&
    !!locks &&
    s.masterEnabled &&
    !s.sessionExpired &&
    !frozen &&
    !!api.runtime?.id;
  const preferred = () => preference?.until > Date.now() && preference.id !== id;
  /** Exige uma leitura iniciada após o prazo da escrita anterior, inclusive na nova aba.
   * @param {{id:string,until:number}} intent Identificador opaco e prazo máximo da tentativa. */
  function recover(intent) {
    if (s.observer || !intent || s.reconciling?.id === intent.id) return;
    clearTimeout(recoveryTimer);
    s.reconciling = { id: intent.id, until: intent.until };
    s.lastCharacterSnapshot = null;
    polls.cancel("CHARACTER");
    const read = () => {
      if (!s.observer && s.reconciling?.id === intent.id) polls.request("CHARACTER");
    };
    if (intent.until > Date.now()) recoveryTimer = setTimeout(read, intent.until - Date.now() + 1);
    else read();
  }
  /** @param {number} epoch Sessão da leitura aceita. @returns {Promise<void>} Libera somente após confirmação do background. */
  async function reconcile(epoch) {
    const intent = s.reconciling;
    if (
      !intent ||
      confirming === intent ||
      !s.lastCharacterSnapshot ||
      s.observer ||
      Date.now() < intent.until ||
      s.characterEpoch !== epoch
    )
      return;
    confirming = intent;
    try {
      await confirm(intent, epoch);
    } finally {
      if (confirming === intent) confirming = null;
    }
  }
  /** @param {object} intent Reserva observada. @param {number} epoch Sessão da leitura.
   * Une confirmações simultâneas e descarta respostas de uma executora anterior. */
  async function confirm(intent, epoch) {
    const ack = await window.RiftControl.ledger({ action: "reconcile", id: intent.id });
    if (s.observer || s.reconciling !== intent || s.characterEpoch !== epoch) return;
    if (!ack?.ok) {
      try {
        const { riftPendingWrite: pending } = await storage.get({ riftPendingWrite: null });
        if (s.reconciling !== intent || s.observer || s.characterEpoch !== epoch) return;
        if (pending) {
          recover(pending);
          return;
        }
      } catch {
        return;
      }
    }
    s.reconciling = null;
    clearTimeout(recoveryTimer);
    s.lastRecovery = Date.now();
    void window.RiftDuels?.sync?.();
    if (!document.hidden) polls.request("MISSIONS");
    void window.RiftStreamContentMain?.runCharacterCycle();
  }
  /** Confere prazos e pede somente leituras se a automação parou de receber o personagem. */
  function inspect() {
    if (!eligible()) {
      sync();
      return;
    }
    if (s.observer || s.switching) return;
    if (s.reconciling) {
      if (Date.now() >= s.reconciling.until) polls.request("CHARACTER");
      return;
    }
    void window.RiftDuels?.sync?.();
    const q = queueStatus();
    if (q.type || !polls.usesCharacter()) return;
    if (Date.now() - (s.lastUpdate || s.startedAt) > timing.stale && polls.request("CHARACTER"))
      s.recoveryRequestedAt = Date.now();
  }
  /** Informa a troca de executora. O serviço confirma o papel por mensagem antes de proteger. */
  function changed() {
    try {
      api.runtime.sendMessage?.({ channel: "rift-farm-check" })?.catch(() => {});
    } catch {
      /* Contexto encerrado. */
    }
  }
  /** Reagenda só o monitor da aba que possui a trava. */
  function configureWatch() {
    clearInterval(watch);
    if (!s.observer) watch = setInterval(inspect, energy(s.energy).watch);
  }
  /** Interrompe a fila local e aguarda o prazo da solicitação já enviada antes de ceder a trava. */
  function relinquish() {
    s.observer = true;
    changed();
    clearInterval(watch);
    clearTimeout(recoveryTimer);
    s.reconciling = null;
    window.RiftStreamContentPolling.applyBackgroundPollingState();
    const done = release;
    release = null;
    const pending = queueStatus();
    resetExecution("Aba em observação.");
    if (pending.type && pending.deadline > Date.now() && !frozen) {
      setTimeout(done, Math.min(timing.maxWait, pending.deadline - Date.now()));
    } else done();
  }
  /** Disputa uma única trava. O navegador remove o proprietário quando a aba é fechada. */
  function sync() {
    clearTimeout(hold);
    if (!eligible() || preferred()) {
      if (waiting && !release) waiting.abort();
      if (release) relinquish();
      if (eligible() && preferred())
        hold = setTimeout(sync, Math.min(timing.maxWait, preference.until - Date.now() + 10));
      return;
    }
    if (waiting || failed) return;
    if (retryAt > Date.now()) {
      hold = setTimeout(sync, Math.min(timing.maxWait, retryAt - Date.now()));
      return;
    }
    const controller = new AbortController();
    waiting = controller;
    locks
      .request("rift-auto-executor", { signal: controller.signal }, async () => {
        if (controller.signal.aborted || !eligible() || preferred()) return;
        let riftPendingWrite;
        try {
          ({ riftPendingWrite } = await storage.get({ riftPendingWrite: null }));
          readFailures = retryAt = 0;
        } catch {
          // Cede a trava e repete somente a leitura local. Nunca assume sem conhecer a reserva.
          readFailures = Math.min(6, readFailures + 1);
          retryAt = Date.now() + Math.min(timing.maxWait, 1000 * 2 ** (readFailures - 1));
          return;
        }
        if (controller.signal.aborted || !eligible() || preferred()) return;
        const held = new Promise((resolve) => {
          release = resolve;
        });
        s.observer = false;
        if (riftPendingWrite) recover(riftPendingWrite);
        if (preference?.id === id && preference.until > Date.now())
          void storage.set({ riftHandoff: null }).catch(() => {});
        s.energyDelays = [];
        s.startedAt = Date.now();
        s.lastCycle = 0;
        s.lastSuccess = 0;
        s.lastResponse = 0;
        s.lastRecovery = 0;
        s.recoveryRequestedAt = 0;
        window.RiftStreamContentPolling.applyBackgroundPollingState({ masterEnabled: true });
        if (!s.reconciling && !document.hidden) polls.request("MISSIONS");
        window.RiftControl.publish();
        configureWatch();
        void window.RiftDuels?.sync?.();
        changed();
        await held;
      })
      .catch((e) => {
        if (e.name !== "AbortError") {
          failed = true;
          s.observer = true;
          clearInterval(watch);
        }
      })
      .finally(() => {
        waiting = null;
        if (!failed) sync();
      });
  }
  /** @returns {object} Estado sem identificadores de conta, conteúdo de pedidos ou credenciais. */
  function health() {
    const queue = queueStatus();
    const duel = window.RiftDuels?.view?.();
    const stalled =
      !s.observer &&
      polls.usesCharacter() &&
      !s.switching &&
      Date.now() - (s.lastUpdate || s.startedAt) > timing.stale;
    const role = !s.masterEnabled
      ? "Bot desligado"
      : s.sessionExpired
        ? "Sessão expirada"
        : !locks || failed
          ? features.uuid
            ? "Trava indisponível"
            : "Identificadores indisponíveis"
          : !authenticated
            ? "Aguardando autenticação"
            : frozen
              ? "Suspensa"
              : s.observer
                ? "Observadora"
                : "Principal";
    return {
      role,
      startedAt: s.startedAt,
      hasReading: !!s.lastUpdate,
      switching: s.switching || s.profilePending,
      dueling: !!duel?.active,
      nextDuel: duel?.next,
      duelBusy: !!duel?.busy,
      lastDuel: s.lastDuel,
      canTake: eligible() && s.observer && !failed,
      online: navigator.onLine !== false,
      stalled,
      idle: !polls.usesCharacter(),
      lastReading: s.lastUpdate || s.startedAt,
      delay: s.energyDelays?.at(-1) ?? null,
      lateCount: s.energyDelays?.filter((ms) => ms > 40000).length ?? 0,
      queue,
      lastCycle: s.lastCycle,
      lastResponse: s.lastResponse,
      lastSuccess: s.lastSuccess,
      lastRecovery: s.lastRecovery,
      reconciling: !!s.reconciling,
      pauses: window.RiftRecovery.list()
    };
  }
  api.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== api.runtime.id || msg?.channel !== "rift-health") return;
    if (
      msg.action === "read" &&
      !s.observer &&
      eligible() &&
      !s.switching &&
      !s.profilePending &&
      !s.reconciling &&
      navigator.onLine !== false &&
      !queueStatus().type &&
      !queueStatus().queued &&
      !window.RiftRecovery.list().length &&
      polls.request("CHARACTER")
    )
      s.recoveryRequestedAt = Date.now();
    if (msg.action === "watchdog" && !s.observer && eligible() && navigator.onLine !== false) inspect();
    if (
      msg.action === "watchdog" &&
      !s.observer &&
      eligible() &&
      navigator.onLine !== false &&
      !s.reconciling &&
      !s.profilePending &&
      !s.switching &&
      !window.RiftRecovery.list().length &&
      s.lastCharacterSnapshot &&
      polls.usesCharacter() &&
      s.lastUpdate > s.lastCycle &&
      Date.now() - s.lastCycle > timing.stale &&
      !queueStatus().type
    )
      void window.RiftStreamContentMain?.runCharacterCycle();
    if (msg.action === "take" && health().canTake) {
      storage.set({ riftHandoff: { id, until: Date.now() + timing.handoff } }).then(
        () => reply({ requested: true }),
        () => reply({ requested: false })
      );
      return true;
    }
    if (msg.action === "support" || msg.action === "releaseGuard") {
      if (
        msg.action === "releaseGuard" &&
        msg.documentKey === id &&
        msg.epoch === s.characterEpoch &&
        !s.switching
      )
        window.RiftDiagnostics.release(msg.id, msg.rule);
      const { botCtx } = window.RiftStreamContentState,
        checks = [];
      window.RiftControl.diagnose(s, botCtx, window.RiftControl.inventory(s, botCtx), checks);
      const h = health(),
        o = s.options || {};
      const preferences = {};
      for (const name of [
        "masterEnabled",
        "debug",
        "autoFuse",
        "autoEnhance",
        "autoStatLevelUp",
        "autoGemCombine",
        "autoSupremeGems",
        "autoPrismaticGems",
        "maxFuseRarity",
        "maxDonorRarity",
        "conservative",
        "reserve",
        "cap_gold",
        "cap_items",
        "cap_gems",
        "cap_scrolls",
        "minChance",
        "lossLimit",
        "autoCraft",
        "recycle",
        "autoAlchemyLevel",
        "bagThreshold"
      ]) {
        const value = s[name] ?? o[name];
        if (typeof value === "boolean" || Number.isFinite(value)) preferences[name] = value;
      }
      preferences.warnOnlyChance = o.warnOnlyChance === true;
      preferences.warnOnlyCost = o.warnOnlyCost === true;
      reply({
        documentKey: id,
        epoch: s.characterEpoch,
        role: h.role,
        checks,
        preferences,
        queue: { ...h.queue, polls: polls.count(), pauses: h.pauses },
        logs: window.RiftDebugLog.summary(),
        ...window.RiftDiagnostics.report()
      });
      return;
    }
    if (msg.action === "overview") {
      const ch = s.lastCharacterSnapshot;
      const arena = window.RiftDuels?.view?.();
      const h = health();
      reply({
        ...h,
        cls: ch?.cls,
        level: ch?.level,
        gold: ch?.gold,
        occupancy: ch && window.RiftStock?.occupancy(s),
        bag: ch?.items?.filter((i) => !i.equipped).length,
        updated: s.lastUpdate,
        reset: s.missionResetAt,
        done: s.missionsResumeAt > Date.now(),
        next: arena?.next,
        dueling: !!arena?.active,
        profile: s.temporary?.name ?? s.profileBook?.active,
        profilePending: !!s.profilePending,
        entries:
          h.role === "Principal"
            ? window.RiftControl?.diagnose(
                s,
                window.RiftStreamContentState.botCtx,
                window.RiftControl.inventory(s, window.RiftStreamContentState.botCtx)
              )
            : {}
      });
      return;
    }
    reply(health());
  });

  /** Impede nova atividade até o retorno do documento. */
  function suspend() {
    frozen = true;
    sync();
  }
  /** Reinicia a eleição quando o documento volta a executar. */
  function resume() {
    frozen = false;
    sync();
  }
  window.addEventListener("pagehide", suspend);
  document.addEventListener("freeze", suspend);
  window.addEventListener("pageshow", resume);
  document.addEventListener("resume", resume);
  window.addEventListener("online", () => {
    if (s.observer) return;
    if (polls.usesCharacter()) polls.request("CHARACTER");
    polls.request("MISSIONS");
  });
  window.RiftExecutor = {
    sync,
    configureWatch,
    health,
    recover,
    reconcile,
    handoff(value) {
      preference = value;
      sync();
    },
    authenticated() {
      authenticated = true;
      sync();
    },
    start() {
      loaded = true;
      sync();
    }
  };
})();
