import {cents,rubles} from './summary-chart-data.mjs?v=20261218-ledger-audit';

function number(value) {
  if (typeof value!=='number' && (typeof value!=='string' || !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

const money = value=>cents(number(value));
const units = value=>{
  const parsed = number(value);
  return Number.isSafeInteger(parsed) && parsed>=0 ? parsed : null;
};
const total = amounts=>{
  if (amounts.some(value=>!Number.isSafeInteger(value))) return null;
  const sum = amounts.reduce((result,amount)=>result+amount,0);
  return Number.isSafeInteger(sum) ? sum : null;
};

function localDay(value) {
  const source = String(value ?? '').trim();
  const iso = /^(\d{4})-(\d\d)-(\d\d)(?:$|[T ])/u.exec(source);
  const written = /^(\d{1,2})[.-](\d{1,2})[.-](\d{4})(?:$|[T ])/u.exec(source);
  if (!iso && !written) return '';
  const parts = iso ? iso.slice(1) : [written[3],written[2].padStart(2,'0'),written[1].padStart(2,'0')];
  const day = parts.join('-'), calendar = new Date(day+'T00:00:00Z');
  return Number.isFinite(+calendar) && calendar.toISOString().slice(0,10)===day ? day : '';
}

const gross = line=>{
  if (!line.rev) return line.rev;
  if (line.sold>0 && line.returned===0) return line.rev;
  return line.sold===0 && line.returned>0 ? 0 : null;
};
const refunds = line=>{
  if (!line.rev) return line.rev;
  if (line.sold===0 && line.returned>0 && line.rev<=0) return -line.rev;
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
  cost:line=>line.cost,
  expectedPayout:line=>total([line.rev,line.fee==null ? null : -line.fee])
};

function bookedLine(item) {
  const sold = item.missingQuantity ? null : units(item.sQty);
  const returned = item.missingQuantity ? null : units(item.rQty);
  const cost = money(item.cogs ?? item.cost);
  return {date:localDay(item.operationDate),sold,returned,rev:money(item.rev),fee:money(item.fee),
    log:money(item.log),ads:money(item.ads),com:money(item.com ?? item.comm),
    cost:cost===0 && (!item.hasCost || item.source==='sheets-2026') && (sold!==0 || returned!==0) ? null : cost};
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
export function summaryDatedFinancials(entries,range,{coverageMissing=false,companyCosts=true,schemeUnknown=false}={}) {
  const parts = entries.map(({items,totals,partial=false,through,registry=false})=>{
    const rows = items.map(bookedLine).map(row=>({...row,date:row.date.startsWith(totals.period+'-') ? row.date : ''}));
    const fields = Object.fromEntries(Object.entries(datedFields).map(([field,select])=>
      [field,matchedValue(rows,select,money(totals[field]),range)]));
    const sold = matchedValue(rows,line=>line.sold,units(totals.sold),range);
    const returned = matchedValue(rows,line=>line.returned,units(totals.returned),range);
    const costPartial = Boolean(totals.costIncomplete);
    if (costPartial) {
      const recorded = rows.filter(row=>row.date>=range.from && row.date<=range.through && Number.isSafeInteger(row.cost));
      if (recorded.length) fields.cost = total(recorded.map(row=>row.cost));
    }
    const expensesKnown = fields.marketplaceExpenses!=null || fields.cost!=null;
    fields.netProfit = fields.netRevenue!=null && expensesKnown ? total([fields.netRevenue,
      -(fields.marketplaceExpenses ?? 0),-(fields.cost ?? 0)]) : null;
    return {fields,costPartial,netUnits:sold==null || returned==null ? null : sold-returned,
      partial:partial || Boolean(through && through<range.through),registry};
  });
  const amount = (values,partial=false)=>{
    const known = values.filter(Number.isSafeInteger);
    return {value:known.length ? total(known) : null,partial:coverageMissing ||
      partial || known.length!==values.length || !known.length || parts.some(row=>row.partial)};
  };
  const feesIncomplete = !parts.length || parts.some(row=>row.fields.marketplaceExpenses==null);
  const costIncomplete = !parts.length || parts.some(row=>row.costPartial || row.fields.cost==null);
  const measurements = Object.fromEntries([...Object.keys(datedFields),'netProfit'].map(field=>[field,
    amount(parts.map(row=>row.fields[field]),field==='cost' && costIncomplete ||
      field==='netProfit' && (companyCosts || feesIncomplete || costIncomplete))]));
  const values = Object.fromEntries(Object.entries(measurements).map(([field,fact])=>[field,rubles(fact.value)]));
  const fieldPartial = Object.fromEntries(Object.entries(measurements).map(([field,fact])=>[field,fact.partial]));
  const reported = amount(parts.map(row=>row.netUnits));
  const available = Object.values(values).some(Number.isFinite) || reported.value!=null;
  return {...values,available,coverageMissing,schemeUnknown,fieldPartial,feesIncomplete,costIncomplete,
    costKnown:Number.isFinite(values.cost),provisional:coverageMissing || parts.some(row=>row.partial),financePending:parts.some(row=>row.partial),
    chargeIncomplete:companyCosts,profitProvisional:fieldPartial.netProfit,
    reportedNetUnits:reported.value,reportedNetUnitsPartial:reported.partial,
    preferReportedSales:parts.some(row=>row.registry && row.netUnits!=null)};
}
