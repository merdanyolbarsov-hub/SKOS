import {articleModel,makeCostResolver} from './unit-costs.mjs?v=20261228-suitcost';
import {computeLedger} from './finance-ledger.mjs?v=20261226-orgtax';

export const companies=[
 ['3382282','ООО «СКОС»','250037737','82853934'],
 ['189791','M-SKOS','208229','70864889'],
 ['721932','KEMOFF','1138201','191896135']
];
export const platforms=[['OZON','Ozon'],['WB','Wildberries'],['YM','Яндекс Маркет']];
const orderKinds={OZON:'orders',WB:'wbOrders',YM:'ymOrders'};
const norm=x=>String(x??'').trim().toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf=new Intl.NumberFormat('ru-RU'),df=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1}), mf=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',minimumFractionDigits:0,maximumFractionDigits:2});
const n=x=>Number.isFinite(x)?nf.format(x):'—',rub=x=>Number.isFinite(x)?mf.format(x/100):'—',pc=(a,b)=>Number.isFinite(a)&&b>0?df.format(a/b*100)+'%':'—';
const dayMs=86400000;
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const prev=d=>new Date(Date.parse(d)-dayMs).toISOString().slice(0,10);
const rdays=r=>(Date.parse(r.through)-Date.parse(r.from))/dayMs+1;
const coverage=(s,r)=>s&&!s.stale&&s.from<=r.from&&s.through>=r.through;
const photoOK=u=>typeof u==='string'&&/^https:\/\/ir-\d+\.ozone\.ru\/s3\/[^\s"'<>]+\.jpg$/u.test(u);
const aliases={YR:'SKOS-YR',TW01:'SKOS-TJ','SKOS-RK':'SKOS-RK-RYK','SKOS-RYK':'SKOS-RK-RYK'};
const friendly={'SKOS-FK':'Флисовый костюм','SKOS-FKZD':'Флисовый костюм на молнии','SKOS-FKY':'Флисовый костюм FKY','SKOS-FKK':'Флисовый костюм FKK','SKOS-FKPY':'Флисовый костюм FKPY','SKOS-B':'Брюки мужские зауженные','SKOS-YR':'Рубашка YR','SKOS-SR':'Свитер','SKOS-TR':'Рубашка TR','SKOS-KK':'Костюм оверсайз','SKOS-SK':'Костюм со стойкой','SKOS-TJ':'Женский топик','SKOS-GK':'Костюм гармошка','SKOS-KDYK':'Костюм двойка'};
const short=s=>String(s||'').trim().slice(0,85);
function productIdentity(art,size,parse){
 const p=parse(size?art+' '+size:art),c=articleModel(art), model=aliases[c]||aliases[p.model]||(/^SKOS-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(c)?c:p.model);
 const legacyColor=norm(art)==='двойкасерый'?'серый':norm(art)==='двойкачерный'?'черный':null;
 return {model:model||'Без артикула',color:legacyColor||p.color||'Не указан',size:p.size==='Не указан'&&size?size:p.size||'Не указан'};
}
export function selectedAccounts(r){
 return companies.filter(a=>r.shop==='ALL'||a[0]===r.shop).flatMap(([org,name,wb,ym])=>platforms.filter(x=>r.market==='ALL'||x[0]===r.market).map(([mp,platform])=>({org,name,mp,platform,id:mp==='WB'?wb:mp==='YM'?ym:org})));
}
const blank=()=>({ordered:0,bought:0,refused:0,returned:0,delivered:0,ordersValue:0,buyoutValue:0,orderPriceMissing:0,buyPriceMissing:0,observations:0});
const keys=Object.keys(blank());
const add=(a,b)=>{for(const k of keys)a[k]+=b[k];};
export const closed=x=>x.bought+x.refused+x.returned;
export const outstanding=x=>x.ordered-closed(x);
export const rate=x=>closed(x)>0&&outstanding(x)>=0?x.bought/closed(x):null;
const scope=(rows,r)=>rows.filter(x=>x[0]>=r.from&&x[0]<=r.through);
const titleOf=x=>friendly[x.model]||short(x.title)||x.model;
const preferred=(x,y)=>y.observations>x.observations;
function newGroup(key,x,level){
 return {...blank(),key,model:x.model,color:level==='model'?'Все цвета':x.color,size:level==='model'||level==='color'?'Все размеры':x.size,title:x.title,photo:null,photoRank:-1,children:[],markets:new Set(),shops:new Set()};
}
function aggregate(list,level){
 const map=new Map();
 for(const x of list){
  const key=level==='sku'?x.key:level==='color'?x.model+'|'+x.color:level==='size'?x.model+'|'+x.color+'|'+x.size:level==='sizeOnly'?x.model+'|'+x.size:level==='account'?x.mp+'|'+x.org:level==='platform'?x.mp:x.model;
  let g=map.get(key);if(!g){g=newGroup(key,x,level);if(level==='sizeOnly'){g.color='Все цвета';}if(level==='account'||level==='platform'){g.label=level==='platform'?x.platform:x.platform+' · '+x.name;}map.set(key,g);}
  if(preferred(g,x))g.title=x.title||g.title;
  add(g,x);g.children.push(x);g.markets.add(x.mp);g.shops.add(x.org);
  if(x.photo&&x.bought>g.photoRank){g.photo=x.photo;g.photoRank=x.bought;}
 }
 return [...map.values()];
}
// Order cohort only: no financial-operation rows are counted as new orders.
export function calculateOrders(snapshots,r,parse,pics={}){
 const accounts=selectedAccounts(r),status=[],items=[],photoModels=new Map();
 if(Object.keys(pics).length)for(const s of snapshots.filter(s=>s.kind==='orders'))for(const a of s.rows){
  const url=pics[a[2]];if(!photoOK(url))continue;const p=productIdentity(a[3],'',parse);
  if(p.model!=='Без артикула'&&!photoModels.has(p.model))photoModels.set(p.model,url);
 }
 for(const a of accounts){
  const s=snapshots.find(x=>x.shop===a.id&&x.kind===orderKinds[a.mp]);
  const matches=s&&s.from<=r.through&&s.through>=r.from;
  const info={...a,available:!!matches,full:!!coverage(s,r),from:s?.from,through:s?.through,asOf:s?.asOf,stale:!!s?.stale};
  status.push(info);if(!matches)continue;
  const g=new Map();
  for(const row of scope(s.rows,r)){
   const [day,k,sku,v,w,q,c,loc,note]=row;
   const mp=a.mp,art=mp==='WB'?w:v,title=mp==='WB'?v:w;
   const size=mp==='WB'?String(note||'').split(' | ')[0].split(' / ')[0].trim():'';
   const p=productIdentity(art,size,parse);
   const key=[mp,a.id,mp==='YM'?norm(art):sku,mp==='WB'?size:''].join('|');
   let x=g.get(key);if(!x){x={...blank(),...a,...p,key,code:sku,art,title,photo:mp==='OZON'&&photoOK(pics[sku])?pics[sku]:photoModels.get(p.model)||null,reasons:new Map()};g.set(key,x);}
   const buy=mp==='OZON'?k==='buyout':k==='purchased';
   const ret=mp==='OZON'?k==='refund':mp==='WB'?k==='returned':k.startsWith('returned');
   const refuse=mp==='OZON'?k==='cancelled':mp==='WB'?k==='refused':k==='cancelled'||k.startsWith('refused');
   if(mp!=='OZON'||!['buyout','refund'].includes(k)){x.ordered+=q;x.observations+=q;if(Number.isFinite(c))x.ordersValue+=c;else x.orderPriceMissing+=q;}
   if(buy){x.bought+=q;if(Number.isFinite(c))x.buyoutValue+=c;else x.buyPriceMissing+=q;}
   if(ret)x.returned+=q;if(refuse)x.refused+=q;
   if(ret||refuse){const source=String(note||'').trim(),reason=mp==='WB'?source.split(' | ').slice(1).join(' | '):source,key=(ret?'Возврат после выкупа':'Отказ / отмена')+'|'+mp+'|'+(reason||'Без детализации');x.reasons.set(key,(x.reasons.get(key)||0)+q);}if(k==='delivered'||mp!=='OZON'&&(buy||ret))x.delivered+=q;
  }
  items.push(...g.values());
 }
 const total=blank();for(const x of items)add(total,x);
 return {items,status,total,expected:accounts.length,full:status.filter(x=>x.full).length,available:status.filter(x=>x.available).length,models:aggregate(items,'model')};
}


export function lossBreakdown(rows){
 const groups=new Map(),wbNotes={'At pickup':'Отказ в пункте выдачи','Cancel':'Отмена','Returned':'Возврат','None':'Без детализации'};
 for(const x of rows)for(const [key,count] of x.reasons||[]){
  const [kind,mp,...rest]=key.split('|'),raw=rest.join('|'),note=mp==='WB'?(wbNotes[raw]||'Без подтверждённой причины'):raw;
  const label=[kind,mp,note].join('|');groups.set(label,(groups.get(label)||0)+count);
 }
 return [...groups].map(([key,count])=>{const [kind,mp,...note]=key.split('|');return {kind,mp,note:note.join('|'),count};}).sort((a,b)=>b.count-a.count);
}
export function modelHistory(details,r,parse,pics,model,asOf=prev(today())){
 const start=r.from.slice(0,4)+'-01-01',end=asOf<r.through?asOf:r.through;
 const months=[];let day=start;
 // Show the year through the selected month, not future months or invented historical rows.
 while(day<=end&&months.length<24){
  const next=new Date(day+'T00:00:00Z');next.setUTCMonth(next.getUTCMonth()+1);
  const nextDay=next.toISOString().slice(0,10),last=prev(nextDay),through=last<asOf?last:asOf;
  const range={...r,from:day,through};
  const accountData=calculateOrders(details,range,parse,pics);
  const item=accountData.models.find(x=>x.model===model);
  months.push({month:day.slice(0,7),range,accountData,item,available:accountData.available,full:accountData.full,expected:accountData.expected, completeMonth:through===last});
  day=nextDay;
 }
 return months;
}
export const orderMetrics={
 bought:['По выкупам','Выкуплено, шт.',x=>x.bought],
 ordered:['По заказам','Заказано, шт.',x=>x.ordered],
 buyoutValue:['По сумме выкупа','Выкуп по нашей цене',x=>x.buyPriceMissing?null:x.buyoutValue],
 refused:['По отказам','Отказы / отмены, шт.',x=>x.refused],
 returned:['По возвратам','Возвраты после выкупа, шт.',x=>x.returned]
};
export function abcRank(list,metric){
 const sorted=list.map(row=>({row,value:metric(row)})).sort((a,b)=>(b.value??-Infinity)-(a.value??-Infinity)||a.row.key.localeCompare(b.row.key,'ru'));
 const total=sorted.reduce((s,x)=>s+(Number.isFinite(x.value)?Math.max(0,x.value):0),0);let run=0;
 return sorted.map(x=>{const v=x.value;let cls='—',share=null;if(Number.isFinite(v)){if(v<0)cls='−';else if(v===0||!total)cls='C';else{cls=run/total<.8?'A':run/total<.95?'B':'C';share=v/total;run+=v;}}return {...x,cls,share};});
}
export function leaders(models,minResolved=30){
 const known=models.filter(x=>x.ordered>0&&outstanding(x)>=0);
 const top=(arr,score)=>[...arr].sort((a,b)=>score(b)-score(a)||b.bought-a.bought||a.key.localeCompare(b.key)).slice(0,5);
 return {demand:top(known.filter(x=>x.ordered>0),x=>x.ordered),buy:top(known.filter(x=>x.bought>0),x=>x.bought),conversion:top(known.filter(x=>closed(x)>=minResolved&&x.bought>0),x=>rate(x)),loss:top(known.filter(x=>closed(x)>=minResolved&&x.refused+x.returned>0),x=>(x.refused+x.returned)/closed(x))};
}
export function calendarFinance(details,r,resolve,parse,pics={}){
 const selected=selectedAccounts(r),ledger=computeLedger(details,selected,r,resolve),g=new Map();
 for(const item of ledger.items){
  const p=productIdentity(item.art,item.mp==='WB'?item.size:'',parse),key=p.model;
  if(!g.has(key))g.set(key,{key,model:key,title:item.title,children:[],revenue:0,accrued:0,cost:0,costMissing:0,netQty:0,sold:0,returned:0,photo:null});
  const x=g.get(key);x.children.push(item);
  for(const k of ['revenue','accrued','cost','costMissing','netQty','sold','returned'])x[k]+=item[k];
  if(item.mp==='OZON'&&photoOK(pics[item.code]))x.photo??=pics[item.code];
 }
 return {accounts:ledger.accounts,models:[...g.values()].map(x=>({...x,contribution:x.costMissing?null:x.accrued-x.cost})),available:ledger.accounts.filter(x=>x.available).length,expected:selected.length};
}
const photo=x=>x.photo?'<img class="abx-photo" src="'+esc(x.photo)+'" alt="Фото модели (пример варианта)" title="Пример варианта модели" loading="lazy" referrerpolicy="no-referrer">':'<span class="abx-photo abx-placeholder" aria-label="Фото отсутствует">◈</span>';
const name=x=>'<b>'+esc(titleOf(x))+'</b><small>'+esc(x.model)+(x.color&&x.color!=='Все цвета'?' · '+esc(x.color):'')+(x.size&&x.size!=='Все размеры'?' · '+esc(x.size):'')+'</small>';
const kpi=(l,v,s,t)=>'<article class="abx-kpi '+t+'"><small>'+l+'</small><strong>'+v+'</strong><span>'+s+'</span></article>';
const section=(title,sub,body)=>'<section class="abx-panel"><header><div><h2>'+title+'</h2><p>'+sub+'</p></div></header>'+body+'</section>';
const empty='<p class="abx-empty">Недостаточно подтверждённых данных для рейтинга.</p>';
function lineCard(x,i,kind){
 const main=kind==='demand'?n(x.ordered)+' шт.':kind==='buy'?n(x.bought)+' шт.':kind==='conversion'?pc(x.bought,closed(x)):pc(x.refused+x.returned,closed(x));
 const desc=kind==='demand'?'заказано':kind==='buy'?'выкуплено':kind==='conversion'?n(x.bought)+' из '+n(closed(x))+' закрытых':n(x.refused+x.returned)+' из '+n(closed(x))+' закрытых';
 return '<button class="abx-ranking-row" data-abx-model="'+esc(x.model)+'"><span class="abx-rank">'+(i+1)+'</span>'+photo(x)+'<span class="abx-label">'+name(x)+'</span><span class="abx-score '+(kind==='loss'?'bad':'good')+'"><b>'+main+'</b><small>'+desc+'</small></span></button>';
}
const statusText=x=>x.full?'Полный период':!x.available?'Нет данных':x.stale?'Предыдущий срез':'Частично';
const statusRange=x=>x.available?esc(x.from)+' — '+esc(x.through):'—';
const options=(a,current)=>'<option value="">Все</option>'+[...new Set(a)].sort((a,b)=>a.localeCompare(b,'ru',{numeric:true})).map(x=>'<option value="'+esc(x)+'" '+(x===current?'selected':'')+'>'+esc(x)+'</option>').join('');
const pctBar=(a,b)=>'<div class="abx-meter"><i style="width:'+Math.max(0,Math.min(100,b>0?a/b*100:0))+'%"></i></div>';
function orderRow(x,cls,share){
 return '<tr><td><span class="abx-class '+esc(cls)+'">'+esc(cls)+'</span><small>'+ (share==null?'—':pc(share,1))+'</small></td><td><button class="abx-product" data-abx-row="'+esc(x.key)+'">'+photo(x)+'<span>'+name(x)+'</span></button></td><td><b>'+n(x.ordered)+'</b><small>'+rub(x.orderPriceMissing?null:x.ordersValue)+'</small></td><td class="good"><b>'+n(x.bought)+'</b><small>'+rub(x.buyPriceMissing?null:x.buyoutValue)+'</small></td><td><b>'+pc(x.bought,x.ordered)+'</b>'+pctBar(x.bought,x.ordered)+'</td><td class="good"><b>'+pc(rate(x),1)+'</b><small>'+n(x.bought)+' / '+n(closed(x))+'</small></td><td class="bad"><b>'+n(x.refused)+'</b><small>'+pc(x.refused,closed(x))+' закрытых</small></td><td class="warn"><b>'+n(x.returned)+'</b><small>'+pc(x.returned,x.returned+x.bought)+' покупок</small></td><td><b>'+n(outstanding(x)>=0?outstanding(x):null)+'</b><small>'+pc(outstanding(x)>=0?outstanding(x):null,x.ordered)+'</small></td></tr>';
}
function productCard(x,cls,share){
 return '<button type="button" class="abx-model-card" data-abx-row="'+esc(x.key)+'" aria-label="'+esc(titleOf(x))+' · открыть подробный анализ"><span class="abx-card-head">'+photo(x)+'<span class="abx-card-title"><span class="abx-class '+esc(cls)+'">ABC '+esc(cls)+'</span>'+name(x)+'<span class="abx-card-buy"><strong>'+n(x.bought)+'</strong><small>Выкуплено, шт.</small></span></span></span><span class="abx-card-grid"><span class="abx-card-metric"><small>Заказано</small><strong>'+n(x.ordered)+'</strong></span><span class="abx-card-metric good"><small>Выкуп от закрытых</small><strong>'+pc(rate(x),1)+'</strong></span><span class="abx-card-metric bad"><small>Отказы / отмены</small><strong>'+n(x.refused)+'</strong></span></span><span class="abx-card-foot"><small>Выкуп по нашей цене</small><b>'+rub(x.buyPriceMissing?null:x.buyoutValue)+'</b></span><span class="abx-card-action">Подробности модели →</span></button>';
}
const thead='<thead><tr><th>ABC / доля</th><th>Модель / вариант</th><th>Заказано</th><th>Выкуплено</th><th>Выкуп<br>от всех</th><th>Выкуп<br>от закрытых</th><th>Отказы /<br>отмены</th><th>Возврат<br>после выкупа</th><th>Открыто /<br>без подтверждения</th></tr></thead>';
function groups(ranked,current=""){
 const group=['A','B','C','−','—'].map(c=>({c,count:ranked.filter(x=>x.cls===c).length,share:ranked.filter(x=>x.cls===c).reduce((s,x)=>s+(x.share||0),0)}));
 return '<div class="abx-groups">'+group.filter(x=>x.count||['A','B','C'].includes(x.c)).map(x=>'<button data-abx-group="'+x.c+'" aria-pressed="'+(current===x.c)+'" class="abx-group '+esc(x.c)+'"><strong>'+esc(x.c)+'</strong><span>'+n(x.count)+' позиций</span><b>'+pc(x.share,1)+'</b></button>').join('')+'</div><div class="abx-stacked">'+group.filter(x=>x.share).map(x=>'<span class="'+esc(x.c)+'" style="width:'+x.share*100+'%"></span>').join('')+'</div>';
}
function saveCsv(rows){
 const e=x=>'"'+String(x??'').replace(/^[=+@]/,"'$&").replace(/"/g,'""')+'"';
 const data=[['ABC','Модель','Цвет','Размер','Заказано шт.','Заказы ₽ по нашей цене','Выкуплено шт.','Выкуп ₽ по нашей цене','Выкуп всех %','Выкуп закрытых %','Отказы','Возвраты','Открыто'],...rows.map(({row:x,cls})=>[cls,x.model,x.color,x.size,x.ordered,x.orderPriceMissing?'':x.ordersValue/100,x.bought,x.buyPriceMissing?'':x.buyoutValue/100,x.ordered?pc(x.bought,x.ordered):'',rate(x)==null?'':pc(rate(x),1),x.refused,x.returned,outstanding(x)>=0?outstanding(x):''])].map(r=>r.map(e).join(';')).join('\r\n');
 const url=URL.createObjectURL(new Blob(['\ufeff'+data],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='SKOS_ABC_выкупы.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function mountAbc(parse){
 let view,cache,token=0,loadedDetails=[],state={metric:'bought',level:'model',page:0,group:'',model:'',search:'',mode:'orders'},data,finance;
 const root=()=>document.getElementById('abc-ozon-board');
 const getRange=()=>({from:view.from.value,through:view.through.value,shop:view.shop.value,market:view.market.value});
 function init(){
  const host=root();if(!host)return null;
  const last=prev(today()),first=last.slice(0,7)+'-01';
  host.innerHTML='<div class="abx-head"><div><span class="abx-overline">SKOS FINANCE / РУКОВОДИТЕЛЮ</span><h1 id="az-title">ABC · Витрина ассортимента</h1><p>Общие показатели и фото моделей. Нажмите на товар, чтобы открыть месяцы, размеры, цвета и финансовый результат.</p></div><span class="abx-mark">SKOS <small>ASSORTMENT</small></span></div><div class="abx-filters"><label>С даты<input type="date" id="abx-from"></label><label>По дату<input type="date" id="abx-through"></label><label>Магазин<select id="abx-shop"><option value="ALL">Все 3 магазина</option>'+companies.map(([id,label])=>'<option value="'+id+'">'+label+'</option>').join('')+'</select></label><label>Площадка<select id="abx-market"><option value="ALL">Все площадки</option>'+platforms.map(([id,label])=>'<option value="'+id+'">'+label+'</option>').join('')+'</select></label><button class="btn" id="abx-refresh">↻ Обновить отчёты</button></div><p class="abx-status" id="abx-status" role="status"></p><div id="abx-output"></div><dialog class="abx-dialog" id="abx-dialog"></dialog>';
  const q=id=>host.querySelector('#abx-'+id);let v={host,from:q('from'),through:q('through'),shop:q('shop'),market:q('market'),status:q('status'),out:q('output'),dialog:q('dialog')};
  v.from.value=first;v.through.value=last;v.through.max=today();v.from.max=today();for(const x of [v.from,v.through,v.shop,v.market])x.onchange=()=>{state.page=0;state.model='';state.group='';void load(false);};q('refresh').onclick=()=>void load(true);
  return v;
 }
 function detail(x){
  const r=getRange(), model=x.model, selected=data.models.find(y=>y.model===model)||x;
  const history=modelHistory(loadedDetails,r,parse,{},model), labelMonth=m=>new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(m+'-01T00:00:00Z'));
  let chosen=null;
  const tableFor=(title,list,label)=>'<h3>'+title+'</h3><div class="abx-scroll"><table class="abx-detail-table"><thead><tr><th>'+label+'</th><th>Заказано</th><th>Выкуплено</th><th>Выкуп от всех</th><th>Выкуп от закрытых</th><th>Отказы / отмены</th><th>Возвраты после выкупа</th><th>Открыто</th></tr></thead><tbody>'+list.map(y=>'<tr><td><b>'+esc(y.display||y.label||y.size)+'</b></td><td>'+n(y.ordered)+'<small>'+rub(y.orderPriceMissing?null:y.ordersValue)+'</small></td><td class="good">'+n(y.bought)+'<small>'+rub(y.buyPriceMissing?null:y.buyoutValue)+'</small></td><td>'+pc(y.bought,y.ordered)+'</td><td class="good">'+pc(rate(y),1)+'<small>'+n(y.bought)+' / '+n(closed(y))+'</small></td><td class="bad">'+n(y.refused)+'</td><td class="warn">'+n(y.returned)+'</td><td>'+n(outstanding(y)>=0?outstanding(y):null)+'</td></tr>').join('')+'</tbody></table></div>';
  const sort=list=>list.sort((a,b)=>b.bought-a.bought||b.ordered-a.ordered);
  const monthTable=()=>'<div class="abx-scroll"><table class="abx-detail-table"><thead><tr><th>Месяц</th><th>Заказано</th><th>Выкуплено</th><th>Выкуп от всех</th><th>Выкуп от закрытых</th><th>Сумма выкупа</th><th>Отказы / возвраты</th><th>Охват</th></tr></thead><tbody>'+history.map(m=>{
   const y=m.item||(m.full===m.expected?blank():null), known=!!y, ok=m.full===m.expected;
   return '<tr class="'+(chosen===m.month?'abx-selected-month':'')+'"><td><button class="abx-month-btn" data-abx-month="'+m.month+'" '+(!m.available||(!m.item&&m.full!==m.expected)?'disabled':'')+'>'+esc(labelMonth(m.month))+' →</button></td><td>'+n(known?y.ordered:null)+'</td><td class="good">'+n(known?y.bought:null)+'</td><td>'+pc(known?y.bought:null,known?y.ordered:0)+'</td><td>'+pc(known?rate(y):null,1)+'</td><td>'+rub(known&&!y.buyPriceMissing?y.buyoutValue:null)+'</td><td>'+ (known?n(y.refused)+' / '+n(y.returned):'—')+'</td><td><b class="'+(ok?'good':'warn')+'">'+(m.available?m.full+'/'+m.expected+(ok?'':' · частично'):'Нет данных')+'</b><small>'+esc(m.range.from+' — '+m.range.through)+'</small></td></tr>';
  }).join('')+'</tbody></table></div>';
  function renderDetail(){
   const m=history.find(z=>z.month===chosen), current=m?.item||(m?{...blank(),model,title:selected.title,children:[]}:selected);

   const rows=current.children||[], byColor=sort(aggregate(rows,'color')).map(y=>({...y,display:y.color})), bySize=sort(aggregate(rows,'sizeOnly')).map(y=>({...y,display:y.size})), byVariant=sort(aggregate(rows,'size')).map(y=>({...y,display:y.color+' · '+y.size}));
   const byAccount=sort(aggregate(rows,'account')),byPlatform=sort(aggregate(rows,'platform'));
   const full=m?m.full===m.expected:data.full===data.expected, p=m?.range||r;
   const topSize=bySize.find(y=>y.bought>0&&y.size!=='Не указан'),topColor=byColor.find(y=>y.bought>0&&y.color!=='Не указан');
   const loss=lossBreakdown(rows);
   const weak=byVariant.filter(y=>closed(y)>=30&&rate(y)!=null).sort((a,b)=>rate(a)-rate(b))[0];
   const fin=chosen?calendarFinance(loadedDetails,p,makeCostResolver({models:m=>window.skosCostCatalogModels?.(m,loadedDetails)||window.directoryModels?.(m)||[],canonical:k=>window.canonicalDirectoryModel?.(k),cost:(k,m,org)=>window.directoryModelRubCost?.(k,m,org)}),parse,{}):finance;
   const f=fin?.models.find(y=>y.model===model);
   view.dialog.innerHTML='<header><div class="abx-detail-head">'+photo(selected)+'<div><small class="abx-overline">ПАСПОРТ МОДЕЛИ</small><h2>'+esc(titleOf(selected))+'</h2><p>'+esc(model)+' · Фотография одного варианта</p></div></div><button class="btn" data-abx-close>Закрыть ×</button></header><main><h3>Продажи по месяцам</h3><p class="abx-note">Отдельно по дате исходного заказа. Месяц открывает все размеры, цвета и площадки. Если отчёта нет, показываем «Нет данных», а не 0.</p>'+monthTable()+'<div class="abx-detail-period"><h3>Детали: '+(chosen?esc(labelMonth(chosen)):esc(r.from+' — '+r.through))+'</h3><button class="btn" data-abx-month="">Вернуться к периоду</button></div><div class="abx-coverage '+(full?'ok':'warn')+'">'+(full?'Полный охват выбранных кабинетов':'Частичный охват · показатели только по доступным данным')+'</div>'+
   '<div class="abx-kpis">'+kpi('Заказано товаров',n(current.ordered)+' шт.',rub(current.orderPriceMissing?null:current.ordersValue)+' по нашей цене','blue')+kpi('Чистый выкуп',n(current.bought)+' шт.',rub(current.buyPriceMissing?null:current.buyoutValue)+' по нашей цене','green')+kpi('Выкуп от всех',pc(current.bought,current.ordered),n(current.bought)+' / '+n(current.ordered),'green')+kpi('Выкуп от закрытых',pc(rate(current),1),n(current.bought)+' / '+n(closed(current)),'green')+kpi('Отказы / отмены',n(current.refused)+' шт.',pc(current.refused,closed(current))+' закрытых','red')+kpi('Возвраты после выкупа',n(current.returned)+' шт.',pc(current.returned,current.returned+current.bought)+' покупок','amber')+kpi('Открыто / не подтверждено',n(outstanding(current)>=0?outstanding(current):null)+' шт.','Ещё не подтверждённый исход','blue')+kpi('Средняя цена выкупа',rub(current.bought&&!current.buyPriceMissing?current.buyoutValue/current.bought:null),'По нашей цене заказа','blue')+'</div>'+
   '<div class="abx-insights"><div><small>Самый выкупаемый размер</small><b>'+esc(topSize?.size||'Нет данных')+'</b><span>'+(topSize?n(topSize.bought)+' шт. · '+pc(rate(topSize),1)+' закрытых':'')+'</span></div><div><small>Самый выкупаемый цвет</small><b>'+esc(topColor?.color||'Нет данных')+'</b><span>'+(topColor?n(topColor.bought)+' шт. · '+pc(rate(topColor),1)+' закрытых':'')+'</span></div><div><small>На проверку: низкий выкуп</small><b>'+esc(weak?.display||'Недостаточно данных')+'</b><span>'+(weak?pc(rate(weak),1)+' · '+n(closed(weak))+' закрытых шт.':'От 30 закрытых заказанных единиц')+'</span></div></div>'+
   (rows.length?tableFor('Размеры · суммарно по цветам',bySize,'Размер')+tableFor('Цвета · суммарно по размерам',byColor,'Цвет')+tableFor('Цвет × размер',byVariant,'Вариант')+tableFor('Сравнение площадок',byPlatform,'Площадка')+tableFor('Сравнение кабинетов',byAccount,'Кабинет'):'<p class="abx-empty">Нет детализации товара за этот период.</p>')+
   '<h3>Почему теряем продажи</h3><p class="abx-note">Причины и статусы из исходных отчётов. Для WB и Яндекс Маркета статус не всегда означает причину отказа; не придумываем причину.</p>'+(loss.length?'<div class="abx-scroll"><table class="abx-detail-table"><thead><tr><th>Событие</th><th>Площадка</th><th>Причина / статус</th><th>Количество, шт.</th></tr></thead><tbody>'+loss.map(y=>'<tr><td>'+esc(y.kind)+'</td><td>'+esc(platforms.find(z=>z[0]===y.mp)?.[1]||y.mp)+'</td><td>'+esc(y.note)+'</td><td>'+n(y.count)+'</td></tr>').join('')+'</tbody></table></div>':'<p class="abx-empty">Нет подтверждённых сведений о причинах.</p>')+
   '<h3>Финансовый результат модели</h3><p class="abx-note">По датам финансовых операций, не по датам заказов. До налогов и общих расходов. Охват: '+n(fin?.available)+' / '+n(fin?.expected)+' кабинетов.</p>'+(f?'<div class="abx-kpis">'+kpi('Реализация',rub(f.revenue),'После возвратов','blue')+kpi('Начислено',rub(f.accrued),'После связанных услуг','green')+kpi('Себестоимость',rub(f.costMissing?null:f.cost),f.costMissing?n(f.costMissing)+' движений без цены':'По подтверждённой цене','amber')+kpi('Финансовый вклад',rub(f.contribution),'До налогов и общих расходов','green')+'</div>':empty)+
   '<details class="abx-sources"><summary>Все исходные артикулы / размеры</summary>'+tableFor('Артикулы из отчётов',sort([...rows]).map(y=>({...y,display:y.platform+' · '+y.name+' · '+y.art+' · '+y.size})),'Артикул / кабинет')+'</details><p class="abx-note">Фотография может показывать другую цветовую вариацию. Отказы и возвраты не смешиваются. Неподтверждённые заказы не входят в процент выкупа от закрытых.</p></main>';
   for(const img of view.dialog.querySelectorAll('img.abx-photo'))img.onerror=()=>{const p=document.createElement('span');p.className='abx-photo abx-placeholder';p.textContent='◈';img.replaceWith(p);};
   view.dialog.querySelector('[data-abx-close]').onclick=()=>view.dialog.close();
   for(const b of view.dialog.querySelectorAll('[data-abx-month]')){b.setAttribute('aria-pressed',String(b.dataset.abxMonth===chosen));b.onclick=()=>{chosen=b.dataset.abxMonth||null;renderDetail();view.dialog.querySelector('.abx-detail-period')?.scrollIntoView({block:'start'});};}
  }
  renderDetail();if(!view.dialog.open)view.dialog.showModal();
 }
 function financeView(){
  const ranked=abcRank(finance.models,x=>x.contribution), rows=ranked.filter(x=>(!state.group||x.cls===state.group)&&(!state.search||norm(x.row.model+' '+x.row.title).includes(norm(state.search)))), page=Math.min(state.page,Math.max(0,Math.ceil(rows.length/25)-1));state.page=page;
  const top=ranked.filter(x=>x.value>0).slice(0,5),minus=ranked.filter(x=>x.value<0).sort((a,b)=>a.value-b.value).slice(0,5);
  const card=(x,i)=>'<div class="abx-ranking-row"><span class="abx-rank">'+(i+1)+'</span>'+photo(x.row)+'<span class="abx-label">'+name(x.row)+'</span><span class="abx-score '+(x.value<0?'bad':'good')+'"><b>'+rub(x.value)+'</b><small>до налогов</small></span></div>';
  return section('Вклад товара по финансовым операциям','Не та же группа, что заказы: финансовые даты периода. Вклад = связанные начисления после услуг минус себестоимость реализации. Без общих расходов, налогов и нераспределённой рекламы.', '<div class="abx-coverage '+(finance.available===finance.expected?'ok':'warn')+'">Финансы: '+finance.available+' из '+finance.expected+' кабинетов с полным отчётом. '+(finance.available!==finance.expected?'Рейтинг только по доступной части. ':'')+'Модели без подтверждённой себестоимости не получают класс по прибыли.</div><div class="abx-top-grid"><div class="abx-top"><h3>Положительный вклад</h3>'+ (top.map(card).join('')||empty)+'</div><div class="abx-top"><h3>Отрицательный вклад</h3>'+ (minus.map(card).join('')||empty)+'</div></div>'+groups(ranked,state.group)+'<label class="abx-search">Поиск модели <input id="abx-search" type="search" value="'+esc(state.search)+'" placeholder="Например SKOS-FK"></label><div class="abx-scroll"><table><thead><tr><th>ABC</th><th>Модель</th><th>Продано / возврат<br>по финансам</th><th>Реализация</th><th>Начислено</th><th>Себестоимость</th><th>Вклад до налогов</th><th>Вклад на фин. шт.</th></tr></thead><tbody>'+rows.slice(page*25,page*25+25).map(({row:x,cls})=>'<tr><td><span class="abx-class '+esc(cls)+'">'+esc(cls)+'</span></td><td><div class="abx-product">'+photo(x)+'<span>'+name(x)+'</span></div></td><td>'+n(x.sold)+' / '+n(x.returned)+'</td><td>'+rub(x.revenue)+'</td><td>'+rub(x.accrued)+'</td><td>'+rub(x.costMissing?null:x.cost)+(x.costMissing?'<small>'+n(x.costMissing)+' движений без цены</small>':'')+'</td><td class="'+(x.contribution<0?'bad':'good')+'"><b>'+rub(x.contribution)+'</b></td><td>'+rub(x.netQty>0&&x.contribution!=null?x.contribution/x.netQty:null)+'</td></tr>').join('')+'</tbody></table></div>'+pager(rows.length,page)+ '<details class="abx-sources"><summary>Финансовые источники по кабинетам</summary>'+finance.accounts.map(x=>'<p>'+esc(x.platform)+' · '+esc(x.name)+' — '+(x.available?'есть полный отчёт':esc(x.reason))+'</p>').join('')+'</details>');
 }
 function pager(length,page){return '<div class="abx-pages"><button data-abx-page="-1" '+(page===0?'disabled':'')+'>← Назад</button><span>'+n(length?1+page*25:0)+'–'+n(Math.min(length,(page+1)*25))+' из '+n(length)+'</span><button data-abx-page="1" '+((page+1)*25>=length?'disabled':'')+'>Далее →</button></div>';}
 function render(){
  if(!view||!data)return;const r=getRange(),total=data.total, full=data.full===data.expected, no=data.available===0,rankLabel=orderMetrics[state.metric];
  const f=data.items.filter(x=>(!state.model||x.model===state.model)&&(!state.search||norm([x.model,x.title,x.art,x.size,x.color,x.code,x.platform,x.name].join(' ')).includes(norm(state.search))));
  const arranged=aggregate(f,state.level), ranked=abcRank(arranged,rankLabel[2]), rows=ranked.filter(x=>!state.group||x.cls===state.group), page=Math.min(state.page,Math.max(0,Math.ceil(rows.length/25)-1));
  if(state.mode==='orders')state.page=page;
  const coverageLine='<div class="abx-coverage '+(full?'ok':'warn')+'"><b>'+ (full?'✓ Полный охват':no?'Нет данных':'⚠ Частичный охват')+'</b> · '+data.full+'/'+data.expected+' кабинетов за весь период'+(full?'':' · показаны доступные данные, пропуски не считаются нулём')+'</div>';
  const sources='<details class="abx-sources"><summary>Покрытие данных по магазинам и площадкам</summary><div class="abx-status-grid">'+data.status.map(x=>'<div><strong>'+esc(x.platform)+' · '+esc(x.name)+'</strong><span class="'+(x.full?'good':'warn')+'">'+statusText(x)+'</span><small>'+statusRange(x)+'</small></div>').join('')+'</div></details>';
  const kpis=no?empty:'<div class="abx-kpis">'+kpi('Заказано товаров',n(total.ordered)+' шт.',rub(total.orderPriceMissing?null:total.ordersValue)+' по нашей цене','blue')+kpi('Чистый выкуп',n(total.bought)+' шт.',rub(total.buyPriceMissing?null:total.buyoutValue)+' по нашей цене','green')+kpi('Выкуп от всех заказанных',pc(total.bought,total.ordered),n(total.bought)+' из '+n(total.ordered)+' шт.','green')+kpi('Выкуп от закрытых',pc(rate(total),1),n(total.bought)+' из '+n(closed(total))+' шт.','green')+kpi('Отказы / отмены',n(total.refused)+' шт.',pc(total.refused,closed(total))+' закрытых','red')+kpi('Возвраты после выкупа',n(total.returned)+' шт.',pc(total.returned,total.bought+total.returned)+' покупок','amber')+kpi('Открыто / не подтверждено',n(outstanding(total)>=0?outstanding(total):null)+' шт.','Не участвуют в выкупе от закрытых','blue')+'</div>';
  const table=section('Карточки товаров','Класс A — первые 80% вклада, B — следующие 15%, C — остаток. ABC меняется при выборе показателя.', '<div class="abx-metric-tabs">'+Object.entries(orderMetrics).map(([k,v])=>'<button aria-pressed="'+(k===state.metric)+'" data-abx-metric="'+k+'">'+v[0]+'</button>').join('')+'</div>'+groups(ranked,state.group)+'<p class="abx-note">Показатель класса: '+rankLabel[1]+'. Нажмите A/B/C, чтобы отфильтровать. '+(state.group?'Выбрана группа '+esc(state.group)+'.':'')+'</p><div class="abx-tools"><label>Уровень<select id="abx-level">'+[['model','Модель'],['color','Модель × цвет'],['size','Модель × цвет × размер'],['sku','Артикул / кабинет']].map(([k,v])=>'<option value="'+k+'" '+(k===state.level?'selected':'')+'>'+v+'</option>').join('')+'</select></label><label>Модель<select id="abx-model">'+options(data.models.map(x=>x.model),state.model)+'</select></label><label>Поиск<input id="abx-search" type="search" value="'+esc(state.search)+'" placeholder="Артикул / цвет / размер"></label><button class="btn" data-abx-export>Скачать CSV</button><button class="btn" data-abx-reset>Сбросить</button></div>'+(state.level==='model'?'<div class="abx-model-grid">'+rows.slice(page*25,page*25+25).map(({row,cls,share})=>productCard(row,cls,share)).join('')+'</div>':'<div class="abx-scroll"><table>'+thead+'<tbody>'+rows.slice(page*25,page*25+25).map(({row,cls,share})=>orderRow(row,cls,share)).join('')+'</tbody></table></div>')+pager(rows.length,page)+'<p class="abx-note">Сумма выкупа — по нашей цене исходного заказа, не финансовая реализация. Заказано — штуки, не уникальные номера заказов. Возвраты и отказы не смешиваются. Если статусы не сходятся, открыто и процент закрытых не рассчитываются.</p>');
  view.out.innerHTML=coverageLine+'<nav class="abx-mode"><button data-abx-mode="orders" aria-pressed="'+(state.mode==='orders')+'">📦 Спрос и выкуп</button><button data-abx-mode="finance" aria-pressed="'+(state.mode==='finance')+'">₽ Финансовый вклад</button></nav>'+(state.mode==='orders'?kpis+table:financeView())+sources;
  for(const img of view.out.querySelectorAll('img.abx-photo'))img.onerror=()=>{const p=document.createElement('span');p.className='abx-photo abx-placeholder';p.textContent='◈';img.replaceWith(p);};
  view.out.onclick=e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;if(d.abxMode){state.mode=d.abxMode;state.page=0;state.group='';state.search='';render();}else if(d.abxMetric){state.metric=d.abxMetric;state.page=0;state.group='';render();}else if(d.abxGroup){state.group=state.group===d.abxGroup?'':d.abxGroup;state.page=0;render();}else if(d.abxPage){state.page=Math.max(0,state.page+Number(d.abxPage));render();}else if(d.abxModel){const x=data.models.find(x=>x.model===d.abxModel);if(x)detail(x);}else if(d.abxRow){const x=arranged.find(x=>x.key===d.abxRow);if(x)detail(x);}else if('abxExport'in d)saveCsv(rows);else if('abxReset'in d){state.model='';state.search='';state.group='';state.page=0;render();}};
  view.out.onchange=e=>{const k=e.target.id.replace('abx-','');if(['level','model','search'].includes(k)){state[k]=e.target.value;state.page=0;state.group='';render();}};
  const search=view.out.querySelector('#abx-search');if(search)search.onkeydown=e=>{if(e.key==='Enter'){state.search=e.target.value;state.page=0;render();}};
 }
 async function load(force=false){
  view??=init();if(!view)return;const r=getRange(),store=window.skosDotReportStore, t=++token;
  if(!r.from||!r.through||rdays(r)<1||rdays(r)>366||r.through>today()){view.status.textContent='Укажите допустимый период до 366 дней.';view.out.replaceChildren();return;}
  if(!store?.listDetails){view.status.textContent='Войдите в SKOS Finance для доступа к приватным отчётам.';view.out.replaceChildren();cache=null;return;}
  view.status.textContent='Загружаем товарные отчёты…';
  try{
   if(force||cache?.store!==store){const now=today(),start=new Date(Date.parse(now)-90*dayMs).toISOString().slice(0,10);cache={store,promise:Promise.all([store.listDetails(start,now),fetch(new URL('./abc-photos.json?v=20261223-1',import.meta.url)).then(x=>x.ok?x.json():{}).catch(()=>({}))])};}
   const [details,pics]=await cache.promise;if(t!==token||window.skosDotReportStore!==store)return;
   loadedDetails=details;data=calculateOrders(details,r,parse,pics);const resolve=makeCostResolver({models:m=>window.skosCostCatalogModels?.(m,loadedDetails)||window.directoryModels?.(m)||[],canonical:k=>window.canonicalDirectoryModel?.(k),cost:(k,m,org)=>window.directoryModelRubCost?.(k,m,org)});
   finance=calendarFinance(details,r,resolve,parse,pics);view.status.textContent='Период '+r.from+' — '+r.through+' (МСК). Отчёты, загруженные в SKOS Finance.';render();
  }catch(e){if(t===token){cache=null;view.status.textContent='Не удалось загрузить отчёты. Нажмите «Обновить отчёты».';view.out.replaceChildren();}}
 }
 const redraw=()=>{const legacy=document.getElementById('abc-legacy-board');if(legacy)legacy.hidden=true;root()?.removeAttribute('hidden');document.getElementById('ue-abc-link')?.remove();document.getElementById('tab-abc')?.setAttribute('aria-labelledby','az-title');void load(false);};
 for(const ev of ['skos-dot-reports-updated','skos-sales-details-updated'])document.addEventListener(ev,()=>{cache=null;if(window.db?.tab==='abc')void load(true);});
 return redraw;
}
