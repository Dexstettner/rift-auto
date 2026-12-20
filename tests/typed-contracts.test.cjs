/** @fileoverview Testes diretos dos contratos que também são empacotados na extensão. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { validCommand } = require("../src/shared/modules/bridge.js");
const { gate, block } = require("../src/shared/modules/policy.js");
const { sessionStart } = require("../src/shared/modules/session-clock.js");
const { logText } = require("../src/shared/modules/log-text.js");
const { identity, forgeScope, losses } = require("../src/shared/modules/forge-session.js");
const { classify, energy } = require("../src/shared/modules/energy.js");

test("relógio funciona com armazenamento ausente, negado ou com tipo inválido", async () => {
  assert.equal(await sessionStart({}), 0);
  assert.equal(
    await sessionStart({
      session: {
        get: async () => {
          throw Error("negado");
        }
      }
    }),
    0
  );
  for (const [value, expected] of [
    [100, 100],
    ["100", 0],
    [Infinity, 0],
    [null, 0]
  ]) {
    assert.equal(await sessionStart({ session: { get: async (key) => ({ [key]: value }) } }), expected);
  }
});
test("ponte só aceita correlação, revisão e prazo válidos", () => {
  const cmd = { requestId: "a_0-b", epoch: 0 };
  assert.ok(validCommand(cmd));
  assert.ok(validCommand({ ...cmd, timeoutMs: 60000, snapshotRevision: 0, dispatchUntil: 1 }));
  for (const delta of [
    { requestId: "" },
    { requestId: "a".repeat(129) },
    { epoch: -1 },
    { timeoutMs: 0 },
    { timeoutMs: 60001 },
    { timeoutMs: 0.5 },
    { snapshotRevision: "1" },
    { dispatchUntil: -1 }
  ])
    assert.equal(validCommand({ ...cmd, ...delta }), false);
});
test("precedência de bloqueios do ciclo até a liberação", () => {
  const s = { session: false, observer: true, switching: true, enabled: false, snapshot: false };
  for (const key of ["session", "observer", "switching", "enabled", "snapshot"]) {
    assert.equal(gate(s), block[key === "enabled" ? "disabled" : key]);
    s[key] = !s[key];
  }
  assert.equal(gate(s), null);
});
test("logs filtram listas e toleram falha de leitura", () => {
  assert.equal(logText([{ cost: 42, privateField: "oculto", status: 200 }]), "cost=42 status=200");
  assert.equal(logText([["ok", {}, "outra"]]), "ok, outra");
  assert.equal(
    logText([
      {
        get message() {
          throw Error("indisponível");
        }
      }
    ]),
    ""
  );
});
test("forja ignora identidade de classe anterior e isola o perfil temporário", () => {
  assert.equal(identity({ id: "  ", characterId: "x".repeat(129) }), null);
  const state = {
    lastCharacterSnapshot: { cls: "a" },
    forgeIdentity: { id: "7", cls: "b" },
    profileBook: { active: "base" }
  };
  const key = forgeScope(state);
  assert.deepEqual(JSON.parse(key), [null, "a", "base"]);
  state.forgeStreaks = { [key]: 2 };
  assert.equal(losses(state), 2);
  assert.equal(losses({ ...state, temporary: { scope: "teste" } }), 0);
});
test("saúde aceita respostas parciais e modos desconhecidos com segurança", () => {
  assert.equal(energy({ mode: ["long"] }).mode, "balanced");
  const probe = (health) =>
    classify([{ id: 1, health: { role: "Principal", online: true, ...health } }], null, 400000);
  assert.equal(probe({ delay: null }).status, "Normal");
  assert.equal(probe({ stalled: true }).status, "Recuperando leitura");
  assert.equal(probe({ delay: 5000 }).status, "Normal");
  assert.equal(probe({ delay: 15000 }).status, "Atraso leve");
  assert.equal(probe({ delay: 15001 }).status, "Atraso elevado");
});
test("saúde diferencia observadora sem executora de sessão expirada", () => {
  const tab = (role) => ({ id: 1, health: { role } });
  assert.equal(classify([tab("Observadora")], null, 1).status, "Aguardando executora");
  assert.equal(classify([tab("Sessão expirada")], null, 1).status, "Sessão expirada");
});
