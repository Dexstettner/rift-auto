/** @fileoverview Busca local nos títulos e nomes estáticos das configurações. */
(() => {
  const box = document.getElementById("settingFinder"),
    input = document.getElementById("settingQuery"),
    results = document.getElementById("settingResults");
  const index = [];
  /** @param {string} s Texto localizado. @returns {string} Termos sem acentos. */
  const normalize = (s) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  for (const section of document.querySelectorAll("main section")) {
    const area = section.querySelector("h2").textContent.trim();
    let group = "";
    for (const node of section.querySelectorAll(
      "h2,h3,legend,label,strong,button:not(.hint),select[aria-label],input[aria-label]"
    )) {
      if (node.closest(".explain,.info-wrap,[hidden]:not(section)") || node.matches("input[type=hidden]"))
        continue;
      const clone = node.cloneNode(true);
      clone.querySelectorAll("select,.info-wrap,.explain,button").forEach((child) => child.remove());
      const name = node.matches("input,select")
        ? node.getAttribute("aria-label")
        : clone.textContent.trim().replace(/\s+/g, " ");
      if (!name || name.length > 100) continue;
      if (node.tagName === "H3") group = name;
      const context = [area, group].filter((x) => x && x !== name).join(" · ");
      index.push({ name, context, node, section, key: normalize(context + " " + name) });
    }
  }
  /** @param {object} item Destino do foco, sem acionar a opção. */
  function choose(item) {
    results.hidden = true;
    input.value = "";
    const reveal = () => {
      const node = item.node;
      if (node.tabIndex < 0) node.setAttribute("tabindex", "-1");
      node.focus({ preventScroll: true });
      node.scrollIntoView({ block: "center" });
      node.classList.add("foundSetting");
      setTimeout(() => node.classList.remove("foundSetting"), 2400);
    };
    const hash = "#" + item.section.id;
    if (location.hash === hash) reveal();
    else {
      window.addEventListener("hashchange", reveal, { once: true });
      location.hash = hash;
    }
  }
  /** Mantém as opções em ordem de relevância, com preferência por correspondências no nome. */
  function search() {
    const query = normalize(input.value);
    results.hidden = !query;
    if (!query) return;
    const terms = query.split(/\s+/);
    const matches = index.filter((item) => terms.every((t) => item.key.includes(t)));
    matches.sort(
      (a, b) => Number(normalize(b.name).includes(query)) - Number(normalize(a.name).includes(query))
    );
    results.replaceChildren();
    for (const item of matches) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = item.name;
      if (item.context) {
        const hint = document.createElement("small");
        hint.textContent = item.context;
        button.append(hint);
      }
      button.onclick = () => choose(item);
      results.append(button);
    }
    if (!matches.length) results.textContent = "Nenhuma configuração encontrada.";
  }
  input.oninput = input.onfocus = search;
  box.onkeydown = (e) => {
    if (e.key === "Escape") {
      input.value = "";
      input.focus();
      results.hidden = true;
    }
    if (results.hidden) return;
    if (e.key === "Enter" && e.target === input) {
      results.firstElementChild?.click();
      e.preventDefault();
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next =
        e.target === input
          ? results.firstElementChild
          : e.key === "ArrowDown"
            ? e.target.nextElementSibling
            : e.target.previousElementSibling || input;
      next?.focus();
    }
  };
  box.onfocusout = (e) => {
    if (!box.contains(e.relatedTarget)) results.hidden = true;
  };
  document.addEventListener("pointerdown", (e) => {
    if (!box.contains(e.target)) results.hidden = true;
  });
})();
