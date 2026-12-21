import { timing, flags } from "../../shared/modules/policy.js";
/**
 * Controla as consultas de personagem e missões, inclusive as de recuperação.
 * @param {object} state Estado da aba.
 * @returns {object} Envio, correlação de resposta e cancelamento por recurso.
 */
export function createPollManager(state) {
  const pending = new Map();
  const failures = new Map();
  let sequence = 0;
  const timeoutMs = timing.transport;
  let run = 0;
  const kinds = {
    RIFTSTREAM_CHARACTER_FETCHED: "CHARACTER",
    RIFTSTREAM_CHARACTER_FETCH_ERROR: "CHARACTER",
    RIFTSTREAM_MISSIONS_FETCHED: "MISSIONS",
    RIFTSTREAM_MISSIONS_FETCH_RESULT: "MISSIONS"
  };

  /** @param {string} kind Recurso com falha. */
  function fail(kind) {
    const count = Math.min(6, (failures.get(kind)?.count ?? 0) + 1);
    failures.set(kind, { count, until: Date.now() + Math.min(timing.retryCap, 5000 * 2 ** count) });
    pending.delete(kind);
  }
  /** @param {string} [kind] Omita para invalidar as duas leituras ao mudar de sessão. */
  function cancel(kind) {
    if (kind) {
      pending.delete(kind);
      failures.delete(kind);
    } else {
      run++;
      pending.clear();
      failures.clear();
    }
  }
  /** @param {"CHARACTER"|"MISSIONS"} kind Recurso consultado.
   * @param {number} [delayMs] Atraso do agendamento, ausente em consultas imediatas.
   * @returns {boolean} Indica se a consulta foi enviada.
   */
  function request(kind, delayMs) {
    if (
      state.observer ||
      (state.reconciling && (kind !== "CHARACTER" || Date.now() < state.reconciling.until)) ||
      window.RiftRecovery?.blocked("POLL_" + kind) ||
      !state.masterEnabled ||
      state.switching ||
      state.sessionExpired ||
      (kind === "MISSIONS" && state.missionsResumeAt > Date.now())
    )
      return false;
    const now = Date.now();
    if (now < pending.get(kind)?.deadline || now < failures.get(kind)?.until) return false;
    const requestId = globalThis.crypto?.randomUUID?.() ?? "poll-" + ++sequence;
    const epoch = state.characterEpoch;
    pending.set(kind, { requestId, epoch, deadline: now + timeoutMs });
    try {
      window.postMessage(
        { type: "RIFTSTREAM_POLL_" + kind, epoch, requestId, timeoutMs, run, delayMs },
        window.location.origin
      );
      return true;
    } catch {
      fail(kind);
      return false;
    }
  }
  /** @param {object} msg Mensagem recebida do hook.
   * @returns {boolean} Permite somente dados da consulta atual, dentro do prazo.
   */
  function accept(msg) {
    const kind = kinds[msg.type];
    const entry = pending.get(kind);
    if (
      !entry ||
      entry.requestId !== msg.requestId ||
      entry.epoch !== msg.epoch ||
      entry.epoch !== state.characterEpoch
    )
      return false;
    const expired = Date.now() >= entry.deadline;
    if (!expired) state.lastResponse = Date.now();
    window.RiftRecovery?.observe(
      "POLL_" + kind,
      expired ? { status: 0 } : msg.type.endsWith("_FETCHED") ? { ok: true } : msg
    );
    if (expired || !msg.type.endsWith("_FETCHED")) {
      fail(kind);
      return false;
    }
    cancel(kind);
    return true;
  }
  /** @returns {boolean} Existe uma automação dependente do inventário ou dos atributos. */
  function usesCharacter() {
    return (
      state.profileBook?.items?.some((i) => i.cls) ||
      state.profileBook?.active ||
      state.options?.sortChests ||
      state.options?.monitor ||
      state.options?.recycle ||
      state.options?.autoAlchemyLevel ||
      state.options?.autoCraft ||
      flags.some((k) => state[k])
    );
  }

  return { request, accept, cancel, usesCharacter, count: () => pending.size };
}
