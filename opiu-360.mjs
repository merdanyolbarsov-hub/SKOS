
import {computeLedger} from './finance-ledger.mjs?v=20261226-provisional';
import {makeCostResolver} from './unit-costs.mjs?v=20261226-orgtax';
import {reserveStore,calculateReserve} from './unit-reserve.mjs?v=20261226-reserve';
import {taxEstimate,taxTotals,validRate} from './management-tax.mjs?v=20261226-provisional';
const ORGS=[['3382282','ООО «СКОС»','250037737','82853934'],['189791','MSKOS','208229','70864889'],['721932','KEMOFF','1138201','191896135']];
const MARKETS=[['OZON','Ozon','ozLedger'],['WB','Wildberries','wbLedger'],['YM','Яндекс Маркет','ymLedger']];
const good=Number.isFinite, cents=x=>good(x)?Math.round(x*100):null;
const subtract=(a,b)=>good(a)&&good(b)?a-b:null;
const money=x=>good(x)?(x/100).toLocaleString('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}):'—';
const ratio=(v,base)=>good(v)&&base>0?(v/base*100).toLocaleString('ru-RU',{maximumFractionDigits:1})+'%':'—';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const mskDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const dateShift=(d,offset)=>new Date(Date.parse(d+'T00:00:00Z')+offset*864e5).toISOString().slice(0,10);
const countDays=(f,t)=>Math.max(0,Math.round((Date.parse(t)-Date.parse(f))/864e5)+1);
const marketCode=x=>{const s=String(x||'ALL').toUpperCase();return s==='ALL'?'ALL':/OZON|ОЗОН/.test(s)?'OZON':/WB|WILD|ВАЛБ/.test(s)?'WB':/YM|YANDEX|ЯНДЕКС/.test(s)?'YM':null};
const shopCode=x=>{const s=String(x||'ALL').toUpperCase();return s==='ALL'||/ВСЕ/.test(s)?'ALL':/3382282|ООО.*СКОС|ООО.*SKOS|^O7$/.test(s)?'3382282':/189791|MSKOS|M-SKOS|МАВЛЮДА|ДЖУМАНИЯЗОВА.*МАВЛЮДА|^O[23]$/.test(s)?'189791':/721932|KEMOFF|KEMOV|ТЫРРЫКОВ|^O5$/.test(s)?'721932':null};
export function selectedRange(year,month,today=mskDate()){
 if(!/^\d{4}$/.test(year))return null;
 const from=year+'-'+(month==='ALL'?'01':month)+'-01';
 if(!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(from))return null;
 const end=month==='ALL'?year+'-12-31':dateShift(new Date(Date.UTC(+year,+month,1)).toISOString().slice(0,10),-1);
 const through=[end,dateShift(today,-1)].sort()[0];
 return from<=through?{from,through}:null;
}
export function scopedAccounts(shop,market){
 if(!shop||!market)return [];
 return ORGS.filter(x=>shop==='ALL'||x[0]===shop).flatMap(([org,name,wb,ym])=>
 MARKETS.filter(x=>market==='ALL'||x[0]===market).map(([mp,platform,kind])=>({org,id:mp==='OZON'?org:mp==='WB'?wb:ym,name,mp,platform,kind})));
}
export function aggregateOPIU(details,accounts,range,cost,reserve,charges={}){
 const entries=accounts.map(a=>{
  const s=details.filter(x=>x.shop===a.id&&x.kind===a.kind&&!x.stale).sort((a,b)=>String(b.asOf).localeCompare(String(a.asOf)))[0];
  if(!s)return {...a,available:false,from:null,through:null,days:0};
  const from=[range.from,s.from].sort().at(-1),through=[range.through,s.through].sort()[0];
  if(from>through)return {...a,available:false,from:null,through:null,days:0};
  const e=computeLedger([s],[a],{from,through},cost).accounts[0];
  return {...e,from,through,sourceRevision:s.asOf||'',days:e.available?countDays(from,through):0,full:e.available&&from===range.from&&through===range.through};
 });
 const valid=entries.filter(x=>x.available),full=accounts.length>0&&valid.length===accounts.length&&valid.every(x=>x.full);
 const sumF=k=>valid.length?valid.reduce((s,x)=>s+(x.amounts[k]||0),0):null;
 const sales=sumF('sale'),returns=sumF('return'),rev=sales==null?null:sales+returns;
 const costMissing=valid.reduce((s,x)=>s+x.costMissing,0),costKnown=valid.reduce((s,x)=>s+x.costKnown,0);
 const cogs=valid.length&&!costMissing?valid.reduce((s,x)=>s+x.cost,0):null;
 const gross=subtract(rev,cogs);
 const fees=[['commission','acquiring'],['logistics','reverse'],['advertising'],['storage','penalty','other']].map(k=>valid.length?-k.reduce((s,i)=>s+sumF(i),0):null);
 const feeTotal=valid.length?fees.reduce((a,b)=>a+b,0):null,adjust=sumF('adjustment');
 const accrual=valid.length?valid.reduce((s,x)=>s+x.accrued,0):null;
 // Financial ledger adjustment rows are preserved separately. The calculation must reconcile to accrual.
 const contribution=subtract(accrual,cogs);
 // A one-movement exception is shown only as a separate known-only estimate. No missing cost is set to zero.
 const projection=valid.length===accounts.length&&valid.length&&costMissing<=1&&valid.every(a=>a.knownProjection)?{contribution:valid.reduce((n,a)=>n+a.knownProjection.contribution,0),cost:valid.reduce((n,a)=>n+a.knownProjection.cost,0),excludedRevenue:valid.reduce((n,a)=>n+a.knownProjection.excludedRevenue,0),excludedAccrual:valid.reduce((n,a)=>n+a.knownProjection.excludedAccrual,0),excluded:valid.flatMap(a=>a.knownProjection.excluded.map(e=>({...e,name:a.name,platform:a.platform,id:a.id})))}:null;
 const company=good(charges.company)?charges.company:null,tax=good(charges.tax)?charges.tax:null;
 const beforeTax=subtract(contribution,company),afterBooked=subtract(beforeTax,tax);
 const wbUnconfirmed=accounts.some(x=>x.mp==='WB')&&!charges.wbAdvertisingConfirmed;
 const unclassifiedAdjust=good(adjust)&&adjust!==0&&!charges.adjustmentsConfirmed;
 const canNet=full&&!wbUnconfirmed&&!unclassifiedAdjust&&charges.confirmed===true&&good(afterBooked);
 const net=canNet?afterBooked:null;
 const reserveCalc=calculateReserve(valid,contribution,reserve);
 const reserveValue=full?reserveCalc.total:null;
 const afterReserve=subtract(net,reserveValue);
 return {entries,full,available:valid.length,total:accounts.length,confirmedDays:valid.reduce((s,x)=>s+x.days,0),expectedDays:accounts.length*countDays(range.from,range.through),
  sales,returns,rev,cogs,costMissing,costKnown,gross,fees,feeTotal,adjust,accrual,contribution,projection,company,tax,beforeTax,afterBooked,net,reserve:reserveValue,afterReserve,reserveReason:reserveCalc.reason,wbUnconfirmed,unclassifiedAdjust,chargesConfirmed:charges.confirmed===true};
}
function manualCharges(scope,range){
 const W=window,db=W.db||{},allScope=scope.market==='ALL'&&scope.scheme==='ALL';
 if(!allScope)return {company:null,tax:null,confirmed:false,note:'Общие расходы не распределяем между площадками или схемами.'};
 const visible=W.skosOrganizationArchive?.predicate(db)?.visible||(()=>true);
 const code=org=>shopCode(org)||shopCode(db.orgs?.find?.(x=>x.id===org)?.name);
 const matches=org=>visible(org)&&(scope.shop==='ALL'?!!code(org)&&code(org)!=='ALL':code(org)===scope.shop||org===scope.org);
 const from=range.from.slice(0,7),through=range.through.slice(0,7);
 const expenses=(db.expenses||[]).filter(x=>matches(x.org)&&String(x.yr)+'-'+String(x.mo).padStart(2,'0')>=from&&String(x.yr)+'-'+String(x.mo).padStart(2,'0')<=through);
 const groupRows=W.SkosGroupExpenses?.entries(db,from,through)||[],groupTotal=W.SkosGroupExpenses?.total(db,from,through)??null;
 const shared=scope.shop==='ALL'?groupTotal:null;
 const nums=expenses.map(x=>{const v=typeof x.amt==='string'?Number(x.amt.replace(/\s/g,'').replace(',','.')):x.amt;if(!good(v))return null;const month=x.yr+'-'+String(x.mo).padStart(2,'0'),rate=x.cur==='USD'?W.getAccountingRate?.(month):1;return good(rate)&&rate>0?cents(v*rate):null;});
 const taxes=(db.taxes||[]).filter(x=>matches(x.org)&& (x.per?x.per>=from&&x.per<=through:(+x.yr>=+from.slice(0,4)&&+x.yr<=+through.slice(0,4)&&[1,2,3,4].includes(+x.kv)&&[1,2,3].some(i=>{const p=x.yr+'-'+String((+x.kv-1)*3+i).padStart(2,'0');return p>=from&&p<=through;}))));
 const tax=taxes.length&&typeof W.taxAccrualThrough==='function'?cents(W.taxAccrualThrough(from,through,matches)):null;
 const evidence=[expenses.map(x=>[x.id,x.org,x.yr,x.mo,x.cur,x.amt,x.cat]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))),taxes.map(x=>[x.id,x.org,x.per,x.yr,x.kv,x.type,x.amt,x.mSum]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))];
 const individual=expenses.length&&nums.every(good)?nums.reduce((s,x)=>s+x,0):null;
 const company=expenses.length&&!good(individual)?null:good(shared)?shared+(individual??0):individual;
 if(scope.shop==='ALL'&&groupRows.length)evidence.push(groupRows);
 return {company,individual,hasIndividual:expenses.length>0,shared,groupConfigured:good(groupTotal),tax,evidence,confirmed:false,note:good(shared)?'Общие расходы SKOS включены один раз в общий управленческий результат и не уменьшают налоговую базу.':good(groupTotal)?'Общие расходы SKOS не распределены по магазинам и не включены в их налоговую базу.':'Показаны внесённые расходы и начисленные налоги за месяц. Полнота пока не подтверждена.'};
}
export function fullClosedCalendarMonth(range,today){
 if(!range?.from||!range?.through||!today||!/^\d{4}-\d{2}-01$/.test(range.from))return false;
 const [y,m]=range.from.split('-').map(Number),end=dateShift(new Date(Date.UTC(y,m,1)).toISOString().slice(0,10),-1);
 return range.through===end&&end<today;
}
export async function reviewSignature(x,charges,range){
 const content=JSON.stringify([range.from,range.through,x.entries.map(a=>[a.id,a.from,a.through,a.available,a.sourceRevision,a.revenue,a.accrued,a.costMissing,a.cost,a.amounts,a.sold,a.returned,a.sourceRows]),charges.company,charges.tax,charges.evidence||[]]);
 const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(content));
 return 'v2:'+Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
function scopeOf(s){const today=mskDate();const year=/^\d{4}$/.test(s.year)?s.year:today.slice(0,4);const month=/^(0[1-9]|1[0-2])$/.test(s.month)?s.month:today.slice(5,7);return {...s,year,month,shop:shopCode(s.org==='ALL'?'ALL':(s.orgLabel||s.org))||shopCode(s.org)||'ALL',market:marketCode(s.market)||'ALL',scheme:'ALL'};}
const signClass=v=>v<0?'negative':'positive';
function moneyValue(v,partial=false){return esc(money(v))+(good(v)&&partial?' <small class="op360-asterisk">*</small>':'');}
function stage(name,v,rev,sub='',kind='positive',partial=false){return '<div class="op360-stage '+kind+'"><span>'+esc(name)+'</span><strong>'+moneyValue(v,partial)+'</strong><small>'+esc(ratio(v,rev)+' от выручки')+'</small>'+ (sub?'<em>'+esc(sub)+'</em>':'')+'</div>';}
function detail(label,v,base,source,rows=[],kind='negative'){
 return '<details class="op360-exp"><summary><span>'+esc(label)+'</span><strong class="'+kind+'">'+moneyValue(v)+'</strong><small>'+esc(ratio(v,base))+'</small><span aria-hidden="true">›</span></summary><div class="op360-exp-body"><p>'+esc(source)+'</p>'+rows.map(([name,value])=>'<div><span>'+esc(name)+'</span><b>'+moneyValue(value)+'</b></div>').join('')+'</div></details>';
}
function coverageText(x){return x.available+' / '+x.total+' кабинетов · '+x.confirmedDays+' / '+x.expectedDays+' кабинет-дней';}
function taxRows(details,range,scope,cost,reserve){
 const m=range.from.slice(0,7),settings=window.db?.erp?.managementTaxRatesV1||{};
 if(scope.market!=='ALL')return [];
 return ORGS.filter(([org])=>scope.shop==='ALL'||scope.shop===org).map(([org,name])=>{
   const accounts=scopedAccounts(org,'ALL'),charges=manualCharges({...scope,shop:org,org},range),x=aggregateOPIU(details,accounts,range,cost,reserve,charges);
   const rates=settings[m+'|'+org]||{},base=good(x.beforeTax)?x.beforeTax:charges.groupConfigured&&good(x.contribution)&&!charges.hasIndividual?x.contribution:rates.profit===0&&x.projection&&charges.groupConfigured&&!charges.hasIndividual?x.projection.contribution:null;
   return {org,name,rates,revenue:x.rev,base,full:x.full,missing:x.costMissing,company:x.company,groupConfigured:charges.groupConfigured,excluded:x.projection?.excluded||[],...taxEstimate(x.rev,base,rates)};
 });
}
function taxPanel(range,ctx){
 const rows=ctx.taxRows||[],m=range.from.slice(0,7);
 if(ctx.market!=='ALL')return '<section class="card op360-panel"><h3>Расчётные налоги</h3><p>Выберите все площадки: налог рассчитывается по юрлицу, а не отдельно по маркетплейсу.</p></section>';
 const total=taxTotals(rows),editable=!window.__skosReadOnly&&!window.db?.locked?.[m]&&window.directoryCanChange?.(m);
 const input=(org,key,v)=>'<input class="input" type="number" min="0" max="100" step="0.01" style="max-width:110px" inputmode="decimal" data-tax-org="'+org+'" data-tax-kind="'+key+'" value="'+esc(validRate(v)?v:'')+'" placeholder="—" aria-label="'+esc(key==='profit'?'Ставка с прибыли':'Ставка с реализации')+'" '+(!editable?'readonly':'')+'>';
 return '<section class="card op360-panel"><header><b>04</b><h3>Расчётные налоги по юрлицам</h3><span>'+esc(m)+'</span></header><p class="op360-note">Управленческая оценка: процент с реализации после возвратов до услуг площадок + процент с положительной прибыли до налогов. Общие нераспределённые расходы не уменьшают налоговую базу. Не налоговая декларация. Ставки вводятся отдельно для каждого месяца; 0% означает отсутствие этой статьи, пустое поле — ставка неизвестна.</p><div class="finance-scroll"><table><thead><tr><th>Магазин</th><th>Реализация</th><th>% с реализации</th><th>Налог с реализации</th><th>Прибыль до налогов</th><th>% с прибыли</th><th>Налог с прибыли</th><th>Всего налогов*</th><th>После расчётных налогов*</th></tr></thead><tbody>'+rows.map(r=>'<tr><td><b>'+esc(r.name)+'</b><br><small>'+esc(r.missing?r.missing+' движений без цены · исключено из оценки прибыли':!r.full?'Неполные отчёты':r.company==null?(r.groupConfigured?'Оценка до общих расходов':'Не заполнены расходы компании'):'Предварительно')+'</small></td><td>'+moneyValue(r.revenue,!r.full)+'</td><td>'+input(r.org,'turnover',r.rates.turnover)+'</td><td>'+moneyValue(r.turnover,true)+'</td><td>'+moneyValue(r.base,true)+'</td><td>'+input(r.org,'profit',r.rates.profit)+'</td><td>'+moneyValue(r.profitTax,true)+'</td><td>'+moneyValue(r.total,true)+'</td><td>'+moneyValue(r.afterTax,true)+'</td></tr>').join('')+'<tr><th>Итого</th><td></td><td></td><td>'+moneyValue(total.turnover,true)+'</td><td></td><td></td><td>'+moneyValue(total.profitTax,true)+'</td><td>'+moneyValue(total.total,true)+'</td><td>'+moneyValue(total.afterTax,true)+'</td></tr></tbody></table></div><p class="op360-note">* Предварительно, только по доступной реализации, подтверждённой себестоимости и внесённым расходам. При отсутствии распределения общих расходов налоговая прибыль предварительно оценивается до этих расходов, если себестоимость известна. Налоги из журнала учитываются отдельно; не складывайте их с расчётными.</p>'+(editable?'<button class="btn btn-primary" type="button" data-tax-save>Сохранить ставки в облако</button>':'')+'<p role="status" data-tax-status></p></section>';
}
function projectedResult(x,ctx,charges){
 const p=x.projection,t=taxTotals(ctx.taxRows||[]);
 if(!p||!good(t.total)||ctx.market!=='ALL')return '';
 const overhead=good(x.company)?x.company:ctx.shop!=='ALL'&&charges.groupConfigured&&!charges.hasIndividual?0:null;
 if(!good(overhead))return '';
 const result=p.contribution-overhead-t.total;
 const explanation=p.excluded.length?p.excluded.map(e=>e.platform+' · '+e.name+' · '+e.art+' '+e.size+' · реализация '+money(e.revenue)+'; начислено '+money(e.accrued)).join('; '):'Все связанные финансовые движения имеют себестоимость.';
 return '<section class="card op360-panel"><header><b>05</b><h3>Предварительный управленческий результат</h3></header><div class="op360-flow">'+[
 stage('Вклад после МП по известной себестоимости',p.contribution,x.rev,'Без операций с неизвестной себестоимостью','positive',true),
 stage('Расходы компании',overhead,x.rev,ctx.shop==='ALL'?'Общие расходы включены один раз':'Общие расходы не распределены','blue',true),
 stage('Расчётные налоги',t.total,x.rev,'Реализация всех товаров, включая исключённые','gold',true),
 stage('Результат после расходов и расчётных налогов',result,x.rev,'Не подтверждённая чистая прибыль','positive',true)
 ].join('')+'</div><p class="op360-note">'+esc(explanation)+' '+(p.excluded.length?'Не включаем связанные начисления и себестоимость этой позиции в оценку прибыли. Реализация и налог с неё сохранены. ':'')+'Реклама WB вне отчётов и корректировки требуют проверки; месяц не закрыт. Официальные налоги и чистая прибыль остаются отдельными.</p></section>';
}
function render(host,x,range,prior,ctx,charges){
 const options=(values,selected)=>values.map(([v,l])=>'<option value="'+esc(v)+'"'+(v===selected?' selected':'')+'>'+esc(l)+'</option>').join('');
 const filterHtml='<div class="op360-filters"><label>Месяц<input type="month" class="input" data-op360-month value="'+esc(ctx.year+'-'+ctx.month)+'"></label><label>Магазин<select class="select" data-op360-shop>'+options([['ALL','Все 3 магазина'],...ORGS.map(x=>[x[0],x[1]])],ctx.shop)+'</select></label><label>Площадка<select class="select" data-op360-market>'+options([['ALL','Все площадки'],...MARKETS.map(x=>[x[0],x[1]])],ctx.market)+'</select></label><span>Сравнение: прошлый месяц · тот же период</span></div>';
 const partial=!x.full, priorOK=prior&&prior.full&&x.full&&prior.expectedDays===x.expectedDays&&good(prior.rev)&&prior.rev>0;
 const change=priorOK?((x.rev/prior.rev-1)*100).toLocaleString('ru-RU',{maximumFractionDigits:1})+'%':'—';
 const rows=x.entries.map(a=>'<tr><td>'+esc(a.platform+' · '+a.name)+'</td><td>'+esc(a.available?a.from+' — '+a.through:'нет отчёта')+'</td><td>'+moneyValue(a.revenue)+'</td><td>'+moneyValue(a.accrued)+'</td><td>'+esc(a.full?'Полностью':a.available?'Частично':'Нет данных')+'</td></tr>').join('');
 const netHint=x.net==null?'Полная прибыль пока не подтверждена':ratio(x.net,x.rev)+' рентабельность';
 const observed=x.afterBooked!=null?'<p class="op360-note">После внесённых расходов и налогов (предварительно): <b>'+moneyValue(x.afterBooked,true)+'</b></p>':'';
 host.innerHTML='<section class="op360-hero"><div class="op360-brand"><b>SKOS FINANCE</b><h2>Финансы 360°</h2><span>ОПиУ маркетплейсов · '+esc(range.from+' — '+range.through)+'</span></div><div class="op360-coverage"><b>'+esc(coverageText(x))+'</b><span>'+esc(partial?'Частичный охват · без подстановки нулей':'Финансовые реестры сверены')+'</span><button class="btn" type="button" data-op360-export>↓ Excel (CSV)</button></div>'+filterHtml+'<div class="op360-top"><article><span>ЧИСТАЯ ПРИБЫЛЬ</span><strong class="'+signClass(x.net)+'">'+moneyValue(x.net)+'</strong><small>'+esc(netHint)+'</small></article><article><span>ПОСЛЕ РЕЗЕРВА</span><strong class="gold">'+moneyValue(x.afterReserve)+'</strong><small>Управленческий результат · не налоговый расход</small></article><article><span>РЕЗЕРВ НА РАСХОДЫ</span><strong class="gold">'+moneyValue(x.reserve)+'</strong><small>'+esc(x.reserveReason||'По финансовым нетто-штукам')+'</small></article></div>'+observed+'</section>'+
 '<section class="card op360-panel"><header><b>01</b><h3>Как формируется прибыль</h3><span>Сравнение выручки: '+esc(change)+'</span></header><div class="op360-flow">'+[
 stage('Выручка после возвратов',x.rev,x.rev,'Финансовая реализация','positive',partial),
 stage('Валовая прибыль',x.gross,x.rev,'− Себестоимость','blue',partial),
 stage('Вклад после МП',x.contribution,x.rev,'− Услуги + корректировки','positive',partial),
 stage('До налогов',x.beforeTax,x.rev,'− Учтённые расходы компании','positive',true),
 stage('Чистая прибыль',x.net,x.rev,'− Налоги','positive'),
 stage('После резерва',x.afterReserve,x.rev,'− Резерв на расходы','gold')].join('')+'</div><p class="op360-note">* Частичный или предварительный результат, не банковская выплата. '+esc(charges.note||'')+'</p></section>'+
 '<div class="op360-columns"><section class="card op360-panel"><header><b>02</b><h3>Расходы · нажмите для деталей</h3></header>'+
 detail('Себестоимость реализации',x.cogs,x.rev,x.costMissing+' финансовых движений без подтверждённой себестоимости.',[['Подтверждённые расчёты себестоимости',x.cogs]],'blue')+
 detail('Комиссия и эквайринг',x.fees[0],x.rev,'По финансовым реестрам площадок. Корректировки комиссий не потеряны.')+
 detail('Логистика и возвратная доставка',x.fees[1],x.rev,'Прямая и обратная логистика в финансовой дате.')+
 detail('Реклама и продвижение',x.fees[2],x.rev,x.wbUnconfirmed?'WB: только удержания из финотчёта; полная реклама не подтверждена.':'Подтверждённые расходы в финансовом реестре.')+
 detail('Хранение, штрафы и прочее',x.fees[3],x.rev,'Строки финансовых реестров; без повторного вычитания.')+
 detail('Корректировки и компенсации',x.adjust,x.rev,'Отдельные начисления площадок. Не все корректировки подтверждены как операционный доход.',[],'gold')+
 detail('Расходы компании',x.company,x.rev,charges.note||'Из журнала расходов.',[['Общие расходы SKOS (не вычитаются из налоговой базы)',charges.shared],['Внесённые расходы отдельных юрлиц',charges.individual]],'gold')+
 detail('Начисленные налоги',x.tax,x.rev,'Из журнала налогов, не предполагаемый процент.',[],'gold')+
 '</section><section class="card op360-panel"><header><b>03</b><h3>Что надо заполнить</h3></header><div class="op360-links">'+
 [['rep','Данные маркетплейсов',coverageText(x),partial?'gold':'positive'],['sku','Себестоимость моделей',x.costMissing+' движений без цены','blue'],['exp','Расходы компании и налоги','Внести и сверить суммы по юрлицам','gold'],['unit','Резерв на неучтённые расходы','Юнит-экономика → Резерв','gold']].map(([tab,name,hint,col])=>'<button class="op360-link" type="button" data-op360-tab="'+tab+'"><i class="'+col+'">●</i><span><b>'+esc(name)+'</b><small>'+esc(hint)+'</small></span><span>›</span></button>').join('')+
 '</div><p class="op360-note">Неуказанные расходы не считаются нулём. Общие расходы нельзя автоматически распределять по отдельным МП. Движение платежей — в ДДС.</p>'+(ctx.reviewable?'<button class="btn" type="button" data-op360-review>'+(ctx.reviewed?'Снять подтверждение полноты':'Подтвердить полноту расходов и налогов')+'</button>':'<p class="op360-note">Подтверждение полноты доступно после окончания календарного месяца, полной загрузки финотчётов и заполнения себестоимости, расходов и налогов.</p>')+'<details class="op360-audit"><summary>Охват каждого кабинета</summary><div class="finance-scroll"><table><thead><tr><th>Кабинет</th><th>Даты</th><th>Выручка</th><th>Начислено</th><th>Статус</th></tr></thead><tbody>'+rows+'</tbody></table></div></details></section></div>';
 host.insertAdjacentHTML('beforeend',taxPanel(range,ctx)+projectedResult(x,ctx,charges));
 const apply=()=>{const p=host.querySelector('[data-op360-month]').value,shop=host.querySelector('[data-op360-shop]').value,market=host.querySelector('[data-op360-market]').value; if(!/^\d{4}-\d{2}$/.test(p))return;mountOpiu360(host,{year:p.slice(0,4),month:p.slice(5),org:shop,orgLabel:shop,market,scheme:'ALL'});};host.querySelectorAll('[data-op360-month],[data-op360-shop],[data-op360-market]').forEach(e=>e.onchange=apply);
 host.querySelectorAll('[data-op360-tab]').forEach(b=>b.onclick=()=>window.tab(b.dataset.op360Tab==='rep'?'dot-reports':b.dataset.op360Tab));
 const saveTax=host.querySelector('[data-tax-save]');if(saveTax)saveTax.onclick=async()=>{
   const W=window,status=host.querySelector('[data-tax-status]'),m=range.from.slice(0,7);saveTax.disabled=true;
   try{
     if(!W.directoryCanChange?.(m)||!W.isSkosCloudOwner?.()||!W.publishSkosCostRegister)throw Error('Требуется открытый месяц и доступ владельца к облаку.');
     const updates={};for(const i of host.querySelectorAll('[data-tax-org]')){
       const v=i.value===''?null:i.valueAsNumber;if(v!==null&&(!validRate(v)||!i.checkValidity()))throw Error('Введите ставку от 0 до 100% или оставьте пустой.');
       const key=m+'|'+i.dataset.taxOrg;(updates[key]||={})[i.dataset.taxKind]=v;
     }
     const erp=W.ensureStore();erp.managementTaxRatesV1={...erp.managementTaxRatesV1,...updates};W.save(true);
     status.textContent='Проверяем сохранение в облаке…';
     const result=await W.publishSkosCostRegister({month:m});
     if(host.isConnected){status.textContent=result.message;await mountOpiu360(host,{year:ctx.year,month:ctx.month,org:ctx.shop,orgLabel:ctx.shop,market:ctx.market,scheme:'ALL'});}
   }catch(e){if(host.isConnected)status.textContent=e.message+' Ставки остаются в локальном черновике.';}
   finally{saveTax.disabled=false;}
 };
 const reviewButton=host.querySelector('[data-op360-review]');if(reviewButton)reviewButton.onclick=ctx.onReview;
 host.querySelector('[data-op360-export]').onclick=()=>{const rows=[['ОПиУ 360°',range.from,range.through,coverageText(x)],['Статья','Сумма ₽'],['Продажи до возвратов',x.sales],['Возвраты',x.returns],['Выручка',x.rev],['Себестоимость',x.cogs],['Валовая прибыль',x.gross],['Расходы МП',x.feeTotal],['Корректировки',x.adjust],['Вклад после МП',x.contribution],['Расходы компании',x.company],['Налоги',x.tax],['Чистая прибыль',x.net],['Резерв',x.reserve],['После резерва',x.afterReserve]];
 const text='\uFEFF'+rows.map((row,i)=>row.map((v,j)=>{const val=v==null?'—':i>1&&j===1&&good(v)?(v/100).toFixed(2).replace('.',','):String(v);return '"'+val.replace(/"/g,'""')+'"';}).join(';')).join('\r\n');
 const u=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=u;a.download='SKOS_OPIU_'+range.from+'_'+range.through+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
}
// The summary consumes the same private ledger and calculation as ОПиУ, without extra network reads.
export function paintLinkedOpiuSummary(host,details,{range,shop,market,scheme}){
 if(!host)return;
 const W=window,title='Налоги и финансовый результат · ОПиУ';
 const note=(message)=>{host.innerHTML='<section class="card op360-panel"><h3>'+title+'</h3><p class="op360-note">'+esc(message)+'</p><button type="button" class="btn" data-linked-opiu>Открыть ОПиУ</button></section>';host.querySelector('[data-linked-opiu]').onclick=()=>W.tab('opiu');};
 if(market!=='ALL'||scheme!=='ALL'){note('Налоги и общие расходы учитываются по юрлицам целиком. Выберите все площадки и все схемы.');return;}
 if(!range?.from||!range?.through||range.from.slice(0,7)!==range.through.slice(0,7)||!range.from.endsWith('-01')){note('Расчёт налогов и общих расходов ведётся за календарный месяц. Выберите месяц целиком.');return;}
 const year=range.from.slice(0,4),month=range.from.slice(5,7),period=selectedRange(year,month);
 if(!period||range.through<period.through){note('Налоговая оценка и полная сумма месячных расходов доступны за месяц с начала до последнего закрытого дня.');return;}
 const scope={year,month,shop,org:shop,market:'ALL',scheme:'ALL'};
 const cost=makeCostResolver({models:m=>W.skosCostCatalogModels?.(m,details)||W.directoryModels?.(m)||[],canonical:k=>W.canonicalDirectoryModel?.(k),cost:(k,m,org)=>W.directoryModelRubCost?.(k,m,org)});
 const reserve=reserveStore({models:m=>W.skosCostCatalogModels?.(m,details)||W.directoryModels?.(m)||[],canonical:k=>W.canonicalDirectoryModel?.(k),rate:m=>W.SkosCostV2?.rate(m)??W.getAccountingRate?.(m),read:()=>W.db?.erp?.unitExpenseReservesV1,canChange:()=>false});
 const accounts=scopedAccounts(shop,'ALL'),charges=manualCharges(scope,period),x=aggregateOPIU(details,accounts,period,cost,reserve,charges),rows=taxRows(details,period,scope,cost,reserve),t=taxTotals(rows);
 const overhead=good(x.company)?x.company:shop!=='ALL'&&charges.groupConfigured&&!charges.hasIndividual?0:null;
 const result=x.projection&&good(overhead)&&good(t.total)?x.projection.contribution-overhead-t.total:null;
 host.innerHTML='<section class="card op360-panel"><header><h3>'+title+'</h3><span>'+esc(period.from+' — '+period.through)+'</span><button type="button" class="btn" data-linked-opiu>Открыть ОПиУ</button></header><div class="op360-flow">'+[
 stage('Вклад после МП и себестоимости',x.projection?.contribution,x.rev,'По финансовым реестрам','positive',true),
 stage('Расходы компании',overhead,x.rev,shop==='ALL'?'Общие включены один раз':'Общие не распределяются','blue',true),
 stage('Расчётные налоги',t.total,x.rev,'Сумма по юрлицам, не начислено ФНС','gold',true),
 stage('Предварительный результат',result,x.rev,'После расходов и расчётных налогов','positive',true)
 ].join('')+'</div><div class="finance-scroll"><table><thead><tr><th>Магазин</th><th>Налог с реализации</th><th>Налог с прибыли</th><th>Всего</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(r.name)+'</td><td>'+moneyValue(r.turnover,true)+'</td><td>'+moneyValue(r.profitTax,true)+'</td><td>'+moneyValue(r.total,true)+'</td></tr>').join('')+'</tbody></table></div><p class="op360-note">* '+esc(coverageText(x))+'; '+(x.costMissing?'из оценки прибыли исключено движений без цены: '+x.costMissing+'; ':'')+'суммы из того же расчёта, что в ОПиУ. Реклама WB вне отчётов, корректировки и полнота финансовых реестров требуют проверки. Не окончательная чистая прибыль.</p></section>';
 host.querySelector('[data-linked-opiu]').onclick=()=>W.tab('opiu');
}
let cache;
export async function mountOpiu360(host,originalScope){
 const W=window,scope=scopeOf(originalScope),range=selectedRange(scope.year,scope.month);
 if(!host)return;
 host.innerHTML='<section class="card"><h2>Финансы 360°</h2><p class="section-hint">Загружаем финансовые реестры площадок…</p></section>';
 if(!range||!scope.shop||!scope.market||scope.scheme!=='ALL'){host.innerHTML='<section class="card"><h2>Финансы 360°</h2><p>Выберите конкретный год, период, магазин и «Все схемы». Финансовые расходы FBO/FBS не разделены достоверно.</p></section>';return;}
 const store=W.skosDotReportStore;if(!store?.listDetails){host.innerHTML='<section class="card"><h2>Финансы 360°</h2><p>Войдите в SKOS Finance для доступа к приватным отчётам.</p></section>';return;}
 try{
  const today=mskDate(),key=dateShift(today,-90)+'|'+today;
  if(!cache||cache.store!==store||cache.key!==key){cache={store,key,promise:store.listDetails(dateShift(today,-90),today)};}
  const details=await cache.promise;if(!host.isConnected)return;
  const cost=makeCostResolver({models:m=>W.skosCostCatalogModels?.(m,details)||W.directoryModels?.(m)||[],canonical:k=>W.canonicalDirectoryModel?.(k),cost:(k,m,org)=>W.directoryModelRubCost?.(k,m,org)});
  const reserve=reserveStore({models:m=>W.skosCostCatalogModels?.(m,details)||W.directoryModels?.(m)||[],canonical:k=>W.canonicalDirectoryModel?.(k),rate:m=>W.SkosCostV2?.rate(m)??W.getAccountingRate?.(m),read:()=>W.db?.erp?.unitExpenseReservesV1,canChange:()=>false});
  const accounts=scopedAccounts(scope.shop,scope.market),charges=manualCharges(scope,range);let data=aggregateOPIU(details,accounts,range,cost,reserve,charges);
  const reviewable=scope.shop&&scope.market==='ALL'&&scope.scheme==='ALL'&&scope.month!=='ALL'&&fullClosedCalendarMonth(range,today)&&data.full&&good(data.cogs)&&good(charges.company)&&good(charges.tax),signature=reviewable?await reviewSignature(data,charges,range):null,reviewKey=range.from.slice(0,7)+'|'+scope.shop;
  if(!host.isConnected)return;
  const reviewed=reviewable&&W.db?.erp?.opiuReviewV1?.[reviewKey]===signature;
  if(reviewed){Object.assign(charges,{confirmed:true,wbAdvertisingConfirmed:true,adjustmentsConfirmed:true});data=aggregateOPIU(details,accounts,range,cost,reserve,charges);}
  { scope.reviewable=reviewable&&!W.__skosReadOnly&&!W.db?.locked?.[range.from.slice(0,7)];scope.reviewed=reviewed;scope.onReview=()=>{if(!scope.reviewable||!W.ensureStore||!W.save)return;if(!confirm(reviewed?'Снять подтверждение полноты ОПиУ за этот месяц?':'Подтвердите, что все расходы, налоги и реклама вне финансовых реестров учтены, а корректировки проверены.'))return;const erp=W.ensureStore();const review={...(erp.opiuReviewV1||{})};if(reviewed)delete review[reviewKey];else review[reviewKey]=signature;erp.opiuReviewV1=review;W.save(true);mountOpiu360(host,originalScope);};}
  const prevEnd=dateShift(range.from,-1),prevFirst=prevEnd.slice(0,7)+'-01';
  const prevThrough=[prevEnd,dateShift(prevFirst,countDays(range.from,range.through)-1)].sort()[0];
  const prior=scope.month==='ALL'?null:aggregateOPIU(details,accounts,{from:prevFirst,through:prevThrough},cost,reserve,{});
  scope.taxRows=taxRows(details,range,scope,cost,reserve);
  render(host,data,range,prior,scope,charges);
 }catch(e){cache=null;if(host.isConnected)host.innerHTML='<section class="card"><h2>Финансы 360°</h2><p>Не удалось загрузить финансовые данные. Откройте раздел повторно.</p></section>'}
}
if(typeof window!=='undefined'){
 window.mountOpiu360=mountOpiu360;
 for(const ev of ['skos-dot-reports-updated','skos-sales-details-updated'])document.addEventListener(ev,()=>{cache=null;if(window.db?.tab==='opiu')window.renderOpiuTab?.();});
 if(window.db?.tab==='opiu')window.renderOpiuTab?.();
}
