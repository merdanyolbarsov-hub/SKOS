import {operatingResultCents,parseSummaryMoney,summaryRubles} from './summary-accounting.mjs?v=20261220-operating-profit';

const moneyFields = ['grossSales','returns','netRevenue','marketplaceExpenses','advertising','afterMarketplace','cost','marginalProfit'];
const percentFields = ['netShare','returnRate','expenseRate','advertisingRate','costRate','margin'];

function cents(value) {
  return Number.isFinite(value) ? parseSummaryMoney(value) : null;
}

const rubles = summaryRubles;
const money = value => rubles(cents(value));
const sum = values => values.reduce((total,value)=>total+value,0);

function percent(value,total) {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total<=0) return null;
  const ratio = value/total*100;
  return Number.isFinite(ratio) ? ratio : null;
}

export {cents,rubles,percent};

function expensePart(id,label,value,partial = false) {
  return {id,label,value,partial:Boolean(partial)};
}

function expenseParts(row,details = {}) {
  if (!row.available || row.marketplaceExpenses==null) return [];
  const knownExpense = (id,label,value)=>{
    const detail = details[id];
    const observed = money(detail?.total);
    return detail?.partial ? expensePart(id,label,observed || null,true) : expensePart(id,label,value);
  };
  const parts = [knownExpense('advertising','Реклама',row.advertising),knownExpense('logistics','Логистика',row.logistics)];
  const knownDetails = [
    ['commission','Комиссия',details.commission], ['storage','Хранение',details.storage],
    ['penalties','Штрафы',details.penalties], ['other','Прочие расходы',details.other ?? details.otherExpenses]
  ].flatMap(([id,label,detail])=>{
    const value = money(typeof detail==='number' ? detail : detail?.total);
    return value==null ? [] : [expensePart(id,label,detail?.partial && value===0 ? null : value,detail?.partial)];
  });
  if (knownDetails.length) {
    if (!knownDetails.some(part=>part.id==='commission')) parts.push(expensePart('commission','Комиссия',null));
    parts.push(...knownDetails);
  } else if (row.advertising==null || row.logistics==null) parts.push(expensePart('commission','Комиссия',null));
  else parts.push(expensePart('commission','Комиссия и услуги',row.services));
  const hasOther = parts.some(part=>part.id==='other');
  const assigned = sum(parts.map(part=>cents(part.value) ?? 0));
  const remainder = rubles(cents(row.marketplaceExpenses)-assigned);
  const incompleteSplit = parts.some(part=>part.partial || part.value==null);
  if (incompleteSplit) {
    if (remainder) parts.push(expensePart('unallocated','Расходы без разбивки',remainder));
  } else if (remainder || !hasOther) {
    parts.push(expensePart(hasOther ? 'adjustment' : 'other',
      hasOther ? 'Нераспределённые услуги и корректировки' : 'Прочие услуги и корректировки',remainder));
  }
  return parts.map(part=>({...part,sourcePartial:part.partial,share:percent(part.value,row.netRevenue),
    expenseShare:percent(part.value,row.marketplaceExpenses),partial:row.partial || part.partial}));
}

function chartMetric(raw) {
  if (!raw) return null;
  const {id,market,label,fullLabel,period,future,selected,costIncomplete} = raw;
  const stats = raw.stats || {}, coverage = raw.coverage || {};
  const empty = Boolean(coverage.empty);
  const available = Boolean(coverage.available ?? (empty || stats.reportCount>0));
  const partial = Boolean(coverage.missing || coverage.partial || coverage.schemeUnknown);
  const read = value => available ? empty ? 0 : money(value) : null;
  const expenseDetails = empty ? {} : raw.expenseDetails ?? {};
  const confirmed = (detail,value)=>detail===undefined ? value : detail.partial ? null : detail.total;
  const [grossSales,returns,netRevenue,marketplaceExpenses,advertising,logistics,services,reportedCost] = [
    stats.grossSales,stats.ret,stats.rev,stats.mpFee,
    confirmed(expenseDetails.advertising,stats.ads),confirmed(expenseDetails.logistics,stats.log),stats.com,stats.cogs
  ].map(read);
  const incomplete = available && !empty && (Boolean(costIncomplete) || reportedCost==null);
  const cost = available ? reportedCost ?? 0 : null;
  const feesIncomplete = !empty && Boolean(stats.feesIncomplete || marketplaceExpenses==null);
  const fieldPartial = empty ? {} : {...stats.fieldPartial};
  const payoutPartial = !empty && Boolean(stats.payoutPartial);
  const expectedPayout = read(stats.expectedPayout);
  const payoutAdjustments = read(stats.payoutAdjustments);
  const expenseBaseIncomplete = Boolean(fieldPartial.netRevenue || feesIncomplete);
  const marginIncomplete = expenseBaseIncomplete || incomplete;
  const computed = operatingResultCents({netRevenue:cents(netRevenue),marketplaceExpenses:cents(marketplaceExpenses),
    cost:cents(cost)});
  const afterMarketplace = expenseBaseIncomplete ? null : rubles(computed.afterMarketplace);
  const marginalProfit = marginIncomplete ? null : rubles(computed.marginalProfit);
  const partialAfterMarketplace = expenseBaseIncomplete ? read(stats.partialAfterMarketplace) : null;
  const partialMarginalProfit = marginIncomplete ? read(stats.partialMarginalProfit ??
    (!expenseBaseIncomplete ? rubles(computed.marginalProfit) : null)) : null;
  const row = {id:id ?? market,market:market ?? id,label,fullLabel,period,year:raw.year ?? period?.slice(0,4),
    month:raw.month ?? period?.slice(5,7),future:Boolean(future),selected:Boolean(selected),available,empty,partial,
    financeSubset:Boolean(coverage.financeSubset),costIncomplete:incomplete,
    costKnown:empty || Boolean(stats.costKnown) || reportedCost!=null && (!incomplete || reportedCost!==0),
    grossSales,returns,netRevenue,marketplaceExpenses,
    advertising,logistics,services,afterMarketplace,partialAfterMarketplace,cost,marginalProfit,partialMarginalProfit,
    fieldPartial:{...fieldPartial,marketplaceExpenses:feesIncomplete,afterMarketplace:expenseBaseIncomplete,
      cost:incomplete,marginalProfit:marginIncomplete},
    expectedPayout,payoutAdjustments,payoutPartial,payoutComputed:!empty && Boolean(stats.payoutComputed),
    payoutAdjustmentsPartial:!empty && Boolean(stats.payoutAdjustmentsPartial),
    feesIncomplete,
    compensation:read(stats.compensation),discounts:read(stats.discounts),reconciliation:read(stats.reconciliation),
    revenue:netRevenue,profit:marginalProfit,
    netShare:fieldPartial.netRevenue || fieldPartial.grossSales ? null : percent(netRevenue,grossSales),
    returnRate:fieldPartial.returns || fieldPartial.grossSales ? null : percent(returns,grossSales),
    expenseRate:percent(marketplaceExpenses,netRevenue),advertisingRate:percent(advertising,netRevenue),
    costRate:incomplete ? null : percent(cost,netRevenue),margin:percent(marginalProfit,netRevenue)};
  return {...row,parts:expenseParts(row,expenseDetails)};
}

function comparePeriods(current,previous) {
  return Object.fromEntries([...moneyFields,...percentFields].map(field=>{
    const value = current?.[field] ?? null, prior = previous?.[field] ?? null;
    const isMoney = moneyFields.includes(field);
    const knownPrior = prior!=null && !previous.partial && !previous.fieldPartial?.[field];
    const comparable = value!=null && knownPrior && !current.partial && !current.fieldPartial?.[field];
    const delta = comparable ? isMoney ? rubles(cents(value)-cents(prior)) : value-prior : null;
    return [field,{current:value,previous:prior,delta,ratio:isMoney ? percent(delta,prior) : null,knownPrior}];
  }));
}

function makeDonut(parts,total,complete) {
  let reason = '';
  if (!complete || parts.some(part=>part.value==null || part.partial)) reason = 'incomplete';
  else if (!(total>0)) reason = 'nonpositive';
  else if (parts.some(part=>part.value<0)) reason = 'negative';
  return {drawable:!reason,reason,total,parts:parts.map(part=>{
    const compositionShare = reason ? null : percent(part.value,total);
    return {...part,...(Object.hasOwn(part,'expenseShare') ? {expenseShare:compositionShare} : {share:compositionShare})};
  })};
}

function marketplaceTotal(rows,field,company) {
  if (company) {
    return company.available && !company.partial ? company[field] : null;
  }
  if (!rows.length || rows.some(row=>!row.available || row.partial || row[field]==null)) return null;
  return rubles(sum(rows.map(row=>cents(row[field]))));
}

function marketplaceDonut(rows,field,total,oneMarketSelected) {
  const parts = rows.map(row=>({...expensePart(row.id,row.label,row[field],row.partial),market:row.market}));
  const complete = !oneMarketSelected && total!=null && rows.length>0 && !parts.some(part=>part.value==null) &&
    cents(total)===sum(parts.map(part=>cents(part.value)));
  return makeDonut(parts,total,complete);
}

function periodGrossShares(periods) {
  const inPeriod = periods.filter(row=>row && !row.future);
  const grossTotal = rubles(sum(inPeriod.map(row=>cents(row.grossSales) ?? 0)));
  const grossSharePartial = inPeriod.some(row=>row.grossSales==null || row.partial);
  return periods.map(row=>row && {...row,grossShare:percent(row.grossSales,grossTotal),grossSharePartial});
}

/** Money amounts are in rubles. Percent fields use percentage points (25 means 25%). */
export function buildSummaryChartData({periods = [],previousPeriods = [],current = null,previous = null,
  markets = [],previousMarkets = [],company = null} = {}) {
  const currentMetric = chartMetric(current), previousMetric = chartMetric(previous);
  const priorMetrics = periodGrossShares(previousPeriods.map(chartMetric));
  const monthly = periodGrossShares(periods.map(chartMetric)).map((row,index)=>row && {...row,
    comparison:comparePeriods(row,priorMetrics[index])});

  const marketMetrics = markets.map(chartMetric).filter(Boolean);
  const previousMarketplaces = previousMarkets.map(chartMetric).filter(Boolean);
  const priorByMarket = new Map(previousMarketplaces.map(row=>[row.market,row]));
  const companyMetric = chartMetric(company);
  const marketGross = marketplaceTotal(marketMetrics,'grossSales',companyMetric);
  const marketRevenue = marketplaceTotal(marketMetrics,'netRevenue',companyMetric);
  const marketProfit = marketplaceTotal(marketMetrics,'marginalProfit',companyMetric);
  const marketplaces = marketMetrics.map(row=>{
    const comparison = comparePeriods(row,priorByMarket.get(row.market));
    return {...row,comparison,previousProfit:comparison.marginalProfit.previous,profitDelta:comparison.marginalProfit.delta,
      grossShare:row.partial ? null : percent(row.grossSales,marketGross),
      revenueShare:row.partial ? null : percent(row.netRevenue,marketRevenue),
      profitShare:row.partial ? null : percent(row.marginalProfit,marketProfit)};
  });
  const oneMarketSelected = Boolean(companyMetric && marketMetrics.length===1);
  const total = currentMetric?.marketplaceExpenses ?? null, parts = currentMetric?.parts || [];
  const expenseDonut = makeDonut(parts,total,total!=null && !currentMetric.partial && parts.length>0);
  return {periods:monthly,previousPeriods:priorMetrics,current:currentMetric,previous:previousMetric,
    comparison:comparePeriods(currentMetric,previousMetric),expenses:{total,parts,donut:expenseDonut},
    markets:marketplaces,marketplaces,previousMarketplaces,company:companyMetric,
    marketDonuts:{netRevenue:marketplaceDonut(marketplaces,'netRevenue',marketRevenue,oneMarketSelected),
      marginalProfit:marketplaceDonut(marketplaces,'marginalProfit',marketProfit,oneMarketSelected)}};
}
