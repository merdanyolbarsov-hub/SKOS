import {operatingResultCents,parseSummaryMoney as money,summaryRubles as rubles,sumSummaryCents as total}
  from './summary-accounting.mjs?v=20261220-operating-profit';
import './marketplace-finance-period.js?v=20261220-summary-kernel';
import './report-quantities.js?v=20261222-return-reasons';
import {combineRecordedSummaryOrders,recordedSummaryGrossOrders} from './summary-recorded-orders.mjs?v=20261222-return-reasons';

const units = value=>{
  if (typeof value!=='string' && typeof value!=='number') return null;
  const text = String(value).replace(/\s/gu,'').replace(/^−/u,'-');
  if (!/^[+-]?\d+(?:[.,]0+)?$/u.test(text)) return null;
  const parsed = Number(text.replace(',', '.'));
  return Number.isSafeInteger(parsed) ? Math.abs(parsed) : null;
};
const gross = line=>{
  if (!line.rev) return line.rev;
  if (line.sold>0 && line.returned===0) return line.rev;
  return line.sold===0 && line.returned>0 ? 0 : null;
};
const refunds = line=>{
  if (!line.rev) return line.rev;
  if (line.sold===0 && line.returned>0) return Math.abs(line.rev);
  return line.returned===0 ? 0 : null;
};

const datedFields = {
  netRevenue:line=>line.rev,
  grossSales:gross,
  returns:refunds,
  marketplaceExpenses:line=>line.fee,
  logistics:line=>line.log,
  advertising:line=>line.ads,
  commission:line=>line.com,
  marketplaceServiceGroup:line=>line.com ?? total([line.fee,line.log==null ? null : -line.log,line.ads==null ? null : -line.ads]),
  cost:line=>line.cost,
  expectedPayout:line=>line.payout ?? total([line.rev,line.fee==null ? null : -line.fee])
};

function bookedLine(item) {
  const sold = item.missingQuantity ? null : units(item.sQty);
  const returned = item.missingQuantity ? null : units(item.rQty);
  const cost = money(item.cogs) ?? money(item.cost);
  return {date:globalThis.marketplaceFinanceScope.localDay(item.operationDate),sold,returned,
    quantity:globalThis.skosReportQuantities.readItem(item),rev:money(item.rev),fee:money(item.fee),
    payout:money(item.expectedPayout ?? item.payout),
    log:money(item.log),ads:money(item.ads),com:money(item.com ?? item.comm),
    cost:Object.hasOwn(item,'bookedCostCents') ? item.bookedCostCents : (cost===0 && (!item.hasCost || item.source==='sheets-2026') &&
      (sold!==0 || returned!==0) ? null : cost)};
}

function matchedValue(rows,select,expected,range) {
  if (!Number.isSafeInteger(expected) || !rows.length) return null;
  const values = rows.map(row=>({date:row.date,value:select(row)}));
  if (values.some(row=>!Number.isSafeInteger(row.value) || (!row.date && row.value!==0)) ||
      total(values.map(row=>row.value))!==expected) return null;
  return total(values.filter(row=>row.date>=range.from && row.date<=range.through).map(row=>row.value));
}

// Monthly totals are slicing controls. Only dated components reconciled to those
// totals can contribute money to an exact interval.
export function summaryDatedFinancials(entries,range,{
  coverageMissing=false,companyCosts=true,schemeUnknown=false,charges
}={}) {
  const reasons = globalThis.skosReportQuantities.returnReasons;
  const inside = row=>row.date>=range.from && row.date<=range.through;
  const parts = entries.map(({items,totals,partial=false,through,registry=false,coherent=false})=>{
    const sign = totals.expenseSign===-1 ? -1 : 1;
    const signed = value=>value==null ? null : value*sign;
    const rows = items.map(bookedLine).map(row=>({...row,date:row.date.startsWith(totals.period+'-') ? row.date : '',
      fee:signed(row.fee),com:signed(row.com),log:signed(row.log),ads:signed(row.ads)}));
    const fields = Object.fromEntries(Object.entries(datedFields).map(([field,select])=>
      [field,matchedValue(rows,select,money(totals[field]),range)]));
    if (fields.grossSales!=null && fields.returns!=null) fields.netRevenue = total([fields.grossSales,-fields.returns]);
    const exactSold = matchedValue(rows,line=>line.quantity.sold,totals.soldPartial ? null : units(totals.sold),range);
    const exactReturned = matchedValue(rows,line=>line.quantity.returned,
      totals.returnedPartial ? null : units(totals.returned),range);
    const observed = globalThis.skosReportQuantities.combine(rows.filter(inside).map(row=>row.quantity));
    const sold = exactSold ?? observed.sold, returned = exactReturned ?? observed.returned;
    const soldPartial = exactSold==null, returnedPartial = exactReturned==null;
    const costPartial = Boolean(totals.costIncomplete);
    if (costPartial) {
      const recorded = rows.filter(row=>row.date>=range.from && row.date<=range.through && Number.isSafeInteger(row.cost));
      if (recorded.length) fields.cost = total(recorded.map(row=>row.cost));
    }
    const calculatedPayout = fields.netRevenue!=null && fields.marketplaceExpenses!=null ?
      total([fields.netRevenue,-fields.marketplaceExpenses]) : null;
    fields.payoutAdjustments = fields.expectedPayout!=null && calculatedPayout!=null ?
      total([fields.expectedPayout,-calculatedPayout]) : null;
    const payoutPartial = fields.expectedPayout==null;
    fields.expectedPayout ??= calculatedPayout;
    const feesPartial = fields.marketplaceExpenses==null;
    const feeParts = [fields.marketplaceServiceGroup ?? fields.commission,fields.logistics,fields.advertising];
    if (feesPartial && feeParts.some(Number.isSafeInteger)) fields.marketplaceExpenses = total(feeParts.map(value=>value ?? 0));
    Object.assign(fields,operatingResultCents(fields));
    const netUnits = soldPartial || returnedPartial ? observed.net : sold-returned;
    return {fields,costPartial,feesPartial,payoutPartial,netUnits,soldUnits:sold,returnUnits:returned,
      returnReasons:reasons.forReport(null,items.filter((_item,index)=>inside(rows[index])),{returned,fullReport:false}),
      soldPartial,returnedPartial,netUnitsPartial:soldPartial || returnedPartial,
      partial:partial || Boolean(through && through<range.through),registry,coherent};
  });
  const amount = (values,partial=false)=>{
    const known = values.filter(Number.isSafeInteger);
    return {value:known.length ? total(known) : null,partial:coverageMissing ||
      partial || known.length!==values.length || !known.length || parts.some(row=>row.partial)};
  };
  const feesIncomplete = !parts.length || parts.some(row=>row.feesPartial);
  const costIncomplete = !parts.length || parts.some(row=>row.costPartial || row.fields.cost==null);
  const payoutIncomplete = parts.some(row=>row.payoutPartial);
  const tax = companyCosts ? charges?.tax ?? null : 0;
  const operating = companyCosts ? charges?.operatingExpenses ?? null : 0;
  const chargeIncomplete = companyCosts && (tax==null || operating==null ||
    Boolean(charges?.fieldPartial?.tax || charges?.fieldPartial?.operatingExpenses));
  const measurements = Object.fromEntries([...Object.keys(datedFields),'payoutAdjustments','afterMarketplace','marginalProfit','netProfit']
    .map(field=>[field,amount(parts.map(row=>row.fields[field]),
      (field==='marketplaceExpenses' || field==='afterMarketplace') && feesIncomplete || field==='cost' && costIncomplete ||
      field==='expectedPayout' && payoutIncomplete || field==='marginalProfit' && (feesIncomplete || costIncomplete) ||
      field==='netProfit' && (chargeIncomplete || feesIncomplete || costIncomplete))]));
  if (measurements.netProfit.value!=null) {
    measurements.netProfit.value = total([measurements.netProfit.value,-(tax ?? 0),-(operating ?? 0)]);
  }
  const values = {...Object.fromEntries(Object.entries(measurements).map(([field,fact])=>[field,rubles(fact.value)])),
    tax:rubles(tax),operatingExpenses:rubles(operating)};
  const fieldPartial = Object.fromEntries(Object.entries(measurements).map(([field,fact])=>[field,fact.partial]));
  const reported = amount(parts.map(row=>row.netUnits),parts.some(row=>row.netUnitsPartial));
  const returns = amount(parts.map(row=>row.returnUnits),parts.some(row=>row.returnedPartial));
  const chargesKnown = (tax!=null && tax!==0) || (operating!=null && operating!==0);
  const available = chargesKnown || Object.values(measurements).some(fact=>fact.value!=null) ||
    reported.value!=null || returns.value!=null;
  const reportedRevenueMatched = parts.some(row=>row.netUnits!=null) &&
    parts.every(row=>(row.netUnits!=null)===(row.fields.netRevenue!=null) && !row.netUnitsPartial);
  const recordedOrders = combineRecordedSummaryOrders(parts.map(row=>{
    const fact = recordedSummaryGrossOrders(row.registry || row.coherent ? {
      gross:row.fields.grossSales,soldUnits:row.soldUnits,
      fieldPartial:{grossSales:row.partial,soldUnits:row.partial || row.soldPartial}
    } : null);
    return {...fact,reportedGrossOrderRubMatched:fact.reportedGrossOrderRubMatched && !row.soldPartial};
  }),coverageMissing);
  return {...values,...recordedOrders,returnReasons:reasons.combine(parts.map(row=>row.returnReasons)),
    available,coverageMissing,schemeUnknown,fieldPartial:{...fieldPartial,
    tax:tax==null || Boolean(charges?.fieldPartial?.tax),
    operatingExpenses:operating==null || Boolean(charges?.fieldPartial?.operatingExpenses)},
    feesIncomplete,costIncomplete,knownZeros:Object.keys(values).filter(key=>values[key]===0),
    taxReserve:rubles(charges?.taxReserve),taxReserveMonths:charges?.taxReserveMonths ?? 0,
    expensesAllocated:Boolean(charges?.expensesAllocated),allocationEstimated:Boolean(charges?.allocationEstimated),
    costKnown:Number.isFinite(values.cost),provisional:coverageMissing || parts.some(row=>row.partial),financePending:parts.some(row=>row.partial),
    chargeIncomplete,profitProvisional:fieldPartial.netProfit,
    reportedNetUnits:reported.value,reportedNetUnitsPartial:reported.partial,
    reportedReturnUnits:returns.value,reportedReturnUnitsPartial:returns.partial,
    reportedNetRevenue:values.netRevenue,reportedNetRevenuePartial:fieldPartial.netRevenue,
    reportedNetRevenueMatched:reportedRevenueMatched,
    preferReportedSales:parts.some(row=>row.registry && (row.netUnits!=null || row.fields.netRevenue!=null))};
}
