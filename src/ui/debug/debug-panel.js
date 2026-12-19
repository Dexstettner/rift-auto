/** @fileoverview Console do bot por aba, sem consultas à API do jogo. */
(() => {
  const api = globalThis.browser || chrome;
  const el = (key) => document.getElementById("log" + key);
  const picker = el("Tab"),
    lines = el("Lines");
  let port,
    version = 0,
    rows = [],
    paused = null,
    connected = false,
    frame = 0;
  let retry = 0,
    attempt = 0,
    waitingForChoice = false,
    disposed = false;
  /** Cancela a tentativa agendada ao trocar de aba, sair do painel ou receber dados. */
  function cancelRetry() {
    clearTimeout(retry);
    retry = 0;
  }
  /** Repete somente a conexão local, com intervalo crescente e sem trocar o documento escolhido. */
  function schedule() {
    cancelRetry();
    if (disposed || location.hash !== "#debug" || document.hidden) return;
    const delay = Math.min(30, 2 ** Math.min(attempt++, 5));
    el("State").textContent = "Reconectando em " + delay + " s";
    retry = setTimeout(() => void refresh(true), delay * 1000);
  }
  const time = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const prefix = (r) => time.format(r.at) + " [" + r.source + "] " + (r.level === "error" ? "ERRO" : "INFO");
  /** @returns {object[]} Mensagens visíveis após busca e filtro. */
  function visible() {
    const term = el("Search").value.trim().toLowerCase(),
      level = el("Level").value;
    return (paused ?? rows).filter(
      (r) =>
        (level === "all" || level === r.level) &&
        (!term || (prefix(r) + " " + r.text).toLowerCase().includes(term))
    );
  }
  /** Mostra os itens filtrados e mantém o fim visível enquanto acompanha os registros. */
  function render() {
    frame = 0;
    const data = visible(),
      enabled = document.getElementById("debugToggle").checked;
    const follow = lines.scrollHeight - lines.scrollTop - lines.clientHeight < 24;
    const position = lines.scrollTop;
    const nodes = data.map((row) => {
      const line = document.createElement("div");
      const tag = document.createElement("span");
      line.className = row.level;
      tag.textContent = prefix(row);
      line.append(tag, document.createTextNode(row.text));
      return line;
    });
    if (!nodes.length) {
      const hint = document.createElement("p");
      hint.textContent = (paused ?? rows).length
        ? "Nenhuma mensagem corresponde ao filtro."
        : !enabled
          ? "Ative o modo DEBUG para acompanhar o bot."
          : connected
            ? "Aguardando mensagens do bot…"
            : "Conecte uma aba do RiftStream.";
      nodes.push(hint);
    }
    lines.replaceChildren(...nodes);
    lines.scrollTop = follow && !paused ? lines.scrollHeight : position;
    el("Count").textContent = data.length + " de " + (paused ?? rows).length + " mensagens";
    el("Pause").textContent = paused ? "Retomar" : "Pausar visualização";
    el("Pause").disabled = !connected;
    el("Clear").disabled = !connected || !rows.length;
    el("Copy").disabled = !data.length;
    if (connected)
      el("State").textContent = paused ? "Visualização pausada" : enabled ? "Ao vivo" : "DEBUG desligado";
  }
  /** Agrupa várias mensagens do mesmo quadro sem bloquear o jogo. */
  function update() {
    if (!frame) frame = window.requestAnimationFrame(render);
  }
  /** Encerra a conexão anterior e descarta os dados da aba selecionada. */
  function detach() {
    cancelRetry();
    const old = port;
    port = null;
    old?.disconnect();
    rows = [];
    paused = null;
    connected = false;
    el("Feedback").textContent = "";
    el("State").textContent = "Sem conexão";
    update();
  }
  /** Conecta o painel apenas ao documento principal da aba escolhida. */
  function connect() {
    version++;
    detach();
    if (!picker.value) {
      el("State").textContent = "Abra o jogo e clique em Reconectar";
      return;
    }
    el("State").textContent = "Conectando…";
    try {
      const channel = api.tabs.connect(Number(picker.value), { name: "rift-debug", frameId: 0 });
      port = channel;
      channel.onDisconnect.addListener(() => {
        void api.runtime.lastError;
        if (port !== channel) return;
        port = null;
        detach();
        schedule();
      });
      retry = setTimeout(() => {
        if (port === channel && !connected) {
          detach();
          schedule();
        }
      }, 5000);
      channel.onMessage.addListener((msg) => {
        if (channel !== port) return;
        cancelRetry();
        attempt = 0;
        connected = true;
        if (Array.isArray(msg.entries)) {
          rows = msg.entries;
          paused = null;
        } else if (msg.entry) {
          rows.push(msg.entry);
          if (rows.length > 300) rows.shift();
        }
        if (!paused) update();
      });
    } catch {
      detach();
      schedule();
    }
  }
  /** @param {boolean} [automatic] Mantém a aba escolhida nas tentativas automáticas. */
  async function refresh(automatic = false) {
    if (!automatic) attempt = 0;
    const rev = ++version;
    detach();
    if (location.hash !== "#debug") return;
    try {
      const tabs = await api.tabs.query({ url: "https://riftstream.com.br/*" });
      if (rev !== version) return;
      const last = picker.value;
      const missing = automatic && last && !tabs.some((t) => String(t.id) === last);
      picker.replaceChildren(...tabs.map((t) => new Option((t.title || "RiftStream") + " · " + t.id, t.id)));
      waitingForChoice = Boolean(missing);
      if (missing) {
        picker.prepend(new Option("Aba anterior fechada", ""));
        picker.value = "";
        el("State").textContent = "Escolha uma aba ou clique em Reconectar";
        return;
      }
      if (!tabs.length) {
        picker.append(new Option("Nenhuma aba disponível", ""));
        schedule();
        return;
      } else
        picker.value = String(
          tabs.find((t) => String(t.id) === last)?.id ?? tabs.find((t) => t.active)?.id ?? tabs[0].id
        );
      connect();
    } catch {
      if (rev === version) schedule();
    }
  }
  picker.onchange = () => {
    waitingForChoice = false;
    attempt = 0;
    connect();
  };
  el("Reconnect").onclick = () => void refresh();
  el("Search").oninput = el("Level").onchange = update;
  el("Pause").onclick = () => {
    paused = paused ? null : rows.slice();
    if (!paused) lines.scrollTop = lines.scrollHeight;
    update();
  };
  el("Clear").onclick = () => {
    try {
      port?.postMessage({ action: "clear" });
      el("Feedback").textContent = "";
    } catch {
      detach();
      schedule();
    }
  };
  el("Copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(
        visible()
          .map((r) => prefix(r) + " " + r.text)
          .join("\n")
      );
      el("Feedback").textContent = "Mensagens visíveis copiadas.";
    } catch {
      el("Feedback").textContent = "Selecione o texto e copie com Ctrl+C.";
    }
  };
  document.getElementById("debugToggle").addEventListener("change", update);
  window.RiftStreamStorage.onChanged((changes) => {
    if (changes.debug) update();
  });
  window.addEventListener("hashchange", () => void refresh());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) cancelRetry();
    else if (!disposed && !connected && location.hash === "#debug" && !waitingForChoice) void refresh(true);
  });
  window.addEventListener("pagehide", () => {
    disposed = true;
    version++;
    detach();
  });
  window.addEventListener("pageshow", (e) => {
    disposed = false;
    if (e.persisted) void refresh(true);
  });
  void refresh();
})();
