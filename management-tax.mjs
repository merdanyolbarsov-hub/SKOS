// Internal estimates, not tax declarations or booked liabilities. Amounts in kopecks.
export function validRate(v){return typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100;}
export function taxEstimate(revenue,profit,rates){
 const turnover=Number.isFinite(revenue)&&validRate(rates?.turnover)?Math.round(Math.max(0,revenue)*rates.turnover/100):null;
 const profitTax=rates?.profit===0?0:Number.isFinite(profit)&&validRate(rates?.profit)?Math.round(Math.max(0,profit)*rates.profit/100):null;
 const total=turnover===null||profitTax===null?null:turnover+profitTax;
 return {turnover,profitTax,total,afterTax:total===null||!Number.isFinite(profit)?null:profit-total};
}
export function taxTotals(rows){
 const sum=k=>rows.length&&rows.every(r=>Number.isFinite(r[k]))?rows.reduce((s,r)=>s+r[k],0):null;
 return {turnover:sum('turnover'),profitTax:sum('profitTax'),total:sum('total'),afterTax:sum('afterTax')};
}
