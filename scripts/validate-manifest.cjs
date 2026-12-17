#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const FIREFOX_SCRIPTS = Object.freeze([
  "routes.js",
  "history.js",
  "updates.js",
  "update-worker.js",
  "session.js",
  "background.js"
]);

/** @param {object} source Manifesto Chromium. @returns {object} Manifesto MV3 do Firefox com dependências na ordem de inicialização. */
function firefoxManifest(source) {
  const manifest = structuredClone(source);
  manifest.background = { scripts: [...FIREFOX_SCRIPTS] };
  // O PNG compartilhado possui somente a resolução de 128 pixels.
  if (manifest.icons?.[128]) manifest.icons = { 128: manifest.icons[128] };
  if (manifest.action?.default_icon?.[128])
    manifest.action.default_icon = { 128: manifest.action.default_icon[128] };
  return manifest;
}
const VALID_RUN_AT = new Set(["document_start", "document_end", "document_idle"]);
const VALID_ICON_SIZES = new Set(["16", "32", "48", "64", "128"]);

/** @param {unknown} value Entrada. @returns {boolean} Objeto sem ser lista. */
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** @param {unknown} pattern Padrão de URL. @returns {boolean} Indica formato aceito. */
function validateMatchPattern(pattern) {
  if (pattern === "<all_urls>") return true;
  if (typeof pattern !== "string") return false;
  return /^(\*|http|https|file|ftp):\/\/(\*|\*\.[^/*]+|[^/*]+)\/.*$/.test(pattern);
}

/** @param {string} pattern Padrão de URL. @returns {object|null} Protocolo e host normalizados. */
function patternParts(pattern) {
  if (pattern === "<all_urls>") return { scheme: "*", host: "*" };
  const match = /^(\*|http|https|file|ftp):\/\/([^/]+)\//.exec(pattern || "");
  return match ? { scheme: match[1], host: match[2].toLowerCase() } : null;
}

/** @param {string} permission Acesso declarado. @param {string} requested Destino solicitado. @returns {boolean} Indica cobertura. */
function hostPatternCovers(permission, requested) {
  if (permission === "<all_urls>") return true;
  const a = patternParts(permission);
  const b = patternParts(requested);
  if (!a || !b) return false;
  const schemeCovered = a.scheme === "*" || a.scheme === b.scheme;
  if (!schemeCovered) return false;
  if (a.host === "*") return true;
  if (a.host.startsWith("*.")) {
    const suffix = a.host.slice(2);
    return b.host === suffix || b.host.endsWith(`.${suffix}`);
  }
  return a.host === b.host;
}

/** @param {string} rootDir Pasta da extensão. @param {object} manifest Manifesto lido. @param {string} [target] Navegador alvo. @returns {{errors:string[],warnings:string[]}} Diagnóstico de empacotamento. */
function validateManifest(rootDir, manifest, target = "chromium") {
  const errors = [];
  const warnings = [];
  const root = path.resolve(rootDir);
  const addError = (message) => errors.push(message);
  const addWarning = (message) => warnings.push(message);
  const exists = (relativePath, label) => {
    if (typeof relativePath !== "string" || !relativePath.trim()) {
      addError(`${label}: caminho vazio ou inválido.`);
      return false;
    }
    const absolute = path.resolve(root, relativePath);
    if (
      !absolute.startsWith(`${root}${path.sep}`) ||
      !fs.existsSync(absolute) ||
      !fs.statSync(absolute).isFile()
    ) {
      addError(`${label}: arquivo não encontrado ou caminho fora do projeto: ${relativePath}`);
      return false;
    }
    return true;
  };
  const validatePatterns = (patterns, label) => {
    if (!Array.isArray(patterns) || patterns.length === 0) {
      addError(`${label}: deve ser um array não vazio.`);
      return;
    }
    for (const pattern of patterns) {
      if (!validateMatchPattern(pattern)) addError(`${label}: match pattern inválido: ${String(pattern)}`);
    }
  };

  if (!isRecord(manifest)) {
    return { errors: ["A raiz do manifest.json deve ser um objeto JSON."], warnings };
  }

  if (manifest.manifest_version !== 3) addError("manifest_version deve ser 3 (Manifest V3).");
  if (typeof manifest.name !== "string" || manifest.name.trim().length < 1 || manifest.name.length > 45) {
    addError("name deve ser uma string entre 1 e 45 caracteres.");
  }
  if (typeof manifest.version !== "string" || !/^\d+(\.\d+){0,3}$/.test(manifest.version)) {
    addError("version deve usar de 1 a 4 segmentos numéricos (ex.: 2.1.0).");
  }
  if (
    manifest.description !== undefined &&
    (typeof manifest.description !== "string" || manifest.description.length > 132)
  ) {
    addError("description deve ser uma string com no máximo 132 caracteres.");
  }

  const permissions = manifest.permissions ?? [];
  if (!Array.isArray(permissions) || permissions.some((item) => typeof item !== "string")) {
    addError("permissions deve ser um array de strings.");
  } else if (new Set(permissions).size !== permissions.length) {
    addError("permissions contém entradas duplicadas.");
  }

  const hostPermissions = manifest.host_permissions ?? [];
  if (!Array.isArray(hostPermissions)) {
    addError("host_permissions deve ser um array.");
  } else {
    if (new Set(hostPermissions).size !== hostPermissions.length)
      addError("host_permissions contém entradas duplicadas.");
    for (const pattern of hostPermissions) {
      if (!validateMatchPattern(pattern))
        addError(`host_permissions contém padrão inválido: ${String(pattern)}`);
    }
  }
  const hostPermissionList = Array.isArray(hostPermissions) ? hostPermissions : [];

  if (manifest.content_scripts !== undefined) {
    if (!Array.isArray(manifest.content_scripts)) {
      addError("content_scripts deve ser um array.");
    } else {
      manifest.content_scripts.forEach((entry, index) => {
        const label = `content_scripts[${index}]`;
        if (!isRecord(entry)) {
          addError(`${label} deve ser um objeto.`);
          return;
        }
        validatePatterns(entry.matches, `${label}.matches`);
        for (const match of Array.isArray(entry.matches) ? entry.matches : []) {
          if (
            validateMatchPattern(match) &&
            !hostPermissionList.some((permission) => hostPatternCovers(permission, match))
          ) {
            addError(`${label}.matches não está coberto por host_permissions: ${match}`);
          }
        }
        if (!Array.isArray(entry.js) || entry.js.length === 0) {
          addError(`${label}.js deve ser um array não vazio.`);
        } else {
          if (new Set(entry.js).size !== entry.js.length) addError(`${label}.js contém arquivos duplicados.`);
          entry.js.forEach((file) => exists(file, `${label}.js`));
        }
        if (entry.css !== undefined) {
          if (!Array.isArray(entry.css)) addError(`${label}.css deve ser um array.`);
          else entry.css.forEach((file) => exists(file, `${label}.css`));
        }
        if (entry.run_at !== undefined && !VALID_RUN_AT.has(entry.run_at)) {
          addError(`${label}.run_at inválido: ${String(entry.run_at)}`);
        }
        for (const booleanKey of [
          "all_frames",
          "match_about_blank",
          "match_origin_as_fallback",
          "persistAcrossSessions"
        ]) {
          if (entry[booleanKey] !== undefined && typeof entry[booleanKey] !== "boolean") {
            addError(`${label}.${booleanKey} deve ser boolean.`);
          }
        }
      });
    }
  }

  if (manifest.action !== undefined) {
    if (!isRecord(manifest.action)) addError("action deve ser um objeto.");
    else if (manifest.action.default_popup !== undefined)
      exists(manifest.action.default_popup, "action.default_popup");
  }
  if (manifest.options_page !== undefined) exists(manifest.options_page, "options_page");
  if (manifest.options_ui !== undefined) {
    if (!isRecord(manifest.options_ui)) addError("options_ui deve ser um objeto.");
    else if (manifest.options_ui.page !== undefined) exists(manifest.options_ui.page, "options_ui.page");
  }
  const bg = manifest.background;
  if (!isRecord(bg)) addError("background deve ser um objeto.");
  else if (target === "firefox") {
    if (bg.service_worker !== undefined) addError("Firefox não deve declarar background.service_worker.");
    if (
      !Array.isArray(bg.scripts) ||
      bg.scripts.length !== FIREFOX_SCRIPTS.length ||
      FIREFOX_SCRIPTS.some((script, i) => script !== bg.scripts[i])
    )
      addError("background.scripts do Firefox está incompleto ou fora de ordem.");
    else for (const file of bg.scripts) exists(file, "background.scripts");
  } else {
    if (bg.scripts !== undefined)
      addError(
        "background.scripts foi encontrado na raiz. Use o projeto completo no repositório. O ZIP Firefox é gerado apenas na publicação."
      );
    exists(bg.service_worker, "background.service_worker");
  }

  const iconMaps = [manifest.icons, manifest.action?.default_icon].filter((value) => value !== undefined);
  iconMaps.forEach((iconMap, mapIndex) => {
    if (typeof iconMap === "string") {
      exists(iconMap, `icons[${mapIndex}]`);
      return;
    }
    if (!isRecord(iconMap)) {
      addError(`Mapa de ícones ${mapIndex} deve ser um objeto ou caminho.`);
      return;
    }
    for (const [size, file] of Object.entries(iconMap)) {
      if (!VALID_ICON_SIZES.has(size)) addWarning(`Tamanho de ícone não usual: ${size}px.`);
      exists(file, `ícone ${size}px`);
    }
  });

  if (manifest.web_accessible_resources !== undefined) {
    if (!Array.isArray(manifest.web_accessible_resources))
      addError("web_accessible_resources deve ser um array.");
    else
      manifest.web_accessible_resources.forEach((entry, index) => {
        const label = `web_accessible_resources[${index}]`;
        if (!isRecord(entry)) {
          addError(`${label} deve ser um objeto.`);
          return;
        }
        if (!Array.isArray(entry.resources) || entry.resources.length === 0)
          addError(`${label}.resources deve ser um array não vazio.`);
        else
          entry.resources.forEach((file) => {
            if (typeof file !== "string" || file.includes("*"))
              addWarning(`${label}.resources usa caminho curinga ou inválido: ${String(file)}`);
            else exists(file, `${label}.resources`);
          });
        validatePatterns(entry.matches, `${label}.matches`);
      });
  }

  const gecko = manifest.browser_specific_settings?.gecko;
  if (manifest.browser_specific_settings !== undefined && !isRecord(manifest.browser_specific_settings)) {
    addError("browser_specific_settings deve ser um objeto.");
  }
  if (gecko !== undefined) {
    if (!isRecord(gecko)) addError("browser_specific_settings.gecko deve ser um objeto.");
    else {
      if (
        typeof gecko.id !== "string" ||
        !gecko.id.trim() ||
        /seuusuario|example|placeholder/i.test(gecko.id)
      ) {
        addError("browser_specific_settings.gecko.id ausente ou ainda parece um placeholder.");
      }
      const collection = gecko.data_collection_permissions;
      if (collection !== undefined && (!isRecord(collection) || !Array.isArray(collection.required))) {
        addError("gecko.data_collection_permissions.required deve ser um array.");
      }
    }
  }

  if (manifest.content_scripts?.length && !manifest.host_permissions?.length) {
    addWarning(
      "Há content_scripts, mas host_permissions está vazio; revise as permissões exigidas pela extensão."
    );
  }

  return { errors, warnings };
}

/** Verifica os arquivos de origem antes de gerar qualquer pacote de navegador.
 * @param {object} manifest Manifesto Chromium da raiz.
 * @param {object} pkg Metadados do npm.
 * @param {object} lock Versões registradas no package-lock.
 * @returns {string[]} Divergências de versão no repositório.
 */
function validateVersions(manifest, pkg, lock) {
  const expected = manifest?.version_name ?? manifest?.version;
  const errors = [];
  for (const [file, value] of [
    ["package.json", pkg.version],
    ["package-lock.json", lock.version],
    ["package-lock.json (raiz)", lock.packages?.[""]?.version]
  ]) {
    if (value !== expected)
      errors.push(
        `${file} usa ${value} e o manifesto usa ${expected}. Extraia o ZIP do projeto completo na raiz do repositório.`
      );
  }
  return errors;
}

/** Executa a validação local e sinaliza falhas à integração contínua. */
function main() {
  const root = process.cwd();
  const manifestPath = path.join(root, "manifest.json");
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (error) {
    console.error(`Manifest inválido: não foi possível ler/interpretar ${manifestPath}`);
    console.error(error.message);
    process.exitCode = 1;
    return;
  }

  const result = validateManifest(root, manifest);
  result.errors.push(
    ...validateVersions(manifest, require("../package.json"), require("../package-lock.json"))
  );
  if (!result.errors.length) {
    const gecko = validateManifest(root, firefoxManifest(manifest), "firefox");
    result.errors.push(...gecko.errors);
  }
  for (const warning of result.warnings) console.warn(`WARN  ${warning}`);
  for (const error of result.errors) console.error(`ERROR ${error}`);
  if (result.errors.length) {
    console.error(
      `\nValidação do manifest falhou: ${result.errors.length} erro(s), ${result.warnings.length} aviso(s).`
    );
    process.exitCode = 1;
    return;
  }
  console.log(
    `Manifestos Chromium e Firefox válidos: Manifest V${manifest.manifest_version}, versão ${manifest.version}.`
  );
  if (result.warnings.length) console.log(`${result.warnings.length} aviso(s) para revisão.`);
}

if (require.main === module) main();
module.exports = {
  validateVersions,
  firefoxManifest,
  validateManifest,
  validateMatchPattern,
  hostPatternCovers
};
