import { checks, report } from "./acceptance.js";
/** @param {object} storage Armazenamento local. @param {string} version Versão exibida.
 * Carrega o roteiro na primeira abertura, isolado por versão e por item. */
export function acceptancePanel(storage, version) {
  const el = (id) => document.getElementById("accept" + id);
  const root = el("Panel"),
    list = el("List"),
    notice = el("Notice"),
    filter = el("Pending"),
    copy = el("Copy");
  const done = new Set(),
    rows = new Map();
  const key = (id) => "riftAcceptance." + version + "." + id;
  if (!version.includes("-beta.")) {
    root.hidden = true;
    return;
  }
  let loading = false,
    ready = false,
    writes = 0;
  /** Recalcula o contador sem substituir controles que estejam com foco. */
  function refresh() {
    el("Count").textContent = done.size + " de " + checks.length + " concluídos";
    for (const [id, { row, input }] of rows) {
      input.checked = done.has(id);
      row.hidden = filter.checked && input.checked;
    }
    el("Empty").hidden = !(filter.checked && done.size === checks.length);
  }
  /** @param {object} check Critério e orientação de teste. */
  function append(check) {
    const { id, wave, title, guide } = check;
    const row = document.createElement("li"),
      label = document.createElement("label"),
      input = document.createElement("input"),
      text = document.createElement("span"),
      detail = document.createElement("p");
    input.type = "checkbox";
    input.id = "accept-" + id;
    detail.id = input.id + "-guide";
    input.setAttribute("aria-describedby", detail.id);
    text.textContent = "Onda " + wave + " · " + title;
    detail.textContent = guide;
    label.append(input, text);
    row.append(label, detail);
    list.append(row);
    rows.set(id, { row, input });
    input.onchange = async () => {
      const value = input.checked;
      input.disabled = true;
      writes++;
      copy.disabled = true;
      notice.textContent = "";
      try {
        await storage.set({ [key(id)]: value });
        if (value) done.add(id);
        else done.delete(id);
      } catch {
        notice.textContent = "Falha ao salvar. Confira o armazenamento local e tente novamente.";
      } finally {
        input.disabled = false;
        copy.disabled = --writes > 0;
        refresh();
        if (document.activeElement === document.body && root.open && !root.closest("[hidden]"))
          (row.hidden ? filter : input).focus();
      }
    };
  }
  filter.onchange = refresh;
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(report(version, done));
      notice.textContent = "Relatório copiado em Markdown.";
    } catch {
      notice.textContent = "O navegador bloqueou a cópia. Selecione o texto do roteiro manualmente.";
    }
  };
  root.ontoggle = async () => {
    if (!root.open || ready || loading) return;
    loading = true;
    notice.textContent = "Carregando roteiro…";
    try {
      const values = await storage.get(Object.fromEntries(checks.map((c) => [key(c.id), false])));
      for (const c of checks) {
        if (values[key(c.id)] === true) done.add(c.id);
        append(c);
      }
      ready = true;
      filter.disabled = copy.disabled = false;
      notice.textContent = "";
      refresh();
      storage.onChanged((changes) => {
        let changed = false;
        for (const c of checks) {
          const update = changes[key(c.id)];
          if (!update) continue;
          if (update.newValue === true) done.add(c.id);
          else done.delete(c.id);
          changed = true;
        }
        if (changed) refresh();
      });
    } catch {
      notice.textContent = "Falha ao ler o roteiro. Feche e reabra para tentar novamente.";
    } finally {
      loading = false;
    }
  };
}
