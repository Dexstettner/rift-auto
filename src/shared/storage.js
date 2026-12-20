/** @fileoverview Acesso local compartilhado por configurações e scripts do jogo. */
(() => {
  const api = globalThis.browser?.storage?.local ? browser : globalThis.chrome;

  /**
   * Aceita callbacks do Chrome e promessas de WebExtensions. A primeira conclusão prevalece.
   * @param {"get"|"set"} method Operação local.
   * @param {object} data Preferências ou valores padrão.
   * @returns {Promise<unknown>} Resultado da operação.
   */
  function invoke(method, data) {
    return new Promise((resolve, reject) => {
      const area = api?.storage?.local;
      if (!area) throw Error("Armazenamento local indisponível.");
      if (api === globalThis.browser) {
        resolve(area[method](data));
        return;
      }
      const pending = area[method](data, (result) => {
        const error = api.runtime?.lastError;
        if (error) reject(Error(error.message));
        else resolve(result);
      });
      if (pending?.then) pending.then(resolve, reject);
    });
  }

  const conflict = () =>
    Object.assign(
      Error("Preferências alteradas em outra janela ou perfil. Confira o valor atual e tente novamente."),
      { conflict: true }
    );
  /** @param {object} patch Alterações da mesma leitura. @param {number} revision Revisão observada. */
  async function commit(patch, revision) {
    const result = await api.runtime.sendMessage({ channel: "rift-preferences", patch, revision });
    if (result?.temporary)
      throw Object.assign(
        Error(
          "Pause o bot e aguarde a fila. Se houver perfil temporário, encerre a sessão em Perfis e backup antes de editar."
        ),
        { locked: true }
      );
    if (result?.locked)
      throw Object.assign(Error("Perfil protegido. Desproteja em Perfis e backup antes de editar."), {
        locked: true
      });
    if (result?.conflict) throw conflict();
    if (!result?.ok) throw Error("Não foi possível confirmar a gravação local.");
  }
  /** Mescla edições independentes. Nunca repete uma escrita de resultado incerto.
   * @param {string} key Grupo. @param {string|null} member Campo ou chave inteira.
   * @param {unknown} value Proposta. @param {unknown} expected Valor exibido.
   * @param {unknown} initial Padrão do grupo. @param {string} active Perfil de origem. */
  async function edit(key, member, value, expected, initial, active) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const data = await invoke("get", { [key]: initial, riftProfiles: null, riftPrefRevision: 0 });
      const current = member ? { ...initial, ...data[key] } : data[key];
      const actual = member ? current[member] : current;
      if ((data.riftProfiles?.active || "") !== active) throw conflict();
      if (JSON.stringify(actual) === JSON.stringify(value)) return;
      if (JSON.stringify(actual) !== JSON.stringify(expected)) throw conflict();
      try {
        await commit({ [key]: member ? { ...current, [member]: value } : value }, data.riftPrefRevision);
        return;
      } catch (error) {
        if (!error.conflict) throw error;
      }
    }
    throw conflict();
  }
  /** @param {Error} error Falha que exige revisão do usuário. */
  function report(error) {
    window.alert(
      error.conflict || error.locked
        ? error.message
        : "Falha ao salvar. Verifique as configurações antes de continuar."
    );
  }
  window.RiftStreamStorage = Object.freeze({
    commit,
    edit,
    report,
    /** @param {object} defaults Preferências padrão. @returns {Promise<object>} Valores locais. */
    async get(defaults) {
      return (await invoke("get", defaults)) ?? defaults;
    },
    /** @param {object} patch Apenas as chaves alteradas. @returns {Promise<void>} */
    async set(patch) {
      await invoke("set", patch);
    },
    /** @param {Function} listener Recebe exclusivamente mudanças na área local. */
    onChanged(listener) {
      api?.storage?.onChanged?.addListener((changes, area) => {
        if (area === "local") listener(changes);
      });
    }
  });
})();
