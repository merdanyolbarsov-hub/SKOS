import {cents,percent,rubles} from './summary-chart-data.mjs?v=20261220-operating-profit';
import {roundSummaryFraction,sumSummaryCents} from './summary-accounting.mjs?v=20261220-operating-profit';

const TAX_RESERVE_RATE = 0.06;

function totalCents(values) {
  return values.length ? sumSummaryCents(values) : null;
}

function allocateCharge(value,record) {
  if (value==null || value===0 || record.fullScope) return {amount:value,estimated:false};
  const weighted = record.allocationRevenue!=null || record.allocationTotalRevenue!=null;
  const selected = cents(weighted ? record.allocationRevenue : record.scopedRevenue);
  const total = cents(weighted ? record.allocationTotalRevenue : record.totalRevenue);
  const estimated = record.totalRevenueComplete===false;
  if (record.revenueComplete===false || (estimated && !(weighted && record.allowProvisionalAllocation===true)) ||
      selected==null || total==null || total<=0 || selected<0 || selected>total) {
    return {amount:null,estimated:false};
  }
  const slices = record.allocationSlices ? record.allocationSlices.map(({before,weight})=>[cents(before),cents(weight)]) :
    [[record.allocationBeforeRevenue==null ? 0 : cents(record.allocationBeforeRevenue),selected]];
  let previousEnd = 0, weightSum = 0, amount = 0;
  for (const [before,weight] of slices) {
    if (before==null || weight==null || before<previousEnd || weight<0 || weight>total-before) return {amount:null,estimated:false};
    previousEnd = before+weight;
    weightSum += weight;
    const end = roundSummaryFraction(value,previousEnd,total), start = roundSummaryFraction(value,before,total);
    if (end==null || start==null) return {amount:null,estimated:false};
    amount += end-start;
  }
  return weightSum===selected ? {amount,estimated} : {amount:null,estimated:false};
}

function calculateCharges(record) {
  const revenue = cents(record.scopedRevenue);
  const booked = record.taxRecorded ? cents(record.tax) : record.taxRecorded===false ? 0 : null;
  const needsReserve = !record.bookedTaxesOnly && !record.closed && booked===0 && record.revenueComplete!==false && revenue!=null;
  const reserveBase = record.fullScope ? revenue : cents(record.totalRevenue);
  const pooledReserve = needsReserve && reserveBase!=null ? cents(rubles(Math.max(0,reserveBase))*TAX_RESERVE_RATE) : null;
  const tax = allocateCharge(needsReserve ? pooledReserve : record.bookedTaxesOnly || record.closed || booked ? booked : null,record);
  const hasReserve = needsReserve && tax.amount!=null;
  const reserve = hasReserve ? tax.amount : 0;
  const expenses = allocateCharge(cents(record.expenses),record);
  return {tax:tax.amount,reserve,hasReserve,expenses:expenses.amount,estimated:tax.estimated || expenses.estimated ||
    (hasReserve && !record.fullScope && record.totalRevenueComplete===false),
    allocated:!record.fullScope && Boolean(expenses.amount || tax.amount)};
}

function scopeCharges(rows,metric) {
  const knownRevenue = totalCents(rows.map(row=>row.revenueComplete===false ? null : cents(row.scopedRevenue)));
  const charges = rows.map(calculateCharges);
  const tax = totalCents(charges.map(row=>row.tax));
  const expenses = totalCents(charges.map(row=>row.expenses));
  const reserveMonths = charges.filter(row=>row.hasReserve).length;
  const revenueMatches = knownRevenue!=null && knownRevenue===cents(metric.netRevenue);
  return {tax,taxReserve:totalCents(charges.map(row=>row.reserve)),taxReserveMonths:reserveMonths,
    expenses,allocated:charges.some(row=>row.allocated),estimated:charges.some(row=>row.estimated),revenueMatches,
    knownCosts:totalCents(charges.map(row=>(row.tax ?? 0)+(row.expenses ?? 0))),
    incomplete:!revenueMatches || tax==null || expenses==null};
}

function waterfall(row,charges) {
  const gross = cents(row.grossSales), returns = cents(row.returns);
  const revenue = cents(row.netRevenue), expenses = cents(row.marketplaceExpenses);
  const commissionPart = row.parts?.find(part=>part.id==='commission' && part.label==='Комиссия' && !(part.sourcePartial ?? part.partial));
  const commission = cents(commissionPart?.value);
  const logistics = cents(row.logistics), advertising = cents(row.advertising);
  const corrections = [gross,returns,revenue].every(value=>value!=null) ? revenue-gross+returns : null;
  const otherKnown = expenses!=null;
  const other = otherKnown ? expenses-(logistics ?? 0)-(advertising ?? 0)-(commission ?? 0) : null;
  const includedInOther = value=>value==null && otherKnown;
  const otherLabel = [commission,logistics,advertising].some(includedInOther) ? 'Услуги и прочие расходы МП' : 'Прочие расходы МП';
  const cost = row.costIncomplete && !row.costKnown ? null : cents(row.cost);
  const taxesAndExpenses = totalCents([charges.tax,charges.expenses]);
  const subtract = amount=>amount==null ? null : -amount || 0;
  let previous = null;
  const step = (id,label,kind,value,base,note = '',includedInOther = false)=>{
    const from = kind==='total' ? 0 : previous;
    const to = value==null ? null : kind==='total' ? value : from==null ? null : from+value;
    if (!includedInOther) previous = to;
    return {id,label,kind,value:rubles(value),share:percent(value,base),running:rubles(to),from:rubles(from),
      to:rubles(to),partial:Boolean(row.partial || row.fieldPartial?.[id] || id==='otherExpenses' && row.feesIncomplete),note};
  };
  return [step('grossSales','Продажи до возвратов','total',gross,gross),
    step('returns','Возвраты','delta',subtract(returns),revenue),
    ...(corrections ? [step('revenueAdjustments','Корректировки выручки','delta',corrections,revenue)] : []),
    step('netRevenue','Чистая выручка','total',revenue,revenue),
    step('commission','Комиссия МП','delta',subtract(commission),revenue,
      includedInOther(commission) ? 'Включена в услуги и прочие расходы МП.' : '',includedInOther(commission)),
    step('logistics','Прямая и обратная логистика','delta',subtract(logistics),revenue,
      includedInOther(logistics) ? 'Включена в услуги и прочие расходы МП.' : '',includedInOther(logistics)),
    step('advertising','Реклама и продвижение','delta',subtract(advertising),revenue,
      includedInOther(advertising) ? 'Включено в услуги и прочие расходы МП.' : '',includedInOther(advertising)),
    step('otherExpenses',otherLabel,'delta',subtract(other),revenue),
    step('afterMarketplace','После расходов площадок','total',cents(row.afterMarketplace),revenue),
    step('cost','Себестоимость','delta',subtract(cost),revenue,
      row.costIncomplete ? 'Себестоимость подтверждена частично.' : ''),
    step('marginalProfit','Маржинальная прибыль площадок','total',cents(row.marginalProfit),revenue),
    step('taxAndExpenses','Налоги и расходы юрлица','delta',subtract(taxesAndExpenses),revenue,
      [charges.taxReserveMonths ? '(резерв 6%)' : '',charges.estimated ? 'Распределено по доступным отчётам' : ''].filter(Boolean).join(' · ')),
    step('netProfit','Чистая прибыль','total',cents(row.netProfit),revenue)];
}

function calculateRow(metric,readChargeRows) {
  if (!metric) return null;
  const rows = !metric.future ? readChargeRows(metric) || [] : [];
  const charges = scopeCharges(rows,metric);
  const verified = !metric.partial || metric.financeSubset;
  const base = metric.available && verified && !metric.future ? cents(metric.marginalProfit) : null;
  const netProfit = base!=null && !charges.incomplete ?
    rubles(totalCents([base,-charges.tax,-charges.expenses])) : null;
  const partialBase = netProfit==null && metric.available && verified && !metric.future ?
    cents(metric.marginalProfit ?? metric.partialMarginalProfit) : null;
  const profitBeforeUnallocatedCharges = charges.revenueMatches && partialBase!=null ?
    rubles(totalCents([partialBase,-(charges.knownCosts ?? 0)])) : null;
  const journalOnly = !metric.available && rows.some(row=>row.taxRecorded || Number.isFinite(row.expenses) && row.expenses!==0);
  const row = {...metric,available:metric.available || journalOnly,journalOnly,netProfit,
    netMargin:percent(netProfit,metric.netRevenue),tax:rubles(charges.tax),
    taxReserve:rubles(charges.taxReserve),taxReserveMonths:charges.taxReserveMonths,operatingExpenses:rubles(charges.expenses),
    chargeIncomplete:charges.incomplete,expensesAllocated:charges.allocated,allocationEstimated:charges.estimated,
    fieldPartial:{...metric.fieldPartial,netProfit:netProfit==null && profitBeforeUnallocatedCharges!=null ||
      Boolean(metric.fieldPartial?.marginalProfit || charges.incomplete)},
    profitBeforeUnallocatedCharges};
  return {...row,waterfall:waterfall(row,charges)};
}

function compare(current,previous,field) {
  const value = current?.[field] ?? null, prior = previous?.[field] ?? null;
  const money = field==='netProfit';
  const delta = value==null || prior==null || current.partial || previous.partial || current.allocationEstimated || previous.allocationEstimated ? null :
    money ? rubles(cents(value)-cents(prior)) : value-prior;
  return {current:value,previous:prior,delta,ratio:money ? percent(delta,Math.abs(prior)) : null,knownPrior:prior!=null};
}

function profitComparisons(current,previous) {
  return {netProfit:compare(current,previous,'netProfit'),netMargin:compare(current,previous,'netMargin')};
}

function marketProfitDonut(marketplaces,current,company) {
  const actual = marketplaces.filter(row=>row.available);
  const parts = actual.map(row=>({id:row.id,market:row.market,label:row.label,value:row.netProfit,
    partial:row.partial || row.allocationEstimated || row.costIncomplete}));
  const sum = totalCents(parts.map(row=>cents(row.value)));
  const oneMarket = company && current?.market && current.market!=='ALL';
  const publishedCompany = cents(company?.netProfit);
  const companyMismatch = company && (publishedCompany==null || publishedCompany!==sum);
  const partial = actual.length!==marketplaces.length || parts.some(row=>row.partial) || Boolean(company?.partial);
  const reason = oneMarket || sum==null || companyMismatch ? 'incomplete' :
    sum<=0 ? 'nonpositive' : parts.some(row=>row.value<0) ? 'negative' : '';
  return {drawable:!reason,reason,total:rubles(sum),partial,parts:parts.map(part=>({...part,
    share:reason ? null : percent(part.value,rubles(sum))}))};
}

/** Charge records contain rubles for one organization and calendar month each. */
export function buildExecutiveSummary(chartData,readChargeRows = ()=>[]) {
  const calculate = row=>calculateRow(row,readChargeRows);
  const current = calculate(chartData.current), previous = calculate(chartData.previous);
  const previousPeriods = chartData.previousPeriods.map(calculate);
  const periods = chartData.periods.map((metric,index)=>{
    const row = calculate(metric);
    return row && {...row,comparison:{...row.comparison,...profitComparisons(row,previousPeriods[index])}};
  });
  const company = calculate(chartData.company);
  const previousMarketplaces = (chartData.previousMarketplaces || []).map(calculate);
  const previousByMarket = new Map(previousMarketplaces.map(row=>[row.market,row]));
  const marketplaces = chartData.marketplaces.map(metric=>{
    const row = calculate(metric);
    return {...row,displayProfit:row.netProfit,displayMargin:row.netMargin,
      profitBasis:row.allocationEstimated ? 'По доступным отчётам и пропорциональному распределению' : 'Чистая прибыль',
      profitShare:percent(row.netProfit,company?.netProfit),
      profitSharePartial:Boolean(row.partial || company?.partial || row.allocationEstimated || company?.allocationEstimated ||
        row.costIncomplete || company?.costIncomplete),
      comparison:{...row.comparison,...profitComparisons(row,previousByMarket.get(row.market))}};
  });
  return {...chartData,current,previous,periods,previousPeriods,company,marketplaces,previousMarketplaces,markets:marketplaces,
    comparison:{...chartData.comparison,...profitComparisons(current,previous)},
    marketDonuts:{...chartData.marketDonuts,netProfit:marketProfitDonut(marketplaces,current,company)}};
}
