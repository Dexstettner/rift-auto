import keys from "../../release-keys.json";
/** @fileoverview Instala releases oficiais em uma pasta explicitamente autorizada, com cópia de recuperação. */
import { hash, fetchRelease as download } from "./modules/download.js";
import { unpack } from "./modules/archive.js";
import { verifyFolder, apply, restore } from "./modules/recovery.js";
const fetchRelease = (version, beta, report) => download(version, beta, report, keys);
/** @returns {Promise<boolean>} Compatibilidade com as chaves desta instalação, sem rede ou permissão de pasta. */
async function supportsSignature() {
  for (const x of keys) {
    try {
      await crypto.subtle.importKey("jwk", { kty: "OKP", crv: "Ed25519", x }, { name: "Ed25519" }, false, [
        "verify"
      ]);
      return true;
    } catch {
      /* Outra chave local pode ser aceita. */
    }
  }
  return false;
}
globalThis.RiftInstaller = { supportsSignature, hash, fetchRelease, unpack, verifyFolder, apply, restore };
