/** @fileoverview Assinatura destacada do ZIP, verificada antes de qualquer extração. */
/** @param {Uint8Array} bytes Arquivo original. @param {Uint8Array} signature Assinatura Ed25519.
 * @param {string[]} keys Chaves públicas incorporadas na versão instalada. */
export async function verifySignature(bytes, signature, keys) {
  if (signature.length !== 64) throw Error("Assinatura Ed25519 inválida.");
  if (!keys.length)
    throw Error("Esta build não tem chave de confiança. Instale uma versão oficial verificada.");
  for (const x of keys) {
    try {
      const key = await crypto.subtle.importKey(
        "jwk",
        { kty: "OKP", crv: "Ed25519", x },
        { name: "Ed25519" },
        false,
        ["verify"]
      );
      if (await crypto.subtle.verify({ name: "Ed25519" }, key, signature, bytes)) return;
    } catch (error) {
      if (error.name === "NotSupportedError")
        throw Error("Sem suporte a Ed25519. Confira a assinatura antes da instalação manual.");
    }
  }
  throw Error("Assinatura da release não reconhecida. A pasta não foi alterada.");
}
