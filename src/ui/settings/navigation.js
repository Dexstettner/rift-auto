/** @fileoverview Navegação persistente, versão e confirmação da atualização. */
import { setupLayout } from "./modules/layout.js";
(() => {
  const api = globalThis.browser || chrome;
  const U = globalThis.RiftUpdates,
    current = U.installed(api.runtime.getManifest());
  const el = (id) => document.getElementById(id);
  const sections = [...document.querySelectorAll("main section")];
  const key = "riftLastSection";
  el("settingsVersion").textContent = "v" + current;
  /** @param {string|null} hash Rota antiga ou atual. @returns {string|null} Destino canônico. */
  const canonical = (hash) => (hash === "#geral" ? "#atributos" : hash);
  /** Restaura apenas se a URL não apontar explicitamente para outra seção. */
  function restore() {
    if (location.hash) return;
    try {
      const hash = canonical(localStorage.getItem(key));
      if (sections.some((s) => "#" + s.id === hash)) location.replace(hash);
    } catch {
      /* O armazenamento local pode estar bloqueado. */
    }
  }
  /** Seleciona a seção indicada pela URL e memoriza a última seção válida. */
  function navigate() {
    const hash = canonical(location.hash);
    if (hash !== location.hash) location.replace(hash);
    const active = sections.find((s) => "#" + s.id === hash) || sections[0];
    for (const section of sections) section.hidden = section !== active;
    for (const link of document.querySelectorAll("nav a")) {
      if (link.hash === "#" + active.id) {
        link.setAttribute("aria-current", "page");
        const nav = link.closest(".navScroll") || link.closest("nav");
        if (link.getClientRects().length && nav.scrollHeight > nav.clientHeight) {
          const edge = link.getBoundingClientRect(),
            top = el("settingFinder").getBoundingClientRect().bottom;
          if (edge.top < top || edge.bottom > nav.getBoundingClientRect().bottom)
            link.scrollIntoView({ block: "center" });
        }
      } else link.removeAttribute("aria-current");
    }
    if (location.hash)
      try {
        localStorage.setItem(key, "#" + active.id);
      } catch {}
    window.scrollTo(0, 0);
  }
  el("skipToPanel").onclick = () => {
    const title = sections.find((section) => !section.hidden)?.querySelector("h2");
    if (!title) return;
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    title.scrollIntoView({ block: "start" });
  };
  const power = el("power");
  let revision = 0;
  power.onclick = async () => {
    if (power.disabled) return;
    power.disabled = true;
    const enabled = power.ariaPressed !== "true";
    const start = revision;
    try {
      await window.RiftStreamStorage.set({ masterEnabled: enabled });
      if (start === revision) showStatus(enabled);
    } catch {
      window.alert("Não foi possível alterar o estado do bot.");
    } finally {
      power.disabled = false;
    }
  };
  /** @param {boolean} enabled Estado compartilhado com o popup. */
  function showStatus(enabled) {
    revision++;
    const badge = power;
    badge.ariaPressed = String(!!enabled);
    badge.title = enabled ? "Desligar bot" : "Ligar bot";
    badge.textContent = enabled ? "Bot ligado" : "Bot desligado";
    badge.classList.toggle("on", !!enabled);
  }
  let noticeTimer,
    noticeChanged = false;
  /** Concede tempo de leitura apenas enquanto a página estiver visível. */
  function scheduleDismiss() {
    window.clearTimeout?.(noticeTimer);
    if (!document.hidden && !el("upgradeNotice").hidden)
      noticeTimer = window.setTimeout?.(() => el("dismissUpgrade").onclick(), 12000);
  }
  document.addEventListener?.("visibilitychange", scheduleDismiss);
  /** @param {object} data Registro criado pelo worker após uma atualização. */
  function showNotice(data) {
    const banner = el("upgradeNotice");
    banner.hidden = !(
      data?.notice &&
      data.current === current &&
      U.parse(data.from) &&
      U.compare(current, data.from) > 0
    );
    if (banner.hidden) {
      scheduleDismiss();
      return;
    }
    el("upgradeVersions").textContent = "v" + data.from + " → v" + current;
    el("upgradeNotes").href = U.links(current).notes;
    el("dismissUpgrade").onclick = async () => {
      banner.hidden = true;
      scheduleDismiss();
      try {
        await api.storage.local.set({ riftVersion: { ...data, notice: false } });
      } catch {
        window.RiftStreamStorage?.report?.(Error("Falha ao fechar o aviso de atualização."));
      }
    };
    scheduleDismiss();
  }
  setupLayout(document, window);
  restore();
  if (!sections.some((s) => "#" + s.id === canonical(location.hash)) && sections[0]?.id === "visao")
    location.replace("#visao");
  navigate();
  window.addEventListener("hashchange", navigate);
  // O salto nativo para o fragmento inicial pode ocorrer depois de navigate().
  // Preserve o foco do usuário se ele já começou a interagir durante a carga.
  window.addEventListener(
    "load",
    () =>
      window.requestAnimationFrame(() => {
        if (document.activeElement === document.body && window.scrollY > 0) window.scrollTo(0, 0);
      }),
    { once: true }
  );
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.masterEnabled) showStatus(changes.masterEnabled.newValue);
    if (changes.riftVersion) {
      noticeChanged = true;
      showNotice(changes.riftVersion.newValue);
    }
  });
  api.storage.local.get(["masterEnabled", "riftVersion"]).then((data) => {
    if (!revision) showStatus(data.masterEnabled);
    power.disabled = false;
    if (!noticeChanged) showNotice(data.riftVersion);
  });
})();
