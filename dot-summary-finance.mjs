import {buildDirectorData} from './summary-director.mjs?v=20261223-director-1';
import {auditSummaryAccounting,parseSummaryMoney,summaryRubles,sumSummaryCents} from './summary-accounting.mjs?v=dot-three-accounts-1';
import {firstSummaryDate,summaryOperatingFinance} from './summary-period-data.mjs?v=dot-three-accounts-1';

const moneyFields = {
  grossSales:'rev',returns:'ret',commission:'com',logistics:'log',advertising:'adv',cost:'cogs',
  expectedPayout:'pay',storage:'storage',penalties:'penalties',otherExpenses:'other',
  payoutAdjustments:'payoutAdjustments',tax:'tax',operatingExpenses:'operatingExpenses',
  receivedPayout:'receivedPayout',taxPaid:'taxPaid',incomeAdjustments:'incomeAdjustments'
};
const serviceFields = ['com','storage','penalties','other'];
const expenseFields = [...serviceFields,'log','adv'];
const shopId = row=>row.shop || (row.mp==='OZON' && /^ооо\s*[«"]?скос[»"]?$/iu.test(row.org) ? '3382282' : '');
const trackedShops=['3382282','189791','721932'];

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
  const actualOrders = {amount:orderAmount,sellerAmount:facts.money('orderedSellerRub'),units:orderUnits,count:orderCount,source:'dot',priceBasis:'buyer'};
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
  // Payout adjustments can include non-operating cash items. Only the separately
  // classified operating component may enter profit; missing evidence is not zero.
    const gap = field=>finance.fieldPartial?.[field] || !Number.isFinite(finance[field]);
  if (finance.incomeAdjustments==null && rows.length>0 && rows.every(row=>row.values.payoutAdjustments===0) && !finance.fieldPartial.payoutAdjustments) { finance.incomeAdjustments=0; finance.fieldPartial.incomeAdjustments=false; }
  const adj=finance.incomeAdjustments;
  const adjusted = (value,keys)=>keys.some(gap) ? null : summaryRubles(sumSummaryCents([parseSummaryMoney(value),parseSummaryMoney(adj)]));
  finance.afterMarketplace=adjusted(finance.afterMarketplace,['netRevenue','marketplaceExpenses','incomeAdjustments']);
  finance.marginalProfit=adjusted(finance.marginalProfit,['netRevenue','marketplaceExpenses','incomeAdjustments','cost']);
  finance.netProfit=adjusted(finance.netProfit,['netRevenue','marketplaceExpenses','incomeAdjustments','cost','tax','operatingExpenses']);
  for (const field of ['afterMarketplace','marginalProfit','netProfit']) finance.fieldPartial[field]=finance[field]==null;
  finance.profitUnavailable=finance.netProfit==null;
  finance.profitProvisional ||= finance.profitUnavailable;
  finance.accountingIssues = auditSummaryAccounting(finance);
  return finance;
}

export function buildDotSummary(snapshots,{scope,today,priorScope,mode='FULL',resolveOrg=value=>value,reasons}) {
  const latest = latestByDay(snapshots,today);
  if (!latest.size && !scope.explicitShop) return null;
  const first = [...latest.keys()].sort()[0] || scope.from || today;
  // Historical reports before the first DOT delivery stay available by selecting that period.
  // A selection that reaches the DOT period uses a consistent source across its cards.
  const days = expectedDays(scope,first,today);
  if (!scope.explicitShop && !days.some(date=>latest.has(date))) return null;
  function project(selected,dates) {
    const rows = [], covered = new Set(); let missingAccountDays=0;
    let provisional = false, schemeUnknown = false;
    for (const date of dates) {
      const batch = latest.get(date);
      if (!batch) { if (selected.shop==='ALL') missingAccountDays+=trackedShops.length; continue; }
      const shopsCovered=new Set();
      const per = date.slice(0,7);
      for (const row of batch.payload.rows) {
        const id=shopId(row);
        if (selected.shop && (selected.shop==='ALL' ? !trackedShops.includes(id) : id!==selected.shop)) continue;
        if (selected.market!=='ALL' && selected.market!==row.mp) continue;
        if (selected.org!=='ALL' && resolveOrg(selected.org,per,row.mp)!==resolveOrg(row.org,per,row.mp)) continue;
        if (selected.scheme!=='ALL' && !row.scheme) schemeUnknown = true;
        if (selected.scheme!=='ALL' && selected.scheme!==row.scheme) continue;
        rows.push({...row,shop:id,date,closed:(batch.accountSlots?.[id] ?? batch.slot)===21});
        covered.add(date); shopsCovered.add(id);
        provisional ||= (batch.accountSlots?.[id] ?? batch.slot)!==21;
      }
      if (selected.shop==='ALL') missingAccountDays+=trackedShops.length-shopsCovered.size;
    }
    const missingDays = dates.length-covered.size;
    return {rows,missingDays,missingAccountDays,finance:scopedSummary(rows,{coverageMissing:missingDays>0 || missingAccountDays>0 || schemeUnknown,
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
    selected.missingAccountDays ? 'Нет данных по отдельным магазинам/датам: '+selected.missingAccountDays+'.' : '',
    selected.missingDays ? `Дней без данных по фильтру · ${selected.missingDays}.` : '',
    selected.finance.accountingIssues.includes('expectedPayout') ?
      'Начисление к выплате отличается от расчёта по выручке и расходам. Проверьте корректировки DOT.' : ''].filter(Boolean).join(' ');
  return {
    scope,finance:selected.finance,executive:buildDirectorData(selected.rows,days,scope.shop,scope.scheme),financeNote,taxPaid:selected.finance.taxPaid,
    todayFinance:project(scope,today>=first ? [today] : []).finance,
    readMonths:()=>[...byMonth].map(([key,dates])=>{
      const [year,month] = key.split('-');
      return {year,month,key,exact:Boolean(scope.from),finance:project(scope,dates).finance};
    }),
    prior:previousDays.length ? {scope:priorScope,finance:project(priorScope,previousDays).finance} : undefined
  };
}

// The global dashboard may show verified DOT data when it has no legacy
// financial or order evidence. Never silently replace or add to a populated
// legacy result: account/day overlap has not been reconciled.
export function buildDotFallback(snapshots,{scope,priorScope,legacyFinance,...options}) {
  if (scope.org!=='ALL' || !['ALL','OZON'].includes(scope.market) || scope.scheme!=='ALL') return null;
  if (legacyFinance?.available || legacyFinance?.summaryActivitySource ||
      legacyFinance?.actualOrders?.source ||
      ['grossSales','netRevenue','expectedPayout','tax','operatingExpenses','receivedPayout']
        .some(key=>Number.isFinite(legacyFinance?.[key]) && legacyFinance[key]!==0)) return null;
  const project = selected=>({...selected,org:'ALL',market:'OZON',shop:'ALL'});
  const dashboard = buildDotSummary(snapshots,{...options,scope:project(scope),priorScope:priorScope && project(priorScope)});
  if (!dashboard?.finance.available) return null;
  return {...dashboard,financeNote:'Общая сводка: загружены только 3 магазина Ozon; остальные источники не подтверждены. '+dashboard.financeNote};
}
