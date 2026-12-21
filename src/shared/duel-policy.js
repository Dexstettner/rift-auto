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
      recentLoss: recent.some((h) => h.won === false && h.at <= Date.now() && Date.now() - h.at < 1800000),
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
   * @returns {object[]} Candidatos após exclusões, preferência de classe e limites de honra. */
  function ranked(rows, { order, classes = [], excluded = [], options = {}, honor, mission }) {
    const blocked = new Set(excluded.map(key));
    const candidates = rows.filter(
      (r) =>
        usable(r) && r.eligible !== false && (!blocked.size || (key(r.name) && !blocked.has(key(r.name))))
    );
    const preferred = candidates.filter((r) => classes.includes(r.cls));
    const group = preferred.length ? preferred : candidates;
    const safe = group.filter((r) => allowed(r, options, honor));
    const history = (r) =>
      options.duelHistory && r.analysis?.count
        ? (r.analysis.wins * 2 - r.analysis.count) / (r.analysis.count + 2)
        : 0;
    const priority = (r) =>
      !options.duelMissions
        ? 0
        : mission === "higher"
          ? Number(r.honor > honor)
          : mission === "win"
            ? { Baixo: 3, Moderado: 2, Alto: 1 }[r.analysis?.risk] || 0
            : mission === "play"
              ? -r.loseLoss
              : 0;
    return safe.sort(
      (a, b) =>
        priority(b) - priority(a) ||
        history(b) - history(a) ||
        (order === "adaptive"
          ? (b.analysis ?? assess(b)).score - (a.analysis ?? assess(a)).score
          : a[order] - b[order]) ||
        a.level - b.level ||
        b.winGain - a.winGain
    );
  }
  const ranks = [
    [2500, "Mestre"],
    [1800, "Diamante"],
    [1300, "Platina"],
    [900, "Ouro"],
    [600, "Prata"],
    [0, "Bronze"]
  ];
  /** @param {number} honor Honra confirmada. @returns {object|null} Patente e próximo limiar. */
  function rank(honor) {
    if (!Number.isFinite(honor) || honor < 0) return null;
    const i = ranks.findIndex(([min]) => honor >= min);
    return { name: ranks[i][1], min: ranks[i][0], next: ranks[i - 1]?.[0] ?? null };
  }
  /** @param {object} r Oponente. @param {object} o Limites. @param {number} honor Honra atual. @returns {boolean} Respeita perda, ganho e patente. */
  function allowed(r, o, honor) {
    return (
      usable(r) &&
      r.winGain >= 0 &&
      (!o.duelAvoid || !r.analysis?.recentLoss) &&
      r.loseLoss >= 0 &&
      (!o.duelGain || r.winGain >= o.duelGain) &&
      (!o.duelLoss || r.loseLoss <= o.duelLoss) &&
      (!o.duelRank || (rank(honor) != null && Math.max(0, honor - r.loseLoss) >= rank(honor).min))
    );
  }
  /** @param {object[]} rows Oponentes. @param {object} config Preferências. @returns {object|undefined} Primeiro candidato elegível. */
  function choose(rows, config) {
    return ranked(rows, config)[0];
  }
  /** @param {object[]} rows Missões pendentes. @returns {string} Heurística limitada a títulos conhecidos. */
  function objective(rows) {
    const titles = rows
      .filter((m) => m && !m.done && !m.claimed)
      .map((m) => key(m.title))
      .filter((t) => /duelo|duelar/.test(t));
    if (titles.some((t) => /mais honra|honra (maior|superior)/.test(t))) return "higher";
    if (titles.some((t) => /ven[cç]|ganhe|vitória/.test(t))) return "win";
    return titles.length ? "play" : "";
  }
  window.RiftDuelPolicy = { assess, choose, totals, ranked, rank, objective, allowed };
})();
