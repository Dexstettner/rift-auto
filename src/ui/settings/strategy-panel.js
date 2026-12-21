/** @fileoverview Controles compartilhados com o contrato de preferências. */
(() => {
  const { actions, goals, slots } = window.RiftProfiles,
    store = window.RiftStreamStorage;
  const el = (id) => document.getElementById(id);
  const tiers = Object.entries(window.RiftStreamConstants.RARITY_LABELS).filter(
    ([k]) => +k > 0 && +k !== 5 && +k <= 8
  );
  /** @param {HTMLElement} root Grupo. @param {string} key Preferência. @param {string} name Rótulo. @param {Array|number} [choices] Opções ou teto. @param {string} [tip] Ajuda. */
  function field(root, key, name, choices = 1e12, tip) {
    const label = document.createElement("label"),
      input = document.createElement(Array.isArray(choices) ? "select" : "input");
    input.dataset.pref = key;
    if (Array.isArray(choices)) for (const [v, t] of choices) input.add(new Option(t, v));
    else if (!choices) input.type = "checkbox";
    else {
      input.type = "number";
      input.min = key.startsWith("rank_") ? 1 : 0;
      input.max = choices;
      input.value = key.startsWith("rank_") ? Object.keys(actions).indexOf(key.slice(5)) + 1 : 0;
    }
    const field = document.createElement("div"),
      caption = document.createElement("span");
    input.id = "strategy-" + key;
    label.htmlFor = input.id;
    label.textContent = name;
    const toggle = input.type === "checkbox";
    field.className = toggle ? "stockCheck" : "settingField";
    caption.className = "settingCaption";
    const text =
      tip ??
      (key.startsWith("goal")
        ? "Pausa esta automação ao atingir a meta. Zero desativa a meta."
        : key.startsWith("chance_")
          ? "Vale a maior chance mínima entre esta peça e a regra geral. Zero mantém a regra geral."
          : "Global usa o limite geral. Um limite por equipamento só pode restringir o teto geral.");
    const help = window.RiftHelp.create(input, name, text);
    if (toggle) {
      input.setAttribute("role", "switch");
      field.append(input, label, help);
    } else {
      caption.append(label, help);
      field.append(caption, input);
    }
    root.append(field);
  }
  for (const [k, name] of Object.entries(actions))
    field(
      el("ranks"),
      "rank_" + k,
      name,
      Object.keys(actions).length,
      "Prioridade de 1 a " + Object.keys(actions).length
    );
  const policy = el("policy");
  field(
    policy,
    "reservePriority",
    "Reservar materiais por prioridade",
    0,
    "Guarda peças elegíveis mesmo sem lote completo, inclusive durante pausas."
  );
  field(
    policy,
    "saveLuck",
    "Poupar pergaminhos de sorte",
    0,
    "Impede o uso na forja e nas gemas. A Biblioteca segue suas próprias regras."
  );
  field(
    policy,
    "forgeOrder",
    "Ordenar forja",
    ["Inventário", "Menor custo", "Maior chance base + bônus", "Maior bônus", "Mais perto da meta"].map(
      (v, i) => [i, v]
    ),
    "Usa as regras e o histórico disponíveis na aba. Sem meta, prioriza a maior raridade."
  );
  field(
    policy,
    "shieldPrice",
    "Biblioteca a partir de (ouro)",
    1e12,
    "Filtra as proteções habilitadas pelo custo estimado. Zero mantém as regras atuais."
  );
  field(
    policy,
    "lossLimit",
    "Pausar após perdas seguidas",
    100,
    "Perdas da Forja Superior na sessão, inclusive protegidas, por personagem e perfil. Sem ID, personagens da mesma classe compartilham a contagem. Zero desativa a pausa."
  );
  for (const [k, name] of Object.entries(slots)) {
    const row = document.createElement("div");
    el("gearRules").append(row);
    const common = [[-1, "Global"]];
    field(row, "maxFuseRarity_" + k, name + " · forjar até", [...common, [0, "Pausar"], ...tiers]);
    if (k !== "cosmetic")
      field(row, "maxDonorRarity_" + k, "Doadores até", [
        ...common,
        ...Object.entries(window.RiftStreamConstants.RARITY_LABELS).filter(([v]) => +v <= 8)
      ]);
    field(row, "chance_" + k, "Chance mínima (%)", 100);
  }
  for (const [k, name] of Object.entries(goals))
    field(el("targets"), k, name, k === "goalForge" ? [[0, "Desativada"], ...tiers] : 1e12);
  let profiles = [],
    completed = {};
  const show = (records) => {
    el("completedGoals").textContent =
      Object.entries(records || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([key, time]) => {
          const parts = key.split("/"),
            v = parts.pop(),
            goal = parts.pop();
          return (
            [
              parts[0],
              profiles.find((i) => (i.scope ?? i.name) === parts.slice(1).join("/"))?.name ??
                parts.slice(1).join("/")
            ]
              .filter(Boolean)
              .join(" · ") +
            " · " +
            goals[goal] +
            " · " +
            v +
            " · " +
            new Date(time).toLocaleString("pt-BR")
          );
        })
        .join("\n") || "Nenhuma meta concluída.";
  };
  store.onChanged((c) => {
    if (c.riftGoals) completed = c.riftGoals.newValue;
    if (c.riftProfiles) profiles = c.riftProfiles.newValue?.items ?? [];
    if (c.riftProfiles || c.riftGoals) show(completed);
  });
  void store.get({ riftGoals: {}, riftProfiles: null }).then((d) => {
    profiles = d.riftProfiles?.items ?? [];
    completed = d.riftGoals;
    show(completed);
  });
  el("clearGoals").onclick = () => {
    if (confirm("Reativar automações pausadas por metas em todos os perfis?"))
      void store.set({ riftGoals: {} }).catch(store.report);
  };
  el("resumeForge").onclick = async () => {
    if (!confirm("Zerar as perdas de forja de todos os personagens e perfis nesta sessão?")) return;
    const button = el("resumeForge");
    button.disabled = true;
    try {
      const result = await (globalThis.browser || chrome).runtime.sendMessage({
        channel: "rift-reset-forge"
      });
      if (!result?.ok) throw Error("Falha ao zerar sequências");
      button.textContent = "Sequências zeradas · zerar novamente";
    } catch {
      button.textContent = "Falha ao zerar · tentar novamente";
    } finally {
      button.disabled = false;
    }
  };
})();
