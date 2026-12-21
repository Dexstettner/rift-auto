/** @fileoverview Dois dias simulados por modo. Mede o processo Node e usa somente leituras locais. */
const { Buffer } = require("node:buffer");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const path = require("node:path");
const fs = require("node:fs");
const { performance } = require("node:perf_hooks");
const { modes, record, classify } = require("../src/shared/modules/energy.js");
const { timing } = require("../src/shared/modules/policy.js");
const dist = path.resolve(__dirname, "../dist");
const code = new vm.Script(fs.readFileSync(path.join(dist, "extension/content-polling.js"), "utf8"));
/** @param {string} mode Perfil de energia. @returns {object} Contadores e uso de memória do ensaio. */
function exercise(mode) {
  const policy = modes[mode],
    events = {},
    timers = new Map(),
    points = [];
  const state = { masterEnabled: true, autoFuse: true, energy: { mode } };
  const reads = { CHARACTER: 0, MISSIONS: 0 };
  let seq = 0,
    now = 1e9,
    history,
    peak = 0,
    largest = 0,
    freezes = 0;
  const start = now;
  const on = (name, fn) => {
    assert.ok(!events[name]);
    events[name] = fn;
  };
  const context = {
    Date: { now: () => now },
    addEventListener: on,
    document: { hidden: true, addEventListener: on },
    setTimeout(fn, ms) {
      assert.ok(ms > 0);
      timers.set(++seq, { at: now + ms, fn });
      peak = Math.max(peak, timers.size);
      return seq;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    RiftStreamConstants: {
      BACKGROUND_POLL_INTERVAL_MS: timing.character,
      MISSIONS_BACKGROUND_POLL_INTERVAL_MS: timing.missions,
      FOCUS_DEBOUNCE_MS: timing.focus
    },
    RiftStreamHelpersCore: { isPageUnfocusedOrHidden: () => true },
    RiftStreamContentState: {
      state,
      logInfo() {},
      polls: {
        usesCharacter: () => true,
        request(kind) {
          assert.ok(Object.hasOwn(reads, kind));
          reads[kind]++;
          return true;
        }
      }
    }
  };
  context.window = context;
  code.runInNewContext(context);
  const apply = context.RiftStreamContentPolling.applyBackgroundPollingState;
  /** @param {number} end Instante limite dos temporizadores ativos. */
  function advance(end) {
    while (timers.size) {
      const [id, timer] = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (timer.at > end) break;
      timers.delete(id);
      now = timer.at;
      timer.fn();
    }
    now = end;
  }
  const begin = performance.now();
  apply();
  for (let minute = 1; minute <= 2880; minute++) {
    const freeze = minute % 360 === 0;
    if (freeze) {
      events.freeze();
      events.focus();
      events.visibilitychange();
      assert.equal(timers.size, 0);
      freezes++;
    }
    advance(start + minute * 60000);
    if (minute % policy.minutes === 0) {
      const tab = {
        id: 1,
        frozen: freeze,
        health: freeze ? null : { role: "Principal", online: true, delay: state.energyDelays?.at(-1) }
      };
      history = record(history, classify([tab], null, now), true);
      assert.ok(history.samples.length <= 1440 / policy.minutes && history.events.length <= 100);
    }
    if (freeze) {
      const before = reads.CHARACTER;
      events.resume();
      events.pageshow();
      events.focus();
      advance(now + timing.focus);
      assert.equal(reads.CHARACTER, before + 1);
    }
    if (minute % 360 === 0) {
      globalThis.gc();
      const { heapUsed, rss } = process.memoryUsage();
      const bytes = Buffer.byteLength(JSON.stringify(history));
      largest = Math.max(largest, bytes);
      points.push({ hours: minute / 60, heapUsed, rss, bytes, samples: history.samples.length });
    }
  }
  assert.equal(history.samples.length, 1440 / policy.minutes);
  assert.equal(history.samples.filter((s) => !s.ok).length, 4);
  assert.ok(peak <= 3 && state.energyDelays.length <= 5);
  assert.ok(reads.CHARACTER > 0 && reads.CHARACTER <= 1 + 172800000 / policy.character);
  assert.ok(reads.MISSIONS > 0 && reads.MISSIONS <= 1 + 172800000 / timing.missions);
  events.pagehide();
  assert.equal(timers.size, 0);
  return {
    mode,
    reads,
    freezes,
    peakTimers: peak,
    finalTimers: timers.size,
    largest,
    elapsedMs: Math.round(performance.now() - begin),
    points
  };
}
const results = Object.keys(modes).map(exercise);
const report = {
  version: require("../package.json").version,
  node: process.version,
  simulatedHoursPerMode: 48,
  results
};
fs.writeFileSync(path.join(dist, "soak.json"), JSON.stringify(report, null, 2) + "\n");
console.table(
  results.map(({ mode, reads, freezes, peakTimers, finalTimers, largest, elapsedMs }) => ({
    mode,
    ...reads,
    freezes,
    peakTimers,
    finalTimers,
    largest,
    elapsedMs
  }))
);
