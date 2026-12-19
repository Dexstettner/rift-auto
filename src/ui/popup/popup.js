/** @fileoverview Resumo local da sessão, interruptor geral e acesso às configurações. */
(async () => {
  const api = globalThis.browser || chrome;
  const el = (id) => document.getElementById(id);
  const master = el("master"),
    error = el("error");
  const current = globalThis.RiftUpdates.installed(api.runtime.getManifest());
  const flags = {
    autoFuse: "Forja",
    autoEnhance: "Aprimoramento",
    autoGemCombine: "Gemas baixas",
    autoSupremeGems: "Supremas",
    autoPrismaticGems: "Prismáticas",
    autoStatLevelUp: "Atributos"
  };
  const keys = [...Object.keys(flags), "advanced", "masterEnabled", "riftUpdates"];
  let state = {},
    started = 0;
  el("popupVersion").textContent = "v" + current;
  /** Usa o relógio absoluto para que fechar o popup não reinicie a contagem. */
  function tick() {
    const seconds = Math.max(0, Math.floor((Date.now() - started) / 1000));
    el("uptime").textContent = !state.masterEnabled
      ? "Pausado"
      : !started
        ? "—"
        : [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
            .map((v) => String(v).padStart(2, "0"))
            .join(":");
  }
  let dueling = false,
    checking = false;
  /** Consulta somente as abas do jogo enquanto o popup está aberto. Não envia requisições à arena. */
  async function checkDuels() {
    if (!api.tabs || !state.masterEnabled || checking) return;
    checking = true;
    try {
      const tabs = await api.tabs.query({ url: "https://riftstream.com.br/*" });
      const results = await Promise.all(
        tabs
          .filter((t) => !t.discarded)
          .map(async (t) => {
            let timer;
            try {
              const result = await Promise.race([
                api.tabs.sendMessage(t.id, { channel: "duels", action: "active" }),
                new Promise((resolve) => {
                  timer = setTimeout(() => resolve(null), 1200);
                })
              ]);
              return result?.active === true;
            } catch {
              return false;
            } finally {
              clearTimeout(timer);
            }
          })
      );
      dueling = results.some(Boolean);
    } catch {
      dueling = false;
    } finally {
      checking = false;
      render();
    }
  }
  /** Conta uma vez cada automação, mesmo com várias abas do jogo. */
  function render() {
    master.checked = state.masterEnabled === true;
    el("status").textContent = master.checked ? "Bot ligado" : "Bot desligado";
    const enabled = Object.keys(flags)
      .filter((k) => state[k] === true)
      .map((k) => flags[k]);
    if (state.advanced?.recycle) enabled.push("Reciclagem");
    if (state.advanced?.autoCraft) enabled.push("Criação automática");
    if (state.advanced?.autoAlchemyLevel) enabled.push("Nível de alquimia");
    if (!master.checked) dueling = false;
    if (master.checked) enabled.push("Missões");
    if (dueling) enabled.push("Duelos");
    el("automationCount").textContent = String(enabled.length);
    el("automationCount").title = enabled.join(", ") || "Nenhuma automação habilitada";
    const notice = el("updateNotice"),
      info = globalThis.RiftUpdates.view(state.riftUpdates || {}, current);
    notice.hidden = !info.available;
    if (info.available) {
      notice.textContent =
        "Nova versão v" +
        info.version +
        (globalThis.RiftUpdates.firefox
          ? " disponível · Baixar ZIP universal ↗"
          : " disponível · Atualizar agora ↗");
      notice.href = api.runtime.getURL("settings.html#atualizacoes");
    }
    tick();
  }
  el("settings").onclick = async () => {
    try {
      await api.runtime.openOptionsPage();
      window.close();
    } catch {
      error.textContent = "Não foi possível abrir as configurações.";
    }
  };
  master.onchange = async () => {
    const value = master.checked;
    master.disabled = true;
    error.textContent = "";
    try {
      await api.storage.local.set({ masterEnabled: value });
      state.masterEnabled = value;
    } catch {
      error.textContent = "Não foi possível salvar a alteração.";
    } finally {
      master.disabled = false;
      render();
    }
  };
  api.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes.riftStartedAt) started = changes.riftStartedAt.newValue || 0;
    else if (area === "local") {
      for (const k of keys) if (changes[k]) state[k] = changes[k].newValue;
    } else return;
    render();
  });
  try {
    const [prefs, session] = await Promise.all([
      api.storage.local.get(keys),
      api.storage.session.get("riftStartedAt")
    ]);
    state = prefs;
    started = session.riftStartedAt || 0;
    render();
    master.disabled = false;
    void checkDuels();
    setInterval(() => {
      tick();
      void checkDuels();
    }, 1000);
  } catch {
    error.textContent = "Não foi possível ler as opções.";
  }
})();
