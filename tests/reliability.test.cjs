/** @fileoverview Concorrência e falhas simuladas, sem conexão com o jogo. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const script = (name) => fs.readFileSync(path.resolve(__dirname, "../dist/extension", name + ".js"), "utf8");
const flush = () => new Promise(setImmediate);
/** @returns {object} Política com tempo controlado. */
function policy() {
  let now = Date.UTC(2026, 11, 18);
  const navigator = { onLine: true };
  class Clock extends Date {
    static now() {
      return now;
    }
  }
  const window = {};
  vm.runInNewContext(script("recovery"), { window, Date: Clock, navigator });
  return {
    ...window.RiftRecovery,
    navigator,
    advance: (ms) => {
      now += ms;
    },
    now
  };
}
test("429 respeita segundos, data HTTP e prazo compartilhado ao trocar de aba", () => {
  const r = policy();
  r.observe("forge", { status: 429, retryAfter: "37" });
  assert.ok(r.blocked("craft"));
  const other = policy();
  other.restore(r.list()[0].until);
  assert.ok(other.blocked("POLL_CHARACTER"));
  r.advance(37000);
  assert.ok(!r.blocked("craft"));
  r.observe("craft", { status: 429, retryAfter: new Date(r.now + 60000).toUTCString() });
  r.advance(22999);
  assert.ok(r.blocked("forge"));
  r.advance(1);
  assert.ok(!r.blocked("forge"));
});
test("400 recorrente suspende apenas a operação por cinco minutos", () => {
  const r = policy();
  for (const wait of [2000, 4000, 300000]) {
    r.observe("forge", { status: 400 });
    r.advance(wait - 1);
    assert.ok(r.blocked("forge"));
    assert.ok(!r.blocked("craft"));
    r.advance(1);
    assert.ok(!r.blocked("forge"));
  }
});
test("Erros temporários recuam progressivamente e uma resposta válida reinicia a espera", () => {
  const r = policy();
  for (const status of [0, 404, 409, 500, 503]) {
    r.observe("A", { status });
    r.advance(2000);
    r.observe("A", { status });
    r.advance(3999);
    assert.ok(r.blocked("A"));
    r.advance(1);
    r.observe("A", { ok: true, status: 200 });
    assert.equal(r.list().length, 0);
  }
  r.navigator.onLine = false;
  assert.ok(r.blocked("B"));
  r.navigator.onLine = true;
  assert.ok(!r.blocked("B"));
});
/** @returns {object} Fila de exclusão e duas páginas com relógio e rede locais. */
function tabs(failRead = false) {
  let tail = Promise.resolve();
  const locks = {
    request(_name, opts, fn) {
      const p = tail.then(() => (opts.signal.aborted ? undefined : fn()));
      tail = p;
      return p;
    }
  };
  const pages = [],
    local = {},
    confirmations = [];
  const broadcast = (value) => pages.forEach((page) => page.RiftExecutor.handoff(value));
  function page() {
    const listeners = {},
      polls = [];
    const state = { masterEnabled: true };
    const w = {
      chrome: {
        runtime: {
          id: "local",
          onMessage: {
            addListener(fn) {
              listeners.message = fn;
            }
          }
        }
      },
      crypto: globalThis.crypto,
      navigator: { locks, onLine: true },
      AbortController: globalThis.AbortController,
      document: {
        hidden: false,
        addEventListener(k, f) {
          listeners[k] = f;
        }
      },
      addEventListener(k, f) {
        listeners[k] = f;
      },
      setInterval(f) {
        listeners.tick = f;
        return 1;
      },
      clearInterval() {},
      setTimeout(fn, ms) {
        listeners.timer = { fn, ms };
      },
      Date: { now: () => local.now ?? Date.now() },
      clearTimeout() {},
      RiftRecovery: { list: () => [] },
      RiftControl: {
        publish() {},
        ledger: async (msg) => {
          confirmations.push(msg.id);
          return { ok: true };
        }
      },
      RiftStreamContentPolling: { applyBackgroundPollingState() {} },
      RiftStreamStorage: {
        get: async () => {
          if (failRead) {
            failRead = false;
            throw Error("storage");
          }
          return local;
        },
        set: async (data) => broadcast(data.riftHandoff)
      },
      RiftStreamContentState: {
        state,
        queueStatus: () => ({}),
        resetExecution() {
          state.lastUpdate = 0;
        },
        polls: {
          cancel() {},
          usesCharacter: () => true,
          request(k) {
            polls.push(k);
            return true;
          }
        }
      }
    };
    w.window = w;
    vm.runInNewContext(script("executor"), w);
    pages.push(w);
    w.RiftExecutor.start();
    w.RiftExecutor.authenticated();
    return { state, polls, listeners, health: w.RiftExecutor.health, reconcile: w.RiftExecutor.reconcile };
  }
  return { first: page(), second: page(), local, confirmations };
}
test("Uma única aba consulta o jogo e a observadora assume ao fechar a principal", async () => {
  const { first, second } = tabs();
  await flush();
  assert.equal(first.health().role, "Principal");
  assert.equal(second.health().role, "Observadora");
  assert.equal(second.polls.length, 0);
  first.listeners.pagehide();
  await flush();
  assert.equal(second.health().role, "Principal");
  assert.ok(first.state.observer);
  first.listeners.pageshow();
  await flush();
  assert.ok(first.state.observer);
});
test("Transferência manual encerra a execução anterior e não transmite dados da conta", async () => {
  const { first, second } = tabs();
  await flush();
  second.listeners.message({ channel: "rift-health", action: "take" }, { id: "local" }, () => {});
  await flush();
  assert.equal(second.health().role, "Principal");
  assert.ok(first.state.observer);
  assert.equal(second.health().queue.type, undefined);
});
test("Vigilância após 90 segundos dispara somente a leitura de personagem", async () => {
  const { first } = tabs();
  await flush();
  first.state.lastUpdate = Date.now() - 91000;
  assert.ok(first.health().stalled);
  first.listeners.tick();
  assert.deepEqual(first.polls, ["MISSIONS", "CHARACTER"]);
  assert.ok(first.state.recoveryRequestedAt);
  assert.equal(first.health().lastRecovery, 0);
});
test("congelamento transfere a pendência e só uma leitura da época correta libera a nova principal", async () => {
  const { first, second, local, confirmations } = tabs();
  await flush();
  local.riftPendingWrite = { id: "pendente", until: Date.now() - 1 };
  first.listeners.freeze();
  await flush();
  assert.equal(second.health().role, "Principal");
  assert.equal(second.health().reconciling, true);
  assert.deepEqual(second.polls, ["CHARACTER"]);
  second.state.characterEpoch = 2;
  await second.reconcile(2);
  second.state.lastCharacterSnapshot = { items: [] };
  await second.reconcile(1);
  assert.deepEqual(confirmations, []);
  await Promise.all([second.reconcile(2), second.reconcile(2)]);
  assert.deepEqual(confirmations, ["pendente"]);
  assert.equal(second.health().reconciling, false);
});
test("nova aba em espera não dispara consultas de missão antes do prazo", async () => {
  const { first, second, local } = tabs();
  await flush();
  local.riftPendingWrite = { id: "pendente", until: Date.now() + 10000 };
  first.listeners.pagehide();
  await flush();
  second.listeners.tick();
  assert.equal(second.health().reconciling, true);
  assert.deepEqual(second.polls, []);
});

test("alarme independente recupera só leitura vencida da principal e respeita a reconciliação", async () => {
  const { first, second } = tabs();
  await flush();
  for (const page of [first, second]) {
    page.state.startedAt = Date.now() - 100000;
    page.polls.length = 0;
    page.listeners.message({ channel: "rift-health", action: "watchdog" }, { id: "local" }, () => {});
  }
  assert.deepEqual(first.polls, ["CHARACTER"]);
  assert.deepEqual(second.polls, []);
  first.state.reconciling = { id: "pendente", until: Date.now() + 10000 };
  first.listeners.message({ channel: "rift-health", action: "watchdog" }, { id: "local" }, () => {});
  assert.deepEqual(first.polls, ["CHARACTER"]);
});
test("falha de storage cede a trava e só retoma após reler a reserva", async () => {
  const { first, second, local } = tabs(true);
  local.now = Date.now();
  await flush();
  assert.equal(first.health().role, "Observadora");
  assert.equal(second.health().role, "Principal");
  assert.equal(first.listeners.timer.ms, 1000);
  assert.deepEqual(first.polls, []);
  local.riftPendingWrite = { id: "nova", until: local.now + 60000 };
  second.listeners.freeze();
  local.now += 1000;
  first.listeners.timer.fn();
  await flush();
  assert.equal(first.health().role, "Principal");
  assert.equal(first.health().reconciling, true);
  assert.deepEqual(first.polls, []);
});
