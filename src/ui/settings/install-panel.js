/** @fileoverview Instalação assistida na aba de opções. Nunca abre o seletor no popup. */
import { capabilities } from "../../shared/modules/capabilities.js";
(() => {
  const api = globalThis.browser || chrome,
    U = globalThis.RiftUpdates,
    I = globalThis.RiftInstaller;
  const current = api.runtime.getManifest(),
    el = (id) => document.getElementById(id);
  if (U.firefox) {
    el("localInstall").hidden = true;
    el("installMessage").textContent =
      "Firefox · Baixe o ZIP indicado e carregue a extensão temporária em about:debugging#/runtime/this-firefox. Ao reiniciar o navegador, carregue-a novamente.";
    return;
  }
  const supported = capabilities(api).install;
  let db,
    dir,
    pending,
    info = {},
    busy = false,
    writing = false,
    compatible = false,
    ready = false;
  /** @returns {Promise<IDBDatabase>} Banco privado da extensão, independente das estatísticas. */
  function open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("rift-installer", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("local");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  /** @param {string} key Chave local. @param {object|null} [value] Ausente para ler, nulo para excluir.
   * @returns {Promise<unknown>} Confirma a transação completa antes de gravar em disco. */
  function local(key, value) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction("local", value === undefined ? "readonly" : "readwrite");
      const store = tx.objectStore("local");
      const req =
        value === undefined ? store.get(key) : value === null ? store.delete(key) : store.put(value, key);
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error || Error("Falha no armazenamento local."));
    });
  }
  /** @param {number} pct Progresso de 0 a 100. @param {string} message Estado da instalação.
   * @param {boolean} failed Exibe mensagem de erro. */
  function report(pct, message, failed = false) {
    el("installProgress").hidden = failed || pct === 0;
    el("installProgress").value = pct;
    el("installMessage").className = failed ? "failed" : "";
    el("installMessage").textContent = message;
  }
  /** @param {object} [view] Resultado da comparação com a release atual. */
  function show(view = info) {
    info = view;
    el("installBanner").hidden = !info.available || !compatible || !!pending;
    el("installTitle").textContent = info.available ? "Nova versão v" + info.version + " disponível" : "";
    el("installNow").disabled = !compatible || !ready || busy || !!pending;
    el("bindFolder").disabled = !compatible || !ready || busy || !!pending;
    el("bindFolder").textContent = dir ? "Trocar pasta" : "Vincular pasta";
    el("restoreFiles").hidden = !pending;
    el("restoreFiles").disabled = busy;
    el("folderName").textContent = dir ? "Pasta vinculada · " + dir.name : "Nenhuma pasta vinculada";
  }
  /** @param {FileSystemDirectoryHandle} [handle] Referência já carregada antes do clique.
   * @returns {Promise<FileSystemDirectoryHandle>} Pasta autorizada pela pessoa usuária. */
  async function authorize(handle) {
    const mode = { mode: "readwrite" };
    if (!handle) return window.showDirectoryPicker(mode);
    let permission = await handle.queryPermission(mode);
    if (permission === "prompt") permission = await handle.requestPermission(mode);
    if (permission !== "granted")
      throw Error("Escrita não autorizada. Verifique as permissões ou escolha a pasta novamente.");
    return handle;
  }
  /** @param {object|null} value Backup pendente, removido após conclusão ou restauração. */
  async function save(value) {
    await local("backup", value);
    pending = value;
  }
  /** @param {string} action Vincular, instalar ou restaurar.
   * @param {FileSystemDirectoryHandle} folder Pasta com permissão de leitura e escrita.
   * @param {string} version Versão originalmente oferecida no clique. */
  async function execute(action, folder, version) {
    pending = await local("backup");
    if (action === "recover") {
      if (!pending || !(await folder.isSameEntry(pending.dir)))
        throw Error("A pasta de recuperação mudou. Reabra as configurações.");
      await api.storage.local.set({ masterEnabled: false });
      writing = true;
      const failures = await I.restore(pending);
      if (failures.length)
        throw Error(
          "Ainda não foi possível recuperar " +
            failures.join(", ") +
            ". Feche arquivos em uso e tente novamente."
        );
      await save(null);
      report(100, "Arquivos restaurados. Recarregue a extensão e o jogo antes de religar o bot.");
      return;
    }
    if (pending) throw Error("Recupere a instalação anterior antes de prosseguir.");
    await I.verifyFolder(folder, current);
    await local("directory", folder);
    dir = folder;
    show();
    if (action === "bind") {
      report(0, "Pasta verificada. O navegador poderá pedir autorização novamente.");
      return;
    }
    const { riftUpdates: state } = await api.storage.local.get("riftUpdates");
    const view = U.view(state || {}, U.installed(current));
    if (!view.available || view.version !== version)
      throw Error("Atualize a lista de versões e tente novamente.");
    const bytes = await I.fetchRelease(version, state.beta, report);
    report(40, "Verificando o manifesto e descompactando em memória…");
    const files = I.unpack(bytes, current, version);
    await I.verifyFolder(folder, current);
    report(45, "Pausando a automação e preparando o backup…");
    const prefs = globalThis.RiftProfiles;
    const values = await api.storage.local.get({ ...prefs.keys, riftPendingWrite: null });
    if (values.riftPendingWrite)
      throw Error("Há uma operação pendente. Aguarde a reconciliação no jogo e tente novamente.");
    const backup = prefs.exportV2(prefs.snapshot(values));
    await api.storage.local.set({ masterEnabled: false, riftUpdateBackup: backup });

    writing = true;
    const paused = await api.storage.local.get({
      masterEnabled: false,
      riftPendingWrite: null,
      riftPrefRevision: 0
    });
    if (
      paused.masterEnabled ||
      paused.riftPendingWrite ||
      (values.riftPrefRevision ?? 0) !== paused.riftPrefRevision
    ) {
      writing = false;
      throw Error("O estado do bot mudou. Confira a fila e as preferências antes de atualizar.");
    }
    await I.apply({ dir: folder, files, version, save, report });
    writing = false;
    report(100, "Versão " + version + " verificada. Recarregando a extensão…");
    api.runtime.reload();
  }
  /** @param {string} action Ação escolhida pelo clique. O pedido de permissão antecede rede e locks. */
  async function start(action) {
    if (!ready || busy || (!compatible && action !== "recover")) return;
    const target = info.version;
    busy = true;
    show();
    try {
      const folder = await authorize(action === "bind" ? null : action === "recover" ? pending.dir : dir);
      await navigator.locks.request("rift-install", { ifAvailable: true }, async (lock) => {
        if (!lock) throw Error("Há uma instalação em andamento em outra aba.");
        await execute(action, folder, target);
      });
    } catch (e) {
      const messages = {
        AbortError: "Operação cancelada ou interrompida.",
        NotAllowedError: "Permissão negada. Autorize a gravação na pasta da extensão.",
        NotFoundError: "Pasta indisponível. Selecione novamente a pasta da extensão.",
        NoModificationAllowedError:
          "Arquivo bloqueado pelo Windows, navegador ou antivírus. Feche o arquivo em uso e tente novamente.",
        SecurityError: "O navegador bloqueou o acesso. Tente vincular a pasta ou use o ZIP manual.",
        TimeoutError: "O download excedeu o tempo de espera. Tente novamente."
      };
      report(
        0,
        (messages[e.name] || e.message || "Não foi possível concluir a atualização.") +
          (writing ? " O bot permanece pausado." : "") +
          " A extensão não foi recarregada.",
        true
      );
    } finally {
      busy = false;
      writing = false;
      show();
    }
  }
  el("bindFolder").onclick = () => start("bind");
  el("installNow").onclick = () => start("install");
  el("restoreFiles").onclick = () => start("recover");
  window.addEventListener("beforeunload", (event) => {
    if (writing) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
  globalThis.RiftInstallPanel = { show };
  /** Pré-carrega a referência antes de qualquer clique para preservar a ativação do usuário. */
  async function init() {
    if (!supported) {
      el("localInstall").hidden = true;
      report(0, "Instalação manual neste navegador. Baixe o ZIP e confira a assinatura.");
      return;
    }
    db = await open();
    [dir, pending] = await Promise.all([local("directory"), local("backup")]);
    compatible = await I.supportsSignature();
    ready = true;
    el("localInstall").hidden = !compatible && !pending;
    if (!compatible && !pending)
      report(
        0,
        "Sem suporte a Ed25519 ou sem chave de confiança. Verifique a assinatura externamente e instale o ZIP manualmente."
      );
    show();
    if (pending) report(0, "Instalação interrompida. Recupere os arquivos antes de tentar novamente.", true);
  }
  init().catch(() => report(0, "Armazenamento local indisponível. Use o ZIP manual.", true));
})();
