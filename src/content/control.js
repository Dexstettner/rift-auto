/** @fileoverview Limites de tentativas, observação de saldo e diagnóstico local sem dados de autenticação. */
import { losses } from "../shared/modules/forge-session.js";
import { timing, block } from "../shared/modules/policy.js";
(() => {
  const api = globalThis.browser || globalThis.chrome;
  const H = window.RiftStreamHelpersCore,
    C = window.RiftStreamConstants;
  const statuses = new Map();
  let owner,
    epoch,
    cls,
    lastGold,
    at = 0,
    lab;
  /** @param {object} snapshot Inventário validado. @param {object} state Estado da aba. */
  function observe(snapshot, state) {
    const now = Date.now();
    if (epoch !== state.characterEpoch || cls !== snapshot.cls) {
      epoch = state.characterEpoch;
      cls = snapshot.cls;
      owner = crypto.randomUUID();
      lastGold = null;
      lab = null;
      statuses.clear();
    }
    if (snapshot.gold === lastGold && now - at < timing.balance) return;
    at = now;
    lastGold = snapshot.gold;
    try {
      api.runtime
        .sendMessage({ channel: "rift-ledger", action: "balance", owner, gold: lastGold })
        .catch(() => {
          lastGold = null;
        });
    } catch {
      lastGold = null;
    }
  }
  /** @param {string} key Automação. @param {string} message Estado transitório. */
  function reason(key, message) {
    statuses.set(key, { message, at: Date.now() });
  }
  /** @param {string} type Comando. @param {object} x Dados locais. @returns {string} Grupo de execução. */
  function group(type, x) {
    if (type.includes("SUPREME")) return x.payload.fromTier === 5 ? "prism" : "supreme";
    if (type.includes("FUSE")) return "forge";
    if (type.includes("STAT_UPGRADE")) return "stats";
    if (type.includes("ENHANCE")) return "enhance";
    if (type.includes("RECYCLE")) return "recycle";
    if (type.includes("CRAFT")) return "craft";
    if (type.includes("LEVEL")) return "level";
    if (type.includes("MISSIONS")) return "missions";
    return "low";
  }
  /** @param {string} type Comando. @param {object} x Custos obtidos no planejamento. @returns {object} Recursos em risco, inclusive nas roletas. */
  function units(type, x) {
    const p = x.payload || {};
    return {
      gold: type.endsWith("RECYCLE_EXECUTE") ? 0 : (x.cost ?? x.price ?? null),
      items: p.itemIds?.length ?? p.donorIds?.length ?? 0,
      scrolls: p.scrollItemId ? 1 : 0,
      gems: type.endsWith("GEM_SUPREME_EXECUTE")
        ? 4
        : type.endsWith("LOW_EXECUTE")
          ? 3
          : type.endsWith("COMBINE_ALL_EXECUTE")
            ? (x.units ?? null)
            : 0
    };
  }
  /** @param {object} command Instrução local. @returns {Promise<object|null>} Resposta limitada no tempo. */
  async function ledger(command) {
    const reply = await sendLedger(command);
    if (command.action === "cancel" && !reply?.ok) return sendLedger(command);
    return reply;
  }
  /** @param {object} command Mensagem para a fila financeira. @returns {Promise<object|null>} Confirmação ou prazo vencido. */
  async function sendLedger(command) {
    let timer;
    try {
      const sent = api.runtime.sendMessage({ channel: "rift-ledger", ...command });
      return await Promise.race([
        sent,
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), 5000);
        })
      ]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  /** @param {string} type Comando. @param {object} x Dados da tentativa.
   * @param {object} intent Identificação e prazo. @param {boolean|null} budget Nulo para ações isentas.
   * @returns {Promise<boolean>} A reserva deve preceder o POST. */
  async function authorize(type, x, intent, budget) {
    const response = await ledger({
      action: "reserve",
      temporaryKey: window.RiftStreamContentState?.state?.temporary?.key,
      ...intent,
      budget,
      units: budget ? units(type, x) : null
    });
    if (response?.ok === true) return true;
    if (!response) void ledger({ action: "cancel", id: intent.id });
    if (response?.pending) window.RiftExecutor?.recover(response.pending);
    reason(group(type, x), response?.error || "Controle de gastos indisponível");
    return false;
  }
  /** @param {object} pending Pedido em curso. @param {object} msg Retorno da operação. */
  function result(pending, msg) {
    if (!pending.mutatingRequest || pending.extraPayload.manual) return;
    const key = group(pending.expectedType, pending.extraPayload);
    if (!msg.ok) reason(key, "Última tentativa recusada · HTTP " + msg.status);
    else if (msg.body?.itemsKept) reason(key, "Falha protegida · aguardando novo inventário");
    else statuses.delete(key);
  }
  /** @param {object} s Estado. @param {object} ctx Contexto de reservas. @returns {object} Contagens sem identificadores ou nomes de personagem. */
  function inventory(s, ctx) {
    const rows = {},
      groups = new Map(),
      seen = new Set(),
      o = s.options || {};
    for (const i of s.lastCharacterSnapshot?.items || []) {
      if (!i?.id || seen.has(i.id) || (!C.EQUIPMENT_SLOTS.includes(i.slot) && i.slot !== "cosmetic"))
        continue;
      seen.add(i.id);
      const row = (rows[i.slot] ??= { free: 0, protected: 0, eligible: 0, waiting: 0 });
      if (i.favorite || i.equipped || i.passive || i.gems?.length) {
        row.protected++;
        continue;
      }
      if (!window.RiftWorkshop.ready() || ctx.isItemUnavailable(i.id)) {
        row.waiting++;
        continue;
      }
      if (window.RiftWorkshop.blocked(i.id)) {
        row.protected++;
        continue;
      }
      row.free++;
      if (window.RiftDecisions?.reserved(s, i, "autoFuse")) continue;
      const r = H.forgeBucket(i, s.maxFuseRarity);
      if (
        r == null ||
        window.RiftDiagnostics?.blocked("TRIGGER_FUSE", { slot: i.slot, rarity: r }) ||
        !(i.slot === "cosmetic" ? o.auras : s.fuseSlotsEnabled[i.slot])
      )
        continue;
      const key = i.slot + "-" + r,
        n = H.getRequiredCountByFusionBucket(r);
      groups.set(key, (groups.get(key) || 0) + 1);
      if (groups.get(key) % n !== 0) continue;
      const limit = window.RiftDecisions?.limit(s, "maxFuseRarity", i.slot) ?? s.maxFuseRarity;
      if (H.withinForgeLimit(r, i.slot, limit)) row.eligible += n;
      else row.limitedBatches = (row.limitedBatches ?? 0) + 1;
    }
    return rows;
  }
  /** @param {object} s Estado da extensão. @param {object} ctx Contexto da aba.
   * @param {object} rows Contagens por equipamento. @param {object[]} [checks] Evidências locais, sem mensagens livres.
   * @returns {object} Primeiro impedimento por automação, na mesma ordem dos testes exibidos. */
  function diagnose(s, ctx, rows, checks) {
    const snap = s.lastCharacterSnapshot,
      o = s.options || {},
      w = window.RiftWorkshop,
      entries = {};
    const count = (map) => Object.values(map || {}).filter(Boolean).length;
    const add = (group, condition, current, required, ok, message) => {
      checks?.push({
        group,
        condition,
        current: typeof current === "boolean" ? current : Number.isFinite(current) ? current : null,
        required,
        ok: !!ok
      });
      return ok ? null : message;
    };
    const common =
      add("Sessão", "Sessão válida", !s.sessionExpired, true, !s.sessionExpired, "Sessão expirada") ||
      add("Sessão", "Bot ligado", !!s.masterEnabled, true, s.masterEnabled, "Bot desligado") ||
      add("Sessão", "Aba executora", !s.observer, true, !s.observer, "Aba em observação") ||
      add(
        "Sessão",
        "Inventário reconciliado",
        !s.reconciling,
        true,
        !s.reconciling,
        "Aguardando reconciliação do inventário"
      ) ||
      add("Sessão", "Troca concluída", !s.switching, true, !s.switching, "Trocando personagem");
    const actionByKey = {
      forge: "autoFuse",
      enhance: "autoEnhance",
      stats: "autoStatLevelUp",
      low: "autoGemCombine",
      prism: "autoPrismaticGems",
      supreme: "autoSupremeGems",
      craft: "alchemy",
      level: "alchemy",
      recycle: "alchemy"
    };
    const check = (key, label, on, inspect) => {
      const recent = statuses.get(key);
      const test = (...args) => add(label, ...args);
      const active = recent && Date.now() - recent.at < timing.recent;
      const evaluate = () => {
        const action = actionByKey[key];
        const code = action && window.RiftDecisions?.plan?.(s, ctx, action).code;
        if (code === block.goal) return test("Meta atingida", true, false, false, "Meta atingida");
        if (code === block.switching)
          return test("Perfil carregado", false, true, false, "Aguardando perfil");
        const detail = inspect(test);
        return detail || (code && test("Plano · " + code, false, true, false, "Sem candidato elegível"));
      };
      entries[label] =
        common ||
        test("Habilitada", !!on, true, on, "Desativada") ||
        test("Impedimento recente", !!active, false, !active, recent?.message) ||
        (!["missions", "duels"].includes(key) &&
          test("Personagem disponível", !!snap, true, snap, "Aguardando personagem")) ||
        evaluate() ||
        "Pronta para o próximo ciclo";
    };
    const presets = (t) => {
      const ready = w.ready();
      return t("Presets carregados", ready, true, ready, "Aguardando presets");
    };
    const enough = (t, name, n, why) => t(name, n, "≥ 1", n > 0, why);
    const money = (t, cost) =>
      t(
        "Ouro livre",
        window.RiftPlan.available(s),
        Number.isFinite(cost) ? "≥ " + cost : "Custo válido",
        window.RiftPlan.canSpend(s, cost),
        "Saldo ou reserva insuficiente"
      );
    const limited = Object.values(rows).reduce((n, row) => n + (row.limitedBatches ?? 0), 0);
    const missing = limited
      ? (limited === 1 ? "1 lote bloqueado" : limited + " lotes bloqueados") +
        " pelo teto individual. Confira Orçamento e estratégias → Limites por equipamento."
      : "Sem lote completo para produzir até " + C.RARITY_LABELS[s.maxFuseRarity];
    check(
      "forge",
      "Forja",
      s.autoFuse,
      (t) =>
        (o.lossLimit &&
          t(
            "Perdas seguidas",
            losses(s),
            "< " + (Number.isFinite(o.lossLimit) ? o.lossLimit : "—"),
            losses(s) < o.lossLimit,
            "Pausada por perdas consecutivas"
          )) ||
        enough(t, "Teto de saída", H.forgeLimit(s.maxFuseRarity), "Teto da forja bloqueado") ||
        enough(
          t,
          "Tipos selecionados",
          count(s.fuseSlotsEnabled) + Number(!!o.auras),
          "Nenhuma peça marcada"
        ) ||
        presets(t) ||
        enough(
          t,
          "Peças em lotes completos",
          Object.values(rows).reduce((n, r) => n + r.eligible, 0),
          missing
        )
    );
    check("enhance", "Aprimoramento", s.autoEnhance, (t) => {
      const reason = presets(t);
      if (reason) return reason;
      const E = window.RiftStreamEnhance,
        targets = E.getEquippedTargets(snap.items, s.enhanceSlotsEnabled);
      return (
        enough(t, "Alvos equipados", targets.length, "Sem alvo equipado selecionado") ||
        enough(
          t,
          "Alvos com doadores",
          targets.filter(
            (a) =>
              !window.RiftDiagnostics?.blocked("ENHANCE_EXECUTE", { slot: a.slot }) &&
              E.pickAvailableConsumedItems(snap.items, a, new Set(), s.maxDonorRarity, ctx).length
          ).length,
          "Sem doador compatível"
        )
      );
    });
    check("stats", "Atributos", s.autoStatLevelUp, (t) => {
      const costs = Object.entries(snap.statCosts || {})
        .filter(([k, v]) => s.statsEnabled?.[k] && Number.isFinite(v) && v > 0)
        .map(([, v]) => v);
      return (
        enough(t, "Atributos marcados", count(s.statsEnabled), "Nenhum atributo selecionado") ||
        enough(t, "Custos disponíveis", costs.length, "Saldo, reserva ou limite do atributo") ||
        money(t, Math.min(...costs))
      );
    });
    check("low", "Gemas comuns", s.autoGemCombine, (t) => {
      const ready = o.single
        ? !!window.RiftPlan.low(s)
        : !!window.RiftStreamGemsLow.shouldPreviewLowGems(snap, ctx);
      return t(
        o.single ? "Trio compatível e pagável" : "Trio para prévia",
        ready,
        true,
        ready,
        o.single ? "Verifique o tipo, tier, quantidade e saldo" : "Sem trio disponível"
      );
    });
    for (const tier of [0, 5]) {
      const stage = C.getHighGemStage(tier);
      check(tier ? "prism" : "supreme", tier ? "Prismáticas" : "Supremas", s[stage.enabled], (t) => {
        const marked = C.GEM_ORDER.filter((k) => s[stage.filter]?.[k]);
        if (!marked.length) return enough(t, "Tipos selecionados", 0, "Nenhum tipo marcado");
        const map = window.RiftStreamGemsHigh.collectGemInventoryMap(snap).entries;
        const list = marked.map((k) => map.get(k + "::" + stage.inputTier)).filter(Boolean);
        const max = Math.max(0, ...list.map((g) => g.count));
        return (
          enough(t, "Tipos selecionados", marked.length, "Nenhum tipo marcado") ||
          t(
            "Maior pilha de tier " + stage.inputTier,
            max,
            "≥ 4",
            max >= 4,
            "Faltam quatro gemas iguais do tier " + stage.inputTier
          ) ||
          enough(
            t,
            "Pilhas pagáveis",
            list.filter((g) => g.count >= 4 && window.RiftPlan.canSpend(s, g.combineCost, true)).length,
            "Saldo ou reserva insuficiente"
          )
        );
      });
    }
    const enabled = (t) =>
      t("Alquimia disponível", !!lab?.enabled, true, lab?.enabled, "Aguardando alquimia");
    check(
      "recycle",
      "Reciclagem",
      o.recycle,
      (t) =>
        enabled(t) ||
        t(
          "Reciclagem liberada",
          !!w.allowRecycle(lab),
          true,
          w.allowRecycle(lab),
          "XP completo ou nível máximo"
        ) ||
        enough(t, "Itens elegíveis", snap.items.filter(w.recyclable).length, "Sem item elegível")
    );
    check("craft", "Criação automática", o.autoCraft, (t) => {
      const bag = window.RiftStock?.occupancy(s);
      return (
        t(
          "Ocupação (%)",
          bag?.capacity ? Math.round((10000 * bag.used) / bag.capacity) / 100 : null,
          Number.isFinite(bag?.limit) && bag.limit ? "< " + bag.limit : "Espaço livre",
          !bag?.paused,
          "Criação pausada por ocupação ou capacidade desconhecida"
        ) ||
        enabled(t) ||
        enough(
          t,
          "Receita disponível",
          Number(!!w.recipe(lab)),
          "Sem receita disponível. Confira os tipos, raridades, nível e reserva de fragmentos."
        )
      );
    });
    check(
      "level",
      "Nível de alquimia",
      o.autoAlchemyLevel,
      (t) =>
        enabled(t) ||
        t(
          "Nível",
          lab.level,
          "< " + (Number.isFinite(lab.maxLevel) ? lab.maxLevel : "—"),
          lab.level < lab.maxLevel,
          "Nível máximo"
        ) ||
        t("XP completo", !!lab.xpReady, true, lab.xpReady, "XP insuficiente") ||
        money(t, lab.levelCost)
    );
    const duel = window.RiftDuels?.view?.();
    if (duel)
      check("duels", "Duelos", duel.active, (t) => {
        const arena = duel.snapshot?.state;
        if (!arena) return t("Arena consultada", false, true, false, "Aguardando arena");
        const seconds = Math.max(0, Math.ceil(((duel.next || 0) - Date.now()) / 1000));
        const need = arena.energyCost + (duel.reserve || 0);
        return (
          t("Energia", arena.energy, "≥ " + need, arena.energy >= need, "Aguardando energia") ||
          t("Recarga (s)", seconds, 0, !seconds, "Aguardando recarga") ||
          t("Operação em andamento", !!duel.busy, false, !duel.busy, "Duelo em andamento")
        );
      });
    check("missions", "Missões", true, (t) => {
      const seconds = Math.max(0, Math.ceil(((s.missionsResumeAt || 0) - Date.now()) / 1000));
      return (
        t(
          "Espera para renovação (s)",
          seconds,
          0,
          !seconds,
          "Resgates concluídos · próxima renovação em " + new Date(s.missionsResumeAt).toLocaleString("pt-BR")
        ) || "Aguardando consulta ou recompensa disponível"
      );
    });
    return entries;
  }
  /** Publica somente agregados da última aba ativa. */
  function publish() {
    if (window.RiftStreamContentState.state.observer && window.RiftStreamContentState.state.masterEnabled)
      return;
    try {
      const { state: s, botCtx: ctx } = window.RiftStreamContentState;
      const rows = inventory(s, ctx);
      void window.RiftStreamStorage.set({
        riftMonitor: {
          at: Date.now(),
          cls: s.lastCharacterSnapshot?.cls || null,
          gold: s.lastCharacterSnapshot?.gold,
          forgeChance: s.forgePreview?.seq === s.snapshotSeq ? s.forgePreview?.chance : null,
          profilePending: !!s.profilePending,
          missionResetAt: s.missionResetAt || 0,
          rows,
          entries: diagnose(s, ctx, rows)
        }
      }).catch(() => {});
    } catch (e) {
      window.RiftStreamContentState.logError("Diagnóstico indisponível", e.message);
    }
  }
  window.RiftControl = {
    observe,
    units,
    authorize,
    ledger,
    reason,
    result,
    inventory,
    diagnose,
    publish,
    alchemy: (data) => {
      lab = data;
    }
  };
})();
