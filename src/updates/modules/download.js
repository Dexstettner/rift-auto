import { verifySignature } from "./signature.js";
import { U, limit, decoder } from "./archive.js";
/** @param {Uint8Array} bytes Conteúdo integral. @returns {Promise<string>} SHA-256 hexadecimal. */
async function hash(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("");
}
/** @param {string} url Endereço da API fixa do GitHub. @param {number} max Limite de bytes.
 * @param {boolean} binary Solicita o conteúdo do anexo. @returns {Promise<Uint8Array>} Dados limitados. */
async function download(url, max, binary = true) {
  const response = await fetch(url, {
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(60000),
    redirect: binary ? "follow" : "error",
    headers: { Accept: binary ? "application/octet-stream" : "application/vnd.github+json" }
  });
  if (!response.ok) throw Error("Falha no download do GitHub (HTTP " + response.status + ").");
  if (
    !["https://api.github.com", "https://release-assets.githubusercontent.com"].includes(
      new URL(response.url).origin
    )
  )
    throw Error("Origem do download inválida.");
  const reader = response.body.getReader(),
    chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw Error("Download acima do limite permitido.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let pos = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, pos);
    pos += chunk.length;
  }
  return bytes;
}
/** @param {string} version Versão selecionada. @param {boolean} beta Canal configurado.
 * @param {Function} report Atualiza o progresso. @param {string[]} keys Chaves públicas locais. @returns {Promise<Uint8Array>} ZIP verificado. */
async function fetchRelease(version, beta, report, keys) {
  const { name, download: url } = U.links(version);
  report(10, "Confirmando a release no GitHub…");
  const release = JSON.parse(
    decoder.decode(await download(U.apiRoot + "/tags/v" + version, 1024 * 1024, false))
  );
  const match = U.latest([release], beta);
  if (!match?.ready || match.version !== version)
    throw Error("A release mudou. Verifique as atualizações novamente.");
  const asset = (ext) =>
    release.assets.find(
      (a) =>
        a.name === name + ext &&
        a.state === "uploaded" &&
        a.browser_download_url === url + ext &&
        Number.isSafeInteger(a.id) &&
        a.id > 0
    );
  const zip = asset(""),
    sum = asset(".sha256");
  if (!zip || zip.size > limit) throw Error("Arquivo ZIP inválido ou grande demais.");
  const base = U.apiRoot + "/assets/";
  let expected = zip.digest?.match(/^sha256:([a-f0-9]{64})$/i)?.[1].toLowerCase();
  if (sum) {
    const parts = decoder
      .decode(await download(base + sum.id, 512))
      .trim()
      .split(/\s+/);
    if (
      parts.length !== 2 ||
      parts[1] !== name ||
      !/^[a-f0-9]{64}$/i.test(parts[0]) ||
      (expected && parts[0].toLowerCase() !== expected)
    )
      throw Error("Arquivo SHA-256 inválido ou divergente.");
    expected = parts[0].toLowerCase();
  }
  if (!expected) throw Error("A release não fornece SHA-256. Instalação cancelada.");
  report(20, "Baixando " + name + "…");
  const bytes = await download(base + zip.id, limit);
  report(35, "Conferindo SHA-256…");
  if (bytes.length !== zip.size || (await hash(bytes)) !== expected)
    throw Error("SHA-256 ou tamanho divergente. A pasta não foi alterada.");
  const signature = asset(".sig");
  if (!signature || signature.size !== 64) throw Error("Assinatura da release ausente ou inválida.");
  report(39, "Verificando assinatura Ed25519…");
  await verifySignature(bytes, await download(base + signature.id, 64), keys);
  return bytes;
}
export { hash, fetchRelease };
