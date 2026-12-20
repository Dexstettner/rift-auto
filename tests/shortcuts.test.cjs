/** @fileoverview Atalhos do painel e expansão dos resultados. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { shortcut, expandDetails } = require("../src/ui/settings/modules/shortcuts.js");
const chord = (code) => ({ code, altKey: true, shiftKey: true });

test("navegação por teclado identifica apenas as quatro rotas e os comandos previstos", () => {
  const routes = ["visao", "perfis", "inventario", "estatisticas"];
  for (const [i, route] of routes.entries()) assert.equal(shortcut(chord("Digit" + (i + 1)), false), route);
  assert.equal(shortcut(chord("Digit5"), true), null);
  assert.equal(shortcut(chord("KeyF"), false), "search");
  assert.equal(shortcut(chord("KeyZ"), false), "undo");
});
test("desativar teclas avulsas preserva os atalhos com modificadores", () => {
  for (const [key, cmd] of [
    ["/", "search"],
    ["?", "help"]
  ]) {
    assert.equal(shortcut({ key }, true), cmd);
    assert.equal(shortcut({ key }, false), null);
  }
});
test("comandos nativos, composição, repetição e eventos tratados permanecem livres", () => {
  for (const event of [
    { ctrlKey: true, code: "KeyK" },
    { ctrlKey: true, code: "KeyZ" },
    { altKey: true, code: "Digit1" },
    { metaKey: true, key: "/" },
    { ctrlKey: true, key: "/" },
    { altKey: true, key: "?" }
  ])
    assert.equal(shortcut(event, true), null);
  for (const flag of [
    { repeat: true },
    { isComposing: true },
    { keyCode: 229 },
    { defaultPrevented: true },
    { getModifierState: (name) => name === "AltGraph" },
    { target: { isContentEditable: true } },
    { target: { closest: () => ({}) } }
  ]) {
    assert.equal(shortcut({ key: "/", ...flag }, true), null);
    assert.equal(shortcut({ ...chord("Digit2"), ...flag }, true), null);
  }
});
test("busca abre grupos do exterior para o interior, sem acionar botões", () => {
  const order = [];
  const outer = {
    set open(value) {
      assert.equal(value, true);
      order.push("outer");
    }
  };
  const inner = {
    parentElement: { closest: () => outer },
    set open(value) {
      assert.equal(value, true);
      order.push("inner");
    }
  };
  expandDetails({ closest: () => inner, click: assert.fail });
  expandDetails({ closest: () => null });
  assert.deepEqual(order, ["outer", "inner"]);
});
