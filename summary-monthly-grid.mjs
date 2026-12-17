const monthNames = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const money = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',minimumFractionDigits:0,maximumFractionDigits:2});
const percentage = new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1});
const signedPercentage = new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1,signDisplay:'exceptZero'});
const quantity = new Intl.NumberFormat('ru-RU');
const known = Number.isFinite;
const amount = value=>known(value) ? money.format(value).replace(/^-/,'−') : 'Нет данных';
const rate = (value,signed = false)=>(signed ? signedPercentage : percentage).format(value/100).replace(/^-/,'−');
const share = (value,revenue)=>known(value) && known(revenue) && revenue>0 ? value/revenue*100 : null;
const monthKey = index=>String(index+1).padStart(2,'0');
const tone = value=>!known(value) || value===0 ? '' : ` data-tone="${value<0 ? 'loss' : 'profit'}"`;
const reportNote = row=>[row?.partial ? 'По доступным финансовым отчётам.' : '',
  row?.allocationEstimated ? 'Расходы юрлица распределены по доступным отчётам.' : '',
  row?.costIncomplete && known(row.cost) ? 'Себестоимость позиций без цены учтена по 0 ₽.' : ''].filter(Boolean).join(' ');

function buyoutDisplay(buyout) {
  const {value,partial,eligibleUnits,netUnits} = buyout ?? {};
  const available = known(value);
  const hasCohort = Number.isSafeInteger(eligibleUnits) && eligibleUnits>0 && Number.isSafeInteger(netUnits);
  const title = hasCohort ? `Выкуплено ${quantity.format(netUnits)} из ${quantity.format(eligibleUnits)} шт. с подтверждённым итогом.` :
    'Из расчёта исключены открытые заказы и отмены до отгрузки.';
  return {text:available ? rate(value) : 'Нет данных',available,title,
    coverage:available && partial ? (hasCohort ? `Подтверждено ${quantity.format(eligibleUnits)} шт.` : 'По доступным данным') : ''};
}

function costWithCharges(row) {
  const values = [row.cost,row.tax,row.operatingExpenses];
  return values.every(known) ? values.reduce((sum,value)=>sum+Math.round(value*100),0)/100 : null;
}

function composition(revenue,expenses,cost,profit) {
  const components = [expenses,cost,profit];
  const balanced = known(revenue) && revenue>0 && components.every(known) && expenses>=0 && cost>=0 &&
    Math.abs(components.reduce((sum,value)=>sum+value,0)-revenue)<.011;
  const loss = known(profit) && profit<0;
  const widths = balanced ? [expenses,cost,Math.max(0,profit)].map(value=>value/Math.max(revenue,expenses+cost)*100) : [];
  return `<span class="summary-monthly-stack" aria-hidden="true"${loss ? ' data-loss' : ''}>${widths.map((width,index)=>
    `<i data-segment="${index}" style="flex-basis:${width}%"></i>`).join('')}</span>`;
}

function monthCard(name,key,row,selected,buyout) {
  const {netRevenue:revenue,marketplaceExpenses:expenses,netProfit:profit,netMargin:margin} = row;
  const cost = costWithCharges(row);
  const hasReport = row.available || [revenue,expenses,cost,profit,margin].some(known);
  const loss = known(profit) && profit<0;
  const outcome = loss ? 'Чистый убыток' : 'Чистая прибыль';
  const metrics = [
    ['Выручка',revenue,share(revenue,revenue)],
    ['Расходы МП',expenses,share(expenses,revenue)],
    ['С/с + Налог',cost,share(cost,revenue),row.taxReserveMonths>0 ? ' title="Налог учтён с резервом 6 %"' : '']
  ];
  const note = reportNote(row);
  const orders = buyoutDisplay(buyout);
  const buyoutRow = `<span class="summary-monthly-metric summary-monthly-buyout" title="${orders.title}"><span>Выкуп заказов</span>
    <b data-month-metric="buyout"${orders.available ? '' : ' class="is-unknown"'}>${orders.text}</b>
    ${orders.coverage ? `<small>${orders.coverage}</small>` : ''}</span>`;
  const heading = `<span class="summary-monthly-cell-head"><b>${name}</b>${known(margin) ?
    `<span class="summary-monthly-margin"${tone(margin)} aria-label="Чистая маржа ${rate(margin,true)}">${rate(margin,true)}</span>` : ''}</span>`;
  return `<button class="summary-monthly-cell${hasReport ? '' : ' is-empty'}" type="button" data-month="${key}" aria-pressed="${selected}"
    ${loss ? 'data-loss' : ''}${note ? ` title="${note}" aria-description="${note}"` : ''}>
    ${heading}${hasReport ? `<span class="summary-monthly-outcome${known(profit) ? '' : ' is-unknown'}"${tone(profit)}>
      <strong>${amount(profit)}</strong><span>${outcome}</span></span>
    <span class="summary-monthly-metrics">${metrics.map(([label,value,portion,title=''])=>`<span class="summary-monthly-metric"${title}><span>${label}</span>
      <span class="summary-monthly-metric-values"><b${known(value) ? '' : ' class="is-unknown"'}>${amount(value)}</b>${known(portion) ? `<small>· ${rate(portion)}</small>` : ''}</span></span>`).join('')}${buyoutRow}</span>
    ${composition(revenue,expenses,cost,profit)}` : `<span class="summary-monthly-missing">Нет отчёта</span>${buyoutRow}`}</button>`;
}

function annualCard(year,annual,annualBuyout) {
  const heading = year==='ALL' ? 'Итого за все годы' : /^\d{4}$/.test(year) ? `Итого за ${year} год` : 'Итого за год';
  const {netRevenue:revenue,netProfit:profit,netMargin:margin} = annual ?? {};
  const buyout = buyoutDisplay(annualBuyout);
  const note = reportNote(annual);
  return `<section class="summary-monthly-year" aria-label="${heading}"${note ? ` title="${note}" aria-description="${note}"` : ''}${known(profit) && profit<0 ? ' data-loss' : ''}>
    <div class="summary-monthly-year-head"><h4>${heading}</h4><span class="summary-monthly-year-margin">Маржа
      <strong class="summary-monthly-margin" data-year-metric="margin"${tone(margin)}>${known(margin) ? rate(margin,true) : 'Нет данных'}</strong></span></div>
    <dl class="summary-monthly-year-values">
      <div><dt>Выручка</dt><dd><strong data-year-metric="revenue"${known(revenue) ? '' : ' class="is-unknown"'}>${amount(revenue)}</strong></dd></div>
      <div><dt>Чистая прибыль</dt><dd><strong data-year-metric="profit"${tone(profit)}${known(profit) ? '' : ' class="is-unknown"'}>${amount(profit)}</strong></dd></div>
      <div class="summary-monthly-year-buyout" title="${buyout.title}"><dt>Выкуп заказов</dt><dd><strong data-year-metric="buyout"${buyout.available ? '' : ' class="is-unknown"'}>${buyout.text}</strong>
        ${buyout.coverage ? `<small class="summary-monthly-year-data-note">${buyout.coverage}</small>` : ''}</dd></div>
    </dl></section>`;
}

export function renderMonthlyGrid(container,{periods=[],annual,annualBuyout,monthlyBuyout,year,selectedMonth='ALL',onMonthChange}={}) {
  if (!container) return;
  const active = document.activeElement;
  const restore = container.contains(active) ? active.dataset.month : null;
  const rows = new Map(periods.map((row,index)=>{
    const key = String(row?.month ?? row?.period?.split('-').at(-1) ?? '').padStart(2,'0');
    return [/^(0[1-9]|1[0-2])$/.test(key) ? key : monthKey(index),row];
  }));
  const panel = document.createElement('div');
  panel.className = 'summary-monthly-overview';
  panel.innerHTML = `<header class="summary-monthly-heading"><h3>Помесячная аналитика (₽ и %)</h3>
    ${annualCard(year,annual,annualBuyout)}</header>
    <div class="summary-monthly-cards" role="group" aria-label="Выбор месяца">${monthNames.map((name,index)=>{
      const key = monthKey(index);
      return monthCard(name,key,rows.get(key) ?? {},selectedMonth===key,monthlyBuyout?.[index]);
    }).join('')}</div>`;
  panel.querySelector('.summary-monthly-cards').addEventListener('click',event=>{
    const button = event.target.closest('button[data-month]');
    if (button) onMonthChange?.(button.dataset.month===selectedMonth ? 'ALL' : button.dataset.month);
  });
  container.replaceChildren(panel);
  if (restore) panel.querySelector(`button[data-month="${restore}"]`)?.focus({preventScroll:true});
}
