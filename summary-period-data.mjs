import {cents,percent,rubles} from './summary-chart-data.mjs?v=20261218-ledger-audit';

export const firstSummaryDate = '2020-01-01';

function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value+'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value;
}

export function summaryDateRange(input,today) {
  const {from,through} = input || {};
  return isDate(from) && isDate(through) && from>=firstSummaryDate && through>=from && through<=today ?
    {from,through} : null;
}

function monthEnd(year,month) {
  return new Date(Date.UTC(Number(year),Number(month),0)).toISOString().slice(0,10);
}

export function presetSummaryDates(year,month,today) {
  const selectedYear = /^\d{4}$/.test(year) ? year : today.slice(0,4);
  const selectedMonth = /^(0[1-9]|1[0-2])$/.test(month) ? month : '01';
  const from = selectedYear+'-'+selectedMonth+'-01';
  const end = monthEnd(selectedYear,month==='ALL' ? '12' : selectedMonth);
  return {from:from>today ? today.slice(0,7)+'-01' : from,through:end>today ? today : end};
}

export function fullSummaryMonths(range) {
  if (!range || !summaryDateRange(range,range.through)) return [];
  const [startYear,startMonth] = range.from.split('-');
  const [endYear,endMonth] = range.through.split('-');
  if (range.from.slice(-2)!=='01' || range.through!==monthEnd(endYear,endMonth)) return [];
  const periods = [];
  for (let year=Number(startYear), month=Number(startMonth); ; ) {
    periods.push({year:String(year),month:String(month).padStart(2,'0')});
    if (year===Number(endYear) && month===Number(endMonth)) return periods;
    month++;
    if (month===13) { year++; month=1; }
  }
}

const metricFields = ['netRevenue','grossSales','returns','marketplaceExpenses','logistics','advertising',
  'cost','tax','operatingExpenses','netProfit','commission','expectedPayout'];

function finite(value) {
  return Number.isFinite(value) ? value : null;
}

function sumMoney(values) {
  const amounts = values.map(cents);
  if (!amounts.length || amounts.some(amount=>amount===null)) return null;
  const total = amounts.reduce((sum,amount)=>sum+amount,0);
  return Number.isSafeInteger(total) ? rubles(total) : null;
}

export function summaryFinancials(metric,coverage,payout) {
  const commission = metric?.parts?.find(part=>part.id==='commission' && part.label==='Комиссия' && !(part.sourcePartial ?? part.partial));
  const values = {...metric,commission:commission?.value,
    expectedPayout:payout};
  return {
    ...Object.fromEntries(metricFields.map(key=>[key,finite(values[key])])),
    available:Boolean(metric?.available),
    provisional:Boolean(metric?.partial || coverage?.missing || coverage?.financePending),
    profitProvisional:Boolean(metric?.costIncomplete || metric?.allocationEstimated || metric?.taxReserveMonths),
    costIncomplete:Boolean(metric?.costIncomplete)
  };
}

export function combineSummaryFinancials(months) {
  if (!months.length || months.some(month=>!month.available || month.provisional)) return summaryFinancials();
  return {
    ...Object.fromEntries(metricFields.map(key=>[key,sumMoney(months.map(month=>month[key]))])),
    available:true,provisional:false,
    profitProvisional:months.some(month=>month.profitProvisional),
    costIncomplete:months.some(month=>month.costIncomplete)
  };
}

export function summaryPayout(reports) {
  return sumMoney(reports.map(report=>{
    const raw = report.expectedPayout;
    if (raw==null || String(raw).trim()==='' || report.partialDetails?.includes('expectedPayout')) return null;
    return finite(Number(raw));
  }));
}

const number = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const labelRate = (value,suffix='') => Number.isFinite(value) ? number.format(value)+'%'+suffix : '';
const line = (label,value,unit='rub',partial=false)=>({label,value,unit,partial});
const factLine = (label,fact,unit)=>line(label,finite(fact?.value),unit,Boolean(fact?.partial));

export function summaryMetricCards(finance,orders,financeNote) {
  const facts = orders?.totals ?? {};
  const orderMetric = (id,label,amount,quantity,extra,rows) => {
    const useMoney = Number.isFinite(amount?.value);
    const value = useMoney ? amount : quantity;
    return {id,label,value:finite(value?.value),unit:useMoney ? 'rub' : 'qty',partial:Boolean(value?.partial),
      meta:[useMoney && Number.isFinite(quantity?.value) ? number.format(quantity.value)+' шт.'+(quantity.partial?'*':'') : '',extra]
        .filter(Boolean).join(' · '),rows,note:orders?.coverage?.notes?.join(' ') || 'Нет заказов по этому фильтру в загруженной истории.'};
  };
  const moneyMetric = (id,label,key,ratio,rows,extraNote='',partial=finance.provisional) => ({
    id,label,value:finance[key],unit:'rub',partial,
    meta:labelRate(ratio,key==='netProfit' ? ' маржа' : key==='returns' ? ' от продаж' : ' от выручки'),rows,
    note:[financeNote,extraNote].filter(Boolean).join(' ')
  });
  const financeValue = (label,key)=>line(label,finance[key],'rub',finance.provisional ||
    (key==='cost' && finance.costIncomplete) || (key==='netProfit' && finance.profitProvisional));
  const revenue = financeValue('Выручка по финотчётам','netRevenue');
  const byRevenue = (id,label,key,extraNote='',partial=finance.provisional) => {
    const rate = percent(finance[key],finance.netRevenue);
    return moneyMetric(id,label,key,rate,[financeValue(label,key),revenue,line('Доля от выручки',rate,'rate',partial)],
      extraNote,partial);
  };
  const observed = orders?.observedBuyoutRate;
  const buyout = Number.isFinite(orders?.honestBuyoutRate?.value) ? orders.honestBuyoutRate : observed;
  const knownRate = Number.isFinite(buyout?.value);
  const observedCohort = knownRate && buyout.partial && observed && buyout.netUnits===observed.netUnits &&
    buyout.eligibleUnits===observed.eligibleUnits;
  const orderUnits = facts.orderedUnits;
  const buyoutUnits = knownRate ? {value:buyout.netUnits,partial:Boolean(buyout.partial)} : facts.netUnits;
  const matchingTotal = !knownRate || (!buyout.partial && buyout.netUnits===facts.netUnits?.value);
  const buyoutAmount = observedCohort ? {...observed.netBuyerRub,partial:true} : matchingTotal ? facts.netBuyerRub : null;
  const margin = percent(finance.netProfit,finance.netRevenue);
  const returnRate = percent(finance.returns,finance.grossSales);
  return [
    orderMetric('orders','Заказы',facts.orderedBuyerRub,orderUnits,'',[
      factLine('Заказов',facts.orders,'number'),factLine('Заказано товаров',orderUnits,'qty'),
      factLine('По цене покупателя',facts.orderedBuyerRub,'rub'),factLine('По цене продавца',facts.orderedSellerRub,'rub')
    ]),
    orderMetric('buyout','Выкуп',buyoutAmount,buyoutUnits,labelRate(buyout?.value,buyout?.partial ? '*' : ''),[
      factLine('Чистый выкуп',buyoutUnits,'qty'),factLine('Чистый выкуп в ценах покупателя',buyoutAmount,'rub'),
      line('Товаров с известным исходом для расчёта доли',finite(buyout?.eligibleUnits),'qty',Boolean(buyout?.partial)),
      factLine('Доля выкупа',buyout,'rate')
    ]),
    moneyMetric('profit','Прибыль','netProfit',margin,[revenue,financeValue('Расходы площадок','marketplaceExpenses'),
      financeValue('Себестоимость','cost'),financeValue('Налоги','tax'),financeValue('Расходы юрлица','operatingExpenses'),
      financeValue('Чистая прибыль','netProfit'),line('Маржа',margin,'rate',finance.provisional || finance.profitProvisional)],
      finance.costIncomplete ? 'Себестоимость части товаров отсутствует. Прибыль и маржа предварительные.' :
      finance.profitProvisional ? 'Прибыль включает расчётное распределение расходов или налоговый резерв.' : '',
      finance.provisional || finance.profitProvisional),
    moneyMetric('returns','Возвраты','returns',returnRate,[financeValue('Продажи до возвратов','grossSales'),
      financeValue('Возвраты по финотчётам','returns'),line('Доля возвратов',returnRate,'rate',finance.provisional)]),
    byRevenue('commission','Комиссия','commission',Number.isFinite(finance.commission) ? '' : 'В финотчётах может отсутствовать отдельная сумма комиссии.'),
    byRevenue('logistics','Логистика','logistics'),
    byRevenue('cost','Себестоимость','cost',finance.costIncomplete ? 'Себестоимость части товаров отсутствует.' : '',
      finance.provisional || finance.costIncomplete),
    byRevenue('advertising','Реклама','advertising'),
    moneyMetric('payout','К выплате','expectedPayout',null,[financeValue('Начислено к перечислению','expectedPayout')],
      'Сумма начислений по финотчётам. Зачисления на счёт отражаются в ДДС.')
  ];
}

export function summaryOrderDays(orders) {
  const fields = {orders:'orders',ordered:'orderedUnits',buyer:'orderedBuyerRub',net:'netUnits'};
  const byDate = new Map();
  for (const row of orders?.rows || []) {
    if (!byDate.has(row.date)) byDate.set(row.date,[]);
    byDate.get(row.date).push(row.totals);
  }
  const partialHistory = Boolean(orders?.coverage?.missing);
  const total = (rows,field)=>{
    const facts = rows.map(row=>row[field]);
    const known = facts.filter(fact=>Number.isFinite(fact?.value));
    const amounts = known.map(fact=>fact.value);
    const value = field==='orderedBuyerRub' ? sumMoney(amounts) : amounts.length ? amounts.reduce((sum,amount)=>sum+amount,0) : null;
    return {value,partial:partialHistory || Boolean(orders?.totals?.[field]?.partial) ||
      known.length!==facts.length || known.some(fact=>fact.partial)};
  };
  return [...byDate].sort(([a],[b])=>b.localeCompare(a))
    .map(([date,rows])=>({date,...Object.fromEntries(Object.entries(fields).map(([key,field])=>[key,total(rows,field)]))}));
}
