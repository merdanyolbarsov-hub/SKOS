const MAX_CENTS = BigInt(Number.MAX_SAFE_INTEGER);

export function parseSummaryMoney(value) {
  if (typeof value!=='string' && typeof value!=='number') return null;
  if (typeof value==='number' && !Number.isFinite(value)) return null;
  const text = String(value).replace(/[\s\u200e\u200f]/gu,'').replace(/^−/u,'-').replace(',', '.');
  const parts = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/iu.exec(text);
  if (!parts || (parts[5]!=null && typeof value!=='number')) return null;
  const [,sign,integer='0',tail,fractionOnly,exponent='0'] = parts;
  const fraction = tail ?? fractionOnly ?? '';
  const digits = (integer+fraction).replace(/^0+(?=\d)/u,'');
  if (!/[1-9]/u.test(digits)) return 0;
  const scale = Number(exponent)+2-fraction.length;
  let amount;
  if (scale>=0) {
    if (digits.length+scale>16) return null;
    amount = BigInt(digits+'0'.repeat(scale));
  } else {
    const divideAt = digits.length+scale;
    if (divideAt>16) return null;
    amount = BigInt(divideAt>0 ? digits.slice(0,divideAt) : '0');
    if (divideAt>=0 && Number(digits[divideAt])>=5) amount++;
  }
  if (amount>MAX_CENTS) return null;
  return amount===0n ? 0 : Number(sign==='-' ? -amount : amount);
}

export function sumSummaryCents(values) {
  if (values.some(value=>!Number.isSafeInteger(value))) return null;
  let total = 0n;
  for (const value of values) total += BigInt(value);
  return total>MAX_CENTS || total< -MAX_CENTS ? null : Number(total);
}

export const summaryRubles = value=>Number.isSafeInteger(value) ? value/100 : null;

export function operatingResultCents({netRevenue,marketplaceExpenses,cost,tax,operatingExpenses}) {
  const subtract = (base,...charges)=>base==null ? null : sumSummaryCents([base,...charges.map(value=>-(value ?? 0))]);
  const afterMarketplace = subtract(netRevenue,marketplaceExpenses);
  const marginalProfit = subtract(afterMarketplace,cost);
  return {afterMarketplace,marginalProfit,netProfit:subtract(marginalProfit,tax,operatingExpenses)};
}

export function roundSummaryFraction(amount,numerator,denominator) {
  if (![amount,numerator,denominator].every(Number.isSafeInteger) ||
      denominator<1 || numerator<0 || numerator>denominator) return null;
  const value = BigInt(amount), divisor = BigInt(denominator);
  const product = (value<0n ? -value : value)*BigInt(numerator);
  const rounded = (2n*product+divisor)/(2n*divisor);
  return Number(value<0n ? -rounded : rounded);
}

// The same signed monthly charge is partitioned by calendar day. Prefix differences
// ensure arbitrary adjacent ranges add up to the original charge, down to the kopeck.
export function allocateSummaryDays(amount,first,last,daysInMonth) {
  if (!Number.isSafeInteger(amount) || ![first,last,daysInMonth].every(Number.isSafeInteger) ||
      first<1 || last<first || last>daysInMonth || daysInMonth>31) return null;
  return roundSummaryFraction(amount,last,daysInMonth)-roundSummaryFraction(amount,first-1,daysInMonth);
}

export function auditSummaryAccounting(finance,months=[]) {
  const known = field=>finance.fieldPartial?.[field] ? null : parseSummaryMoney(finance[field]);
  const net = known('netRevenue'), mp = known('marketplaceExpenses'), adjustment = known('payoutAdjustments');
  const payout = known('expectedPayout'), cost = known('cost'), tax = known('tax'), opex = known('operatingExpenses');
  const profit = known('netProfit'), gaps = [];
  const audit = (id,actual,terms)=>{
    const expected = sumSummaryCents(terms);
    if (actual!=null && expected!=null && actual!==expected) gaps.push(id);
  };
  const outflow = value=>value==null ? null : -value;
  audit('expectedPayout',payout,[net,outflow(mp),adjustment]);
  const incomeAdjustment=finance.summaryActivitySource==='dot' ? known('incomeAdjustments') : 0;
  audit('afterMarketplace',known('afterMarketplace'),[net,outflow(mp),incomeAdjustment]);
  audit('marginalProfit',known('marginalProfit'),[net,outflow(mp),incomeAdjustment,outflow(cost)]);
  audit('netProfit',profit,[net,outflow(mp),incomeAdjustment,outflow(cost),outflow(tax),outflow(opex)]);
  if (months.length) {
    for (const field of ['grossSales','netRevenue','returns','marketplaceExpenses','marketplaceServiceGroup',
      'logistics','advertising','afterMarketplace','cost','marginalProfit','expectedPayout','payoutAdjustments',
      'tax','operatingExpenses','netProfit']) {
      audit(field,known(field),months.map(row=>row.fieldPartial?.[field] ? null : parseSummaryMoney(row[field])));
    }
  }
  return gaps;
}
