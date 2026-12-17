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
  'cost','tax','taxReserve','operatingExpenses','netProfit','commission','storage','penalties',
  'otherExpenses','feeAdjustments','expectedPayout'];
const sourceExpenses = ['logistics','advertising'];

function finite(value) {
  return Number.isFinite(value) ? value : null;
}

function sumMoney(values) {
  const amounts = values.map(cents);
  if (!amounts.length || amounts.some(amount=>amount===null)) return null;
  const total = amounts.reduce((sum,amount)=>sum+amount,0);
  return Number.isSafeInteger(total) ? rubles(total) : null;
}

function sumUnits(values) {
  let total = 0;
  for (const value of values) {
    if (!Number.isSafeInteger(value)) return null;
    total += value;
    if (!Number.isSafeInteger(total)) return null;
  }
  return values.length ? total : null;
}

export function summaryFinancials(metric,coverage,payout) {
  const expense = (id,label)=>metric?.parts?.find(part=>part.id===id &&
    (!label || part.label===label) && !(part.sourcePartial ?? part.partial))?.value;
  const sourceParts = sourceExpenses.map(id=>metric?.parts?.find(part=>part.id===id));
  const expensePartial = Object.fromEntries(sourceExpenses.map((id,index)=>
    [id,Boolean(sourceParts[index]?.sourcePartial)]));
  const values = {...metric,commission:expense('commission','Комиссия'),storage:expense('storage'),
    penalties:expense('penalties'),otherExpenses:expense('other'),feeAdjustments:expense('adjustment'),expectedPayout:payout};
  for (const [index,id] of sourceExpenses.entries()) {
    if (expensePartial[id]) values[id] = sourceParts[index]?.value || null;
  }
  const coverageMissing = Boolean(metric?.partial || coverage?.missing || coverage?.schemeUnknown);
  const financePending = Boolean(coverage?.financePending);
  return {
    ...Object.fromEntries(metricFields.map(key=>[key,finite(values[key])])),
    available:Boolean(metric?.available),
    provisional:coverageMissing || financePending,
    coverageMissing,financePending,expensePartial,reportedNetUnits:null,
    feesIncomplete:Boolean(metric?.feesIncomplete),
    profitProvisional:Boolean(metric?.costIncomplete || metric?.allocationEstimated || metric?.taxReserveMonths),
    costIncomplete:Boolean(metric?.costIncomplete),
    expensesAllocated:Boolean(metric?.expensesAllocated),
    allocationEstimated:Boolean(metric?.allocationEstimated),
    taxReserveMonths:metric?.taxReserveMonths ?? 0
  };
}

export function combineSummaryFinancials(months) {
  if (!months.length || months.some(month=>!month.available || month.provisional)) return summaryFinancials();
  return {
    ...Object.fromEntries(metricFields.map(key=>[key,sumMoney(months.map(month=>month[key]))])),
    available:true,provisional:false,
    coverageMissing:false,financePending:false,
    reportedNetUnits:sumUnits(months.map(month=>month.reportedNetUnits)),
    expensePartial:Object.fromEntries(sourceExpenses.map(id=>[id,months.some(month=>month.expensePartial?.[id])])),
    feesIncomplete:months.some(month=>month.feesIncomplete),
    profitProvisional:months.some(month=>month.profitProvisional),
    costIncomplete:months.some(month=>month.costIncomplete),
    expensesAllocated:months.some(month=>month.expensesAllocated),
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

export function summaryReportedNetUnits(reports,coverage) {
  if (coverage?.empty) return 0;
  if (!reports?.length || coverage?.missing || coverage?.financePending || coverage?.schemeUnknown) return null;
  const readNumber = raw=>typeof raw==='number' || typeof raw==='string' && raw.trim() ? finite(Number(raw)) : null;
  return sumUnits(reports.map(report=>{
    const sold = readNumber(report.sQty), returned = readNumber(report.rQty);
    if (!Number.isSafeInteger(sold) || sold<0 || !Number.isSafeInteger(returned) || returned<0 ||
        report.partialDetails?.some(key=>key==='sQty' || key==='rQty')) return null;
    if (returned===0 && [report.ret,report.realizationReturns].some(amount=>amount!=null &&
      String(amount).trim()!=='' && readNumber(amount)!==0)) return null;
    return sold-returned;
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
  const profitUnavailable = finance.costIncomplete || finance.provisional || finance.feesIncomplete || !Number.isFinite(finance.netProfit);
  const shownAmount = key=>(key==='cost' && finance.costIncomplete) || (key==='netProfit' && profitUnavailable) ?
    null : finance[key];
  const financialStatus = key=>{
    if (key==='cost' && finance.costIncomplete) return 'Себестоимость не подтверждена';
    if (key==='netProfit' && finance.feesIncomplete) return 'Не все расходы МП';
    if (key==='netProfit' && profitUnavailable) return 'Прибыль не подтверждена';
    if (!finance.available) return 'Нет финансового отчёта';
    if (key==='tax' && finance.taxReserveMonths && Number.isFinite(finance.tax)) {
      return cents(finance.tax)===cents(finance.taxReserve) ? 'Налоговый резерв' : 'Налоги и резерв';
    }
    if (!Number.isFinite(shownAmount(key))) return 'Нет данных в отчётах';
    if (finance.coverageMissing || finance.expensePartial?.[key]) return 'Часть отчётов';
    if (finance.financePending || key==='netProfit' && finance.profitProvisional) return 'Предварительный расчёт';
    if (key==='tax' && finance.expensesAllocated && finance.tax!==0) return 'Распределено по выручке';
    if (key==='tax') return finance.tax===0 ? 'Начислений в учёте нет' : 'По учёту юрлица';
    return key==='expectedPayout' ? 'Начислено по финотчётам' : 'По финотчётам';
  };
  const orderMetric = (id,label,amount,quantity,extra,rows,rate,headlineCaption,detailNote='') => {
    const useMoney = Number.isFinite(amount?.value);
    const value = useMoney ? amount : quantity;
    return {id,label,...measure(value?.value,useMoney ? 'rub' : 'qty',value?.partial),
      headline:measure(quantity?.value,'qty',quantity?.partial),headlineCaption,rate,detailNote,
      meta:[useMoney && Number.isFinite(quantity?.value) ? number.format(quantity.value)+' шт.'+(quantity.partial?'*':'') : '',extra]
        .filter(Boolean).join(' · '),rows,note:orders?.coverage?.notes?.join(' ') || 'Нет заказов по этому фильтру в загруженной истории.'};
  };
  const moneyMetric = (id,label,key,headlineCaption,rate,rows,extraNote='',partial=finance.provisional) => ({
    id,label,...measure(shownAmount(key),'rub',partial),
    headline:measure(shownAmount(key),'rub',partial),headlineCaption,rate,status:financialStatus(key),
    meta:labelRate(key==='expectedPayout' ? null : rate.value,
      key==='netProfit' ? ' маржа' : key==='returns' ? ' от продаж' : ' от выручки'),rows,
    note:[financeNote,extraNote].filter(Boolean).join(' ')
  });
  const taxPartial = Boolean(finance.provisional || finance.allocationEstimated || finance.taxReserveMonths);
  const financeValue = (label,key)=>line(label,shownAmount(key),'rub',finance.provisional || finance.expensePartial?.[key] ||
    (key==='cost' && finance.costIncomplete) || (key==='netProfit' && finance.profitProvisional) ||
    (key==='marketplaceExpenses' && finance.feesIncomplete) || (key==='tax' && taxPartial));
  const revenue = financeValue('Выручка по финотчётам','netRevenue');
  const knownCost = finance.costIncomplete && Number.isFinite(finance.cost) && finance.cost!==0 ?
    [line('Учтённая себестоимость',finance.cost,'rub',true)] : [];
  const byRevenue = (id,label,key,headlineCaption,extraNote='',partial=finance.provisional || finance.expensePartial?.[key]) => {
    const rate = percentage(key==='advertising' ? 'ДРР от чистой выручки' : 'Доля от чистой выручки',
      percent(shownAmount(key),finance.netRevenue),partial);
    const rows = key==='cost' && finance.costIncomplete ? knownCost : [financeValue(headlineCaption,key)];
    const note = finance.expensePartial?.[key] ? 'Учтены только отчёты с доступной суммой по этой статье.' : extraNote;
    return moneyMetric(id,label,key,headlineCaption,rate,
      [...rows,revenue,rate],note,partial);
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
  const profitPartial = finance.provisional || finance.profitProvisional || finance.costIncomplete || finance.feesIncomplete;
  const margin = percentage('Маржа',percent(shownAmount('netProfit'),finance.netRevenue),profitPartial);
  const returnRate = percentage('Доля возвратов',percent(finance.returns,finance.grossSales),finance.provisional);
  const taxRate = percentage('Доля налогов от чистой выручки',percent(finance.tax,finance.netRevenue),taxPartial);
  const payoutRate = percentage('Доля начислений от чистой выручки',percent(finance.expectedPayout,finance.netRevenue),finance.provisional);
  const bookedTax = cents(finance.tax), reserve = cents(finance.taxReserve);
  const taxCaption = finance.taxReserveMonths ? bookedTax===reserve ? 'Расчётный налоговый резерв' :
    'Начисленные налоги и резерв' : 'Налоги юрлица';
  const taxBreakdown = finance.taxReserveMonths && bookedTax!=null && reserve!=null ?
    [line('Начисленные налоги',rubles(bookedTax-reserve),'rub',finance.provisional || finance.allocationEstimated),
      line('Налоговый резерв 6%',finance.taxReserve,'rub',true)] : [];
  const taxNote = [
    finance.taxReserveMonths ? 'Резерв 6% начисляется от положительной чистой выручки юрлица за открытые месяцы без начисленного налога.' : '',
    finance.allocationEstimated ? 'Налоги распределены пропорционально выручке по доступным отчётам.' :
      finance.expensesAllocated ? 'Налоги и расходы юрлица распределяются пропорционально выручке.' : ''
  ].filter(Boolean).join(' ');
  const expenseBreakdown = [['Комиссия МП','commission'],['Логистика','logistics'],['Реклама и продвижение','advertising'],
    ['Хранение','storage'],['Штрафы','penalties'],['Прочие услуги и удержания','otherExpenses'],
    ['Корректировки расходов','feeAdjustments']]
    .filter(([,key])=>Number.isFinite(finance[key])).map(([label,key])=>financeValue(label,key));
  const expenseTotal = cents(finance.marketplaceExpenses);
  const listedExpenses = expenseBreakdown.reduce((sum,row)=>sum+cents(row.value),0);
  if (!finance.feesIncomplete && expenseTotal!=null && expenseTotal!==listedExpenses) {
    expenseBreakdown.push(line('Расходы без разбивки',rubles(expenseTotal-listedExpenses),'rub',finance.provisional));
  }
  const profitNote = [
    finance.costIncomplete ? 'В отчётах не хватает подтверждённой себестоимости.' : '',
    finance.feesIncomplete ? 'Полная сумма расходов маркетплейсов не подтверждена.' : '',
    finance.provisional ? 'Финансовые отчёты за выбранный период неполные.' : '',
    profitUnavailable && (finance.costIncomplete || finance.feesIncomplete || finance.provisional) ?
      'Чистая прибыль и маржа пока недоступны.' :
      finance.profitProvisional ? 'Прибыль включает расчётное распределение расходов или налоговый резерв.' : '',
    finance.expensesAllocated ? 'Налоги и расходы юрлица распределены пропорционально выручке.' : ''
  ].filter(Boolean).join(' ');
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
    byRevenue('cost','Себестоимость','cost','Себестоимость чистых продаж',finance.costIncomplete ? 'Полная себестоимость по отчётам недоступна.' : '',
      finance.provisional || finance.costIncomplete),
    byRevenue('advertising','Реклама','advertising','Расходы на продвижение'),
    moneyMetric('tax','Налоги','tax',taxCaption,taxRate,
      [financeValue(taxCaption,'tax'),...taxBreakdown,revenue,taxRate],taxNote,taxPartial),
    moneyMetric('payout','К выплате','expectedPayout','Начислено к перечислению',payoutRate,
      [financeValue('Начислено к перечислению','expectedPayout'),revenue,payoutRate],
      'Сумма начислений по финотчётам. Зачисления на счёт отражаются в ДДС.'),
    moneyMetric('profit','Чистая прибыль','netProfit','Чистая прибыль',margin,[
      revenue,financeValue(finance.feesIncomplete ? 'Учтённые расходы площадок' : 'Итого расходы площадок','marketplaceExpenses'),
      ...expenseBreakdown,
      ...(finance.costIncomplete ? knownCost : [financeValue('Себестоимость','cost')]),
      financeValue('Налоги','tax'),financeValue('Расходы юрлица','operatingExpenses'),
      ...(profitUnavailable ? [] : [financeValue('Чистая прибыль','netProfit'),margin])],
      profitNote,profitPartial)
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
