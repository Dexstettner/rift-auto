/** @fileoverview Editor de rascunhos e importação seletiva. Não registra controles no salvamento automático. */
import { conflicts, editPlan, mergeModels } from "../../../shared/modules/profile-plans.js";
/** @param {object} ui Serviços da página. @returns {object} Integrações com o painel de perfis. */
export function studio({ P, C, el, node, read, bind, review, same, cancel, value }) {
  let source,
    draft,
    chosen,
    fields = [],
    incoming;
  const option = (name, key) => new Option(name, key);
  const globalKeys = ["settingsScale", "debug"];
  const names = {
    statsEnabled: "Atributos",
    fuseSlotsEnabled: "Forja",
    enhanceSlotsEnabled: "Aprimoramento",
    itemScrollMap: "Pergaminho de forja",
    gemScrollMap: "Pergaminho de gema",
    supremeGemsEnabled: "Gemas supremas",
    prismaticGemsEnabled: "Gemas prismáticas",
    duelClasses: "Duelos",
    autoStatLevelUp: "Evolução de atributos",
    ...P.classes,
    ...P.slots,
    ...P.goals
  };
  const labels = new Map();
  const labelFor = (k) => {
    if (labels.has(k)) return labels.get(k);
    const field = document.querySelector('[data-pref="' + k + '"]') || el(k + "Toggle") || el(k + "Select");
    const label = field?.labels?.[0]?.cloneNode(true);
    label?.querySelectorAll("input,select,.explain").forEach((n) => n.remove());
    const title = names[k] || label?.textContent.trim() || k;
    labels.set(k, title);
    return title;
  };
  const lines = el("draftRows");
  const describe = (v) => (Array.isArray(v) ? v.map((c) => P.classes[c]).join(", ") || "Todas" : value(v));
  /** Desenha os valores do rascunho ao lado do modelo de comparação. */
  function render() {
    if (!draft) return;
    const other = source.book.items.find((i) => i.id === el("compareModel").value) ?? chosen;
    const query = el("draftFilter").value?.trim().toLowerCase() || "";
    const rows = [];
    for (const [key, sub] of fields) {
      const advanced = key === "advanced",
        classes = key === "duelClasses";
      const left = sub ? draft[key] : draft,
        field = sub ?? key;
      const reference = sub ? other.settings[key][sub] : other.settings[key];
      const original = left[field];
      if (el("draftDifferent").checked && same(original, reference)) continue;
      const title = sub && !advanced ? labelFor(key) + " · " + labelFor(sub) : labelFor(field);
      if (query && !(title + " " + field).toLowerCase().includes(query)) continue;
      const row = node("div", ""),
        label = node("label", title);
      row.className = "studioRow";
      const flag = advanced ? P.editor.flags.includes(field) : typeof original === "boolean";
      const originalSelect =
        document.querySelector('select[data-pref="' + field + '"]') ?? el(field + "Select");
      const choices = advanced ? P.editor.choices[field] : null;
      const onlineChoices =
        originalSelect?.tagName === "SELECT" && !sub && !flag && !classes && typeof original === "number"
          ? Array.from(originalSelect.options).filter(
              (o) => o.value !== "" && Number.isInteger(Number(o.value))
            )
          : [];
      const string = typeof original === "string";
      const control = node(
        flag || choices || classes || string || onlineChoices.length ? "select" : "input",
        ""
      );
      const setOptions = (values) => {
        for (const [v, t] of values) control.add(option(t, String(v)));
      };
      if (control.tagName === "SELECT") {
        if (advanced) control.add(option("Padrão", ""));
        if (flag)
          setOptions([
            [true, "Ativado"],
            [false, "Desativado"]
          ]);
        else if (classes) {
          const keys = Object.keys(P.classes);
          setOptions(
            Array.from({ length: 2 ** keys.length }, (_, mask) => {
              const picked = keys.filter((_, i) => mask & (1 << i));
              return [picked.join(","), describe(picked)];
            })
          );
        } else if (onlineChoices.length) setOptions(onlineChoices.map((o) => [o.value, o.textContent]));
        else if (choices)
          setOptions(
            choices.map((v) => [
              v,
              C.RARITY_LABELS?.[v] && /rarity|forge|recycleMax/i.test(field) ? C.RARITY_LABELS[v] : String(v)
            ])
          );
        else
          setOptions([
            ["none", "Nenhum"],
            ["any", "Qualquer"],
            ...C.LUCK_SCROLL_CONFIGS.map((c) => [c.key, c.name ?? c.key])
          ]);
        if (
          !classes &&
          original !== undefined &&
          !Array.from(control.options).some((o) => o.value === String(original))
        )
          control.add(option(String(original), String(original)));
        control.value = classes
          ? Object.keys(P.classes)
              .filter((c) => original.includes(c))
              .join(",")
          : String(original ?? "");
      } else {
        control.type = "number";
        control.step = "1";
        if (advanced) {
          const [min, max] = P.editor.limits[field];
          control.min = min;
          control.max = max;
          control.placeholder = "Padrão";
        }
        control.value = original ?? "";
      }
      control.onchange = () => {
        cancel();
        const input = control.value;
        if (advanced && input === "" && !control.validity.badInput) delete left[field];
        else
          left[field] = classes
            ? input.split(",").filter(Boolean)
            : flag
              ? input === "true"
              : string
                ? input
                : input === ""
                  ? NaN
                  : Number(input);
        try {
          P.validate(draft);
          el("draftStatus").textContent = "Rascunho alterado. Revise antes de salvar.";
          if (el("draftDifferent").checked && same(left[field], reference)) render();
        } catch (error) {
          el("draftStatus").textContent = error.message;
        }
      };
      label.append(control);
      const displayed =
        control.tagName === "SELECT" && reference !== undefined && !classes
          ? Array.from(control.options).find((o) => o.value === String(reference))?.textContent
          : undefined;
      row.append(label, node("span", displayed ?? String(describe(reference))));
      rows.push(row);
    }
    lines.replaceChildren(...(rows.length ? rows : [node("p", "Nenhum campo corresponde ao filtro.")]));
  }
  /** @param {object} item Modelo salvo, selecionado por identificador. */
  async function open(item) {
    if (draft && !same(chosen.settings, draft) && !window.confirm("Descartar o rascunho atual?")) return;
    cancel();
    source = await read();
    chosen = source.book.items.find((i) => i.id === item.id);
    if (!chosen) throw Error("Atualize a lista de perfis.");
    draft = globalThis.structuredClone(chosen.settings);
    fields = Object.entries(draft).flatMap(([k, v]) =>
      globalKeys.includes(k)
        ? []
        : k === "advanced"
          ? [
              ...new Set([
                ...P.editor.flags,
                ...Object.keys(P.editor.limits),
                ...Object.keys(P.editor.choices)
              ])
            ].map((s) => [k, s])
          : typeof v === "object" && !Array.isArray(v)
            ? Object.keys(v).map((s) => [k, s])
            : [[k]]
    );
    el("compareModel").replaceChildren(...source.book.items.map((i) => option(i.name, i.id)));
    el("compareModel").value = chosen.id;
    el("draftFilter").value = "";
    el("draftDifferent").checked = false;
    el("draftTitle").textContent = "Editar · " + chosen.name;
    el("draftStatus").textContent =
      chosen.locked || source.book.active === chosen.name
        ? "Em uso ou protegido. A confirmação criará uma cópia manual."
        : "O modelo salvo só muda após a confirmação.";
    el("profileStudio").hidden = false;
    render();
    el("profileStudio").scrollIntoView({ block: "start" });
  }
  el("draftFilter").oninput = render;
  el("draftDifferent").onchange = el("compareModel").onchange = render;
  const close = () => {
    draft = null;
    source = null;
    el("profileStudio").hidden = true;
    lines.replaceChildren();
  };
  el("discardDraft").onclick = () => {
    cancel();
    close();
  };
  bind(el("reviewDraft"), async () => {
    P.validate(draft);
    if (same(chosen.settings, draft)) throw Error("Nenhuma alteração no rascunho.");
    const next = editPlan(P, source, chosen.id, draft);
    review(source, next, "Salvar rascunho · " + chosen.name, false, true);
  });
  /** @param {object} live Estado observado. @param {object} data Documento já validado. */
  function merge(live, data) {
    const rows = [];
    incoming = { live, rows };
    el("mergeRows").replaceChildren(
      ...data.book.items.map((item) => {
        const { target, canReplace } = conflicts(live, item);
        const label = node("label", item.name),
          select = node("select", "");
        select.add(option("Ignorar", "skip"));
        select.add(option("Criar cópia manual", "copy"));
        if (canReplace) select.add(option("Substituir opções de " + target.name, "replace"));
        if (target && !canReplace)
          label.append(node("small", " Conflito com " + target.name + " · substituição indisponível"));
        label.append(select);
        select.onchange = cancel;
        rows.push({ item, select });
        return label;
      })
    );
    if (!rows.length) throw Error("O arquivo não contém modelos para mesclar.");
    el("mergeBox").hidden = false;
    el("mergeBox").scrollIntoView({ block: "center" });
  }
  bind(el("reviewMerge"), async () => {
    const { live, rows } = incoming;
    const selections = rows.map(({ item, select }) => ({ item, mode: select.value }));
    if (selections.every((s) => s.mode === "skip")) throw Error("Selecione pelo menos um modelo.");
    review(live, mergeModels(P, live, selections), "Mesclar perfis", true, true);
  });
  const clearMerge = () => {
    incoming = null;
    el("mergeBox").hidden = true;
    el("mergeRows").replaceChildren();
  };
  el("cancelMerge").onclick = () => {
    cancel();
    clearMerge();
  };
  return { open, merge, close, clearMerge };
}
