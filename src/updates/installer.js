/** @fileoverview Instala releases oficiais em uma pasta explicitamente autorizada, com cópia de recuperação. */
(() => {
  const U = globalThis.RiftUpdates;
  const limit = 8 * 1024 * 1024,
    decoder = new TextDecoder("utf-8", { fatal: true });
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
   * @param {Function} report Atualiza o progresso. @returns {Promise<Uint8Array>} ZIP verificado. */
  async function fetchRelease(version, beta, report) {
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
    return bytes;
  }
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
  /** @param {FileSystemDirectoryHandle} dir Diretório autorizado. @param {string} name Arquivo local.
   * @returns {Promise<Uint8Array|null>} Conteúdo anterior ou ausência. */
  async function read(dir, name) {
    try {
      const file = await (await dir.getFileHandle(name)).getFile();
      if (file.size > limit) throw Error("Arquivo local grande demais para o backup.");
      return new Uint8Array(await file.arrayBuffer());
    } catch (e) {
      if (e.name === "NotFoundError") return null;
      throw e;
    }
  }
  /** @param {FileSystemDirectoryHandle} dir Pasta escolhida. @param {object} current Manifesto em execução. */
  async function verifyFolder(dir, current) {
    const bytes = await read(dir, "manifest.json");
    if (!bytes) throw Error("Selecione a pasta da extensão que contém manifest.json.");
    identity(JSON.parse(decoder.decode(bytes)), current, U.installed(current));
    for (const name of ["background.js", "settings.html", "page-hook.js"])
      if (!(await read(dir, name))) throw Error("A pasta escolhida não contém a instalação completa.");
  }
  /** @param {FileSystemDirectoryHandle} dir Pasta de destino. @param {string} name Nome seguro.
   * @param {Uint8Array} bytes Conteúdo. Fecha a escrita e confere o resultado no disco. */
  async function write(dir, name, bytes) {
    const handle = await dir.getFileHandle(name, { create: true });
    const stream = await handle.createWritable();
    try {
      await stream.write(bytes);
      await stream.close();
    } catch (e) {
      try {
        await stream.abort();
      } catch {}
      throw e;
    }
    const saved = await read(dir, name);
    if (!saved || (await hash(saved)) !== (await hash(bytes)))
      throw Error("Falha ao verificar " + name + ".");
  }
  /** @param {object} backup Cópia persistente e pasta original.
   * @returns {Promise<string[]>} Nomes ainda pendentes de recuperação. */
  async function restore(backup) {
    const failed = [];
    for (const { name, before, after } of backup.entries) {
      try {
        const found = await read(backup.dir, name);
        if (!found && !before) continue;
        const digest = found && (await hash(found));
        if (before && digest === (await hash(before))) continue;
        if (found?.length && digest !== after) throw Error("Arquivo alterado por outro processo.");
        if (before) await write(backup.dir, name, before);
        else await backup.dir.removeEntry(name);
      } catch {
        failed.push(name);
      }
    }
    return failed;
  }
  /** @param {object} job Pasta, versão, arquivos, persistência e callbacks da interface.
   * Mantém o manifesto por último e só retorna sucesso depois de reler todos os arquivos. */
  async function apply({ dir, files, version, save, report }) {
    const entries = [];
    let size = 0;
    for (const name of [...Object.keys(files).filter((n) => n !== "manifest.json"), "manifest.json"]) {
      const before = await read(dir, name),
        after = await hash(files[name]);
      if (before && (await hash(before)) === after) continue;
      size += before?.length || 0;
      if (size > limit * 3) throw Error("A cópia local excede o limite de segurança.");
      entries.push({ name, before, after });
    }
    if (entries.at(-1)?.name !== "manifest.json") throw Error("A pasta mudou durante a instalação.");
    const backup = { dir, entries, version };
    await save(backup);
    try {
      for (const [i, { name }] of entries.entries()) {
        report(50 + Math.floor((48 * i) / entries.length), "Gravando " + name + "…");
        await write(dir, name, files[name]);
      }
      await save(null);
    } catch (error) {
      report(50, "Restaurando a versão anterior…");
      const failed = await restore(backup);
      if (failed.length)
        throw Error(
          "Recuperação pendente em " +
            failed.join(", ") +
            ". Desbloqueie os arquivos e clique em Recuperar instalação."
        );
      await save(null);
      throw error;
    }
  }
  globalThis.RiftInstaller = { hash, fetchRelease, unpack, verifyFolder, apply, restore };
})();
