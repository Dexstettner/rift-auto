/** @fileoverview Simula o relógio, os indicadores nativos e a comunicação entre abas sem rede. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const initial = Date.parse("2026-12-16T21:00:00Z");
const on = "🟢 [ON] RiftStream",
  off = "⚪ [OFF] RiftStream";
const snap = (age = 0) => ({
  gold: 100,
  items: [],
  currentChannel: { displayName: "Canal", id: "private" },
  afkMinutes: 60,
  lastActiveAt: new Date(initial - age).toISOString()
});
/** @param {object} context Ambiente isolado. @param {string[]} names Arquivos na ordem de execução. */
function run(context, names) {
  for (const name of names)
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, "../dist/extension", name + ".js"), "utf8"),
      context,
      {
        filename: name
      }
    );
}
/** @returns {object} Instância da extensão com relógio manual e favicon local. */
function setup() {
  let now = initial,
    observe,
    listener;
  class Clock extends Date {
    static now() {
      return now;
    }
  }
  const link = { type: "image/png", href: "data:image/png;base64,native" };
  const ctx = { drawImage() {}, beginPath() {}, arc() {}, fill() {} };
  const document = {
    title: off,
    head: {},
    addEventListener() {},
    querySelector: () => link,
    createElement: () => ({
      getContext: () => ctx,
      toDataURL: () => "data:image/png;base64," + ctx.fillStyle
    })
  };
  const runtime = {
    id: "bot",
    onMessage: {
      addListener(fn) {
        listener = fn;
      }
    }
  };
  const window = { addEventListener() {}, location: { origin: "https://riftstream.com.br" } };
  const context = vm.createContext({
    window,
    document,
    chrome: { runtime },
    Date: Clock,
    console: { error() {}, log() {}, warn() {} },
    setTimeout: () => 1,
    clearTimeout() {},
    MutationObserver: class {
      constructor(fn) {
        observe = fn;
      }
      observe() {}
      disconnect() {}
    },
    Image: class {
      set src(v) {
        assert.match(v, /^data:image\/png/);
        this.onload();
      }
    }
  });
  run(context, [
    "constants",
    "helpers-core",
    "helpers-scrolls",
    "character-session",
    "inventory-tracker",
    "request-manager",
    "content-state",
    "presence",
    "presence-tab"
  ]);
  const state = window.RiftStreamContentState;
  state.setMaster(true);
  return {
    state,
    document,
    link,
    logic: window.RiftPresence,
    render: () => observe(),
    advance: (ms) => {
      now += ms;
    },
    read(id = "bot") {
      let result;
      listener({ channel: "rift-presence" }, { id }, (r) => {
        result = r;
      });
      return result;
    }
  };
}
test("respeita 60 minutos, o limite exato e a ausência do limite", () => {
  const { logic } = setup();
  const calc = (ch) => logic.evaluate(logic.extract(ch, initial), initial);
  assert.equal(calc(snap(3600000)).status, "online");
  assert.equal(calc(snap(3600001)).status, "afk");
  assert.equal(calc({ ...snap(1800001), afkMinutes: undefined }).status, "unknown");
  assert.equal(calc({ ...snap(), lastActiveAt: "inválido" }).status, "unknown");
  assert.equal(calc({ ...snap(), currentChannel: null }).status, "offline");
  assert.equal(calc({ ...snap(), afkMinutes: -1 }).status, "unknown");
});
test("corrige o título e o favicon após redesenho e restaura ambos na pausa", () => {
  const h = setup();
  assert.ok(h.state.acceptSnapshot({ character: snap() }, 0, 1, 0));
  assert.equal(h.document.title, on);
  assert.match(h.link.href, /#3ddc6a/);
  h.document.title = off;
  h.link.href = "data:image/png;base64,second";
  h.render();
  assert.equal(h.document.title, on);
  assert.match(h.link.href, /#3ddc6a/);
  assert.equal(h.read().name, "Canal");
  assert.equal(h.read("alien"), undefined);
  assert.doesNotMatch(JSON.stringify(h.read()), /private|items|gold/);
  h.state.setMaster(false);
  assert.equal(h.document.title, off);
  assert.equal(h.link.href, "data:image/png;base64,second");
  assert.equal(h.read().status, "paused");
});
test("contagem usa tempo absoluto e reavalia a presença ao receber nova atividade", () => {
  const h = setup();
  h.state.acceptSnapshot(snap(3599000), 0, 1, 0);
  h.advance(5000);
  h.render();
  assert.equal(h.document.title, off);
  assert.match(h.link.href, /#8a8aa0/);
  h.state.acceptSnapshot(snap(), 0, 2, 0);
  assert.equal(h.document.title, on);
  h.advance(120000);
  h.render();
  assert.equal(h.document.title, off);
  assert.equal(h.link.href, "data:image/png;base64,native");
});
test("troca, respostas atrasadas e 401 não reaproveitam presença anterior", () => {
  const h = setup();
  h.state.acceptSnapshot(snap(), 0, 4, 0);
  assert.equal(h.state.acceptSnapshot(snap(3700000), 0, 2, 0), false);
  assert.equal(h.document.title, on);
  h.state.handleCharacterSwitchDetected({ epoch: 1 });
  assert.equal(h.read().status, "switching");
  assert.equal(h.document.title, off);
  h.state.finishCharacterSwitch(1);
  assert.equal(h.state.acceptSnapshot(snap(), 0, 8, 0), false);
  assert.equal(h.read().status, "waiting");
  h.state.acceptSnapshot(snap(), 1, 9, 1);
  assert.equal(h.document.title, on);
  h.state.handleUnauthorized401();
  assert.equal(h.read().status, "expired");
  assert.equal(h.document.title, off);
});
test("não altera títulos alheios ao jogo nem baixa favicon remoto", () => {
  const h = setup();
  h.document.title = "Login";
  h.link.href = "https://riftstream.com.br/favicon.svg";
  h.state.acceptSnapshot(snap(), 0, 1, 0);
  assert.equal(h.document.title, "Login");
  h.document.title = off;
  h.render();
  assert.equal(h.document.title, on);
  assert.equal(h.link.href, "https://riftstream.com.br/favicon.svg");
});
test("painel isola abas, ignora suspensas e atualiza o relógio sem novas consultas", async () => {
  class Element {
    constructor() {
      this.children = [];
    }
    append(...items) {
      this.children.push(...items);
    }
    replaceChildren(...items) {
      this.children = items;
    }
  }
  const panel = new Element(),
    list = new Element(),
    calls = [],
    intervals = {};
  let now = initial;
  const context = vm.createContext({
    window: { addEventListener() {} },
    location: { hash: "#estatisticas" },
    Date: class extends Date {
      static now() {
        return now;
      }
    },
    setTimeout,
    clearTimeout,
    setInterval: (fn, ms) => {
      intervals[ms] = fn;
    },
    document: {
      getElementById: (id) => (id === "presencePanel" ? panel : list),
      createElement: () => new Element(),
      addEventListener() {}
    },
    chrome: {
      storage: { onChanged: { addListener() {} } },
      tabs: {
        query: async () => [{ id: 1 }, { id: 2, discarded: true }, { id: 3 }],
        sendMessage: async (id, m) => {
          calls.push([id, m.channel]);
          return id === 1
            ? { name: "Live", activeAt: initial, syncedAt: initial, channel: true, minutes: 60 }
            : { status: "expired" };
        }
      }
    }
  });
  run(context, ["presence", "panel-lifecycle", "presence-panel"]);
  await new Promise(setImmediate);
  const badge = (i) => list.children[i].children[0].children[1].textContent;
  const remaining = () => list.children[0].children[1].children[2].children[1].textContent;
  assert.equal(badge(0), "Online");
  assert.equal(badge(1), "Aba suspensa");
  assert.equal(badge(2), "Sessão expirada");
  assert.equal(remaining(), "01:00:00");
  now += 5000;
  intervals[1000]();
  assert.equal(remaining(), "00:59:55");
  now += 120000;
  intervals[1000]();
  assert.equal(badge(0), "Dados desatualizados");
  assert.equal(remaining(), "—");
  assert.deepEqual(calls, [
    [1, "rift-presence"],
    [3, "rift-presence"]
  ]);
});

test("ciclo dos painéis libera intervalos ao ocultar e evita duplicação ao restaurar", () => {
  const events = {},
    timers = new Map();
  let id = 0;
  const listen = (type, fn) => {
    assert.equal(events[type], undefined);
    events[type] = fn;
  };
  const context = vm.createContext({
    location: { hash: "#geral" },
    window: { addEventListener: listen },
    document: { hidden: false, addEventListener: listen },
    setInterval: (fn, ms) => {
      timers.set(++id, { fn, ms });
      return id;
    },
    clearInterval: (key) => timers.delete(key)
  });
  run(context, ["panel-lifecycle"]);
  const config = {
    start() {},
    stop() {},
    tasks: [
      [() => {}, 5000],
      [() => {}, 1000]
    ],
    sections: ["#inventario", "#estatisticas"]
  };
  const visible = context.RiftPanels.register(config);
  context.RiftPanels.register({ ...config, sections: ["#estatisticas"], tasks: [[() => {}, 15000]] });
  assert.equal(timers.size, 0);
  context.location.hash = "#estatisticas";
  for (let n = 0; n < 100; n++) {
    events.hashchange();
    events.pageshow();
    assert.equal(timers.size, 3);
    assert.ok(visible());
    context.document.hidden = true;
    events.visibilitychange();
    assert.equal(timers.size, 0);
    context.document.hidden = false;
    events.visibilitychange();
    assert.equal(timers.size, 3);
    events.pagehide();
    assert.equal(timers.size, 0);
  }
  events.pageshow();
  context.location.hash = "#inventario";
  events.hashchange();
  assert.equal(timers.size, 2);
  context.location.hash = "#geral";
  events.hashchange();
  assert.equal(timers.size, 0);
  assert.equal(visible(), false);
});
