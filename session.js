/** @fileoverview Registra a sessão do interruptor geral e transições reais de versão. */
(() => {
  const api=globalThis.browser || chrome;
  const U=globalThis.RiftUpdates;
  const version=U.installed(api.runtime.getManifest());
  let serial=Promise.resolve();
  /** @param {Function} fn Tarefa de armazenamento. Preserva a ordem ao alternar o bot rapidamente. */
  function enqueue(fn){
    serial=serial.then(fn).catch(()=>console.warn("Não foi possível sincronizar a sessão do Rift Auto."));
  }
  /** @param {boolean} enabled Estado geral. @param {number} at Instante da alteração.
   * Mantém o início durante suspensões do service worker. */
  async function setStart(enabled,at){
    const session=api.storage.session;
    if(!enabled) await session.remove("riftStartedAt");
    else if(!(await session.get("riftStartedAt")).riftStartedAt) await session.set({riftStartedAt:at});
  }
  api.storage.onChanged.addListener((changes,area)=>{
    if(area!=="local" || !changes.masterEnabled) return;
    const at=Date.now();
    enqueue(()=>setStart(changes.masterEnabled.newValue===true,at));
  });
  /** @param {string} [previous] Versão numérica conhecida pelo navegador no primeiro upgrade. */
  async function record(previous){
    const {riftVersion:stored}=await api.storage.local.get("riftVersion");
    const from=stored?.current || previous;
    if(from===version || (!stored && !previous)) return;
    const notice=!!U.parse(from) && U.compare(version,from)>0;
    await api.storage.local.set({riftVersion:{current:version,from:notice?from:null,notice}});
  }
  api.runtime.onInstalled.addListener(details=>enqueue(async()=>{
    if(details.reason==="install"){
      await api.storage.local.set({riftVersion:{current:version,from:null,notice:false}});
    } else if(details.reason==="update") await record(details.previousVersion);
  }));
  const opened=Date.now();
  enqueue(async()=>{
    const {masterEnabled}=await api.storage.local.get("masterEnabled");
    await setStart(masterEnabled===true,opened);
    await record();
  });
})();
