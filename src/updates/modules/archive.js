import { policyErrors } from "../../shared/modules/manifest-policy.js";
const U = globalThis.RiftUpdates;
const limit = 8 * 1024 * 1024,
  decoder = new TextDecoder("utf-8", { fatal: true });
/** @param {object} manifest Manifesto lido. @param {object} current Extensão ativa.
 * @param {string} version Versão necessária. */
function identity(manifest, current, version) {
  if (
    manifest.manifest_version !== 3 ||
    manifest.name !== current.name ||
    manifest.browser_specific_settings?.gecko?.id !==
      (current.browser_specific_settings?.gecko?.id || "riftstream-watcher@dexstettner.github.io") ||
    manifest.version !== version.split("-")[0] ||
    U.installed(manifest) !== version
  )
    throw Error("Manifesto incompatível com o Rift Auto ou com a versão esperada.");
}
/** @param {Uint8Array} bytes ZIP oficial. @param {object} current Manifesto atual.
 * @param {string} version Versão de destino. @returns {object} Arquivos planos validados. */
function unpack(bytes, current, version) {
  if (!U.parse(version) || U.compare(version, U.installed(current)) <= 0)
    throw Error("A versão precisa ser mais recente.");
  const seen = new Set();
  let total = 0;
  const files = globalThis.fflate.unzipSync(bytes, {
    filter: (entry) => {
      const name = entry.name;
      total += entry.originalSize;
      if (
        !/^(?:manifest\.json|[a-zA-Z0-9_-]+\.(?:js|css|html|png))$/.test(name) ||
        /^(?:con|nul|prn|aux|com[0-9]|lpt[0-9])\./i.test(name) ||
        seen.has(name.toLowerCase()) ||
        seen.size >= 150 ||
        !entry.originalSize ||
        entry.originalSize > limit ||
        total > limit * 2 ||
        ![0, 8].includes(entry.compression)
      )
        throw Error("Nome, tamanho ou formato inseguro no ZIP.");
      seen.add(name.toLowerCase());
      return true;
    }
  });
  if (!files["manifest.json"] || Object.values(files).reduce((n, file) => n + file.length, 0) !== total)
    throw Error("Pacote incompleto.");
  const manifest = JSON.parse(decoder.decode(files["manifest.json"]));
  identity(manifest, current, version);
  for (const key of [
    "permissions",
    "host_permissions",
    "optional_permissions",
    "optional_host_permissions"
  ]) {
    if ((manifest[key] || []).some((p) => !current[key]?.includes(p)))
      throw Error("Novas permissões exigem instalação manual após revisão.");
  }
  const issues = policyErrors(manifest);
  if (issues.length) throw Error(issues.join(" "));
  const bg = manifest.background;
  if (
    !manifest.content_scripts?.length ||
    bg?.service_worker !== "background.js" ||
    Object.keys(bg).some((key) => !["scripts", "service_worker"].includes(key)) ||
    (bg.scripts !== undefined && !U.validScripts(bg.scripts))
  )
    throw Error("Estrutura MV3 inválida.");
  const required = [
    manifest.action?.default_popup,
    bg.service_worker,
    ...(bg.scripts ?? []),
    manifest.options_ui?.page,
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
    ...manifest.content_scripts.flatMap((c) => [...c.js, ...(c.css || [])]),
    ...(manifest.web_accessible_resources || []).flatMap((c) => c.resources),
    "fflate.js",
    "installer.js",
    "install-panel.js",
    "updates.js",
    "update-worker.js",
    "history.js"
  ];
  for (const [name, content] of Object.entries(files)) {
    if (name.endsWith(".html")) {
      for (const m of decoder.decode(content).matchAll(/(?:src|href)=["']([^#'"]+)['"]/gi))
        required.push(m[1]);
    }
  }
  if (required.some((name) => !Object.hasOwn(files, name)))
    throw Error("Faltam arquivos referenciados pela extensão.");
  return files;
}
export { identity, unpack, decoder, limit, U };
