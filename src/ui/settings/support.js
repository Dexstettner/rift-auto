/** @fileoverview Diagnóstico local da aba selecionada e exportação de suporte. */
import { feedback } from "../modules/feedback.js";
(() => {
  const el = (name) => document.getElementById("support" + name);
  let selection,
    revision = 0,
    report;
  const create = (tag, value) => {
    const n = document.createElement(tag);
    n.textContent = value;
    return n;
  };
  const fmt = (v) => (typeof v === "boolean" ? (v ? "Sim" : "Não") : (v ?? "—"));
  /** @param {string} field Tabela. @param {string[]} headers Colunas. @param {Array[]} rows Dados sem marcação. */
  function table(field, headers, rows) {
    const host = el(field);
    host.replaceChildren();
    if (!rows.length) {
      host.textContent = "Nenhum registro.";
      return;
    }
    const grid = create("table", "");
    for (const [i, values] of [headers, ...rows].entries()) {
      const tr = grid.insertRow();
      for (const value of values) tr.append(create(i ? "td" : "th", fmt(value)));
    }
    host.append(grid);
  }
  /** @param {object} row Metadados internos. @returns {object} Rótulo e método do catálogo local. */
  function describe(row) {
    const routes = window.RiftRoutes,
      cmd = routes.commands["RIFTSTREAM_" + row.op];
    const metric = row.high ? "HIGH_FORGE" : row.prism ? "PRISMATIC" : cmd?.metric || row.op;
    const known = Object.hasOwn(routes.history, metric) ? metric : "OTHER";
    const [name, path] = routes.history[known];
    return { operation: name, method: cmd?.method || (/^(GET|POST) /.test(path) ? path.split(" ")[0] : "—") };
  }
  /** @param {object} data Projeção segura do script isolado. @returns {object} Dados exportáveis sem objeto da aba. */
  function build(data) {
    const calls = data.calls.map((row) => ({
      ...describe(row),
      id: row.id,
      at: row.at,
      origin: row.origin,
      ms: row.ms,
      status: row.status,
      reason: row.reason,
      loss: row.loss
    }));
    const match = /(Firefox|Edg|OPR|Chrome)\/(\d+)/.exec(
      navigator.userAgent.replace(/^.*(?=(?:Edg|OPR)\/\d+)/, "")
    );
    const { queued, type, correlation, polls, pauses } = data.queue;
    return {
      version: window.RiftUpdates.installed((globalThis.browser || chrome).runtime.getManifest()),
      browser: match ? match[1] + " " + match[2] : "Desconhecido",
      createdAt: new Date().toISOString(),
      role: data.role,
      preferences: data.preferences,
      checks: data.checks,
      queue: {
        queued,
        polls,
        active: type ? describe({ op: type }).operation : null,
        correlation,
        pauses: pauses.map((p) => ({
          operation: p.type === "API" ? "API" : describe({ op: p.type }).operation,
          status: p.status,
          until: p.until
        }))
      },
      issues: data.issues,
      alerts: data.alerts,
      holds: data.holds,
      calls,
      errors: calls.filter((r) => r.reason).map((r) => r.id),
      logs: data.logs
    };
  }
  /** Filtra somente a cópia local. */
  function filter() {
    if (!report) return;
    const origin = el("Origin").value,
      mode = el("Filter").value,
      q = el("Search").value.trim().toLowerCase();
    const rows = report.calls.filter(
      (r) =>
        (!origin || r.origin === origin) &&
        (!mode || (mode === "fail" ? r.reason : r.loss)) &&
        (!q || r.operation.toLowerCase().includes(q) || "#" + r.id === q || String(r.id) === q)
    );
    table(
      "Calls",
      ["Nº", "Hora", "Método", "Operação", "Status", "ms", "Origem", "Resultado"],
      rows.map((r) => [
        "#" + r.id,
        new Date(r.at).toLocaleTimeString("pt-BR"),
        r.method,
        r.operation,
        r.status || "—",
        r.ms,
        r.origin,
        r.reason || (r.loss ? "Perda na roleta" : "Sucesso")
      ])
    );
  }
  /** @param {number} id Aba escolhida. @param {object} [release] Desbloqueio explícito de uma regra. */
  async function refresh(id, release) {
    const rev = ++revision;
    report = null;
    selection = id;
    el("Download").disabled = true;
    for (const n of ["Checks", "Calls", "Alerts"]) el(n).replaceChildren();
    feedback(el("State"), id ? "loading" : "empty", id ? "Lendo diagnóstico…" : "Selecione uma aba do jogo.");
    if (!id) return;
    const data = await window.RiftGameConnection.send(
      id,
      { channel: "rift-health", action: release ? "releaseGuard" : "support", ...release },
      3000
    ).catch(() => null);
    if (
      rev !== revision ||
      id !== Number(document.getElementById("gameTab").value) ||
      location.hash !== "#debug"
    )
      return;
    if (!data?.checks) {
      feedback(el("State"), "error", "Diagnóstico indisponível. Recarregue a aba do jogo e use Atualizar.");
      return;
    }
    report = build(data);
    const q = report.queue;
    feedback(
      el("State"),
      data.holds.length ? "warning" : "success",
      [
        data.role,
        new Date().toLocaleTimeString("pt-BR"),
        q.queued + " na fila",
        q.polls + " consultas pendentes",
        q.active ? q.active + " #" + q.correlation : "Fila sem execução",
        data.holds.length === 1 ? "1 bloqueio" : data.holds.length + " bloqueios"
      ].join(" · ")
    );
    table(
      "Checks",
      ["Automação", "Condição", "Atual", "Exigido", "Resultado"],
      data.checks.map((c) => [c.group, c.condition, c.current, c.required, c.ok ? "OK" : "Impedimento"])
    );
    for (const issue of data.issues)
      el("Alerts").append(
        create(
          "p",
          issue.reason +
            (issue.count
              ? " · " + issue.count + (issue.count === 1 ? " peça isolada." : " peças isoladas.")
              : " · Aguardando nova leitura.")
        )
      );
    for (const a of [...data.holds, ...data.alerts]) {
      const [op, ...parts] = a.scope.split("/");
      if (["TRIGGER_FUSE", "ENHANCE_EXECUTE", "CRAFT_EXECUTE"].includes(op)) {
        parts[0] = window.RiftProfiles.slots[parts[0]] ?? parts[0];
        if (parts[1]) parts[1] = window.RiftStreamConstants.RARITY_LABELS[parts[1]] ?? parts[1];
      }
      const display = (value) =>
        value == null
          ? "—"
          : a.reason.startsWith("Chance")
            ? (value * 100).toLocaleString("pt-BR") + "%"
            : value.toLocaleString("pt-BR") + " ouro";
      const line = create(
        "p",
        [
          data.holds.includes(a) ? "Bloqueio" : "Aviso",
          "#" + a.id,
          describe({ op }).operation,
          ...parts,
          a.reason,
          a.wanted != null ? "Previsto " + display(a.wanted) + " · recebido " + display(a.actual) : ""
        ]
          .filter(Boolean)
          .join(" · ")
      );
      if (data.holds.includes(a)) {
        const button = create("button", "Liberar bloqueio");
        button.type = "button";
        button.onclick = () => {
          if (
            id === Number(document.getElementById("gameTab").value) &&
            confirm("Liberar este bloqueio? A automação poderá voltar a consumir recursos no próximo ciclo.")
          )
            void refresh(id, { documentKey: data.documentKey, epoch: data.epoch, id: a.id, rule: a.rule });
        };
        line.append(button);
      }
      el("Alerts").append(line);
    }
    filter();
    el("Download").disabled = false;
  }
  for (const name of ["Origin", "Filter", "Search"]) el(name).oninput = filter;
  el("Download").onclick = () => {
    if (report && selection === Number(document.getElementById("gameTab").value))
      window.RiftMonitoring.save("json", "suporte", report);
  };
  window.RiftStreamStorage.onChanged(({ advanced }) => {
    if (!advanced || location.hash !== "#debug") return;
    if (
      ["warnOnlyChance", "warnOnlyCost"].some((key) => advanced.oldValue?.[key] !== advanced.newValue?.[key])
    ) {
      void refresh(Number(document.getElementById("gameTab").value));
    }
  });
  window.RiftSupport = { refresh };
})();
