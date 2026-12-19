/** @fileoverview Diagnóstico transitório da aba. Nunca guarda corpos, nomes, URLs ou IDs do jogo. */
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
    if (holds.has(scope(op, x))) return true;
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
  /** @param {object} request Registro local. @param {object} x Plano. @param {object} reply Resposta. @returns {string} Alerta de contrato, se houver. */
  function inspect(request, x, reply) {
    const { op, id } = request,
      b = reply.body;
    if (!reply.ok) return "";
    const forge = op === "TRIGGER_FUSE",
      roll = op === "GEM_SUPREME_EXECUTE" || (forge && H.forgeTarget(x.rarity, x.slot) >= 4);
    const expected = x.cost ?? x.price,
      paid = b?.goldSpent ?? b?.spentGold;
    let reason = "",
      actual = null,
      wanted = null;
    if (forge && !roll && H.outcome(b) === "indeterminado") reason = "Resultado da forja ausente";
    else if (roll && (!unit(b?.chance) || typeof b?.success !== "boolean"))
      reason = "Roleta sem chance ou resultado válido";
    else if (roll && unit(x.estimatedChance) && Math.abs(x.estimatedChance - b.chance) > 0.0001) {
      reason = "Chance diferente da prevista";
      actual = b.chance;
      wanted = x.estimatedChance;
    } else if (forge && !roll && (b?.success === false || (unit(b?.chance) && b.chance < 1)))
      reason = "Roleta inesperada";
    else if (
      Number.isFinite(expected) &&
      paid != null &&
      paid !== expected &&
      !(op === "TRIGGER_STAT_UPGRADE" && x.payload?.amount !== 1)
    ) {
      reason = "Custo diferente do previsto";
      actual = amount(paid);
      wanted = expected;
    } else if (
      (op === "ENHANCE_PREVIEW" && !Number.isFinite(b?.gold)) ||
      (op === "GEM_COMBINE_ALL_PREVIEW" &&
        (!Number.isFinite(b?.merges) || (b.merges > 0 && !Number.isFinite(b.cost)))) ||
      (op === "REFRESH" && !H.extractInventorySnapshot(b))
    )
      reason = "Campos obrigatórios ausentes";
    if (!reason) return "";
    const key = scope(op, x),
      alert = { id, reason, scope: key, actual, wanted };
    if (roll || forge || reason === "Custo diferente do previsto") holds.set(key, alert);
    else {
      alerts.unshift(alert);
      alerts.length = Math.min(20, alerts.length);
    }
    return reason;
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
    release: (id) => {
      for (const [key, row] of holds) if (row.id === id) holds.delete(key);
    },
    report: () => ({ calls: calls.slice(), issues, alerts: alerts.slice(), holds: [...holds.values()] })
  };
})();
