/** @fileoverview Painel de gestão da aba do jogo. Confirma cada ação manual de escrita. */
(() => {
  const api=globalThis.browser || chrome;
  const el=id=>document.getElementById(id);
  let snapshot,tab,busy=false;
  /** Envia uma única mensagem e limita a espera, sem repetir comandos.
   * @param {number} id Aba do jogo. @param {object} payload Dados da ação.
   * @param {number} timeout Prazo em ms. @returns {Promise<object>} Resposta da aba.
   */
  async function send(id,payload,timeout) {
    let timer;
    try {
      const response=await Promise.race([
        api.tabs.sendMessage(id,{channel:"workshop",...payload}),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("timeout")),timeout);})
      ]);
      if(!response) throw Error("empty");
      return response;
    } finally {clearTimeout(timer);}
  }

  /** @param {number} id Identificador escolhido. @returns {Promise<object>} Aba ainda no jogo. */
  async function current(id){
    const t=await api.tabs.get(id).catch(()=>null);
    if(!t?.url?.startsWith("https://riftstream.com.br/")) throw Error("A aba mudou ou foi fechada. Abra o jogo e atualize novamente.");
    if(t.frozen) throw Error("A aba está congelada. Abra o jogo e volte para atualizar.");
    return t;
  }

  /** Testa o receptor sem consultar a API do jogo.
   * @param {number} id Aba alvo. @param {boolean} loading Aguarda a navegação.
   * @returns {Promise<boolean>} Há um receptor pronto.
   */
  async function probe(id,loading){
    for(const delay of (loading ? Array(20).fill(500) : [0,250,750])){
      if(delay) await new Promise(resolve=>setTimeout(resolve,delay));
      if(loading && (await current(id)).status!=="complete") continue;
      const reply=await send(id,{action:"ping"},2000).catch(()=>null);
      if(!reply?.ready) continue;
      if(reply.expired) throw Error("Sessão expirada. Entre novamente no jogo.");
      if(reply.enabled===false) throw Error("Ligue o bot pelo ícone da extensão.");
      return true;
    }
    return false;
  }

  /** @param {object} game Aba selecionada. Recupera apenas a conexão de leitura. */
  async function connect(game){
    const id=game.id;
    if(!game.discarded && await probe(id,game.status==="loading")) return;
    const t=await current(id);
    if(t.status==="loading" && !t.discarded) throw Error("O jogo ainda está carregando. Aguarde e atualize novamente.");
    if(!t.discarded && !confirm("O bot não respondeu. Recarregar a aba "+id+" do RiftStream? Alterações não salvas podem ser perdidas."))
      throw Error("Abra a aba do jogo, recarregue e clique em Atualizar personagem.");
    await current(id);
    el("workStatus").textContent="Reconectando ao jogo…";
    await api.tabs.reload(id);
    if(!await probe(id,true)) throw Error("Sem resposta. Abra a aba do jogo, confira o login e atualize novamente.");
  }
  /** @param {object} data Resumo da aba do jogo. */
  function render(data) {
    snapshot=data;
    const a=data.alchemy,m=data.metrics;
    el("report").textContent=[
      data.cls+" · "+data.gold+" ouro · "+data.protected+" itens de presets",
      a?.enabled ? "Alquimia "+a.level+" · XP "+a.xp+"/"+a.need+" · subir por "+a.cost+" ouro" : "Alquimia indisponível",
      "Ouro observado nesta aba · +"+m.goldReceived+" / −"+m.goldSpent
    ].join("\n");
    el("bag").replaceChildren(...data.items.map(i=>new Option((i.protected?"🔒 ":i.recycle?"♻ ":"")+i.name+" · nv "+i.level+" · baú "+(i.chest+1),i.id)));
    el("craftTier").replaceChildren(...(a?.craftable||[]).map(r=>new Option(window.RiftStreamConstants.RARITY_LABELS[r],r)));
    el("craft").disabled=!a?.craftable.length;
    el("upgrade").disabled=!a?.upgrade;
    el("tools").hidden=false;
    el("bag").onchange();
  }
  el("bag").onchange=()=>{
    const item=snapshot.items.find(i=>i.id===el("bag").value);
    el("compare").disabled=!item;
  };
  el("gameTab").onchange=()=>{snapshot=undefined;el("tools").hidden=true;el("report").textContent="";};
  for(const button of document.querySelectorAll("[data-work]")) button.onclick=async()=>{
    if(busy) return;
    busy=true;
    el("gameTab").disabled=true;
    const action=button.dataset.work;
    if(action==="refresh") el("gameTab").onchange();
    const status=el("workStatus");
    try {
      const games=await api.tabs.query({url:"https://riftstream.com.br/*"});
      const picker=el("gameTab");
      const chosen=Number(picker.value);
      picker.replaceChildren(...games.map(t=>new Option((t.title || "RiftStream")+" · "+t.id,t.id)));
      if(!games.length) throw Error("Nenhuma aba do RiftStream encontrada.");
      if(games.some(t=>t.id===chosen)) picker.value=String(chosen);
      else if(games.length>1) {
        picker.hidden=false;
        picker.prepend(new Option("Selecione a aba do jogo",""));
        picker.value="";
        throw Error("Selecione a aba do jogo e clique em Atualizar.");
      }
      picker.hidden=games.length<2;
      if(action==="refresh") tab=Number(picker.value);
      if(tab!==Number(picker.value)) throw Error("Atualize o personagem da aba selecionada.");
      const selected=id=>el(id).selectedOptions[0]?.textContent;
      const prompt={
        craft:"Gastar fragmentos e criar "+selected("craftSlot")+" "+selected("craftTier")+"?",
        upgrade:"Gastar "+snapshot?.alchemy?.cost+" ouro para subir alquimia?",organize:"Reorganizar o inventário por "+selected("sortBy")+"?"};
      if(prompt[action] && !confirm(prompt[action])) return;
      status.textContent="Consultando…";
      if(action==="refresh") await connect(games.find(g=>g.id===tab));
      const result=await send(tab,{action,epoch:snapshot?.epoch,seq:snapshot?.seq,
        id:el("bag").value,slot:el("craftSlot").value,rarity:Number(el("craftTier").value),by:el("sortBy").value},45000).catch(()=>{
          el("gameTab").onchange();
          throw Error(prompt[action] ? "Sem confirmação. Confira o inventário antes de repetir a operação." :
            "A conexão foi interrompida. Abra o jogo e clique em Atualizar personagem.");
        });
      if(result.error) throw Error(result.error);
      if(action==="refresh") render(result);
      else if(action!=="compare") el("tools").hidden=true;
      status.textContent=result.text||"";
    } catch(err) {
      status.textContent=/context invalidated|receiving end|could not establish/i.test(err.message)
        ? "Recarregue a aba do jogo e reabra Configurações." : err.message;
    } finally {busy=false;el("gameTab").disabled=false;}
  };
})();
