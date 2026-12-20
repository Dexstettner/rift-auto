const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const script = (name) => fs.readFileSync(path.resolve(__dirname, "../dist/extension", name + ".js"), "utf8");
const ctx = {};
vm.runInNewContext(script("amounts"), ctx);
const { parse, format } = ctx.RiftAmounts;
test("Reservas aceitam unidades, vírgula, ponto e inteiro exato", () => {
  for (const [s, n] of [
    ["1,5m", 1500000],
    [" 2 B ", 2000000000],
    ["0.001k", 1],
    ["500K", 500000],
    ["1000000000000", 1e12],
    ["0", 0]
  ])
    assert.equal(parse(s, 1e12), n);
});
test("Entrada ambígua, fracionária ou acima do limite não vira zero", () => {
  for (const s of ["", "-3", "1.3", "10kk", "1e4", "2M", "1,0001k", "1.000,50", "NaN", "Infinity"])
    assert.equal(parse(s, 999999), null);
});
test("Reabrir uma reserva abreviada preserva o número original", () => {
  for (const n of [0, 9, 999, 1000, 1001, 1500, 1000001, 1200000000, 999999999999, 1e12])
    assert.equal(parse(format(n), 1e12), n);
});
test("O relógio usa tempo absoluto e aguarda a próxima leitura sem repetir o horário vencido", () => {
  let tick,
    change,
    now = 10000;
  const clock = {};
  class Clock extends Date {
    static now() {
      return now;
    }
  }
  vm.runInNewContext(script("mission-clock"), {
    Date: Clock,
    document: { querySelectorAll: () => [clock] },
    window: {
      RiftStreamStorage: {
        get: async () => ({}),
        onChanged: (fn) => {
          change = fn;
        }
      }
    },
    RiftPanels: {
      register: (p) => {
        tick = p.start;
      }
    }
  });
  tick();
  assert.match(clock.textContent, /Aguardando/);
  change({ riftMonitor: { newValue: { missionResetAt: now + 3661000 } } });
  assert.match(clock.textContent, /01:01:01/);
  now += 3661000;
  tick();
  assert.match(clock.textContent, /Aguardando nova leitura/);
  change({ riftMonitor: { newValue: { missionResetAt: 0 } } });
  assert.match(clock.textContent, /Aguardando o horário/);
});
test("Missões pendentes publicam renovação sem suspender novos resgates", async () => {
  const state = {},
    reset = Date.now() + 60000;
  let published = 0;
  const window = {
    RiftAutomation: { exclusive: (_l, _k, fn) => fn() },
    RiftControl: {
      publish() {
        published++;
      }
    }
  };
  vm.runInNewContext(script("missions"), { window });
  const run = () =>
    window.RiftStreamMissions.runAutoMissions(
      {
        daily: [{ period: "d", done: false, claimed: false, slot: 0 }],
        weekly: [],
        dailyResetsAt: new Date(reset).toISOString()
      },
      1,
      { getState: () => state, setState: (p) => Object.assign(state, p), isEpochCurrent: () => true },
      {}
    );
  await run();
  await run();
  assert.equal(state.missionResetAt, reset);
  assert.equal(published, 1);
  assert.ok(!state.missionsResumeAt);
});

test("Ajuda das opções usa botões independentes e descrições únicas", () => {
  const html = fs.readFileSync(path.resolve(__dirname, "../dist/extension/settings.html"), "utf8");
  assert.doesNotMatch(html, /info-wrap|tooltip-box|info-icon/);
  const buttons = html.match(/<button\b[^>]*class="hint"[^>]*>/g);
  assert.ok(buttons.length > 0);
  const ids = new Set();
  for (const button of buttons) {
    assert.match(button, /type="button"/);
    assert.match(button, /aria-label="[^"]+"/);
    const id = button.match(/aria-describedby="([^"]+)"/)[1];
    assert.ok(!ids.has(id), id);
    ids.add(id);
    assert.equal(html.split('role="tooltip" id="' + id + '"').length, 2, id);
  }
  assert.doesNotMatch(html, /<label\b[^>]*>(?:(?!<\/label)[\s\S])*?class="hint"/);
  assert.ok(html.indexOf('src="tooltips.js"') < html.indexOf('src="strategy-panel.js"'));
});

test("Reservas mantêm as chaves salvas, os rótulos e a ajuda ao reorganizar a grade", () => {
  const html = fs.readFileSync(path.resolve(__dirname, "../dist/extension/settings.html"), "utf8");
  for (const key of [
    "keepBest",
    "keepLevel",
    "stockMin",
    "bagThreshold",
    "keepBetter",
    "bagPriority",
    "craftMode",
    "craftTarget"
  ]) {
    const field = html.match(new RegExp('<(?:input|select)\\b[^>]*data-pref="' + key + '"[^>]*>', "g"));
    assert.equal(field.length, 1);
    const id = field[0].match(/\bid="([^"]+)"/)[1];
    assert.ok(html.includes('<label for="' + id + '"'));
    assert.ok(field[0].includes('aria-describedby="tip-' + key + '"'));
  }
});
