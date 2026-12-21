/** @fileoverview Testa a interoperabilidade de Node e Web Crypto com chaves efêmeras. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { sign, publicId } = require("../scripts/signing.cjs");
const { verifySignature } = require("../src/updates/modules/signature.js");
const key = () => {
  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  return { pem: privateKey.export({ type: "pkcs8", format: "pem" }), id: publicId(privateKey) };
};
test("assinatura permite transição de chave sem aceitar origem desconhecida", async () => {
  const old = key(),
    next = key(),
    bytes = crypto.randomBytes(100);
  const keys = [old.id, next.id];
  for (const signer of [old, next]) {
    const sig = sign(bytes, signer.pem, keys);
    await verifySignature(bytes, sig, keys);
    await assert.rejects(verifySignature(bytes, sig, [key().id]), /não reconhecida/);
    await assert.rejects(verifySignature(bytes, sig, []), /chave de confiança/);
    await assert.rejects(verifySignature(bytes, sig.slice(1), keys), /inválida/);
    const modified = bytes.slice(1);
    await assert.rejects(verifySignature(modified, sig, keys), /não reconhecida/);
  }
});
test("publicação exige segredo correspondente à chave pública", () => {
  const bytes = crypto.randomBytes(10);
  assert.throws(() => sign(bytes, "", []), /RIFT_RELEASE_KEY/);
  assert.throws(() => sign(bytes, key().pem, [key().id]), /não corresponde/);
});
