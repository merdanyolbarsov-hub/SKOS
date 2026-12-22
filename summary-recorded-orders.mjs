import {parseSummaryMoney,summaryRubles,sumSummaryCents} from './summary-accounting.mjs?v=dot-three-accounts-1';

const moneyFields = ['orderedBuyerRub','placedBuyerRub','orderBuyerRub','ordersRub','orderedRub','placedRub',
  'orderAmount','ordersAmount','orderSum'];
const unitFields = ['orderedUnits','placedUnits','ordersUnits','orderedQty','placedQty','ordersQty','orderQuantity'];

function itemCount(value) {
  const text = typeof value==='string' || typeof value==='number' ? String(value).replace(/\s/gu,'') : '';
  if (!/^\d+(?:[.,]0+)?$/u.test(text)) return null;
  const quantity = Number(text.replace(',','.'));
  return Number.isSafeInteger(quantity) ? quantity : null;
}

function reportField(report,fields,read) {
  for (const key of fields) {
    const value = read(report[key]);
    if (value!=null && value>=0) return {value,partial:Boolean(report.partialDetails?.includes(key))};
  }
  return {value:null,partial:true};
}

export function recordedSummaryOrders(report) {
  const rubles = reportField(report,moneyFields,parseSummaryMoney);
  const units = reportField(report,unitFields,itemCount);
  return {reportedOrderRub:summaryRubles(rubles.value),reportedOrderUnits:units.value,reportedOrderBasis:'orders',
    reportedOrderRubPartial:rubles.partial,reportedOrderUnitsPartial:units.partial,
    reportedOrderRubMatched:rubles.value!=null && units.value!=null};
}

export function recordedSummaryGrossOrders(sales) {
  const rubles = summaryRubles(sales?.gross);
  const units = Number.isSafeInteger(sales?.soldUnits) ? sales.soldUnits : null;
  return {reportedGrossOrderRub:rubles,reportedGrossOrderUnits:units,
    reportedGrossOrderRubPartial:rubles==null || Boolean(sales?.fieldPartial?.grossSales),
    reportedGrossOrderUnitsPartial:units==null || Boolean(sales?.fieldPartial?.soldUnits),
    reportedGrossOrderRubMatched:rubles!=null && units!=null};
}

export function combineRecordedSummaryOrders(rows,coverageMissing=false) {
  const measure = (key,read,write)=>{
    const values = rows.map(row=>read(row[key])).filter(Number.isSafeInteger);
    const value = values.length ? sumSummaryCents(values) : null;
    const partial = value==null || coverageMissing || values.length!==rows.length || rows.some(row=>row[key+'Partial']);
    return {[key]:write(value),[key+'Partial']:partial};
  };
  const combine = prefix=>{
    const rubKey = prefix+'Rub', unitKey = prefix+'Units', matchedKey = rubKey+'Matched';
    const observed = rows.filter(row=>Number.isFinite(row[rubKey]) || Number.isFinite(row[unitKey]));
    return {...measure(rubKey,parseSummaryMoney,summaryRubles),...measure(unitKey,itemCount,value=>value),
      [matchedKey]:observed.length>0 && observed.every(row=>row[matchedKey])};
  };
  return {...combine('reportedOrder'),...combine('reportedGrossOrder'),reportedOrderBasis:'orders'};
}

const unknown = {value:null,partial:true};

function detectedSource(...sources) {
  const present = [...new Set(sources.filter(Boolean))];
  return present.length>1 ? 'mixed' : present[0] || '';
}

export function summaryActualOrders(api,recorded,archive) {
  const totals = api?.totals || {};
  const pick = candidates=>{
    const known = candidates.filter(({fact})=>Number.isFinite(fact?.value));
    return known.find(({fact})=>!fact.partial) || known.find(({fact})=>fact.value>0) || known[0] || {fact:unknown,source:''};
  };
  // The seller price is useful when the marketplace has not provided a buyer price.
  const seller = totals.orderedSellerRub && {...totals.orderedSellerRub,partial:true};
  const amount = pick([
    {fact:totals.orderedBuyerRub,source:'api',priceBasis:'buyer'},
    {fact:{value:recorded?.reportedOrderRub,partial:recorded?.reportedOrderRubPartial},source:'reports',priceBasis:'declared'},
    {fact:archive?.orderedBuyerRub,source:'archive',priceBasis:'buyer'},
    {fact:seller,source:'api',priceBasis:'seller'}
  ]);
  const units = pick([
    {fact:totals.orderedUnits,source:'api'},
    {fact:{value:recorded?.reportedOrderUnits,partial:recorded?.reportedOrderUnitsPartial},source:'reports'},
    {fact:archive?.orderedUnits,source:'archive'}
  ]);
  const {cancelledBeforeDispatch,orderedUnits} = totals;
  const cancellationRate = units.source==='api' && orderedUnits?.value>0 && Number.isFinite(cancelledBeforeDispatch?.value) ?
    {value:cancelledBeforeDispatch.value*100/orderedUnits.value,partial:orderedUnits.partial || cancelledBeforeDispatch.partial} : null;
  return {amount:amount.fact,sellerAmount:totals.orderedSellerRub || unknown,units:units.fact,source:detectedSource(amount.source,units.source),
    priceBasis:amount.priceBasis,count:totals.orders || unknown,cancellationRate};
}

export function combineSummaryActualOrders(rows) {
  const subtotal = (key,read,write)=>{
    const facts = rows.map(row=>row?.[key] || unknown);
    const values = facts.map(fact=>read(fact.value)).filter(Number.isSafeInteger);
    const value = values.length ? write(sumSummaryCents(values)) : null;
    return {value,partial:value==null || values.length!==facts.length || facts.some(fact=>fact.partial)};
  };
  const priceBasis = [...new Set(rows.map(row=>row?.priceBasis).filter(Boolean))];
  const amount = subtotal('amount',parseSummaryMoney,summaryRubles);
  if (priceBasis.length>1) amount.partial = true;
  return {amount,sellerAmount:subtotal('sellerAmount',parseSummaryMoney,summaryRubles),units:subtotal('units',itemCount,value=>value),
    source:detectedSource(...rows.map(row=>row?.source)),priceBasis:priceBasis.length>1 ? 'mixed' : priceBasis[0]};
}
