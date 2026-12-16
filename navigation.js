/** @fileoverview Navegação por seções e indicador do estado geral. */
(() => {
  const api=globalThis.browser || chrome;
  /** Seleciona a seção indicada pela URL, inclusive ao voltar pelo navegador. */
  function navigate(){
    const sections=[...document.querySelectorAll("main section")];
    const active=sections.find(s=>"#"+s.id===location.hash)||sections[0];
    for(const section of sections) section.hidden=section!==active;
    for(const link of document.querySelectorAll("nav a")){
      if(link.hash==="#"+active.id) link.setAttribute("aria-current","page");
      else link.removeAttribute("aria-current");
    }
    window.scrollTo(0,0);
  }
  /** @param {boolean} enabled Estado compartilhado com o popup. */
  function showStatus(enabled){
    const badge=document.getElementById("power");
    badge.textContent=enabled?"Bot ligado":"Bot desligado";
    badge.classList.toggle("on",!!enabled);
  }
  navigate();
  window.addEventListener("hashchange",navigate);
  api.storage.onChanged.addListener((changes,area)=>{
    if(area==="local" && changes.masterEnabled) showStatus(changes.masterEnabled.newValue);
  });
  api.storage.local.get("masterEnabled").then(data=>showStatus(data.masterEnabled));
})();
