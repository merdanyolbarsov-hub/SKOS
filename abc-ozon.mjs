import {mountAbc} from './abc-leaders.mjs?v=20261228-suitcost';
const shops={'3382282':'ООО «СКОС»','189791':'MSKOS FASHION','721932':'KEMOFF'};
const stageKeys=['assembly','dispatch','transit','pickup','delivered','cancelled','other','buyout','refund'];
const financeKeys=['realization','partners','recalc','commission','acquiring','outbound','reverse','advertising','otherFee'];
const stageLabels={assembly:'Сборка',dispatch:'Отгрузка',transit:'В пути',pickup:'ПВЗ клиента',delivered:'Доставлено',cancelled:'Отменено / отказ',other:'Другое',buyout:'Чистый выкуп',refund:'Возврат денег'};
const finLabels={realization:'Реализация после возвратов',partners:'Программы партнёров',recalc:'Перерасчёт услуг',commission:'Вознаграждение Ozon',acquiring:'Эквайринг',outbound:'Логистика туда',reverse:'Логистика обратно',advertising:'Реклама по связанным заказам',otherFee:'Другие связанные услуги'};
const names={'SKOS-FK':'Флисовый костюм FK','SKOS-FKZD':'Флисовый костюм на молнии','SKOS-FKY':'Флисовый костюм FKY','SKOS-FKPY':'Флисовый костюм FKPY','SKOS-B':'Классические брюки','SKOS-YR':'Рубашки YR','YR':'Рубашки YR','SKOS-SR':'Свитеры','SKOS-KK':'Костюмы KK','SKOS-SK':'Костюмы SK','SKOS-TR':'Рубашки TR'};
const num=new Intl.NumberFormat('ru-RU'), money=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}), percent=new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1});
const n=x=>Number.isFinite(x)?num.format(x):'—',rub=x=>Number.isFinite(x)?money.format(x/100):'—',pc=(a,b)=>Number.isFinite(a)&&b>0?percent.format(a/b):'—';
const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const normalize=s=>String(s||'').trim().toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ');
const blank=(keys)=>Object.fromEntries(keys.map(k=>[k,0]));
const sourceStamp=s=>new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(new Date(s));
const colorAliases={'беж':'бежевый','темнобеж':'темно-бежевый','темнобежевый':'темно-бежевый','темносерый':'темно-серый','темноголубая':'темно-голубой','голуьой':'голубой','коралловй':'коралловый','молосчный':'молочный','бело-серы':'бело-серые','бирюз':'бирюза','брюзовый':'бирюза'};
export function parseArticle(a){
 const raw=String(a||'').trim();
 // Standard exact size tokens; allow Latin size suffix joined to a Cyrillic color.
 const m=raw.match(/(?:^|\s)([2-9][XХ][LЛ]|[XХ]{1,5}[LЛ]|XXS|XS|S|M|М|L|Л|[2-6]\d)\s*$|(?<=[а-яё])([2-9]XL|X{1,5}L|XXS|XS|S|M|L|[2-6]\d)\s*$/iu);
 let size=m?(m[1]||m[2]).toUpperCase().replace(/Х/g,'X').replace(/Л/g,'L').replace(/М/g,'M'):'Не указан';
 if(size==='2XL')size='XXL';
 if(/^[X]{3,5}L$/.test(size))size=(size.length-1)+'XL';
 const base=m?raw.slice(0,m.index).trim():raw;
 const split=base.match(/^((?:SKOS-[A-Za-z0-9]+|YR|TW\d+|DVOYKAKOST)(?=\s|[а-яё]|$)|SKOS\s+[A-Za-z]+\s+\d+)(?:\s*(.+))?$/iu);
 const model=split?split[1].toUpperCase():base||'Без артикула';
 const sourceColor=split?.[2]?normalize(split[2]):'Не указан';
 const color=colorAliases[sourceColor]||sourceColor;
 return{model,color,size};
}
function initial(key,article,sku,title,shop){return {key,article,sku,title,shop,...parseArticle(article),q:blank(stageKeys),seller:blank(stageKeys),f:blank(financeKeys),financeCount:0,stock:0,stockKnown:false,days:new Map(),reasons:new Map(),children:[],photos:new Set()};}
function addTo(a,b){
 for(const k of stageKeys){a.q[k]+=b.q[k];a.seller[k]+=b.seller[k];}
 for(const k of financeKeys)a.f[k]+=b.f[k];
 a.financeCount+=b.financeCount;a.stock+=b.stock;a.stockKnown||=b.stockKnown;
 for(const [key,count] of b.days)a.days.set(key,(a.days.get(key)||0)+count);
 for(const [key,count] of b.reasons)a.reasons.set(key,(a.reasons.get(key)||0)+count);
 for(const pic of b.photos)a.photos.add(pic);
 a.children.push(b);
}
const ordered=x=>stageKeys.slice(0,7).reduce((s,k)=>s+x.q[k],0);
const sellerOrdered=x=>stageKeys.slice(0,7).reduce((s,k)=>s+x.seller[k],0);
const logistics=x=>-(x.f.outbound+x.f.reverse);
const fees=x=>-(x.f.commission+x.f.acquiring+x.f.outbound+x.f.reverse+x.f.advertising+x.f.otherFee);
const accrued=x=>financeKeys.reduce((s,k)=>s+x.f[k],0);
const grossBuyout=x=>x.q.buyout+x.q.refund;
const ratio=(x,y)=>y>0?x/y:null;
export const metrics={orders:{label:'ABC · Заказано, шт.',v:ordered},sold:{label:'ABC · Покупки до возвратов, шт.',v:grossBuyout},buyout:{label:'ABC · Выкуп, шт.',v:x=>x.q.buyout},revenue:{label:'ABC · Реализация, ₽',v:x=>x.f.realization},cancelled:{label:'ABC · Отмены, шт.',v:x=>x.q.cancelled},refund:{label:'ABC · Возврат денег, шт.',v:x=>x.q.refund}};
export function computeAssortment(snapshots,range,photo={},filters={}){
 const selected=range.shop==='ALL'?Object.keys(shops):[range.shop], scope=snapshots.filter(s=>selected.includes(s.shop));
 const orderScope=scope.filter(s=>s.kind==='orders'),finScope=scope.filter(s=>s.kind==='finance'),stockScope=scope.filter(s=>s.kind==='warehouse');
 const intersects=s=>s.from<=range.through&&s.through>=range.from;
 const coverage=scope=>selected.filter(id=>scope.some(s=>s.shop===id&&s.from<=range.from&&s.through>=range.through&&!s.stale)).length;
 const rows=new Map();
 const make=(s,r)=>{const [day,kind,sku,art,title]=r;const key=s.shop+'|'+sku;let x=rows.get(key);if(!x){x=initial(key,art,sku,title,s.shop);let url=photo[sku];if(/^https:\/\/ir-\d+\.ozone\.ru\/s3\/[^\s"'<>]+\.jpg$/u.test(url||''))x.photos.add(url);rows.set(key,x);}return x;};
 for(const s of orderScope.filter(intersects))for(const r of s.rows){const [d,k,,,,q,c,,reason]=r;if(d<range.from||d>range.through||!stageKeys.includes(k))continue;const x=make(s,r);x.q[k]+=q;x.seller[k]+=c||0;if(k==='buyout'){const month=d.slice(0,7);x.days.set(month,(x.days.get(month)||0)+q);}if(k==='cancelled'||k==='refund'){const a=k+'|'+(reason||'Без детализации');x.reasons.set(a,(x.reasons.get(a)||0)+q);}}
 for(const s of finScope.filter(intersects))for(const r of s.rows){const [d,k,,,,,c]=r;if(d<range.from||d>range.through||!financeKeys.includes(k))continue;const x=make(s,r);x.f[k]+=c;x.financeCount++;}
 for(const s of stockScope)for(const r of s.rows){if(r[1]!=='available')continue;const x=make(s,r);x.stock+=r[5];x.stockKnown=true;}
 const all=[...rows.values()].filter(x=>ordered(x)>0||x.financeCount||x.stockKnown);
 // Absence of a SKU from the stock sheet is not proof of zero inventory.
 const query=normalize(filters.search),f=all.filter(x=>(!filters.model||x.model===filters.model)&&(!filters.color||x.color===filters.color)&&(!filters.size||x.size===filters.size)&&(!query||normalize([x.title,x.article,x.sku,x.model,x.color,x.size,shops[x.shop]].join(' ')).includes(query)));
 function group(level){const out=new Map();for(const x of f){const key=level==='sku'?x.key:level==='model'?x.model:level==='color'?x.model+'|'+x.color:level==='size'?x.model+'|'+x.color+'|'+x.size:x.size;
  if(level==='sku'){out.set(key,x);continue;}
  if(!out.has(key)){const a=initial(key,x.article,x.sku,x.title,x.shop);a.model=x.model;a.color=level==='model'?'Все цвета':x.color;a.size=level==='size'||level==='globalSize'?x.size:'Все размеры';out.set(key,a);}addTo(out.get(key),x);
 }return [...out.values()];}
 const total=initial('total','','','','');for(const x of f)addTo(total,x);
 return {total,all,f,models:group('model'),colors:group('color'),sizes:group('size'),globalSizes:group('globalSize'),group,coverage:coverage(orderScope),financialCoverage:coverage(finScope),stockCoverage:selected.filter(id=>stockScope.some(s=>s.shop===id)).length,expected:selected.length,orderScope,finScope,stockScope};
}
export function classify(rows,metric='buyout'){
 let m=metrics[metric]?.v||metrics.buyout.v;
 const a=rows.map(row=>({row,value:Math.max(0,m(row))})).sort((a,b)=>b.value-a.value||a.row.key.localeCompare(b.row.key,'ru'));
 const total=a.reduce((s,x)=>s+x.value,0);let run=0;
 return a.map(x=>{const before=total?run/total:1;run+=x.value;return {...x,abc:x.value===0?'C':before<.8?'A':before<.95?'B':'C',share:total?x.value/total:null,cumulative:total?run/total:null};});
}
function monthsBetween(from,to){const a=[];let d=new Date(from.slice(0,7)+'-01T00:00:00Z');while(d.toISOString().slice(0,7)<=to.slice(0,7)){const start=d.toISOString().slice(0,10);d.setUTCMonth(d.getUTCMonth()+1);const end=new Date(d-86400000).toISOString().slice(0,10);if(start>=from&&end<=to)a.push(start.slice(0,7));if(a.length>120)break;}return a;}
export function xyz(x,range,scope){const months=monthsBetween(range.from,range.through).filter(m=>{const end=new Date(m+'-01T00:00:00Z');end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0);return scope.length&&scope.every(s=>s.from<=m+'-01'&&s.through>=end.toISOString().slice(0,10)&&!s.stale);});if(months.length<3)return null;const values=months.map(m=>x.days.get(m)||0),avg=values.reduce((a,b)=>a+b,0)/values.length;if(!avg)return null;const cv=Math.sqrt(values.reduce((a,b)=>a+(b-avg)**2,0)/values.length)/avg;return cv<=.1?'X':cv<=.25?'Y':'Z';}

if(typeof window!=='undefined'){
 window.renderAbcTab=window.renderAbc=mountAbc(parseArticle);
 if(window.db?.tab==='abc')window.renderAbcTab();
}
