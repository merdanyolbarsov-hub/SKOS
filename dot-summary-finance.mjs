import {auditSummaryAccounting,parseSummaryMoney,summaryRubles,sumSummaryCents} from './summary-accounting.mjs?v=20261220-operating-profit';
import {firstSummaryDate,summaryOperatingFinance} from './summary-period-data.mjs?v=dot-summary-2';

const moneyFields = {
  grossSales:'rev',returns:'ret',commission:'com',logistics:'log',advertising:'adv',cost:'cogs',
  expectedPayout:'pay',storage:'storage',penalties:'penalties',otherExpenses:'other',
  payoutAdjustments:'payoutAdjustments',tax:'tax',operatingExpenses:'operatingExpenses',
  receivedPayout:'receivedPayout',taxPaid:'taxPaid'
};
const serviceFields = ['com','storage','penalties','other'];
const expenseFields = [...serviceFields,'log','adv'];

export function dotBusinessDate(now=new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const {year,month,day} = Object.fromEntries(parts.map(({type,value})=>[type,value]));
  return `${year}-${month}-${day}`;
}

function dayMatches(date,{from,through,year,month},today) {
  return date<=today && (!from || date>=from && date<=through) &&
    (year==='ALL' || year===date.slice(0,4)) && (month==='ALL' || month===date.slice(5,7));
}

function expectedDays(scope,first,today) {
  const from = scope.from && scope.from>first ? scope.from : first;
  const through = scope.through && scope.through<today ? scope.through : today;
  const cursor = new Date(from+'T00:00:00Z');
  const days = [];
  for (let date=from; date<=through; date=cursor.toISOString().slice(0,10)) {
    if (dayMatches(date,scope,today)) days.push(date);
    cursor.setUTCDate(cursor.getUTCDate()+1);
  }
  return days;
}

function latestByDay(snapshots,today) {
  const latest = new Map();
  for (const batch of snapshots) {
    if (batch.date<firstSummaryDate || batch.date>today || !batch.payload?.rows?.length) continue;
    const saved = latest.get(batch.date);
    if (!saved || batch.slot>saved.slot) latest.set(batch.date,batch);
  }
  return latest;
}

function factsForRows(rows,partial) {
  const amount = (read,write)=>{
    const known = rows.map(read).filter(Number.isSafeInteger);
    const value = known.length ? sumSummaryCents(known) : null;
    return {value:write(value),partial:partial || value==null || known.length!==rows.length};
  };
  const fields = (values,keys)=>keys.map(key=>parseSummaryMoney(values[key]));
  return {
    money:key=>amount(row=>parseSummaryMoney(row[key]),summaryRubles),
    units:key=>amount(row=>Number.isSafeInteger(row[key]) ? row[key] : null,value=>value),
    netMoney:()=>amount(row=>{
      const [gross,returned] = fields(row,['rev','ret']);
      return returned==null ? null : sumSummaryCents([gross,-returned]);
    },summaryRubles),
    netUnits:()=>amount(row=>Number.isSafeInteger(row.sQty) && Number.isSafeInteger(row.rQty) ? row.sQty-row.rQty : null,value=>value),
    group:keys=>{
      const components = keys.map(key=>amount(row=>parseSummaryMoney(row[key]),value=>value));
      const known = components.map(part=>part.value).filter(Number.isSafeInteger);
      return {value:known.length ? summaryRubles(sumSummaryCents(known)) : null,partial:components.some(part=>part.partial)};
    }
  };
}

function scopedSummary(rows,{coverageMissing=false,provisional=false,schemeUnknown=false,mode,reasons}) {
  const facts = factsForRows(rows.map(row=>row.values),coverageMissing || provisional);
  const values = Object.fromEntries(Object.entries(moneyFields).map(([key,input])=>[key,facts.money(input)]));
  Object.assign(values,{netRevenue:facts.netMoney(),marketplaceServiceGroup:facts.group(serviceFields),
    marketplaceExpenses:facts.group(expenseFields)});
  const fieldPartial = Object.fromEntries(Object.entries(values).map(([key,fact])=>[key,fact.partial]));
  const amounts = Object.fromEntries(Object.entries(values).map(([key,fact])=>[key,fact.value]));
  const net = facts.netUnits(), returned = facts.units('rQty');
  const orderAmount = facts.money('orderedBuyerRub'), orderUnits = facts.units('orderedUnits'), orderCount = facts.units('orders');
  const actualOrders = {amount:orderAmount,units:orderUnits,count:orderCount,source:'dot',priceBasis:'buyer'};
  const finance = summaryOperatingFinance({
    ...amounts,available:rows.length>0,provisional,coverageMissing,schemeUnknown,coherentSources:true,
    summaryActivitySource:'dot',actualOrders,fieldPartial,
    knownZeros:Object.keys(amounts).filter(key=>amounts[key]===0),
    costKnown:amounts.cost!=null,costIncomplete:fieldPartial.cost,feesIncomplete:fieldPartial.marketplaceExpenses,
    reportedNetRevenue:amounts.netRevenue,reportedNetRevenuePartial:fieldPartial.netRevenue,
    reportedNetRevenueMatched:rows.length>0 && rows.every(({values})=>
      ['rev','ret','sQty','rQty'].every(key=>Number.isFinite(values[key]))),
    reportedNetUnits:net.value,reportedNetUnitsPartial:net.partial,
    reportedReturnUnits:returned.value,reportedReturnUnitsPartial:returned.partial,returnUnitsSource:'dot',
    returnReasons:reasons.combine(rows.map(row=>reasons.forItem({returnReasons:row.returnReasons},row.values.rQty)))
  },{mode,source:'reports'});
  finance.operatingSource = 'dot';
  finance.accountingIssues = auditSummaryAccounting(finance);
  return finance;
}

export function buildDotSummary(snapshots,{scope,today,priorScope,mode='FULL',resolveOrg=value=>value,reasons}) {
  const latest = latestByDay(snapshots,today);
  if (!latest.size) return null;
  const first = [...latest.keys()].sort()[0];
  // Historical reports before the first DOT delivery stay available by selecting that period.
  // A selection that reaches the DOT period uses a consistent source across its cards.
  const days = expectedDays(scope,first,today);
  if (!days.some(date=>latest.has(date))) return null;
  function project(selected,dates) {
    const rows = [], covered = new Set();
    let provisional = false, schemeUnknown = false;
    for (const date of dates) {
      const batch = latest.get(date);
      if (!batch) continue;
      const per = date.slice(0,7);
      for (const row of batch.payload.rows) {
        if (selected.market!=='ALL' && selected.market!==row.mp) continue;
        if (selected.org!=='ALL' && resolveOrg(selected.org,per,row.mp)!==resolveOrg(row.org,per,row.mp)) continue;
        if (selected.scheme!=='ALL' && !row.scheme) schemeUnknown = true;
        if (selected.scheme!=='ALL' && selected.scheme!==row.scheme) continue;
        rows.push(row);
        covered.add(date);
        provisional ||= batch.slot!==21;
      }
    }
    const missingDays = dates.length-covered.size;
    return {missingDays,finance:scopedSummary(rows,{coverageMissing:missingDays>0 || schemeUnknown,
      provisional,schemeUnknown,mode,reasons})};
  }
  const selected = project(scope,days);
  const previousDays = priorScope ? expectedDays(priorScope,first,today) : [];
  const byMonth = new Map();
  for (const date of days) {
    const key = date.slice(0,7);
    if (!byMonth.has(key)) byMonth.set(key,[]);
    byMonth.get(key).push(date);
  }
  const dateBeforeDot = first!==firstSummaryDate && dayMatches(
    new Date(Date.parse(first+'T00:00:00Z')-86400000).toISOString().slice(0,10),scope,today);
  const firstLabel = first.split('-').reverse().join('.');
  const financeNote = ['Источник · DOT.',dateBeforeDot ? `Данные DOT с ${firstLabel}. Более ранние периоды можно выбрать отдельно.` : '',
    selected.missingDays ? `Дней без данных по фильтру · ${selected.missingDays}.` : '',
    selected.finance.accountingIssues.includes('expectedPayout') ?
      'Начисление к выплате отличается от расчёта по выручке и расходам. Проверьте корректировки DOT.' : ''].filter(Boolean).join(' ');
  return {
    scope,finance:selected.finance,financeNote,taxPaid:selected.finance.taxPaid,
    todayFinance:project(scope,today>=first ? [today] : []).finance,
    readMonths:()=>[...byMonth].map(([key,dates])=>{
      const [year,month] = key.split('-');
      return {year,month,key,exact:Boolean(scope.from),finance:project(scope,dates).finance};
    }),
    prior:previousDays.length ? {scope:priorScope,finance:project(priorScope,previousDays).finance} : undefined
  };
}
