const known = Number.isFinite;
const nonnegative = value=>known(value) && value>=0 ? value : null;
const quantity = value=>Number.isSafeInteger(value) && value>=0 ? value : null;

function sum(values) {
  if (values.some(value=>value===null)) return null;
  return nonnegative(values.reduce((total,value)=>total+value,0));
}

function rubles(value) {
  if (!known(value)) return null;
  const cents = Math.round((value+Math.abs(value)*Number.EPSILON)*100);
  return Number.isSafeInteger(cents) ? cents/100 : null;
}

const converted = (value,rate)=>value===null || rate===null ? null : rubles(value*rate);
const share = (value,total)=>known(value) && known(total) && total>0 ? value/total*100 : null;

function transitRowUsd(row) {
  if (row?.wayQty===0) return 0;
  if (!quantity(row?.wayQty)) return null;
  const modelValue = nonnegative(row.usd), locationValue = nonnegative(row.wayUsd);
  if (locationValue!==null && (modelValue===null || locationValue<=modelValue+.01)) return locationValue;
  // When the entire model balance is in transit, the model valuation also describes the transit balance.
  if (row.ruQty===0 && row.tmQty===0 && modelValue>0) return modelValue;
  return null;
}

function transitStock(stock) {
  const rows = Array.isArray(stock.finished) && (stock.finished.length || stock.fgUsd===0) ? stock.finished : null;
  const counted = rows ? quantity(sum(rows.map(row=>quantity(row?.wayQty)))) : null;
  const qty = quantity(stock.transitQty) ?? counted;
  if (qty===0) return {qty,usd:0};
  const explicit = nonnegative(stock.transitUsd ?? stock.wayUsd);
  const calculated = rows && (qty===null || qty===counted) ? sum(rows.map(transitRowUsd)) : null;
  const usd = explicit ?? calculated;
  const finished = nonnegative(stock.fgUsd);
  return {qty,usd:usd!==null && (finished===null || usd<=finished+.01) ? usd : null};
}

/** Snapshot and valuations are from one cut-off date. Returned amounts are rubles and shares are percentage points. */
export function buildSummaryStockData({date,stock={},fboRub,fboIncluded=false,fboReference}={}) {
  const rate = known(stock.rate) && stock.rate>0 ? stock.rate : null;
  const rawUsd = nonnegative(stock.rawUsd), wipUsd = nonnegative(stock.wipUsd), finishedUsd = nonnegative(stock.fgUsd);
  const warehouseUsd = nonnegative(stock.totalUsd) ?? sum([rawUsd,wipUsd,finishedUsd]);
  const raw = converted(rawUsd,rate), wip = converted(wipUsd,rate), finished = converted(finishedUsd,rate);
  const warehouse = converted(warehouseUsd,rate);
  const verifiedFbo = fboIncluded ? nonnegative(fboRub) : null;
  const fbo = rubles(verifiedFbo);
  const fboUnavailable = Boolean(fboIncluded && fbo===null);
  const total = warehouse===null ? null : rubles(warehouseUsd*rate+(fbo===null ? 0 : verifiedFbo));
  const transit = transitStock(stock);
  const transitRub = converted(transit.usd,rate);
  const transitFboPartial = transitRub===null || fboUnavailable;
  const combined = sum([transitRub ?? 0,fbo ?? 0]);
  const transitFboRub = transitFboPartial && combined===0 ? null : rubles(combined);
  const finishedShare = share(finished,total), rawShare = share(raw,total);
  const scopeNote = [fboIncluded ? fboUnavailable ? 'Оценка FBO на эту дату отсутствует.' :
    'Итог включает подтверждённый остаток FBO.' : 'FBO отключено в настройках учёта активов.',
    'Доли рассчитаны от указанного итога. Готовая продукция включает учтённые товары в пути.'].join(' ');
  const reference = fboUnavailable && nonnegative(fboReference?.value)!==null && fboReference.date<=date ? fboReference : null;
  return {date,total,warehouse,totalPartial:fboUnavailable || total===null,raw,wip,finished,fgTotal:finished,
    fgShare:finishedShare,finishedShare,rawShare,transitQty:transit.qty,transitRub,transitFboRub,
    transitFboShare:share(transitFboRub,total),transitFboPartial,fbo,fboIncluded,fboUnavailable,
    fboExcluded:!fboIncluded,fboReference:reference,scopeNote};
}
