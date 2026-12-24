const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),test=require('node:test');
const source=fs.readFileSync(require('path').join(__dirname,'../refresh-ui.js'),'utf8');
function harness(){
 let now=1000,reads=0,tick,model={pending:null,latest:null,lastSuccess:null,list:[]},hidden=false;
 const elems=new Map();
 const el=selector=>{if(!elems.has(selector)) elems.set(selector,{open:false,hidden:false,textContent:'',value:'',options:[],addEventListener(n,cb){this[n]=cb},replaceChildren(...x){this.options=x}});return elems.get(selector)};
 const root={hidden:false,dataset:{},querySelector:el};
 const target={after:()=>{}};
 const doc={hidden:false,readyState:'complete',querySelector:()=>target,getElementById:id=>id==='skos-refresh-all'?null:target,createElement:()=>root,addEventListener(){}};
 // Reuse a mounted root after first call.
 let mounted=false;
 doc.getElementById=id=>id==='skos-refresh-all'?(mounted?root:null):target;
 target.after=()=>{mounted=true};
 const store={canManage:()=>true,read:async()=>{reads++;return model},request:async()=>{},scheduled:async()=>{},progress:async()=>{}};
 const win={skosRefreshControl:store,skosRefreshModel:{markets:[],titles:{}}};
 vm.runInNewContext(source,{document:doc,window:win,Date:{now:()=>now},Intl,setInterval:f=>{tick=f}});
 const flush=()=>new Promise(r=>setImmediate(r));
 return {flush,readCount:()=>reads,el,async tick(ms=300001){now+=ms;tick();await flush()},setModel(v){model=v},async open(){el('[data-refresh-details]').open=true;el('[data-refresh-details]').toggle();await flush()},close(){el('[data-refresh-details]').open=false;el('[data-refresh-details]').toggle();},async clickRefresh(){el('[data-refresh-read]').onclick();await flush()},store,win,root};
}
test('closed idle panel reads once, explicit opening refreshes, closed again stops',async()=>{
 const h=harness();await h.flush();assert.equal(h.readCount(),1);
 await h.tick();await h.tick();assert.equal(h.readCount(),1);
 await h.open();assert.equal(h.readCount(),2);
 await h.tick();assert.equal(h.readCount(),3);
 h.close();await h.tick();assert.equal(h.readCount(),3);
 await h.clickRefresh();assert.equal(h.readCount(),4);
});
test('pending manual request continues polling after panel closes, completed then stops',async()=>{
 const h=harness();await h.flush();
 const pending={id:'x',status:'queued',request:0,parts:{},mode:'manual'};
 h.setModel({pending,latest:pending,lastSuccess:null,list:[]});
 await h.open();h.close();assert.equal(h.readCount(),2);
 await h.tick();assert.equal(h.readCount(),3);
 h.setModel({pending:null,latest:null,lastSuccess:null,list:[]});await h.tick();assert.equal(h.readCount(),4);
 await h.tick();assert.equal(h.readCount(),4);
});
test('manual request action no longer exists; status and owner scheduled marker retained',async()=>{
 const h=harness();await h.flush();assert(!h.root.innerHTML.includes('data-refresh-request'));assert.match(h.root.innerHTML,/00:05 и 12:30 МСК/);assert(h.root.innerHTML.includes('data-refresh-scheduled'));assert.equal(typeof h.el('[data-refresh-read]').onclick,'function');
});
test('partial completed cycle is not mislabeled as no request; errors are visible',async()=>{
 const h=harness();await h.flush();const latest={id:'prior',status:'partial',request:0,parts:{},mode:'scheduled'};
 h.setModel({pending:null,latest,lastSuccess:null,list:[]});await h.open();assert.equal(h.el('[data-refresh-compact]').textContent,'Последнее обновление: частично');
 h.store.scheduled=async()=>{throw Error('upload failed')};await h.el('[data-refresh-scheduled]').onclick();assert.equal(h.el('[data-refresh-compact]').textContent,'Действие не подтверждено');
});
