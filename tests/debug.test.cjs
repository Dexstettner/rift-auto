const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const read = (name) => fs.readFileSync(path.resolve(__dirname, "../dist/extension", name), "utf8");

/** Simula um documento do jogo e as portas abertas pelas páginas de configuração. */
function game() {
  let open;
  const state = { debug: true };
  const runtime = {
    id: "rift",
    onConnect: {
      addListener(fn) {
        open = fn;
      }
    }
  };
  const window = { RiftStreamContentState: { state } };
  vm.runInNewContext(read("debug-log.js"), { chrome: { runtime }, window });
  function connect(id = "rift") {
    const panel = { events: [] };
    open({
      name: "rift-debug",
      sender: { id },
      onMessage: {
        addListener(fn) {
          panel.send = fn;
        }
      },
      onDisconnect: {
        addListener(fn) {
          panel.close = fn;
        }
      },
      postMessage(event) {
        panel.events.push(event);
      }
    });
    return panel;
  }
  return { state, connect, ...window.RiftDebugLog };
}

test("DEBUG desativado não registra mensagens e cada documento retém as 300 mais recentes", () => {
  const a = game();
  for (let i = 0; i < 305; i++) a.append("Bot", "info", [i]);
  a.state.debug = false;
  a.append("Bot", "error", ["invisível"]);
  a.hook({ text: "Page hook inicializado." });
  const rows = a.connect().events[0].entries;
  assert.equal(rows.length, 300);
  assert.equal(rows[0].text, "5");
  assert.equal(rows.at(-1).text, "304");
  assert.equal(game().connect().events[0].entries.length, 0);
});
test("Console omite credenciais, URLs, pilhas e campos alheios à operação", () => {
  const a = game(),
    panel = a.connect();
  a.append("Bot", "error", [new Error("Falha https://site/privado Bearer privado\nprivado")]);
  a.append("Bot", "info", [
    { target: 4, cost: 12000, headers: { Authorization: "privado" }, token: "privado" }
  ]);
  assert.doesNotMatch(JSON.stringify(panel.events), /privado|https:|stack/);
  assert.equal(panel.events[1].entry.level, "error");
  assert.equal(panel.events[2].entry.text, "target=4 cost=12000");
});
test("O hook só encaminha mensagens conhecidas e a porta exige a própria extensão", () => {
  const a = game(),
    panel = a.connect();
  a.hook({ text: "conteúdo arbitrário" });
  a.hook({ text: "Autenticação capturada.", level: "info", token: "privado" });
  assert.equal(panel.events.length, 2);
  assert.equal(panel.events[1].entry.source, "Hook");
  assert.equal(panel.events[1].entry.text, "Autenticação capturada.");
  assert.equal(a.connect("externo").events.length, 0);
});
test("Limpar atualiza os painéis conectados e descarta o histórico da aba", () => {
  const a = game(),
    p = a.connect(),
    q = a.connect();
  a.append("Bot", "info", ["Teste"]);
  p.send({ action: "clear" });
  assert.equal(q.events.at(-1).entries.length, 0);
  assert.equal(a.connect().events[0].entries.length, 0);
  q.close();
  a.append("Bot", "info", ["Outra"]);
  assert.equal(q.events.length, 3);
  assert.equal(p.events.length, 4);
});
test("Controles de depuração aparecem uma única vez na aba Debug", () => {
  const html = read("settings.html"),
    section = html.split('<section id="debug"')[1].split("</section>")[0];
  for (const id of ["debugToggle", "diagnosis", "inspectData", "logLines"]) {
    const attr = 'id="' + id + '"';
    assert.equal(html.split(attr).length, 2);
    assert.ok(section.includes(attr));
  }
});
