/** @fileoverview Histórico local de chamadas do Rift Auto, compartilhado pelas abas do perfil. */
(() => {
  const DAY = 86400000;
  const windows={
    1:{step:300000,count:12,unit:"5 min",label:"1 h"},
    6:{step:900000,count:24,unit:"15 min",label:"6 h"},
    24:{step:3600000,count:24,unit:"1 h",label:"24 h"},
    168:{step:21600000,count:28,unit:"6 h",label:"7 dias"}
  };
  /** @param {string} op Código da operação. @returns {boolean} Usa roleta no hook do jogo. */
  const rolls=op=>["HIGH_FORGE","TRIGGER_FUSE","GEM_SUPREME_EXECUTE","PRISMATIC"].includes(op);
  // Nome, rota sem identificadores pessoais e categoria para os filtros.
  const routes = {
    REFRESH:["Atualizar personagem","GET /api/me/character","read"],
    POLL_CHARACTER:["Consulta de personagem","GET /api/me/character","read"],
    POLL_MISSIONS:["Consulta de missões","GET /api/missions","read"],
    PRESETS:["Presets","GET /api/me/presets","read"],
    COMPARE:["Comparar equipamento","GET /api/me/items/{id}/compare","read"],
    ALCHEMY:["Consultar alquimia","GET /api/me/alchemy","read"],
    RECYCLE_EXECUTE:["Reciclagem","POST /api/me/alchemy/destroy","write"],
    LEVEL_EXECUTE:["Nível de alquimia","POST /api/me/alchemy/upgrade","write"],
    CRAFT_EXECUTE:["Criação","POST /api/me/alchemy/craft","write"],
    ORGANIZE_EXECUTE:["Organizar baús","POST /api/me/items/organize","write"],
    WIKI:["Regras da forja","GET /api/wiki","read"],
    STREAKS:["Histórico de forja","GET /api/me/items/fuse-streaks","read"],
    LOW_EXECUTE:["Gemas individuais","POST /api/me/gems/combine","write"],
    MISSIONS_FETCH:["Listar missões","GET /api/missions","read"],
    FORGE:["Forja","POST /api/me/items/fuse","write"],
    HIGH_FORGE:["Forja Superior","POST /api/me/items/fuse","write"],
    OTHER:["Outros","Rota não identificada","other"],
    TRIGGER_STAT_UPGRADE:["Atributos","POST /api/me/character/stats/{atributo}","write"],
    GEM_COMBINE_ALL_PREVIEW:["Prévia de gemas","GET /api/me/gems/combine-all","read"],
    GEM_COMBINE_ALL_EXECUTE:["Gemas em lote","POST /api/me/gems/combine-all","write"],
    GEM_SUPREME_EXECUTE:["Gema Suprema","POST /api/me/gems/supreme","write"],
    PRISMATIC:["Gema Prismática","POST /api/me/gems/supreme","write"],
    ENHANCE_PREVIEW:["Prévia de aprimoramento","POST /api/me/items/enhance/preview","read"],
    ENHANCE_EXECUTE:["Aprimoramento","POST /api/me/items/enhance","write"],
    MISSIONS_CLAIM:["Resgatar missão","POST /api/missions/claim","write"]
  };
  const reasons = {
    missing:"Item não encontrado", gold:"Ouro insuficiente", validation:"Dados rejeitados pela API",
    timeout:"Tempo limite excedido", network:"Falha de conexão", unknown:"Resposta sem resultado reconhecível",
    400:"Requisição inválida",401:"Sessão expirada",403:"Acesso negado",404:"Recurso não encontrado",
    409:"Conflito de estado",422:"Operação rejeitada",429:"Limite de chamadas atingido"
  };

  /** @param {object} input Dados da chamada. @param {number} now Hora local em ms.
   * @returns {object|null} Registro estrito, sem URLs livres, corpos, tokens ou IDs de conta. */
  function normalize(input, now=Date.now()) {
    if(!input || typeof input.op!=="string" || !input.op.trim() ||
       !Number.isInteger(input.status) || input.status<0 || input.status>599 ||
       !Number.isFinite(input.ms) || input.ms<0) return null;
    const status=input.status;
    const op=input.op==="TRIGGER_FUSE" || Object.hasOwn(routes,input.op) ? input.op : "OTHER";
    let result="ok", reason="";
    if(status<200 || status>=300 || input.unknown===true) {
      result="error";
      const code=["missing","gold","validation","timeout"].includes(input.reason) ? input.reason : "";
      reason=reasons[code] || reasons[status] || (status===0 ? reasons.network :
        status>=500 ? "Erro do servidor" : input.unknown===true ? reasons.unknown : "Erro HTTP");
    } else if(rolls(op) && input.lost===true) result="loss";
    return {at:now,op,status,ms:Math.round(input.ms),result,reason};
  }

  /** @param {object[]} rows Chamadas em ordem crescente. @param {string} filter Categoria ou operação.
   * @param {number} limit Quantidade máxima, zero para todas. @param {number} now Horário de referência.
   * @param {number} hours Janela em horas.
   * @returns {object} Gráficos da amostra e eventos do período inteiro em ordem decrescente. */
  function summarize(rows,filter="all",limit=100,now=Date.now(),hours=24) {
    const {step,count}=windows[hours];
    const matching=[];
    for(const row of rows){
      if(row.at<=now-step*count || row.at>now) continue;
      const legacy=row.op==="TRIGGER_FUSE";
      const op=Object.hasOwn(routes,row.op) ? row.op : "OTHER";
      const category=legacy ? "write" : routes[op][2];
      if(filter!=="all" && filter!==op && filter!==category) continue;
      matching.push(row.op===op ? row : {...row,op,legacyForge:legacy});
    }
    const sample=matching.slice(-Math.max(0,Math.trunc(limit)));
    const counts={ok:0,error:0,loss:0}, groups=new Map();
    const buckets=Array.from({length:count},()=>({ok:0,error:0,loss:0}));
    for(const row of sample) {
      counts[row.result]++;
      if(!groups.has(row.op)) groups.set(row.op,{ok:0,error:0,loss:0});
      groups.get(row.op)[row.result]++;
      const bucket=buckets[count-1-Math.floor((now-row.at)/step)];
      bucket[row.result]++;
      if(rolls(row.op) || row.result==="loss") bucket.roll=true;
    }
    return {counts,groups,buckets,matched:matching.length,last:matching.at(-1)?.at,total:sample.length,events:matching.slice().reverse(),errors:matching.filter(r=>r.result==="error").reverse()};
  }

  let connection;
  /** @returns {Promise<IDBDatabase>} Banco privado da origem da extensão. */
  function open() {
    if(!connection) connection=new Promise((resolve,reject)=>{
      const req=indexedDB.open("rift-auto-history",1);
      req.onupgradeneeded=()=>req.result.createObjectStore("calls",{autoIncrement:true}).createIndex("at","at");
      req.onsuccess=()=>{
        const db=req.result;
        db.onclose=()=>{connection=null;};
        db.onversionchange=()=>{db.close();connection=null;};
        resolve(db);
      };
      req.onerror=()=>{connection=null;reject(req.error);};
    });
    return connection;
  }
  /** @param {string} action Operação local. @param {object} [row] Evento normalizado.
   * @param {string} [key] Chave estável para reenvio do mesmo evento.
   * @param {number} hours Janela da consulta em horas.
   * @returns {Promise<object[]|undefined>} Leituras sempre excluem registros vencidos. */
  async function transact(action,row,key,hours=24) {
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction("calls",action==="read"?"readonly":"readwrite");
      const store=tx.objectStore("calls"), index=store.index("at"), cutoff=Date.now()-(action==="read"?hours*3600000:7*DAY);
      let read;
      if(action==="read") read=index.getAll(IDBKeyRange.lowerBound(cutoff,true));
      else if(action==="clear") {
        // Sem o campo "at", o marcador fica fora do índice de eventos.
        store.clear();
        store.put({clearedAt:Date.now()},"last-clear");
      } else if(action==="append") {
        // Um reenvio atrasado não deve restaurar eventos que o usuário apagou.
        const marker=store.get("last-clear");
        marker.onsuccess=()=>{
          if(row.at<=marker.result?.clearedAt) return;
          if(key) store.put(row,key);
          else store.add(row);
        };
      }
      else if(action==="expire") {
        const cursor=index.openCursor(IDBKeyRange.upperBound(cutoff));
        cursor.onsuccess=()=>{if(cursor.result){cursor.result.delete();cursor.result.continue();}};
      }
      tx.oncomplete=()=>resolve(read?.result);
      tx.onabort=()=>reject(tx.error || Error("Histórico indisponível"));
    });
  }
  globalThis.RiftHistory={routes,windows,rolls,normalize,summarize,transact};
})();
