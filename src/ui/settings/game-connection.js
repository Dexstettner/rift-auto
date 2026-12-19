/** @fileoverview Comunicação com a aba e recuperação de conexão para leitura. */
(() => {
  const api = globalThis.browser || chrome;
  const el = (id) => document.getElementById(id);
  /** Envia uma única mensagem e limita a espera, sem repetir comandos.
   * @param {number} id Aba do jogo. @param {object} payload Dados da ação.
   * @param {number} timeout Prazo em ms. @returns {Promise<object>} Resposta da aba.
   */
  async function send(id, payload, timeout) {
    let timer;
    try {
      const response = await Promise.race([
        api.tabs.sendMessage(id, { channel: "workshop", ...payload }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error("timeout")), timeout);
        })
      ]);
      if (!response) throw Error("empty");
      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  /** @param {number} id Identificador escolhido. @returns {Promise<object>} Aba ainda no jogo. */
  async function current(id) {
    const t = await api.tabs.get(id).catch(() => null);
    if (!t?.url?.startsWith("https://riftstream.com.br/"))
      throw Error("A aba mudou ou foi fechada. Abra o jogo e atualize novamente.");
    if (t.frozen) throw Error("A aba está congelada. Abra o jogo e volte para atualizar.");
    return t;
  }

  /** Testa o receptor sem consultar a API do jogo.
   * @param {number} id Aba alvo. @param {boolean} loading Aguarda a navegação.
   * @returns {Promise<boolean>} Há um receptor pronto.
   */
  async function probe(id, loading) {
    for (const delay of loading ? Array(20).fill(500) : [0, 250, 750]) {
      if (delay)
        await new Promise((resolve) => {
          setTimeout(resolve, delay);
        });
      if (loading && (await current(id)).status !== "complete") continue;
      const reply = await send(id, { action: "ping" }, 2000).catch(() => null);
      if (!reply?.ready) continue;
      if (reply.expired) throw Error("Sessão expirada. Entre novamente no jogo.");
      if (reply.enabled === false) throw Error("Ligue o bot pelo ícone da extensão.");
      if (reply.observer) throw Error("Aba em observação. Escolha a aba principal em Debug.");
      return true;
    }
    return false;
  }

  /** @param {object} game Aba selecionada. Recupera apenas a conexão de leitura. @param {boolean} [manual] Autoriza oferecer recarga. */
  async function connect(game, manual = true) {
    const id = game.id;
    if (!game.discarded && (await probe(id, game.status === "loading"))) return;
    if (!manual) throw Error("Sem conexão. Abra a aba do jogo e clique em Atualizar.");
    const t = await current(id);
    if (t.status === "loading" && !t.discarded)
      throw Error("O jogo ainda está carregando. Aguarde e atualize novamente.");
    if (
      !t.discarded &&
      !confirm(
        "O bot não respondeu. Recarregar a aba " +
          id +
          " do RiftStream? Alterações não salvas podem ser perdidas."
      )
    )
      throw Error("Abra a aba do jogo, recarregue e clique em Atualizar.");
    await current(id);
    el("workStatus").textContent = "Reconectando ao jogo…";
    await api.tabs.reload(id);
    if (!(await probe(id, true)))
      throw Error("Sem resposta. Abra a aba do jogo, confira o login e atualize novamente.");
  }
  globalThis.RiftGameConnection = Object.freeze({ send, connect });
})();
