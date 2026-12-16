import {defaultMarketplaceMonth,isMarketplaceMonth} from './marketplace-months.mjs?v=20261216-ozon-quantities';

const metrics = ['netBuyout','serviceCosts','reverseLogistics','adjustments','expected','paid','delta','apiAccrued','apiDifference'];
const present = Number.isSafeInteger;
const fieldsEmpty = ()=>Object.fromEntries(metrics.map(field=>[field,null]));
const paymentBasis = 'Выплаты Ozon по датам перечисления. Разница с начислениями за период не показывает задолженность.';
const monthEnd = month=>{
  const [year,number] = month.split('-').map(Number);
  return new Date(Date.UTC(year,number,0)).toISOString().slice(0,10);
};
const nextMonth = month=>{
  const [year,number] = month.split('-').map(Number);
  return new Date(Date.UTC(year,number,1)).toISOString().slice(0,7);
};

function exactSum(values) {
  if (!values.every(present)) return null;
  const total = values.reduce((sum,value)=>sum+value,0);
  return present(total) ? total : null;
}

function reportAmount(report,field) {
  if (report.partialDetails?.includes(field)) return null;
  if (typeof report[field]==='number') {
    const value = report[field], cents = Math.round(value*100);
    return present(cents) && Math.abs(value-cents/100)<=Number.EPSILON*Math.max(1,Math.abs(value))*4 ? cents : null;
  }
  const raw = String(report[field] ?? '').trim().replace(/\s+/g,'').replace(',','.');
  const match = raw.match(/^(-?)(\d+)(?:\.(\d{1,2})0*)?$/);
  if (!match) return null;
  const result = (match[1] ? -1 : 1)*(Number(match[2])*100+Number((match[3] || '').padEnd(2,'0')));
  return present(result) ? result : null;
}

function confirmedEmpty(check,through) {
  return check?.state==='empty' && check.empty===true && check.checked>=through;
}

const difference = (left,right)=>present(left) && present(right) ? exactSum([left,-right]) : null;

function payoutRow({key,org,label,checks},period,through,finance,balance,{ambiguous=false,open=false}={}) {
  const check = checks?.[period];
  const financeReady = !ambiguous && (finance.length>0 || confirmedEmpty(check,through));
  const reportSum = field=>financeReady ? exactSum(finance.map(report=>reportAmount(report,field))) : null;
  const expected = reportSum('expectedPayout');
  const savedReconciliation = check?.state==='matched' && finance.length===1 && present(expected) &&
    check.reconciliation?.expectedCents===expected ? check.reconciliation : null;
  const netBuyout = reportSum('realizationNet') ?? reportAmount(savedReconciliation || {},'realization');
  const reverseLogistics = reportSum('reverseLogistics') ?? reportAmount(savedReconciliation || {},'reverseLogistics');
  const serviceCosts = financeReady ? exactSum(finance.flatMap(report=>['com','log','ads'].map(field=>reportAmount(report,field)))) : null;
  const adjustments = difference(expected,difference(netBuyout,serviceCosts));
  const snapshotThrough = typeof balance?.through==='string' && balance.through.slice(0,7)===period &&
    balance.through<=through ? balance.through : null;
  const from = period+'-01';
  const snapshot = snapshotThrough && (!balance.from || balance.from===from) ? balance : null;
  const amount = field=>present(snapshot?.[field]) ? snapshot[field] : null;
  const paid = amount('paid'), apiAccrued = amount('accrued'), apiRealization = amount('netBuyout');
  const snapshotFull = Boolean(snapshot && snapshotThrough===through);
  const currentCheckMatches = !open || check?.checked===through;
  const schemes = new Set(finance.map(report=>report.scheme).filter(value=>value==='FBO' || value==='FBS'));
  const financeFull = currentCheckMatches && check?.state!=='review' && schemes.size!==1;
  const comparable = snapshotFull && financeFull;
  const delta = comparable ? difference(expected,paid) : null;
  const apiDifference = comparable ? difference(apiAccrued,expected) : null;
  const values = {netBuyout,serviceCosts,reverseLogistics,adjustments,expected,paid,delta,apiAccrued,apiDifference};
  const incomplete = Object.fromEntries(metrics.map(field=>[field,!present(values[field]) ||
    (['paid','apiAccrued'].includes(field) ? !snapshotFull : !financeFull)]));
  return {key,org,label:label || org,period,from,through,apiThrough:snapshot ? snapshotThrough : null,
    ...values,apiRealization,apiServicesNet:amount('servicesNet'),comparable,ambiguous,incomplete,
    partial:Object.values(incomplete).some(Boolean)};
}

function assemble(rows,notes,applicable=true) {
  const coverage = Object.fromEntries(metrics.map(field=>[field,{
    available:rows.filter(row=>present(row[field])).length,
    complete:rows.filter(row=>!row.incomplete[field]).length, expected:rows.length
  }]));
  const totals = fieldsEmpty();
  const incomparable = new Set(['delta','apiDifference']);
  for (const field of metrics) {
    const values = rows.map(row=>row[field]).filter(present);
    if (!values.length || (incomparable.has(field) && coverage[field].complete!==rows.length)) continue;
    totals[field] = exactSum(values);
  }
  const partial = !rows.length || rows.some(row=>row.partial);
  return {applicable,rows,totals,partial,paymentBasis,notes,coverage};
}

export function buildPayoutReconciliation({scope={},reports=[],connections=[],accounts={},today,reportPeriod}={}) {
  const {year='ALL',month='ALL',org='ALL',market='ALL',scheme='ALL'} = scope;
  if (market!=='ALL' && market!=='OZON') {
    return assemble([],['Выплаты в этой сверке доступны по отчёту «Баланс» Ozon.'],false);
  }
  if (scheme!=='ALL') {
    return assemble([],['Ozon передаёт выплаты за весь кабинет. Выберите «Все схемы», чтобы сверить суммы.'],false);
  }
  if (typeof today!=='string' || !isMarketplaceMonth(today.slice(0,7))) return assemble([],[]);
  const currentMonth = today.slice(0,7);
  const selected = period=>isMarketplaceMonth(period) && period<=currentMonth &&
    (year==='ALL' || period.slice(0,4)===String(year)) &&
    (month==='ALL' || period.slice(5)===String(month).padStart(2,'0'));
  const scopedOrg = name=>org==='ALL' || name===org;
  const cabinets = connections.filter(connection=>connection.market==='OZON' && scopedOrg(connection.org));
  const reportsByMonth = new Map();
  for (const report of reports) {
    if (report.mp!=='OZON' || !scopedOrg(report.org)) continue;
    const period = (reportPeriod || (row=>row.per || row.period))(report);
    if (!selected(period)) continue;
    const key = JSON.stringify([report.org,period]);
    if (!reportsByMonth.has(key)) reportsByMonth.set(key,[]);
    reportsByMonth.get(key).push(report);
  }

  const rows = [], accountedReports = new Set();
  for (const connection of cabinets) {
    const snapshots = accounts[connection.key]?.ozonBalanceMonths || {};
    const end = connection.end || (connection.archived ? Object.keys(snapshots).sort().at(-1) : currentMonth);
    if (!end) continue;
    const start = isMarketplaceMonth(connection.start) ? connection.start : defaultMarketplaceMonth;
    for (let period=start;period<=end && period<=currentMonth;period=nextMonth(period)) {
      if (!selected(period)) continue;
      const organizationReports = reportsByMonth.get(JSON.stringify([connection.org,period])) || [];
      const peers = cabinets.filter(other=>other.org===connection.org && (!other.start || other.start<=period) &&
        (!other.end || period<=other.end) && (!other.archived || other.end>=period || other.key===connection.key ||
        accounts[other.key]?.ozonBalanceMonths?.[period]));
      const unscoped = peers.length===1;
      const own = organizationReports.filter(report=>report.marketplaceShop===connection.key ||
        (unscoped && !report.marketplaceShop));
      own.forEach(report=>accountedReports.add(report));
      // An unresolved company-wide report cannot be assigned to an individual cabinet.
      const hasUnscoped = organizationReports.some(report=>!report.marketplaceShop);
      const hasShop = own.some(report=>report.marketplaceShop);
      const hasMaster = own.some(report=>!report.scheme || report.scheme==='ALL');
      const hasScheme = own.some(report=>report.scheme==='FBO' || report.scheme==='FBS');
      const ambiguous = (hasUnscoped && (!unscoped || hasShop)) || (hasMaster && hasScheme);
      const open = period===currentMonth;
      rows.push(payoutRow(connection,period,open ? today : monthEnd(period),own,snapshots[period],{ambiguous,open}));
    }
  }

  for (const [id,items] of reportsByMonth) {
    const unmatched = items.filter(report=>!accountedReports.has(report));
    if (!unmatched.length) continue;
    const [org,period] = JSON.parse(id), open = period===currentMonth;
    const conflicting = rows.some(row=>row.org===org && row.period===period && row.ambiguous);
    if (conflicting) continue;
    rows.push(payoutRow({key:id,org,label:org},period,open ? today : monthEnd(period),unmatched,undefined,{open}));
  }
  rows.sort((left,right)=>right.period.localeCompare(left.period) || left.label.localeCompare(right.label,'ru'));
  const notes = [paymentBasis];
  if (rows.some(row=>row.ambiguous)) notes.push('Есть отчёты без привязки к кабинету. Такие начисления требуют сверки по кабинету.');
  if (rows.some(row=>row.paid===null)) notes.push('За часть периодов в сохранённых снимках Ozon нет выплат. Их можно проверить в «API настройки».');
  if (rows.some(row=>row.apiThrough && row.apiThrough<row.through)) notes.push('Некоторые снимки баланса загружены до конца выбранного периода.');
  if (rows.some(row=>row.adjustments)) notes.push('Сверка учитывает корректировки между чистым выкупом и начислениями финансовых отчётов.');
  return assemble(rows,notes);
}
