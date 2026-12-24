import {addReviewData} from './summary-order-review.mjs?v=20261224-wbwithheld';
import {renderSchemeMovement} from './scheme-movement.mjs?v=20261224-1';
import {renderMovementOverview} from './movement-overview.mjs?v=20261223-1';
import {renderSalesProcessBoard} from './sales-process-board.mjs?v=20261223-1';
import {summarizeWB,paintWB} from './wb-finance.mjs?v=20261224-wbwithheld';
import {wbIds,renderCrossTable} from './marketplace-unified.mjs?v=20261224-wbwithheld';
import {ymIds,summarizeYM,paintYM} from './ym-movement.mjs?v=2';
export const shops = Object.freeze({'3382282':'ООО «СКОС»','189791':'MSKOS FASHION','721932':'KEMOFF'});
export const stages = Object.freeze([['assembly','Ожидает сборки'],['dispatch','Ожидает отгрузки'],['transit','Доставляется'],['pickup','Ожидает в ПВЗ'],['delivered','Доставлено'],['cancelled','Отменено'],['other','Другой статус']]);
const amount = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',minimumFractionDigits:2});
const count = new Intl.NumberFormat('ru-RU');
const percent = new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:2});
const rub=n=>Number.isFinite(n)?amount.format(n):'—';
const num=n=>Number.isFinite(n)?count.format(n):'—';
const pct=(n,d)=>Number.isFinite(n)&&d>0?percent.format(n/d):'—';
const dayRange=(from,to)=>{
  const dates=[];
  for(let n=Date.parse(from+'T00:00:00Z'),end=Date.parse(to+'T00:00:00Z');n<=end;n+=86400000) {
    if(dates.length>=366)return null;
    dates.push(new Date(n).toISOString().slice(0,10));
  }
  return dates;
};
const fact=()=>({qty:0,sellerRub:0,buyerRub:0});
function add(a,b) {for(const k of Object.keys(a))a[k]+=b[k];}
function safeMoney(n){return Number.isFinite(n)?Math.round(n*100)/100:null;}
function completeSum(rows,key) {
  return rows.length && rows.every(r=>Number.isFinite(r.values?.[key])) ? safeMoney(rows.reduce((sum,r)=>sum+Math.round(r.values[key]*100)/100,0)):null;
}
function sumFact(rows,read) {
  if(!rows.length)return null;
  const result=fact();
  for(const row of rows)add(result,read(row.orderFlow));
  result.sellerRub=safeMoney(result.sellerRub);result.buyerRub=safeMoney(result.buyerRub);
  return result;
}
export function summarizeSalesProcess(snapshots,{from,through,shop='ALL'}){
  const dates=dayRange(from,through);if(!dates?.length)throw new Error('Проверьте даты: не более 366 дней.');
  const selected=shop==='ALL'?Object.keys(shops):Object.hasOwn(shops,shop)?[shop]:[];
  if(!selected.length)throw new Error('Неизвестный кабинет.');
  const wanted=new Set(dates),rowsByDate=new Map();const unique=new Set();
  for(const report of snapshots||[]){
    if(!wanted.has(report.date))continue;
    for(const row of report.payload?.rows||[]){
      const id=row.shop || (row.mp==='OZON' && /скос/i.test(row.org||'')?'3382282':'');
      if(row.mp!=='OZON'||!selected.includes(id))continue;
      // The authorized report store supplies one latest cumulative snapshot per shop/day.
      const k=[report.date,id,row.scheme||''].join('|');
      if(unique.has(k))throw new Error('Повтор данных кабинета за дату.');
      unique.add(k);
      const entry={...row,shop:id,date:report.date};
      if(!rowsByDate.has(report.date))rowsByDate.set(report.date,[]);
      rowsByDate.get(report.date).push(entry);
    }
  }
  const rows=[...rowsByDate.values()].flat();
  const flowRows=rows.filter(r=>r.orderFlow);
  const rowCoverage=new Set(rows.filter(r=>!r.scheme).map(r=>r.date+'|'+r.shop));
  const flowCoverage=new Set(flowRows.filter(r=>!r.scheme).map(r=>r.date+'|'+r.shop));
  const covered=completeSum(flowRows,'orderedUnits');
  const sums=Object.fromEntries(['orders','orderedUnits','orderedSellerRub','orderedBuyerRub','sQty','rQty','rev','ret','pay','receivedPayout','com','log','adv','storage','other','penalties','payoutAdjustments'].map(k=>[k,completeSum(rows,k)]));
  const stageMap=Object.fromEntries(stages.map(([k])=>[k,sumFact(flowRows,f=>f.stages[k])]));
  const netBuyout=sumFact(flowRows,f=>f.netBuyout),moneyReturn=sumFact(flowRows,f=>f.moneyReturn);
  const cohortSeller=completeSum(flowRows,'orderedSellerRub');
  const cohortBuyer=flowRows.length?safeMoney(Object.values(stageMap).reduce((s,v)=>s+v.buyerRub,0)):null;
  const freshness=selected.map(id=>{
    const scope=rows.filter(r=>r.shop===id),flow=scope.filter(r=>r.orderFlow);
    const status=flow.map(r=>r.orderFlow.statusAsOf).sort(),fin=flow.map(r=>r.orderFlow.financeAsOf).sort();
    return {shop:id,dates:new Set(scope.map(r=>r.date)).size,flowDates:new Set(flow.map(r=>r.date)).size,last:scope.map(r=>r.date).sort().at(-1),statusFrom:status[0],statusTo:status.at(-1),financeFrom:fin[0],financeTo:fin.at(-1)};
  });
  const daily=dates.map(date=>{
    const ds=rowsByDate.get(date)||[],f=ds.filter(r=>r.orderFlow),n=completeSum(f,'orderedUnits');
    return {date,orders:completeSum(ds,'orders'),units:completeSum(ds,'orderedUnits'),sellerRub:completeSum(ds,'orderedSellerRub'),buyerRub:completeSum(ds,'orderedBuyerRub'),
      flowUnits:n,bought:sumFact(f,r=>r.netBuyout),returns:sumFact(f,r=>r.moneyReturn),delivered:sumFact(f,r=>r.stages.delivered),cancelled:sumFact(f,r=>r.stages.cancelled),transit:sumFact(f,r=>r.stages.transit),pickup:sumFact(f,r=>r.stages.pickup),
      shops:new Set(ds.map(r=>r.shop)).size,flowShops:new Set(f.map(r=>r.shop)).size};
  });
  return {sums,stageMap,covered,cohortSeller,cohortBuyer,netBuyout,moneyReturn,coverage:rowCoverage.size,flowCoverage:flowCoverage.size,expected:dates.length*selected.length,freshness,daily};
}
const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const dateTime=s=>s?new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(new Date(s)):'—';
const mskToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const kpi=(title,n,details,style='')=>`<article class="sp-kpi ${style}"><span>${title}</span><strong>${n}</strong>${details}</article>`;
const detail=(label,value)=>`<div class="sp-detail"><span>${label}</span><b>${value}</b></div>`;
const statusRow=(title,v,covered,seller,buyer)=>`<tr><th scope="row">${title}</th><td>${num(v?.qty)}</td><td><span class="sp-percent">${pct(v?.qty,covered)}</span></td><td>${rub(v?.sellerRub)}</td><td>${pct(v?.sellerRub,seller)}</td><td>${rub(v?.buyerRub)}</td><td>${pct(v?.buyerRub,buyer)}</td></tr>`;
let view,request=0,activeStore,lastKey='',detailCache;
function initialize(){
  const target=document.getElementById('tab-sales-process');
  if(!target)return null;
  target.innerHTML=`<div class="summary-overview-heading"><h1>Процесс продажи</h1></div><p class="sp-intro">Заказ → сборка → доставка → выкуп или возврат → начисление → банк.</p>
    <div class="filters-box sp-filters" role="group" aria-label="Фильтры процесса продажи"><label>С даты <input type="date" id="sp-from"></label><label>По дату <input type="date" id="sp-through"></label><label>Площадка <select id="sp-market" class="filter-select"><option value="ALL">Все площадки</option><option value="OZON">Ozon</option><option value="WB">Wildberries</option><option value="YM">Яндекс Маркет</option></select></label><label>Кабинет <select id="sp-shop" class="filter-select"><option value="ALL">Все 3 юрлица</option>${Object.entries(shops).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}</select></label><label>Схема <select id="sp-scheme" class="filter-select"><option value="ALL">Все схемы</option><option value="FBS">FBS · наш склад</option><option value="FBO">FBO · склад маркетплейса</option></select></label><button type="button" class="btn" id="sp-refresh">Обновить загруженные данные</button></div><p id="sp-status" role="status"></p><div id="sp-result"></div>`;
  const from=target.querySelector('#sp-from'),through=target.querySelector('#sp-through'),shop=target.querySelector('#sp-shop'),market=target.querySelector('#sp-market'),scheme=target.querySelector('#sp-scheme');
  const today=mskToday();const chosen=window.skosSummaryPeriod?.view?.range;
  from.value=chosen?.from||today.slice(0,7)+'-01';through.value=chosen?.through||today;from.max=through.max=today;
  for(const e of [from,through,shop,market,scheme])e.addEventListener('change',()=>load(true));
  target.querySelector('#sp-refresh').addEventListener('click',()=>load(true,true));
  return {target,from,through,shop,market,scheme,status:target.querySelector('#sp-status'),out:target.querySelector('#sp-result')};
}
async function load(force=false,refreshDetails=false){
  view??=initialize();if(!view)return;
  const {from,through,shop,market,scheme,status,out}=view;
  const current=window.skosDotReportStore;
  const range={from:from.value,through:through.value,shop:shop.value,market:market.value,scheme:scheme.value};
  const key=JSON.stringify(range);
  if(!range.from||!range.through||range.from>range.through||range.through>mskToday()||!dayRange(range.from,range.through)?.length){out.replaceChildren();status.textContent='Укажите допустимый период (до 366 дней).';return;}
  if(!current?.listRange){out.replaceChildren();status.textContent='Нет доступа к отчётам DOT. Войдите в SKOS Finance.';activeStore=null;lastKey='';detailCache=undefined;return;}
  if(!force&&activeStore===current&&lastKey===key)return;
  activeStore=current;lastKey=key;const token=++request;
  out.replaceChildren();status.textContent='Загружаем отчёты DOT…';
  try {
    const rows=range.market==='ALL'||range.market==='OZON'?await current.listRange(range.from,range.through):[];
    if(token!==request||current!==window.skosDotReportStore)return;
    const r=summarizeSalesProcess(rows,range);
    const today=mskToday(),detailFrom=new Date(Date.parse(today+'T00:00:00Z')-90*86400000).toISOString().slice(0,10);
    let details=[],detailsError=false;
    if(current.listDetails){
      status.textContent='Загружаем товарную детализацию…';
      if(refreshDetails||detailCache?.store!==current||detailCache?.day!==today){
        const promise=current.listDetails(detailFrom,today);
        detailCache={store:current,day:today,promise};
      }
      const cache=detailCache;
      try{details=await cache.promise;}catch{detailsError=true;if(detailCache===cache)detailCache=undefined;}
    }
    if(token!==request||current!==window.skosDotReportStore)return;
    if(range.scheme!=='ALL'){renderSchemeMovement(out,details,range);status.textContent=detailsError?'Не удалось загрузить детализацию.':'';return;}
    const wb=summarizeWB(details,range.from,range.through,wbIds[range.shop]);
    const ym=summarizeYM(details,range.from,range.through,ymIds[range.shop]);addReviewData(details,range,wb,ym);
    const overview=document.createElement('div');out.append(overview);
    renderMovementOverview(overview,r,wb,ym,range.market);
    if(range.market==='ALL'){
      const fold=document.createElement('details');fold.className='mv-raw';const caption=document.createElement('summary');caption.textContent='Подробная таблица сравнения площадок';const cross=document.createElement('div');fold.append(caption,cross);out.append(fold);renderCrossTable(cross,r,wb,'ALL',{ym});
    }
    const selected=range.market==='ALL'?['OZON','WB','YM']:[range.market];
    const labels={OZON:['Ozon','ozon'],WB:['Wildberries','wildberries'],YM:['Яндекс Маркет','yandex-market']};
    for(const m of selected){
      const section=document.createElement('section');section.className='mv-platform-detail';section.id='mv-detail-'+m;
      const title=document.createElement('h2');title.className='mv-detail-heading';const logo=document.createElement('img');logo.src='assets/marketplaces/'+labels[m][1]+'.png';logo.alt='';title.append(logo,document.createTextNode(labels[m][0]+' · подробное движение товаров'));section.append(title);
      const body=document.createElement('div');section.append(body);out.append(section);
      if(m==='OZON'&&r.coverage)renderSalesProcessBoard(body,r,details,range,{detailsError});
      else if(m==='WB'&&wb.coverage)paintWB(body,wb);
      else if(m==='YM'&&ym.coverage)paintYM(body,ym);
      else body.textContent='Нет подтверждённых записей за выбранный период.';
    }
    status.textContent='';
  }catch(e){if(token===request){status.textContent='Не удалось загрузить отчёты. Повторите обновление.';lastKey='';}}
}
if(typeof window!=='undefined'){
  window.renderSalesProcess=()=>{void load();};
  document.addEventListener('skos-dot-reports-updated',()=>{lastKey='';if(window.db?.tab==='sales-process')void load(true);});
  document.addEventListener('skos-sales-details-updated',()=>{lastKey='';detailCache=undefined;if(window.db?.tab==='sales-process')void load(true,true);});
  if(window.db?.tab==='sales-process')window.render();
}

