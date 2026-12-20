/** @fileoverview Geração de ZIP em memória para Node 24, sem executáveis do sistema. */
"use strict";
const { Buffer } = require("node:buffer");
const fs = require("node:fs");
const path = require("node:path");
const { zipSync, unzipSync } = require("fflate");
/** @param {string} dir Pasta da extensão. @param {string[]} files Entradas validadas pelo build.
 * @param {object} [overrides] Conteúdos substituídos em memória nos testes.
 * @returns {Uint8Array} ZIP verificado byte a byte. */
function archive(dir, files, overrides = {}) {
  const source = Object.fromEntries(files.map((name) => [name, fs.readFileSync(path.join(dir, name))]));
  Object.assign(source, overrides);
  const zip = zipSync(source, { level: 6, mtime: new Date(2000, 0, 1) });
  const decoded = unzipSync(zip);
  if (
    Object.keys(decoded).length !== Object.keys(source).length ||
    Object.entries(source).some(
      ([name, bytes]) => !decoded[name] || !Buffer.from(bytes).equals(decoded[name])
    )
  )
    throw Error("O ZIP gerado diverge dos arquivos originais.");
  return zip;
}
module.exports = { archive };
