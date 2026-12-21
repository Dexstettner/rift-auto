import { feedback } from "../modules/feedback.js";
/** @fileoverview Exibe releases verificadas sem interpretar HTML ou scripts vindos do GitHub. */
(() => {
  const api = globalThis.browser || chrome,
    U = globalThis.RiftUpdates;
  const current = U.installed(api.runtime.getManifest());
  const el = (id) => document.getElementById(id);
  let state = {},
    busy = false;
  el("installedVersion").textContent = current;
  el("downloadUpdate").textContent = "Baixar ZIP universal";
  el("releasePage").href = U.root;
  let sequence = 0;
  /** Lê a hora efetivamente agendada pelo worker sem reagendar ou consultar o GitHub. */
  async function nextCheck() {
    const token = ++sequence,
      output = el("nextCheck");
    if (state.auto === false) {
      output.textContent = "Verificação automática desligada";
      return;
    }
    try {
      const alarm = await api.alarms.get("rift-updates");
      if (token !== sequence) return;
      output.textContent = alarm?.scheduledTime
        ? "Próxima verificação prevista para " + new Date(alarm.scheduledTime).toLocaleString("pt-BR")
        : "Aguardando agendamento da verificação";
    } catch {
      if (token === sequence) output.textContent = "Horário da próxima verificação indisponível";
    }
  }
  /** @param {object} data Preferências e resultado do serviço local. */
  function render(data) {
    state = data || {};
    void nextCheck();
    const info = U.view(state, current);
    el("autoUpdateCheck").checked = state.auto !== false;
    el("updateChannel").value = state.beta ? "beta" : "stable";
    el("updateHours").value = String(state.hours || 6);
    el("updateHours").disabled = busy || state.auto === false;
    el("latestVersion").textContent = info.version || "—";
    el("checkedAt").textContent = state.checked ? new Date(state.checked).toLocaleString("pt-BR") : "—";
    const status = busy
      ? "Consultando preferências e releases…"
      : info.ignored
        ? "Avisos ignorados para a versão " + info.version + "."
        : info.available
          ? "Atualização disponível · " + info.version
          : info.newer
            ? "A nova versão ainda não tem um ZIP compatível."
            : !state.checked
              ? "Nenhuma verificação concluída."
              : !info.version
                ? "Nenhuma release compatível com este canal."
                : "Nenhuma versão mais recente neste canal.";
    feedback(
      el("updateStatus"),
      busy ? "loading" : state.error ? "warning" : !state.checked || !info.version ? "empty" : "success",
      status
    );
    feedback(
      el("updateError"),
      "error",
      state.error ? (state.checked ? "Exibindo a última consulta válida. " : "") + state.error : ""
    );
    el("newVersion").hidden = !info.available;
    globalThis.RiftInstallPanel?.show(info);
    el("downloadUpdate").hidden = !info.available;
    el("signatureUpdate").hidden = el("checksumUpdate").hidden = !info.available;
    el("releaseNotes").hidden = !info.version;
    el("ignoreVersion").hidden = !info.newer;
    el("ignoreVersion").textContent = info.ignored ? "Restaurar aviso" : "Ignorar esta versão";
    if (info.version) {
      const urls = U.links(info.version);
      el("releaseNotes").href = urls.notes;
      if (info.available) {
        el("downloadUpdate").href = urls.download;
        el("signatureUpdate").href = urls.download + ".sig";
        el("checksumUpdate").href = urls.download + ".sha256";
      }
    }
  }
  /** @param {string} action Operação do serviço. @param {object} options Dados locais da ação. */
  async function request(action, options = {}) {
    if (busy) return;
    busy = true;
    const controls = ["checkUpdates", "autoUpdateCheck", "updateHours", "updateChannel", "ignoreVersion"];
    for (const id of controls) el(id).disabled = true;
    feedback(
      el("updateStatus"),
      "loading",
      action === "check" ? "Consultando o GitHub…" : "Salvando preferências…"
    );
    try {
      const result = await api.runtime.sendMessage({ channel: "rift-updates", action, ...options });
      if (!result) throw Error();
      state = result;
    } catch {
      state = { ...state, error: "Serviço de atualização indisponível. Reabra as configurações." };
    } finally {
      busy = false;
      for (const id of controls) el(id).disabled = false;
      render(state);
    }
  }
  el("checkUpdates").onclick = () => request("check");
  el("ignoreVersion").onclick = () =>
    request("ignore", { version: state.release?.version, undo: U.view(state, current).ignored });
  el("autoUpdateCheck").onchange = () => request("configure", { auto: el("autoUpdateCheck").checked });
  el("updateChannel").onchange = () => request("configure", { beta: el("updateChannel").value === "beta" });
  el("updateHours").onchange = () => request("configure", { hours: Number(el("updateHours").value) });
  api.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.riftUpdates) render(changes.riftUpdates.newValue);
  });
  api.alarms?.onAlarm?.addListener((alarm) => {
    if (alarm.name === "rift-updates") void nextCheck();
  });
  api.storage.local
    .get("riftUpdates")
    .then((data) => render(data.riftUpdates))
    .catch(() => {
      feedback(
        el("updateStatus"),
        "error",
        "Não foi possível ler as preferências de atualização. Reabra as configurações."
      );
    });
})();
