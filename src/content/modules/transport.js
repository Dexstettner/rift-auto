import { timing } from "../../shared/modules/policy.js";
/** Correlaciona comandos, respostas e prazos na fila. @param {object} deps Dependências locais. @returns {object} Operações deste módulo. */
export function createTransport({ state, session, inventory, logError, queue }) {
  const { isEpochCurrent, handleUnauthorized401 } = session;
  const { validateOperation, acceptSnapshot, invalidateSnapshot } = inventory;
  let sequence = 0;
  const { enqueueOperation, detach } = queue;
  /**
   * Envia uma mensagem ao `page-hook.js` e aguarda a resposta correspondente via `requestId`.
   * @param {string} requestType Tipo da mensagem de solicitação.
   * @param {string} resultType Tipo da mensagem esperada como resposta.
   * @param {Object} [extraPayload={}] Campos extras do payload.
   * @param {number} [timeoutMs=10000] Timeout em milissegundos.
   * @param {number} [epoch=state.characterEpoch] Época associada à chamada.
   * @returns {Promise<Object>} Resposta estruturada da operação.
   */
  function postAndWait(
    requestType,
    resultType,
    extraPayload = {},
    timeoutMs = timing.request,
    epoch = state.characterEpoch
  ) {
    const optionVersion = state.options,
      generation = queue.generation;
    const diagnostics = window.RiftDiagnostics;
    const trace = diagnostics?.begin(requestType, extraPayload);
    return enqueueOperation(async () => {
      if (diagnostics?.blocked(requestType, extraPayload)) {
        trace.blocked = true;
        return {
          ok: false,
          aborted: true,
          status: 0,
          error: "Bloqueio preventivo. Confira Debug e diagnóstico."
        };
      }
      const blocked = () =>
        generation !== queue.generation ||
        (state.profilePending && /(?:TRIGGER_FUSE|STAT_UPGRADE|EXECUTE|DUEL_FIGHT)$/.test(requestType)) ||
        state.observer ||
        window.RiftRecovery?.blocked(requestType);
      if (blocked()) return { ok: false, aborted: true, error: "Operação em espera. Consulte Debug." };
      const mutatingRequest = /(?:TRIGGER_FUSE|STAT_UPGRADE|EXECUTE|CLAIM)$/.test(requestType);
      if (
        mutatingRequest &&
        state.options?.conservative &&
        !extraPayload.manual &&
        !requestType.endsWith("CLAIM")
      ) {
        if (
          !isEpochCurrent(epoch) ||
          optionVersion !== state.options ||
          inventory.needsRefresh() ||
          !validateOperation(requestType, extraPayload)
        )
          return { ok: false, aborted: true };
        const allowed = await window.RiftControl?.authorize(requestType, extraPayload);
        if (!allowed || !isEpochCurrent(epoch))
          return { ok: false, aborted: true, error: "Limite de recursos ou contexto alterado." };
      }
      if (requestType === "RIFTSTREAM_TRIGGER_FUSE") {
        let saved;
        try {
          saved = await window.RiftStreamStorage.get({
            masterEnabled: false,
            autoFuse: false,
            maxFuseRarity: window.RiftStreamConstants.DEFAULT_MAX_FUSE_RARITY,
            fuseSlotsEnabled: {},
            advanced: {}
          });
        } catch {
          saved = null;
        }
        const H = window.RiftStreamHelpersCore;
        const { slot, rarity } = extraPayload;
        if (
          !isEpochCurrent(epoch) ||
          saved?.masterEnabled !== true ||
          saved.autoFuse !== true ||
          !(slot === "cosmetic" ? saved.advanced?.auras === true : saved.fuseSlotsEnabled?.[slot] === true) ||
          !H.withinForgeLimit(rarity, slot, saved.maxFuseRarity) ||
          H.forgeLimit(saved.maxFuseRarity) !== state.maxFuseRarity
        ) {
          const error = "Forja bloqueada · confira o limite salvo e as peças selecionadas";
          window.RiftControl?.reason("forge", error);
          return { ok: false, aborted: true, error };
        }
      }
      if (blocked() || !isEpochCurrent(epoch)) return { ok: false, aborted: true };
      return new Promise((resolve) => {
        if (mutatingRequest && inventory.needsRefresh() && !requestType.endsWith("CLAIM")) {
          resolve({
            status: 0,
            ok: false,
            aborted: true,
            outcomeUnknown: true,
            error:
              "Operação mutável pausada até um novo snapshot do inventário reconciliar o resultado anterior."
          });
          return;
        }
        if (
          (optionVersion !== state.options && mutatingRequest) ||
          !validateOperation(requestType, extraPayload)
        ) {
          resolve({
            status: 0,
            ok: false,
            aborted: true,
            error: "Dados ou configuração obsoletos; operação cancelada."
          });
          return;
        }
        const requestId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${++sequence}`;
        if (trace) trace.started = Date.now();
        const pending = {
          trace,
          requestId,
          requestType,
          expectedType: resultType,
          epoch,
          resolve,
          mutatingRequest,
          extraPayload
        };
        queue.active = pending;
        pending.started = Date.now();

        pending.deadline = Date.now() + timeoutMs;
        pending.expire = () => {
          if (detach(pending)) {
            window.RiftRecovery?.observe(requestType, { status: 0 });
            if (mutatingRequest) invalidateSnapshot();
            resolve({
              status: 0,
              ok: false,
              body: null,
              outcomeUnknown: true,
              error: `Timeout aguardando resposta de ${resultType}; o servidor pode ter processado a operação.`
            });
          }
        };
        pending.timer = setTimeout(pending.expire, timeoutMs);
        try {
          const scrollId = extraPayload.payload?.scrollItemId;
          const snap = state.lastCharacterSnapshot;
          const scroll =
            scrollId && [...(snap?.items || []), ...(snap?.consumables || [])].find((i) => i.id === scrollId);
          window.postMessage(
            {
              ...extraPayload,
              scrollKind: scroll
                ? window.RiftStreamHelpersScrolls?.resolveLuckScrollConfig(scroll)?.key
                : undefined,
              type: requestType,
              requestId,
              epoch,
              timeoutMs,
              snapshotRevision: /MISSIONS/.test(requestType) ? undefined : state.snapshotRevision
            },
            window.location.origin
          );
        } catch (error) {
          if (!detach(pending)) return;
          resolve({ status: 0, ok: false, aborted: true, error: String(error) });
        }
      });
    }, epoch).then((result) => {
      if (trace && epoch === state.characterEpoch) diagnostics.finish(trace, extraPayload, result);
      return result;
    });
  }

  /**
   * Tenta resolver uma mensagem recebida caso corresponda a um `requestId` pendente.
   * @param {Object} msg Mensagem recebida em `window.message`.
   * @returns {boolean} Verdadeiro se a mensagem foi consumida por um resolver pendente.
   */
  function resolvePendingMessage(msg) {
    const pending = queue.active;
    if (!pending || msg?.requestId !== pending.requestId) return false;
    if (msg.type !== pending.expectedType) return true;
    if (
      msg.epoch !== pending.epoch ||
      !Number.isInteger(msg.status) ||
      msg.status < 0 ||
      msg.status > 599 ||
      typeof msg.ok !== "boolean"
    ) {
      logError("Resposta inválida ignorada:", { requestId: msg.requestId, type: msg.type });
      return true;
    }
    // Uma aba suspensa pode entregar mensagens antes de executar o timer vencido.
    if (msg.status !== 401 && Date.now() >= pending.deadline) {
      pending.expire();
      return true;
    }
    detach(pending);
    state.lastResponse = Date.now();
    if (msg.status === 401) {
      pending.resolve(msg);
      handleUnauthorized401();
      return true;
    }
    try {
      if (isEpochCurrent(pending.epoch)) {
        const missing = /item não encontrado|item not found/i.test(
          String(msg.body?.message ?? msg.body ?? "")
        );
        if (
          missing ||
          (msg.status === 404 && pending.mutatingRequest && pending.extraPayload.payload?.itemIds)
        ) {
          inventory.rejectItems(pending.extraPayload.payload);
          msg = { ...msg, ok: false };
        }
        try {
          window.RiftWorkshop?.record(pending, msg);
        } catch (error) {
          logError("Falha ao registrar operação:", error);
        }
        if (
          missing ||
          msg.status === 409 ||
          (pending.mutatingRequest &&
            (!msg.ok || !acceptSnapshot(msg.body, msg.epoch, msg.seq, msg.revision)))
        ) {
          invalidateSnapshot(msg.ok === true);
        }
      }
    } catch (error) {
      if (pending.mutatingRequest) invalidateSnapshot();
      msg = { status: 0, ok: false, outcomeUnknown: pending.mutatingRequest, error: String(error) };
    } finally {
      window.RiftRecovery?.observe(pending.requestType, msg);
      if (msg.ok && (pending.mutatingRequest || pending.requestType === "RIFTSTREAM_DUEL_FIGHT"))
        state.lastSuccess = Date.now();
      pending.resolve(msg);
      window.RiftControl?.result(pending, msg);
    }
    return true;
  }

  return { postAndWait, resolvePendingMessage };
}
