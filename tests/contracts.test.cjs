/** @fileoverview Contratos da ponte, diagnóstico local e política do pacote. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { pageFields, validReply } = require("../src/shared/modules/bridge.js");
const { logText } = require("../src/shared/modules/log-text.js");
const { policyErrors } = require("../src/shared/modules/manifest-policy.js");
const { describeCapabilities } = require("../src/shared/modules/capabilities.js");
const manifest = require("../dist/extension/manifest.json");

test("ponte limita o plano enviado e rejeita sucesso incoerente", () => {
  const payload = { itemIds: ["a", "b", "c"], scrollItemId: null };
  assert.deepEqual(
    pageFields({ manual: true, rarity: 4, payload: { ...payload, token: "EXEMPLO" }, profile: {} }),
    { rarity: 4, payload }
  );
  assert.ok(validReply({ ok: true, status: 201, seq: 1 }));
  assert.ok(validReply({ ok: false, status: 0, aborted: true }));
  for (const extra of [
    { status: 500 },
    { seq: -1 },
    { revision: "1" },
    { aborted: true },
    { outcomeUnknown: true }
  ])
    assert.equal(validReply({ status: 200, ok: true, ...extra }), false);
});
test("console e painel omitem credenciais fictícias e URLs", () => {
  for (const item of [
    "Bearer EXEMPLO",
    "client_secret=EXEMPLO",
    "wss://example.org/EXEMPLO",
    { message: "id_token: EXEMPLO" },
    { headers: { cookie: "EXEMPLO" } },
    '{"access_token":"EXEMPLO"}'
  ]) {
    const result = logText(["Falha", item]);
    assert.match(result, /Falha/);
    assert.doesNotMatch(result, /EXEMPLO/);
  }
});
test("política impede expansão de acesso na build", () => {
  assert.deepEqual(policyErrors(manifest), []);
  for (const extra of [
    { permissions: ["storage", "alarms", "tabs"] },
    { host_permissions: ["<all_urls>"] },
    { optional_permissions: ["tabs"] },
    { content_security_policy: undefined },
    { content_scripts: manifest.content_scripts.map((s) => ({ ...s, world: "MAIN" })) }
  ])
    assert.ok(policyErrors({ ...manifest, ...extra }).length);
});
test("diagnóstico informa requisitos ausentes e alternativa de atualização", () => {
  const lines = describeCapabilities({}).join(" ");
  assert.match(lines, /armazenamento local/);
  assert.match(lines, /storage.session/);
  assert.match(lines, /manual por ZIP/);
});

test("inventário da API acompanha métodos, rotas e efeitos dos comandos", () => {
  const { commands } = require("../src/shared/modules/operations.js");
  const lines = require("node:fs")
    .readFileSync(require("node:path").resolve(__dirname, "../docs/API-CONTRACTS.md"), "utf8")
    .split(/\r?\n/);
  const listed = lines
    .filter((line) => /^\| [A-Z_]+ \| /.test(line))
    .map((line) => line.split(" | ").slice(0, 4).join(" | "));
  const expected = Object.values(commands).map(
    (c) => "| " + [c.op, c.method, c.path, c.write ? "Escrita" : "Leitura"].join(" | ")
  );
  assert.deepEqual(listed, expected);
});
