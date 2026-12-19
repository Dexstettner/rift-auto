/** @fileoverview Diagnóstico local somente para leitura. Não grava nem transmite o conteúdo. */
(() => {
  const api = globalThis.browser || chrome;
  const el = (id) => document.getElementById(id);
  /** @param {unknown} value Dados JSON. @returns {unknown} Cópia com chaves em ordem estável. */
  function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((k) => [k, canonical(value[k])])
      );
    return value;
  }
  /** @param {unknown} value Dados a comparar. @returns {Promise<string>} Identificador curto para conferência. */
  async function fingerprint(value) {
    const bytes = new TextEncoder().encode(JSON.stringify(canonical(value)));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest).slice(0, 8), (n) => n.toString(16).padStart(2, "0")).join("");
  }
  /** @returns {Promise<string>} Versão, origem e indicadores sem dados brutos ou credenciais. */
  async function summary() {
    const [prefs, events] = await Promise.all([
      api.storage.local.get(null),
      globalThis.RiftHistory.transact("read", undefined, undefined, 168)
    ]);
    const rows = events.filter((r) => !r.sample);
    for (const k of [
      "riftHandoff",
      "riftRateUntil",
      "riftPresetChange",
      "masterEnabled",
      "riftVersion",
      "riftUpdates",
      "riftLedger",
      "riftMonitor"
    ])
      delete prefs[k];
    const [settings, history] = await Promise.all([fingerprint(prefs), fingerprint(rows)]);
    return [
      "Rift Auto " + globalThis.RiftUpdates.installed(api.runtime.getManifest()),
      "ID da extensão · " + api.runtime.id,
      "Preferências · " + Object.keys(prefs).length + " chaves · " + settings,
      "Histórico de 7 dias · " + rows.length + " chamadas · " + history,
      "Última chamada · " + (rows.length ? new Date(rows.at(-1).at).toLocaleString("pt-BR") : "—")
    ].join("\n");
  }
  el("inspectData").onclick = async () => {
    el("inspectData").disabled = true;
    el("copyStatus").textContent = "";
    el("copyData").hidden = true;
    el("localSummary").textContent = "Conferindo dados locais…";
    try {
      el("localSummary").textContent = await summary();
      el("copyData").hidden = false;
    } catch {
      el("localSummary").textContent = "Falha ao ler os dados. Reabra as configurações e tente novamente.";
    } finally {
      el("inspectData").disabled = false;
    }
  };
  el("copyData").onclick = async () => {
    try {
      await navigator.clipboard.writeText(el("localSummary").textContent);
      el("copyStatus").textContent = "Resumo copiado.";
    } catch {
      el("copyStatus").textContent = "Selecione o resumo e copie com Ctrl+C.";
    }
  };
})();
