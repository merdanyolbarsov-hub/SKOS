import {firstSummaryDate,summaryDateRange,presetSummaryDates,summaryMetricCards,summaryOrderDays}
  from './summary-period-data.mjs?v=20261218-summary-redesign';
import {cents,percent,rubles} from './summary-chart-data.mjs?v=20261218-ledger-audit';

const exact = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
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
const dailyColumns = {
  orders:[['orders','Заказов','number'],['ordered','Товаров, шт.','number'],
    ['buyer','По цене покупателя','rub'],['net','Чистый выкуп, шт.','number']],
  sales:[['net','Продано после возвратов, шт.','number'],['netBuyer','Чистый выкуп по цене покупателя','rub']]
};

function amount(value,unit,abbreviated=false) {
  if (!Number.isFinite(value)) return '—';
  if (unit==='rub' && abbreviated && Math.abs(value)>=1000000) return exact.format(value/1000000)+' млн ₽';
  if (unit==='rub' && abbreviated && Math.abs(value)>=100000) return exact.format(value/1000)+' тыс. ₽';
  return exact.format(value)+({rub:' ₽',qty:' шт.',rate:'%'}[unit] || '');
}

const display = (item,abbreviated=false)=>amount(item.value,item.unit,abbreviated)+
  (item.partial && Number.isFinite(item.value) ? '*' : '');
const signed = (value,unit)=>(value>0 ? '+' : '')+amount(value,unit);
const detailRow = (label,value)=>'<tr><th scope="row">'+escape(label)+'</th><td class="num">'+escape(value)+'</td></tr>';
const withUnit = (fact,unit)=>display({...fact,unit});

function cardTone({id,value}) {
  if (expenseIds.has(id)) return 'expense';
  if (id==='profit' || id==='payout') return value>0 ? 'gain' : value<0 ? 'loss' : 'neutral';
  return 'neutral';
}

function cardChange(card,prior) {
  const current = card.headline, previous = prior?.headline;
  if (!previous || current.unit!==previous.unit || current.partial || previous.partial ||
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
  const render = ()=>window.renderDashTab();
  const periodButton = element('summary-period-button');
  const periodDialog = element('summary-period-dialog');
  const form = periodDialog.querySelector('form');
  const from = form.elements.from;
  const through = form.elements.through;
  const error = form.querySelector('[role="alert"]');
  const cardsHost = element('summary-kpis');
  const metricDialog = element('summary-metric-dialog');
  const metricDays = metricDialog.querySelector('.summary-metric-daily');
  const metricMonths = metricDialog.querySelector('.summary-metric-period-breakdown');
  const moreDays = element('summary-metric-more');
  const dailyReport = element('summary-range-report');
  const dailyBody = element('summary-range-days');
  const dayNote = element('summary-range-day-note');
  const dailyModes = [...dailyReport.querySelectorAll('[data-summary-daily]')];
  const pager = element('summary-range-pager');
  const [previous,next] = pager.querySelectorAll('button');
  const count = pager.querySelector('output');
  const pageSize = 14;
  const detailPageSize = 7;
  let range = summaryDateRange(window.loadViewFilter(key,null),window.today());
  let cards = [], days = [], heading = '', previousHeading = '', changes = new Map();
  let offset = 0, dailyScope = '', activeMetric = '', activeMode = 'orders', detailDayLimit = detailPageSize;
  let monthlyCards, readMonths;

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
    const draft = range || presetSummaryDates(filter('f-yr'),filter('f-mo'),today);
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
  form.querySelector('[data-reset]').onclick = ()=>{
    periodDialog.close();
    if (range) writeRange(null);
  };
  periodDialog.addEventListener('close',()=>{
    if (!periodDialog.open && document.activeElement===document.body) periodButton.focus();
  });

  function paintMetricDays(id) {
    const buyout = id==='buyout';
    metricDays.hidden = !activityIds.has(id) || !days.length;
    if (metricDays.hidden) return;
    element('summary-metric-days-title').textContent = buyout ? 'Продано по датам заказов' : 'Заказы по дням';
    element('summary-metric-days').innerHTML = days.slice(0,detailDayLimit).map(row=>{
      const parts = buyout ? [withUnit(row.net,'qty'),withUnit(row.netBuyer,'rub')] :
        [withUnit(row.ordered,'qty'),withUnit(row.buyer,'rub')];
      return detailRow(dateLabel(row.date),parts.join(' · '));
    }).join('');
    moreDays.hidden = detailDayLimit>=days.length;
  }

  function paintMetricMonths(id) {
    metricMonths.hidden = true;
    if (activityIds.has(id) || !readMonths) return;
    monthlyCards ??= [...readMonths()].reverse().map(row=>({label:calendarLabel(row),cards:summaryMetricCards(row.finance)}));
    const rows = monthlyCards.map(row=>({label:row.label,card:row.cards.find(card=>card.id===id)}));
    if (rows.length<2 || !rows.some(row=>Number.isFinite(row.card.value))) return;
    metricMonths.hidden = false;
    element('summary-metric-months').innerHTML = rows.map(({label,card})=>detailRow(label,
      [display(card),Number.isFinite(card.rate.value) ? display(card.rate) : ''].filter(Boolean).join(' · '))).join('');
  }

  function paintMetric(card) {
    metricDialog.dataset.tone = cardTone(card);
    element('summary-metric-title').textContent = card.label;
    element('summary-metric-period').textContent = heading;
    element('summary-metric-value').textContent = display(card.headline);
    showText(element('summary-metric-caption'),card.headlineCaption);
    showText(element('summary-metric-rate'),Number.isFinite(card.rate.value) ? display(card.rate)+' · '+card.rate.label : '');
    const change = changes.get(card.id), changeNode = element('summary-metric-change');
    changeNode.dataset.tone = change?.tone || 'neutral';
    showText(changeNode,change ? `${signed(change.delta,change.unit)} к периоду «${previousHeading}»` : '');
    const rows = card.rows.map(row=>detailRow(row.label,display(row)));
    if (change) rows.push(detailRow('В периоде сравнения',display(change.previous)));
    element('summary-metric-rows').innerHTML = rows.join('');
    showText(element('summary-metric-note'),[card.detailNote,card.note].filter(Boolean).join(' '));
    paintMetricDays(card.id);
    paintMetricMonths(card.id);
  }

  moreDays.onclick = ()=>{detailDayLimit += detailPageSize;paintMetricDays(activeMetric);};
  cardsHost.addEventListener('click',event=>{
    const target = event.target.closest('button[data-summary-metric]');
    const card = cards.find(item=>item.id===target?.dataset.summaryMetric);
    if (!card) return;
    activeMetric = card.id;
    detailDayLimit = detailPageSize;
    paintMetric(card);
    metricDialog.showModal();
  });
  metricDialog.addEventListener('close',()=>{
    if (metricDialog.open) return;
    if (document.activeElement===document.body) cardsHost.querySelector('[data-summary-metric="'+activeMetric+'"]')?.focus();
    activeMetric = '';
  });

  function paintDays() {
    const end = Math.min(offset+pageSize,days.length);
    const columns = dailyColumns[activeMode];
    element('summary-range-title').textContent = activeMode==='sales' ? 'Продажи по дням' : 'Заказы по дням';
    element('summary-range-head').innerHTML = '<tr><th scope="col">Дата</th>'+columns.map(([,label])=>
      '<th scope="col" class="num">'+label+'</th>').join('')+'</tr>';
    dailyBody.innerHTML = days.slice(offset,end).map(row=>'<tr><th scope="row">'+dateLabel(row.date)+
      '</th>'+columns.map(([field,,unit])=>'<td class="num">'+withUnit(row[field],unit)+'</td>').join('')+'</tr>').join('') ||
      '<tr><td colspan="'+(columns.length+1)+'">В загруженной истории нет строк за этот период.</td></tr>';
    pager.hidden = days.length<=pageSize;
    count.textContent = days.length ? (offset+1)+'–'+end+' из '+days.length : '';
    previous.disabled = offset===0;
    next.disabled = end>=days.length;
    const partial = days.some(row=>columns.some(([field])=>row[field]?.partial));
    showText(dayNote,[activeMode==='sales' ? 'Выкуп сгруппирован по дате заказа.' : '',
      partial ? '* Показана доступная часть данных.' : ''].filter(Boolean).join(' '));
  }

  for (const button of dailyModes) button.onclick = ()=>{
    activeMode = button.dataset.summaryDaily;
    for (const mode of dailyModes) mode.setAttribute('aria-pressed',String(mode===button));
    offset = 0;
    paintDays();
  };
  previous.onclick = ()=>{offset = Math.max(0,offset-pageSize);paintDays();};
  next.onclick = ()=>{if (offset+pageSize<days.length) offset += pageSize;paintDays();};

  function paint({finance,orders,scope,financeNote='',prior,readMonths:monthReader}) {
    const dateMode = Boolean(range);
    element('summary-comparison-filter').hidden = dateMode;
    dailyReport.hidden = false;
    periodButton.textContent = range ? periodLabel(range) : 'По датам';
    periodButton.classList.toggle('summary-period-active',dateMode);
    const {year,month,org,market,scheme} = scope;
    heading = range ? periodLabel(range) : calendarLabel(scope);
    previousHeading = prior ? calendarLabel(prior.scope) : '';
    cards = summaryMetricCards(finance,orders,financeNote);
    const priorCards = prior ? summaryMetricCards(prior.finance,prior.orders) : [];
    changes = new Map(cards.map(card=>[card.id,cardChange(card,priorCards.find(other=>other.id===card.id))]));
    readMonths = monthReader;
    monthlyCards = null;
    days = summaryOrderDays(orders);
    const note = range && orders?.from>range.from ?
      'История заказов доступна с '+dateLabel(orders.from)+'.' : '';
    const notice = [financeNote,note].filter(Boolean).join(' ');
    if (!cardsHost.firstElementChild) {
      cardsHost.innerHTML = '<div class="summary-kpi-grid">'+cards.map(card=>
        '<button type="button" class="summary-kpi-card'+(activityIds.has(card.id)?' summary-kpi-card--lead':'')+
        '" aria-haspopup="dialog" data-summary-metric="'+card.id+'"><span class="summary-kpi-label">'+card.label+
        '</span><strong class="summary-kpi-value"></strong><small class="summary-kpi-meta"></small>'+
        '<small class="summary-kpi-change" hidden></small></button>').join('')+
        '</div><p class="summary-range-notice" hidden></p><p class="summary-kpi-note" hidden></p>';
    }
    for (const card of cards) {
      const button = cardsHost.querySelector('[data-summary-metric="'+card.id+'"]');
      button.dataset.tone = cardTone(card);
      button.querySelector('strong').textContent = display(card,true);
      const rate = Number.isFinite(card.rate.value) ? display(card.rate) : '';
      const meta = activityIds.has(card.id) ? [card.unit==='rub' && Number.isFinite(card.headline.value) ? display(card.headline) : '',rate]
        .filter(Boolean).join(' · ') : rate ? rate+(card.id==='profit' ? ' маржа' : '') : '';
      showText(button.querySelector('.summary-kpi-meta'),meta);
      const change = changes.get(card.id), changeNode = button.querySelector('.summary-kpi-change');
      changeNode.dataset.tone = change?.tone || 'neutral';
      changeNode.title = previousHeading ? 'Изменение к периоду «'+previousHeading+'»' : '';
      showText(changeNode,Number.isFinite(change?.relative) ? signed(change.relative,'rate') : '');
    }
    const rangeNotice = cardsHost.querySelector('.summary-range-notice');
    rangeNotice.hidden = !notice;
    rangeNotice.textContent = notice;
    const footnote = cardsHost.querySelector('.summary-kpi-note');
    footnote.hidden = !cards.some(card=>[card,card.rate,card.headline].some(fact=>fact.partial && Number.isFinite(fact.value)));
    footnote.textContent = '* Показатель предварительный или рассчитан по доступной части данных.';
    if (metricDialog.open) {
      const card = cards.find(item=>item.id===activeMetric);
      if (card) paintMetric(card);
    }
    const view = JSON.stringify([range?.from,range?.through,year,month,org,market,scheme]);
    if (view!==dailyScope) offset = 0;
    dailyScope = view;
    if (offset>=days.length) offset = Math.max(0,Math.floor((days.length-1)/pageSize)*pageSize);
    paintDays();
  }

  return {get range() {return range;},paint};
}
