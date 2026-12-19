/** Reconcilia a interface do jogo com a resposta mais recente. @param {object} deps Dependências locais. @returns {object} Operações deste módulo. */
export function createViewSync({ isFresh, logDebug, session }) {
  // O jogo publica setCharacter no contexto da conta. Nunca escrevemos em nós do React.
  let lastView = null,
    viewSequence = 0;
  /** @returns {object|null} Árvore montada no contêiner oficial da página, se disponível. */
  function gameRoot() {
    const root = document.getElementById?.("root");
    if (!root) return null;
    const key = Object.keys(root).find((k) => k.startsWith("__reactContainer$"));
    return key ? root[key]?.stateNode?.current : null;
  }
  /** @param {object} root Raiz da renderização atual.
   * @param {number} limit Quantidade máxima de nós examinados. @returns {Generator} Nós em largura. */
  function* mounted(root, limit) {
    const queue = [root];
    for (let i = 0; i < queue.length && i < limit; i++) {
      const node = queue[i];
      yield node;
      for (let child = node.child; child && queue.length < limit; child = child.sibling) queue.push(child);
    }
  }
  /** @param {object} root Raiz atual. @returns {object|null} Contexto usado pela própria tela de personagem. */
  function characterView(root) {
    for (const node of mounted(root, 80)) {
      const value = node.memoizedProps?.value;
      if (
        value?.me?.character &&
        typeof value.setCharacter === "function" &&
        typeof value.refresh === "function"
      )
        return value;
    }
    return null;
  }
  /** @param {object} old Personagem atualmente exibido. @param {object} next Resposta da API.
   * @returns {boolean} Somente a mesma identidade com inventário e saldo completos. */
  function compatible(old, next) {
    if (
      !old ||
      !next ||
      !next.cls ||
      next.cls !== old.cls ||
      !Number.isFinite(next.gold) ||
      !Array.isArray(next.items)
    )
      return false;
    for (const key of ["id", "characterId", "userId"])
      if (old[key] != null && old[key] !== next[key]) return false;
    return ["level", "stats", "statLevels", "gems", "power", "statCosts"].every(
      (k) => old[k] == null || next[k] != null
    );
  }
  /** @param {object} root Árvore em uso. @param {object} data Estado confirmado.
   * @param {Function} matches Reconhece o formato exclusivo da tela auxiliar.
   * Só usa um setter se existir um único estado compatível, sem alterações pendentes. */
  function panelState(root, data, matches) {
    if (!matches(data)) return;
    let setter;
    for (const node of mounted(root, 3000)) {
      if (typeof node.type !== "function") continue;
      let hook = node.memoizedState;
      for (let i = 0; hook && i < 120; i++, hook = hook.next) {
        if (!matches(hook.memoizedState) || typeof hook.queue?.dispatch !== "function") continue;
        if (setter || hook.queue.pending || hook.queue.lastRenderedState !== hook.memoizedState) return;
        setter = hook.queue.dispatch;
      }
    }
    setter?.(data);
  }
  /** @param {object} req Requisição concluída. @param {object} body Resposta do servidor.
   * @param {object} payload Dados da ação. A interface não interfere no sucesso do POST. */
  function syncView(req, body, payload) {
    try {
      if (
        !body ||
        body.errors ||
        /item não encontrado|item not found/i.test(String(body.message ?? "")) ||
        !isFresh(req) ||
        req.seq < viewSequence ||
        (!req.isCharacter && !req.mutating)
      )
        return;
      const root = gameRoot();
      if (!root) return;
      const view = characterView(root);
      if (!view) return;
      const current = view.me.character,
        next = body.character ?? body;
      if (next.cls && next.cls !== current.cls) return;
      if (compatible(current, next)) {
        viewSequence = req.seq;
        view.setCharacter(next);
        lastView = { req, next };
      }
      if (req.isClaim && body.missions) {
        const update = (rows) =>
          rows.map((r) =>
            r.period === payload.period && r.slot === payload.slot ? { ...r, done: true, claimed: true } : r
          );
        const matches = (m) =>
          Array.isArray(m?.daily) &&
          Array.isArray(m.weekly) &&
          m.dailyResetsAt != null &&
          m.weeklyResetsAt != null;
        const m = body.missions;
        if (matches(m)) panelState(root, { ...m, daily: update(m.daily), weekly: update(m.weekly) }, matches);
      }
      if (req.alchemy && body.state && compatible(current, next))
        panelState(
          root,
          body.state,
          (a) =>
            Array.isArray(a?.fragments) &&
            Number.isFinite(a.level) &&
            Number.isFinite(a.fragNeed) &&
            typeof a.enabled === "boolean"
        );
    } catch {
      logDebug("Sincronização visual indisponível nesta versão do jogo.");
    }
  }
  /** @param {object} req Leitura iniciada pelo jogo. @param {object} body Retorno da leitura.
   * Se o jogo renderizou um GET antigo depois do POST, restaura somente a última resposta vigente. */
  function trackNativeView(req, body) {
    if (!req.isCharacter || !body) return;
    if (isFresh(req) && req.seq >= viewSequence) {
      viewSequence = req.seq;
      lastView = null;
      return;
    }
    const confirmed = lastView;
    if (!confirmed || req.epoch !== session.epoch || !isFresh(confirmed.req)) return;
    setTimeout(() => {
      try {
        if (confirmed !== lastView || !isFresh(confirmed.req)) return;
        const root = gameRoot(),
          view = root && characterView(root),
          current = view?.me?.character;
        if (compatible(current, confirmed.next) && JSON.stringify(current) === JSON.stringify(body))
          view.setCharacter(confirmed.next);
      } catch {
        logDebug("Leitura antiga da página ignorada.");
      }
    }, 60);
  }

  return {
    syncView,
    trackNativeView,
    clear() {
      lastView = null;
    }
  };
}
