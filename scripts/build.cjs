#!/usr/bin/env node
/** @fileoverview Gera o formato plano aceito pelas versões instaladas do Rift Auto. */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { validateManifest, validateVersions } = require("./validate-manifest.cjs");
const source = path.resolve(__dirname, "../src");
const output = path.resolve(__dirname, "../dist/extension");

/** @param {string} dir Diretório de origem. @returns {Map<string,string>} Nome instalado e caminho de origem. */
function collect(dir) {
  const files = new Map();
  const seen = new Map();
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    const name = entry.name;
    if (
      path.relative(dir, entry.parentPath).split(path.sep).includes("modules") &&
      entry.isFile() &&
      name.endsWith(".js")
    )
      continue;
    const file = path.join(entry.parentPath, name);
    if (
      !entry.isFile() ||
      !/^(?:manifest\.json|[a-zA-Z0-9_-]+\.(?:js|html|css|png))$/.test(name) ||
      /^(?:con|nul|prn|aux|com[0-9]|lpt[0-9])\./i.test(name)
    )
      throw Error("Arquivo incompatível com o atualizador: " + file);
    const key = name.toLowerCase();
    if (seen.has(key)) throw Error("Nome duplicado: " + seen.get(key) + " e " + file);
    seen.set(key, file);
    files.set(name, file);
  }
  return files;
}

/** Compila as entradas ES em scripts clássicos independentes, sem carregamento remoto.
 * @param {Map<string,string>} files Entradas públicas. @param {string} dest Pasta plana vazia. */
function emit(files, dest) {
  const entries = [];
  for (const [name, file] of files) {
    if (name.endsWith(".js") && /^import\s/m.test(fs.readFileSync(file, "utf8"))) entries.push(file);
    else fs.copyFileSync(file, path.join(dest, name));
  }
  if (entries.length)
    require("esbuild").buildSync({
      absWorkingDir: path.dirname(source),
      entryPoints: entries,
      outdir: dest,
      entryNames: "[name]",
      bundle: true,
      platform: "browser",
      format: "iife",
      target: "es2022",
      charset: "utf8",
      legalComments: "inline",
      treeShaking: true
    });
}
/** Monta uma cópia limpa em dist/extension e valida os arquivos que o navegador carregará.
 * @returns {{dir:string,files:string[],manifest:object}} Dados do pacote instalável. */
function buildExtension() {
  const files = collect(source);
  const manifest = JSON.parse(fs.readFileSync(path.join(source, "manifest.json"), "utf8"));
  const versions = validateVersions(manifest, require("../package.json"), require("../package-lock.json"));
  if (versions.length) throw Error(versions.join("\n"));
  fs.rmSync(output, { recursive: true, force: true });
  fs.mkdirSync(output, { recursive: true });
  emit(files, output);
  const { errors, warnings } = validateManifest(output, manifest);
  for (const warning of warnings) console.warn(warning);
  if (errors.length) throw Error(errors.join("\n"));
  return { dir: output, files: [...files.keys()].sort(), manifest };
}
if (require.main === module) {
  const { dir, files } = buildExtension();
  console.log("Manifesto universal válido. Extensão gerada em " + dir + " (" + files.length + " arquivos).");
}
module.exports = { collect, emit, buildExtension };
