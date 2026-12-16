/** @fileoverview Regressões de inventário, missões, Celestial e estágios independentes de gemas (sem API real). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const api = 'https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api';

/** Carrega módulos no mesmo contexto que o content script, sem rede. */
function load(files, extras = {}) {
  const w = { location: { origin: 'https://riftstream.com.br', href: 'https://riftstream.com.br/' }, ...extras.window };
  const ctx = vm.createContext({ console, URL, setTimeout: () => 1, clearTimeout: () => {}, document: {}, ...extras, window: w });
  for (const file of files) vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), ctx, { filename: file });
  return w;
}
const clone = x => JSON.parse(JSON.stringify(x));
const complete = (period, slot) => ({ period, slot, done: true, claimed: true });
const pending = (period, slot) => ({ period, slot, done: true, claimed: false });

test('Celestial: quatro slots elegíveis, filtro separado e rejeição de tipos desconhecidos/IDs duplicados', () => {
  const w = load(['constants.js', 'helpers-core.js', 'helpers-scrolls.js', 'fusion.js']);
  const items = ['armor','helmet','weapon','ring','gem'].flatMap(slot =>
    Array.from({length:4}, (_,i)=>({ id: slot+i, slot, rarity: 8 })));
  const cfg = { maxFuseRarity: 8, fuseSlotsEnabled: {}, useLuckScroll: false };
  const ctx = { getState:()=>cfg, isItemUnavailable:()=>false, markItemsInflight:()=>{} };
  const build = w.RiftStreamFusion.buildFusionBatches;
  assert.deepEqual(Array.from(build(items,ctx),i=>i.slot), ['armor','helmet','weapon','ring']);
  cfg.fuseSlotsEnabled = { helmet: true, ring: true };
  assert.deepEqual(Array.from(build(items,ctx),i=>i.slot), ['helmet','ring']);
  assert.equal(build(Array(4).fill(items[4]),ctx).length,0);
  assert.equal(w.RiftStreamHelpersCore.supportsRarityForSlot(8,'gem'),false);
});

test('missões: não desativa por ready, payload parcial, lista vazia ou claim pendente',()=>{
  const w = load(['missions.js']);
  const all = w.RiftStreamMissions.allMissionsClaimed;
  assert.equal(all({daily:[complete('d',0)],weekly:[complete('w',0)],ready:5}),true);
  assert.equal(all({missions:{daily:[complete('d',0)],weekly:[pending('w',0)],ready:0}}),false);
  assert.equal(all({daily:[],weekly:[]}),false);
  assert.equal(all({daily:[complete('d',0)]}),false);
  assert.equal(all({daily:[{done:false,claimed:true}],weekly:[complete('w',0)]}),false);
});

test('missões: usa /claim atualizado, não resgata missão já marcada e persiste false', async()=>{
  const w = load(['missions.js']);
  const state = { autoMissions:true }; let disabled=0; const sent=[];
  const ctx = { getState:()=>state, setState:p=>Object.assign(state,p), isEpochCurrent:()=>true,
    checkUnauthorizedResult:()=>false, logInfo:()=>{}, logError:()=>{},
    disableMissions:async()=>{disabled++;},
    postAndWait:async(type,result,extra)=>{
      sent.push([type,clone(extra.payload)]);
      return {ok:true,body:{missions:{daily:[complete('d',0),complete('d',1)],weekly:[complete('w',0)]}}};
    } };
  await w.RiftStreamMissions.runAutoMissions({daily:[pending('d',0),pending('d',1)],weekly:[complete('w',0)]},0,ctx,{});
  assert.deepEqual(sent,[['RIFTSTREAM_MISSIONS_CLAIM',{period:'d',slot:0}]]);
  assert.equal(state.autoMissions,false); assert.equal(disabled,1);
});

test('missões: resposta incompleta exige GET antes de outro POST',async()=>{
  const w=load(['missions.js']); const state={autoMissions:true};const sent=[];
  const ctx={getState:()=>state,setState:p=>Object.assign(state,p),isEpochCurrent:()=>true,
    checkUnauthorizedResult:()=>false,logInfo:()=>{},logError:()=>{},disableMissions:async()=>{},
    postAndWait:async(type)=>{
      sent.push(type);
      return type.endsWith('CLAIM')?{ok:true,body:{message:'ok'}}:
        {ok:true,body:{daily:[complete('d',0)],weekly:[complete('w',0)]}};
    }};
  await w.RiftStreamMissions.runAutoMissions({daily:[pending('d',0)],weekly:[complete('w',0)]},0,ctx,{});
  assert.deepEqual(sent,['RIFTSTREAM_MISSIONS_CLAIM','RIFTSTREAM_MISSIONS_FETCH']);
  assert.equal(state.autoMissions,false);
});

/** Cria estado de teste e captura mensagens da bridge. */
function setupState() {
  const sent=[];
  const w=load(['constants.js','helpers-core.js','helpers-scrolls.js','content-state.js'],{window:{postMessage:m=>sent.push(m)}});
  return { ...w.RiftStreamContentState, sent };
}
const snapshot = items => ({ gold:100, statCosts:{str:20}, items });
const items = ['a','b','c'].map(id=>({id,slot:'armor',rarity:0}));
const tick = () => new Promise(resolve=>setImmediate(resolve));
test('fuse: resposta completa é aplicada antes da próxima request; IDs removidos não são enviados',async()=>{
  const s=setupState();s.state.autoFuse=true;
  assert.equal(s.acceptSnapshot(snapshot(items),0,1,0),true);
  const extra={slot:'armor',rarity:0,payload:{itemIds:['a','b','c'],scrollItemId:null}};
  const run=s.botCtx.postAndWait('RIFTSTREAM_TRIGGER_FUSE','RIFTSTREAM_FUSE_RESULT',extra,10000,0);
  await tick(); const request=s.sent[0];assert.equal(request.snapshotRevision,0);
  s.resolvePendingMessage({type:'RIFTSTREAM_FUSE_RESULT',requestId:request.requestId,epoch:0,status:200,ok:true,seq:2,revision:1,body:{character:snapshot([])}});
  assert.equal((await run).ok,true);assert.equal(s.state.lastCharacterSnapshot.items.length,0);
  const rejected=await s.botCtx.postAndWait('RIFTSTREAM_TRIGGER_FUSE','RIFTSTREAM_FUSE_RESULT',extra,10000,0);
  assert.equal(rejected.aborted,true);assert.equal(s.sent.length,1);
  assert.equal(s.acceptSnapshot(snapshot(items),0,1,0),false);
});

test('switch cancela fila, ignora snapshots antigos e exige conclusão da troca',async()=>{
  const s=setupState();s.state.autoFuse=true;s.acceptSnapshot(snapshot(items),0,1,0);
  const run=s.botCtx.postAndWait('RIFTSTREAM_TRIGGER_FUSE','RIFTSTREAM_FUSE_RESULT',
    {slot:'armor',rarity:0,payload:{itemIds:['a','b','c']}},10000,0);
  await tick();
  s.handleCharacterSwitchDetected({epoch:1});
  assert.equal((await run).aborted,true);
  assert.equal(s.acceptSnapshot(snapshot(items),0,3,1),false);
  assert.equal(s.acceptSnapshot(snapshot(items),1,3,1),false);
  s.state.switching=false;
  assert.equal(s.acceptSnapshot(snapshot([]),1,4,1),true);
});

test('Item não encontrado: quarentena impede repetição mesmo se GET ainda listar os IDs',async()=>{
  const s=setupState();s.state.autoFuse=true;s.acceptSnapshot(snapshot(items),0,1,0);
  const extra={slot:'armor',rarity:0,payload:{itemIds:['a','b','c']}};
  const run=s.botCtx.postAndWait('RIFTSTREAM_TRIGGER_FUSE','RIFTSTREAM_FUSE_RESULT',extra,10000,0);
  await tick();const req=s.sent[0];
  s.resolvePendingMessage({type:'RIFTSTREAM_FUSE_RESULT',requestId:req.requestId,epoch:0,status:404,ok:false,body:{message:'Item não encontrado.'}});
  await run;assert.equal(s.state.lastCharacterSnapshot,null);
  s.acceptSnapshot(snapshot(items),0,2,1);
  assert.equal(s.botCtx.isItemUnavailable('a'),true);
  assert.equal((await s.botCtx.postAndWait('RIFTSTREAM_TRIGGER_FUSE','RIFTSTREAM_FUSE_RESULT',extra,10000,0)).aborted,true);
});

/** Resposta Fetch simulada para a API do jogo. */
function response(body,status=200) {
  return { status,ok:status>=200&&status<300,text:async()=>JSON.stringify(body),clone(){return response(body,status);} };
}
/** Executa page-hook com transporte simulado, registrando chamadas e mensagens. */
function setupHook(fetcher) {
  const sent=[], calls=[], listeners={};
  class XHR {open(){} send(){} setRequestHeader(){}}
  const w=load(['page-hook.js'],{XMLHttpRequest:XHR,window:{
    postMessage:m=>sent.push(m),addEventListener:(type,fn)=>{listeners[type]=fn;},
    fetch:async(url,init)=>{calls.push([url,init]);return fetcher(url,init);}
  }});
  const send=msg=>listeners.message({source:w,origin:w.location.origin,data:msg});
  return { w,sent,calls,send };
}

test('hook: GET de personagem iniciado antes do switch não é rotulado com época nova',async()=>{
  let finishOld;const old=new Promise(resolve=>finishOld=resolve);
  const h=setupHook((url)=>url.endsWith('/switch')?response(snapshot([])):old);
  const before=h.w.fetch(api+'/me/character',{headers:{Authorization:'Bearer fake'}});
  await h.w.fetch(api+'/me/character/switch',{method:'POST'});
  finishOld(response(snapshot(items)));await before;
  const snapshots=h.sent.filter(m=>m.type==='RIFTSTREAM_CHARACTER_FETCHED');
  assert.equal(snapshots.length,1);assert.equal(snapshots[0].epoch,1);assert.equal(snapshots[0].payload.items.length,0);
});

test('hook: fusão de gema usa o endpoint existente, fromTier correto e não usa token de terceiros',async()=>{
  const h=setupHook(()=>response(snapshot([])));
  await h.w.fetch(api+'/me/character',{headers:{Authorization:'Bearer token-oficial-simulado'}});
  await h.w.fetch('https://example.test/',{headers:{Authorization:'Bearer token-terceiro-simulado'}});
  h.send({type:'RIFTSTREAM_GEM_SUPREME_EXECUTE',requestId:'req',epoch:0,payload:{type:'ruby',fromTier:5,scrollItemId:null}});
  await tick();
  const [url,init]=h.calls.at(-1);
  assert.equal(url,api+'/me/gems/supreme');assert.equal(init.method,'POST');
  assert.deepEqual(JSON.parse(init.body),{type:'ruby',fromTier:5,scrollItemId:null});
  assert.equal(init.headers.Authorization,'Bearer token-oficial-simulado');
  assert.equal(h.sent.at(-1).type,'RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT');
  assert.equal(h.sent.at(-1).status,200);
});

test('enhance: resposta completa substitui saldo e doadores sem novo GET', async()=>{
  const s=setupState();s.state.autoEnhance=true;
  const target={id:'target',slot:'armor',equipped:true};
  s.acceptSnapshot(snapshot([target,...items]),0,1,0);
  const run=s.botCtx.postAndWait('RIFTSTREAM_ENHANCE_EXECUTE','RIFTSTREAM_ENHANCE_EXECUTE_RESULT',
    {payload:{targetId:'target',donorIds:['a']}},10000,0);
  await tick();const req=s.sent[0];
  const updated={...snapshot([target,items[1],items[2]]),gold:23};
  s.resolvePendingMessage({type:'RIFTSTREAM_ENHANCE_EXECUTE_RESULT',requestId:req.requestId,epoch:0,status:200,ok:true,body:updated,seq:2,revision:1});
  assert.equal((await run).ok,true);
  assert.equal(s.state.lastCharacterSnapshot.gold,23);
  assert.equal(s.state.lastCharacterSnapshot.items.some(i=>i.id==='a'),false);
  assert.equal(s.sent.length,1);
});

test('supreme: nova quantidade e saldo vêm da resposta, impedindo nova combinação insuficiente',async()=>{
  const sent=[];
  const w=load(['constants.js','helpers-core.js','helpers-scrolls.js','gems-high.js','content-state.js'],{window:{postMessage:m=>sent.push(m)}});
  const s=w.RiftStreamContentState;s.state.autoSupremeGems=true;
  s.acceptSnapshot({...snapshot([]),gems:[{type:'ruby',tier:4,count:4,combineCost:30}]},0,1,0);
  const extra={payload:{type:'ruby',fromTier:0,scrollItemId:null}};
  const run=s.botCtx.postAndWait('RIFTSTREAM_GEM_SUPREME_EXECUTE','RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT',extra,10000,0);
  await tick();
  s.resolvePendingMessage({type:'RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT',requestId:sent[0].requestId,epoch:0,status:200,ok:true,seq:2,revision:1,
    body:{character:{...snapshot([]),gold:70,gems:[{type:'ruby',tier:5,count:1}]}}});
  assert.equal((await run).ok,true);
  assert.equal(s.state.lastCharacterSnapshot.gold,70);
  assert.equal((await s.botCtx.postAndWait('RIFTSTREAM_GEM_SUPREME_EXECUTE','RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT',extra,10000,0)).aborted,true);
  assert.equal(sent.length,1);
});

test('hook: não envia fusão de gemas durante switch nem reutiliza GET de missões da época antiga',async()=>{
  let finishSwitch,finishMissions;
  const switching=new Promise(resolve=>finishSwitch=resolve),missions=new Promise(resolve=>finishMissions=resolve);
  const h=setupHook(url=>url.endsWith('/switch')?switching:url.endsWith('/missions')?missions:response(snapshot([])));
  const old=h.w.fetch(api+'/missions',{headers:{Authorization:'Bearer fake'}});
  const swap=h.w.fetch(api+'/me/character/switch',{method:'POST'});
  const n=h.calls.length;
  h.send({type:'RIFTSTREAM_GEM_SUPREME_EXECUTE',requestId:'x',epoch:1,payload:{type:'ruby',fromTier:5,scrollItemId:null}});
  await tick();assert.equal(h.calls.length,n);
  finishSwitch(response(snapshot([])));await swap;
  finishMissions(response({daily:[],weekly:[]}));await old;
  assert.equal(h.sent.some(m=>m.type==='RIFTSTREAM_MISSIONS_FETCHED'),false);
});

test('remoção experimental: comando antigo é rejeitado pelo estado e pelo hook, sem request',async()=>{
  const s=setupState();s.acceptSnapshot(snapshot(items),0,1,0);
  const result=await s.botCtx.postAndWait('RIFTSTREAM_UNSOCKET_EXECUTE','RIFTSTREAM_UNSOCKET_EXECUTE_RESULT',{payload:{itemId:'a',index:0}},10000,0);
  assert.equal(result.aborted,true);assert.equal(s.sent.length,0);
  const h=setupHook(()=>response(snapshot([])));
  await h.w.fetch(api+'/me/character',{headers:{Authorization:'Bearer fake'}});
  const n=h.calls.length;
  h.send({type:'RIFTSTREAM_UNSOCKET_EXECUTE',requestId:'removed',epoch:0,payload:{itemId:'a',index:0}});
  await tick();
  assert.equal(h.calls.length,n);
  const html=fs.readFileSync(path.join(root,'popup.html'),'utf8');
  assert.doesNotMatch(html,/unsocket|Remover gema/i);
});

test('migração: configurações antigas são copiadas para ambos os estágios; valores novos têm precedência',()=>{
  const w=load(['constants.js']);
  const resolve=w.RiftStreamConstants.resolveHighGemSettings;
  const old={autoHighTierGems:true, highGemsEnabled:{ruby:true}, useHighGemLuckScroll:true};
  const migrated=resolve(old);
  assert.equal(migrated.autoSupremeGems,true);assert.equal(migrated.autoPrismaticGems,true);
  assert.equal(migrated.supremeGemsEnabled.ruby,true);assert.equal(migrated.prismaticGemsEnabled.ruby,true);
  assert.notEqual(migrated.supremeGemsEnabled,migrated.prismaticGemsEnabled);
  migrated.supremeGemsEnabled.ruby=false;assert.equal(migrated.prismaticGemsEnabled.ruby,true);
  const mixed=resolve({...old,autoSupremeGems:false,usePrismaticGemLuckScroll:false,supremeGemsEnabled:{}});
  assert.equal(mixed.autoSupremeGems,false);assert.equal(mixed.autoPrismaticGems,true);
  assert.equal(mixed.useSupremeGemLuckScroll,true);assert.equal(mixed.usePrismaticGemLuckScroll,false);
  assert.equal(mixed.supremeGemsEnabled.ruby,false);
  assert.equal(resolve({}).autoSupremeGems,false);assert.equal(resolve({}).autoPrismaticGems,false);
});

test('pergaminhos de estágio alto são independentes e respeitam não usar mesmo com override global',()=>{
  const w=load(['constants.js','helpers-core.js','helpers-scrolls.js']);
  const state={useSupremeGemLuckScroll:true,usePrismaticGemLuckScroll:false,gemScrollMap:{supreme:'normal_10',prismatic:'supreme_25'}};
  const get=t=>w.RiftStreamHelpersScrolls.getAllowedScrollForHighGem(t,{getState:()=>state});
  assert.equal(get(0),'normal_10');assert.equal(get(5),'none');
  state.usePrismaticGemLuckScroll=true;assert.equal(get(5),'supreme_25');
  state.allowAnyScrollEverywhere=true;assert.equal(get(0),'any');
  state.gemScrollMap.supreme='none';assert.equal(get(0),'none');
  assert.equal(get(3),'none');
});

/** Contexto simulado de um ciclo alto, atualizando o snapshot após cada combinação. */
function setupGemLoop(options = {}) {
  const w=load(['constants.js','helpers-core.js','helpers-scrolls.js','gems-high.js']);
  const state={...w.RiftStreamConstants.resolveHighGemSettings(),supremeGemRoundRobinIndex:0,prismaticGemRoundRobinIndex:0,
    lastCharacterSnapshot:{...snapshot([]),gems:[
      {type:'ruby',tier:4,count:4},{type:'ruby',tier:5,count:3},
      {type:'topaz',tier:4,count:4},{type:'topaz',tier:5,count:4}]},...options};
  const calls=[], locks={}; const ctx={getState:()=>state,setState:p=>Object.assign(state,p),isEpochCurrent:()=>true,
    isItemUnavailable:()=>false,markItemsInflight:()=>{},releaseItemsInflight:()=>{},
    checkUnauthorizedResult:()=>false,logInfo:()=>{},logError:()=>{},
    postAndWait:async(type,result,extra)=>{
      const p=clone(extra.payload);calls.push(p);
      const gems=state.lastCharacterSnapshot.gems;
      const source=p.fromTier===0?4:5;
      gems.find(g=>g.type===p.type&&g.tier===source).count-=4;
      const target=gems.find(g=>g.type===p.type&&g.tier===source+1);
      if(target)target.count++;else gems.push({type:p.type,tier:source+1,count:1});
      return {ok:true,status:200,body:state.lastCharacterSnapshot};
    }};
  return {state,calls,locks,ctx,...w.RiftStreamGemsHigh};
}
test('somente Supremas: consome perfeitas e nunca Supremas, mesmo havendo 4 disponíveis',async()=>{
  const s=setupGemLoop({autoSupremeGems:true});
  await s.runSupremeGemsLoop(s.state.lastCharacterSnapshot,0,s.ctx,s.locks);
  await s.runPrismaticGemsLoop(s.state.lastCharacterSnapshot,0,s.ctx,s.locks);
  assert.equal(s.calls.length,2);assert.ok(s.calls.every(p=>p.fromTier===0));
  assert.equal(s.state.lastCharacterSnapshot.gems.find(g=>g.type==='ruby'&&g.tier===5).count,4);
  assert.equal(s.state.prismaticGemRoundRobinIndex,0);
});
test('somente Prismáticas: não consome perfeitas e respeita filtro próprio',async()=>{
  const s=setupGemLoop({autoPrismaticGems:true,prismaticGemsEnabled:{topaz:true}});
  await s.runSupremeGemsLoop(s.state.lastCharacterSnapshot,0,s.ctx,s.locks);
  await s.runPrismaticGemsLoop(s.state.lastCharacterSnapshot,0,s.ctx,s.locks);
  assert.deepEqual(s.calls,[{type:'topaz',scrollItemId:null,fromTier:5}]);
  assert.equal(s.state.lastCharacterSnapshot.gems.find(g=>g.type==='topaz'&&g.tier===4).count,4);
});
test('ambos os estágios: filtros diferentes e reutilização de Suprema criada agora',async()=>{
  const s=setupGemLoop({autoSupremeGems:true,autoPrismaticGems:true,supremeGemsEnabled:{ruby:true},prismaticGemsEnabled:{ruby:true,topaz:true}});
  await s.runSupremeGemsLoop(s.state.lastCharacterSnapshot,0,s.ctx,s.locks);
  await s.runPrismaticGemsLoop(s.state.lastCharacterSnapshot,0,s.ctx,s.locks);
  assert.deepEqual(s.calls.map(p=>[p.type,p.fromTier]),[['ruby',0],['topaz',5],['ruby',5]]);
});
test('fila: desativação/filtro de um estágio protege requisição preparada, sem bloquear outro estágio',async()=>{
  const sent=[];
  const w=load(['constants.js','helpers-core.js','helpers-scrolls.js','gems-high.js','content-state.js'],{window:{postMessage:m=>sent.push(m)}});
  const s=w.RiftStreamContentState;
  s.state.autoSupremeGems=true;s.state.autoPrismaticGems=true;
  s.acceptSnapshot({...snapshot([]),gems:[{type:'ruby',tier:4,count:4},{type:'ruby',tier:5,count:4}]},0,1,0);
  const send=fromTier=>s.botCtx.postAndWait('RIFTSTREAM_GEM_SUPREME_EXECUTE','RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT',{payload:{type:'ruby',fromTier,scrollItemId:null}},10000,0);
  const pending=send(0);s.state.autoSupremeGems=false;
  assert.equal((await pending).aborted,true);assert.equal(sent.length,0);
  s.state.prismaticGemsEnabled={topaz:true};
  assert.equal((await send(5)).aborted,true);
  s.state.prismaticGemsEnabled={ruby:true};
  const allowed=send(5);await tick();
  assert.equal(sent.length,1);assert.equal(sent[0].payload.fromTier,5);
  s.resolvePendingMessage({type:'RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT',requestId:sent[0].requestId,epoch:0,status:200,ok:true,seq:2,revision:1,body:snapshot([])});
  assert.equal((await allowed).ok,true);
});
test('popup: controles independentes de ambos os estágios, cinco pedras por estágio e constants antes do script',()=>{
  const html=fs.readFileSync(path.join(root,'popup.html'),'utf8');
  for(const id of ['autoSupremeGemToggle','autoPrismaticGemToggle','useSupremeGemLuckScrollToggle','usePrismaticGemLuckScrollToggle']){
    assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1);
  }
  for(const stage of ['supreme','prismatic']) assert.equal((html.match(new RegExp('data-gem-stage="'+stage+'"','g'))||[]).length,5);
  assert.ok(html.indexOf('src="constants.js"')>=0 && html.indexOf('src="constants.js"')<html.indexOf('src="popup.js"'));
});

test('popup: restaura preferências antigas e persiste apenas a opção do estágio alterado',async()=>{
  const html=fs.readFileSync(path.join(root,'popup.html'),'utf8');
  const nodes=Array.from(html.matchAll(/<(input|select|span|div)\b([^>]+)>/g),m=>{
    const attrs=Object.fromEntries(Array.from(m[2].matchAll(/([\w-]+)="([^"]*)"/g),a=>[a[1],a[2]]));
    const dataset={};
    for(const [k,v] of Object.entries(attrs)) if(k.startsWith('data-')) dataset[k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=v;
    const events={};
    return {id:attrs.id,dataset,checked:false,value:attrs.value||'',events,addEventListener:(type,fn)=>events[type]=fn};
  });
  const find=id=>nodes.find(n=>n.id===id);
  const stored={autoHighTierGems:true,highGemsEnabled:{ruby:true},useHighGemLuckScroll:true};
  const writes=[];
  const chrome={runtime:{},storage:{local:{
    get:(defaults,cb)=>cb({...defaults,...stored}),
    set:(patch,cb)=>{writes.push(clone(patch));Object.assign(stored,patch);cb();}
  },onChanged:{addListener:()=>{}}}};
  const document={getElementById:find,documentElement:{style:{setProperty:()=>{}}},body:{style:{}},
    querySelectorAll:sel=>{
      const attr=sel.match(/\[data-([\w-]+)(?:="([^"]+)")?\]/);
      if(!attr)return [];
      const key=attr[1].replace(/-([a-z])/g,(_,c)=>c.toUpperCase());
      return nodes.filter(n=>key in n.dataset && (!attr[2]||n.dataset[key]===attr[2]));
    }};
  load(['constants.js','popup.js'],{chrome,document});
  await tick();
  assert.equal(find('autoSupremeGemToggle').checked,true);
  assert.equal(find('autoPrismaticGemToggle').checked,true);
  const supreme=find('autoSupremeGemToggle');supreme.checked=false;supreme.events.change({target:supreme});
  await tick();
  assert.deepEqual(writes.at(-1),{autoSupremeGems:false});
  const topaz=nodes.find(n=>n.dataset.gemStage==='prismatic'&&n.dataset.gem==='topaz');
  topaz.checked=true;topaz.events.change({target:topaz});
  await tick();
  assert.deepEqual(writes.at(-1),{prismaticGemsEnabled:{topaz:true,sapphire:false,ruby:true,emerald:false,amethyst:false}});
  assert.equal(find('autoPrismaticGemToggle').checked,true);
});
