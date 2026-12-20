/** @fileoverview Ajuda contextual compartilhada por opções estáticas e geradas. */
(() => {
  let shown, closing;
  /** Cancela o fechamento ao cruzar o espaço entre o botão e a descrição. */
  function keepOpen() {
    clearTimeout(closing);
  }
  /** Fecha o balão ativo sem alterar o controle associado. */
  function hide() {
    keepOpen();
    if (!shown) return;
    const tip = shown.lastElementChild;
    if (tip.hidePopover && tip.isConnected && tip.matches(":popover-open")) tip.hidePopover();
    shown.classList.remove("show");
    shown = null;
  }
  /** @param {HTMLElement} wrap Grupo de ajuda. Posiciona em pixels da janela, compensando o zoom do painel. */
  function explain(wrap) {
    keepOpen();
    if (shown === wrap) return;
    hide();
    shown = wrap;
    const tip = wrap.lastElementChild;
    wrap.classList.add("show");
    if (tip.showPopover) {
      tip.setAttribute("popover", "manual");
      tip.showPopover();
    }
    tip.scrollTop = 0;
    position(wrap);
  }
  /** @param {HTMLElement} wrap Âncora ativa. Mantém a ajuda junto ao botão durante a rolagem por teclado. */
  function position(wrap) {
    const anchor = wrap.firstElementChild.getBoundingClientRect();
    const tip = wrap.lastElementChild;
    const margin = 12,
      gap = 8;
    const { clientWidth: width, clientHeight: height } = document.documentElement;
    tip.style.left = tip.style.top = "0px";
    const scale = wrap.getBoundingClientRect().width / wrap.offsetWidth || 1;
    tip.style.maxWidth = (width - 2 * margin) / scale + "px";
    const above = anchor.top - gap - margin,
      below = height - anchor.bottom - gap - margin;
    tip.style.maxHeight = Math.max(above, below) / scale + "px";
    const rect = tip.getBoundingClientRect();
    const left = Math.max(
      margin,
      Math.min(anchor.left + (anchor.width - rect.width) / 2, width - margin - rect.width)
    );
    const top = rect.height <= above || above > below ? anchor.top - gap - rect.height : anchor.bottom + gap;
    tip.style.left = (left - rect.left) / scale + "px";
    tip.style.top = (top - rect.top) / scale + "px";
  }
  /** @param {HTMLButtonElement} button Ícone de ajuda, independente do rótulo. */
  function bind(button) {
    const wrap = button.parentElement;
    for (const event of ["mouseenter", "focus", "click"]) button.addEventListener(event, () => explain(wrap));
    const tip = wrap.lastElementChild;
    const leave = () => {
      if (shown !== wrap || document.activeElement === button) return;
      keepOpen();
      closing = setTimeout(() => {
        if (shown === wrap && document.activeElement !== button) hide();
      }, 250);
    };
    button.addEventListener("mouseleave", leave);
    tip.addEventListener("mouseenter", () => {
      if (shown === wrap) keepOpen();
    });
    tip.addEventListener("mouseleave", leave);
    button.addEventListener("keydown", (event) => {
      if (
        shown !== wrap ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.isComposing ||
        event.defaultPrevented ||
        tip.scrollHeight <= tip.clientHeight
      )
        return;
      const distances = {
        ArrowUp: -36,
        ArrowDown: 36,
        PageUp: -tip.clientHeight,
        PageDown: tip.clientHeight,
        Home: -tip.scrollHeight,
        End: tip.scrollHeight
      };
      if (!Object.hasOwn(distances, event.key)) return;
      event.preventDefault();
      tip.scrollTop += distances[event.key];
    });
    button.addEventListener("blur", () => {
      if (shown === wrap) hide();
    });
  }
  /** @param {HTMLElement} control Campo identificado. @param {string} name Rótulo.
   * @param {string} text Ajuda. @returns {HTMLElement} Grupo com botão e descrição acessível. */
  function create(control, name, text) {
    const wrap = document.createElement("span"),
      button = document.createElement("button"),
      tip = document.createElement("span");
    wrap.className = "explain";
    button.type = "button";
    button.className = "hint";
    button.textContent = "i";
    button.setAttribute("aria-label", "Ajuda sobre " + name);
    tip.id = "tip-" + control.id;
    tip.setAttribute("role", "tooltip");
    tip.textContent = text;
    const existing = control.getAttribute("aria-describedby")?.split(/\s+/) ?? [];
    control.setAttribute("aria-describedby", [...new Set([...existing, tip.id])].join(" "));
    button.setAttribute("aria-describedby", tip.id);
    wrap.append(button, tip);
    bind(button);
    return wrap;
  }
  window.RiftHelp = { create };
  for (const button of document.querySelectorAll(".hint")) bind(button);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !e.isComposing) hide();
  });
  document.addEventListener("pointerdown", (e) => {
    if (!shown?.contains(e.target)) hide();
  });
  window.addEventListener("resize", hide);
  window.addEventListener(
    "scroll",
    (e) => {
      if (!shown || e.target === shown.lastElementChild) return;
      const button = shown.firstElementChild;
      const rect = button.getBoundingClientRect();
      if (
        document.activeElement === button &&
        rect.bottom > 0 &&
        rect.top < document.documentElement.clientHeight
      )
        position(shown);
      else hide();
    },
    true
  );
  window.addEventListener("hashchange", hide);
})();
