/** @fileoverview Preferências de apresentação independentes do perfil e da automação. */
import { setupShortcuts } from "./shortcuts.js";
const prefix = "riftLayout.";
/** @param {Window} win Janela de configurações. @param {Function} warn Avisa sobre falhas de persistência.
 * @returns {object} Preferências por chave, com fallback em memória e sincronização entre janelas. */
export function layoutPreferences(win, warn) {
  const values = new Map();
  /** @param {string} name Opção ou rota conhecida. @returns {boolean} Valor efetivo. */
  function read(name) {
    if (!values.has(name)) {
      try {
        values.set(name, win.localStorage.getItem(prefix + name) === "1");
      } catch {
        warn();
      }
    }
    return values.get(name) === true;
  }
  /** @param {string} name Preferência local. @param {boolean} enabled Estado selecionado. */
  function write(name, enabled) {
    values.set(name, enabled);
    try {
      if (enabled) win.localStorage.setItem(prefix + name, "1");
      else win.localStorage.removeItem(prefix + name);
    } catch {
      warn();
    }
  }
  /** @param {StorageEvent} event Mudança externa. @returns {boolean} Alguma preferência conhecida mudou. */
  function invalidate(event) {
    if (event.key === null) {
      values.clear();
      return true;
    }
    return event.key.startsWith(prefix) && values.delete(event.key.slice(prefix.length));
  }
  return { read, write, invalidate };
}
/** @param {Document} doc Página de configurações. @param {Window} win Janela desta página. */
export function setupLayout(doc, win) {
  const links = [...doc.querySelectorAll("#menuGroups a")];
  if (!links.length) return;
  const el = (id) => doc.getElementById(id);
  const favorites = el("navFavorites"),
    menu = el("menuToggle"),
    top = el("backToTop");
  const prefs = layoutPreferences(win, () => {
    const notice = el("layoutNotice");
    notice.hidden = false;
    notice.textContent =
      "Preferências de navegação indisponíveis no armazenamento. Mudanças valem apenas nesta página.";
  });
  let previous = null,
    noticeTimer;
  /** @param {string} key Preferência modificada diretamente nesta aba. */
  function toggle(key) {
    el("undoNotice").textContent = "";
    const before = prefs.read(key);
    prefs.write(key, !before);
    previous = { key, before };
    render();
  }
  const syncKeys = setupShortcuts(doc, win, prefs, () => {
    if (!previous) return false;
    prefs.write(previous.key, previous.before);
    previous = null;
    render();
    const notice = el("undoNotice");
    notice.textContent = "Alteração de navegação desfeita.";
    win.clearTimeout(noticeTimer);
    noticeTimer = win.setTimeout(() => {
      notice.textContent = "";
    }, 3000);
    return true;
  });
  const groups = [...doc.querySelectorAll("nav .navGroup")].map((group) => {
    const heading = group.querySelector("span");
    const key = "group." + (group.querySelector("a")?.hash.slice(1) || "favorites");
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "groupToggle";
    button.textContent = heading.textContent;
    button.onclick = () => toggle(key);
    heading.replaceWith(button);
    return { group, key, button };
  });
  const rows = links.map((link) => {
    const group = link.parentElement,
      row = doc.createElement("div"),
      star = doc.createElement("button");
    const key = "favorite." + link.hash.slice(1);
    row.className = "navRow";
    star.type = "button";
    star.className = "navStar";
    star.setAttribute("aria-label", "Favorito · " + link.firstChild.textContent.trim());
    star.onclick = () => {
      toggle(key);
      const target = star.getClientRects().length ? star : menu;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest" });
    };
    link.replaceWith(row);
    row.append(link, star);
    return { key, group, row, star };
  });
  /** Move o próprio link para preservar alertas, foco e identificadores únicos. */
  function render() {
    const collapsed = prefs.read("collapsed");
    const focused = doc.activeElement;
    doc.body.classList.toggle("menuCollapsed", collapsed);
    menu.setAttribute("aria-expanded", String(!collapsed));
    menu.title = collapsed ? "Abrir menu" : "Recolher menu";
    menu.setAttribute("aria-label", menu.title);
    el("menuGroups").hidden = el("settingFinder").hidden = collapsed;
    const following = new Map();
    for (let i = rows.length - 1; i >= 0; i--) {
      const { key, group, row, star } = rows[i];
      const pinned = prefs.read(key);
      star.setAttribute("aria-pressed", String(pinned));
      star.title = pinned ? "Remover dos favoritos" : "Adicionar aos favoritos";
      star.textContent = pinned ? "★" : "☆";
      const target = pinned ? favorites : group;
      if (row.parentElement !== target) target.insertBefore(row, following.get(target) ?? null);
      following.set(target, row);
    }
    for (const { group, key, button } of groups) {
      const folded = prefs.read(key) && !(collapsed && group === favorites);
      button.setAttribute("aria-expanded", String(!folded));
      const children = group.querySelectorAll(".navRow");
      group.hidden = !children.length;
      for (const row of children) row.hidden = folded;
    }
    if (focused?.closest("nav") && focused !== doc.activeElement) {
      (focused.getClientRects().length ? focused : menu).focus({ preventScroll: true });
    }
  }
  menu.onclick = () => {
    toggle("collapsed");
  };

  win.addEventListener("storage", (event) => {
    if (prefs.invalidate(event)) {
      if (event.key === null || event.key === prefix + previous?.key) previous = null;
      syncKeys();
      render();
    }
  });
  const updateTop = () => {
    top.hidden = win.scrollY < 300;
  };
  top.onclick = () => {
    win.scrollTo({
      top: 0,
      behavior: win.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
    });
    (doc.querySelector(".navScroll") || menu.closest("nav")).scrollTop = 0;
    menu.focus({ preventScroll: true });
  };
  win.addEventListener("scroll", updateTop, { passive: true });
  render();
  updateTop();
}
