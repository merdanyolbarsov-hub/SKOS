// Read-only bridge: no Firebase writes, no credentials, only aggregate ruble values.
import {aggregateOPIU,scopedAccounts,selectedRange} from './opiu-360.mjs?v=20261228-suitcost';
import {makeCostResolver} from './unit-costs.mjs?v=20261228-suitcost';
import {reserveStore} from './unit-reserve.mjs?v=20261228-suitcost';
const CALC_ORIGIN='https://skos-tax-planner.minorhill2.chatgpt.site';
const PROFILES={m:{shop:'189791',label:'М-СКОС',pattern:/189791|MSKOS|M[-‑]SKOS|М[-‑]СКОС|МАВЛЮДА|^O[23]$/i},s:{shop:'3382282',label:'ООО СКОС',pattern:/3382282|ООО.*СКОС|ООО.*SKOS|^O7$/i},k:{shop:'721932',label:'КМФ / KEMOFF',pattern:/721932|KEMOFF|KEMOV|КМФ|КЕМОФ|ТЫРРЫКОВ|^O5$/i}};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const dateShift=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*864e5).toISOString().slice(0,10);
const money=n=>Math.round(n*100)/100;
function manualCompanyExpenses(profile,range){
 const W=window,db=W.db||{},start=range.from.slice(0,7),end=range.through.slice(0,7);
 const visible=W.skosOrganizationArchive?.predicate(db)?.visible||(()=>true);
 const match=org=>visible(org)&&(profile.pattern.test(String(org))||profile.pattern.test(String(db.orgs?.find?.(x=>x.id===org)?.name||'')));
 const rows=(db.expenses||[]).filter(x=>match(x.org)&&String(x.yr)+'-'+String(x.mo).padStart(2,'0')>=start&&String(x.yr)+'-'+String(x.mo).padStart(2,'0')<=end);
 if(!rows.length)return null;
 let sum=0;
 for(const row of rows){const n=typeof row.amt==='string'?Number(row.amt.replace(/\s/g,'').replace(',','.')):row.amt,rate=row.cur==='USD'?W.getAccountingRate?.(row.yr+'-'+String(row.mo).padStart(2,'0')):row.cur&&row.cur!=='RUB'&&row.cur!=='₽'?null:1;if(!Number.isFinite(n)||!Number.isFinite(rate)||rate<=0)return null;sum+=n*rate;}
 return Number.isFinite(sum)&&sum>=0?money(sum):null;
}
function asAmount(v,sign=1){return Number.isFinite(v)&&v*sign>=0?money(v*sign/100):null;}
export function summarizeForTax({data,profile,year,range,manualExpense}){
 if(!data.available||!Number.isFinite(data.sales)||!Number.isFinite(data.returns))throw Error('За выбранный период нет доступных финансовых движений по этому юрлицу.');
 const entries=data.entries.filter(e=>e.available),sum=k=>entries.reduce((n,e)=>n+(Number.isFinite(e.amounts?.[k])?e.amounts[k]:0),0);
 const notes=[];
 const revenue=asAmount(data.sales),refunds=asAmount(data.returns,-1);
 if(revenue===null||refunds===null||refunds>revenue)throw Error('Знаки реализаций и возвратов требуют сверки.');
 if(!data.full)notes.push('Не все кабинеты или дни покрыты финансовыми отчётами. Суммы неполные.');
 if(data.costMissing)notes.push('Себестоимость части движений неизвестна: '+data.costMissing+'. Не импортируется как ноль.');
 const chargeTotal=asAmount(sum('penalty')+sum('other'),-1);
 if(manualExpense===null)notes.push('Расходы юрлица из журнала не подтверждены. Проверьте другие расходы вручную.');
 const otherCost=chargeTotal===null||manualExpense===null?null:money(chargeTotal+manualExpense);
 if(sum('adjustment')!==0)notes.push('Есть финансовые корректировки. Уточните их классификацию у бухгалтера; не включены в доходы/расходы автоматически.');
 if(data.wbUnconfirmed)notes.push('Проверьте рекламу Wildberries вне финансовых отчётов.');
 notes.push('Общие расходы группы SKOS не распределяются по юрлицам автоматически. Внесите относящуюся к компании долю отдельно.');
 const amounts={revenue,refunds,cost:asAmount(data.cogs),commission:asAmount(sum('commission')+sum('acquiring'),-1),advertising:asAmount(sum('advertising'),-1),logistics:asAmount(sum('logistics')+sum('storage'),-1),returns:asAmount(sum('reverse'),-1),otherCost};
 if(Object.values(amounts).some(v=>v===null))notes.push('Неизвестные, неполные или обратные по знаку суммы оставлены пустыми.');
 return{format:'skos-finance-tax-v1',profile,year,from:range.from,through:range.through,full:data.full===true,available:data.available,total:data.total,costMissing:data.costMissing||0,asOf:new Date().toISOString(),amounts,notes};
}
async function read(profile,year){
 const W=window,org=PROFILES[profile];if(!org)throw Error('Для этого профиля нет проверенного сопоставления кабинетов.');
 const store=W.skosDotReportStore;
 if(!store?.listDetails)throw Error('Войдите в SKOS Finance и дождитесь загрузки.');
 const range=selectedRange(year,'ALL',today());
 if(!range)throw Error('Выбранный год ещё не начался или отчёты отсутствуют.');
 // Same existing read path as OPIU-360. Recent snapshots may contain longer cumulative periods.
 // Request the existing 90-day publication window, and never invent unavailable dates.
 const date=today(),details=await store.listDetails(dateShift(date,-90),date);
 const modelSource=m=>W.skosCostCatalogModels?.(m,details)||W.directoryModels?.(m)||[];
 const cost=makeCostResolver({models:modelSource,canonical:k=>W.canonicalDirectoryModel?.(k),cost:(k,m,o)=>W.directoryModelRubCost?.(k,m,o)});
 const reserve=reserveStore({models:modelSource,canonical:k=>W.canonicalDirectoryModel?.(k),rate:m=>W.SkosCostV2?.rate(m)??W.getAccountingRate?.(m),read:()=>W.db?.erp?.unitExpenseReservesV1,canChange:()=>false});
 const accounts=scopedAccounts(org.shop,'ALL');
 if(!accounts.length)throw Error('Не удалось сопоставить кабинеты.');
 const result=aggregateOPIU(details,accounts,range,cost,reserve,{});
 return summarizeForTax({data:result,profile,year,range,manualExpense:manualCompanyExpenses(org,range)});
}
function mount(){
 const params=new URLSearchParams(location.search);if(params.get('taxImport')!=='1')return;
 const profile=params.get('taxProfile'),year=params.get('taxYear'),nonce=params.get('taxNonce');
 if(!Object.hasOwn(PROFILES,profile)||!['2026','2027'].includes(year)||!nonce||!/^[a-f0-9-]{36}$/i.test(nonce))return;
 if(document.getElementById('skos-tax-bridge'))return;
 const pane=document.createElement('section');pane.id='skos-tax-bridge';
 pane.setAttribute('aria-label','Передача данных налогов');Object.assign(pane.style,{position:'fixed',right:'12px',bottom:'12px',width:'min(430px, calc(100vw - 24px))',background:'#fff',color:'#17283c',border:'1px solid #c5d4e5',borderRadius:'12px',padding:'16px',boxShadow:'0 8px 30px #14243b33',zIndex:'999',font:'14px/1.4 system-ui,sans-serif'});
 pane.innerHTML='<h2 style="font-size:18px;margin:0 0 6px">Налоговый калькулятор</h2><p id="skos-tax-bridge-label" style="margin:0 0 9px"></p><p id="skos-tax-bridge-status" role="status" style="margin:0 0 12px;color:#4e6176">Войдите в SKOS Finance, если требуется. Затем передайте агрегированные суммы. Запись в Firebase не выполняется.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" id="skos-tax-send" class="btn btn-success">Передать данные</button><button type="button" id="skos-tax-download" class="btn">Скачать JSON</button><button type="button" id="skos-tax-close" class="btn">Закрыть</button></div><label style="display:flex;gap:7px;align-items:center;margin-top:10px"><input type="checkbox" id="skos-tax-auto"> Предлагать обновлённые суммы после обновления отчётов (пока эта вкладка открыта)</label>';
 document.body.append(pane);const el=id=>document.getElementById(id),status=el('skos-tax-bridge-status');el('skos-tax-bridge-label').textContent=PROFILES[profile].label+' · '+year+' год · только чтение';
 let approved=false,busy=false,lastPayload='',timer=null;
 async function send(download=false){
  if(busy)return;busy=true;el('skos-tax-send').disabled=true;el('skos-tax-download').disabled=true;status.textContent='Читаем доступные финансовые реестры…';
  try{const result=await read(profile,year);const serialized=JSON.stringify(result);if(download){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([serialized],{type:'application/json'}));a.href=url;a.download='SKOS-tax-'+profile+'-'+year+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);status.textContent='Файл подготовлен. Загрузите его в налоговый калькулятор.';}else if(window.opener){window.opener.postMessage({type:'skos-finance-tax-data',nonce,payload:result},CALC_ORIGIN);approved=true;lastPayload=serialized;status.textContent='Данные переданы. Вернитесь в калькулятор и проверьте суммы.';}else status.textContent='Связь с вкладкой отсутствует. Скачайте JSON и импортируйте его в калькулятор.';}
  catch(e){status.textContent=e.message||'Не удалось прочитать отчёты.';}
  finally{busy=false;el('skos-tax-send')?.removeAttribute('disabled');el('skos-tax-download')?.removeAttribute('disabled');}
 }
 const update=()=>{if(approved&&el('skos-tax-auto')?.checked){clearTimeout(timer);timer=setTimeout(()=>send(),1500);}};
 const events=['skos-dot-reports-updated','skos-sales-details-updated'];for(const e of events)document.addEventListener(e,update);
 el('skos-tax-send').onclick=()=>send();
 el('skos-tax-download').onclick=()=>send(true);
 el('skos-tax-close').onclick=()=>{for(const e of events)document.removeEventListener(e,update);clearTimeout(timer);pane.remove();};
}
if(typeof window!=='undefined'){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();}
