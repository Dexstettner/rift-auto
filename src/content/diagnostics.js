/** @fileoverview Diagnóstico transitório da aba. Nunca guarda corpos, nomes, URLs ou IDs do jogo. */
import { rules } from "../shared/modules/policy.js";
(() => {
  const C = window.RiftStreamConstants,
    H = window.RiftStreamHelpersCore;
  const calls = [],
    holds = new Map(),
    alerts = [];
  const slots = [...C.EQUIPMENT_SLOTS, "cosmetic"];
  let serial = 0,
    issues = [],
    unsafe = new Set();
  const code = (type) => type.replace(/^RIFTSTREAM_/, "");
  const amount = (n) => (Number.isFinite(n) ? n : null);
  const validTier = (r) => Number.isInteger(r) && Object.hasOwn(C.RARITY_LABELS, r);
  const unit = (n) => Number.isFinite(n) && n >= 0 && n <= 1;
  /** @param {object} ch Fotografia validada. Isola somente peças incompatíveis, sem deduzir novos tipos. */
  function scan(ch) {
    const counts = new Map(),
      ids = new Set();
    unsafe = new Set();
    for (const i of ch.items) {
      if (i?.slot === "consumable") continue;
      const reason =
        !i?.id || !i.slot || i.rarity == null
          ? "Campos de equipamento ausentes"
          : !slots.includes(i.slot)
            ? "Tipo de equipamento desconhecido"
            : !validTier(i.rarity)
              ? "Raridade desconhecida"
              : !Number.isFinite(i.itemLevel) || i.itemLevel < 0
                ? "Nível ausente ou inválido"
                : ids.has(i.id)
                  ? "Identificador de peça duplicado"
                  : null;
      if (i?.id) ids.add(i.id);
      if (reason) {
        if (i?.id) unsafe.add(i.id);
        counts.set(reason, (counts.get(reason) || 0) + 1);
      }
    }
    issues = [...counts].map(([reason, count]) => ({ reason, count }));
  }
  /** @param {string} op Comando interno. @param {object} x Metadados do plano.
   * @returns {string} Escopo do bloqueio, sem IDs ou nomes. */
  function scope(op, x) {
    const p = x.payload || {};
    if (op === "ENHANCE_EXECUTE") return op + "/" + (slots.includes(x.slot) ? x.slot : "?");
    if (op === "TRIGGER_FUSE")
      return [op, slots.includes(x.slot) ? x.slot : "?", validTier(x.rarity) ? x.rarity : "?"].join("/");
    if (op === "GEM_SUPREME_EXECUTE" || op === "LOW_EXECUTE")
      return [op, C.GEM_ORDER.includes(p.type) ? p.type : "?", amount(p.fromTier ?? p.tier)].join("/");
    if (op === "CRAFT_EXECUTE")
      return [op, slots.includes(p.slot) ? p.slot : "?", amount(p.rarity)].join("/");
    if (op === "TRIGGER_STAT_UPGRADE" && Object.hasOwn(C.DEFAULT_SETTINGS.statsEnabled || {}, x.stat))
      return op + "/" + x.stat;
    return op;
  }
  /** @param {string} type Comando. @param {object} x Plano. @returns {boolean} Bloqueio restrito ao consumo. */
  function blocked(type, x) {
    const op = code(type),
      p = x.payload || {};
    if (holds.size) {
      const key = scope(op, x);
      for (const row of holds.values()) if (row.scope === key && !warnOnly(row)) return true;
    }
    if (!/(?:TRIGGER_FUSE|ENHANCE_EXECUTE|RECYCLE_EXECUTE)$/.test(op)) return false;
    return [
      ...(Array.isArray(p.itemIds) ? p.itemIds : []),
      ...(Array.isArray(p.donorIds) ? p.donorIds : []),
      p.targetId
    ].some((id) => unsafe.has(id));
  }
  /** @param {string} type Operação. @param {object} x Plano. @returns {object} Identificador local da fila. */
  function begin(type, x) {
    const op = code(type);
    return { id: ++serial, op, origin: x.manual ? "Painel" : "Bot", at: Date.now() };
  }
  /** @param {object} alert Alerta técnico. @returns {boolean} Apenas discrepâncias numéricas admitem aviso sem bloqueio. */
  function warnOnly(alert) {
    const options = window.RiftStreamContentState?.state?.options;
    return (
      (alert.rule === rules.chance && options?.warnOnlyChance === true) ||
      (alert.rule === rules.cost && options?.warnOnlyCost === true)
    );
  }
  /** @param {object} alert Mantém o histórico mesmo quando o bloqueio é dispensado. */
  function remember(alert) {
    alerts.unshift(alert);
    alerts.length = Math.min(20, alerts.length);
  }
  /** Converte bloqueios existentes em avisos ao mudar a preferência ou o perfil. */
  function reconcile() {
    for (const [key, row] of holds) {
      if (!warnOnly(row)) continue;
      holds.delete(key);
      remember(row);
    }
  }
  /** @param {object} request Registro local. @param {object} x Plano. @param {object} reply Resposta.
   * @returns {string} Todas as divergências da chamada, inclusive as simultâneas. */
  function inspect(request, x, reply) {
    if (!reply.ok) return "";
    const { op, id } = request,
      b = reply.body;
    const forge = op === "TRIGGER_FUSE",
      roll = op === "GEM_SUPREME_EXECUTE" || (forge && H.forgeTarget(x.rarity, x.slot) >= 4);
    const expected = x.cost ?? x.price,
      paid = b?.goldSpent ?? b?.spentGold;
    const key = scope(op, x),
      reasons = [];
    const add = (reason, rule = rules.contract, actual = null, wanted = null) => {
      const alert = { id, reason, scope: key, actual, wanted, rule };
      reasons.push(reason);
      if (rule === rules.notice || warnOnly(alert)) remember(alert);
      else holds.set(key + "|" + rule, alert);
    };
    if (forge && !roll && H.outcome(b) === "indeterminado") add("Resultado da forja ausente");
    else if (roll && (!unit(b?.chance) || typeof b?.success !== "boolean"))
      add("Roleta sem chance ou resultado válido");
    else if (roll && unit(x.estimatedChance) && Math.abs(x.estimatedChance - b.chance) > 0.0001)
      add("Chance diferente da prevista", rules.chance, b.chance, x.estimatedChance);
    else if (forge && !roll && (b?.success === false || (unit(b?.chance) && b.chance < 1)))
      add("Roleta inesperada");

    if (
      Number.isFinite(expected) &&
      paid != null &&
      paid !== expected &&
      !(op === "TRIGGER_STAT_UPGRADE" && x.payload?.amount !== 1)
    ) {
      if (Number.isFinite(paid) && paid >= 0) add("Custo diferente do previsto", rules.cost, paid, expected);
      else add("Custo informado inválido", rules.invalidCost);
    }
    if (
      (op === "ENHANCE_PREVIEW" && !Number.isFinite(b?.gold)) ||
      (op === "GEM_COMBINE_ALL_PREVIEW" &&
        (!Number.isFinite(b?.merges) || (b.merges > 0 && !Number.isFinite(b.cost)))) ||
      (op === "REFRESH" && !H.extractInventorySnapshot(b))
    )
      add("Campos obrigatórios ausentes", rules.notice);
    return reasons.join(" · ");
  }
  /** @param {object} row Linha de inspeção já reduzida a metadados. */
  function push(row) {
    calls.unshift(row);
    if (calls.length > 200) calls.pop();
  }
  /** @param {object} req Marcador da fila. @param {object} r Resposta. @returns {string} Categoria fixa, sem copiar a mensagem recebida. */
  function failure(req, r) {
    const error = String(r.error ?? "");
    if (/timeout/i.test(error)) return "Tempo esgotado";
    if (req.blocked) return "Bloqueio preventivo";
    if (r.outcomeUnknown) return "Resultado incerto";
    if (r.aborted) {
      if (/limite de recursos/i.test(error)) return "Limite de recursos";
      if (/obsolet/i.test(error)) return "Configuração ou estado alterado";
      return "Cancelada na fila";
    }
    if (r.ok) return "";
    if (r.status === 401) return "Sessão expirada";
    if (r.status === 429) return "Limite de requisições";
    const text = String(r.body?.message ?? "");
    if (/item não encontrado|item not found/i.test(text)) return "Item não encontrado";
    if (r.body?.errors) return "Validação recusada";
    if (/ouro insuficiente|insufficient gold/i.test(text)) return "Ouro insuficiente";
    return r.status ? "Erro HTTP" : "Sem resposta";
  }
  /** @param {object} req Marcador da fila. @param {object} x Plano. @param {object} r Resultado correlacionado. */
  function finish(req, x, r) {
    const status = amount(r.status) ?? 0;
    const reason = inspect(req, x, r) || failure(req, r);
    push({
      ...req,
      status,
      ms: Math.max(0, Date.now() - (req.started ?? req.at)),
      reason,
      loss: r.ok && r.body?.success === false,
      high: req.op === "TRIGGER_FUSE" && H.forgeTarget(x.rarity, x.slot) >= 4,
      prism: req.op === "GEM_SUPREME_EXECUTE" && x.payload?.fromTier === 5
    });
  }
  /** @param {object} event Amostra nativa ou consulta periódica sem passagem pela fila. */
  function sample(event) {
    if (!event || !(event.source === "game" || ["POLL_CHARACTER", "POLL_MISSIONS"].includes(event.op)))
      return;
    const status = amount(event.status) ?? 0;
    push({
      id: ++serial,
      op: typeof event.op === "string" && /^[A-Z_]{1,45}$/.test(event.op) ? event.op : "OTHER",
      origin: event.source === "game" ? "Jogo" : "Consulta",
      at: Date.now(),
      ms: amount(event.ms),
      status,
      reason: status >= 200 && status < 400 ? "" : status ? "Erro HTTP" : "Sem resposta",
      loss: event.lost === true
    });
  }
  /** Limpa informações da sessão anterior. */
  function reset() {
    holds.clear();
    alerts.length = calls.length = 0;
    unsafe.clear();
    issues = [];
  }
  window.RiftDiagnostics = {
    scan,
    incomplete: () => {
      issues = [{ reason: "Inventário sem ouro ou lista válida", count: 0 }];
    },
    begin,
    finish,
    blocked,
    sample,
    reset,
    unsafe: (id) => unsafe.has(id),
    reconcile,
    release: (id, rule) => {
      for (const [key, row] of holds) if (row.id === id && (!rule || row.rule === rule)) holds.delete(key);
    },
    report: () => {
      reconcile();
      return { calls: calls.slice(), issues, alerts: alerts.slice(), holds: [...holds.values()].reverse() };
    }
  };
})();
