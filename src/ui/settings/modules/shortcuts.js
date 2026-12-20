/** @fileoverview Teclas locais do painel. Nenhuma ação executa uma operação do jogo. */
const routes = ["visao", "perfis", "inventario", "estatisticas"];
/** @param {KeyboardEvent} event Evento recebido após os controles.
 * @param {boolean} single Autoriza atalhos de caractere único.
 * @returns {string|null} Comando ou rota. */
export function shortcut(event, single) {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.ctrlKey ||
    event.metaKey ||
    event.getModifierState?.("AltGraph") ||
    event.target?.isContentEditable ||
    event.target?.closest?.(
      'input, select, textarea, [role="textbox"], [role="combobox"], [role="searchbox"], dialog, [aria-modal="true"]'
    )
  )
    return null;
  if (event.altKey && event.shiftKey) {
    if (event.code === "KeyF") return "search";
    if (event.code === "KeyZ") return "undo";
    const digit = /^Digit([1-4])$/.exec(event.code);
    return digit ? routes[Number(digit[1]) - 1] : null;
  }
  if (!single || event.altKey) return null;
  if (event.key === "/") return "search";
  if (event.key === "?") return "help";
  return null;
}
/** @param {Element} node Resultado da busca. Expande somente os ancestrais pertinentes. */
export function expandDetails(node) {
  const chain = [];
  for (let parent = node.closest("details"); parent; parent = parent.parentElement?.closest("details"))
    chain.push(parent);
  for (const panel of chain.reverse()) panel.open = true;
}
/** @param {Document} doc Página do painel. @param {Window} win Janela atual.
 * @param {object} prefs Preferências da interface. @param {Function} undo Desfaz uma mudança visual local.
 * @returns {Function} Atualiza a preferência de atalhos após uma alteração em outra aba. */
export function setupShortcuts(doc, win, prefs, undo) {
  const el = (id) => doc.getElementById(id);
  const help = el("shortcutHelp"),
    input = el("settingQuery"),
    box = el("settingFinder"),
    single = el("singleKeys");
  const sync = () => {
    single.checked = !prefs.read("disableKeys");
    input.setAttribute("aria-keyshortcuts", single.checked ? "/ Alt+Shift+F" : "Alt+Shift+F");
    el("showShortcuts").setAttribute("aria-keyshortcuts", single.checked ? "?" : "");
  };
  single.onchange = () => {
    prefs.write("disableKeys", !single.checked);
    sync();
  };
  el("showShortcuts").onclick = () => help.showModal();
  sync();
  let returnTo;
  const dismiss = () => {
    if (doc.body.classList.contains("menuCollapsed")) box.hidden = true;
    returnTo = null;
  };
  box.addEventListener("focusout", (event) => {
    if (!box.contains(event.relatedTarget)) dismiss();
  });
  box.addEventListener("keydown", (event) => {
    if (
      event.key !== "Escape" ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.defaultPrevented
    )
      return;
    event.preventDefault();
    input.value = "";
    el("settingResults").hidden = true;
    const target = returnTo?.getClientRects().length ? returnTo : el("menuToggle");
    dismiss();
    target.focus();
  });
  doc.addEventListener("keydown", (event) => {
    const command = shortcut(event, single.checked);
    if (!command || help.open || doc.querySelector("dialog[open], [aria-modal=true]:not([hidden])")) return;
    if (command === "undo") {
      if (undo()) event.preventDefault();
      return;
    }
    event.preventDefault();
    if (command === "help") {
      help.showModal();
      return;
    }
    if (command === "search") {
      returnTo = doc.activeElement === doc.body ? null : doc.activeElement;
      box.hidden = false;
      input.focus({ preventScroll: true });
      input.select();
      input.scrollIntoView({ block: "center" });
      return;
    }
    const hash = "#" + command;
    const focusHeading = () => {
      if (win.location.hash !== hash) return;
      const title = el(command).querySelector("h2");
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
      title.scrollIntoView({ block: "start" });
    };
    if (win.location.hash === hash) focusHeading();
    else {
      win.addEventListener("hashchange", focusHeading, { once: true });
      win.location.hash = hash;
    }
  });
  return sync;
}
