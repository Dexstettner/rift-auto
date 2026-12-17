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

  window.RiftStreamStorage = Object.freeze({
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
