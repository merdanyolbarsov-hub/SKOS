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
  'cost','tax','taxReserve','operatingExpenses','netProfit','commission','storage','penalties','expectedPayout'];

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
  const expense = (id,label)=>metric?.parts?.find(part=>part.id===id &&
    (!label || part.label===label) && !(part.sourcePartial ?? part.partial))?.value;
  const values = {...metric,commission:expense('commission','Комиссия'),storage:expense('storage'),
    penalties:expense('penalties'),expectedPayout:payout};
  return {
    ...Object.fromEntries(metricFields.map(key=>[key,finite(values[key])])),
    available:Boolean(metric?.available),
    provisional:Boolean(metric?.partial || coverage?.missing || coverage?.financePending),
    profitProvisional:Boolean(metric?.costIncomplete || metric?.allocationEstimated || metric?.taxReserveMonths),
    costIncomplete:Boolean(metric?.costIncomplete),
    allocationEstimated:Boolean(metric?.allocationEstimated),
    taxReserveMonths:metric?.taxReserveMonths ?? 0
  };
}

export function combineSummaryFinancials(months) {
  if (!months.length || months.some(month=>!month.available || month.provisional)) return summaryFinancials();
  return {
    ...Object.fromEntries(metricFields.map(key=>[key,sumMoney(months.map(month=>month[key]))])),
    available:true,provisional:false,
    profitProvisional:months.some(month=>month.profitProvisional),
    costIncomplete:months.some(month=>month.costIncomplete),
    allocationEstimated:months.some(month=>month.allocationEstimated),
    taxReserveMonths:months.reduce((sum,month)=>sum+(month.taxReserveMonths ?? 0),0)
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
const measure = (value,unit,partial=false)=>({value:finite(value),unit,partial:Boolean(partial)});
const line = (label,value,unit='rub',partial=false)=>({label,...measure(value,unit,partial)});
const factLine = (label,fact,unit)=>line(label,fact?.value,unit,fact?.partial);
const percentage = (label,value,partial)=>line(label,value,'rate',partial);

export function summaryMetricCards(finance,orders,financeNote) {
  const facts = orders?.totals ?? {};
  const orderMetric = (id,label,amount,quantity,extra,rows,rate,headlineCaption,detailNote='') => {
    const useMoney = Number.isFinite(amount?.value);
    const value = useMoney ? amount : quantity;
    return {id,label,...measure(value?.value,useMoney ? 'rub' : 'qty',value?.partial),
      headline:measure(quantity?.value,'qty',quantity?.partial),headlineCaption,rate,detailNote,
      meta:[useMoney && Number.isFinite(quantity?.value) ? number.format(quantity.value)+' шт.'+(quantity.partial?'*':'') : '',extra]
        .filter(Boolean).join(' · '),rows,note:orders?.coverage?.notes?.join(' ') || 'Нет заказов по этому фильтру в загруженной истории.'};
  };
  const moneyMetric = (id,label,key,headlineCaption,rate,rows,extraNote='',partial=finance.provisional) => ({
    id,label,...measure(finance[key],'rub',partial),
    headline:measure(finance[key],'rub',partial),headlineCaption,rate,
    meta:labelRate(key==='expectedPayout' ? null : rate.value,
      key==='netProfit' ? ' маржа' : key==='returns' ? ' от продаж' : ' от выручки'),rows,
    note:[financeNote,extraNote].filter(Boolean).join(' ')
  });
  const taxPartial = Boolean(finance.provisional || finance.allocationEstimated || finance.taxReserveMonths);
  const financeValue = (label,key)=>line(label,finance[key],'rub',finance.provisional ||
    (key==='cost' && finance.costIncomplete) || (key==='netProfit' && finance.profitProvisional) ||
    (key==='tax' && taxPartial));
  const revenue = financeValue('Выручка по финотчётам','netRevenue');
  const byRevenue = (id,label,key,headlineCaption,extraNote='',partial=finance.provisional) => {
    const rate = percentage(key==='advertising' ? 'ДРР от чистой выручки' : 'Доля от чистой выручки',
      percent(finance[key],finance.netRevenue),partial);
    return moneyMetric(id,label,key,headlineCaption,rate,
      [financeValue(headlineCaption,key),revenue,rate],extraNote,partial);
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
  const totalCohort = matchingTotal && Number.isFinite(buyoutUnits?.value) && !buyoutUnits.partial;
  const detailAmount = observedCohort || totalCohort ? buyoutAmount : null;
  const bought = facts.boughtUnits, returned = facts.returnedAfterBuyout;
  const hasBuyoutBreakdown = totalCohort && Number.isFinite(bought?.value) && Number.isFinite(returned?.value) &&
    !bought.partial && !returned.partial && bought.value-returned.value===buyoutUnits.value;
  const grossAmount = facts.boughtBuyerRub, returnedAmount = facts.returnedAfterBuyoutBuyerRub;
  const amounts = [grossAmount,returnedAmount,detailAmount];
  const hasBuyoutMoneyBreakdown = hasBuyoutBreakdown && amounts.every(fact=>Number.isFinite(fact?.value) && !fact.partial) &&
    cents(grossAmount.value)-cents(returnedAmount.value)===cents(detailAmount.value);
  const buyoutDetail = observedCohort ? 'Показатели относятся к товарам с подтверждённым исходом. Выкуп до возвратов и возвраты отдельно для этой выборки недоступны.' :
    !hasBuyoutBreakdown && Number.isFinite(buyoutUnits?.value) ? 'Для выбранной группы заказов нет полной разбивки выкупа и возвратов.' : '';
  const cancelled = facts.cancelledBeforeDispatch;
  const cancellationRate = percentage('Доля отмен до отгрузки',
    cancelled?.value>=0 && cancelled.value<=orderUnits?.value ? percent(cancelled.value,orderUnits.value) : null,
    cancelled?.partial || orderUnits?.partial);
  const buyoutRate = factLine('Доля выкупа',buyout,'rate');
  const profitPartial = finance.provisional || finance.profitProvisional;
  const margin = percentage('Маржа',percent(finance.netProfit,finance.netRevenue),profitPartial);
  const returnRate = percentage('Доля возвратов',percent(finance.returns,finance.grossSales),finance.provisional);
  const taxRate = percentage('Доля налогов от чистой выручки',percent(finance.tax,finance.netRevenue),taxPartial);
  const payoutRate = percentage('Доля начислений от чистой выручки',percent(finance.expectedPayout,finance.netRevenue),finance.provisional);
  const bookedTax = cents(finance.tax), reserve = cents(finance.taxReserve);
  const taxBreakdown = finance.taxReserveMonths && bookedTax!=null && reserve!=null ?
    [line('Начисленные налоги',rubles(bookedTax-reserve),'rub',finance.provisional || finance.allocationEstimated),
      line('Налоговый резерв 6%',finance.taxReserve,'rub',true)] : [];
  const taxNote = [
    finance.taxReserveMonths ? 'Резерв 6% начисляется от положительной чистой выручки юрлица за открытые месяцы без начисленного налога.' : '',
    finance.allocationEstimated ? 'Налоги распределены пропорционально выручке по доступным отчётам.' : ''
  ].filter(Boolean).join(' ');
  const expenseBreakdown = [['Комиссия МП','commission'],['Логистика','logistics'],['Реклама и продвижение','advertising'],
    ['Хранение','storage'],['Штрафы','penalties']]
    .filter(([,key])=>Number.isFinite(finance[key])).map(([label,key])=>financeValue(label,key));
  return [
    orderMetric('orders','Заказы',facts.orderedBuyerRub,orderUnits,'',[
      factLine('Заказов',facts.orders,'number'),factLine('Заказано товаров',orderUnits,'qty'),
      factLine('По цене покупателя',facts.orderedBuyerRub,'rub'),factLine('По цене продавца',facts.orderedSellerRub,'rub'),
      factLine('Отменено до отгрузки',cancelled,'qty'),
      {...cancellationRate,label:'Отменено до отгрузки от всех заказанных товаров'}
    ],cancellationRate,'Заказано товаров'),
    orderMetric('buyout','Выкуп',buyoutAmount,buyoutUnits,labelRate(buyout?.value,buyout?.partial ? '*' : ''),[
      factLine('Чистый выкуп',buyoutUnits,'qty'),factLine('Чистый выкуп в ценах покупателя',detailAmount,'rub'),
      line('Товаров с известным исходом для расчёта доли',finite(buyout?.eligibleUnits),'qty',Boolean(buyout?.partial)),
      ...(hasBuyoutBreakdown ? [factLine('Выкуплено до возвратов',bought,'qty'),
        factLine('Возвращено после выкупа',returned,'qty')] : []),
      ...(hasBuyoutMoneyBreakdown ? [factLine('Выкуп до возвратов в ценах покупателя',grossAmount,'rub'),
        factLine('Возвраты в ценах покупателя',returnedAmount,'rub')] : []),
      buyoutRate
    ],buyoutRate,'Выкуплено после возвратов',buyoutDetail),
    moneyMetric('returns','Возвраты','returns','Возвраты по финотчётам',returnRate,
      [financeValue('Продажи до возвратов','grossSales'),financeValue('Возвраты по финотчётам','returns'),returnRate]),
    byRevenue('commission','Комиссия','commission','Комиссия по финотчётам',
      Number.isFinite(finance.commission) ? '' : 'В финотчётах может отсутствовать отдельная сумма комиссии.'),
    byRevenue('logistics','Логистика','logistics','Логистика по финотчётам'),
    byRevenue('cost','Себестоимость','cost','Себестоимость чистых продаж',finance.costIncomplete ? 'Себестоимость части товаров отсутствует.' : '',
      finance.provisional || finance.costIncomplete),
    byRevenue('advertising','Реклама','advertising','Расходы на продвижение'),
    moneyMetric('tax','Налоги','tax','Налоги юрлица',taxRate,
      [financeValue('Итого налоги','tax'),...taxBreakdown,revenue,taxRate],taxNote,taxPartial),
    moneyMetric('payout','К выплате','expectedPayout','Начислено к перечислению',payoutRate,
      [financeValue('Начислено к перечислению','expectedPayout'),revenue,payoutRate],
      'Сумма начислений по финотчётам. Зачисления на счёт отражаются в ДДС.'),
    moneyMetric('profit','Чистая прибыль','netProfit','Чистая прибыль',margin,[
      revenue,financeValue('Итого расходы площадок','marketplaceExpenses'),...expenseBreakdown,
      financeValue('Себестоимость','cost'),financeValue('Налоги','tax'),financeValue('Расходы юрлица','operatingExpenses'),
      financeValue('Чистая прибыль','netProfit'),margin],
      finance.costIncomplete ? 'Себестоимость части товаров отсутствует. Прибыль и маржа предварительные.' :
      finance.profitProvisional ? 'Прибыль включает расчётное распределение расходов или налоговый резерв.' : '',
      profitPartial)
  ];
}

export function summaryOrderDays(orders) {
  const fields = {orders:'orders',ordered:'orderedUnits',buyer:'orderedBuyerRub',net:'netUnits',netBuyer:'netBuyerRub'};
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
    const value = field.endsWith('Rub') ? sumMoney(amounts) : amounts.length ? amounts.reduce((sum,amount)=>sum+amount,0) : null;
    return {value,partial:partialHistory || Boolean(orders?.totals?.[field]?.partial) ||
      known.length!==facts.length || known.some(fact=>fact.partial)};
  };
  return [...byDate].sort(([a],[b])=>b.localeCompare(a))
    .map(([date,rows])=>({date,...Object.fromEntries(Object.entries(fields).map(([key,field])=>[key,total(rows,field)]))}));
}
