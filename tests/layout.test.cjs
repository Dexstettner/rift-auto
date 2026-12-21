/** @fileoverview Estado local do menu sem acesso ao jogo ou aos perfis. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { layoutPreferences } = require("../src/ui/settings/modules/layout.js");
/** @returns {object} Duas páginas com armazenamento de origem comum. */
function fixture() {
  const data = new Map([["riftLastSection", "#energia"]]);
  const win = {
    localStorage: {
      getItem: (k) => data.get(k),
      setItem: (k, v) => data.set(k, v),
      removeItem: (k) => data.delete(k)
    }
  };
  const open = () => layoutPreferences(win, assert.fail);
  return { open, data };
}
test("menu preserva favoritos, densidade e rota independentemente", () => {
  const { open, data } = fixture();
  const a = open();
  for (const k of ["collapsed", "group.visao", "favorite.energia", "favorite.forja"]) a.write(k, true);
  const b = open();
  b.write("favorite.energia", false);
  const after = open();
  assert.equal(after.read("collapsed"), true);
  assert.equal(after.read("group.visao"), true);
  assert.equal(after.read("favorite.energia"), false);
  assert.equal(after.read("favorite.forja"), true);
  assert.equal(data.get("riftLastSection"), "#energia");
});
test("abas reavaliam apenas escolhas conhecidas e ignoram dados inválidos", () => {
  const { open, data } = fixture();
  const a = open(),
    b = open();
  assert.equal(a.read("group.visao"), false);
  b.write("group.visao", true);
  assert.equal(a.invalidate({ key: "riftLastSection" }), false);
  assert.equal(a.invalidate({ key: "riftLayout.group.visao" }), true);
  assert.equal(a.read("group.visao"), true);
  data.set("riftLayout.group.visao", "false");
  assert.equal(a.invalidate({ key: null }), true);
  assert.equal(a.read("group.visao"), false);
});
test("menu permanece utilizável quando o navegador bloqueia o armazenamento", () => {
  let warned = false;
  const a = layoutPreferences(
    {
      get localStorage() {
        throw Error("unavailable");
      }
    },
    () => {
      warned = true;
    }
  );
  assert.equal(a.read("collapsed"), false);
  assert.equal(warned, true);
  a.write("collapsed", true);
  assert.equal(a.read("collapsed"), true);
});
