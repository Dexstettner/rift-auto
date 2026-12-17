/** @fileoverview Ajuda contextual por teclado e ponteiro. */
(() => {
  let shown;
  /** Fecha o balão ativo sem alterar o valor da opção ao lado. */
  function hide() {
    shown?.classList.remove("show");
    shown = null;
  }

  /** @param {HTMLElement} wrap Âncora do balão. Ajusta as bordas ao tamanho da janela. */
  function explain(wrap) {
    hide();
    shown = wrap;
    wrap.classList.add("show");
    const tip = wrap.lastElementChild;
    tip.style.left = "0";
    tip.style.bottom = "calc(100% + 8px)";
    tip.style.top = "auto";
    const rect = tip.getBoundingClientRect(),
      scale = rect.width / tip.offsetWidth || 1;
    tip.style.left = Math.min(0, (document.documentElement.clientWidth - rect.right - 12) / scale) + "px";
    if (rect.top < 8) {
      tip.style.bottom = "auto";
      tip.style.top = "calc(100% + 8px)";
    }
  }
  for (const button of document.querySelectorAll(".hint")) {
    const wrap = button.parentElement;
    for (const event of ["mouseenter", "focus", "click"]) button.addEventListener(event, () => explain(wrap));
    button.addEventListener("mouseleave", () => {
      if (document.activeElement !== button && shown === wrap) hide();
    });
    button.addEventListener("blur", () => {
      if (shown === wrap) hide();
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
  });
  document.addEventListener("pointerdown", (e) => {
    if (!shown?.contains(e.target)) hide();
  });
  window.addEventListener("resize", hide);
})();
