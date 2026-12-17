#!/usr/bin/env node
/** @fileoverview Valida a tag e empacota apenas a extensão, com manifest.json na raiz. */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
require("../updates.js");
const U = globalThis.RiftUpdates;
const root = path.resolve(__dirname, "..");
/** @param {string} tag Tag enviada ao GitHub.
 * @param {object} manifest Manifesto MV3. @param {object} pkg Metadados do pacote.
 * @returns {string} Versão pública validada. */
function validate(tag, manifest, pkg) {
  const version = U.installed(manifest);
  if (
    !U.parse(version) ||
    "v" + version !== tag ||
    pkg.version !== version ||
    (manifest.version_name !== undefined && manifest.version_name !== version)
  )
    throw Error("Tag, manifest.json e package.json devem identificar a mesma versão.");
  return version;
}
/** @param {string} tag Tag de release. @returns {string} Caminho do ZIP. */
function build(tag) {
  const version = validate(tag, require("../manifest.json"), require("../package.json"));
  const dist = path.join(root, "dist");
  fs.mkdirSync(dist, { recursive: true });
  const name = U.links(version).name,
    zip = path.join(dist, name);
  const files = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((f) => f.isFile() && (/\.(js|css|html|png)$/.test(f.name) || f.name === "manifest.json"))
    .map((f) => f.name)
    .sort();
  fs.rmSync(zip, { force: true });
  execFileSync("zip", ["-q", "-X", zip, ...files], { cwd: root });
  execFileSync("unzip", ["-tq", zip]);
  const digest = createHash("sha256").update(fs.readFileSync(zip)).digest("hex");
  fs.writeFileSync(zip + ".sha256", digest + "  " + name + "\n");
  const changes = fs
    .readFileSync(path.join(root, "CHANGELOG.md"), "utf8")
    .split(/^# Rift Auto /m)
    .find((section) => section.split(/\r?\n/)[0] === version);
  const notes = changes?.split(/\r?\n/).slice(1).join("\n").trim() || "Rift Auto " + version;
  const hint = version.includes("-beta.")
    ? "Na extensão instalada, escolha **Estável e beta** em **Sobre e atualizações**, clique em **Verificar agora** e depois em **Atualizar agora**.\n\n"
    : "";
  fs.writeFileSync(
    path.join(dist, "notes.md"),
    notes +
      "\n\n" +
      hint +
      "Para instalar manualmente, baixe **" +
      name +
      "**, substitua os arquivos na pasta atual e recarregue a extensão e o jogo.\n"
  );
  return zip;
}
if (require.main === module) console.log(build(process.argv[2]));
module.exports = { validate, build };
