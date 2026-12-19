import { routes, reasons, rolls, DAY } from "./history-schema.js";
/** @param {object} input Dados da chamada. @param {number} now Hora local em ms.
 * @returns {object|null} Registro estrito, sem URLs livres, corpos, tokens ou IDs de conta. */
function normalize(input, now = Date.now()) {
  if (
    !input ||
    typeof input.op !== "string" ||
    !input.op.trim() ||
    !Number.isInteger(input.status) ||
    input.status < 0 ||
    input.status > 599 ||
    !Number.isFinite(input.ms) ||
    input.ms < 0
  )
    return null;
  const status = input.status;
  const op = input.op === "TRIGGER_FUSE" || Object.hasOwn(routes, input.op) ? input.op : "OTHER";
  let result = "ok",
    reason = "";
  if (status < 200 || status >= 300 || input.unknown === true) {
    result = "error";
    const code = ["missing", "gold", "validation", "timeout"].includes(input.reason) ? input.reason : "";
    reason =
      reasons[code] ||
      reasons[status] ||
      (status === 0
        ? reasons.network
        : status >= 500
          ? "Erro do servidor"
          : input.unknown === true
            ? reasons.unknown
            : "Erro HTTP");
  } else if (rolls(op) && input.lost === true)
    result = input.kept === true && op === "HIGH_FORGE" ? "kept" : "loss";
  const row = { at: now, op, status, ms: Math.round(input.ms), result, reason };
  if (["game", "bot"].includes(input.source)) row.source = input.source;
  if (
    (input.sample === "native" && row.source === "game") ||
    (input.sample === "cache" && row.source === "bot")
  )
    row.sample = input.sample;
  if ((row.source || op === "POLL_CHARACTER") && ["hidden", "focused", "blurred"].includes(input.visibility))
    row.visibility = input.visibility;
  if (rolls(op) && result !== "error") {
    if (
      Number.isFinite(input.chance) &&
      input.chance >= 0 &&
      (input.chance < 1 || (op === "UNSOCKET_ROLL" && input.chance === 1))
    )
      row.chance = input.chance;
    if (op === "HIGH_FORGE" && (input.shield === true || result === "kept")) row.shield = true;
    if (result === "kept" && [3, 4].includes(input.materials)) row.materials = input.materials;
  }
  if (row.source === "bot" && result !== "error" && !row.sample && routes[op]?.[2] === "write") {
    for (const k of ["confirmed", "estimate", "consumed", "created", "gems", "honor"]) {
      if (Number.isSafeInteger(input[k]) && input[k] >= 0 && input[k] <= 1e12) row[k] = input[k];
    }
    if (op === "DUEL_FIGHT" && typeof input.won === "boolean") row.won = input.won;
    if (["armor", "weapon", "helmet", "ring", "cosmetic"].includes(input.slot)) row.slot = input.slot;
    if (Number.isInteger(input.tier) && input.tier >= 0 && input.tier <= 8) row.tier = input.tier;
    if (
      rolls(op) &&
      ["none", "library", "luck", "normal_10", "great_20", "supreme_25"].includes(input.scroll)
    )
      row.scroll = input.scroll;
  }
  if (op === "POLL_CHARACTER") {
    for (const key of ["gapMs", "delayMs"]) {
      const value = input[key];
      if (Number.isSafeInteger(value) && value >= 0 && value <= 7 * DAY) row[key] = value;
    }
  }
  return row;
}

export { normalize };
