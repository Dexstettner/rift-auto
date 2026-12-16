/** @fileoverview Controle geral da extensão e acesso às opções em aba própria. */
(async () => {
  const api=globalThis.browser || chrome;
  const master=document.getElementById("master");
  const error=document.getElementById("error");
  /** @param {boolean} enabled Valor confirmado no armazenamento local. */
  function render(enabled) {
    master.checked=enabled===true;
    document.getElementById("status").textContent=master.checked?"Bot ligado":"Bot desligado";
    master.disabled=false;
  }
  document.getElementById("settings").onclick=async()=>{
    try { await api.runtime.openOptionsPage(); window.close(); }
    catch { error.textContent="Não foi possível abrir as configurações."; }
  };
  master.onchange=async()=>{
    const value=master.checked;
    master.disabled=true;
    error.textContent="";
    try { await api.storage.local.set({masterEnabled:value}); render(value); }
    catch { render(!value); error.textContent="Não foi possível salvar a alteração."; }
  };
  try { render((await api.storage.local.get("masterEnabled")).masterEnabled); }
  catch { error.textContent="Não foi possível ler as opções."; }
})();
