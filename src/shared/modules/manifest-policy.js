/** @fileoverview Política compartilhada pelo build e pela instalação assistida. */
const game = "https://riftstream.com.br/*";
const hosts = [game, "https://api.github.com/*", "https://release-assets.githubusercontent.com/*"];
const exact = (list, allowed) =>
  Array.isArray(list) && list.length === allowed.length && allowed.every((value) => list.includes(value));
/** @param {object} manifest Manifesto candidato. @returns {string[]} Alterações de acesso que exigem revisão. */
export function policyErrors(manifest) {
  const issues = [];
  const csp = manifest.content_security_policy;
  if (csp?.extension_pages !== "script-src 'self'; object-src 'self'" || Object.keys(csp).length !== 1)
    issues.push("CSP inválida para as páginas da extensão.");
  if (
    !exact(manifest.permissions, ["storage", "alarms"]) ||
    !exact(manifest.host_permissions, hosts) ||
    !exact(manifest.optional_permissions, ["power"]) ||
    ["optional_host_permissions", "externally_connectable", "web_accessible_resources", "sandbox"].some(
      (key) => Object.hasOwn(manifest, key)
    )
  )
    issues.push("Conjunto de permissões ou acessos externos fora da política.");
  const scripts = manifest.content_scripts;
  if (
    !Array.isArray(scripts) ||
    scripts.length !== 2 ||
    scripts.some(
      (s, i) =>
        !exact(s?.matches, [game]) ||
        (s.world ?? "ISOLATED") !== (i === 0 ? "MAIN" : "ISOLATED") ||
        s.run_at !== "document_start" ||
        s.all_frames ||
        s.match_about_blank ||
        s.match_origin_as_fallback
    ) ||
    JSON.stringify(scripts[0].js) !== JSON.stringify(["routes.js", "page-hook.js"])
  )
    issues.push("Escopo inválido de content_scripts ou scripts MAIN.");
  return issues;
}
