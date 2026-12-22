import {firstSummaryDate,summaryDateRange,summaryLast90Days,presetSummaryDates,summaryMetricCards,summarySellerOrderCard,summaryScopeRates}
  from './summary-period-data.mjs?v=dot-seller-orders-2';
import {cents,percent,rubles} from './summary-chart-data.mjs?v=20261220-operating-profit';

const exact = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const rateFormat = new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
const date = new Intl.DateTimeFormat('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'});
const monthDate = new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'});
const monthName = new Intl.DateTimeFormat('ru-RU',{month:'long',timeZone:'UTC'});
const dateLabel = value=>date.format(new Date(value+'T00:00:00Z'));
const periodLabel = ({from,through})=>from===through ? dateLabel(from) : dateLabel(from)+' – '+dateLabel(through);
const calendarLabel = ({year,month})=>month==='ALL' ? year==='ALL' ? 'Все годы' : year+' год' :
  year==='ALL' ? monthName.format(new Date('2026-'+month+'-01T00:00:00Z'))+' · все годы' :
    monthDate.format(new Date(year+'-'+month+'-01T00:00:00Z'));
const escape = value=>String(value ?? '').replace(/[&<>"']/g,character=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[character]);
const expenseIds = new Set(['returns','commission','logistics','cost','advertising','tax']);
const activityIds = new Set(['orders','buyout']);
const leadIds = new Set(['orders','sellerOrders','buyout']);
const todayColumns = [['orders','number','Заказов'],['orderedUnits','number','Заказано, шт.'],
  ['orderedBuyerRub','rub','Сумма заказов'],['netUnits','number','Чистый выкуп, шт.'],['netBuyerRub','rub','Сумма выкупа']];
const todayActivityLabels = {
  reports:['Продано после возвратов, шт.','Продажи после возвратов'],
  dot:['Реализовано после возвратов, шт.','Реализация по начислениям'],
  mixed:['Выкуп и продажи, шт.','Выкуп и продажи после возвратов']
};

function amount(value,unit) {
  if (!Number.isFinite(value)) return '—';
  const format = unit==='rate' ? rateFormat : exact;
  return format.format(value)+({rub:' ₽',qty:' шт.',rate:'%'}[unit] || '');
}

const display = item=>amount(item.value,item.unit)+
  (item.partial && Number.isFinite(item.value) ? '*' : '');
const hasMoney = item=>item?.unit==='rub' && Number.isFinite(item.value);
const hasNonzeroMoney = item=>hasMoney(item) && Boolean(cents(item.value));
const unavailableMoney = item=>item.unavailableMoney || item.id==='orders' && item.coherentSources;
const displayMoney = item=>hasMoney(item) ? display(item) : '—';
const rateText = rate=>!rate?.unavailable && Number.isFinite(rate?.value) ? display(rate)+(rate.basis==='units' ? ' по шт.' : '') : '';
const missingAmountNote = '— означает, что сумма не подтверждена.';
const cardStatus = card=>!hasMoney(card) && Number.isFinite(card.value) ?
  [card.status,'Сумма недоступна'].filter(Boolean).join(' · ') : card.status;
const signed = (value,unit)=>(value>0 ? '+' : '')+amount(value,unit);
const detailRow = (label,value)=>'<tr><th scope="row">'+escape(label)+'</th><td class="num">'+escape(value)+'</td></tr>';
const withUnit = (fact,unit)=>display({...fact,unit});

function withTaxPaymentDetail(card,value,dot) {
  if (card.id!=='tax') return card;
  return {...card,detailNote:dot ? 'Оплата по ДДС показана по данным DOT за выбранный период и фильтр.' :
    'Оплата по ДДС приведена справочно по всем площадкам и схемам юрлица за выбранный период.',
    rows:[...card.rows,{label:'Оплачено по ДДС',value,unit:'rub',partial:false}]};
}

function reportedActivity(finance,buyout) {
  const units = {value:buyout ? finance.reportedNetUnits : finance.reportedOrderUnits,
    partial:buyout ? finance.reportedNetUnitsPartial : finance.reportedOrderUnitsPartial,unit:'qty'};
  const revenue = {value:buyout ? finance.reportedNetRevenue : finance.reportedOrderRub,
    partial:buyout ? finance.reportedNetRevenuePartial : finance.reportedOrderRubPartial,unit:'rub'};
  const matched = buyout ? finance.reportedNetRevenueMatched : finance.reportedOrderRubMatched;
  const paired = !Number.isFinite(units.value) || matched || (!units.partial && !revenue.partial);
  return {units,revenue,paired};
}

function archivedActivity(archive,buyout) {
  return {units:{...(buyout ? archive?.boughtUnits : archive?.orderedUnits),unit:'qty'},
    revenue:{...(!buyout ? archive?.orderedBuyerRub : null),unit:'rub'}};
}

function actualOrderActivity(finance) {
  const {amount:money,units,source:input,count,cancellationRate,priceBasis} = finance.actualOrders || {};
  const amount = {...money,value:Number.isFinite(money?.value) && money.value>=0 ? money.value : null,unit:'rub'};
  const quantity = Number.isSafeInteger(units?.value) && units.value>=0 ? {...units,unit:'qty'} : null;
  const orderCount = Number.isSafeInteger(count?.value) && count.value>=0 ? count : null;
  const available = hasMoney(amount) || quantity || orderCount;
  const sources = {api:'По данным API',archive:'По архиву API',reports:'По отчётам о заказах',mixed:'По данным о заказах из нескольких источников',dot:'По данным DOT'};
  const source = available && Object.hasOwn(sources,input) ? input : available ? 'reports' : 'none';
  const basisLabel = {seller:'цены продавца',mixed:'сумма по доступным ценам'}[priceBasis];
  const status = source==='none' ? 'Нет данных о реальных заказах' : sources[source]+
    (!hasMoney(amount) ? ' · сумма недоступна' : basisLabel ? ' · '+basisLabel : '');
  const empty = quantity?.value===0 && !quantity.partial && amount.value===0 && !amount.partial;
  const rate = Number.isFinite(cancellationRate?.value) || empty ?
    {...cancellationRate,label:'Доля отмен до отгрузки',value:cancellationRate?.value ?? 0,unit:'rate'} : {value:null};
  return {source,status,amount,quantity,orderCount,rate,
    label:priceBasis==='buyer' ? 'Сумма заказов в ценах покупателя' : priceBasis==='seller' ?
      'Сумма заказов в ценах продавца' : 'Сумма реальных заказов',quantityLabel:'Заказано товаров, шт.'};
}

function coherentActivity(finance,buyout,dated=false) {
  if (!buyout) return actualOrderActivity(finance);
  const statusBySource = {
    reports:dated ? 'По датированным операциям' : 'По финотчётам',
    api:'По данным API',
    archive:'По архиву API',
    mixed:'По финотчётам и API',dot:'По данным DOT'
  };
  const source = Object.hasOwn(statusBySource,finance.summaryActivitySource) ? finance.summaryActivitySource : 'none';
  const {revenue,units} = reportedActivity(finance,true);
  const amount = {...revenue,value:source!=='none' && hasMoney(revenue) ? revenue.value : null};
  const beforeReturns = source==='archive' && Number.isFinite(finance.summaryArchiveGrossUnits?.value);
  const quantity = beforeReturns ? {...finance.summaryArchiveGrossUnits,unit:'qty'} :
    source!=='none' && Number.isSafeInteger(units.value) ? units : null;
  const quantitySeparate = Boolean(quantity && hasMoney(amount) && finance.reportedNetRevenueMatched!==true && !beforeReturns);
  const label = source==='reports' ? 'Продажи после возвратов '+statusBySource.reports.toLowerCase() :
    source==='mixed' ? 'Чистый выкуп и продажи после возвратов' : 'Чистый выкуп';
  const quantityLabel = beforeReturns ? 'Выкуплено до возвратов, шт.' : label+', шт.';
  const referenceRate = source==='reports' && Number.isFinite(finance.manualBuyoutPercent) ?
    {label:'Выкуп · указан вручную',value:finance.manualBuyoutPercent,unit:'rate',basis:'manual'} : null;
  const status = source==='none' ? 'Нет данных за выбранный период' :
    statusBySource[source]+(beforeReturns ? ' · до возвратов' : '')+(hasMoney(amount) ? '' : ' · сумма недоступна');
  return {source,status,amount,quantity,label,quantityLabel,quantitySeparate,quantityBeforeReturns:beforeReturns,referenceRate,
    rate:{value:null}};
}

function scopeCards({finance,orders,financeNote,taxPaid,archive},dated=Boolean(finance.dated)) {
  const dot = finance.summaryActivitySource==='dot';
  const cards = summaryMetricCards(dated ? {...finance,dated:true} : finance,finance.coherentSources ? null : orders,financeNote)
    .map(card=>withTaxPaymentDetail(card,taxPaid,dot));
  if (dot) {
    for (const card of cards) card.unavailableMoney = true;
  }
  if (finance.coherentSources && finance.available) {
    for (const card of cards.filter(card=>['cost','profit'].includes(card.id))) card.unavailableMoney = true;
  }
  for (const card of cards.filter(card=>activityIds.has(card.id))) {
    const buyout = card.id==='buyout';
    if (finance.coherentSources===true) {
      const {source,status,amount,quantity,label,quantityLabel,quantitySeparate,quantityBeforeReturns,rate,referenceRate} =
        coherentActivity(finance,buyout,dated);
      Object.assign(card,amount,{headline:quantity ?? amount,quantity,amountCaption:label,rate,source,status,quantitySeparate,
        quantityBeforeReturns,referenceRate,
        coherentSources:true,rows:[{...amount,label},...(quantity ? [{...quantity,label:quantityLabel}] : []),
          ...(dot && !buyout ? [{...finance.actualOrders?.count,unit:'number',label:'Заказов'}, {...finance.actualOrders?.sellerAmount,unit:'rub',label:'По нашей цене'}] : [])],
        detailNote:quantitySeparate ? 'Количество и сумма показаны по доступным данным. Охват по товарам и суммам может различаться.' : '',
        note:''});
      continue;
    }
    const reported = reportedActivity(finance,buyout);
    const archived = archivedActivity(archive,buyout);
    const report = hasMoney(reported.revenue) ? reported.revenue : reported.units;
    const history = hasMoney(archived.revenue) ? archived.revenue : archived.units;
    const apiFacts = [card,card.headline].filter(fact=>Number.isFinite(fact.value));
    const apiAvailable = apiFacts.length>0;
    const apiMoney = hasMoney(card);
    const apiProvisionalZero = apiAvailable && apiFacts.every(fact=>fact.value===0 && fact.partial);
    const orderReport = !buyout && !hasNonzeroMoney(card) && hasNonzeroMoney(report);
    const orderArchive = !buyout && !hasNonzeroMoney(card) && !orderReport && hasNonzeroMoney(history);
    const prefersReports = buyout && finance.preferReportedSales && (!apiMoney || hasMoney(report));
    const hasArchiveMoney = orderArchive || (hasMoney(history) && (!apiMoney || apiProvisionalZero));
    const fromReports = orderReport || (!orderArchive && Number.isFinite(report.value) && (!hasArchiveMoney || hasMoney(report)) &&
      (!apiAvailable || prefersReports || (!apiMoney && hasMoney(report)) || (apiProvisionalZero && report.value!==0)));
    card.amountCaption = buyout ? 'Чистый выкуп в ценах покупателя' : 'Сумма заказов по цене покупателя';
    card.status = apiAvailable ? card.partial || card.headline.partial || orders?.coverage?.missing ?
      'Доступная часть истории API' : 'По истории заказов API' : buyout && Number.isFinite(orders?.totals?.orderedUnits?.value) ?
      'В API пока нет итогов выкупа' : 'Нет данных в истории заказов';
    if (apiAvailable && !fromReports && !hasArchiveMoney) {
      if (!Number.isFinite(card.headline.value)) {
        card.headline = {value:card.value,unit:card.unit,partial:card.partial};
        card.headlineCaption = 'По цене покупателя';
      }
      continue;
    }
    if (!fromReports && !Number.isFinite(history.value)) continue;
    const basis = dated ? 'по датированным операциям' : 'по финотчётам';
    const apiRows = card.rows.filter(row=>Number.isFinite(row.value)).map(row=>({...row,label:'По заказам API · '+row.label}));
    const shown = fromReports ? report : history;
    const {units,revenue} = fromReports ? reported : archived;
    const quantityCaption = fromReports ? buyout ? 'Продажи после возвратов '+basis : 'Товары по отчётам о заказах' :
      buyout ? 'Выкуп до возвратов за полные месяцы' : 'Заказано товаров за полные месяцы';
    const amountCaption = fromReports ? buyout ? 'Чистая выручка '+basis : 'Сумма по отчётам о заказах' :
      buyout ? card.amountCaption : 'Сумма заказов по архиву API';
    const reportStatus = buyout ? (dated ? 'По датированным операциям' : 'По финотчётам') : 'По отчётам о заказах';
    const archiveStatus = buyout ? 'До возвратов · архив API' : 'Из архива API';
    const rows = [...(hasMoney(revenue) ? [{...revenue,label:amountCaption}] : []),
      ...(Number.isFinite(units.value) ? [{...units,label:quantityCaption}] : []),...apiRows];
    const archiveMonths = archive?.periods?.map(value=>dateLabel(value+'-01').slice(3)).join(', ');
    Object.assign(card,shown,{headline:Number.isFinite(units.value) ? units : shown,amountCaption,rows,rate:{value:null},
      quantity:fromReports && hasMoney(revenue) && !reported.paired ? null : units,
      source:fromReports ? 'reports' : 'archive',status:fromReports ? reportStatus : archiveStatus,
      detailNote:fromReports ? card.detailNote : archiveMonths ? 'Месяцы в архиве — '+archiveMonths+'.' : '',note:''});
  }
  if (finance.actualOrders?.priceBasis==='buyer') cards[0].label = 'Заказы по цене покупателя';
  cards.unshift(summarySellerOrderCard(finance,orders));
  const returned = cards.find(card=>card.id==='returns');
  if (dot) {
    const buyout=cards.find(card=>card.id==='buyout');
    buyout.label='Реализация после возвратов';
    buyout.amountCaption='По дате финансового начисления';
    buyout.status='Финансовые операции · не группа заказов';
    buyout.rows=buyout.rows.map(row=>row.label==='Чистый выкуп' ? {...row,label:'Реализация после возвратов'} : row.label==='Чистый выкуп, шт.' ? {...row,label:'Реализовано после возвратов, шт.'} : row);
    returned.label='Денежные возвраты';
    cards.find(card=>card.id==='advertising').label='Реклама по начислениям';
    cards.find(card=>card.id==='payout').label='Начислено к перечислению';
  }
  if (finance.coherentSources) returned.rows = returned.rows.filter(row=>row.unit!=='rate');
  returned.rows.push(...(finance.returnReasons || [])
    .filter(row=>typeof row.reason==='string' && Number.isSafeInteger(row.quantity) && row.quantity>0)
    .map(row=>({label:row.reason,value:row.quantity,share:row.share,unit:'qty',partial:returned.quantity?.partial})));
  const rates = summaryScopeRates(cards,finance);
  for (const card of cards) {
    card.scopeRate = rates.get(card.id);
    if(dot && card.id==='buyout') card.scopeRate={value:null};
    if(dot && card.id==='returns') card.scopeRate=card.rate;
  }
  return cards;
}

function monthlyActivityFacts(overview,card,row) {
  const buyout = overview.id==='buyout';
  const missing = {value:null,unit:'rub'};
  if (overview.coherentSources) {
    if (row.finance.coherentSources!==true) return {amount:missing,source:'none'};
    const activity = coherentActivity(row.finance,buyout,row.exact);
    return overview.source==='mixed' || overview.source===activity.source ? activity : {amount:missing,source:'none'};
  }
  if (overview.source==='reports') {
    const {units,revenue,paired} = reportedActivity(row.finance,buyout);
    const amount = hasMoney(overview) && hasMoney(revenue) ? revenue : missing;
    return {amount,quantity:!hasMoney(amount) || paired ? units : null};
  }
  if (overview.source==='archive') {
    const {units,revenue} = archivedActivity(row.archive,buyout);
    return {amount:hasMoney(overview) && hasMoney(revenue) ? revenue : missing,quantity:units};
  }
  return {amount:hasMoney(overview) && hasMoney(card) ? card : missing,quantity:card.headline,
    rate:buyout ? null : card.rate};
}

function cardTone({id,value}) {
  if (expenseIds.has(id)) return 'expense';
  if (id==='profit' || id==='payout') return value>0 ? 'gain' : value<0 ? 'loss' : 'neutral';
  return 'neutral';
}

function cardChange(card,prior) {
  if (!prior || card.source!==prior.source || card.financialField!==prior.financialField) return null;
  const current = {...card.headline,value:card.signedValue ?? card.headline.value};
  const previous = {...prior.headline,value:prior.signedValue ?? prior.headline.value};
  if (current.unit!==previous.unit || current.partial || previous.partial ||
      !Number.isFinite(current.value) || !Number.isFinite(previous.value)) return null;
  const delta = current.unit==='rub' ? rubles(cents(current.value)-cents(previous.value)) : current.value-previous.value;
  const direction = expenseIds.has(card.id) ? -delta : delta;
  return {delta,relative:percent(delta,Math.abs(previous.value)),unit:current.unit,
    previous,tone:direction>0 ? 'gain' : direction<0 ? 'loss' : 'neutral'};
}

function showText(node,text) {
  node.textContent = text;
  node.hidden = !text;
}

export function createSummaryPeriodView() {
  const key = 'summary-date-range';
  const element = id=>document.getElementById(id);
  const filter = id=>element(id).value || 'ALL';
  const render = ()=>{
    window.fillAllSelects('dash');
    window.renderDashTab();
  };
  const periodButton = element('summary-period-button');
  const periodDialog = element('summary-period-dialog');
  const form = periodDialog.querySelector('form');
  const from = form.elements.from;
  const through = form.elements.through;
  const error = form.querySelector('[role="alert"]');
  const cardsHost = element('summary-kpis');
  const financePeriodNode = element('summary-finance-period');
  const financeContext = financePeriodNode.parentElement;
  const allSchemes = element('summary-all-schemes');
  const schemeContext = allSchemes.parentElement;
  const metricDialog = element('summary-metric-dialog');
  const metricMonths = metricDialog.querySelector('.summary-metric-period-breakdown');
  const dailyReport = element('summary-range-report');
  const dailyBody = element('summary-range-days');
  const dayNote = element('summary-range-day-note');
  const historyNote = element('summary-order-history-note');
  const historyLoad = element('summary-order-history-load');
  const historyControls = historyLoad.parentElement;
  const saved = window.loadViewFilter(key,null);
  let range = saved?.days===90 ? saved : summaryDateRange(saved,window.today());
  const selectedDates = ()=>range?.days===90 ? summaryLast90Days(window.today()) : range;
  let cards = [], heading = '', financialHeading = '', previousHeading = '', changes = new Map();
  let activeMetric = '', monthlyCards, readMonths, historyScope, monthShortcut, reportedSales;

  const writeRange = (value,update=true)=>{
    range = value;
    window.saveViewFilter(key,range);
    error.hidden = true;
    if (update) render();
  };
  for (const id of ['f-yr','f-mo']) {
    // Clear the range before the existing change handlers render the calendar preset.
    element(id).addEventListener('change',()=>{
      if (range) writeRange(null,false);
    },true);
  }
  periodButton.onclick = ()=>{
    const today = window.today();
    const draft = selectedDates() || presetSummaryDates(filter('f-yr'),filter('f-mo'),today);
    from.min = through.min = firstSummaryDate;
    from.max = through.max = today;
    from.value = draft.from;
    through.value = draft.through;
    error.hidden = true;
    periodDialog.showModal();
  };
  form.oninput = ()=>{error.hidden = true;};
  form.onsubmit = event=>{
    event.preventDefault();
    const picked = summaryDateRange({from:from.value,through:through.value},window.today());
    if (!picked) {
      error.textContent = 'Дата начала должна быть раньше даты окончания или совпадать с ней.';
      error.hidden = false;
      through.focus();
      return;
    }
    periodDialog.close();
    writeRange(picked);
  };
  form.querySelector('[data-close]').onclick = ()=>periodDialog.close();
  form.querySelector('[data-last-90]').onclick = ()=>{
    periodDialog.close();
    writeRange({days:90});
  };
  form.querySelector('[data-reset]').onclick = ()=>{
    periodDialog.close();
    if (range) writeRange(null);
  };
  periodDialog.addEventListener('close',()=>{
    if (!periodDialog.open && document.activeElement===document.body) periodButton.focus();
  });

  allSchemes.onclick = ()=>{
    const select = element('market-scheme');
    select.value = 'ALL';
    select.dispatchEvent(new Event('change',{bubbles:true}));
    select.focus();
  };

  function paintMetricMonths(id) {
    metricMonths.hidden = true;
    if (!readMonths) return;
    monthlyCards ??= [...readMonths()].reverse().map(row=>{
      const byId = new Map(summaryMetricCards(row.exact ? {...row.finance,dated:true} : row.finance,
        row.finance.coherentSources ? null : row.orders)
        .map(card=>[card.id,card]));
      byId.set('sellerOrders',summarySellerOrderCard(row.finance,row.orders));
      const facts = new Map(cards.map(overview=>{
        const card = byId.get(overview.id);
        if (activityIds.has(card.id)) return [card.id,{source:overview.source,...monthlyActivityFacts(overview,card,row)}];
        return [card.id,card.financialField===overview.financialField ?
          {amount:{...card,value:card.signedValue ?? card.value},quantity:card.quantity} : {amount:{value:null,unit:'rub'}}];
      }));
      const rates = summaryScopeRates([...facts].map(([key,{amount,quantity,rate,source,quantityBeforeReturns,referenceRate}])=>
        ({...amount,id:key,quantity,rate,source,quantityBeforeReturns,referenceRate})),row.finance);
      return {label:calendarLabel(row),facts,rates};
    });
    if (!monthlyCards.length) return;
    metricMonths.hidden = false;
    const overview = cards.find(card=>card.id===id);
    const mixedActivity = activityIds.has(id) && overview.coherentSources && overview.source==='mixed';
    const sourceLabels = {reports:id==='orders' ? 'отчёты о заказах' : 'финотчёты',api:'API',archive:'архив API',
      mixed:id==='orders' ? 'несколько источников заказов' : 'финотчёты и API'};
    element('summary-metric-months').innerHTML = monthlyCards.map(({label,facts,rates})=>{
      const {amount,quantity,source,quantitySeparate} = facts.get(id);
      const rate = rates.get(id);
      const value = hasMoney(amount) ? display(amount) : '—';
      const period = mixedActivity && sourceLabels[source] ? label+' · '+sourceLabels[source] : label;
      return detailRow(period,[value,quantity?.unit==='qty' && Number.isFinite(quantity.value) ?
        display(quantity)+(quantitySeparate ? ' по данным о товарах' : '') : '',
        rate?.basis==='manual' ? display(rate)+' вручную' : rateText(rate),rateText(rate?.quantityRate)].filter(Boolean).join(' · '));
    }).join('');
  }

  function paintMetric(card) {
    metricDialog.dataset.tone = cardTone(card);
    element('summary-metric-title').textContent = card.label;
    const reportActivity = card.source==='reports' && card.id==='buyout';
    element('summary-metric-period').textContent = leadIds.has(card.id) && !reportActivity ? heading : financialHeading;
    showText(element('summary-metric-source'),cardStatus(card));
    element('summary-metric-value').textContent = displayMoney(card);
    showText(element('summary-metric-caption'),card.amountCaption ?? card.headlineCaption);
    const rate = card.scopeRate ?? card.rate;
    showText(element('summary-metric-rate'),!rate.unavailable && Number.isFinite(rate.value) ? display(rate)+' · '+rate.label : '');
    const change = changes.get(card.id), changeNode = element('summary-metric-change');
    changeNode.dataset.tone = change?.tone || 'neutral';
    showText(changeNode,change ? `${signed(change.delta,change.unit)} к периоду «${previousHeading}»` : '');
    const rows = card.rows.map(row=>detailRow(row.label,[display(row),
      Number.isFinite(row.share) ? amount(row.share,'rate') : ''].filter(Boolean).join(' · ')));
    if (rate.quantityRate) rows.push(detailRow(rate.quantityRate.label,display(rate.quantityRate)));
    if (card.referenceRate && rate.basis!=='manual') rows.push(detailRow(card.referenceRate.label,display(card.referenceRate)));
    if (!card.coherentSources && card.id==='buyout' && card.source!=='reports' && Number.isFinite(reportedSales?.value)) {
      rows.push(detailRow('Продажи после возвратов по финотчётам',display(reportedSales)));
    }
    if (change) rows.push(detailRow('В периоде сравнения',display(change.previous)));
    element('summary-metric-rows').innerHTML = rows.join('');
    const financeBasis = !card.coherentSources && card.id==='buyout' && Number.isFinite(reportedSales?.value) ?
      financialHeading+'.' : '';
    showText(element('summary-metric-note'),[card.detailNote,card.note,financeBasis,rate.note,
      !hasMoney(card) && !unavailableMoney(card) ? missingAmountNote : ''].filter(Boolean).join(' '));
    paintMetricMonths(card.id);
  }

  cardsHost.addEventListener('click',event=>{
    const target = event.target.closest('button[data-summary-metric]');
    const card = cards.find(item=>item.id===target?.dataset.summaryMetric);
    if (!card) return;
    activeMetric = card.id;
    paintMetric(card);
    metricDialog.showModal();
  });
  metricDialog.addEventListener('close',()=>{
    if (metricDialog.open) return;
    if (document.activeElement===document.body) cardsHost.querySelector('[data-summary-metric="'+activeMetric+'"]')?.focus();
    activeMetric = '';
  });

  function paintToday(orders,finance,today=window.today()) {
    const time = element('summary-today-date');
    time.dateTime = today;
    time.textContent = dateLabel(today);
    const coherent = finance?.coherentSources===true;
    const ordered = coherent ? coherentActivity(finance,false,true) : null;
    const bought = coherent ? coherentActivity(finance,true,true) : null;
    const source = bought?.source;
    const facts = coherent ? [{...ordered.orderCount,unit:'number'},
      {...ordered.quantity,unit:'number'},ordered.amount,{...bought.quantity,unit:'number'},bought.amount] :
      todayColumns.map(([key,unit])=>({...orders?.totals?.[key],unit}));
    const financialFacts = finance?.available ? summaryMetricCards(finance).filter(card=>
      (card.id==='cost' || card.id==='profit') && Number.isFinite(card.value)) : [];
    const header = dailyReport.querySelector('thead tr');
    header.querySelectorAll('[data-today-finance]').forEach(cell=>cell.remove());
    [...header.cells].forEach((cell,index)=>{
      cell.textContent = todayActivityLabels[source]?.[index-3] ?? todayColumns[index][2];
    });
    for (const card of financialFacts) {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.className = 'num';
      cell.dataset.todayFinance = card.id;
      cell.textContent = card.partial ? card.headlineCaption : card.label;
      header.append(cell);
    }
    dailyBody.innerHTML = '<tr>'+[...facts,...financialFacts].map(fact=>'<td class="num">'+display(fact)+'</td>').join('')+'</tr>';
    const ordersAvailable = facts.some(fact=>Number.isFinite(fact.value));
    const partial = [...facts,...financialFacts].some(fact=>coherent ? fact.partial && Number.isFinite(fact.value) :
      fact.partial || !Number.isFinite(fact.value));
    const financialSource = financialFacts.length ? 'Финансы по операциям за сегодня.' : '';
    const activitySource = facts.slice(3).some(fact=>Number.isFinite(fact.value)) ? {
      reports:'Продажи за сегодня по датированным строкам финотчётов.',
      api:'Выкуп за сегодня по API.',
      mixed:'Выкуп и продажи за сегодня по финотчётам и API.',dot:'За сегодня по данным DOT.'
    }[source] : '';
    const note = ordersAvailable ? '' : financialFacts.length ? 'Заказы за сегодня пока недоступны.' : 'Данные за сегодня пока недоступны.';
    showText(dayNote,[activitySource,financialSource,note,ordered?.quantitySeparate || bought?.quantitySeparate ?
      'Количество и суммы могут иметь разный охват.' : '',partial && (ordersAvailable || financialFacts.length) ? '* По доступным данным.' : '']
      .filter(Boolean).join(' '));
  }

  historyLoad.onclick = ()=>{
    if (historyScope) window.refreshSummaryOrderHistory?.({...historyScope,force:true});
    render();
  };

  function paint({finance,orders,todayOrders,todayFinance,scope,financeNote='',prior,readMonths:monthReader,orderHistory='',
    historyScope:orderRequest,ordersLoading=false,fullMonth='',financeBasis,taxPaid=null,archive,todayDate}) {
    const dates = selectedDates();
    const dateMode = Boolean(dates);
    element('summary-comparison-filter').hidden = dateMode;
    dailyReport.hidden = false;
    periodButton.textContent = dates ? periodLabel(dates) : 'По датам';
    periodButton.title = range?.days===90 ? 'Последние 90 дней' : '';
    periodButton.classList.toggle('summary-period-active',dateMode);
    heading = dates ? periodLabel(dates) : calendarLabel(scope);
    const datedFinance = financeBasis?.dated===true && !financeBasis.mixed;
    financialHeading = (finance.summaryActivitySource==='dot' ? 'Данные DOT за ' : financeBasis?.mixed ? 'Финотчёты и датированные операции за ' :
      datedFinance ? 'Датированные финансовые операции за ' : 'Финотчёты за ')+
      (financeBasis ? periodLabel(financeBasis) : calendarLabel(scope));
    showText(financePeriodNode,dates && financeBasis ? 'Заказы и выкуп за '+heading+' · '+financialHeading : '');
    schemeContext.hidden = scope.scheme==='ALL' || !finance.schemeUnknown;
    financeContext.hidden = financePeriodNode.hidden && schemeContext.hidden;
    previousHeading = prior ? calendarLabel(prior.scope) : '';
    cards = scopeCards({finance,orders,financeNote,taxPaid,archive},datedFinance);
    reportedSales = finance.coherentSources ? null : reportedActivity(finance,true).units;
    const priorCards = prior ? scopeCards(prior) : [];
    changes = new Map(cards.map(card=>[card.id,!card.source || (card.coherentSources && ['api','dot'].includes(card.source)) ?
      cardChange(card,priorCards.find(other=>other.id===card.id)) : null]));
    readMonths = monthReader;
    monthlyCards = null;
    historyScope = orderRequest;
    historyLoad.hidden = !historyScope || typeof window.refreshSummaryOrderHistory!=='function' ||
      window.isSkosCloudOwner?.()!==true;
    historyLoad.disabled = ordersLoading;
    historyLoad.title = 'Обновить заказы за последние 90 дней';
    showText(historyNote,orderHistory);
    historyControls.hidden = historyLoad.hidden && historyNote.hidden;
    monthShortcut = fullMonth && [...element('f-yr').options].some(option=>option.value===fullMonth.slice(0,4)) ? fullMonth : '';
    const note = dates && orders?.from>dates.from ?
      'История заказов доступна с '+dateLabel(orders.from)+'.' : '';
    const notice = [financeNote,note].filter(Boolean).join(' ');
    if (!cardsHost.firstElementChild) {
      cardsHost.innerHTML = '<div class="sd-kpi-title"><div><span>УПРАВЛЕНЧЕСКИЙ УЧЁТ</span><h2>Ключевые показатели</h2></div><small>₽ · выбранные фильтры</small></div><div class="summary-kpi-grid">'+cards.map(card=>
        '<button type="button" class="summary-kpi-card'+(leadIds.has(card.id)?' summary-kpi-card--lead':'')+
        '" aria-haspopup="dialog" data-summary-metric="'+card.id+'"><span class="summary-kpi-label">'+card.label+
        '</span><strong class="summary-kpi-value"></strong><small class="summary-kpi-meta"></small>'+
        '<small class="summary-kpi-status" hidden></small><small class="summary-kpi-change" hidden></small></button>').join('')+
        '</div><div class="summary-range-notice" hidden><p></p><button type="button" class="btn" hidden>Показать полный месяц</button></div>'+
        '<p class="summary-kpi-note" hidden></p>';
      cardsHost.querySelector('.summary-range-notice button').onclick = ()=>{
        if (!monthShortcut) return;
        const [year,month] = monthShortcut.split('-');
        element('f-yr').value = year;
        element('f-mo').value = month;
        element('f-mo').dispatchEvent(new Event('change',{bubbles:true}));
      };
    }
    for (const card of cards) {
      const button = cardsHost.querySelector('[data-summary-metric="'+card.id+'"]');
      button.dataset.tone = cardTone(card);
      button.querySelector('.summary-kpi-label').textContent = card.label;
      button.querySelector('strong').textContent = hasMoney(card) ? display(card) : '—';
      const ratio = card.scopeRate ?? card.rate;
      const rate = rateText(ratio);
      const extra = Object.hasOwn(card,'quantity') ? card.quantity : activityIds.has(card.id) ? card.headline : null;
      const quantity = extra?.unit==='qty' ? extra : null;
      const meta = [Number.isFinite(quantity?.value) ? display(quantity) : '',rate ? rate+' '+(ratio.label?.startsWith('Доля')?'· '+ratio.label.toLowerCase():''): '',rateText(ratio.quantityRate)].filter(Boolean).join(' · ');
      const metaNode = button.querySelector('.summary-kpi-meta');
      showText(metaNode,meta);
      metaNode.title = [rate ? ratio.label : '',rate ? ratio.note : '',ratio.quantityRate?.label,card.quantitySeparate ?
        'Количество и сумма могут иметь разный охват.' : ''].filter(Boolean).join('. ');
      const status = button.querySelector('.summary-kpi-status');
      status.dataset.evidence = !hasMoney(card) ? 'missing' : card.partial ? 'partial' : 'source';
      showText(status,cardStatus(card));
      const change = changes.get(card.id), changeNode = button.querySelector('.summary-kpi-change');
      changeNode.dataset.tone = change?.tone || 'neutral';
      changeNode.title = previousHeading ? (change?.unit==='qty' ? 'Изменение количества' : 'Изменение суммы')+
        ' к периоду «'+previousHeading+'»' : '';
      showText(changeNode,Number.isFinite(change?.relative) ? signed(change.relative,'rate')+
        (change.unit==='qty' ? ' · шт.' : '') : '');
    }
    const rangeNotice = cardsHost.querySelector('.summary-range-notice');
    rangeNotice.hidden = !notice && !monthShortcut;
    rangeNotice.querySelector('p').textContent = notice;
    rangeNotice.querySelector('button').hidden = !monthShortcut;
    const footnote = cardsHost.querySelector('.summary-kpi-note');
    const partial = Number.isFinite(reportedSales?.value) && reportedSales.partial ||
      cards.some(card=>[card,card.rate,card.scopeRate,card.scopeRate?.quantityRate,card.headline,card.quantity]
        .some(fact=>fact?.partial && Number.isFinite(fact.value)));
    showText(footnote,[partial ? '* Показатель предварительный или рассчитан по доступной части данных.' : '',
      cards.some(card=>!hasMoney(card) && !unavailableMoney(card)) ? missingAmountNote : '',
      cards.some(card=>card.scopeRate?.unavailable && Number.isFinite(card.scopeRate.value)) ?
        'Проценты без подтверждённой базы не показываются.' : ''].filter(Boolean).join(' '));
    if (metricDialog.open) {
      const card = cards.find(item=>item.id===activeMetric);
      if (card) paintMetric(card);
    }
    paintToday(todayOrders,todayFinance,todayDate);
  }

  return {get range() {return selectedDates();},paint};
}
