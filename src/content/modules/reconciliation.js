import { identity } from "../../shared/modules/forge-session.js";
import { flags } from "../../shared/modules/policy.js";
/** Aceita apenas fotografias atuais e recupera respostas incertas. @param {object} deps Dependências locais. @returns {object} Operações deste módulo. */
export function createReconciliation({
  state,
  polls,
  isEpochCurrent,
  logError,
  sync,
  syncConsumedIdsWithFreshItems
}) {
  /** @returns {Object[]} Itens e consumíveis da última resposta válida. */
  function inventoryEntries() {
    const snapshot = state.lastCharacterSnapshot;
    return [
      ...(snapshot?.items || []),
      ...(Array.isArray(snapshot?.consumables) ? snapshot.consumables : [])
    ];
  }

  /**
   * Aplica snapshot completo e atual, inclusive vindo de POST bem-sucedido.
   * @param {unknown} body Resposta da API.
   * @param {number} epoch Época de origem.
   * @param {number} seq Ordem de início da requisição.
   * @param {number} revision Revisão de inventário do hook.
   * @returns {boolean} Se o snapshot foi aceito.
   */
  function acceptSnapshot(body, epoch, seq, revision) {
    const snapshot = window.RiftStreamHelpersCore.extractInventorySnapshot(body);
    if (!snapshot || !isEpochCurrent(epoch) || !Number.isSafeInteger(seq) || seq <= state.snapshotSeq)
      return false;
    if (Number.isSafeInteger(revision) && revision < state.snapshotRevision) return false;
    clearTimeout(sync.recoveryTimer);
    sync.recoveryTimer = null;
    state.lastUpdate = Date.now();
    if (state.recoveryRequestedAt) {
      state.lastRecovery = state.lastUpdate;
      state.recoveryRequestedAt = 0;
    }
    state.lastResponse = state.lastUpdate;
    window.RiftDiagnostics?.scan(snapshot);
    const id = identity(snapshot);
    if (id !== null || state.forgeIdentity?.cls !== snapshot.cls)
      state.forgeIdentity = { id, cls: snapshot.cls };
    state.lastCharacterSnapshot = snapshot;
    state.snapshotSeq = seq;
    state.snapshotRevision = revision;
    syncConsumedIdsWithFreshItems(inventoryEntries());
    window.RiftClassProfile?.evaluate();
    if (!state.profilePending && window.RiftDecisions)
      for (const k of flags) if (state[k]) window.RiftDecisions.paused(state, k);
    window.RiftControl?.observe(snapshot, state);
    try {
      window.RiftPresenceTab?.update(snapshot, state.lastUpdate);
    } catch {
      logError("Não foi possível atualizar o indicador de atividade.");
    }
    return true;
  }

  /** @param {boolean} [confirmed] Reconcilia inclusive se só as missões estiverem ligadas. */
  function invalidateSnapshot(confirmed = false) {
    state.lastCharacterSnapshot = null;
    sync.uncertainMutationPending = true;
    // Sem snapshot completo, uma única reconciliação adiada; não repete o POST.
    if (!sync.recoveryTimer && (confirmed || polls.usesCharacter())) {
      polls.cancel("CHARACTER");
      const epoch = state.characterEpoch;
      sync.recoveryTimer = setTimeout(
        () => {
          sync.recoveryTimer = null;
          if (isEpochCurrent(epoch) && !state.lastCharacterSnapshot) polls.request("CHARACTER");
        },
        confirmed ? 150 : 1000
      );
    }
  }

  return { inventoryEntries, acceptSnapshot, invalidateSnapshot };
}
