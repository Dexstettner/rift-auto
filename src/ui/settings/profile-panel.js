/** @fileoverview Perfis por classe, portabilidade, restauração e avisos locais. */
import { feedback, busyState } from "../modules/feedback.js";
import { studio } from "./modules/profile-studio.js";
import { previous, retained, available } from "../../shared/modules/profile-journal.js";
(() => {
  const P = window.RiftProfiles,
    store = window.RiftStreamStorage,
    C = window.RiftStreamConstants;
  const el = (id) => document.getElementById(id);
  const sections = {
    visao: ["settingsScale"],
    atributos: ["autoStatLevelUp", "statsEnabled"],
    aprimoramento: ["autoEnhance", "enhanceSlotsEnabled", "maxDonorRarity"],
    forja: [
      "autoFuse",
      "maxFuseRarity",
      "fuseSlotsEnabled",
      "useLuckScroll",
      "minScrollRarity",
      "allowAnyScrollEverywhere",
      "itemScrollMap"
    ],
    gemas: [
      "autoGemCombine",
      "gemScrollMap",
      "autoSupremeGems",
      "autoPrismaticGems",
      "supremeGemsEnabled",
      "prismaticGemsEnabled",
      "useSupremeGemLuckScroll",
      "usePrismaticGemLuckScroll"
    ],
    estrategias: [],
    inventario: [],
    duelos: ["duelClasses"],
    debug: ["debug"]
  };
  const names = Object.fromEntries(
    Object.keys(sections).map((key) => [key, el(key).querySelector("h2").textContent])
  );
  /** @returns {Promise<object>} Migra ao abrir as configurações, sem regravar opções de execução. */
  async function read() {
    const data = await store.get(P.keys);
    const live = P.snapshot(data);
    if (!live.book.items.some((i) => !i.id)) return live;
    const { riftMigrationBackup } = await store.get({ riftMigrationBackup: null });
    const patch = P.migration(live, riftMigrationBackup);
    if (!patch) return live;
    try {
      await store.commit(patch, live.revision);
    } catch (error) {
      if (!error.conflict) throw error;
    }
    const fresh = P.snapshot(await store.get(P.keys));
    if (fresh.book.items.some((i) => !i.id))
      throw Error("Os perfis mudaram durante a migração. Reabra as configurações.");
    return fresh;
  }
  let noticeTimer;
  const text = (msg, state = "success") => {
    window.clearTimeout?.(noticeTimer);
    el("profileNotice").hidden = !msg;
    el("dismissProfile").onclick = () => text("");
    if (msg && state === "success") noticeTimer = window.setTimeout?.(() => text(""), 6000);
    feedback(el("modelStatus"), state, msg);
  };
  let renderedItems,
    preview,
    revision = 0;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const node = (tag, value) => {
    const n = document.createElement(tag);
    n.textContent = value;
    return n;
  };
  /** @param {string} label Texto. @param {Function} fn Ação async. @returns {HTMLButtonElement} Controle do modelo. */
  function button(label, fn) {
    const b = node("button", label);
    b.type = "button";
    bind(b, fn);
    return b;
  }
  /** @param {HTMLElement} target Controle. @param {Function} fn Operação. */
  function bind(target, fn) {
    target.onclick = async () => {
      target.disabled = true;
      busyState(target, true);
      try {
        await fn();
      } catch (e) {
        text(e.message || "Falha ao acessar dados locais.", "error");
      } finally {
        busyState(target, false);
        target.disabled = false;
      }
    };
  }
  /** @param {string} type Nome do arquivo. @param {object} data Dados locais selecionados. */
  function download(type, data) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new globalThis.Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
    );
    a.download = "rift-auto-" + type + "-" + new Date().toISOString().slice(0, 10) + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  /** @param {object} before Valor local. @param {object} after Valor proposto. @param {string} [path] Caminho no documento.
   * @returns {Array} Alterações em nível de campo. */
  function diff(before, after, path = "") {
    if (same(before, after)) return [];
    if ([before, after].some((v) => v && typeof v === "object")) {
      return [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])].flatMap((k) =>
        diff(before?.[k], after?.[k], path ? path + " · " + k : k)
      );
    }
    return [[path, before, after]];
  }
  const value = (x) =>
    x === undefined
      ? "Padrão"
      : typeof x === "boolean"
        ? x
          ? "Ativado"
          : "Desativado"
        : typeof x === "number"
          ? x.toLocaleString("pt-BR")
          : x || "—";
  /** @param {object} before Estado antes da alteração. @param {object} next Proposta. @param {string} title Ação em revisão. @param {boolean} [backup] Guardar cópia antes de substituir. @param {boolean} [modelsOnly] Preservar a execução. */
  function review(before, next, title, backup = false, modelsOnly = false) {
    P.validate(next.settings);
    P.validateBook(next.book);
    const lines = diff(before, next).filter(([path]) => !/^book · items · [0-9]+ · scope$/.test(path));
    if (!lines.length) {
      cancel();
      text("As configurações já são iguais.");
      return;
    }
    text("");
    preview = { before, next, backup, modelsOnly };
    el("reviewHint").textContent = modelsOnly
      ? "A confirmação altera somente modelos fora de uso. O estado do bot será mantido."
      : "Confira os gastos e as automações antes de religar o bot.";
    el("reviewTitle").textContent =
      title + " · " + lines.length + (lines.length === 1 ? " alteração" : " alterações");
    el("reviewRows").replaceChildren(
      ...lines.map(([path, a, b]) => {
        const row = node("div", "");
        const key = path
          .replace(/^settings · /, "")
          .replace(/^book · items/, "Perfis")
          .replace("advanced · ", "")
          .split(" · ")
          .map((part) => {
            const field =
              document.querySelector('[data-pref="' + part + '"]') ||
              el(part + "Toggle") ||
              el(part + "Select");
            const label = field?.labels?.[0]?.cloneNode(true);
            label?.querySelectorAll("input,select,.explain").forEach((n) => n.remove());
            return (
              label?.textContent.trim() ||
              {
                settingsScale: "Escala da página",
                autoStatLevelUp: "Evolução de atributos",
                name: "Nome",
                favorite: "Favorito",
                locked: "Protegido",
                cls: "Classe",
                settings: "Configuração",
                book: "Perfis",
                active: "Ativo",
                base: "Geral"
              }[part] ||
              part
            );
          })
          .join(" · ");
        row.append(node("span", key), node("strong", value(a) + " → " + value(b)));
        return row;
      })
    );
    el("reviewBox").hidden = false;
    el("reviewBox").scrollIntoView({ block: "center" });
  }
  /** Encerra a prévia sem gravar alterações. */
  function cancel() {
    preview = null;
    el("reviewBox").hidden = true;
  }
  const tools = studio({ P, C, el, node, read, bind, text, review, same, cancel, value });
  const session = (globalThis.browser ?? globalThis.chrome)?.storage?.session;
  bind(el("stopTemporary"), async () => {
    const live = await read();
    await store.commit({ riftSessionAction: "stop" }, live.revision);
    cancel();
    text("Sessão encerrada. Preferências anteriores restauradas e bot desligado.");
  });
  el("cancelPrefs").onclick = cancel;
  bind(el("applyPrefs"), async () => {
    const plan = preview;
    if (!plan) return;
    const live = await read();
    if (plan !== preview || live.revision !== plan.before.revision || !same(live, plan.before)) {
      cancel();
      throw Error("As preferências mudaram. Refaça a prévia.");
    }
    await store.commit(
      {
        ...(plan.modelsOnly ? {} : { ...plan.next.settings, masterEnabled: false }),
        riftProfiles: P.identify(plan.next).book,
        ...(plan.backup ? { riftImportBackup: P.exportV2(live) } : {})
      },
      live.revision
    );
    cancel();
    if (plan.modelsOnly) {
      if (plan.backup) tools.clearMerge();
      else tools.close();
      text("Modelos salvos. A execução não foi alterada.");
    } else text("Preferências aplicadas. O bot permanece desligado.");
  });
  bind(el("modelSave"), async () => {
    const data = await read(),
      name = el("modelName").value.trim(),
      cls = el("modelClass").value;
    if (!P.validName(name)) throw Error("Informe um nome de até 48 caracteres.");
    const item = data.book.items.find((i) => i.name.toLowerCase() === name.toLowerCase());
    if (data.book.items.some((i) => cls && i.cls === cls && i !== item))
      throw Error("Já existe um perfil vinculado a essa classe. Remova o vínculo antes de continuar.");
    if (item?.locked) throw Error("Desproteja o perfil antes de substituí-lo.");
    if (item && data.book.active === item.name && item.cls !== cls)
      throw Error("Desvincule o perfil ativo antes de mudar a classe.");
    if (item && !confirm("Substituir o perfil " + item.name + " pelas preferências atuais?")) return;
    if (
      cls &&
      !confirm(
        "Aplicar automaticamente estas preferências quando o jogo confirmar " +
          P.classes[cls] +
          "? Isso pode consumir recursos se o bot estiver ligado."
      )
    )
      return;
    if (item) Object.assign(item, { cls, settings: data.settings });
    else data.book.items.push({ name, cls, settings: data.settings });
    P.validateBook(data.book);
    await store.commit({ riftProfiles: P.identify(data).book }, data.revision);
    el("modelName").value = "";
    el("modelClass").value = "";
    text("Perfil salvo.");
  });
  let closeActions;
  /** @param {object} item Modelo. @param {string} active Perfil mostrado no painel. @returns {HTMLElement} Linha editável. */
  function model(item, active) {
    const target = active && active !== item.name ? active : "";
    const box = node("div", "");
    box.className = "modelLine";
    const label = node("div", "");
    label.append(
      node("strong", (item.favorite ? "★ " : "") + item.name),
      node("small", (P.classes[item.cls] || "Manual") + (item.locked ? " · Protegido" : ""))
    );
    const controls = node("div", "");
    controls.className = "modelControls";
    const extra = node("div", "");
    extra.className = "modelExtra";
    extra.id = "model-extra-" + item.id;
    extra.hidden = true;
    const more = node("button", "Mais ações");
    more.type = "button";
    more.className = "modelMore";
    more.setAttribute("aria-label", "Mais ações de " + item.name);
    more.title = "Mais ações";
    more.setAttribute("aria-controls", extra.id);
    more.setAttribute("aria-expanded", "false");
    const close = () => {
      extra.hidden = true;
      more.setAttribute("aria-expanded", "false");
      closeActions = null;
    };
    more.onclick = () => {
      if (!extra.hidden) return close();
      closeActions?.();
      extra.hidden = false;
      more.setAttribute("aria-expanded", "true");
      closeActions = close;
    };
    box.onkeydown = (event) => {
      if (event.key === "Escape" && !extra.hidden) {
        event.stopPropagation();
        close();
        more.focus();
      }
    };
    box.append(label, controls, extra);
    controls.append(
      button(target ? "Copiar sobre ativo" : "Aplicar", async () => {
        const { live } = await selectedModel();
        if ((live.book.active || "") !== active) throw Error("O perfil ativo mudou. Atualize o painel.");
        const next = P.applyModel(live, item.name, target);
        if (
          next.book.items.length > live.book.items.length &&
          !confirm(
            "Copiar " +
              item.name +
              " sobre " +
              live.book.active +
              "? A versão anterior ficará em " +
              next.book.items.at(-1).name +
              ". Confira a prévia antes de aplicar."
          )
        )
          return;
        review(live, next, "Aplicar " + item.name + (next.book.active ? " sobre " + next.book.active : ""));
      })
    );
    const selectedModel = async () => {
      const live = await read();
      const selected = live.book.items.find((i) => i.id === item.id);
      if (!selected || !same(selected, item))
        throw Error("O perfil mudou. Confira os dados e tente novamente.");
      return { live, selected };
    };
    extra.append(
      button("Duplicar", async () => {
        const { live, selected } = await selectedModel();
        const next = P.appendModel(live, P.single(selected));
        await store.commit({ riftProfiles: next.book }, live.revision);
        text("Cópia manual criada · " + next.book.items.at(-1).name);
      }),
      button("Exportar", async () => {
        const { selected } = await selectedModel();
        download("perfil", P.single(selected));
      })
    );
    controls.append(
      button("Editar e comparar", () => tools.open(item)),
      more
    );
    if (session?.set)
      extra.append(
        button("Usar na sessão", async () => {
          const { live, selected } = await selectedModel();
          if (
            !window.confirm(
              "Usar " +
                selected.name +
                " para todas as classes nesta sessão? Confira os limites antes de ligar o bot."
            )
          )
            return;
          await store.commit(
            { riftSessionAction: { type: "start", id: item.id, base: live.settings } },
            live.revision
          );
          cancel();
          text("Sessão temporária iniciada. Revise as opções e ligue o bot quando quiser.");
        })
      );
    const toggle = async (key) => {
      const { live, selected } = await selectedModel();
      selected[key] = !selected[key];
      await store.commit(
        {
          riftProfiles: live.book,
          ...(key === "locked" && !selected.locked ? { riftUnlockId: item.id } : {})
        },
        live.revision
      );
      text("Perfil atualizado · " + item.name);
    };
    extra.append(
      button(item.favorite ? "Desfavoritar" : "Favoritar", () => toggle("favorite")),
      button(item.locked ? "Desproteger" : "Proteger", () => toggle("locked"))
    );
    if (item.locked) return box;
    extra.append(
      button("Renomear", async () => {
        const name = window.prompt("Novo nome do perfil", item.name)?.trim();
        if (name === undefined || name === item.name) return;
        if (!P.validName(name)) throw Error("Informe um nome de até 48 caracteres.");
        const { live, selected } = await selectedModel();
        if (live.book.active === selected.name) live.book.active = name;
        selected.name = name;
        P.validateBook(live.book);
        await store.commit({ riftProfiles: live.book }, live.revision);
        text("Perfil renomeado · " + name);
      })
    );
    for (const action of item.cls ? ["Desvincular", "Excluir"] : ["Excluir"]) {
      const actionButton = button(action, async () => {
        const { live } = await selectedModel(),
          next = globalThis.structuredClone(live);
        const selected = next.book.items.find((i) => i.name === item.name);
        if (!selected) return;
        if (next.book.active === item.name) {
          next.settings = {
            ...next.book.base,
            settingsScale: live.settings.settingsScale,
            debug: live.settings.debug
          };
          next.book.active = "";
          next.book.base = null;
        }
        if (action === "Excluir") next.book.items = next.book.items.filter((i) => i !== selected);
        else selected.cls = "";
        review(live, next, action + " " + item.name);
      });
      if (action === "Excluir") actionButton.className = "modelDelete";
      extra.append(actionButton);
    }

    return box;
  }
  let journalRun = 0;
  /** Carrega somente o índice confirmado. Os valores da revisão são lidos sob demanda. */
  async function renderHistory() {
    const run = ++journalRun;
    try {
      const { riftProfileJournal } = await store.get({ riftProfileJournal: { entries: [] } });
      if (run !== journalRun) return;
      const list = el("profileVersions"),
        selected = list.value;
      const entries = riftProfileJournal.entries.filter((e) => retained(e));
      list.replaceChildren(
        ...entries.map(
          (e) => new Option(e.name + " · " + e.kind + " · " + new Date(e.at).toLocaleString("pt-BR"), e.key)
        )
      );
      if (entries.some((e) => e.key === selected)) list.value = selected;
      list.disabled = el("restoreVersion").disabled = !entries.length;
      feedback(
        el("journalStatus"),
        entries.length ? "success" : "empty",
        (entries.length ? "" : "Nenhuma revisão disponível. ") +
          (available()
            ? "Até 30 revisões por perfil por 30 dias."
            : "Sem IndexedDB. Até 30 revisões locais no total.") +
          " Exclusões podem ser recuperadas por 7 dias."
      );
    } catch {
      if (run !== journalRun) return;
      el("profileVersions").disabled = el("restoreVersion").disabled = true;
      feedback(
        el("journalStatus"),
        "error",
        "Não foi possível consultar o histórico. Reabra as configurações para tentar novamente."
      );
    }
  }
  bind(el("restoreVersion"), async () => {
    const key = el("profileVersions").value;
    const live = await read();
    const { riftProfileJournal } = await store.get({ riftProfileJournal: { entries: [] } });
    const entry = riftProfileJournal.entries.find((e) => e.key === key);
    if (!entry) throw Error("Revisão indisponível. Selecione outra versão.");
    if (!live.book.items.some((i) => i.id === entry.id) && entry.kind !== "Exclusão")
      throw Error("Recupere primeiro a revisão de exclusão desse perfil.");
    const saved = await previous(entry);
    review(live, P.restoreVersion(live, saved), "Recuperar " + entry.name);
  });
  bind(el("exportPrefs"), async () => download("preferencias", P.exportV2(await read())));
  bind(el("exportStats"), async () => {
    const rows = await window.RiftHistory.transact("read", undefined, undefined, 168);
    const { riftLedger } = await store.get({ riftLedger: { hours: [] } });
    download("estatisticas", {
      format: "rift-auto-statistics",
      schema: 1,
      created: new Date().toISOString(),
      events: rows.filter((r) => !r.sample),
      performance: rows.filter((r) => r.sample),
      hours: riftLedger.hours.filter((h) => h.at > Date.now() - 604800000)
    });
  });
  let selective = false;
  el("importPrefs").onclick = () => {
    selective = false;
    el("profileFile").click();
  };
  el("mergePrefs").onclick = () => {
    selective = true;
    el("profileFile").click();
  };
  el("profileFile").onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    cancel();
    if (!file) return;
    const merging = selective;
    tools.clearMerge();
    try {
      if (file.size > 1048576) throw Error("O arquivo excede 1 MB.");
      const raw = JSON.parse(await file.text());
      const live = await read();
      const individual = raw?.format === "rift-auto-profile";
      if (merging) {
        if (individual)
          throw Error(
            "Escolha um backup completo para mesclar. Para um perfil individual use Importar JSON."
          );
        tools.merge(live, P.identify(P.unpack(raw)));
        return;
      }
      const next = individual ? P.appendModel(live, raw) : P.importBook(raw);
      review(
        live,
        next,
        individual ? "Importar como perfil manual · " + next.book.items.at(-1).name : "Importar preferências",
        true
      );
    } catch (error) {
      text(
        error instanceof SyntaxError ? "JSON inválido. Nenhuma alteração aplicada." : error.message,
        "error"
      );
    }
  };
  for (const [buttonId, key] of [
    ["restoreMigration", "riftMigrationBackup"],
    ["restoreImport", "riftImportBackup"]
  ]) {
    bind(el(buttonId), async () => {
      const saved = await store.get({ [key]: null });
      review(await read(), P.identify(P.unpack(saved[key])), "Restaurar preferências", true);
    });
  }
  bind(el("restoreBackup"), async () => {
    const { riftUpdateBackup } = await store.get({ riftUpdateBackup: null });
    review(await read(), P.identify(P.unpack(riftUpdateBackup)), "Restaurar backup", true);
  });
  for (const [key, label] of Object.entries(names)) el("resetArea").add(new Option(label, key));
  bind(el("resetDefaults"), async () => {
    const area = el("resetArea").value,
      live = await read(),
      next = globalThis.structuredClone(live);
    for (const key of sections[area]) next.settings[key] = P.defaults[key];
    for (const field of el(area).querySelectorAll("[data-pref]"))
      delete next.settings.advanced[field.dataset.pref];
    if (next.book.active) next.book.items.find((i) => i.name === next.book.active).settings = next.settings;
    review(live, next, "Restaurar " + names[area]);
  });
  /** @param {object} s Preferências. @param {object} m Leitura recente da aba executora. */
  function warnings(s, m) {
    const found = [],
      o = s.advanced,
      any = (map) => Object.values(map).some(Boolean);
    const add = (area, label) => found.push({ area, label });
    if (s.autoFuse && !any(s.fuseSlotsEnabled) && !o.auras)
      add("forja", "Marque um tipo de equipamento para forjar.");
    if (s.autoFuse && !s.maxFuseRarity) add("forja", "O teto atual pausa todas as forjas.");
    if (s.autoEnhance && !any(s.enhanceSlotsEnabled))
      add("aprimoramento", "O aprimoramento está sem equipamentos.");
    if (s.autoStatLevelUp && !any(s.statsEnabled)) add("atributos", "Escolha um atributo para evoluir.");
    for (const stage of Object.values(C.HIGH_GEM_STAGES))
      if (s[stage.enabled] && !any(s[stage.filter]))
        add(
          "gemas",
          "Escolha as gemas para produzir " + (stage.key === "supreme" ? "Supremas." : "Prismáticas.")
        );
    const slots = C.EQUIPMENT_SLOTS;
    if (
      o.autoCraft &&
      (!slots.some((k) => o["craft_" + k]) || !Object.keys(o).some((k) => k.startsWith("craftTier_") && o[k]))
    )
      add("inventario", "A criação precisa de um tipo e uma raridade.");
    if (o.recycle && !slots.some((k) => o["recycle_" + k]))
      add("inventario", "Escolha um equipamento para reciclar.");
    const shared = slots.filter(
      (k) =>
        o.recycle &&
        o["recycle_" + k] &&
        ((s.autoFuse && s.maxFuseRarity && s.fuseSlotsEnabled[k]) ||
          (s.autoEnhance && s.enhanceSlotsEnabled[k]))
    );
    if (shared.length) add("inventario", "A reciclagem e outras automações podem disputar materiais.");
    if (
      s.autoFuse &&
      s.maxFuseRarity &&
      s.autoEnhance &&
      slots.some((k) => s.enhanceSlotsEnabled[k] && s.fuseSlotsEnabled[k])
    )
      add("forja", "Forja e aprimoramento podem disputar doadores.");
    if (m && Date.now() - m.at < 90000) {
      if (Number.isFinite(m.gold) && o.reserve > m.gold)
        add("estrategias", "Reserva maior que o saldo observado de " + value(m.gold) + " ouro.");
      if (s.autoFuse && Number.isFinite(m.forgeChance) && m.forgeChance * 100 + 1e-8 < o.minChance)
        add(
          "estrategias",
          "A tentativa observada tem " +
            value(m.forgeChance * 100) +
            "% de chance, abaixo dos " +
            o.minChance +
            "% exigidos."
        );
    }
    const list = el("profileWarnings");
    list.replaceChildren(
      ...found.map(({ area, label }) => {
        const link = node("a", names[area] + " · " + label);
        link.href = "#" + area;
        return link;
      })
    );
    if (!found.length) list.textContent = "Nenhum conflito identificado com os dados disponíveis.";
    for (const key of Object.keys(names)) {
      const link = document.querySelector('nav a[href="#' + key + '"]');
      const count = found.filter((r) => r.area === key).length;
      if (count) link.dataset.warnings = String(count);
      else delete link.dataset.warnings;
    }
  }
  /** @param {object} data Cópias disponíveis, lidas só na abertura e após mudanças. */
  function backups(data) {
    el("restoreMigration").hidden = !data.riftMigrationBackup;
    el("restoreImport").hidden = !data.riftImportBackup;
    el("backupDate").textContent = data.riftUpdateBackup
      ? "Backup antes da atualização · " +
        new Date(data.riftUpdateBackup.created ?? data.riftUpdateBackup.exportedAt).toLocaleString("pt-BR")
      : "O primeiro backup será salvo antes da próxima atualização pelo instalador.";
    el("restoreBackup").hidden = !data.riftUpdateBackup;
  }
  const backupKeys = { riftUpdateBackup: null, riftMigrationBackup: null, riftImportBackup: null };
  let backupRevision = 0;
  /** Atualiza indicadores sem carregar os backups a cada amostra do monitor. */
  async function refreshBackups() {
    const rev = ++backupRevision;
    try {
      const data = await store.get(backupKeys);
      if (rev === backupRevision) backups(data);
    } catch {
      text("Não foi possível consultar as cópias locais.", "error");
    }
  }
  /** Recarrega somente as preferências reconhecidas e a última leitura do monitor. */
  async function render() {
    const rev = ++revision;
    try {
      const [state, data] = await Promise.all([
        read(),
        store.get({ riftMonitor: null, riftTemporary: null })
      ]);
      if (rev !== revision) return;
      const { settings, book } = state,
        m = data.riftMonitor;
      el("activeModel").textContent =
        (m?.profilePending
          ? "Aguardando confirmação da classe"
          : "Em uso · " + (book.active || "Configuração geral")) +
        (m?.cls && P.classes[m.cls] ? " · " + P.classes[m.cls] : "");
      const temporary = data.riftTemporary;
      el("stopTemporary").hidden = !temporary;
      el("sessionStatus").textContent = temporary
        ? "Em uso · " + temporary.name
        : session?.set
          ? "Nenhuma sessão temporária. Escolha Usar na sessão na lista de perfis."
          : "Este navegador não oferece storage.session.";
      if (temporary) el("activeModel").textContent = "Temporário · " + temporary.name;
      if (!same(renderedItems, [book.active, book.items])) {
        closeActions = null;
        el("modelList").replaceChildren(
          ...[...book.items]
            .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite))
            .map((item) => model(item, book.active || ""))
        );
        if (!book.items.length)
          feedback(
            el("modelList"),
            "empty",
            "Nenhum perfil salvo. Dê um nome às preferências atuais e clique em Salvar perfil."
          );
        else delete el("modelList").dataset.feedback;
        renderedItems = [book.active, book.items];
      }
      warnings(
        temporary ? (book.items.find((i) => i.id === temporary.id)?.settings ?? settings) : settings,
        m
      );
    } catch (e) {
      if (rev === revision) text(e.message, "error");
    }
  }
  window.RiftStreamStorage.onChanged((changes) => {
    if (changes.riftProfileJournal) void renderHistory();
    const keys = Object.keys(changes);
    if (keys.some((k) => Object.hasOwn(backupKeys, k))) void refreshBackups();
    if (keys.some((k) => Object.hasOwn(P.keys, k) || k === "riftMonitor")) void render();
  });
  void renderHistory();
  void refreshBackups();
  void render();
})();
