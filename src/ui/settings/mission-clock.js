/** @fileoverview Renovação diária da última leitura do monitor, sem consultar o jogo. */
(() => {
  const storage = window.RiftStreamStorage;
  const clocks = document.querySelectorAll(".resetClock");
  let reset = 0,
    revision = 0;
  /** @param {number} at Instante absoluto da API. @param {number} now Relógio local.
   * @returns {string} Tempo restante ou estado de espera. */
  function remaining(at, now) {
    if (!Number.isFinite(at) || at <= 0) return "Aguardando o horário de renovação das missões.";
    const seconds = Math.ceil((at - now) / 1000);
    if (seconds <= 0) return "Renovação diária prevista atingida. Aguardando nova leitura do jogo.";
    const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
    return "Missões diárias · renovação em " + time + " · " + new Date(at).toLocaleString("pt-BR");
  }
  /** Recalcula pelo horário absoluto mesmo após suspensão do navegador. */
  function tick() {
    const text = remaining(reset, Date.now());
    for (const clock of clocks) clock.textContent = text;
  }
  storage.onChanged((changes) => {
    if (!changes.riftMonitor) return;
    revision++;
    reset = changes.riftMonitor.newValue?.missionResetAt;
    tick();
  });
  storage.get({ riftMonitor: null }).then(({ riftMonitor }) => {
    if (!revision) {
      reset = riftMonitor?.missionResetAt;
      tick();
    }
  });
  globalThis.RiftPanels.register({
    sections: ["", "#atributos", "#debug", "#monitor"],
    tasks: [[tick, 1000]],
    start: tick,
    stop() {}
  });
})();
