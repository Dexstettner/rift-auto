/** @fileoverview Política global de execução, independente dos perfis de personagem. */
import { timing } from "./policy.js";
export const modes = Object.freeze({
  eco: { label: "Econômico", character: 60000, watch: 60000, minutes: 5 },
  balanced: { label: "Equilibrado", character: timing.character, watch: timing.watch, minutes: 2 },
  long: { label: "Prolongado", character: timing.character, watch: timing.watch, minutes: 1 }
});
/** @param {object} [config] Preferência global. @returns {object} Intervalos efetivos e proteção de memória. */
export function energy(config) {
  const mode = Object.hasOwn(modes, config?.mode) ? config.mode : "balanced";
  return {
    ...modes[mode],
    mode,
    protect: typeof config?.protect === "boolean" ? config.protect : mode !== "eco"
  };
}
/** @param {object[]} tabs Diagnósticos das abas do jogo. @param {boolean} pending Reserva não finalizada.
 * @param {number} now Instante da amostra. @returns {object} Estado operacional sem dados do jogo. */
export function classify(tabs, pending, now) {
  const owners = tabs.filter((t) => t.health?.role === "Principal");
  const owner = owners.length === 1 ? owners[0] : null;
  const h = owner?.health;
  let status = "Normal",
    ok = false;
  if (!tabs.length) status = "Jogo fechado";
  else if (owners.length > 1) status = "Transferência de controle";
  else if (!h) {
    if (tabs.some((t) => t.frozen || t.health?.role === "Suspensa")) status = "Aba congelada";
    else if (tabs.some((t) => t.discarded)) status = "Aba descartada";
    else if (tabs.some((t) => !t.health)) status = "Sem resposta da extensão";
    else status = tabs.find((t) => t.health.role !== "Observadora")?.health.role ?? "Aguardando executora";
  } else if (!h.online) status = "Sem conexão";
  else if (h.reconciling) status = "Reconciliando operação";
  else if (h.pauses?.some((p) => p.status === 429)) status = "Limite da API";
  else if (h.pauses?.some((p) => p.type === "POLL_CHARACTER" && (p.status === 0 || p.status >= 500)))
    status = "Falha de rede ou servidor";
  else if (h.stalled)
    status = now - h.lastReading > 300000 ? "Intervenção necessária" : "Recuperando leitura";
  else {
    ok = true;
    if (h.idle) status = "Ociosa";
    else if (h.lateCount >= 2) status = "Possível limitação de temporizadores";
    else if (h.delay > 15000) status = "Atraso elevado";
    else if (h.delay > 5000) status = "Atraso leve";
  }
  return {
    at: now,
    status,
    ok,
    tab: owner?.id ?? null,
    pending: !!pending,
    delay: h?.delay ?? null,
    lastCycle: h?.lastCycle || 0,
    lastResponse: h?.lastResponse || 0,
    lastSuccess: h?.lastSuccess || 0,
    lastRecovery: h?.lastRecovery || 0
  };
}
/** @param {object} prev Histórico compacto. @param {object} state Verificação atual.
 * @param {boolean} sample Contabiliza somente alarmes agendados. @returns {object} Até 24 h de observações. */
export function record(prev, state, sample) {
  const cutoff = state.at - 86400000;
  const samples = (prev?.samples ?? []).filter((s) => s.at > cutoff);
  const events = (prev?.events ?? []).filter((s) => s.at > cutoff);
  if (sample) samples.push({ at: state.at, ok: state.ok });
  if (prev?.status !== state.status || prev?.tab !== state.tab)
    events.unshift({ at: state.at, status: state.status, tab: state.tab });
  return { ...state, samples: samples.slice(-1440), events: events.slice(0, 100) };
}
