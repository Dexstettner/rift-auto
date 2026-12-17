/** @fileoverview Mantém os temporizadores apenas enquanto o painel correspondente está visível. */
(() => {
  const panels = [];
  let suspended = false;

  /** Sincroniza rotinas ao navegar, ocultar ou restaurar a página, inclusive pelo cache do navegador. */
  function sync() {
    for (const panel of panels) {
      const visible = !suspended && !document.hidden && panel.sections.includes(location.hash);
      if (visible === panel.visible) continue;
      panel.visible = visible;
      if (visible) {
        panel.timers = panel.tasks.map(([fn, ms]) => setInterval(fn, ms));
        panel.start();
      } else {
        panel.timers.forEach((id) => clearInterval(id));
        panel.timers = [];
        panel.stop();
      }
    }
  }
  /** Registra um painel uma única vez ao carregar a página.
   * @param {object} config Seções, rotinas periódicas e ações de entrada e saída.
   * @returns {Function} Permite consultar a visibilidade durante operações assíncronas.
   */
  function register(config) {
    const panel = { ...config, timers: [], visible: undefined };
    panels.push(panel);
    sync();
    return () => panel.visible;
  }
  window.addEventListener("hashchange", sync);
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("pagehide", () => {
    suspended = true;
    sync();
  });
  window.addEventListener("pageshow", () => {
    suspended = false;
    sync();
  });
  globalThis.RiftPanels = Object.freeze({ register });
})();
