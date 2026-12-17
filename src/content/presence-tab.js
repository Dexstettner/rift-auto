/** @fileoverview Sincroniza somente o título e o indicador visual do favicon da página do jogo. */
(() => {
  const { state } = window.RiftStreamContentState;
  const { extract, evaluate } = window.RiftPresence;
  const runtime = (globalThis.browser || globalThis.chrome)?.runtime;
  let data = null,
    nativeTitle = "",
    written = "",
    icon = null,
    observer = null,
    timer = null;
  const titles = { online: "🟢 [ON] RiftStream", offline: "⚪ [OFF] RiftStream", afk: "⚪ [OFF] RiftStream" };
  /** @returns {object} Estado mínimo compartilhado com a página de configurações. */
  function read() {
    if (state.sessionExpired) return { status: "expired" };
    if (!state.masterEnabled) return { status: "paused" };
    if (state.switching) return { status: "switching" };
    return data || { status: "waiting" };
  }
  /** Devolve o favicon ao jogo sem sobrescrever mudanças posteriores do site. */
  function restoreIcon() {
    const old = icon;
    icon = null;
    if (old?.applied && old.link.href === old.applied) {
      old.link.type = old.type;
      old.link.href = old.original;
    }
  }
  /** Repinta o ponto sobre o PNG que o próprio jogo já gerou em memória.
   * @param {boolean} online Indica atividade dentro do prazo de AFK. */
  function paint(online) {
    const link = document.querySelector('link[rel="icon"]');
    if (icon && icon.link === link && icon.online === online && link.href === (icon.applied || icon.original))
      return;
    restoreIcon();
    if (!link || !link.href.startsWith("data:image/png")) return;
    const job = (icon = { link, original: link.href, type: link.type, online });
    const img = new Image();
    img.onload = () => {
      if (icon !== job || link.href !== job.original) return;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 64;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, 64, 64);
      for (const [radius, color] of [
        [14, "#0b0918"],
        [10, online ? "#3ddc6a" : "#8a8aa0"]
      ]) {
        ctx.beginPath();
        ctx.arc(48, 48, radius, 0, 2 * Math.PI);
        ctx.fillStyle = color;
        ctx.fill();
      }
      job.applied = canvas.toDataURL("image/png");
      link.href = job.applied;
    };
    img.src = link.href;
  }
  /** Interrompe o monitoramento e restaura os últimos valores nativos conhecidos. */
  function release() {
    observer?.disconnect();
    observer = null;
    clearTimeout(timer);
    if (written && document.title === written) document.title = nativeTitle;
    written = "";
    nativeTitle = "";
    restoreIcon();
  }
  /** Reavalia pelo relógio absoluto, inclusive após suspensão de temporizadores. */
  function render() {
    clearTimeout(timer);
    const { status, remaining } = evaluate(read());
    const title = titles[status];
    if (!title || !runtime?.id) {
      release();
      return;
    }
    if (!observer && document.head) {
      observer = new MutationObserver(render);
      observer.observe(document.head, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["href"]
      });
    }
    timer = setTimeout(render, Math.min(15000, (remaining ?? 15000) + 1));
    const current = document.title;
    if (current !== written) nativeTitle = current;
    if (!Object.values(titles).includes(current)) {
      written = "";
      restoreIcon();
      if (current === "RiftStream" && !document.querySelector('link[rel="icon"]')?.href.startsWith("data:"))
        reset();
      return;
    }
    written = title;
    if (current !== title) document.title = title;
    paint(status === "online");
  }
  /** @param {object} snapshot Resposta aceita da época atual. @param {number} syncedAt Instante de recepção. */
  function update(snapshot, syncedAt) {
    if (!Object.hasOwn(snapshot, "currentChannel") && !Object.hasOwn(snapshot, "lastActiveAt")) return;
    data = extract(snapshot, syncedAt);
    render();
  }
  /** Descarta a presença anterior em troca de personagem, pausa ou sessão expirada. */
  function reset() {
    data = null;
    release();
  }
  runtime?.onMessage.addListener((msg, sender, reply) => {
    if (sender.id === runtime.id && msg?.channel === "rift-presence") reply(read());
  });
  window.addEventListener("pagehide", reset);
  window.addEventListener("pageshow", render);
  document.addEventListener("visibilitychange", render);
  window.RiftPresenceTab = { update, reset };
})();
