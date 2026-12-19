/** @fileoverview Critérios comuns à previsão da arena e à escolha antes do combate. */
(() => {
  const key = (value) =>
    String(value ?? "")
      .normalize("NFKC")
      .trim()
      .toLowerCase();
  const usable = (r) => r && [r.level, r.winGain, r.loseLoss].every(Number.isFinite);
  const diff = (a, b) => (Number.isFinite(a) && Number.isFinite(b) ? a - b : null);
  /** @param {object[]} rows Histórico do mais recente ao mais antigo.
   * @param {string} field Nome ou classe do adversário. @returns {object[]} Totais por grupo. */
  function totals(rows, field) {
    const groups = new Map();
    for (const row of rows) {
      const name = row[field] || "—",
        id = key(name);
      if (!groups.has(id)) groups.set(id, { name, wins: 0, losses: 0 });
      groups.get(id)[row.won ? "wins" : "losses"]++;
    }
    return [...groups.values()].sort((a, b) => b.wins + b.losses - a.wins - a.losses);
  }
  /** @param {object} r Adversário. @param {object} player Medidas disponíveis do jogador.
   * @param {object[]} history Histórico local ordenado. @returns {object} Índice comparativo, não probabilístico. */
  function assess(r, player = {}, history = []) {
    const recent = history
      .filter((h) => h.mine && r.name && key(h.name) === key(r.name) && (!h.cls || !r.cls || h.cls === r.cls))
      .slice(0, 5);
    const wins = recent.filter((h) => h.won).length;
    const level = diff(r.level, player.level),
      power = diff(r.power, player.power),
      honor = diff(r.honor, player.honor);
    const relative = (delta, base) =>
      delta === null ? 0 : Math.max(-1, Math.min(1, delta / Math.max(1, Math.abs(base))));
    const risk =
      relative(level, player.level) +
      relative(power, player.power) +
      relative(honor, player.honor) / 2 +
      (recent.length - 2 * wins) / (recent.length + 2);
    const score = r.winGain - r.loseLoss - risk * (Math.abs(r.winGain) + Math.abs(r.loseLoss));
    return {
      level,
      power,
      honor,
      wins,
      count: recent.length,
      score,
      risk:
        !recent.length && level === null && power === null && honor === null
          ? "Sem dados"
          : risk > 0.2
            ? "Alto"
            : risk < -0.2
              ? "Baixo"
              : "Moderado"
    };
  }
  /** @param {object[]} rows Lista pública ou interna. @param {object} config Preferências da sessão.
   * @returns {object|undefined} Primeiro adversário após exclusões e preferência de classe. */
  function choose(rows, { order, classes = [], excluded = [] }) {
    const blocked = new Set(excluded.map(key));
    const candidates = rows.filter(
      (r) =>
        usable(r) && r.eligible !== false && (!blocked.size || (key(r.name) && !blocked.has(key(r.name))))
    );
    const preferred = candidates.filter((r) => classes.includes(r.cls));
    return (preferred.length ? preferred : candidates).sort(
      (a, b) =>
        (order === "adaptive"
          ? (b.analysis ?? assess(b)).score - (a.analysis ?? assess(a)).score
          : a[order] - b[order]) ||
        a.level - b.level ||
        b.winGain - a.winGain
    )[0];
  }
  window.RiftDuelPolicy = { assess, choose, totals };
})();
