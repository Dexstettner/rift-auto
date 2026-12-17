/** @fileoverview Testes de sessão, resumo, navegação e atualização da interface. */
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const manifest={version:'3.6.1',version_name:'3.6.1-beta.1'};
const flush=()=>new Promise(setImmediate);
/** @param {object} env APIs locais de teste. @param {string[]} names Scripts na ordem do navegador. */
function run(env,...names){
 const ctx=vm.createContext({console,...env});
 for(const file of names) vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file+'.js'),'utf8'),ctx);
}
/** @returns {object} Simula armazenamento local e de sessão com eventos. */
function fixture(){
 const local={},session={},f={local,session,now:1000000};
 const area=values=>({get:async()=>({...values}),set:async data=>Object.assign(values,data),remove:async k=>delete values[k]});
 const chrome={runtime:{getManifest:()=>manifest,onInstalled:{addListener:fn=>f.install=fn}},
  storage:{local:area(local),session:area(session),onChanged:{addListener:fn=>f.changed=fn}}};
 f.env={chrome,Date:class extends Date{static now(){return f.now}}};
 return f;
}
test('sessão mantém o início após reinício do worker e zera ao desligar',async()=>{
 const f=fixture();f.local.masterEnabled=true;
 run(f.env,'updates','session');await flush();
 assert.equal(f.session.riftStartedAt,1000000);
 f.now+=90000;run(f.env,'updates','session');await flush();
 assert.equal(f.session.riftStartedAt,1000000);
 f.changed({masterEnabled:{newValue:false}},'local');await flush();
 assert.equal(f.session.riftStartedAt,undefined);
 f.changed({masterEnabled:{newValue:true}},'local');await flush();
 assert.equal(f.session.riftStartedAt,f.now);
});
test('primeira instalação não anuncia atualização e upgrade da 3.6.0 usa previousVersion',async()=>{
 const f=fixture();run(f.env,'updates','session');
 f.install({reason:'install'});await flush();assert.equal(f.local.riftVersion.notice,false);
 const upgraded=fixture();run(upgraded.env,'updates','session');
 upgraded.install({reason:'update',previousVersion:'3.6.0'});await flush();
 const v=upgraded.local.riftVersion;
 assert.equal(v.notice,true);assert.equal(v.from,'3.6.0');assert.equal(v.current,'3.6.1-beta.1');
 v.notice=false;upgraded.install({reason:'update',previousVersion:'3.6.1'});await flush();
 assert.equal(upgraded.local.riftVersion.notice,false);
});
test('popup mostra versão beta, hora acumulada e filtros sem contar pergaminhos ou flags duplicadas',async()=>{
 const f=fixture(),ui={};let tick;
 Object.assign(f.local,{masterEnabled:true,autoHighTierGems:true,autoPrismaticGems:false,
   autoFuse:true,advanced:{recycle:true,autoAlchemyLevel:true},useLuckScroll:true,debug:true});
 f.now=360000000;f.session.riftStartedAt=f.now-90061000;
 run({...f.env,window:{},setInterval:fn=>tick=fn,document:{getElementById:id=>ui[id]??={}}},'constants','updates','popup');
 await flush();
 assert.equal(ui.uptime.textContent,'25:01:01');
 assert.equal(ui.automationCount.textContent,'4');
 assert.equal(ui.popupVersion.textContent,'v3.6.1-beta.1');
 f.now+=1000;tick();assert.equal(ui.uptime.textContent,'25:01:02');
 f.changed({masterEnabled:{newValue:false}},'local');assert.equal(ui.uptime.textContent,'Pausado');
 assert.equal(ui.automationCount.textContent,'4');
});
/** @param {string} hash Destino explícito. @returns {Promise<object>} Página simulada. */
async function page(hash){
 const f=fixture(),ui={},sections=[{id:'geral'},{id:'estatisticas'},{id:'atualizacoes'}];
 const location={hash,replace(value){this.hash=value}};
 let saved='#estatisticas';
 f.local.riftVersion={notice:true,current:manifest.version_name,from:'3.6.0'};
 run({...f.env,location,localStorage:{getItem:()=>saved,setItem:(k,v)=>{saved=v}},
  document:{getElementById:id=>ui[id]??={classList:{toggle(){}}},querySelectorAll:q=>q==='main section'?sections:[]},
  window:{scrollTo(){},addEventListener:(type,fn)=>f.navigate=fn}},'updates','navigation');
 await flush();return {f,ui,sections,location,saved:()=>saved};
}
test('restaura a última aba e prioriza link explícito de atualização',async()=>{
 const a=await page('');assert.equal(a.sections[1].hidden,false);
 a.location.hash='#geral';a.f.navigate();assert.equal(a.saved(),'#geral');
 const b=await page('#atualizacoes');assert.equal(b.sections[2].hidden,false);
});
test('banner informa versão anterior e nova e dispensa o aviso persistentemente',async()=>{
 const {f,ui}=await page('');
 assert.equal(ui.upgradeNotice.hidden,false);
 assert.equal(ui.upgradeVersions.textContent,'v3.6.0 → v3.6.1-beta.1');
 assert.match(ui.upgradeNotes.href,/releases\/tag\/v3\.6\.1-beta\.1$/);
 await ui.dismissUpgrade.onclick();assert.equal(f.local.riftVersion.notice,false);
 assert.equal(ui.upgradeNotice.hidden,true);
});

test('resumo é estável, exclui pausa e atualizador e detecta alteração real sem gravar dados',async()=>{
 const ui={},el=id=>ui[id]??={};
 let prefs={autoFuse:true,advanced:{tier:3,reserve:150},masterEnabled:true,riftUpdates:{beta:true}};
 const rows=[{at:1,op:"REFRESH",ms:7,result:"ok",status:200}];
 let copied,period;
 const chrome={runtime:{id:'teste',getManifest:()=>manifest},storage:{local:{get:async()=>structuredClone(prefs)}}};
 run({chrome,document:{getElementById:el},crypto:require("node:crypto").webcrypto,TextEncoder,
  navigator:{clipboard:{writeText:async text=>copied=text}},RiftHistory:{transact:async(action,r,k,h)=>{period=h;assert.equal(action,'read');return rows}}},'updates','local-summary');
 await ui.inspectData.onclick();
 const first=ui.localSummary.textContent;
 assert.equal(period,168);assert.match(first,/2 chaves/);
 assert.doesNotMatch(first,/autoFuse|reserve|REFRESH/);
 prefs={advanced:{reserve:150,tier:3},autoFuse:true,masterEnabled:false,riftVersion:{notice:true}};
 await ui.inspectData.onclick();assert.equal(first,ui.localSummary.textContent);
 await ui.copyData.onclick();assert.equal(copied,first);
 prefs.autoFuse=false;await ui.inspectData.onclick();
 const second=ui.localSummary.textContent;
 assert.notEqual(first,second);
 rows.length=0;await ui.inspectData.onclick();assert.notEqual(second,ui.localSummary.textContent);
});
test('falha de armazenamento é exibida sem indicar histórico vazio',async()=>{
 const ui={};
 run({chrome:{storage:{local:{get:async()=>({})}}},document:{getElementById:id=>ui[id]??={}},
  RiftHistory:{transact:async()=>{throw Error("fail")}}},'local-summary');
 await ui.inspectData.onclick();assert.match(ui.localSummary.textContent,/Falha/);
 assert.equal(ui.copyData.hidden,true);assert.equal(ui.inspectData.disabled,false);
});
