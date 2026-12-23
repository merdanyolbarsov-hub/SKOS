export const ymIds={'3382282':'82853934','189791':'70864889','721932':'191896135',ALL:'ALL'};
const names={'82853934':'ООО «СКОС»','70864889':'MSKOS FASHION','191896135':'KEMOFF'};
export const ymStages=[
 ['assembly','Оформлен / ожидает обработки','warn'],['transit','В пути к покупателю','blue'],['pickup','Ждёт покупателя в ПВЗ','blue'],['purchased','Доставлен / выкуплен','good'],['cancelled','Отменён до отгрузки','bad'],
 ['refusedTransit','Невыкуп: отправлен обратно','warn'],['refusedAccepted','Невыкуп: принят Маркетом','warn'],['refusedPickup','Невыкуп: готов к передаче нам','warn'],['refusedReceived','Невыкуп: передан нам','good'],
 ['returnedTransit','Возврат: отправлен обратно','warn'],['returnedAccepted','Возврат: принят Маркетом','warn'],['returnedPickup','Возврат: готов к передаче нам','warn'],['returnedReceived','Возврат: передан нам','good']];
const num=n=>Number.isFinite(n)?n.toLocaleString('ru-RU'):'—',rub=n=>Number.isFinite(n)?(n/100).toLocaleString('ru-RU',{style:'currency',currency:'RUB'}):'—';
const pct=(n,d)=>d>0?(100*n/d).toLocaleString('ru-RU',{maximumFractionDigits:2})+'%':'—';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function total(rows){return {qty:rows.reduce((s,r)=>s+r[5],0),cents:rows.every(r=>Number.isFinite(r[6]))?rows.reduce((s,r)=>s+r[6],0):null}}
const ymFinanceKeys=["saleCash","salePoints","refundCash","refundPoints","compensation","commissionCash","commissionPoints","logisticsCash","logisticsPoints","reverseCash","reversePoints","adCash","adPoints","paymentFees","otherCash","otherPoints","payoutSent","cashWithheld","cashRebate","pointsWithheld","pointsRebate"];
export function summarizeYMFinance(rows,ids,expected){
 const financeCoverage=new Set(rows.filter(r=>r[1]==='saleCash').map(r=>r[9]+'|'+r[0])).size;
 const value=k=>{const a=rows.filter(r=>r[1]===k);return a.length?total(a).cents:null;};
 const f=Object.fromEntries(ymFinanceKeys.map(k=>[k,value(k)]));
 const sum=(...v)=>v.every(Number.isFinite)?v.reduce((s,n)=>s+n,0):null;
 f.realization=sum(f.saleCash,f.salePoints,Number.isFinite(f.refundCash)?-f.refundCash:null,Number.isFinite(f.refundPoints)?-f.refundPoints:null);
 f.commission=sum(f.commissionCash,f.commissionPoints);f.logistics=sum(f.logisticsCash,f.logisticsPoints);f.advertising=sum(f.adCash,f.adPoints);
 f.serviceCash=sum(f.commissionCash,f.logisticsCash,f.adCash,f.paymentFees,f.otherCash);
 f.servicePoints=sum(f.commissionPoints,f.logisticsPoints,f.adPoints,f.otherPoints);
 f.services=sum(f.serviceCash,f.servicePoints);
 f.result=sum(f.realization,f.compensation,Number.isFinite(f.services)?-f.services:null);
 const dayRows=[...new Set(rows.map(r=>r[0]))].sort().map(date=>({date,...summarizeYMFinanceDay(rows.filter(r=>r[0]===date))}));
 return {financeCoverage,expected,fin:f,byDay:dayRows,salesQty:total(rows.filter(r=>r[1]==='saleCash')).qty,refundsQty:total(rows.filter(r=>r[1]==='refundCash')).qty};
}
function summarizeYMFinanceDay(rows){
 const m=k=>{const a=rows.filter(r=>r[1]===k);return a.length?total(a).cents:null;};
 const sum=(...v)=>v.every(Number.isFinite)?v.reduce((s,n)=>s+n,0):null;
 return {sale:sum(m('saleCash'),m('salePoints')),returns:sum(m('refundCash'),m('refundPoints')),commission:sum(m('commissionCash'),m('commissionPoints')),logistics:sum(m('logisticsCash'),m('logisticsPoints')),ad:sum(m('adCash'),m('adPoints')),payment:m('paymentFees'),payout:m('payoutSent')};
}
export function paintYMFinance(host,finance,ids){
 const {fin:f,financeCoverage,expected,byDay}=finance||{};
 if(!financeCoverage){host.innerHTML=box('Яндекс Маркет · финансовый учёт','Нет подтверждённых финансовых отчётов по выбранным датам.','<p class="sp-muted">Отсутствие данных не означает ноль.</p>');return;}
 const fmtPct=(v,d)=>Number.isFinite(v)&&d>0?pct(v,d):'—';
 const add=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?a+b:null;
 const minus=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?a-b:null;
 const finRows=[
 ['Продажи по дате доставки',f.saleCash,f.salePoints,add(f.saleCash,f.salePoints)],
 ['Денежные возвраты по дате операции',f.refundCash,f.refundPoints,add(f.refundCash,f.refundPoints)],
 ['Реализация после возвратов (оперативно)',minus(f.saleCash,f.refundCash),minus(f.salePoints,f.refundPoints),f.realization],
 ['Комиссия за размещение',f.commissionCash,f.commissionPoints,f.commission],
 ['Логистика и обработка',f.logisticsCash,f.logisticsPoints,f.logistics],
 ['В т. ч. обратная логистика и обработка возвратов',f.reverseCash,f.reversePoints,add(f.reverseCash,f.reversePoints)],
 ['Реклама / буст продаж (по отчёту услуг)',f.adCash,f.adPoints,f.advertising],
 ['Приём и перевод платежей',f.paymentFees,0,f.paymentFees],
 ['Другие начисленные услуги',f.otherCash,f.otherPoints,add(f.otherCash,f.otherPoints)],
 ['Итого стоимость услуг (без повторного сложения строк)',f.serviceCash,f.servicePoints,f.services],
 ['Компенсации за утерю или порчу',f.compensation,0,f.compensation],
 ['Расчётный остаток после услуг (до налогов, не выплата)',null,null,f.result],
 ['Выплачено по реестру Маркета',f.payoutSent,null,f.payoutSent]];
 const fmtRows=finRows.map(([label,a,b,c],i)=>[esc(label),rub(a),rub(b),rub(c),i>=3&&i<=9?fmtPct(c,f.realization):'—']);
 const ledger=table(['Операции в отчёте платежей','Рубли','Баллы'],[['Удержано / списано за услуги',rub(f.cashWithheld),rub(f.pointsWithheld)],['Возвращено / восстановлено',rub(f.cashRebate),rub(f.pointsRebate)]]);
 host.innerHTML=box('Яндекс Маркет · начисления, баллы и выплаты','Охват финансов: '+financeCoverage+' / '+expected+' кабинет-дней. Суммы по отдельным источникам, не дублируются.', 
 '<div class="sp-hero-grid">'+card('Реализация после возвратов',rub(f.realization),'Оперативная оценка; не налоговая выручка','good')+card('Услуги — рубли + баллы',rub(f.services),'Рубли '+rub(f.serviceCash)+' · баллы '+rub(f.servicePoints),'warn')+card('Отправлено выплат',rub(f.payoutSent),'По реестру; не банковская выписка','good')+card('После услуг',rub(f.result),'До себестоимости и налогов; не выплата')+'</div>'+
 table(['Показатель','Деньги, ₽','Баллы в эквиваленте ₽','Итого, ₽','Доля от реализации'],fmtRows)+
 '<p class="sp-muted">Продажи — платежи и баллы по дате доставки; возвраты — по дате денежной/балльной операции, без отмен до выкупа. Услуги — по дате начисления, рублёвая стоимость после скидок плюс использованные баллы. Баллы не являются денежными перечислениями. Закрывающий отчёт за декабрь ещё не сформирован. Суммы операционные, а не налоговая выручка. Реклама включает услуги из выгрузки, отдельный маркетинговый счёт не проверен.</p>'+
 '<details><summary>Отдельно: сверка удержаний и возвратов по платежному отчёту (не прибавлять к стоимости услуг)</summary>'+ledger+'<p class="sp-muted">Разница с начисленными услугами возможна из-за сроков и способа удержания; например, договор с отдельной оплатой услуг. Эти операции не вычитаются повторно.</p></details>'+
 '<details><summary>По дням · дата доставки / финансовой операции / выплаты</summary>'+table(['Дата','Продажи','Возвраты','Размещение','Логистика','Реклама','Платёжные услуги','Выплачено'],byDay.map(x=>[esc(x.date),rub(x.sale),rub(x.returns),rub(x.commission),rub(x.logistics),rub(x.ad),rub(x.payment),rub(x.payout)]))+'</details>'+
 '<p class="sp-muted">Источники: отчёт по стоимости услуг, отчёт по платежам и реестр выплат Яндекс Маркета. <a href="https://yandex.ru/support/marketplace/ru/accounting/market-points" target="_blank" rel="noopener">Как учитываются баллы</a>.</p>');
}

export function summarizeYM(snapshots,from,through,shop='ALL'){
 const ids=shop==='ALL'?Object.keys(names):[shop], matching=snapshots.filter(s=>ids.includes(s.shop)&&s.kind.startsWith('ym'));
 const pick=(kind,range=true)=>matching.filter(s=>s.kind===kind).flatMap(s=>s.rows.filter(r=>!range||(r[0]>=from&&r[0]<=through)).map(r=>[...r,s.shop]));
 const raw=pick('ymOrders'),daily=pick('ymDaily'),stock=pick('ymStock',false),financeRows=pick('ymFinance');
 const coverage=new Set(daily.filter(r=>r[1]==='orderCount').map(r=>r[9]+'|'+r[0])).size;
 const expected=(Math.floor((Date.parse(through)-Date.parse(from))/86400000)+1)*ids.length;
 const stat=Object.fromEntries(ymStages.map(([k])=>[k,total(raw.filter(r=>r[1]===k))]));
 const refusals=total(raw.filter(r=>r[1].startsWith('refused'))),returns=total(raw.filter(r=>r[1].startsWith('returned')));
 const cost=Object.fromEntries(['cohortServices','cohortLogistics','cohortPromotion','cohortPlacement'].map(k=>[k,daily.some(r=>r[1]===k)?total(daily.filter(r=>r[1]===k)).cents:null]));
 return {ids,matching,raw,daily,stock,coverage,expected,stat,order:total(raw),orders:total(daily.filter(r=>r[1]==='orderCount')).qty,refusals,returns,cost,finance:summarizeYMFinance(financeRows,ids,expected)};
}
const table=(heads,rows)=>'<div style="overflow:auto"><table class="sp-table"><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((v,i)=>i===0?'<th scope="row">'+v+'</th>':'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const box=(title,note,body)=>'<section class="sp-board-section"><header><div><h2>'+title+'</h2><p>'+note+'</p></div></header>'+body+'</section>';
const card=(title,value,sub,tone='blue')=>'<article class="sp-hero-card '+tone+'"><p>'+title+'</p><strong>'+value+'</strong><span>'+sub+'</span></article>';
function detail(rows){
 const map=new Map();for(const r of rows){let key=[r[9],r[3],r[4],r[7],r[8]].join('|'),v=map.get(key)||{r,q:0,m:0,known:true};v.q+=r[5];v.known&&=Number.isFinite(r[6]);v.m+=r[6]||0;map.set(key,v);}
 return table(['Товар / SKU','Кабинет','Склад / статус','шт.','Наша сумма'],[...map.values()].sort((a,b)=>b.q-a.q).map(({r,q,m,known})=>[esc(r[3])+' <small>'+esc(r[4])+'</small>',esc(names[r[9]]),esc(r[7])+' <small>'+esc(r[8])+'</small>',num(q),known?rub(m):'—']));
}
export function paintYM(out,r){
 if(!r.coverage){out.innerHTML='<div class="sp-alert sp-warning">Нет подтверждённых отчётов Яндекс Маркета за выбранный период.</div>';return;}
 const d=r.order.qty, stat=r.stat,stockAsOf=r.matching.filter(s=>s.kind==='ymStock').map(s=>s.asOf).sort().at(-1)?.slice(0,10)||'—';
 const available=r.ids.map(id=>[id,...['ownAvailable','ownReserved'].map(k=>{let rows=r.stock.filter(x=>x[9]===id&&x[1]===k);return rows.length?total(rows):null})]);
 const cards=(stages)=>'<div class="sp-stages">'+stages.map(([k,label,tone])=>'<button class="sp-stage '+tone+'" data-ym-stage="'+k+'"><span class="sp-stage-label">'+label+'</span><span class="sp-stage-main"><strong>'+num(stat[k].qty)+' <small>шт.</small></strong><b>'+pct(stat[k].qty,d)+'</b></span><span class="sp-stage-money">'+rub(stat[k].cents)+'</span><span class="sp-stage-note">Нажмите для детализации</span></button>').join('')+'</div>';
 out.innerHTML='<div class="sp-hero"><div class="sp-hero-kicker">ЯНДЕКС МАРКЕТ · ДВИЖЕНИЕ ТОВАРОВ <b>'+r.coverage+' / '+r.expected+' кабинет-дней</b></div><div class="sp-hero-grid">'+card('Заказано по нашей цене',rub(r.order.cents),num(d)+' шт. · '+num(r.orders)+' заказов')+card('Выкуплено',num(stat.purchased.qty)+' шт.',rub(stat.purchased.cents)+' · '+pct(stat.purchased.qty,d),'good')+card('Невыкуп',num(r.refusals.qty)+' шт.',rub(r.refusals.cents)+' · '+pct(r.refusals.qty,d),'bad')+card('Возврат после выкупа',num(r.returns.qty)+' шт.',rub(r.returns.cents)+' · '+pct(r.returns.qty,d),'warn')+'</div></div>'+
 box('01 · Движение к покупателю','Статусы товара на дату выгрузки. ПВЗ выделен по статусу заказа, только для отгруженных товаров; отдельная сборка и готовность к отгрузке в выгрузке не разграничены.',cards(ymStages.slice(0,5)))+
 box('02 · Невыкупы и возвраты','Эти стадии взаимоисключающие. «Передан нам» — статус, подтверждённый Маркетом, а не физическая инвентаризация.',cards(ymStages.slice(5)))+
 '<div id="ym-stage-detail"></div>'+
 box('03 · Наш склад и резерв','Остатки переданные площадке в FBS на '+stockAsOf+'. Не физическая инвентаризация. Не складывать остатки с Ozon или WB: возможен один и тот же товар.',table(['Юрлицо','Доступно, шт.','Наша стоимость по текущей цене','Резерв, шт.'],available.map(([id,a,b])=>[esc(names[id]),num(a?.qty),rub(a?.cents),num(b?.qty)]))+'<details><summary>Посмотреть наличие и резерв по товарам</summary>'+detail(r.stock.filter(x=>x[5]>0))+'</details>')+
 box('04 · Контроль отсутствующих данных','Все три выгрузки — FBS. Нет подтверждённых данных о складе Маркета, поставках на него, проверке товара и утилизации; это не ноль.','<p class="sp-muted">Причина отмены и возврата в этом отчёте не указана; сохранён подтверждённый статус товара. Банковские выплаты и финансовые операции по дате начисления — отдельно.</p>')+
 box('05 · По дням','Дата создания исходного заказа, а не дата движения денег.',table(['Дата','Заказов','Товаров','Наша цена','Выкуп','В доставке','В ПВЗ','Невыкуп','Возврат'],[...new Set(r.daily.map(x=>x[0]))].sort().map(day=>{const a=r.raw.filter(x=>x[0]===day),o=total(a);const q=k=>num(total(a.filter(x=>x[1]===k)).qty);return [day,num(total(r.daily.filter(x=>x[0]===day&&x[1]==='orderCount')).qty),num(o.qty),rub(o.cents),q('purchased'),q('transit'),q('pickup'),num(total(a.filter(x=>x[1].startsWith('refused'))).qty),num(total(a.filter(x=>x[1].startsWith('returned'))).qty)];})));
 for(const b of out.querySelectorAll('[data-ym-stage]'))b.addEventListener('click',()=>{let detailNode=out.querySelector('#ym-stage-detail');detailNode.innerHTML='<section class="sp-board-section"><h2>'+esc(ymStages.find(([k])=>k===b.dataset.ymStage)[1])+'</h2>'+detail(r.raw.filter(x=>x[1]===b.dataset.ymStage))+'</section>';detailNode.scrollIntoView({block:'start'});});
}
