import { timing } from "../shared/modules/policy.js";
/** @fileoverview Proteção por operação. Nenhuma rotina de recuperação repete um POST. */
(() => {
  const pauses = new Map();
  let limitedUntil = 0;
  /** @param {string} type Comando consultado. @returns {boolean} Indisponível até nova avaliação. */
  function blocked(type) {
    return (
      globalThis.navigator?.onLine === false ||
      Date.now() < limitedUntil ||
      Date.now() < pauses.get(type)?.until
    );
  }
  /** @param {string} type Operação. @param {object} msg Resultado correlacionado. */
  function observe(type, msg) {
    if (msg.aborted && !msg.outcomeUnknown) return;
    const now = Date.now(),
      status = msg.status;
    if (msg.ok) {
      pauses.delete(type);
      return;
    }
    if (![0, 400, 404, 409, 429].includes(status) && status < 500) {
      pauses.delete(type);
      return;
    }
    const previous = pauses.get(type);
    const count = previous?.status === status ? Math.min(9, previous.count + 1) : 1;
    let delay = Math.min(timing.retryCap, 2000 * 2 ** (count - 1));
    if (status === 400 && count >= 3) delay = timing.retryCap;
    if (status === 429) {
      const header = String(msg.retryAfter ?? "").trim();
      const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now;
      if (Number.isSafeInteger(ms) && ms > 0 && Number.isSafeInteger(now + ms)) delay = ms;
      limitedUntil = Math.max(limitedUntil, now + delay);
      void window.RiftStreamStorage?.set({ riftRateUntil: limitedUntil }).catch(() => {});
    }
    pauses.set(type, { status, count, until: now + delay });
  }
  /** @returns {object[]} Esperas ainda vigentes para o painel. */
  function list() {
    const rows = [...pauses]
      .filter(([, p]) => p.until > Date.now())
      .map(([type, p]) => ({ type: type.replace(/^RIFTSTREAM_/, ""), ...p }));
    if (limitedUntil > Date.now() && !rows.some((p) => p.status === 429))
      rows.push({ type: "API", status: 429, until: limitedUntil });
    return rows;
  }
  window.RiftRecovery = {
    restore(until) {
      if (Number.isSafeInteger(until)) limitedUntil = Math.max(limitedUntil, until);
    },
    blocked,
    observe,
    list,
    reset() {
      for (const [key, p] of pauses) if (p.status !== 429) pauses.delete(key);
    }
  };
})();
