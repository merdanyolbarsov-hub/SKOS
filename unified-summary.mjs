import {paintDataCoverage,coverageMessage,coverageScope} from './data-coverage.mjs?v=20261225-fresh';
import {paintPayoutOverview} from './payout-overview.mjs?v=20261223-1';
import {paintExecutiveCross,setMarketplaceIcon} from './summary-executive-cross.mjs?v=20261224-brand-themes';
import {addReviewData} from './summary-order-review.mjs?v=20261224-wbwithheld';
import {ymIds,summarizeYM,paintYMFinance} from './ym-movement.mjs?v=2';
import {summarizeSalesProcess} from './sales-process.mjs?v=20261224-wbwithheld';
import {summarizeWB} from './wb-finance.mjs?v=20261224-wbwithheld';
import {wbIds,renderCrossTable} from './marketplace-unified.mjs?v=20261224-wbwithheld';
import {paintLinkedOpiuSummary} from './opiu-360.mjs?v=20261226-summary-tax';
const shopNames={'3382282':'ООО «СКОС»','189791':'MSKOS FASHION','721932':'KEMOFF',ALL:'Все 3 юрлица'};
const msk=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
let seq=0, cache,payoutSeq=0;
const payoutHost=()=>document.getElementById('payout-overview');
const payMessage=t=>{const h=payoutHost();if(h)h.textContent=t;};
async function loadOzonPayout(shop,market){const key=++payoutSeq;const h=payoutHost(),store=window.skosDotReportStore;if(!h)return;payMessage('Загружаем календарь выплат…');coverageMessage();if(!shop||!store?.listDetails){payMessage('Не удалось загрузить календарь выплат.');coverageMessage('Данные: войдите в SKOS Finance');return;}try{const today=msk(),since=new Date(Date.parse(today)-90*86400000).toISOString().slice(0,10);const [d,reports]=await Promise.all([store.listDetails(since,today),store.listRange(since,today)]);if(key===payoutSeq&&window.db?.tab==='dash'){paintDataCoverage(reports,d,{from:since,today,market,shop});paintPayoutOverview(h,d,shop,market);}}catch{if(key===payoutSeq){payMessage('Не удалось загрузить календарь выплат.');coverageMessage('Данные: не удалось проверить');}}}

function resolveShop(org){
 if(org==='ALL'||org==='DOT:ALL')return 'ALL';
 if(org.startsWith('DOT:'))return Object.hasOwn(wbIds,org.slice(4))?org.slice(4):null;
 const name=(window.db?.orgs||[]).find(x=>x.id===org)?.name||org;
 if(/джуманиязова|mskos|melskos/i.test(name))return '189791';
 if(/тыррыков|kemoff/i.test(name))return '721932';
 if(/ооо.*скос|ооо.*skos/i.test(name))return '3382282';
 return null;
}

const summaryChoices=[['DOT:ALL','Все 3 магазина'],['DOT:3382282','ООО «СКОС»'],['DOT:189791','MSKOS'],['DOT:721932','KEMOFF']];
// Filter presentation only: the underlying legal entity directory and account data stay untouched.
function simplifySummaryShops(){
 const select=document.getElementById('f-org');if(!select)return;
 const current=select.value, oldLabel=select.selectedOptions[0]?.textContent||'';
 const shop=resolveShop(current)||resolveShop(oldLabel)||'ALL';
 const selected='DOT:'+shop;
 if(select.options.length!==summaryChoices.length||summaryChoices.some(([value,label],i)=>select.options[i]?.value!==value||select.options[i]?.textContent!==label)){
   select.replaceChildren(...summaryChoices.map(([value,label])=>new Option(label,value)));
 }
 select.value=selected;
}

function dates({year,month,range}){
 const today=msk();if(range?.from&&range?.through)return {from:range.from,through:range.through};
 if(year==='ALL'){return {from:new Date(Date.parse(today)-89*86400000).toISOString().slice(0,10),through:today};}
 const m=month==='ALL'?'01':month;
 const from=year+'-'+m+'-01';
 const last=new Date(Date.UTC(+year,month==='ALL'?12:+month,0)).toISOString().slice(0,10);
 return {from,through:last<today?last:today};
}
window.hideCrossSummary=()=>{seq++;let h=document.getElementById('cross-summary');h?.classList.add('hidden');document.getElementById('tab-dash')?.classList.remove('cross-summary-active');};
window.renderCrossSummary=async ({year,month,org,market,scheme,range})=>{
 const t=document.getElementById('tab-dash'),h=document.getElementById('cross-summary');if(!h)return;
 const single=document.getElementById('summary-opiu-single');if(single)single.hidden=true;
 t.classList.add('cross-summary-active');h.classList.remove('hidden');setMarketplaceIcon(market);++payoutSeq;payMessage('Загружаем календарь выплат…');coverageMessage();
 const id=++seq,shop=resolveShop(org),d=dates({year,month,range});
 const msg=s=>h.innerHTML='<p class="sp-alert sp-warning">'+s+'</p>';
 if(!shop){msg('Для выбранного юридического лица магазин DOT не сопоставлен.');void loadOzonPayout('ALL',market);return;}
 if(scheme!=='ALL'){msg('Финансовые отчёты WB не делятся достоверно по FBO/FBS. Выберите «Все схемы».');void loadOzonPayout(shop,market);return;}
 if(d.from>d.through){msg('Нет данных за будущий период.');void loadOzonPayout(shop,market);return;}
 const span=(Date.parse(d.through)-Date.parse(d.from))/86400000+1;
 if(span>366){msg('Выберите период не более 366 дней для точного сопоставления.');void loadOzonPayout(shop,market);return;}

 const store=window.skosDotReportStore;if(!store?.listDetails){msg('Войдите в SKOS Finance для просмотра.');coverageMessage('Данные: войдите в SKOS Finance');return;}
 const key=JSON.stringify([d,market,shop]);h.innerHTML='<div class="sp-muted">Загружаем отчёты площадок…</div>';
 try{
 const today=msk(),since=new Date(Date.parse(today)-90*86400000).toISOString().slice(0,10);
 const [globalRows,details]=await Promise.all([store.listRange(since,today),store.listDetails(since,today)]);
 if(id!==seq||window.db?.tab!=='dash')return;
 const coverage=paintDataCoverage(globalRows,details,{from:since,today,market,shop});
 // Default current-month range follows the latest available date. Historical
 // custom ranges must never be rewritten; partial account coverage remains visible.
 const selected=coverage&&coverageScope(coverage,market,shop);
 if(!range&&year===today.slice(0,4)&&month===today.slice(5,7)&&selected?.latestAvailable>=d.from&&selected.latestAvailable<d.through)d.through=selected.latestAvailable;
 const rows=market==='ALL'?(d.from>=since&&d.through<=today?globalRows:await store.listRange(d.from,d.through)):[];
 if(id!==seq||window.db?.tab!=='dash')return;
 const oz=market==='ALL'?summarizeSalesProcess(rows,{...d,shop}):null;
 const wb=summarizeWB(details,d.from,d.through,wbIds[shop]);
 const ym=summarizeYM(details,d.from,d.through,ymIds[shop]);addReviewData(details,d,wb,ym);
 const cap=document.createElement('p');cap.className='sp-intro';cap.textContent='Период: '+d.from+' — '+d.through+(year==='ALL'&&!range?' · последние 90 дней':'')+' · '+shopNames[shop];
 const payout=payoutHost();if(payout)paintPayoutOverview(payout,details,shop,market);
 h.replaceChildren(cap);const financeLink=document.createElement('div');h.append(financeLink);try{paintLinkedOpiuSummary(financeLink,details,{range:d,shop,market,scheme});}catch{financeLink.textContent='Не удалось рассчитать ОПиУ для этого периода. Откройте ОПиУ отдельно.';}const overview=document.createElement('div');h.append(overview);paintExecutiveCross(overview,oz,wb,ym,market);const detail=document.createElement('details');detail.className='xc-detail';const label=document.createElement('summary');label.textContent='Все финансовые строки · подробная таблица';detail.append(label);const host=document.createElement('div');detail.append(host);h.append(detail);renderCrossTable(host,oz,wb,market,{finance:true,ym});if(market==='ALL'||market==='YM'){const panel=document.createElement('details');panel.className='xc-detail';const title=document.createElement('summary');title.textContent='Яндекс Маркет · рубли, баллы, выплаты и отчёты по дням';panel.append(title);const content=document.createElement('div');panel.append(content);h.append(panel);paintYMFinance(content,ym.finance,ym.ids);}
 }catch(e){if(id===seq){msg('Не удалось получить подтверждённые данные. Обновите сводку.');payMessage('Не удалось загрузить календарь выплат.');coverageMessage('Данные: не удалось проверить');}}
};
document.addEventListener('skos-sales-details-updated',()=>{if(window.db?.tab==='dash')window.render?.();});
// The report store already reads from the server on new page loads. Recheck on
// return to a long-idle page without re-running the marketplace ingestion.
let backgroundAt=null, lastForegroundRead=0;
function revalidateSummary(){
 const store=window.skosDotReportStore;
 if(!store||window.db?.tab!=='dash'||Date.now()-lastForegroundRead<90000)return;
 lastForegroundRead=Date.now();store.invalidateCache?.();window.render?.();
}
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){backgroundAt=Date.now();return;}
 if(backgroundAt!==null&&Date.now()-backgroundAt>=90000)revalidateSummary();
 backgroundAt=null;
});
window.addEventListener('pageshow',event=>{if(event.persisted&&!document.hidden)revalidateSummary();});
if(window.db?.tab==='dash')window.render?.();
// Narrow, presentation-only routing: never rewrite the accounting core or its state.
const originalFill=window.fillAllSelects;
if(typeof originalFill==='function'){
 window.fillAllSelects=function(section,...args){
  const result=originalFill.call(this,section,...args);
  if((section||window.db?.tab)==='dash')simplifySummaryShops();
  return result;
 };
}
const originalDash=window.renderDashTab;
if(typeof originalDash==='function'){
 window.renderDashTab=function(...args){
  const filter=id=>document.getElementById(id)?.value||'ALL';
  simplifySummaryShops();
  const keys=window.marketplaceFinanceScope,period=window.skosSummaryPeriod;
  const market=window.skosSummaryMarketplace?.normalizeMarketplace(filter('f-mp'))||'ALL';
  if(market!=='OZON'&&period&&keys&&window.renderCrossSummary){
   return window.renderCrossSummary({year:filter('f-yr'),month:keys.month(filter('f-mo'))||'ALL',org:filter('f-org'),market,scheme:keys.fulfillment(filter('market-scheme'))||'ALL',range:keys.range(period.view.range)});
  }
  window.hideCrossSummary?.();const result=originalDash.apply(this,args);setMarketplaceIcon(market);const single=document.getElementById('summary-opiu-single');if(single){single.hidden=market!=='OZON';if(!single.hidden)paintLinkedOpiuSummary(single,[],{market,scheme:'ALL'});}void loadOzonPayout(resolveShop(filter('f-org')),market);return result;
 };
 if(window.db?.tab==='dash')window.render?.();
}


