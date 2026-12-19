/** @fileoverview Histórico local de chamadas do Rift Auto, compartilhado pelas abas do perfil. */
(() => {
  const DAY = 86400000;
  const windows = {
    1: { step: 300000, count: 12, unit: "5 min", label: "1 h" },
    6: { step: 900000, count: 24, unit: "15 min", label: "6 h" },
    24: { step: 3600000, count: 24, unit: "1 h", label: "24 h" },
    168: { step: 21600000, count: 28, unit: "6 h", label: "7 dias" }
  };
  /** @param {string} op Código da operação. @returns {boolean} Usa roleta no hook do jogo. */
  const rolls = (op) =>
    ["HIGH_FORGE", "TRIGGER_FUSE", "GEM_SUPREME_EXECUTE", "PRISMATIC", "UNSOCKET_ROLL"].includes(op);
  const routes = globalThis.RiftRoutes.history;
  const reasons = {
    missing: "Item não encontrado",
    gold: "Ouro insuficiente",
    validation: "Dados rejeitados pela API",
    timeout: "Tempo limite excedido",
    network: "Falha de conexão",
    unknown: "Resposta sem resultado reconhecível",
    400: "Requisição inválida",
    401: "Sessão expirada",
    403: "Acesso negado",
    404: "Recurso não encontrado",
    409: "Conflito de estado",
    422: "Operação rejeitada",
    429: "Limite de chamadas atingido"
  };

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
    if (
      (row.source || op === "POLL_CHARACTER") &&
      ["hidden", "focused", "blurred"].includes(input.visibility)
    )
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

  /** @param {object[]} rows Chamadas em ordem crescente. @param {string} filter Categoria ou operação.
   * @param {number} limit Quantidade máxima, zero para todas. @param {number} now Horário de referência.
   * @param {number} hours Janela em horas.
   * @returns {object} Gráficos da amostra e eventos do período inteiro em ordem decrescente. */
  function summarize(rows, filter = "all", limit = 100, now = Date.now(), hours = 24) {
    const { step, count } = windows[hours];
    const events = [],
      groups = new Map();
    const counts = { ok: 0, error: 0, loss: 0 },
      totals = { ok: 0, error: 0, loss: 0 };
    const buckets = Array.from({ length: count }, () => ({ ok: 0, error: 0, loss: 0 }));
    const max = Math.max(0, Math.trunc(limit)) || Infinity;
    const cutoff = now - step * count;
    const timing = { intervals: 0, sum: 0, longest: 0, measured: 0, late: 0, worst: 0 };
    let total = 0,
      duration = 0,
      eligible = rolls(filter);
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      if (row.sample || row.at <= cutoff || row.at > now) continue;
      const legacy = row.op === "TRIGGER_FUSE";
      const op = Object.hasOwn(routes, row.op) ? row.op : "OTHER";
      if (filter !== "all" && filter !== op && filter !== (legacy ? "write" : routes[op][2])) continue;
      events.push(row.op === op ? row : { ...row, op, legacyForge: legacy });
      const result = row.result;
      totals[result] = (totals[result] || 0) + 1;
      const roll = rolls(op) || result === "loss";
      eligible ||= roll;
      if (total >= max) continue;
      total++;
      duration += row.ms;
      counts[result] = (counts[result] || 0) + 1;
      let group = groups.get(op);
      if (!group) {
        group = { ok: 0, error: 0, loss: 0 };
        groups.set(op, group);
      }
      group[result] = (group[result] || 0) + 1;
      const bucket = buckets[count - 1 - Math.floor((now - row.at) / step)];
      bucket[result] = (bucket[result] || 0) + 1;
      if (roll) bucket.roll = true;
      if (op === "POLL_CHARACTER") {
        timing.ageMs ??= now - row.at;
        if (Number.isFinite(row.gapMs)) {
          timing.intervals++;
          timing.sum += row.gapMs;
          timing.longest = Math.max(timing.longest, row.gapMs);
        }
        if (Number.isFinite(row.delayMs)) {
          timing.measured++;
          if (row.delayMs >= 5000) timing.late++;
          timing.worst = Math.max(timing.worst, row.delayMs);
        }
      }
    }
    return {
      counts,
      groups,
      buckets,
      matched: events.length,
      last: events[0]?.at,
      total,
      events,
      totals,
      eligible,
      duration,
      timing
    };
  }

  /** Lê apenas o sufixo novo de uma janela. Uma inclusão atrasada,
   * limpeza ou troca de período exige reconstruir o conjunto.
   * @param {IDBObjectStore} store Eventos e metadados na mesma transação.
   * @param {object} cache Estado privado desta leitura do painel.
   * @param {number} cutoff Limite inferior exclusivo.
   * @param {number} hours Janela selecionada.
   * @returns {Function} Obtém os dados após a confirmação da leitura.
   */
  function readPanel(store, cache, cutoff, hours) {
    const marker = store.get("last-clear");
    let read,
      base = [],
      meta;
    marker.onsuccess = () => {
      meta = marker.result ?? {};
      const reuse =
        cache.hours === hours &&
        cache.cutoff <= cutoff &&
        cache.generation === meta.generation &&
        cache.clearedAt === meta.clearedAt;
      if (reuse) {
        base = cache.rows;
        let i = 0;
        while (i < base.length && base[i].at <= cutoff) i++;
        if (i) base = base.slice(i);
        if (cache.latest === meta.latest) return;
        if (base.length && base.at(-1).at !== cache.latest) base = [];
      }
      const after = Math.max(cutoff, base.at(-1)?.at ?? cutoff);
      read = store.index("at").getAll(IDBKeyRange.lowerBound(after, true));
    };
    return () => {
      const rows = read ? (base.length ? base.concat(read.result) : read.result) : base;
      Object.assign(cache, {
        rows,
        cutoff,
        hours,
        latest: meta.latest,
        generation: meta.generation,
        clearedAt: meta.clearedAt,
        duplicates: meta.duplicates ?? 0
      });
      return rows;
    };
  }

  /** Grava somente a primeira entrega de uma chave e contabiliza reenvios.
   * @param {IDBObjectStore} store Armazenamento transacional.
   * @param {object} row Evento normalizado.
   * @param {string} [key] Identificador estável da entrega.
   */
  function append(store, row, key) {
    const marker = store.get("last-clear");
    marker.onsuccess = () => {
      const meta = marker.result ?? {};
      if (row.at <= meta.clearedAt) return;
      const commit = (duplicate) => {
        if (duplicate) meta.duplicates = (meta.duplicates ?? 0) + 1;
        else {
          if (key) store.put(row, key);
          else store.add(row);
          // A primeira escrita também invalida o cache herdado da 3.6.8.
          if (meta.latest === undefined || row.at <= meta.latest)
            meta.generation = (meta.generation ?? 0) + 1;
          meta.latest = Math.max(meta.latest ?? 0, row.at);
        }
        store.put(meta, "last-clear");
      };
      if (!key) return commit(false);
      const previous = store.get(key);
      previous.onsuccess = () => commit(previous.result !== undefined);
    };
  }

  let connection;
  /** @returns {Promise<IDBDatabase>} Banco privado da origem da extensão. */
  function open() {
    if (!connection)
      connection = new Promise((resolve, reject) => {
        const req = indexedDB.open("rift-auto-history", 1);
        req.onupgradeneeded = () =>
          req.result.createObjectStore("calls", { autoIncrement: true }).createIndex("at", "at");
        req.onsuccess = () => {
          const db = req.result;
          db.onclose = () => {
            connection = null;
          };
          db.onversionchange = () => {
            db.close();
            connection = null;
          };
          resolve(db);
        };
        req.onerror = () => {
          connection = null;
          reject(req.error);
        };
      });
    return connection;
  }
  /** @param {string} action Operação local. @param {object} [row] Evento normalizado ou cache opcional da leitura.
   * @param {string} [key] Chave estável para reenvio do mesmo evento.
   * @param {number} hours Janela da consulta em horas.
   * @returns {Promise<object[]|undefined>} Leituras sempre excluem registros vencidos. */
  async function transact(action, row, key, hours = 24) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("calls", action === "read" ? "readonly" : "readwrite");
      const store = tx.objectStore("calls"),
        index = store.index("at"),
        cutoff = Date.now() - (action === "read" ? hours * 3600000 : 7 * DAY);
      let read, finish;
      if (action === "read" && row) finish = readPanel(store, row, cutoff, hours);
      else if (action === "read") read = index.getAll(IDBKeyRange.lowerBound(cutoff, true));
      else if (action === "clear") {
        // Sem o campo "at", o marcador fica fora do índice de eventos.
        store.clear();
        store.put({ clearedAt: Date.now() }, "last-clear");
      } else if (action === "append") {
        append(store, row, key);
      } else if (action === "expire") {
        const cursor = index.openCursor(IDBKeyRange.upperBound(cutoff));
        cursor.onsuccess = () => {
          if (cursor.result) {
            cursor.result.delete();
            cursor.result.continue();
          }
        };
      }
      tx.oncomplete = () => resolve(finish ? finish() : read?.result);
      tx.onabort = () => reject(tx.error || Error("Histórico indisponível"));
    });
  }
  globalThis.RiftHistory = { routes, windows, rolls, normalize, summarize, transact };
})();
