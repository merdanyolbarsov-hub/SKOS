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
function show(out,r){
  const s=r.sums,n=r.netBuyout,ret=r.moneyReturn;
  const net=Number.isFinite(s.rev)&&Number.isFinite(s.ret)?safeMoney(s.rev-s.ret):null;
  const bankComplete=r.coverage===r.expected?s.receivedPayout:null;
  const missing=r.coverage!==r.expected||r.flowCoverage!==r.expected;
  const scoped=r.covered!==s.orderedUnits||r.flowCoverage!==r.coverage;
  const stagebar=r.covered>0?stages.map(([key,label])=>`<span title="${label}: ${pct(r.stageMap[key]?.qty,r.covered)}" class="sp-segment sp-${key}" style="width:${100*r.stageMap[key].qty/r.covered}%"></span>`).join(''):'';
  out.innerHTML=`
    <div class="sp-coverage ${missing?'sp-warn':''}"><b>Покрытие: ${r.coverage} из ${r.expected} кабинет-дней</b><span>Статусы заказов: ${r.flowCoverage} из ${r.expected}. ${missing?'Неполные источники — суммы только по загруженным отчётам.':'Все выбранные кабинет-дни загружены.'}</span></div>
    <div class="sp-kpis">
    ${kpi('Заказано',num(s.orderedUnits)+' шт.',detail('Заказов',num(s.orders))+detail('По нашей цене',rub(s.orderedSellerRub))+detail('По цене покупателя Ozon',rub(s.orderedBuyerRub)),'sp-primary')}
    ${kpi('Подтверждённый выкуп',n?num(n.qty)+' шт. · '+pct(n.qty,r.covered):'Нет данных',detail('Наша база после возвратов',rub(n?.sellerRub))+detail('Реализация после возвратов',rub(n?.buyerRub))+detail('Группа для сверки',num(r.covered)+' шт.'),'sp-positive')}
    ${kpi('Возврат денег после выкупа',ret?num(ret.qty)+' шт. · '+pct(ret.qty,r.covered):'Нет данных',detail('Наша база',rub(ret?.sellerRub))+detail('Сумма возврата денег',rub(ret?.buyerRub))+detail('Доля от подтверждённых покупок',pct(ret?.qty,n&&ret?n.qty+ret.qty:null)),'sp-negative')}
    </div>
    <section class="card sp-card"><div class="card-header"><h2 class="card-title">1. Судьба исходных заказов</h2><span>${num(r.covered)} шт. в сверенной группе</span></div>
    <p class="sp-muted">Статусы из FBO/FBS на момент выгрузки. ${scoped?'Охват отличается от общего числа заказов. ':''}Доставлено — статус отправления, не подтверждение выкупа. FBO может включать ПВЗ в «Доставляется». Отмены могут включать отказ при получении; не считать их автоматически возвратами денег.</p>
    <div class="sp-bar" aria-label="Распределение по статусам">${stagebar}</div>
    <div class="director-table" tabindex="0"><table class="sp-table"><thead><tr><th>Статус</th><th>Товары</th><th>% шт.</th><th>Наша цена</th><th>% суммы</th><th>Цена покупателя (CSV)</th><th>% суммы</th></tr></thead><tbody>${stages.map(([key,label])=>statusRow(label,r.stageMap[key],r.covered,r.cohortSeller,r.cohortBuyer)).join('')}</tbody></table></div>
    <p class="sp-muted">Цены в статусах — исходные суммы заказов; цена покупателя по CSV может отличаться от графика Ozon. Проценты по одной группе суммируются до 100% с округлением.</p></section>
    <section class="card sp-card"><div class="card-header"><h2 class="card-title">2. Движение денег по дате начисления</h2><span>Не по дате исходного заказа</span></div>
    <div class="sp-kpis sp-fin">${kpi('Реализация после возвратов',rub(net),detail('Продажи до возвратов',rub(s.rev))+detail('Возвраты денег',rub(s.ret))+detail('Возвраты / продажи',pct(s.ret,s.rev)))}
    ${kpi('Начислено после удержаний',rub(s.pay),detail('Комиссия',rub(s.com)+' · '+pct(s.com,net))+detail('Логистика',rub(s.log)+' · '+pct(s.log,net))+detail('Реклама',rub(s.adv)+' · '+pct(s.adv,net)))}
    ${kpi('Поступило в банк',rub(bankComplete),detail('Источник','Только подтверждённая выписка')+detail('Доля начислений',pct(bankComplete,s.pay)))} </div>
    <p class="sp-muted">Начисление не является банковской выплатой или чистой прибылью. При неполных банковских данных сумма не рассчитывается. Денежные проценты расходов от реализации после возвратов; не складывайте с процентами статусов заказов.</p></section>
    <section class="card sp-card"><div class="card-header"><h2 class="card-title">3. Откуда данные</h2></div><div class="director-table" tabindex="0"><table class="sp-table"><thead><tr><th>Кабинет</th><th>Дней отчёта</th><th>Дней со статусами</th><th>Срез статуса МСК</th><th>Срез финансов МСК</th></tr></thead><tbody>${r.freshness.map(x=>`<tr><th>${shops[x.shop]}</th><td>${x.dates}</td><td>${x.flowDates}</td><td>${dateTime(x.statusFrom)}${x.statusTo&&x.statusTo!==x.statusFrom?' – '+dateTime(x.statusTo):''}</td><td>${dateTime(x.financeFrom)}${x.financeTo&&x.financeTo!==x.financeFrom?' – '+dateTime(x.financeTo):''}</td></tr>`).join('')}</tbody></table></div><p class="sp-muted">Выкуп и возвраты сопоставлены по отправлению и SKU в доступных начислениях, по дате исходного заказа. Поздние проводки могут изменить результат.</p></section>
    <section class="card sp-card"><div class="card-header"><h2 class="card-title">4. По дням заказа</h2></div><div class="director-table" tabindex="0"><table class="sp-table"><thead><tr><th>Дата</th><th>Заказов</th><th>Товаров</th><th>Наша цена</th><th>Покупатель</th><th>Выкуп шт. / %</th><th>Выкуп наша база</th><th>Выкуп Ozon</th><th>Возвраты денег шт. / %</th><th>В доставке</th><th>ПВЗ</th><th>Отменено</th><th>Кабинеты со статусами</th></tr></thead><tbody>${r.daily.map(x=>`<tr><th>${esc(x.date)}</th><td>${num(x.orders)}</td><td>${num(x.units)}</td><td>${rub(x.sellerRub)}</td><td>${rub(x.buyerRub)}</td><td>${num(x.bought?.qty)} / ${pct(x.bought?.qty,x.flowUnits)}</td><td>${rub(x.bought?.sellerRub)}</td><td>${rub(x.bought?.buyerRub)}</td><td>${num(x.returns?.qty)} / ${pct(x.returns?.qty,x.flowUnits)}</td><td>${num(x.transit?.qty)}</td><td>${num(x.pickup?.qty)}</td><td>${num(x.cancelled?.qty)}</td><td>${x.flowShops}</td></tr>`).join('')}</tbody></table></div></section>`;
}
let view,request=0,activeStore,lastKey='';
function initialize(){
  const target=document.getElementById('tab-sales-process');
  if(!target)return null;
  target.innerHTML=`<div class="summary-overview-heading"><h1>Процесс продажи</h1></div><p class="sp-intro">Заказ → сборка → доставка → выкуп или возврат → начисление → банк.</p>
    <div class="filters-box sp-filters" role="group" aria-label="Фильтры процесса продажи"><label>С даты <input type="date" id="sp-from"></label><label>По дату <input type="date" id="sp-through"></label><label>Кабинет <select id="sp-shop" class="filter-select"><option value="ALL">Все 3 кабинета Ozon</option>${Object.entries(shops).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}</select></label><button type="button" class="btn" id="sp-refresh">Обновить отчёт</button></div><p id="sp-status" role="status"></p><div id="sp-result"></div>`;
  const from=target.querySelector('#sp-from'),through=target.querySelector('#sp-through'),shop=target.querySelector('#sp-shop');
  const today=mskToday();const chosen=window.skosSummaryPeriod?.view?.range;
  from.value=chosen?.from||today.slice(0,7)+'-01';through.value=chosen?.through||today;from.max=through.max=today;
  for(const e of [from,through,shop])e.addEventListener('change',()=>load(true));
  target.querySelector('#sp-refresh').addEventListener('click',()=>load(true));
  return {target,from,through,shop,status:target.querySelector('#sp-status'),out:target.querySelector('#sp-result')};
}
async function load(force=false){
  view??=initialize();if(!view)return;
  const {from,through,shop,status,out}=view;
  const current=window.skosDotReportStore;
  const range={from:from.value,through:through.value,shop:shop.value};
  const key=JSON.stringify(range);
  if(!range.from||!range.through||range.from>range.through||range.through>mskToday()||!dayRange(range.from,range.through)?.length){out.replaceChildren();status.textContent='Укажите допустимый период (до 366 дней).';return;}
  if(!current?.listRange){out.replaceChildren();status.textContent='Нет доступа к отчётам DOT. Войдите в SKOS Finance.';activeStore=null;lastKey='';return;}
  if(!force&&activeStore===current&&lastKey===key)return;
  activeStore=current;lastKey=key;const token=++request;
  out.replaceChildren();status.textContent='Загружаем отчёты DOT…';
  try {
    const rows=await current.listRange(range.from,range.through);
    if(token!==request||current!==window.skosDotReportStore)return;
    const r=summarizeSalesProcess(rows,range);show(out,r);status.textContent=r.coverage?'':'Нет подтверждённых записей за этот период.';
  }catch(e){if(token===request){status.textContent='Не удалось загрузить отчёты. Повторите обновление.';lastKey='';}}
}
if(typeof window!=='undefined'){
  window.renderSalesProcess=()=>{void load();};
  document.addEventListener('skos-dot-reports-updated',()=>{if(window.db?.tab==='sales-process')void load(true);});
  if(window.db?.tab==='sales-process')window.render();
}
