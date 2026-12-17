/** @fileoverview Cálculo local de presença compartilhado entre a aba do jogo e as configurações. */
(() => {
  const staleAfter = 120000;
  /** @param {object} snapshot Personagem aceito pela fila.
   * @param {number} syncedAt Instante da leitura em ms.
   * @returns {object} Apenas dados de presença, sem inventário, credenciais ou identificadores. */
  function extract(snapshot, syncedAt) {
    const minutes = snapshot.afkMinutes ?? 30;
    const at = typeof snapshot.lastActiveAt === "string" ? Date.parse(snapshot.lastActiveAt) : NaN;
    const channel = snapshot.currentChannel;
    return {
      syncedAt,
      activeAt: Number.isFinite(at) && at <= syncedAt + 60000 ? at : null,
      minutes: Number.isFinite(minutes) && minutes > 0 && Number.isFinite(minutes * 60000) ? minutes : null,
      channel: channel === null ? false : channel && typeof channel === "object" ? true : null,
      name: typeof channel?.displayName === "string" ? channel.displayName.slice(0, 80) : ""
    };
  }
  /** @param {object|null} data Dados locais mais recentes.
   * @param {number} now Hora local. @returns {object} Estado e tempo até o AFK, em ms. */
  function evaluate(data, now = Date.now()) {
    if (!data || data.status) return { status: data?.status || "waiting" };
    if (now - data.syncedAt >= staleAfter || now < data.syncedAt) return { status: "stale" };
    if (data.channel === false) return { status: "offline" };
    if (!data.channel || data.activeAt == null || data.minutes == null) return { status: "unknown" };
    const left = data.activeAt + data.minutes * 60000 - now;
    return { status: left < 0 ? "afk" : "online", remaining: Math.max(0, left) };
  }
  window.RiftPresence = { extract, evaluate };
})();
