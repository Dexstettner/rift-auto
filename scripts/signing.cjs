/** @fileoverview Chaves Ed25519 locais e assinatura destacada de releases no GitHub Actions. */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const root = path.resolve(__dirname, "..");
const trust = path.join(root, "release-keys.json");
/** @param {object} key Chave privada Ed25519. @returns {string} Coordenada pública em base64url. */
function publicId(key) {
  if (key.asymmetricKeyType !== "ed25519") throw Error("Use uma chave Ed25519.");
  return crypto.createPublicKey(key).export({ format: "jwk" }).x;
}
/** @param {string} filename Caminho privado escolhido fora do repositório. */
function init(filename) {
  if (!filename) throw Error("Informe o caminho do arquivo privado fora do repositório.");
  const dir = fs.realpathSync(path.dirname(path.resolve(filename)));
  const target = path.join(dir, path.basename(filename));
  const relative = path.relative(fs.realpathSync(root), target);
  if (!relative.startsWith(".." + path.sep) && !path.isAbsolute(relative))
    throw Error("Guarde a chave fora do projeto.");
  const keys = JSON.parse(fs.readFileSync(trust, "utf8"));
  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  const pub = publicId(privateKey);
  fs.writeFileSync(target, privateKey.export({ format: "pem", type: "pkcs8" }), { flag: "wx", mode: 0o600 });
  fs.writeFileSync(trust, JSON.stringify([...keys, pub], null, 2) + "\n");
  console.log("Chave pública adicionada a release-keys.json:", pub);
}
/** @param {Uint8Array} bytes ZIP final. @param {string} pem Segredo PKCS8.
 * @param {string[]} keys Chaves públicas aceitas pela extensão. @returns {Uint8Array} Assinatura binária. */
function sign(bytes, pem, keys) {
  if (!pem) throw Error("Configure RIFT_RELEASE_KEY antes de publicar.");
  const key = crypto.createPrivateKey(pem);
  if (!keys.includes(publicId(key))) throw Error("O segredo não corresponde às chaves públicas do projeto.");
  const signature = crypto.sign(null, bytes, key);
  if (!crypto.verify(null, bytes, crypto.createPublicKey(key), signature))
    throw Error("Falha ao conferir a assinatura.");
  return signature;
}
if (require.main === module) {
  const [action, file] = process.argv.slice(2);
  if (action === "init") init(file);
  else if (action === "verify") {
    const bytes = fs.readFileSync(file),
      signature = fs.readFileSync(file + ".sig");
    const ok = require("../release-keys.json").some((x) =>
      crypto.verify(
        null,
        bytes,
        crypto.createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x }, format: "jwk" }),
        signature
      )
    );
    if (!ok) throw Error("Assinatura ausente ou inválida.");
    console.log("Assinatura Ed25519 válida.");
  } else if (action === "sign") {
    const version = require("../package.json").version;
    if (file !== "v" + version) throw Error("Tag divergente.");
    const zip = path.join(root, "dist", "rift-auto-" + version + ".zip");
    const signed = sign(fs.readFileSync(zip), process.env.RIFT_RELEASE_KEY, require("../release-keys.json"));
    fs.writeFileSync(zip + ".sig", signed);
  } else throw Error("Use init, verify ou sign.");
}
module.exports = { sign, publicId };
