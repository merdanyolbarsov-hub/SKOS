import {cents,percent,rubles} from './summary-chart-data.mjs?v=20261218-ledger-audit';
import {buildOrderMovement} from './summary-reconciliation-data.mjs?v=20261218-funnel-labels';

const monthNames = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const money = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',minimumFractionDigits:0,maximumFractionDigits:2});
const percentage = new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1});
const signedPercentage = new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1,signDisplay:'exceptZero'});
const quantity = new Intl.NumberFormat('ru-RU');
const known = Number.isFinite;
const amount = value=>known(value) ? money.format(value).replace(/^-/,'−') : 'Нет данных';
const rate = (value,signed = false)=>(signed ? signedPercentage : percentage).format(value/100).replace(/^-/,'−');
const monthKey = index=>String(index+1).padStart(2,'0');
const tone = value=>!known(value) || value===0 ? '' : ` data-tone="${value<0 ? 'loss' : 'profit'}"`;
const reportNote = row=>[row?.partial ? 'По доступным финансовым отчётам.' : '',
  row?.allocationEstimated ? 'Расходы юрлица распределены по доступным отчётам.' : '',
  row?.costIncomplete && known(row.cost) ? 'Себестоимость позиций без цены учтена по 0 ₽.' : ''].filter(Boolean).join(' ');

function formatBuyout(buyout) {
  const {value,eligibleUnits,netUnits,partial} = buyout ?? {};
  const available = known(value);
  const hasCount = available && Number.isSafeInteger(netUnits) && netUnits>=0;
  const units = hasCount ? `${quantity.format(netUnits)} шт.` : '';
  const title = hasCount && Number.isSafeInteger(eligibleUnits) && eligibleUnits>=netUnits && eligibleUnits>0 ?
    `Выкуплено ${quantity.format(netUnits)} из ${quantity.format(eligibleUnits)} шт. с подтверждённым итогом.` :
    available ? 'Из расчёта исключены открытые заказы и отмены до отгрузки.' : 'Недостаточно подтверждённых данных об исходах заказов.';
  return {available,units,title,text:available ? rate(value) : 'Нет данных',partial:available && partial};
}

function costWithCharges(row) {
  const values = [row.cost,row.tax,row.operatingExpenses];
  return values.every(known) ? rubles(values.reduce((sum,value)=>sum+cents(value),0)) : null;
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

function metricValue(id,text,missing = false) {
  return `<b data-month-metric="${id}"${missing ? ' class="is-unknown"' : ''}>${text}</b>`;
}

function metricRow(id,label,values,{title='',className=''} = {}) {
  return `<span class="summary-monthly-metric${className ? ` ${className}` : ''}" data-month-row="${id}"${title ? ` title="${title}"` : ''}>
    <span class="summary-monthly-metric-label" title="${label}${title ? `. ${title}` : ''}">${label}</span><span class="summary-monthly-metric-values">${values.join(' ')}</span></span>`;
}

function moneyRow(id,label,value,revenue,options) {
  const share = value===0 ? 0 : percent(value,revenue);
  const values = [metricValue(id,amount(value),!known(value))];
  if (known(share)) values.push(`<small>· ${rate(share)}</small>`);
  return metricRow(id,label,values,options);
}

function metricSection(title,rows) {
  return `<span class="summary-monthly-section"><span class="summary-monthly-section-title">${title}</span>${rows.join('')}</span>`;
}

const orderUnits = value=>`${quantity.format(value)} шт.`;
const ordersBasis = 'По дате заказа или отправления, в ценах покупателя.';
const partialHint = limited=>limited ? ' Показана подтверждённая часть данных о заказах.' : '';
const limitedOrderData = (...facts)=>facts.some(fact=>fact.partial && known(fact.value));

function orderValues(id,money,units,quantityMetric = '') {
  if (!known(money) && !units) return [metricValue(id,'—',true)];
  return [metricValue(id,known(money) ? amount(money) : '— ₽',!known(money)),
    `<small${quantityMetric ? ` data-month-metric="${quantityMetric}"` : ''}>· ${units || '— шт.'}</small>`];
}

function orderSection({facts,buyout:buyoutRate} = {}) {
  const {ordered,cancelled,redeemed} = buildOrderMovement(facts);
  const buyout = formatBuyout(buyoutRate);
  const cohort = buyoutRate && facts?.observedBuyoutRate;
  const matchingMoney = buyout.available && buyout.partial && cohort && cohort.netUnits===buyoutRate.netUnits &&
    cohort.eligibleUnits===buyoutRate.eligibleUnits && cohort.netBuyerRub;
  const mismatchedNet = redeemed.qty.partial || (buyout.units && buyoutRate.netUnits!==redeemed.qty.value);
  const netMoney = matchingMoney || (mismatchedNet ? {value:null,partial:true} : redeemed.money);
  const netUnits = buyout.units || (known(redeemed.qty.value) ? orderUnits(redeemed.qty.value) : '');
  const units = fact=>known(fact.value) ? orderUnits(fact.value) : '';
  const returned = known(cancelled.money.value) ? Math.abs(cancelled.money.value) : null;
  const buyoutPercent = metricValue('buyout',buyout.available ? buyout.text : '—',!buyout.available);
  const buyoutValues = known(netMoney.value) || netUnits ? [
    ...orderValues('buyout-amount',netMoney.value,netUnits,'buyout-units'),
    `<small class="summary-monthly-buyout-rate">(${buyoutPercent})</small>`
  ] : [buyoutPercent];
  return metricSection('Воронка заказов',[
    metricRow('ordered','Заказано',orderValues('ordered',ordered.money.value,units(ordered.qty)),
      {title:ordersBasis+partialHint(limitedOrderData(ordered.qty,ordered.money))}),
    metricRow('cancelled','Возвраты и отмены',orderValues('cancelled',returned,units(cancelled.qty)),
      {title:'Отмены до отгрузки, невыкупы после отправки и возвраты. Суммы в ценах покупателя.'+
        partialHint(limitedOrderData(cancelled.qty,cancelled.money))}),
    metricRow('buyout','Выкуплено',buyoutValues,{title:`${ordersBasis} ${buyout.title}`+
      partialHint(buyout.partial || limitedOrderData(redeemed.qty,netMoney)),className:'summary-monthly-buyout'})
  ]);
}

function financeSections(row) {
  const {netRevenue:revenue,marketplaceExpenses:total,cost,tax,operatingExpenses} = row;
  const expenses = new Map((row.parts || []).map(part=>[part.id,part]));
  const commission = expenses.get('commission');
  const items = [
    ['commission','Комиссия МП',commission?.label==='Комиссия' ? commission : null],
    ['logistics','Логистика и доставка',expenses.get('logistics')],
    ['storage','Хранение и приёмка',expenses.get('storage')],
    ['advertising','Реклама и продвижение (ДРР)',expenses.get('advertising')]
  ];
  const unassigned = expenses.has('unallocated') || expenses.has('adjustment') || commission?.label==='Комиссия и услуги';
  const itemCents = part=>cents(part?.value) ?? 0;
  const assigned = items.reduce((sum,[,,part])=>sum+itemCents(part),0);
  const totalCents = cents(total);
  const other = totalCents==null ? 0 : rubles(totalCents-assigned);
  return metricSection('Финансы и расходы МП',[
    moneyRow('revenue','Выручка (по фин. отчётам)',revenue,revenue,{title:'Чистая выручка по финансовым отчётам. От неё считаются доли расходов.'}),
    ...items.map(([id,label,part])=>moneyRow(id,label,rubles(itemCents(part)),revenue,{title:part?.sourcePartial ?
      'Сумма по отчётам с этой статьёй.' : !known(part?.value) ? 'Нет отдельной суммы в доступной детализации.' : ''})),
    moneyRow('penalties','Штрафы и прочие удержания',other,revenue,{title:unassigned ? 'Включает расходы без отдельной разбивки и корректировки отчётов.' : ''}),
    moneyRow('expenses','Итого расходы МП',total,revenue,{className:'summary-monthly-subtotal'})
  ])+metricSection('Себестоимость и налоги',[
    moneyRow('cost','Себестоимость товаров (С/с)',cost,revenue),
    moneyRow('tax','Налоги',tax,revenue,{title:row.taxReserveMonths>0 ? 'Налог учтён с резервом 6 %' : ''}),
    moneyRow('operating','Расходы юрлица',operatingExpenses,revenue)
  ]);
}

function monthCard(name,key,row,selected,orders) {
  const {netRevenue:revenue,marketplaceExpenses:expenses,netProfit:profit,netMargin:margin} = row;
  const cost = costWithCharges(row);
  const hasReport = row.available || [revenue,expenses,cost,profit,margin].some(known);
  const loss = known(profit) && profit<0;
  const outcome = loss ? 'Чистый убыток' : 'Чистая прибыль';
  const note = reportNote(row);
  const heading = `<span class="summary-monthly-cell-head"><b>${name}</b>${known(margin) ?
    `<span class="summary-monthly-margin"${tone(margin)} aria-label="Чистая маржа ${rate(margin,true)}">${rate(margin,true)}</span>` : ''}</span>`;
  return `<button class="summary-monthly-cell${hasReport ? '' : ' is-empty'}" type="button" data-month="${key}" aria-pressed="${selected}"
    ${loss ? 'data-loss' : ''}${note ? ` title="${note}" aria-description="${note}"` : ''}>
    ${heading}${hasReport ? `<span class="summary-monthly-outcome${known(profit) ? '' : ' is-unknown'}"${tone(profit)}>
      <strong>${amount(profit)}</strong><span>${outcome}</span></span>` : '<span class="summary-monthly-missing">Нет отчёта</span>'}
    <span class="summary-monthly-metrics">${orderSection(orders)}${financeSections(row)}</span>
    ${composition(revenue,expenses,cost,profit)}</button>`;
}

function annualCard(year,annual,annualBuyout,selectedMonth,selectedMonthBuyout) {
  const heading = year==='ALL' ? 'Итого за все годы' : /^\d{4}$/.test(year) ? `Итого за ${year} год` : 'Итого за год';
  const {netRevenue:revenue,netProfit:profit,netMargin:margin} = annual ?? {};
  const buyout = formatBuyout(annualBuyout);
  const month = monthNames[Number(selectedMonth)-1];
  const monthlyBuyout = formatBuyout(selectedMonthBuyout);
  const note = reportNote(annual);
  return `<section class="summary-monthly-year" aria-label="${heading}"${note ? ` title="${note}" aria-description="${note}"` : ''}${known(profit) && profit<0 ? ' data-loss' : ''}>
    <div class="summary-monthly-year-head"><h4>${heading}</h4><span class="summary-monthly-year-margin">Маржа
      <strong class="summary-monthly-margin" data-year-metric="margin"${tone(margin)}>${known(margin) ? rate(margin,true) : 'Нет данных'}</strong></span></div>
    <dl class="summary-monthly-year-values">
      <div><dt>Выручка</dt><dd><strong data-year-metric="revenue"${known(revenue) ? '' : ' class="is-unknown"'}>${amount(revenue)}</strong></dd></div>
      <div><dt>Чистая прибыль</dt><dd><strong data-year-metric="profit"${tone(profit)}${known(profit) ? '' : ' class="is-unknown"'}>${amount(profit)}</strong></dd></div>
      <div class="summary-monthly-year-buyout"><dt>Выкуп заказов</dt><dd>
        <span class="summary-monthly-year-buyout-value" title="${buyout.title}"><strong data-year-metric="buyout"${buyout.available ? '' : ' class="is-unknown"'}>${buyout.text}</strong>
          ${buyout.units ? `<small data-year-metric="buyout-units">(${buyout.units})</small>` : ''}</span>
        ${buyout.partial ? '<small class="summary-monthly-year-data-note">По доступным данным</small>' : ''}
        ${month ? `<small class="summary-monthly-year-data-note" data-selected-month-buyout title="${monthlyBuyout.title}">${month}: ${monthlyBuyout.text}${monthlyBuyout.units ? ` (${monthlyBuyout.units})` : ''}${monthlyBuyout.partial ? ' · по доступным данным' : ''}</small>` : ''}</dd></div>
    </dl></section>`;
}

export function renderAnnualCard(container,{year,annual,annualBuyout,selectedMonth,selectedMonthBuyout}) {
  if (container) container.innerHTML = annualCard(year,annual,annualBuyout,selectedMonth,selectedMonthBuyout);
}

export function renderMonthlyGrid(container,{periods=[],monthlyOrders={},selectedMonth='ALL',onMonthChange}={}) {
  if (!container) return;
  const active = document.activeElement;
  const restore = container.contains(active) ? active.dataset.month : null;
  const rows = new Map(periods.map((row,index)=>{
    const key = String(row?.month ?? row?.period?.split('-').at(-1) ?? '').padStart(2,'0');
    return [/^(0[1-9]|1[0-2])$/.test(key) ? key : monthKey(index),row];
  }));
  const panel = document.createElement('div');
  panel.className = 'summary-monthly-overview';
  panel.innerHTML = `<div class="summary-monthly-cards" role="group" aria-label="Выбор месяца">${monthNames.map((name,index)=>{
      const key = monthKey(index);
      return monthCard(name,key,rows.get(key) ?? {},selectedMonth===key,monthlyOrders[key]);
    }).join('')}</div>`;
  panel.querySelector('.summary-monthly-cards').addEventListener('click',event=>{
    const button = event.target.closest('button[data-month]');
    if (button) onMonthChange?.(button.dataset.month===selectedMonth ? 'ALL' : button.dataset.month);
  });
  container.replaceChildren(panel);
  if (restore) panel.querySelector(`button[data-month="${restore}"]`)?.focus({preventScroll:true});
}
