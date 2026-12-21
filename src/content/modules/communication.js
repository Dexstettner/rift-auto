import { timing } from "../../shared/modules/policy.js";
/** Transporte de comandos do mundo isolado para a API. @param {object} deps Dependências locais. @returns {object} Operações deste módulo. */
export function createCommunication({
  session,
  resolve,
  beginRequest,
  measurePoll,
  originalFetch,
  buildRequestInit,
  parseJsonSafely,
  suspendSession,
  endRequest,
  isFresh,
  syncView,
  observeResponse
}) {
  /**
   * Classifica a chamada para o histórico, sem modificar o corpo enviado à API.
   * @param {object} msg Lote com raridade de entrada e previsão opcional de 0 a 1.
   * @param {object} result Resposta HTTP ou falha de transporte.
   * @returns {string} Categoria estatística. O histórico agrupa casos incertos em Outros.
   */
  function forgeOperation(msg, result) {
    const body = result.ok ? result.body : null;
    if (body?.success === false) return "HIGH_FORGE";
    for (const chance of [body?.chance, msg.estimatedChance]) {
      if (Number.isFinite(chance) && chance >= 0 && chance <= 1) return chance < 1 ? "HIGH_FORGE" : "FORGE";
    }
    if ([0, 1, 2].includes(msg.rarity)) return "FORGE";
    if ([3, 4, 5, 6, 7].includes(msg.rarity)) return "HIGH_FORGE";
    return "TRIGGER_FUSE";
  }

  /**
   * Executa somente endpoints conhecidos, com token já capturado da API oficial.
   * @param {Object} msg Comando.
   * @returns {Promise<void>}
   */
  async function dispatch(msg) {
    const route = resolve(msg);
    if (!route) return;
    const { url, method, resultType, payload, poll, op: operation } = route;
    const reply = (result) => {
      if (!poll)
        window.postMessage(
          { type: resultType, requestId: msg.requestId, epoch: msg.epoch, ...result },
          window.location.origin
        );
      else if (!result.ok)
        window.postMessage(
          {
            type:
              operation === "POLL_CHARACTER"
                ? "RIFTSTREAM_CHARACTER_FETCH_ERROR"
                : "RIFTSTREAM_MISSIONS_FETCH_RESULT",
            source: "poll",
            epoch: msg.epoch,
            requestId: msg.requestId,
            error: result.error,
            retryAfter: result.retryAfter,
            aborted: result.aborted,
            status: result.status,
            ok: false
          },
          window.location.origin
        );
    };
    if (
      (msg.dispatchUntil !== undefined && Date.now() >= msg.dispatchUntil) ||
      session.sessionExpired ||
      session.switching ||
      session.writes ||
      (msg.epoch !== undefined && msg.epoch !== session.epoch) ||
      !session.authorization ||
      (!poll && msg.snapshotRevision !== undefined && msg.snapshotRevision !== session.revision)
    ) {
      reply({
        status: 0,
        ok: false,
        aborted: true,
        error: "Sessão indisponível, troca ou operação em andamento."
      });
      return;
    }
    const req = beginRequest(route.path, method, false, route.inventory);
    if (poll) req.requestId = msg.requestId;
    const start = Date.now();
    const measurement = operation === "POLL_CHARACTER" ? measurePoll(msg, start) : undefined;
    let logged = false;
    /** @param {object} result Resposta efetiva ou timeout. Registra uma vez por envio. */
    function report(result) {
      if (logged) return;
      logged = true;
      const body = result.body,
        text = String(body?.message ?? body?.title ?? "");
      let op = operation;
      if (op === "GEM_SUPREME_EXECUTE" && payload.fromTier === 5) op = "PRISMATIC";
      const forge = op === "TRIGGER_FUSE";
      if (forge) op = forgeOperation(msg, result);
      const roll = ["HIGH_FORGE", "GEM_SUPREME_EXECUTE", "PRISMATIC"].includes(op);
      const reason = result.timeout
        ? "timeout"
        : /item não encontrado|item not found/i.test(text)
          ? "missing"
          : /ouro insuficiente|insufficient gold/i.test(text)
            ? "gold"
            : body?.errors
              ? "validation"
              : "";
      const unknown =
        result.ok &&
        (reason !== "" ||
          ((forge || roll) && typeof body?.success !== "boolean" && !body?.result) ||
          (result.status !== 204 && body == null));
      const written = route.write && result.ok && !unknown;
      const estimate = msg.cost ?? msg.price;
      const details = written
        ? {
            confirmed: body?.goldSpent ?? body?.spentGold,
            estimate: op === "TRIGGER_STAT_UPGRADE" && payload?.amount !== 1 ? undefined : estimate,
            consumed:
              op === "MOVE_EXECUTE"
                ? 0
                : body?.itemsKept
                  ? 0
                  : (payload?.itemIds?.length ?? payload?.donorIds?.length),
            created:
              op === "CRAFT_EXECUTE"
                ? (body?.craftedAll?.length ??
                  (body?.crafted || !payload.qty || payload.qty === 1 ? 1 : undefined))
                : forge && body?.success !== false
                  ? 1
                  : undefined,
            gems: operation === "GEM_SUPREME_EXECUTE" ? 4 : op === "LOW_EXECUTE" ? 3 : msg.units,
            won: op === "DUEL_FIGHT" ? body?.won : undefined,
            honor: op === "DUEL_FIGHT" ? body?.state?.honor : undefined,
            slot: forge ? msg.slot : payload?.slot,
            tier: forge ? [1, 2, 3, 4, 6, 4, 7, 8][msg.rarity] : payload?.rarity,
            scroll: roll
              ? msg.protectedForge
                ? "library"
                : payload?.scrollItemId
                  ? msg.scrollKind || "luck"
                  : "none"
              : undefined
          }
        : {};
      window.postMessage(
        {
          type: "RIFTSTREAM_CALL_RECORDED",
          event: {
            op,
            ...details,
            source: "bot",
            visibility: globalThis.document?.hidden
              ? "hidden"
              : globalThis.document?.hasFocus?.()
                ? "focused"
                : "blurred",
            ...measurement,
            status: result.status,
            ms: Math.max(0, Date.now() - start),
            reason,
            unknown,
            lost: roll && body?.success === false,
            kept: forge && body?.itemsKept === true,
            chance: roll ? body?.chance : undefined,
            shield: forge && msg.protectedForge === true,
            materials: forge ? payload.itemIds?.length : undefined
          }
        },
        window.location.origin
      );
    }
    // Encerra o transporte travado. Uma escrita pode ter sido processada e exige reconciliação.
    const controller = globalThis.AbortController ? new AbortController() : null;
    const timer = setTimeout(() => {
      report({ status: 0, timeout: true });
      controller?.abort();
    }, msg.timeoutMs || timing.transport);
    let result;
    try {
      const response = await originalFetch.call(window, url, {
        ...buildRequestInit(
          method,
          method === "POST" && payload !== undefined,
          method === "POST" ? JSON.stringify(payload) : undefined
        ),
        ...(controller ? { signal: controller.signal } : {})
      });
      const body = parseJsonSafely(await response.text());
      result = { status: response.status, ok: response.ok, body, seq: req.seq, revision: req.revision };
      if (response.status === 429) result.retryAfter = response.headers?.get?.("Retry-After");
      if (response.status === 401 && req.epoch === session.epoch) suspendSession();
    } catch (err) {
      result = { status: 0, ok: false, outcomeUnknown: req.mutating, error: String(err) };
    } finally {
      clearTimeout(timer);
      report(result || { status: 0 });
      endRequest(req);
    }
    if (!isFresh(req))
      result = {
        status: 0,
        ok: false,
        aborted: true,
        outcomeUnknown: req.mutating,
        error: "Resposta obsoleta."
      };
    if (result.ok) syncView(req, result.body, payload);
    if (poll && result.ok) observeResponse(req, result.body, "poll");
    else reply(result);
  }

  return { dispatch };
}
