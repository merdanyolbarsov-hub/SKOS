import {firstSummaryDate,summaryDateRange,summaryLast90Days,presetSummaryDates,summaryMetricCards,summaryScopeRates}
  from './summary-period-data.mjs?v=20261220-marketplace-kpis';
import {cents,percent,rubles} from './summary-chart-data.mjs?v=20261220-summary-kernel';

const exact = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const rateFormat = new Intl.NumberFormat('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:2});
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
const todayColumns = [['orders','number'],['orderedUnits','number'],['orderedBuyerRub','rub'],
  ['netUnits','number'],['netBuyerRub','rub']];

function amount(value,unit) {
  if (!Number.isFinite(value)) return '—';
  const format = unit==='rate' ? rateFormat : exact;
  return format.format(value)+({rub:' ₽',qty:' шт.',rate:'%'}[unit] || '');
}

const display = item=>amount(item.value,item.unit)+
  (item.partial && Number.isFinite(item.value) ? '*' : '');
const signed = (value,unit)=>(value>0 ? '+' : '')+amount(value,unit);
const detailRow = (label,value)=>'<tr><th scope="row">'+escape(label)+'</th><td class="num">'+escape(value)+'</td></tr>';
const withUnit = (fact,unit)=>display({...fact,unit});

function withTaxPaymentDetail(card,value) {
  if (card.id!=='tax') return card;
  return {...card,detailNote:'Оплата по ДДС приведена справочно по всем площадкам и схемам юрлица за выбранный период.',
    rows:[...card.rows,{label:'Оплачено по ДДС',value,unit:'rub',partial:false}]};
}

function reportSalesFacts(finance) {
  const units = {value:finance.reportedNetUnits,partial:finance.reportedNetUnitsPartial,unit:'qty'};
  const revenue = {value:finance.reportedNetRevenue,partial:finance.reportedNetRevenuePartial,unit:'rub'};
  const paired = Number.isFinite(revenue.value) &&
    (!Number.isFinite(units.value) || finance.reportedNetRevenueMatched || (!units.partial && !revenue.partial));
  return {units,revenue,paired};
}

function scopeCards({finance,orders,financeNote,taxPaid,archive},dated=Boolean(finance.dated)) {
  const cards = summaryMetricCards(dated ? {...finance,dated:true} : finance,orders,financeNote)
    .map(card=>withTaxPaymentDetail(card,taxPaid));
  const {units,revenue,paired} = reportSalesFacts(finance);
  for (const card of cards.filter(card=>activityIds.has(card.id))) {
    const buyout = card.id==='buyout';
    const apiFacts = [card,card.headline].filter(fact=>Number.isFinite(fact.value));
    const apiAvailable = apiFacts.length>0;
    const apiProvisionalZero = apiAvailable && apiFacts.every(fact=>fact.value===0 && fact.partial);
    const reportedUnits = Number.isFinite(units.value);
    const report = paired ? revenue : units;
    const fromReports = buyout && Number.isFinite(report.value) && (!apiAvailable || finance.preferReportedSales ||
      apiProvisionalZero && report.value!==0);
    card.status = apiAvailable ? card.partial || card.headline.partial || orders?.coverage?.missing ?
      'Доступная часть истории API' : 'По истории заказов API' : buyout && Number.isFinite(orders?.totals?.orderedUnits?.value) ?
      'В API пока нет итогов выкупа' : 'Нет данных в истории заказов';
    if (apiAvailable && !fromReports) {
      if (!Number.isFinite(card.headline.value)) {
        card.headline = {value:card.value,unit:card.unit,partial:card.partial};
        card.headlineCaption = 'По цене покупателя';
      }
      continue;
    }
    const archived = buyout ? archive?.boughtUnits : archive?.orderedUnits;
    if (!fromReports && !Number.isFinite(archived?.value)) continue;
    const shown = fromReports ? report : {...archived,unit:'qty'};
    const source = dated ? 'по датированным операциям' : 'по финотчётам';
    const caption = fromReports ? (reportedUnits ? 'Продажи после возвратов ' : 'Чистая выручка ')+source :
      buyout ? 'Выкуп до возвратов за полные месяцы' : 'Заказано товаров за полные месяцы';
    const headline = fromReports && reportedUnits ? units : shown;
    const apiRows = fromReports ? card.rows.filter(row=>Number.isFinite(row.value)).map(row=>
      ({...row,label:'По заказам API · '+row.label})) : [];
    Object.assign(card,shown,{headline,headlineCaption:caption,rate:{value:null},source:fromReports ? 'reports' : 'archive',
      status:fromReports ? (dated ? 'По датированным операциям' : 'По финотчётам')+(shown.unit==='qty' ? ', шт.' : '') :
        buyout ? 'До возвратов · архив API' : 'Из архива API',
      rows:[{...headline,label:caption},...(fromReports && paired && reportedUnits ?
        [{...revenue,label:'Чистая выручка '+source}] : []),...apiRows],
      detailNote:fromReports ? card.detailNote :
        'Месяцы в архиве — '+archive.periods.map(value=>dateLabel(value+'-01').slice(3)).join(', ')+'.',
      note:''});
  }
  const rates = summaryScopeRates(cards);
  for (const card of cards) card.scopeRate = rates.get(card.id);
  return cards;
}

function monthlyActivityFacts(overview,card,row) {
  const money = overview.unit==='rub';
  const missing = {value:null,unit:overview.unit};
  if (overview.source==='reports') {
    const {units,revenue,paired} = reportSalesFacts(row.finance);
    return money ? [paired ? revenue : missing,units] : [units];
  }
  if (overview.source==='archive') {
    const archived = overview.id==='orders' ? row.archive?.orderedUnits : row.archive?.boughtUnits;
    return [{...archived,unit:'qty'}];
  }
  const rate = overview.id==='orders' ? card.rate : null;
  return money ? [card.unit==='rub' ? card : missing,card.headline,rate] : [card.headline,rate];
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
      const byId = new Map(summaryMetricCards(row.exact ? {...row.finance,dated:true} : row.finance,row.orders)
        .map(card=>[card.id,card]));
      const facts = new Map(cards.map(overview=>{
        const card = byId.get(overview.id);
        if (activityIds.has(card.id)) return [card.id,monthlyActivityFacts(overview,card,row)];
        return [card.id,card.financialField===overview.financialField ?
          [{...card,value:card.signedValue ?? card.value},card.quantity] : [{value:null,unit:overview.unit}]];
      }));
      const rates = summaryScopeRates([...facts].map(([key,[fact]])=>({...fact,id:key})));
      return {label:calendarLabel(row),facts,rates};
    });
    const rows = monthlyCards.map(row=>{
      const facts = row.facts.get(id);
      const rate = row.rates.get(id);
      return {label:row.label,facts:rate && facts.some(fact=>Number.isFinite(fact?.value)) ? [...facts,rate] : facts};
    });
    if (!rows.some(row=>row.facts.some(fact=>Number.isFinite(fact?.value)))) return;
    metricMonths.hidden = false;
    element('summary-metric-months').innerHTML = rows.map(({label,facts})=>detailRow(label,
      facts.filter((fact,index)=>index===0 || Number.isFinite(fact?.value)).map(display).join(' · '))).join('');
  }

  function paintMetric(card) {
    metricDialog.dataset.tone = cardTone(card);
    element('summary-metric-title').textContent = card.label;
    element('summary-metric-period').textContent = activityIds.has(card.id) && card.source!=='reports' ? heading : financialHeading;
    showText(element('summary-metric-source'),card.status);
    element('summary-metric-value').textContent = display(card.headline);
    showText(element('summary-metric-caption'),card.headlineCaption);
    const rate = card.scopeRate ?? card.rate;
    showText(element('summary-metric-rate'),Number.isFinite(rate.value) ? display(rate)+' · '+rate.label : '');
    const change = changes.get(card.id), changeNode = element('summary-metric-change');
    changeNode.dataset.tone = change?.tone || 'neutral';
    showText(changeNode,change ? `${signed(change.delta,change.unit)} к периоду «${previousHeading}»` : '');
    const rows = card.rows.map(row=>detailRow(row.label,display(row)));
    if (card.id==='buyout' && card.source!=='reports' && Number.isFinite(reportedSales?.value)) {
      rows.push(detailRow('Продажи после возвратов по финотчётам',display(reportedSales)));
    }
    if (change) rows.push(detailRow('В периоде сравнения',display(change.previous)));
    element('summary-metric-rows').innerHTML = rows.join('');
    const financeBasis = card.id==='buyout' && Number.isFinite(reportedSales?.value) ?
      financialHeading+'.' : '';
    showText(element('summary-metric-note'),[card.detailNote,card.note,financeBasis,rate.note].filter(Boolean).join(' '));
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

  function paintToday(orders,finance) {
    const today = window.today(), time = element('summary-today-date');
    time.dateTime = today;
    time.textContent = dateLabel(today);
    const facts = todayColumns.map(([key,unit])=>({...orders?.totals?.[key],unit}));
    const financialFacts = finance?.available ? summaryMetricCards(finance).filter(card=>
      (card.id==='cost' || card.id==='profit') && Number.isFinite(card.value)) : [];
    const header = dailyReport.querySelector('thead tr');
    header.querySelectorAll('[data-today-finance]').forEach(cell=>cell.remove());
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
    const partial = [...facts,...financialFacts].some(fact=>fact.partial || !Number.isFinite(fact.value));
    const source = financialFacts.length ? 'Финансы по операциям за сегодня.' : '';
    const note = ordersAvailable ? '' : financialFacts.length ? 'Заказы за сегодня пока недоступны.' : 'Данные за сегодня пока недоступны.';
    showText(dayNote,[source,note,partial && (ordersAvailable || financialFacts.length) ? '* По доступным данным.' : ''].filter(Boolean).join(' '));
  }

  historyLoad.onclick = ()=>{
    if (historyScope) window.refreshSummaryOrderHistory?.({...historyScope,force:true});
    render();
  };

  function paint({finance,orders,todayOrders,todayFinance,scope,financeNote='',prior,readMonths:monthReader,orderHistory='',
    historyScope:orderRequest,ordersLoading=false,fullMonth='',financeBasis,taxPaid=null,archive}) {
    const dates = selectedDates();
    const dateMode = Boolean(dates);
    element('summary-comparison-filter').hidden = dateMode;
    dailyReport.hidden = false;
    periodButton.textContent = dates ? periodLabel(dates) : 'По датам';
    periodButton.title = range?.days===90 ? 'Последние 90 дней' : '';
    periodButton.classList.toggle('summary-period-active',dateMode);
    heading = dates ? periodLabel(dates) : calendarLabel(scope);
    const datedFinance = financeBasis?.dated===true && !financeBasis.mixed;
    financialHeading = (financeBasis?.mixed ? 'Финотчёты и датированные операции за ' :
      datedFinance ? 'Датированные финансовые операции за ' : 'Финотчёты за ')+
      (financeBasis ? periodLabel(financeBasis) : calendarLabel(scope));
    showText(financePeriodNode,dates && financeBasis ? 'Заказы и выкуп за '+heading+' · '+financialHeading : '');
    schemeContext.hidden = scope.scheme==='ALL' || !finance.schemeUnknown;
    financeContext.hidden = financePeriodNode.hidden && schemeContext.hidden;
    previousHeading = prior ? calendarLabel(prior.scope) : '';
    cards = scopeCards({finance,orders,financeNote,taxPaid,archive},datedFinance);
    reportedSales = reportSalesFacts(finance).units;
    const priorCards = prior ? scopeCards(prior) : [];
    changes = new Map(cards.map(card=>[card.id,card.source ? null : cardChange(card,priorCards.find(other=>other.id===card.id))]));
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
      cardsHost.innerHTML = '<div class="summary-kpi-grid">'+cards.map(card=>
        '<button type="button" class="summary-kpi-card'+(activityIds.has(card.id)?' summary-kpi-card--lead':'')+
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
      button.querySelector('strong').textContent = display(card);
      const ratio = card.scopeRate ?? card.rate;
      const rate = Number.isFinite(ratio.value) ? display(ratio) : '';
      const quantity = card.quantity ?? (activityIds.has(card.id) && card.unit==='rub' && card.headline.unit==='qty' ? card.headline : null);
      const meta = [Number.isFinite(quantity?.value) ? display(quantity) : '',rate].filter(Boolean).join(' · ');
      const metaNode = button.querySelector('.summary-kpi-meta');
      showText(metaNode,meta);
      metaNode.title = rate ? [ratio.label,ratio.note].filter(Boolean).join('. ') : '';
      const status = button.querySelector('.summary-kpi-status');
      status.dataset.evidence = !Number.isFinite(card.value) ? 'missing' : card.partial ? 'partial' : 'source';
      showText(status,card.status);
      const change = changes.get(card.id), changeNode = button.querySelector('.summary-kpi-change');
      changeNode.dataset.tone = change?.tone || 'neutral';
      changeNode.title = previousHeading ? (activityIds.has(card.id) ? 'Изменение количества' : 'Изменение суммы')+
        ' к периоду «'+previousHeading+'»' : '';
      showText(changeNode,Number.isFinite(change?.relative) ? signed(change.relative,'rate')+
        (activityIds.has(card.id) ? ' · шт.' : '') : '');
    }
    const rangeNotice = cardsHost.querySelector('.summary-range-notice');
    rangeNotice.hidden = !notice && !monthShortcut;
    rangeNotice.querySelector('p').textContent = notice;
    rangeNotice.querySelector('button').hidden = !monthShortcut;
    const footnote = cardsHost.querySelector('.summary-kpi-note');
    footnote.hidden = !(Number.isFinite(reportedSales.value) && reportedSales.partial) &&
      !cards.some(card=>[card,card.rate,card.scopeRate,card.headline,card.quantity].some(fact=>fact?.partial && Number.isFinite(fact.value)));
    footnote.textContent = '* Показатель предварительный или рассчитан по доступной части данных.'+
      (cards.some(card=>card.scopeRate?.unavailable) ? ' Если для доли недоступна сумма в рублях, показано 0,0%.' : '');
    if (metricDialog.open) {
      const card = cards.find(item=>item.id===activeMetric);
      if (card) paintMetric(card);
    }
    paintToday(todayOrders,todayFinance);
  }

  return {get range() {return selectedDates();},paint};
}
