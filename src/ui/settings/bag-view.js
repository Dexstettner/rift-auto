/** @fileoverview Filtros e cálculo local do caminho de forja. Não envia comandos ao jogo. */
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
      const adjusted = base == null ? null : to < 4 ? 1 : Math.max(0, Math.min(1, base + bonus / 100));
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
  let data;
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
    if (!level.value || !level.validity.valid) {
      table("planRows", []);
      el("planSummary").textContent = "Informe um nível inteiro positivo.";
      return;
    }
    const { steps, total } = forecast(data, slot, target, +level.value, +el("planScroll").value);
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
        x.base === x.adjusted ? pct(x.base) : pct(x.base) + " → " + pct(x.adjusted)
      ])
    );
  }
  for (const id of ["stockQuery", "stockTier", "stockSlot", "stockAction"]) el(id).oninput = filter;
  for (const id of ["planSlot", "planTier", "planLevel", "planScroll"]) el(id).oninput = plan;
  /** Invalida os dados ao mudar de aba ou concluir uma escrita. */
  function clear() {
    data = null;
    el("simOutput").replaceChildren();
    table("stockRows", []);
    table("planRows", []);
    el("stockCount").textContent = el("planSummary").textContent = "";
    el("stockStatus").classList.remove("warn");
    el("stockStatus").textContent = "Use Atualizar para consultar o inventário.";
  }
  /** @param {object} snapshot Última fotografia confirmada da aba. */
  function render(snapshot) {
    if (!snapshot.stock) return clear();
    data = snapshot;
    const o = data.occupancy;
    el("stockStatus").classList.toggle("warn", o.paused);
    el("stockStatus").textContent =
      "Mochila · " +
      o.used +
      " / " +
      (o.capacity ?? "capacidade desconhecida") +
      (o.capacity ? " (" + fmt((100 * o.used) / o.capacity) + "%)" : "") +
      (o.paused ? " · Criação automática pausada" : "");
    filter();
    plan();
  }
  window.RiftBagView = { render, clear };
})();
