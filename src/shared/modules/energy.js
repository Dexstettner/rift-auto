/** @fileoverview Política global de execução, independente dos perfis de personagem. */
import { timing } from "./policy.js";
export const modes = Object.freeze({
  eco: { label: "Econômico", character: 60000, watch: 60000, minutes: 5 },
  balanced: { label: "Equilibrado", character: timing.character, watch: timing.watch, minutes: 2 },
  long: { label: "Prolongado", character: timing.character, watch: timing.watch, minutes: 1 }
});
/**
 * @typedef {keyof typeof modes} Mode
 * @typedef {{role:string,online?:boolean,reconciling?:boolean,pauses?:Array<{type?:string,status:number}>,stalled?:boolean,lastReading?:number,idle?:boolean,dueling?:boolean,nextDuel?:number,lateCount?:number,delay?:number|null,lastCycle?:number,lastResponse?:number,lastSuccess?:number,lastRecovery?:number}} ExecutorHealth
 * @typedef {{id:number,frozen?:boolean,discarded?:boolean,health?:ExecutorHealth|null}} TabProbe
 * @typedef {{at:number,status:string,ok:boolean,tab:number|null,pending:boolean,delay:number|null,lastCycle:number,lastResponse:number,lastSuccess:number,lastRecovery:number,periodMs?:number,protection?:string}} FarmState
 * @typedef {{samples:Array<{at:number,ok:boolean}>,events:Array<{at:number,status:string,tab:number|null}>}} HealthHistory
 */
/** @param {{mode?:unknown,protect?:unknown}|null} [config] Preferência global. @returns {{mode:Mode,protect:boolean,label:string,character:number,watch:number,minutes:number}} Intervalos efetivos e proteção de memória. */
export function energy(config) {
  const mode = config?.mode === "eco" || config?.mode === "long" ? config.mode : "balanced";
  return {
    ...modes[mode],
    mode,
    protect: typeof config?.protect === "boolean" ? config.protect : mode !== "eco"
  };
}
/** @param {TabProbe[]} tabs Diagnósticos das abas do jogo. @param {unknown} pending Reserva não finalizada.
 * @param {number} now Instante da amostra. @returns {FarmState} Estado operacional sem dados do jogo. */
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
    else status = tabs.find((t) => t.health?.role !== "Observadora")?.health?.role ?? "Aguardando executora";
  } else if (!h.online) status = "Sem conexão";
  else if (h.reconciling) status = "Reconciliando operação";
  else if (h.pauses?.some((p) => p.status === 429)) status = "Limite da API";
  else if (h.pauses?.some((p) => p.type === "POLL_CHARACTER" && (p.status === 0 || p.status >= 500)))
    status = "Falha de rede ou servidor";
  else if (h.stalled)
    status = now - (h.lastReading ?? now) > 300000 ? "Intervenção necessária" : "Recuperando leitura";
  else {
    ok = true;
    if (h.idle && h.dueling)
      status = h.nextDuel && h.nextDuel > now ? "Aguardando recarga do duelo" : "Duelos ativos";
    else if (h.idle) status = "Ociosa";
    else if ((h.lateCount ?? 0) >= 2) status = "Possível limitação de temporizadores";
    else if ((h.delay ?? 0) > 15000) status = "Atraso elevado";
    else if ((h.delay ?? 0) > 5000) status = "Atraso leve";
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
/** @param {(FarmState & HealthHistory)|null|undefined} prev Histórico compacto. @param {FarmState} state Verificação atual.
 * @param {boolean} sample Contabiliza somente alarmes agendados. @returns {FarmState & HealthHistory} Até 24 h de observações. */
export function record(prev, state, sample) {
  const cutoff = state.at - 86400000;
  const samples = (prev?.samples ?? []).filter((s) => s.at > cutoff && s.at <= state.at);
  const events = (prev?.events ?? []).filter((s) => s.at > cutoff && s.at <= state.at);
  // Alarmes duplicados no mesmo instante não devem inflar a disponibilidade.
  if (sample && samples.at(-1)?.at === state.at) samples.pop();
  if (sample) samples.push({ at: state.at, ok: state.ok });
  if (!events.length || prev?.status !== state.status || prev?.tab !== state.tab)
    events.unshift({ at: state.at, status: state.status, tab: state.tab });
  if (samples.length > 1440) samples.splice(0, samples.length - 1440);
  if (events.length > 100) events.length = 100;
  return { ...state, samples, events };
}
