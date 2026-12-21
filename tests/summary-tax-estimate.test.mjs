import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTaxEstimate,readTaxFacts,taxEstimateProfile} from '../summary-tax-estimate.mjs';
import {taxSelectedDay} from '../summary-tax-estimate-view.mjs';

const usn={from:'2026-12-01',regime:'Тестовый режим A',basis:'income',rateBps:300};
const net={from:'2026-12-01',regime:'Тестовый режим B',basis:'net',rateBps:1200};
const date = n=>'2026-12-'+String(n).padStart(2,'0');
const data = Object.fromEntries([1,2,3].map(n=>[date(n),{incomeCents:10000,expenseCents:2000}]));
const run=(profiles,daily=data,day=date(3),today=date(4))=>buildTaxEstimate({day,today,profiles,daily});

test('one independent configured basis/rate per organization; selected, today and accumulated views remain separate',()=>{
  const a=run([usn]), b=run([net]);
  assert.equal(a.todayEstimate.value,null);
  assert.equal(a.selected.value,300);
  assert.equal(a.month.value,900);
  assert.equal(a.monthForecast,9300);
  assert.equal(a.quarter.value,900);
  assert.equal(a.quarter.clipped,true);
  assert.equal(a.quarterForecast,null);
  assert.equal(a.year.value,900);
  assert.equal(b.selected.value,960);
  assert.equal(b.selected.base,8000);
  assert.equal(b.month.value,2880);
  assert.equal(b.monthForecast,29760);
});

test('missing configuration and missing dates stay unknown; explicit zero stays zero',()=>{
  assert.equal(run([]).month.value,null);
  assert.equal(run([usn],{[date(1)]:{incomeCents:0}},date(1)).month.value,0);
  const sparse=run([usn],{[date(3)]:{incomeCents:900}});
  assert.equal(sparse.month.covered,1);
  assert.equal(sparse.month.value,null);
  assert.equal(sparse.monthForecast,null);
  assert.equal(run([net],{[date(3)]:{incomeCents:900}}).selected.value,null);
  assert.equal(taxEstimateProfile({...usn,rateBps:null}),null);
  assert.equal(taxEstimateProfile({...usn,from:'2026-12-00'}),null);
  assert.equal(run([usn],data,date(5)),null);
});

test('rates change by effective date; signed corrections and aggregate rounding do not double count; forecasts reject rate changes',()=>{
  const changing=run([usn,{...usn,from:date(2),rateBps:800}]);
  assert.equal(changing.selected.value,800);
  assert.equal(changing.month.value,1900);
  assert.equal(changing.monthForecast,null);
  const duplicate=run([usn,{...usn,rateBps:800}]);
  assert.equal(duplicate.selected.value,null);
  const correction=run([usn],{[date(1)]:{incomeCents:100},[date(2)]:{incomeCents:-50}},date(2));
  assert.equal(correction.selected.value,-2);
  assert.equal(correction.month.value,2);
  const planned=run([usn,{...usn,from:date(20),rateBps:800}]);
  assert.equal(planned.monthForecast,null);
});

test('facts only use existing journals, mapped legal entity, accounting months and payment dates; reserve model does not mutate them',()=>{
  const accruals=[{org:'ООО',yr:2026,kv:4,amt:300},{org:'ООО',per:'2026-12',mSum:10},{org:'ИП',per:'2026-12',mSum:123}];
  const payments=[{wallet:'w1',date:date(2),cents:-1000},{wallet:'w2',date:date(3),cents:-2000},
    {wallet:'w1',date:date(4),cents:-4000},{wallet:'w1',date:'2026-11-30',cents:-7000}];
  const state=JSON.stringify({accruals,payments});
  const result=readTaxFacts({day:date(3),owner:'ООО',resolve:x=>({w1:'ООО',w2:'ИП'})[x]||x,accruals,payments});
  assert.deepEqual(result,{booked:11000,paid:1000,remaining:10000});
  assert.equal(JSON.stringify({accruals,payments}),state);
  const incomplete=readTaxFacts({day:date(3),owner:'ООО',resolve:x=>x,accruals,payments});
  assert.equal(incomplete.remaining,null);
});

test('summary through date, month and historical year map to selected day without forecasting against future days',()=>{
  assert.equal(taxSelectedDay({from:'2026-12-02',through:'2026-12-03'},date(7)),date(3));
  assert.equal(taxSelectedDay({year:'2026',month:'11'},date(7)),'2026-11-30');
  assert.equal(taxSelectedDay({year:'2025',month:'ALL'},date(7)),'2025-12-31');
  assert.equal(taxSelectedDay({year:'2026',month:'12'},date(7)),date(7));
});

test('dashboard renders a separate read-only click-to-open card and supports per-company settings without creating ledger entries',async ()=>{
  const {createTaxEstimateView}=await import('../summary-tax-estimate-view.mjs');
  class Node {
    constructor(tag) { this.tag=tag; this.child=[]; this.dataset={}; this.textContent=''; }
    setAttribute(key,value) { this[key]=value; }
    append(...items) { for(const item of items) { item.remove();item.parentNode=this;this.child.push(item); } }
    remove() { if(this.parentNode) this.parentNode.child=this.parentNode.child.filter(n=>n!==this);this.parentNode=null; }
    replaceChildren(...items) { for(const node of [...this.child]) node.remove(); this.append(...items); }
    contains(node) { return this===node || this.child.some(el=>el.contains(node)); }
    get firstElementChild() { return this.child[0]; }
    showModal() { this.open=true; }
    close() { this.open=false; }
  }
  const scope=new Node('section'),host=new Node('section'), grid=new Node('div');
  host.append(grid);
  host.querySelector=q=>q==='.summary-kpi-grid' ? grid : null;
  const d={getElementById:id=>({'tab-dash':scope,'summary-kpis':host})[id],createElement:t=>new Node(t)};
  const db={orgs:[{id:'a',name:'Активная'},{id:'b',name:'Архивная'}],erp:{},dds:[],taxes:[]};
  let saved=0;
  const w={db,save:()=>saved++,skosOrganizationArchive:{visible:name=>name==='Активная',isActive:name=>name==='Активная'}};
  const v=createTaxEstimateView(w,d), t=date(3);
  v.paint({org:'ALL',through:t},t);
  const card=grid.firstElementChild, dialog=scope.firstElementChild;
  const find=(root,pred)=>pred(root) ? root : root.child.map(n=>find(n,pred)).find(Boolean);
  assert.equal(card.child[0].textContent,'Примерный налог');
  assert.equal(card.child[1].textContent,'Нет данных');
  card.onclick();
  assert.equal(dialog.open,true);
  assert.equal(find(dialog,n=>n.tag==='option').textContent,'Активная');
  assert.equal(saved,0);
  const settings=find(dialog,n=>n.tag==='details');
  const profileForm=settings.child.find(n=>n.tag==='form');
  find(profileForm,n=>n.name==='regime').value='Настройка бухгалтера';
  find(profileForm,n=>n.name==='rate').value='12';
  profileForm.onsubmit({preventDefault() {}});
  const daily=find(dialog,n=>n.tag==='details').child.filter(n=>n.tag==='form').at(-1);
  find(daily,n=>n.name==='income').value='200';
  daily.onsubmit({preventDefault() {}});
  assert.equal(saved,2);
  assert.match(card.child[1].textContent,/24,00/u);
  assert.deepEqual(db.dds,[]);
  assert.deepEqual(db.taxes,[]);
  assert.equal(db.erp.skosTaxEstimate.organizations['Активная'].daily[t].incomeCents,20000);
  w.__skosReadOnly=true;
  card.onclick();
  assert.equal(find(dialog,n=>n.tag==='details'),undefined);
});
