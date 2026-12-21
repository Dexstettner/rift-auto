/** @fileoverview Filtros e cálculo local do caminho de forja. Não envia comandos ao jogo. */
import { feedback } from "../modules/feedback.js";
(() => {
  const H = window.RiftStreamHelpersCore,
    P = window.RiftPlan,
    C = window.RiftStreamConstants;
  const tiers = [0, 1, 2, 3, 4, 6, 7, 8];
  /** @param {object} data Último inventário. @param {string} slot Tipo. @param {number} target Destino.
   * @param {number} level Nível hipotético. @param {number} bonus Ajuste em pontos percentuais.
   * @returns {object} Lotes necessários para uma nova peça, da base até o destino. */
  function forecast(data, slot, target, level, bonus) {
    const steps = [];
    let batches = 1,
      total = 0;
    for (let index = tiers.indexOf(target); index > 0 && batches > 0; index--) {
      const from = tiers[index - 1],
        to = tiers[index],
        size = H.getRequiredCountByFusionBucket(from),
        need = batches * size;
      const available = data.stock
        .filter((i) => i.slot === slot && !i.protected && i.bucket === from)
        .sort((a, b) => (data.cheap ? 1 : -1) * (a.level - b.level))
        .slice(0, need);
      const missing = need - available.length,
        base = to < 4 ? 1 : data.odds?.[slot + to];
      const streak = to < 4 ? 0 : (data.bonuses?.[slot + to] ?? null);
      const adjusted =
        base == null
          ? null
          : to < 4
            ? 1
            : Math.max(0, Math.min(1, Math.min(1, base + (streak ?? 0)) + bonus / 100));
      steps.unshift({
        from,
        to,
        size,
        batches,
        need,
        missing,
        available: available.length,
        base,
        adjusted,
        streak,
        scroll: bonus,
        inputs: available.map((i) => ({ itemLevel: i.level }))
      });
      batches = missing;
    }
    let made = [];
    for (const step of steps) {
      const inputs = step.inputs.concat(made);
      while (inputs.length < step.need) inputs.push({ itemLevel: level });
      inputs.sort((a, b) => (data.cheap ? 1 : -1) * (a.itemLevel - b.itemLevel));
      made = [];
      step.cost = 0;
      for (let i = 0; i < inputs.length; i += step.size) {
        const group = inputs.slice(i, i + step.size);
        step.cost += P.cost(group, step.to);
        made.push({ itemLevel: P.outputLevel(group, step.to) });
      }
      total += step.cost;
      delete step.inputs;
    }
    return { steps, total };
  }
  window.RiftForecast = { forecast };
  if (!globalThis.document) return;
  const el = (id) => document.getElementById(id),
    names = C.RARITY_LABELS,
    slots = window.RiftProfiles.slots;
  const fmt = (n) => (Number.isFinite(n) ? n.toLocaleString("pt-BR") : "—"),
    pct = (n) => (n == null ? "Indisponível" : fmt(n * 100) + "%");
  const clean = (x) =>
    String(x ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  let data, pending, failure;
  const panel = el("forgeForecast");
  /** Lê apenas regras e histórico. Trocas de aba e de inventário invalidam respostas tardias. */
  async function refreshOdds() {
    if (!panel.open || !data || pending === data) return;
    const source = data,
      tab = Number(el("gameTab").value);
    pending = source;
    source.odds = source.bonuses = null;
    source.wikiFailed = source.historyFailed = false;
    failure = "";
    plan();
    try {
      const response = await window.RiftGameConnection.send(
        tab,
        { action: "odds", epoch: source.epoch },
        30000
      );
      if (data !== source || tab !== Number(el("gameTab").value)) return;
      if (response.error || !response.odds) failure = response.error || "Sem dados de chance. Use Atualizar.";
      else Object.assign(source, response);
    } catch {
      if (data === source) failure = "Falha ao consultar as chances. Use Atualizar.";
    } finally {
      if (pending === source) {
        pending = null;
        plan();
      }
    }
  }
  panel.addEventListener("toggle", () => {
    if (panel.open) void refreshOdds();
  });
  /** @param {object} x Etapa. @returns {string} Total por tentativa e parcelas em pontos percentuais. */
  function breakdown(x) {
    if (x.to < 4) return "100%";
    if (pending) return "Consultando…";
    if (failure || data.wikiFailed) return "Falha na consulta";
    if (x.base == null) return "Sem regra";
    const points = (n) => (n > 0 ? "+" : "") + fmt(n) + " p.p.";
    const history = x.streak == null ? "sem histórico" : "falhas " + points(x.streak * 100);
    return (
      pct(x.adjusted) +
      (x.streak == null ? " (parcial)" : "") +
      "\nBase " +
      pct(x.base) +
      " · " +
      history +
      " · pergaminho " +
      points(x.scroll)
    );
  }
  for (const [k, v] of Object.entries(slots)) {
    el("stockSlot").add(new Option(v, k));
    if (k !== "cosmetic") el("planSlot").add(new Option(v, k));
  }
  for (const [k, v] of Object.entries(names)) {
    el("stockTier").add(new Option(v, k));
    if (+k && +k !== 5) el("planTier").add(new Option(v, k));
  }
  el("planTier").value = "4";
  for (const cfg of C.LUCK_SCROLL_CONFIGS) el("planScroll").add(new Option(cfg.label, cfg.bonus * 100));
  /** @param {string} id Tabela. @param {Array[]} rows Células de texto. */
  function table(id, rows) {
    el(id).replaceChildren(
      ...rows.map((values) => {
        const tr = document.createElement("tr");
        for (const v of values) {
          const td = tr.insertCell();
          td.textContent = v ?? "—";
        }
        return tr;
      })
    );
  }
  /** Filtra a última leitura sem recarregar o inventário. */
  function filter() {
    if (!data) return;
    const match = (id, v) => !el(id).value || el(id).value === String(v);
    const list = data.stock.filter(
      (i) =>
        match("stockSlot", i.slot) &&
        match("stockTier", i.rarity) &&
        match("stockAction", i.destination) &&
        clean(i.name).includes(clean(el("stockQuery").value))
    );
    feedback(
      el("stockCount"),
      "empty",
      list.length
        ? ""
        : data.stock.length
          ? "Nenhuma peça corresponde aos filtros. Limpe a busca ou altere os filtros."
          : "Nenhum equipamento nesta leitura."
    );
    if (list.length)
      el("stockCount").textContent = list.length + " de " + data.stock.length + " peças · inclui equipadas";
    table(
      "stockRows",
      list.map((i) => [
        i.name,
        slots[i.slot],
        names[i.rarity],
        i.level,
        i.equipped ? "—" : i.chest + 1,
        i.destination,
        i.reason
      ])
    );
  }
  /** Recalcula as etapas sem modificar preferências de consumo. */
  function plan() {
    if (!data) return;
    const slot = el("planSlot").value,
      target = +el("planTier").value,
      level = el("planLevel");
    el("oddsStatus").textContent = "";
    if (!level.value || !level.validity.valid) {
      table("planRows", []);
      el("planSummary").textContent = "Informe um nível inteiro positivo.";
      return;
    }
    const { steps, total } = forecast(data, slot, target, +level.value, +el("planScroll").value);
    const high = steps.filter((x) => x.to >= 4);
    const notes = [];
    if (data.wikiFailed) notes.push("Falha ao consultar as regras da forja.");
    else if (high.some((x) => x.base == null)) notes.push("Chance base ausente nas regras do jogo.");
    if (high.some((x) => x.base != null && x.streak == null))
      notes.push(
        (data.historyFailed ? "Falha ao consultar o histórico." : "Histórico sem dados válidos.") +
          " Valores parciais incluem apenas base e pergaminho."
      );
    el("oddsStatus").textContent = !high.length
      ? ""
      : pending
        ? "Consultando chances…"
        : failure || notes.join(" ");
    el("planSummary").textContent =
      (target > data.limits?.[slot] ? "Acima do teto configurado · " : "") +
      "Custo estimado de " +
      fmt(total) +
      " ouro · faltam " +
      steps[0].missing +
      " peças comuns na base.";
    table(
      "planRows",
      steps.map((x) => [
        names[x.from] + " → " + names[x.to],
        x.batches,
        x.need,
        x.available,
        x.missing,
        fmt(x.cost),
        breakdown(x)
      ])
    );
  }
  for (const id of ["stockQuery", "stockTier", "stockSlot", "stockAction"]) el(id).oninput = filter;
  for (const id of ["planSlot", "planTier", "planLevel", "planScroll"]) el(id).oninput = plan;
  /** Invalida os dados ao mudar de aba ou concluir uma escrita. */
  function clear() {
    data = pending = null;
    el("oddsStatus").textContent = "";
    el("simOutput").replaceChildren();
    table("stockRows", []);
    table("planRows", []);
    feedback(el("stockCount"), "empty", "");
    el("planSummary").textContent = "";
    el("stockStatus").classList.remove("warn");
    feedback(el("stockStatus"), "empty", "Use Atualizar para consultar o inventário.");
  }
  /** @param {object} snapshot Última fotografia confirmada da aba. */
  function render(snapshot) {
    if (!snapshot.stock) return clear();
    data = snapshot;
    const o = data.occupancy;
    el("stockStatus").classList.toggle("warn", o.paused);
    feedback(
      el("stockStatus"),
      o.paused ? "warning" : "success",
      "Mochila · " +
        o.used +
        " / " +
        (o.capacity ?? "capacidade desconhecida") +
        (o.capacity ? " (" + fmt((100 * o.used) / o.capacity) + "%)" : "") +
        (o.paused ? " · Criação automática pausada" : "")
    );
    filter();
    failure = "";
    if (panel.open) void refreshOdds();
    else plan();
  }
  window.RiftBagView = { render, clear };
})();
