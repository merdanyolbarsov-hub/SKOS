import {firstSummaryDate,summaryDateRange,presetSummaryDates,summaryMetricCards,summaryOrderDays}
  from './summary-period-data.mjs?v=20261218-summary-period';

const exact = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const date = new Intl.DateTimeFormat('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'});
const dateLabel = value=>date.format(new Date(value+'T00:00:00Z'));
const periodLabel = ({from,through})=>from===through ? dateLabel(from) : dateLabel(from)+' – '+dateLabel(through);
const escape = value=>String(value ?? '').replace(/[&<>"']/g,character=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[character]);

function amount(value,unit,abbreviated=false) {
  if (!Number.isFinite(value)) return '—';
  if (unit==='rub' && abbreviated && Math.abs(value)>=1000000) return exact.format(value/1000000)+' млн ₽';
  if (unit==='rub' && abbreviated && Math.abs(value)>=100000) return exact.format(value/1000)+' тыс. ₽';
  return exact.format(value)+({rub:' ₽',qty:' шт.',rate:'%'}[unit] || '');
}

const display = (item,abbreviated=false)=>amount(item.value,item.unit,abbreviated)+
  (item.partial && Number.isFinite(item.value) ? '*' : '');

export function createSummaryPeriodView() {
  const key = 'summary-date-range';
  const filter = id=>document.getElementById(id).value || 'ALL';
  const render = ()=>window.renderDashTab();
  const periodButton = document.getElementById('summary-period-button');
  const periodDialog = document.getElementById('summary-period-dialog');
  const form = periodDialog.querySelector('form');
  const from = form.elements.from;
  const through = form.elements.through;
  const error = form.querySelector('[role="alert"]');
  const cardsHost = document.getElementById('summary-kpis');
  const metricDialog = document.getElementById('summary-metric-dialog');
  const dailyReport = document.getElementById('summary-range-report');
  const dailyBody = document.getElementById('summary-range-days');
  const dayNote = document.getElementById('summary-range-day-note');
  const pager = document.getElementById('summary-range-pager');
  const [previous,next] = pager.querySelectorAll('button');
  const count = pager.querySelector('output');
  const pageSize = 14;
  let range = summaryDateRange(window.loadViewFilter(key,null),window.today());
  let cards = [], days = [], heading = '', offset = 0, dailyScope = '', activeMetric = '';

  const writeRange = (value,update=true)=>{
    range = value;
    window.saveViewFilter(key,range);
    error.hidden = true;
    if (update) render();
  };
  for (const id of ['f-yr','f-mo']) {
    // Clear the range before the existing change handlers render the calendar preset.
    document.getElementById(id).addEventListener('change',()=>{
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
  periodDialog.addEventListener('close',()=>periodButton.focus());

  function paintMetric(card) {
    document.getElementById('summary-metric-title').textContent = card.label;
    document.getElementById('summary-metric-period').textContent = heading;
    document.getElementById('summary-metric-value').textContent = display(card);
    document.getElementById('summary-metric-rows').innerHTML = card.rows.map(row=>
      '<tr><th scope="row">'+escape(row.label)+'</th><td class="num">'+escape(display(row))+'</td></tr>').join('');
    document.getElementById('summary-metric-note').textContent = card.note;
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
    cardsHost.querySelector('[data-summary-metric="'+activeMetric+'"]')?.focus();
    activeMetric = '';
  });

  function paintDays() {
    const end = Math.min(offset+pageSize,days.length);
    const cell = (fact,unit='number')=>'<td class="num">'+display({...fact,unit})+'</td>';
    dailyBody.innerHTML = days.slice(offset,end).map(row=>'<tr><th scope="row">'+dateLabel(row.date)+
      '</th>'+cell(row.orders)+cell(row.ordered)+cell(row.buyer,'rub')+cell(row.net)+'</tr>').join('') ||
      '<tr><td colspan="5">В загруженной истории нет строк за этот период.</td></tr>';
    pager.hidden = days.length<=pageSize;
    count.textContent = days.length ? (offset+1)+'–'+end+' из '+days.length : '';
    previous.disabled = offset===0;
    next.disabled = end>=days.length;
    const partial = days.some(row=>[row.orders,row.ordered,row.buyer,row.net].some(fact=>fact.partial));
    dayNote.hidden = !partial;
    dayNote.textContent = '* Показана доступная часть данных по заказам, ценам или выкупу.';
  }

  previous.onclick = ()=>{offset = Math.max(0,offset-pageSize);paintDays();};
  next.onclick = ()=>{if (offset+pageSize<days.length) offset += pageSize;paintDays();};

  function paint({finance,orders,scope,financeNote=''}) {
    const dateMode = Boolean(range);
    document.getElementById('summary-calendar-view').hidden = dateMode;
    document.getElementById('summary-comparison-filter').hidden = dateMode;
    dailyReport.hidden = false;
    periodButton.textContent = range ? periodLabel(range) : 'По датам';
    periodButton.classList.toggle('summary-period-active',dateMode);
    const {year,month,org,market,scheme} = scope;
    heading = range ? periodLabel(range) : month!=='ALL' && year!=='ALL' ?
      new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'})
        .format(new Date(year+'-'+month+'-01T00:00:00Z')) : year==='ALL' ? 'Все годы' : year+' год';
    cards = summaryMetricCards(finance,orders,financeNote);
    const note = range && orders?.from>range.from ?
      'История заказов доступна с '+dateLabel(orders.from)+'.' : '';
    const notice = [financeNote,note].filter(Boolean).join(' ');
    if (!cardsHost.firstElementChild) {
      cardsHost.innerHTML = '<div class="summary-kpi-grid">'+cards.map((card,index)=>
        '<button type="button" class="summary-kpi-card'+(index<3?' summary-kpi-card--lead':'')+
        '" aria-haspopup="dialog" data-summary-metric="'+card.id+'"><span class="summary-kpi-label">'+card.label+
        '</span><strong class="summary-kpi-value"></strong><small class="summary-kpi-meta"></small></button>').join('')+
        '</div><p class="summary-range-notice" hidden></p><p class="summary-kpi-note" hidden></p>';
    }
    for (const card of cards) {
      const button = cardsHost.querySelector('[data-summary-metric="'+card.id+'"]');
      button.querySelector('strong').textContent = display(card,true);
      button.querySelector('small').textContent = card.meta;
    }
    const rangeNotice = cardsHost.querySelector('.summary-range-notice');
    rangeNotice.hidden = !notice;
    rangeNotice.textContent = notice;
    const footnote = cardsHost.querySelector('.summary-kpi-note');
    footnote.hidden = !cards.some(card=>card.partial && card.value!=null || card.meta.includes('*'));
    footnote.textContent = '* Показатель предварительный или рассчитан по доступной части данных.';
    if (metricDialog.open) {
      const card = cards.find(item=>item.id===activeMetric);
      if (card) paintMetric(card);
    }
    const view = JSON.stringify([range?.from,range?.through,year,month,org,market,scheme]);
    if (view!==dailyScope) offset = 0;
    dailyScope = view;
    days = summaryOrderDays(orders);
    if (offset>=days.length) offset = Math.max(0,Math.floor((days.length-1)/pageSize)*pageSize);
    paintDays();
  }

  return {get range() {return range;},paint};
}
