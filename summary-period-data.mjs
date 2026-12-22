import {cents,percent,rubles} from './summary-chart-data.mjs?v=20261220-operating-profit';
import {operatingResultCents,parseSummaryMoney,sumSummaryCents} from './summary-accounting.mjs?v=dot-three-accounts-1';

export const firstSummaryDate = '2020-01-01';

function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value+'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value;
}

export function summaryDateRange(input,today) {
  const {from,through} = input || {};
  return isDate(today) && isDate(from) && isDate(through) && from>=firstSummaryDate && through>=from && through<=today ?
    {from,through} : null;
}

export function summaryLast90Days(today) {
  if (!isDate(today) || today<firstSummaryDate) return null;
  const start = new Date(today+'T00:00:00Z');
  start.setUTCDate(start.getUTCDate()-90);
  const first = start.toISOString().slice(0,10);
  return {from:first<firstSummaryDate ? firstSummaryDate : first,through:today};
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

export function summaryOverlappingMonths(range) {
  if (!range || !summaryDateRange(range,range.through)) return [];
  const [startYear,startMonth] = range.from.split('-');
  const [endYear,endMonth] = range.through.split('-');
  const periods = [];
  for (let year=Number(startYear), month=Number(startMonth); ; ) {
    periods.push({year:String(year),month:String(month).padStart(2,'0')});
    if (year===Number(endYear) && month===Number(endMonth)) return periods;
    month++;
    if (month===13) { year++; month=1; }
  }
}

export function fullSummaryMonths(range) {
  const months = summaryOverlappingMonths(range);
  const last = months.at(-1);
  return last && range.from.slice(-2)==='01' && range.through===monthEnd(last.year,last.month) ? months : [];
}

const metricFields = ['netRevenue','grossSales','returns','marketplaceExpenses','logistics','advertising',
  'afterMarketplace','cost','marginalProfit','tax','taxReserve','operatingExpenses','netProfit','commission','storage','penalties',
  'otherExpenses','feeAdjustments','marketplaceServiceGroup','expectedPayout','payoutAdjustments'];
const sourceExpenses = ['logistics','advertising'];
const confirmedZeroSubtotals = new Set(['afterMarketplace','cost','marginalProfit','netProfit']);
const expenseCardFields = new Set(['returns','commission','marketplaceServiceGroup','logistics','advertising','cost','tax']);

function finite(value) {
  return Number.isFinite(value) ? value : null;
}

function sumMoney(values) {
  return values.length ? rubles(sumSummaryCents(values.map(cents))) : null;
}

function sumUnits(values) {
  return values.length ? sumSummaryCents(values) : null;
}

function knownSubtotal(values,sum,sourcePartial=false,preserveKnownZero=false) {
  const known = values.filter(Number.isFinite);
  const value = sum(known);
  const partial = sourcePartial || known.length!==values.length || value==null;
  return {value:partial && value===0 && !preserveKnownZero ? null : value,partial};
}

export function summaryFinancials(metric,coverage,payout) {
  const sourcePartial = metric?.fieldPartial ?? {};
  const expense = (id,label)=>metric?.parts?.find(part=>part.id===id &&
    (!label || part.label===label) && !(part.sourcePartial ?? part.partial))?.value;
  const sourceParts = sourceExpenses.map(id=>metric?.parts?.find(part=>part.id===id));
  const expensePartial = Object.fromEntries(sourceExpenses.map((id,index)=>
    [id,Boolean(sourcePartial[id] || sourceParts[index]?.sourcePartial)]));
  const explicitPayout = finite(payout && typeof payout==='object' ? payout.value : payout);
  const canonicalPayout = finite(metric?.expectedPayout);
  const payoutValue = canonicalPayout ?? explicitPayout;
  const payoutPartial = Boolean(sourcePartial.expectedPayout || (canonicalPayout!=null ? metric?.payoutPartial : payout?.partial));
  const feesIncomplete = Boolean(metric?.feesIncomplete || sourcePartial.marketplaceExpenses);
  const costIncomplete = Boolean(metric?.costIncomplete || sourcePartial.cost);
  const cost = costIncomplete && metric.cost===0 && metric.costKnown!==true ? null : metric?.cost;
  const afterMarketplace = finite(metric?.afterMarketplace) ?? finite(metric?.partialAfterMarketplace);
  const marginalProfit = finite(metric?.marginalProfit) ?? finite(metric?.partialMarginalProfit);
  const calculatedProfit = finite(metric?.netProfit);
  const profitBeforeCharges = finite(metric?.profitBeforeUnallocatedCharges);
  const netProfit = calculatedProfit ?? profitBeforeCharges;
  const chargeIncomplete = Boolean(metric?.chargeIncomplete || calculatedProfit==null && profitBeforeCharges!=null);
  const services = expense('commission','Комиссия и услуги') ?? finite(metric?.services);
  const values = {...metric,commission:expense('commission','Комиссия'),storage:expense('storage'),
    penalties:expense('penalties'),otherExpenses:expense('other'),feeAdjustments:expense('adjustment'),
    marketplaceServiceGroup:services,expectedPayout:payoutValue,afterMarketplace,cost,marginalProfit,netProfit};
  for (const [index,id] of sourceExpenses.entries()) {
    if (!expensePartial[id]) continue;
    const observed = sourceParts[index]?.value ?? metric?.[id];
    values[id] = observed===0 && !metric?.knownZeros?.includes(id) ? null : observed;
  }
  const coverageMissing = Boolean(metric?.partial || coverage?.missing || coverage?.schemeUnknown);
  const financePending = Boolean(coverage?.financePending);
  const reportReview = Boolean(coverage?.reportReview);
  const schemeUnknown = Boolean(coverage?.schemeUnknown);
  const fieldPartial = {...sourcePartial,...expensePartial,expectedPayout:payoutPartial,
    payoutAdjustments:Boolean(sourcePartial.payoutAdjustments || metric?.payoutAdjustmentsPartial || metric?.payoutPartial),
    marketplaceExpenses:feesIncomplete,cost:costIncomplete,
    afterMarketplace:Boolean(sourcePartial.afterMarketplace || (afterMarketplace!=null && !Number.isFinite(metric?.afterMarketplace))),
    marginalProfit:Boolean(sourcePartial.marginalProfit || (marginalProfit!=null && !Number.isFinite(metric?.marginalProfit))),
    netProfit:Boolean(sourcePartial.netProfit || chargeIncomplete)};
  const knownZeros = metricFields.filter(key=>values[key]===0 && (coverage?.empty || metric?.knownZeros?.includes(key) ||
    key==='expectedPayout' && payoutValue!=null || key==='tax' && metric?.available && !chargeIncomplete));
  return {
    ...Object.fromEntries(metricFields.map(key=>[key,finite(values[key])])),
    available:Boolean(metric?.available),
    provisional:coverageMissing || financePending || reportReview,
    coverageMissing,financePending,reportReview,schemeUnknown,expensePartial,fieldPartial,knownZeros,
    reportedNetUnits:null,reportedNetUnitsPartial:false,
    feesIncomplete,payoutComputed:Boolean(metric?.payoutComputed),
    profitProvisional:Boolean(costIncomplete || chargeIncomplete || metric?.allocationEstimated || metric?.taxReserveMonths),
    costIncomplete,chargeIncomplete,
    expensesAllocated:Boolean(metric?.expensesAllocated),
    allocationEstimated:Boolean(metric?.allocationEstimated),
    taxReserveMonths:metric?.taxReserveMonths ?? 0
  };
}

export function summaryOperatingFinance(finance,{mode='FULL',source='api'} = {}) {
  const netRevenue = cents(finance.netRevenue);
  if (netRevenue==null) return finance;
  const reportedFields = finance.fieldPartial ?? {};
  const knownZeros = new Set(finance.knownZeros || []);
  if (finance.costKnown && finance.cost===0) knownZeros.add('cost');
  const isKnown = (key,value,incomplete)=>value!=null && (value!==0 || !incomplete || knownZeros.has(key));
  const observedExpense = key=>{
    const value = cents(finance[key]);
    return isKnown(key,value,reportedFields[key] || finance.expensePartial?.[key]) ? value : null;
  };
  const group = observedExpense('marketplaceServiceGroup');
  const groupedFields = ['marketplaceServiceGroup','logistics','advertising'];
  const expenseFields = group!=null ? groupedFields : ['commission','storage','penalties','otherExpenses','feeAdjustments','logistics','advertising'];
  const knownExpenseParts = expenseFields.map(observedExpense).filter(Number.isSafeInteger);
  const canonicalExpenses = cents(finance.marketplaceExpenses);
  const canonicalPartial = Boolean(finance.feesIncomplete || reportedFields.marketplaceExpenses);
  const useCanonicalExpenses = isKnown('marketplaceExpenses',canonicalExpenses,canonicalPartial);
  const marketplaceExpenses = useCanonicalExpenses ? canonicalExpenses :
    knownExpenseParts.length ? sumSummaryCents(knownExpenseParts) : null;
  const expensePartsComplete = group!=null && knownExpenseParts.length===groupedFields.length &&
    groupedFields.every(key=>!(reportedFields[key] || finance.expensePartial?.[key]));
  const feesIncomplete = marketplaceExpenses==null || canonicalPartial || !useCanonicalExpenses && !expensePartsComplete;
  const sourceCost = cents(finance.cost);
  const costIncomplete = sourceCost==null || Boolean(finance.costIncomplete || reportedFields.cost);
  const cost = isKnown('cost',sourceCost,costIncomplete) ? sourceCost : null;
  const tax = mode==='MP' ? 0 : cents(finance.tax);
  const operatingExpenses = mode==='MP' ? 0 : cents(finance.operatingExpenses);
  const chargeIncomplete = mode!=='MP' && (tax==null || operatingExpenses==null ||
    Boolean(finance.chargeIncomplete || reportedFields.tax || reportedFields.operatingExpenses));
  const operatingSource = source==='reports' || source==='mixed' ? source : 'api';
  const usesApi = operatingSource!=='reports';
  // Unknown deductions remain unavailable as input evidence. The calculated
  // residual includes the available revenue and only the deductions observed.
  const result = operatingResultCents({netRevenue,marketplaceExpenses,cost,tax,operatingExpenses});
  if (mode==='MP') {
    knownZeros.add('tax');
    knownZeros.add('operatingExpenses');
  }
  const netIncomplete = Boolean(reportedFields.netRevenue);
  return {...finance,available:true,operatingSource,
    provisional:Boolean(finance.provisional || usesApi),financePending:Boolean(finance.financePending || usesApi),
    marketplaceExpenses:rubles(marketplaceExpenses),cost:rubles(cost),
    tax:rubles(tax),operatingExpenses:rubles(operatingExpenses),
    ...(mode==='MP' && {taxReserve:0,taxReserveMonths:0,expensesAllocated:false,allocationEstimated:false}),
    afterMarketplace:rubles(result.afterMarketplace),marginalProfit:rubles(result.marginalProfit),netProfit:rubles(result.netProfit),
    feesIncomplete,costIncomplete,chargeIncomplete,profitUnavailable:result.netProfit==null,
    profitProvisional:Boolean(finance.profitProvisional || usesApi || feesIncomplete || costIncomplete || chargeIncomplete),
    knownZeros:[...knownZeros],
    fieldPartial:{...reportedFields,marketplaceExpenses:feesIncomplete,cost:costIncomplete,
      tax:mode!=='MP' && (tax==null || Boolean(reportedFields.tax)),
      operatingExpenses:mode!=='MP' && (operatingExpenses==null || Boolean(reportedFields.operatingExpenses)),
      expectedPayout:Boolean(usesApi || reportedFields.expectedPayout),payoutAdjustments:Boolean(usesApi || reportedFields.payoutAdjustments),
      afterMarketplace:netIncomplete || feesIncomplete,
      marginalProfit:netIncomplete || feesIncomplete || costIncomplete,
      netProfit:netIncomplete || feesIncomplete || costIncomplete || chargeIncomplete}
  };
}

export function combineSummaryFinancials(months) {
  const available = months.filter(month=>month.available);
  const coverageMissing = months.some(month=>!month.available || month.coverageMissing || month.schemeUnknown ||
    (month.provisional && !month.financePending && !month.reportReview));
  const financePending = months.some(month=>month.financePending);
  const reportReview = months.some(month=>month.reportReview);
  const schemeUnknown = months.some(month=>month.schemeUnknown);
  const provisional = coverageMissing || financePending || reportReview || schemeUnknown;
  const knownZeros = new Set(available.flatMap(month=>month.knownZeros || []));
  const keepZero = key=>confirmedZeroSubtotals.has(key) || knownZeros.has(key);
  const sum = key=>{
    const sourcePartial = available.some(month=>month.fieldPartial?.[key] || month.expensePartial?.[key]);
    return knownSubtotal(available.map(month=>month[key]),sumMoney,sourcePartial,keepZero(key));
  };
  const amounts = Object.fromEntries(metricFields.map(key=>[key,sum(key)]));
  const fieldPartial = Object.fromEntries(metricFields.map(key=>[key,amounts[key].partial]));
  const totals = Object.fromEntries(metricFields.map(key=>
    [key,provisional && amounts[key].value===0 && !keepZero(key) ? null : amounts[key].value]));
  const reported = knownSubtotal(available.map(month=>month.reportedNetUnits),sumUnits,
    provisional || available.some(month=>month.reportedNetUnitsPartial),true);
  const returned = knownSubtotal(available.map(month=>month.reportedReturnUnits),sumUnits,
    provisional || available.some(month=>month.reportedReturnUnitsPartial),true);
  const reportedMoney = knownSubtotal(available.map(month=>month.reportedNetRevenue),sumMoney,
    provisional || available.some(month=>month.reportedNetRevenuePartial),true);
  const reportEvidence = available.filter(month=>Number.isFinite(month.reportedNetUnits) || Number.isFinite(month.reportedNetRevenue));
  const reportedNetRevenueMatched = reportEvidence.length>0 && reportEvidence.every(month=>Number.isFinite(month.reportedNetUnits) &&
    Number.isFinite(month.reportedNetRevenue) && (month.reportedNetRevenueMatched ||
      (!month.reportedNetUnitsPartial && !month.reportedNetRevenuePartial)));
  const feesIncomplete = available.some(month=>month.feesIncomplete);
  const costIncomplete = available.some(month=>month.costIncomplete);
  const chargeIncomplete = available.some(month=>month.chargeIncomplete);
  const profitUnavailable = totals.netProfit==null && available.some(month=>month.profitUnavailable);
  const usesApi = available.some(month=>month.operatingSource==='api' || month.operatingSource==='mixed');
  const usesReports = available.some(month=>month.operatingSource==='mixed' ||
    (month.operatingSource!=='api' && Number.isFinite(month.netRevenue)));
  return {
    ...totals,available:available.length>0,provisional,coverageMissing,financePending,reportReview,schemeUnknown,
    reportedNetUnits:reported.value,reportedNetUnitsPartial:reported.partial,fieldPartial,
    reportedReturnUnits:returned.value,reportedReturnUnitsPartial:returned.partial,
    reportedNetRevenue:reportedMoney.value,reportedNetRevenuePartial:reportedMoney.partial,reportedNetRevenueMatched,
    preferReportedSales:reportEvidence.some(month=>month.preferReportedSales),knownZeros:[...knownZeros],
    expensePartial:Object.fromEntries(sourceExpenses.map(id=>[id,fieldPartial[id]])),
    feesIncomplete,costIncomplete,chargeIncomplete,profitUnavailable,
    operatingSource:usesApi ? usesReports ? 'mixed' : 'api' : 'reports',
    payoutComputed:available.some(month=>month.payoutComputed),
    profitProvisional:available.some(month=>month.profitProvisional),
    expensesAllocated:available.some(month=>month.expensesAllocated),
    allocationEstimated:available.some(month=>month.allocationEstimated),
    taxReserveMonths:available.reduce((sum,month)=>sum+(month.taxReserveMonths ?? 0),0)
  };
}

function reportPayout(report) {
  if (report?.partialDetails?.includes('expectedPayout')) return null;
  return rubles(parseSummaryMoney(report?.expectedPayout));
}

export function summaryPayout(reports) {
  return sumMoney(reports.map(reportPayout));
}

export function summaryPayoutSubtotal(reports=[]) {
  return knownSubtotal((reports ?? []).map(reportPayout),sumMoney,false,true);
}

function reportNetUnits(report) {
  const readNumber = raw=>typeof raw==='number' ? finite(raw) : typeof raw==='string' && raw.trim() ?
    finite(Number(raw.replace(/\s/gu,'').replace(/^−/u,'-').replace(',','.'))) : null;
  const sold = readNumber(report?.sQty), rawReturned = readNumber(report?.rQty);
  if (!Number.isSafeInteger(sold) || sold<0 || !Number.isSafeInteger(rawReturned) ||
      report.partialDetails?.some(key=>key==='sQty' || key==='rQty')) return null;
  const returned = Math.abs(rawReturned);
  const documents = report.mp==='YM' ? report.ymDocuments : report.marketDocumentAmounts;
  const returnAmounts = [documents?.returns,report.realizationReturns,report.ret];
  if (returned===0 && returnAmounts.some(amount=>amount!=null &&
    String(amount).trim()!=='' && readNumber(amount)!==0)) return null;
  // Older imports could write zero quantities even when the report contained sales amounts.
  if (sold===0) {
    const net = readNumber(documents?.revenue ?? report.realizationNet);
    const returnAmount = returnAmounts.map(readNumber).find(amount=>amount!=null) ?? 0;
    const revenue = readNumber(report.rev);
    const compensation = readNumber(documents?.compensation) ?? 0;
    if (net!=null ? cents(net+Math.abs(returnAmount))>0 : revenue!=null && cents(revenue-compensation)>0) return null;
  }
  return sold-returned;
}

export function summaryReportedSalesSubtotal(reports=[],coverage) {
  if (coverage?.empty) return {value:0,partial:false};
  const coveragePartial = Boolean(coverage?.missing || coverage?.financePending || coverage?.schemeUnknown);
  return knownSubtotal((reports ?? []).map(reportNetUnits),sumUnits,coveragePartial,true);
}

export function summaryReportedNetUnits(reports,coverage) {
  const {value,partial} = summaryReportedSalesSubtotal(reports,coverage);
  return partial ? null : value;
}

const number = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const labelRate = (value,suffix='') => Number.isFinite(value) ? number.format(value)+'%'+suffix : '';
const measure = (value,unit,partial=false)=>({value:finite(value),unit,partial:Boolean(partial)});
const line = (label,value,unit='rub',partial=false)=>({label,...measure(value,unit,partial)});
const factLine = (label,fact,unit)=>line(label,fact?.value,unit,fact?.partial);
const percentage = (label,value,partial)=>line(label,value,'rate',partial);

// A separate order-value card: seller prices are never inferred from
// purchaser prices or from realized financial revenue.
export function summarySellerOrderCard(finance={},orders) {
  const actual = finance.actualOrders || {};
  const seller = actual.sellerAmount || orders?.totals?.orderedSellerRub || {};
  const buyer = (actual.priceBasis==='buyer' ? actual.amount : null) || orders?.totals?.orderedBuyerRub || {};
  const units = actual.units || orders?.totals?.orderedUnits || {};
  const fact = line('По нашей цене',finite(seller.value),'rub',Boolean(seller.partial));
  const known = Number.isFinite(fact.value);
  return {id:'sellerOrders',label:'Заказы по нашей цене',...fact,headline:fact,
    financialField:'orderedSellerRub',signedValue:fact.value,
    amountCaption:'Сумма заказов по цене продавца (до удержаний)',
    source:known ? (actual.source || 'api') : 'none',coherentSources:true,unavailableMoney:true,
    status:known ? (seller.partial ? 'По доступной части заказов' : 'По цене продавца') : 'Нет данных о цене продавца',
    quantity:line('Заказано товаров',units.value,'qty',units.partial),
    rows:[fact,factLine('По цене покупателя',buyer,'rub'),factLine('Заказано товаров',units,'qty'),
      factLine('Заказов',actual.count || orders?.totals?.orders,'number')],
    rate:percentage('',null,false),
    note:'Это стоимость заказанных товаров по нашей цене, не выкуп, не выручка и не выплата.'};
}

export function summaryScopeRates(cards,finance={}) {
  const byId = new Map(cards.map(card=>[card.id,card]));
  const money = fact=>fact?.unit==='rub' ? cents(fact.value) : null;
  return new Map(cards.map(card=>{
    if (card.id==='sellerOrders') return [card.id,{...percentage('',null,false),unavailable:true}];
    if (card.id==='orders') {
      if (Number.isFinite(card.rate?.value)) return [card.id,card.rate];
      if (finance.coherentSources) return [card.id,{...percentage('Доля отмен до отгрузки',null,true),unavailable:true}];
      const quantity = [card.headline,card.quantity,card].find(fact=>fact?.unit==='qty' && Number.isFinite(fact.value));
      const empty = !card.source && quantity?.value===0 && !quantity.partial;
      return [card.id,{...percentage('Доля отмен до отгрузки',0,!empty),unavailable:!empty,
        note:empty ? 'Заказано 0 товаров.' : 'Доля отмен недоступна. Показано 0,00%.'}];
    }
    const againstOrders = card.id==='buyout' || card.id==='returns';
    const profit = card.id==='profit';
    const base = byId.get(againstOrders ? 'orders' : 'buyout');
    const numerator = money(card), denominator = money(base);
    const label = profit ? 'Маржа от чистого выкупа' : againstOrders ? 'От суммы заказов' : 'От суммы выкупа';
    if (finance.coherentSources && againstOrders) {
      const purchased = card.quantity, ordered = base?.quantity;
      const quantityRate = card.id==='buyout' && !card.quantityBeforeReturns &&
        Number.isSafeInteger(purchased?.value) && Number.isSafeInteger(ordered?.value) && ordered.value>0 ?
        {...percentage('От количества заказанных товаров',purchased.value*100/ordered.value,purchased.partial || ordered.partial),
          basis:'units'} : null;
      if (denominator>0 && numerator!=null) {
        const value = card.id==='returns' ? Math.abs(numerator) : numerator;
        return [card.id,{...percentage(base.partial ? 'От доступной суммы заказов' : label,value*100/denominator,card.partial || base.partial),
          basis:'money',quantityRate:base.partial ? quantityRate : null,
          ...(base.partial && {note:'Сумма заказов доступна только за часть выбранного объёма либо представлена в ценах продавца.'})}];
      }
      if (quantityRate) return [card.id,{...quantityRate,note:'Доля в рублях недоступна для выбранных заказов.'}];
      if (card.referenceRate && Number.isFinite(card.referenceRate.value)) return [card.id,card.referenceRate];
      return [card.id,{...percentage(label,null,true),unavailable:true,
        note:denominator===0 ? 'Сумма заказов равна нулю.' : 'Для доли нужны сумма реальных заказов и сумма в рублях за выбранный период.'}];
    }
    if (profit) {
      if (finance.coherentSources && !finance.summaryActivitySource && !finance.profitUnavailable &&
          (numerator==null || numerator===0) && (denominator==null || denominator===0)) {
        return [card.id,{...percentage(label,0,false),note:'Сумма выкупа за выбранный период отсутствует.'}];
      }
      const financeBase = cents(finance.netRevenue);
      const sameBasis = financeBase!=null && financeBase===denominator;
      if (!sameBasis || numerator==null || !denominator) {
        return [card.id,{...percentage(label,null,true),unavailable:true,
          note:denominator===0 ? 'Сумма выкупа равна нулю.' : 'Для маржи нужны прибыль и чистый выкуп за тот же период.'}];
      }
      return [card.id,percentage(label,numerator*100/denominator,card.partial || base.partial || finance.provisional ||
        finance.feesIncomplete || finance.costIncomplete || finance.chargeIncomplete ||
        finance.fieldPartial?.netProfit || finance.fieldPartial?.netRevenue)];
    }
    if (denominator===0) {
      const note = againstOrders ? 'Сумма заказов равна нулю.' : 'Сумма выкупа равна нулю.';
      return [card.id,{...percentage(label,0,base.partial),note}];
    }
    const value = numerator!=null && denominator!=null ? numerator/denominator*100 : null;
    if (!Number.isFinite(value)) {
      if (finance.summaryActivitySource==='dot') return [card.id,{...percentage(label,null,true),unavailable:true}];
      return [card.id,{...percentage(label,0,true),unavailable:true,
        note:'Для доли нужны обе суммы в рублях. Показано 0,00%.'}];
    }
    return [card.id,percentage(label,value || 0,card.partial || base.partial)];
  }));
}

export function summaryMetricCards(finance,orders,financeNote) {
  const facts = orders?.totals ?? {};
  const dot = finance.summaryActivitySource==='dot';
  const fieldGap = key=>Boolean(finance.fieldPartial?.[key] || finance.expensePartial?.[key]);
  const requiresReview = key=>Boolean(finance.accountingIssues?.includes(key));
  const fieldProvisional = key=>finance.provisional || fieldGap(key) || requiresReview(key);
  const expenseAmount = key=>Number.isFinite(finance[key]) && expenseCardFields.has(key) ? Math.abs(finance[key]) : finance[key];
  const profitAvailable = Number.isFinite(finance.netProfit);
  const expenseGap = finance.costIncomplete || finance.chargeIncomplete || finance.feesIncomplete;
  const profitSubtotal = finance.coverageMissing || fieldGap('netProfit');
  const profitCaption = !profitAvailable ? 'Чистая прибыль' :
    expenseGap ? 'Остаток после учтённых расходов' :
    profitSubtotal ? 'Прибыль по доступным отчётам' :
    finance.financePending || finance.reportReview || finance.profitProvisional || requiresReview('netProfit') ?
      'Предварительная чистая прибыль' : 'Чистая прибыль';
  const costCaption = finance.costIncomplete ? 'Учтённая себестоимость' : 'Себестоимость чистых продаж';
  const financeRate = (key,base,label,partial=fieldProvisional(key))=>
    percentage(label,fieldGap(key) || fieldGap(base) ? null : percent(expenseAmount(key),finance[base]),partial || fieldProvisional(base));
  const financialStatus = key=>{
    if (!finance.available) return dot ? 'Нет данных DOT по фильтру' : 'Нет финансового отчёта';
    if (key==='cost' && finance.costIncomplete) return Number.isFinite(finance.cost) ? costCaption : 'Нужны количество и цена товара';
    if (key==='netProfit' && !profitAvailable) return 'Недостаточно данных для расчёта';
    if (requiresReview(key)) return 'Требует сверки';
    if (key==='netProfit' && (expenseGap || profitSubtotal)) return profitCaption;
    if (key==='tax' && finance.taxReserveMonths && Number.isFinite(finance.tax)) {
      return cents(finance.tax)===cents(finance.taxReserve) ? 'Налоговый резерв' : 'Налоги и резерв';
    }
    if (!Number.isFinite(finance[key])) return dot ? 'DOT не передал показатель' : 'Нет данных в отчётах';
    if (dot) return fieldProvisional(key) ? 'По доступным данным DOT' : 'По данным DOT';
    if (finance.reportReview) return 'Отчёт на проверке';
    if (finance.coverageMissing || fieldGap(key)) return 'Часть отчётов';
    if (finance.financePending || key==='netProfit' && finance.profitProvisional) return 'Предварительный расчёт';
    if (key==='tax' && finance.expensesAllocated && finance.tax!==0) return 'Распределено по выручке';
    if (key==='tax') return finance.tax===0 ? 'Начислений в учёте нет' : 'По учёту юрлица';
    if (finance.dated) return 'По датированным операциям';
    if (key==='expectedPayout' && finance.payoutComputed) return 'Расчёт по финотчётам';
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
  const moneyMetric = (id,label,key,headlineCaption,rate,rows,extraNote='',partial=fieldProvisional(key)) => ({
    id,label,...measure(expenseAmount(key),'rub',partial),
    financialField:key,signedValue:finance[key],
    headline:measure(expenseAmount(key),'rub',partial),headlineCaption,rate,status:financialStatus(key),
    meta:labelRate(key==='expectedPayout' ? null : rate.value,
      key==='netProfit' ? ' маржа' : key==='returns' ? ' от продаж' : ' от выручки'),rows,
    note:[financeNote,finance.reportReview ? 'В расчёте учтены отчёты на проверке.' : '',
      requiresReview(key) ? 'Проверка суммы по составляющим выявила расхождение.' : '',
      expenseCardFields.has(key) && finance[key]<0 ? 'Знак корректировки сохранён в помесячных суммах и расчёте прибыли.' : '',
      extraNote].filter(Boolean).join(' ')
  });
  const taxPartial = Boolean(fieldProvisional('tax') || finance.allocationEstimated || finance.taxReserveMonths);
  const profitPartial = fieldProvisional('netProfit') || fieldGap('netRevenue') || finance.profitProvisional || expenseGap;
  const financeValue = (label,key,magnitude=false)=>line(label,magnitude ? expenseAmount(key) : finance[key],'rub',fieldProvisional(key) ||
    (key==='netProfit' && profitPartial) || (key==='tax' && taxPartial));
  const revenue = financeValue(dot ? 'Чистая выручка по данным DOT' : finance.operatingSource==='api' ? 'Чистый выкуп по API' :
    finance.operatingSource==='mixed' ? 'Чистый выкуп по финотчётам и API' : 'Выручка по финотчётам','netRevenue');
  const byRevenue = (id,label,key,headlineCaption,extraNote='',partial=fieldProvisional(key)) => {
    const rate = financeRate(key,'netRevenue',key==='advertising' ? 'ДРР от чистой выручки' : 'Доля от чистой выручки',partial);
    const rows = [financeValue(headlineCaption,key,true)];
    if (key==='marketplaceServiceGroup' && Number.isFinite(finance.commission)) {
      rows.push(financeValue('В том числе комиссия','commission',true));
    }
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
  const buyoutRate = factLine('Доля выкупа среди товаров с известным исходом',buyout,'rate');
  const netCents = cents(finance.netRevenue), profitCents = cents(finance.netProfit);
  const margin = percentage('Маржа от чистого выкупа',!netCents || profitCents==null ?
    null : profitCents*100/netCents,profitPartial);
  const returnRate = financeRate('returns','grossSales','Доля возвратов');
  const returnUnitsSource = finance.returnUnitsSource || finance.summaryActivitySource;
  const returnQuantitySource = dot ? 'Возвращено по данным DOT' : returnUnitsSource==='api' ? 'Возвращено по данным API' :
    returnUnitsSource==='mixed' ? 'Возвращено по отчётам и API' :
    finance.dated ? 'Возвращено по датированным операциям' : 'Возвращено по финотчётам';
  const returnedGoods = line(returnQuantitySource,
    finance.reportedReturnUnits,'qty',finance.reportedReturnUnitsPartial);
  const taxRate = financeRate('tax','netRevenue','Доля налогов от чистой выручки',taxPartial);
  const payoutRate = financeRate('expectedPayout','netRevenue','Доля начислений от чистой выручки');
  const bookedTax = cents(finance.tax), reserve = cents(finance.taxReserve);
  const taxCaption = finance.taxReserveMonths ? bookedTax===reserve ? 'Расчётный налоговый резерв' :
    'Начисленные налоги и резерв' : 'Начисленные налоги';
  const taxBreakdown = finance.taxReserveMonths && reserve!=null ? [
    ...(bookedTax!=null && !fieldGap('tax') && !fieldGap('taxReserve') ?
      [line('Начисленные налоги',rubles(bookedTax-reserve),'rub',finance.provisional || finance.allocationEstimated)] : []),
    line('Налоговый резерв 6%',finance.taxReserve,'rub',true)
  ] : [];
  const taxNote = [
    finance.taxReserveMonths ? 'Резерв 6% начисляется от положительной чистой выручки юрлица за открытые месяцы без начисленного налога.' : '',
    finance.allocationEstimated ? 'Налоги распределены пропорционально выручке по доступным отчётам.' :
      finance.expensesAllocated ? 'Налоги и расходы юрлица распределяются пропорционально выручке.' : ''
  ].filter(Boolean).join(' ');
  const groupServices = Number.isFinite(finance.marketplaceServiceGroup);
  const separateServices = [['Комиссия МП','commission'],['Хранение','storage'],['Штрафы','penalties'],
    ['Прочие услуги и удержания','otherExpenses'],['Корректировки расходов','feeAdjustments']];
  const expenseBreakdown = [['Логистика','logistics'],['Реклама и продвижение','advertising'],
    ...(groupServices ? [['Комиссия и услуги','marketplaceServiceGroup']] : separateServices)]
    .filter(([,key])=>Number.isFinite(finance[key])).map(([label,key])=>financeValue(label,key));
  const expenseTotal = cents(finance.marketplaceExpenses);
  const listedExpenses = expenseBreakdown.reduce((sum,row)=>sum+cents(row.value),0);
  if (!finance.feesIncomplete && !fieldGap('marketplaceExpenses') && expenseTotal!=null && expenseTotal!==listedExpenses) {
    expenseBreakdown.push(line('Расходы без разбивки',rubles(expenseTotal-listedExpenses),'rub',finance.provisional));
  }
  const payoutAdjustment = cents(finance.payoutAdjustments);
  const payoutRows = payoutAdjustment ? [financeValue('Корректировки к перечислению','payoutAdjustments')] : [];
  if (dot && Number.isFinite(finance.receivedPayout)) payoutRows.push(financeValue('Фактически поступило','receivedPayout'));
  const payout = financeValue('Начислено к перечислению','expectedPayout');
  const feeTotal = financeValue(finance.feesIncomplete ? 'Учтённые расходы площадок' : 'Итого расходы площадок','marketplaceExpenses');
  const profitNote = [
    expenseGap && profitAvailable ? 'Остаток рассчитан за вычетом известных расходов, себестоимости и начислений. Полная прибыль и маржа могут отличаться.' : '',
    finance.operatingSource==='api' || finance.operatingSource==='mixed' ? 'Суммы по API предварительные до сверки с финотчётами.' : '',
    finance.costIncomplete ? 'В отчётах не хватает подтверждённой себестоимости.' : '',
    finance.feesIncomplete ? 'Полная сумма расходов маркетплейсов не подтверждена.' : '',
    finance.chargeIncomplete ? 'В расчёт вошли доступные начисления налогов и расходы юрлица.' : '',
    dot && finance.fieldPartial?.incomeAdjustments ? 'Корректировки выплат должны быть классифицированы отдельно от прибыли.' : '',
    finance.coverageMissing ? 'Финансовые отчёты за выбранный период неполные.' : '',
    (finance.allocationEstimated || finance.taxReserveMonths) ? 'Расчёт включает распределение расходов или налоговый резерв.' : '',
    finance.expensesAllocated ? 'Налоги и расходы юрлица распределены пропорционально выручке.' : ''
  ].filter(Boolean).join(' ');
  return [
    orderMetric('orders','Заказы',facts.orderedBuyerRub,orderUnits,'',[
      factLine('Заказов',facts.orders,'number'),factLine('Заказано товаров',orderUnits,'qty'),
      factLine('По цене покупателя',facts.orderedBuyerRub,'rub'),factLine('По нашей цене',finance.actualOrders?.sellerAmount || facts.orderedSellerRub,'rub'),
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
    {...moneyMetric('returns','Возвраты','returns',dot ? 'Возвраты по данным DOT' : 'Возвраты по финотчётам',returnRate,
      [financeValue('Продажи до возвратов','grossSales'),financeValue(dot ? 'Возвраты по данным DOT' : 'Возвраты по финотчётам','returns',true),
        ...(Number.isFinite(returnedGoods.value) ? [returnedGoods] : []),returnRate]),quantity:returnedGoods},
    groupServices ? byRevenue('commission','Комиссия и услуги','marketplaceServiceGroup','Комиссия и услуги по финотчётам') :
      byRevenue('commission','Комиссия','commission','Комиссия по финотчётам',
        Number.isFinite(finance.commission) ? '' : 'В финотчётах может отсутствовать отдельная сумма комиссии.'),
    byRevenue('logistics','Логистика','logistics','Логистика по финотчётам'),
    byRevenue('cost','Себестоимость','cost',costCaption,finance.costIncomplete ? 'Полная себестоимость по отчётам недоступна.' : ''),
    byRevenue('advertising','Реклама','advertising','Расходы на продвижение'),
    moneyMetric('tax','Налоги','tax',taxCaption,taxRate,
      [financeValue(taxCaption,'tax',true),...taxBreakdown,revenue,taxRate],taxNote,taxPartial),
    moneyMetric('payout','К выплате','expectedPayout','Начислено к перечислению',payoutRate,
      [revenue,feeTotal,...payoutRows,payout,payoutRate],
      (finance.payoutComputed ? 'При отсутствии отдельного начисления использованы чистая выручка и расходы МП по отчёту. ' : '')+
        'Зачисления на счёт отражаются в ДДС.'),
    moneyMetric('profit','Чистая прибыль','netProfit',profitCaption,margin,[
      revenue,feeTotal,...expenseBreakdown,financeValue('После расходов площадок','afterMarketplace'),
      financeValue(finance.costIncomplete ? costCaption : 'Себестоимость','cost'),
      ...(dot ? [financeValue('Операционные корректировки (сверено)','incomeAdjustments')] : []),
      financeValue('Маржинальная прибыль','marginalProfit'),
      financeValue('Налоги','tax'),financeValue('Расходы юрлица','operatingExpenses'),
      ...(profitAvailable ? [financeValue(profitCaption,'netProfit'),margin] : [])],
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
  const partialHistory = Boolean(orders?.coverage?.missing || orders?.coverage?.schemeIncomplete);
  const total = (rows,field)=>{
    const facts = rows.map(row=>row[field]);
    const known = facts.filter(fact=>Number.isFinite(fact?.value));
    const amounts = known.map(fact=>fact.value);
    const value = field.endsWith('Rub') ? sumMoney(amounts) : amounts.length ? amounts.reduce((sum,amount)=>sum+amount,0) : null;
    const partial = partialHistory || known.length!==facts.length || known.some(fact=>fact.partial);
    return {value:partial && value===0 ? null : value,partial};
  };
  return [...byDate].sort(([a],[b])=>b.localeCompare(a))
    .map(([date,rows])=>({date,...Object.fromEntries(Object.entries(fields).map(([key,field])=>[key,total(rows,field)]))}));
}
