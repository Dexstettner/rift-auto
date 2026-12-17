/** @fileoverview Contrato de versões e arquivos das releases públicas do Rift Auto. */
(() => {
  const firefox = typeof globalThis.browser?.runtime?.getBrowserInfo === "function";
  const backgroundScripts = Object.freeze([
    "routes.js",
    "history.js",
    "updates.js",
    "update-worker.js",
    "session.js",
    "background.js"
  ]);
  /** @param {unknown} scripts Lista de scripts do manifesto.
   * @returns {boolean} Confirma a ordem de inicialização e os módulos permitidos.
   */
  function validScripts(scripts) {
    return (
      Array.isArray(scripts) &&
      scripts.length === backgroundScripts.length &&
      backgroundScripts.every((file, i) => scripts[i] === file)
    );
  }
  const repo = "Dexstettner/rift-auto";
  const root = "https://github.com/" + repo + "/releases";
  const apiRoot = "https://api.github.com/repos/" + repo + "/releases";
  const endpoint = apiRoot + "?per_page=100";
  /** @param {string} value Versão sem prefixo v. @returns {number[]|null} Partes numéricas e ordem da beta. */
  function parse(value) {
    if (typeof value !== "string") return null;
    const match = /^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})(?:-beta\.([1-9]\d{0,5}))?$/.exec(
      value
    );
    if (!match) return null;
    const parts = match.slice(1, 4).map(Number);
    if (parts.some((n) => n > 65535)) return null;
    return [...parts, match[4] ? Number(match[4]) : Infinity];
  }
  /** @param {string} a Primeira versão. @param {string} b Segunda versão.
   * @returns {number} Positivo se a primeira for mais nova. */
  function compare(a, b) {
    const left = parse(a),
      right = parse(b);
    if (!left || !right) throw Error("Versão inválida");
    for (let i = 0; i < 4; i++) if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
    return 0;
  }
  /** @param {object} manifest Manifesto local. @returns {string} Versão efetivamente instalada. */
  function installed(manifest) {
    const name = manifest.version_name;
    return parse(name) && name.split("-")[0] === manifest.version ? name : manifest.version;
  }
  /** @param {string} version Versão validada. @param {boolean} [forFirefox] Seleciona o pacote de página de fundo. @returns {object} Links derivados apenas do repositório fixo. */
  function links(version, forFirefox = firefox && compare(version, "3.7.2") <= 0) {
    if (!parse(version)) throw Error("Versão inválida");
    const tag = "v" + version,
      name = "rift-auto-" + version + (forFirefox ? "-firefox" : "") + ".zip";
    return { name, notes: root + "/tag/" + tag, download: root + "/download/" + tag + "/" + name };
  }
  /** @param {object[]} releases Resposta pública do GitHub. @param {boolean} beta Inclui pré-lançamentos.
   * @returns {object|null} Maior versão compatível com o canal e disponibilidade do ZIP oficial. */
  function latest(releases, beta) {
    if (!Array.isArray(releases)) throw Error("Resposta inválida");
    let best = null;
    for (const release of releases) {
      if (
        release?.draft !== false ||
        typeof release.tag_name !== "string" ||
        !release.tag_name.startsWith("v")
      )
        continue;
      const version = release.tag_name.slice(1);
      if (!parse(version)) continue;
      const preview = version.includes("-beta.");
      if (preview !== release.prerelease || (preview && !beta)) continue;
      if (best && compare(version, best.version) <= 0) continue;
      const url = links(version);
      const ready =
        Array.isArray(release.assets) &&
        release.assets.some(
          (asset) =>
            asset?.state === "uploaded" &&
            asset.size > 0 &&
            asset.name === url.name &&
            asset.browser_download_url === url.download
        );
      best = { version, ready };
    }
    return best;
  }
  /** @param {object} state Preferências e última consulta. @param {string} current Versão instalada.
   * @returns {object} Estado compartilhado pelo ícone e pela tela de configurações. */
  function view(state, current) {
    const release = state.release,
      version = release?.version;
    const valid = !!parse(version) && (state.beta || !version.includes("-beta."));
    const newer = valid && compare(version, current) > 0;
    const ignored = newer && state.ignored === version;
    return { version: valid ? version : null, newer, ignored, available: newer && release.ready && !ignored };
  }
  globalThis.RiftUpdates = {
    firefox,
    backgroundScripts,
    validScripts,
    apiRoot,
    endpoint,
    root,
    parse,
    compare,
    installed,
    links,
    latest,
    view
  };
})();
