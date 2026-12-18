import {parseSummaryMoney,summaryRubles,sumSummaryCents} from './summary-accounting.mjs?v=20261220-operating-profit';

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
