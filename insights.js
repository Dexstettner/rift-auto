/** @fileoverview Ajuda contextual, gráficos de resultados e consulta ao histórico local. */
(() => {
  const el=id=>document.getElementById(id);
  const H=globalThis.RiftHistory;
  const keys=["ok","error","loss"];
  const labels={ok:"Sucessos",error:"Erros",loss:"Perdas na roleta"};
  const format=n=>n.toLocaleString("pt-BR");
  const total=c=>c.ok+c.error+c.loss;
  const date=ms=>new Date(ms).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"});

  /** @param {string} tag Tag HTML. @param {string} text Conteúdo textual. @param {string} cls Estilo. @returns {HTMLElement} */
  function node(tag,text="",cls=""){
    const n=document.createElement(tag);
    n.textContent=text;
    n.className=cls;
    return n;
  }

  let shown;
  /** Fecha o balão ativo sem alterar o valor da opção ao lado. */
  function hide(){shown?.classList.remove("show");shown=null;}

  /** @param {HTMLElement} wrap Âncora do balão. Ajusta as bordas ao tamanho da janela. */
  function explain(wrap){
    hide();
    shown=wrap;
    wrap.classList.add("show");
    const tip=wrap.lastElementChild;
    tip.style.left="0";
    tip.style.bottom="calc(100% + 8px)";
    tip.style.top="auto";
    const rect=tip.getBoundingClientRect(), scale=rect.width/tip.offsetWidth || 1;
    tip.style.left=Math.min(0,(document.documentElement.clientWidth-rect.right-12)/scale)+"px";
    if(rect.top<8) {tip.style.bottom="auto";tip.style.top="calc(100% + 8px)";}
  }
  for(const button of document.querySelectorAll(".hint")){
    const wrap=button.parentElement;
    for(const event of ["mouseenter","focus","click"]) button.addEventListener(event,()=>explain(wrap));
    button.addEventListener("mouseleave",()=>{if(document.activeElement!==button && shown===wrap) hide();});
    button.addEventListener("blur",()=>{if(shown===wrap) hide();});
  }
  document.addEventListener("keydown",e=>{if(e.key==="Escape") hide();});
  document.addEventListener("pointerdown",e=>{if(!shown?.contains(e.target)) hide();});
  window.addEventListener("resize",hide);

  const scope=el("scope"),sample=el("sample");
  for(const [op,[label]] of Object.entries(H.routes).sort((a,b)=>a[1][0].localeCompare(b[1][0],"pt-BR")))
    scope.add(new Option(label,op));

  let hours=24,kind="all",page=0,revision=0,events=[],eligible=false;
  const size=10;
  /** @param {number} value Parte. @param {number} n Total. @returns {string} Percentual local. */
  function percent(value,n){
    if(!n) return "—";
    if(value && value/n<0.0005) return "<0,1%";
    return (100*value/n).toLocaleString("pt-BR",{maximumFractionDigits:1})+"%";
  }
  /** @param {object} c Totais. @param {boolean} roll Há roleta. @returns {string} Rótulo da barra. */
  function description(c,roll){
    return keys.filter(k=>roll || k!=="loss").map(k=>labels[k]+" "+format(c[k])).join(" · ");
  }
  /** @param {object} c Totais. @param {number} max Escala. @param {string} caption Legenda.
   * @param {boolean} vertical Orientação. @returns {HTMLElement} Barra empilhada. */
  function bar(c,max,caption,vertical){
    const track=node("span","",vertical?"hour"+(total(c)?"":" zero"):"track");
    track.title=caption;
    track.setAttribute("aria-label",caption);
    track.setAttribute("role","img");
    if(vertical && total(c)) track.tabIndex=0;
    for(const k of keys){
      if(!c[k]) continue;
      const part=node("span","",k);
      part.style[vertical?"height":"width"]=(100*c[k]/max)+"%";
      track.append(part);
    }
    return track;
  }
  /** @param {string} text Rótulo. @param {boolean} active Seleção. @param {Function} click Ação.
   * @returns {HTMLButtonElement} Filtro acessível por teclado. */
  function button(text,active,click){
    const b=node("button",text);
    b.type="button";
    b.setAttribute("aria-pressed",String(active));
    b.onclick=click;
    return b;
  }
  /** Leva a leitura ao histórico sem animar se o usuário preferir movimento reduzido. */
  function jump(){
    const target=el("eventHistory");
    target.focus?.({preventScroll:true});
    target.scrollIntoView?.({behavior:window.matchMedia?.("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  }
  /** @param {string} next Resultado a exibir. */
  function selectResult(next){
    kind=next;page=0;
    for(const card of el("outcomes").children) card.setAttribute("aria-pressed",String(card.value===kind));
    renderEvents();
  }
  /** Pagina os eventos após filtrar o resultado, mantendo totais do período completo. */
  function renderEvents(){
    if(!eligible && kind==="loss") kind="all";
    const groups={all:events,ok:[],loss:[],error:[]};
    for(const e of events) groups[e.result].push(e);
    const list=groups[kind];
    el("eventFilters").replaceChildren(...["all","error","loss","ok"].filter(k=>eligible||k!=="loss").map(k=>
      button((labels[k]||"Todos os eventos")+" ("+format(groups[k].length)+")",kind===k,()=>selectResult(k))));
    page=Math.min(page,Math.max(0,Math.ceil(list.length/size)-1));
    const offset=page*size;
    const rows=list.slice(offset,offset+size).map(e=>{
      const [name,path]=H.routes[e.op],tr=node("tr"),op=node("td",name);
      op.append(node("small",e.legacyForge ? H.routes.FORGE[1] : path));
      const result=node("td",{ok:"Sucesso",error:"Erro",loss:"Perda na roleta"}[e.result],e.result);
      if(e.reason) result.append(node("small",e.reason));
      tr.append(node("td",date(e.at)),op,node("td",e.status || "Sem HTTP"),node("td",format(e.ms)+" ms"),result);
      return tr;
    });
    el("eventRows").replaceChildren(...rows);
    el("range").textContent=list.length ? format(offset+1)+"–"+format(offset+rows.length)+" de "+format(list.length) : "Nenhum evento neste filtro";
    el("prevEvents").disabled=page===0;
    el("nextEvents").disabled=offset+size>=list.length;
  }
  /** @param {object} data Amostra. @param {number} now Instante de referência em ms. */
  function timeline(data,now){
    const {step,unit,label}=H.windows[hours];
    const peak=Math.max(...data.buckets.map(total));
    const base=10**Math.floor(Math.log10(Math.max(1,peak/4)));
    const tick=base*[1,2,5,10].find(n=>n*base*4>=peak);
    const max=tick*4;
    el("volumeTitle").textContent="Chamadas a cada "+unit;
    el("peak").textContent="Pico de "+format(peak)+" chamadas por intervalo · Passe o mouse nas barras para ver os totais.";
    el("emptyChart").hidden=data.total>0;
    el("grid").replaceChildren(...Array.from({length:5},(_,i)=>{
      const line=node("span");line.append(node("b",format(i*tick)));line.style.bottom=i*25+"%";return line;
    }));
    el("timeAxis").replaceChildren(node("span",label+" atrás"),node("span",hours===1?"30 min atrás":hours===168?"3 dias e 12 h atrás":hours/2+" h atrás"),node("span","Agora"));
    el("timeline").replaceChildren(...data.buckets.map((c,i)=>{
      const start=now-(data.buckets.length-i)*step;
      return bar(c,max,date(start)+" – "+date(start+step)+" · "+description(c,c.roll===true),true);
    }));
  }
  /**
   * @param {object} c Contagens da Forja Superior. Erros sem resultado ficam fora da taxa.
   * @returns {string} Frequências observadas nas roletas resolvidas.
   */
  function forgeRates(c){
    const resolved=c.ok+c.loss;
    if(!resolved) return "Nenhuma roleta concluída";
    return format(resolved)+" roletas concluídas · "+percent(c.ok,resolved)+" de sucesso · "+
      percent(c.loss,resolved)+" de perda";
  }

  /** @param {object} data Amostra por operação. */
  function breakdown(data){
    const groups=[...data.groups].sort((a,b)=>total(b[1])-total(a[1]));
    el("breakdown").replaceChildren(...groups.map(([op,c])=>{
      const name=H.routes[op][0],n=total(c),desc=description(c,H.rolls(op) || c.loss>0);
      const row=button("",scope.value===op,async()=>{
        scope.value=op;page=0;
        if(kind==="loss"&&!H.rolls(op)&&!c.loss) kind="all";
        await refresh();jump();
      });
      row.className="operation";
      const heading=node("span","","series");
      heading.append(node("b",name+" · "+format(n)),node("span",desc,"details"));
      for(const k of ["error","loss"]) if(c[k] && !(op==="HIGH_FORGE" && k==="loss")) heading.append(node("span",percent(c[k],n)+(k==="loss"?" perda":" erro"),"badge "+k));
      row.append(heading,bar(c,total(groups[0][1]),name+" · "+desc,false));
      if(op==="HIGH_FORGE"){
        const rates=node("span",forgeRates(c),"forgeRates");
        row.append(rates);
      }
      return row;
    }));
  }
  /** @param {object} data Eventos filtrados, mais recentes primeiro, e tamanho da amostra.
   * Calcula a média sobre a mesma amostra usada nos gráficos, incluindo erros e perdas. */
  function callDetails(data){
    const last=data.events[0];
    let sum=0;
    for(let i=0;i<data.total;i++) sum+=data.events[i].ms;
    el("averageMs").textContent=data.total ? format(Math.round(sum/data.total))+" ms" : "—";
    el("lastOperation").textContent=last ? H.routes[last.op][0] : "—";
    const outcome=el("lastOutcome");
    outcome.textContent=last ? {ok:"Sucesso",error:"Erro",loss:"Perda na roleta"}[last.result]+
      " · "+(last.status?"HTTP "+last.status:"Sem HTTP") : "—";
    outcome.className=last?.result || "";
  }

  /** Consulta somente a janela selecionada. Descarta leituras superadas por novos filtros. */
  async function refresh(){
    if(location.hash!=="#estatisticas" || document.hidden) return;
    const token=++revision;
    try{
      const rows=await H.transact("read",undefined,undefined,hours);
      if(token!==revision) return;
      const now=Date.now(),limit=Math.max(0,Math.floor(sample.valueAsNumber || 0));
      const data=H.summarize(rows,scope.value,limit,now,hours);
      events=data.events;
      eligible=events.some(e=>H.rolls(e.op) || e.result==="loss") || H.rolls(scope.value);
      if(!eligible && kind==="loss") kind="all";
      el("summary").textContent=format(data.matched)+" chamadas em "+H.windows[hours].label+
        (limit?" · "+format(data.total)+" na amostra":"")+
        (data.last?" · Última chamada em "+date(data.last):"")+" · Painel atualizado às "+new Date(now).toLocaleTimeString("pt-BR");
      el("outcomes").replaceChildren(...keys.filter(k=>eligible||k!=="loss").map(k=>{
        const card=button(labels[k],kind===k,()=>{selectResult(k);jump();});
        card.value=k;card.className=k;
        const resolvedOnly=scope.value==="HIGH_FORGE" && k!=="error";
        const base=resolvedOnly ? data.counts.ok+data.counts.loss : data.total;
        card.append(node("strong",format(data.counts[k])),node("span",percent(data.counts[k],base)+(resolvedOnly?" das roletas concluídas":"")));
        return card;
      }));
      callDetails(data);timeline(data,now);breakdown(data);
      el("historyTitle").textContent="Histórico · "+(H.routes[scope.value]?.[0]||{all:"Todas as chamadas",read:"Consultas e prévias",write:"Ações do bot"}[scope.value])+" · "+H.windows[hours].label;
      el("clearScope").hidden=scope.value==="all";
      renderEvents();
    } catch {
      el("summary").textContent="Não foi possível ler o histórico local. Tente atualizar.";
      for(const id of ["timeline","grid","breakdown","outcomes","peak","timeAxis"]) el(id).replaceChildren();
      callDetails({events:[],total:0});events=[];eligible=false;renderEvents();
    }
  }
  for(const [value,period] of Object.entries(H.windows)){
    const choice=button(period.label,Number(value)===hours,()=>{
      hours=Number(value);page=0;
      for(const b of el("period").children) b.setAttribute("aria-pressed",String(b===choice));
      refresh();
    });
    el("period").append(choice);
  }
  /** Apaga o histórico inteiro deste perfil somente após confirmação explícita.
   * @returns {Promise<void>} Conclui após atualizar a visualização.
   */
  async function clearHistory(){
    const button=el("clearHistory");
    if(button.disabled || !confirm("Apagar o histórico de todas as abas deste perfil, inclusive fora dos filtros atuais? Esta ação não pode ser desfeita. As configurações serão mantidas.")) return;
    button.disabled=true;
    ++revision;
    try{
      await H.transact("clear");
      kind="all";page=0;
      el("clearStatus").textContent="Histórico apagado às "+new Date().toLocaleTimeString("pt-BR")+". Novas chamadas continuam sendo registradas.";
      await refresh();
    } catch {
      el("clearStatus").textContent="Não foi possível apagar o histórico. Tente novamente.";
    } finally {button.disabled=false;}
  }
  el("clearHistory").onclick=clearHistory;
  el("clearScope").onclick=()=>{scope.value="all";page=0;refresh();};
  el("prevEvents").onclick=()=>{page--;renderEvents();};
  el("nextEvents").onclick=()=>{page++;renderEvents();};
  scope.onchange=sample.onchange=el("updateHistory").onclick=()=>{
    sample.value=String(Math.max(0,Math.trunc(sample.valueAsNumber || 0)));
    page=0;refresh();
  };
  window.addEventListener("hashchange",refresh);
  document.addEventListener("visibilitychange",refresh);
  setInterval(refresh,15000);
  refresh();
})();
