import {firstSummaryDate,summaryOverlappingMonths,summaryDateRange} from './summary-period-data.mjs?v=dot-three-accounts-1';

const money = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const dateLabel = new Intl.DateTimeFormat('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'});
const monthLabel = new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'});
const asDate = value=>new Date(value+'T00:00:00Z');
const iso = value=>value.toISOString().slice(0,10);
export const dailyColumns = Object.freeze([
  ['orders','Заказов'],['orderedUnits','Заказано, шт.'],['orderedBuyerRub','Заказы в ценах покупателя, ₽'],['orderedSellerRub','Заказы по нашей цене, ₽'],
  ['netUnits','Чистый выкуп, шт.'],['netBuyerRub','Сумма выкупа, ₽'],
  ['cancelledBeforeDispatch','Отмены до отгрузки, шт.'],['returnedAfterBuyout','Возвраты после выкупа, шт.']
]);

export function dailyOrderMonths(scope,today) {
  const {year='ALL',month='ALL'} = scope || {};
  const from = scope?.from || (/^\d{4}$/.test(year) ? year+'-01-01' : firstSummaryDate);
  const end = scope?.through || (/^\d{4}$/.test(year) ? year+'-12-31' : today);
  const through = end<today ? end : today;
  if (!summaryDateRange({from,through},today)) return [];
  return summaryOverlappingMonths({from,through}).filter(per=>(
    (year==='ALL' || per.year===year) && (month==='ALL' || per.month===month)
  )).map(per=>{
    const key = per.year+'-'+per.month;
    const final = iso(new Date(Date.UTC(+per.year,+per.month,0)));
    return {key,from:from>key+'-01'?from:key+'-01',through:through<final?through:final};
  });
}

export function dailyOrderRows(scope,windowDays,readOrders,readDotDay) {
  const days = [];
  if (!windowDays || !summaryDateRange(windowDays,windowDays.through)) return days;
  const cursor = asDate(windowDays.from);
  for (let day=windowDays.from;day<=windowDays.through && days.length<31;day=iso(cursor)) {
    days.push(day);
    cursor.setUTCDate(cursor.getUTCDate()+1);
  }
  const partitions = days.map(day=>({key:day,from:day,through:day,year:'ALL',month:'ALL'}));
  const saved = scope.explicitShop ? undefined : readOrders?.({...scope,year:'ALL',month:'ALL',from:days[0],through:days.at(-1),partitions,
    includeRows:false,summaryHistory:true,summaryRead:true})?.partitions;
  return days.map(day=>{
    const dot = readDotDay?.(day);
    if (dot) {
      const actual=dot.actualOrders || {};
      return {day,source:'DOT',facts:{orders:actual.count,orderedUnits:actual.units,orderedBuyerRub:actual.amount,orderedSellerRub:actual.sellerAmount,
        netUnits:{value:dot.reportedNetUnits,partial:dot.reportedNetUnitsPartial},
        netBuyerRub:{value:dot.reportedNetRevenue,partial:dot.reportedNetRevenuePartial},
        returnedAfterBuyout:{value:dot.reportedReturnUnits,partial:dot.reportedReturnUnitsPartial}}};
    }
    const facts = saved?.[day]?.totals || {};
    return {day,source:Object.values(facts).some(fact=>Number.isFinite(fact?.value))?'API':'—',facts};
  });
}

export function createDailyOrdersView(doc = document) {
  const details = doc.getElementById('summary-daily-orders');
  if (!details) return {paint(){}};
  const select = details.querySelector('select');
  const body = details.querySelector('tbody');
  const previous = details.querySelector('[data-daily-prev]');
  const next = details.querySelector('[data-daily-next]');
  const status = details.querySelector('[data-daily-status]');
  let current, months = [], signature, selected;
  function rows() {
    if (!details.open || !current) return;
    const index = months.findIndex(month=>month.key===selected);
    previous.disabled = index<=0;
    next.disabled = index<0 || index===months.length-1;
    const entries = dailyOrderRows(current.scope,months[index],current.readOrders,current.readDotDay);
    body.replaceChildren(...entries.map(({day,source,facts})=>{
      const tr = doc.createElement('tr');
      const heading = doc.createElement('th');
      heading.scope = 'row';
      heading.textContent = dateLabel.format(asDate(day));
      tr.append(heading);
      for (const [key] of dailyColumns) {
        const cell = doc.createElement('td');
        cell.className = 'num';
        const fact = facts[key];
        cell.textContent = Number.isFinite(fact?.value) ? money.format(fact.value)+(fact.partial?'*':'') : '—';
        tr.append(cell);
      }
      const cell = doc.createElement('td');
      cell.textContent = source;
      tr.append(cell);
      return tr;
    }));
    status.textContent = entries.some(entry=>entry.source!=='—') ?
      'По дате заказа или отправления. * — неполные данные. Суммы DOT берутся из отчёта, суммы API — из данных площадки.' :
      'Нет сохранённых дневных данных по выбранным фильтрам. Месячные суммы не распределяются по дням.';
  }
  const move = delta=>{
    const target = months[months.findIndex(month=>month.key===selected)+delta];
    if (!target) return;
    select.value = selected = target.key;
    rows();
  };
  select.onchange=()=>{selected=select.value; rows();};
  previous.onclick=()=>move(-1);
  next.onclick=()=>move(1);
  details.addEventListener('toggle',rows);
  return {paint(input){
    current=input;
    const range = dailyOrderMonths(input.scope,input.today);
    const key = JSON.stringify([input.scope?.year,input.scope?.month,input.scope?.from,input.scope?.through,range]);
    if (key!==signature) {
      signature=key; months=range;
      selected=months.at(-1)?.key || '';
      select.replaceChildren(...months.map(({key})=>{
        const option=doc.createElement('option');
        option.value=key;
        option.textContent=monthLabel.format(asDate(key+'-01'));
        return option;
      }));
      select.value=selected;
    }
    select.disabled=!months.length;
    rows();
  }};
}
