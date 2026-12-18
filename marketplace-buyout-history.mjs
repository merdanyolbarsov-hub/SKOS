import {accountKey,marketplaceAccountInScope,marketplaceMarket,marketplaceOrderScheme,shiftDays,startDate,sum}
  from './marketplace-operations.mjs?v=20261218-order-filters';
import {marketplaceMonthInPeriod,marketplaceSyncPeriod,syncedMonthRanges,yandexOrderSourceVersion}
  from './marketplace-months.mjs?v=20261218-order-filters';
import {parseSummaryMoney,sumSummaryCents,summaryRubles} from './summary-accounting.mjs?v=20261220-summary-kernel';

const currentOrdersSource = (market,range) => market!=='YM' || range?.sourceVersion===yandexOrderSourceVersion;
const comparableOrders = rows => sum(rows,row=>Number.isFinite(row.sold) && row.sold>=0 &&
  Number.isFinite(row.ordered) && row.sold<=row.ordered ? row.ordered : 0);

function archiveSummaryPeriods(scope,today) {
  const validDate = value=>typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
  const from = scope.from || startDate;
  const through = scope.through || today;
  if (![from,through,today].every(validDate) || from>through || through>today) return [];

  const year = String(scope.year || 'ALL');
  const selectedMonth = String(scope.month || 'ALL').padStart(2,'0');
  if ((year!=='ALL' && !/^\d{4}$/.test(year)) || (selectedMonth!=='ALL' && !/^(0[1-9]|1[0-2])$/.test(selectedMonth))) return [];
  const firstDate = [from,startDate,year==='ALL' ? startDate : year+'-01-01'].sort().at(-1);
  const lastDate = year==='ALL' || through.slice(0,4)<=year ? through : year+'-12-31';
  const periods = [];
  for (let first=firstDate.slice(0,7)+'-01';first<=lastDate;) {
    const month = first.slice(0,7);
    const [year,number] = month.split('-').map(Number);
    const next = new Date(Date.UTC(year,number,1)).toISOString().slice(0,10);
    const last = shiftDays(next,-1);
    if (selectedMonth==='ALL' || number===Number(selectedMonth)) {
      periods.push({month,first,last,full:first>=firstDate && last<=lastDate});
    }
    first = next;
  }
  return periods;
}

const count = value=>Number.isSafeInteger(value) && value>=0;
const countTotal = amounts=>{
  const total = sum(amounts,value=>value);
  return amounts.every(count) && count(total) ? total : null;
};

function archiveOrderMoney(rows,market,ordered) {
  if (ordered==null || (market!=='WB' && market!=='YM')) {
    // Ozon archives store the posting price, which is not the buyer price.
    return {cents:ordered===0 ? 0 : null,partial:ordered!==0};
  }
  const amounts = rows.map(row=>{
    const placed = row.placed ?? row.ordered;
    const fields = market==='WB' ? ['orderedRub'] : ['placedRub'];
    if (market==='YM' && placed===row.ordered) fields.push('orderedRub');
    const firstValid = source=>fields.map(key=>parseSummaryMoney(source?.[key]))
      .find(value=>value!=null && value>=0 && (placed!==0 || value===0));
    const exact = firstValid(row);
    if (exact!=null) return {cents:exact,partial:false};
    if (placed===0 && fields.every(key=>row[key]==null && row.available?.[key]==null)) return {cents:0,partial:false};
    return {cents:firstValid(row.available) ?? null,partial:true};
  });
  const known = amounts.flatMap(amount=>amount.cents==null ? [] : [amount.cents]);
  const cents = known.length || !amounts.length ? sumSummaryCents(known) : null;
  return {cents,partial:cents==null || amounts.some(amount=>amount.partial)};
}

function archivedMonthCounts(entry,market,scheme,period) {
  if (!period.full || entry?.from!==period.first || entry.through!==period.last || entry.partial ||
      !currentOrdersSource(market,entry) || !Array.isArray(entry.rows)) return null;
  const schemes = entry.rows.map(row=>marketplaceOrderScheme(row.scheme));
  if (new Set(schemes).size!==schemes.length || (schemes.includes('') && schemes.length>1) ||
      (scheme!=='ALL' && (market==='WB' || entry.allSchemesOnly ||
        schemes.some(value=>!['FBO','FBS','DBS','EXPRESS'].includes(value))))) return null;
  const selected = entry.rows.filter((_row,index)=>scheme==='ALL' || schemes[index]===scheme);
  const placed = selected.map(row=>row.placed ?? row.ordered);
  const bought = selected.map((row,index)=>{
    if (row.ordered!==placed[index] || row.sold>row.ordered) return null;
    // Ozon's delivered postings can still include items refused at delivery.
    const needsOutcomes = market==='OZON' && row.sold>0;
    const hasOutcomes = entry.fulfillment && count(row.refused) && row.refused<=row.ordered-row.sold &&
      count(row.returned) && row.returned<=row.sold;
    return needsOutcomes && !hasOutcomes ? null : row.sold;
  });
  const ordered = countTotal(placed);
  return {ordered,bought:countTotal(bought),orderedBuyer:archiveOrderMoney(selected,market,ordered)};
}

// Monthly archives contain aggregate counts, with no exact dates or individual order outcomes.
export function summarizeMarketplaceBuyoutArchive(archives,scope,today,{connections,resolveOrg = value=>value} = {}) {
  const periods = archiveSummaryPeriods(scope,today);
  if (!periods.some(period=>period.full)) return null;
  const canonical = account=>({...account,org:resolveOrg(account.org),market:marketplaceMarket(account.market)});
  const selection = {...scope,org:resolveOrg(scope.org) || 'ALL',
    orgIds:scope.orgIds?.map(resolveOrg) || resolveOrg.group?.(scope.org)};
  const scheme = marketplaceOrderScheme(scope.scheme || 'ALL');
  const accounts = new Map(), archiveMonths = new Map();
  for (const [savedKey,archive] of Object.entries(archives || {})) {
    const account = canonical(archive), key = accountKey(account);
    if (!marketplaceAccountInScope(account,selection,key)) continue;
    accounts.set(key,account);
    if (!archiveMonths.has(key)) archiveMonths.set(key,new Map());
    const months = archiveMonths.get(key);
    for (const [month,entry] of Object.entries(archive.months || {})) {
      const previous = months.get(month);
      if (savedKey===key || !previous) months.set(month,{entry,canonical:savedKey===key});
      else if (!previous.canonical) months.set(month,{entry:null,canonical:false});
    }
  }
  for (const connection of connections || []) {
    const account = canonical(connection), key = accountKey(account);
    if (marketplaceAccountInScope(account,selection,key)) accounts.set(key,account);
  }

  const ordered = [], bought = [], buyer = [], included = new Set(), sources = new Set(), buyerSources = new Set();
  let total = 0, buyerPartial = false;
  for (const [key,account] of accounts) {
    const saved = archiveMonths.get(key);
    for (const period of periods) {
      if (!marketplaceMonthInPeriod(account,period.month)) continue;
      total++;
      const values = archivedMonthCounts(saved?.get(period.month)?.entry,account.market,scheme,period);
      if (!values || (values.ordered==null && values.bought==null)) continue;
      if (values.ordered!=null) ordered.push(values.ordered);
      if (values.bought!=null) bought.push(values.bought);
      if (values.orderedBuyer.cents!=null) {
        buyer.push(values.orderedBuyer.cents);
        if (account.market==='WB' || account.market==='YM') buyerSources.add(account.market);
      }
      buyerPartial ||= values.orderedBuyer.partial;
      included.add(period.month);
      sources.add(account.market);
    }
  }
  if (!included.size) return null;
  const fact = amounts=>{
    const value = amounts.length ? countTotal(amounts) : null;
    const partial = !connections || amounts.length<total || value==null;
    return {value:partial && value===0 ? null : value,partial};
  };
  const buyerAmount = buyer.length ? summaryRubles(sumSummaryCents(buyer)) : null;
  buyerPartial ||= !connections || buyer.length<total || buyerAmount==null;
  return {orderedUnits:fact(ordered),boughtUnits:fact(bought),basis:'archived-order-month',
    orderedBuyerRub:{value:buyerPartial && buyerAmount===0 ? null : buyerAmount,partial:buyerPartial},
    orderedBuyerSources:[...buyerSources].sort(),periods:[...included].sort(),sources:[...sources].sort(),
    coverage:{total,ordered:ordered.length,bought:bought.length,orderedBuyer:buyer.length}};
}

export function planBuyoutHistory(accounts,cached,history,year,today,selectedMonth = 'ALL') {
  if (!/^\d{4}$/.test(year)) return [];
  const tasks = [];
  for (const account of accounts) {
    const key = accountKey(account);
    const periods = syncedMonthRanges(cached[key]);
    const {start,end} = marketplaceSyncPeriod(account);
    const first = account.market==='WB' ? shiftDays(today,-364) : startDate;
    for (let index=1;index<=12;index++) {
      const month = year+'-'+String(index).padStart(2,'0');
      if (selectedMonth!=='ALL' && month.slice(5)!==selectedMonth) continue;
      if (month>today.slice(0,7) || month<start || (end && month>end)) continue;
      const through = month===today.slice(0,7) ? today : new Date(Date.UTC(Number(year),index,0)).toISOString().slice(0,10);
      if (through<first) continue;
      const from = month+'-01'<first ? first : month+'-01';
      const archived = history[key]?.months?.[month], operations = periods[month];
      const archComplete = archived?.from<=from && archived?.through>=through && !archived.partial &&
        currentOrdersSource(account.market,archived) &&
        (account.market==='WB' || archived.fulfillment===true);
      const opsComplete = operations?.from<=month+'-01' && operations?.through>=through && !operations.postingPartial &&
        currentOrdersSource(account.market,operations);
      const returnsComplete = account.market!=='OZON' || operations?.empty ||
        cached[key]?.ozonReturnMonths?.[month]?.checked>=through;
      if (!archComplete && !(opsComplete && returnsComplete)) {
        tasks.push({key,account,month,from,through,...(opsComplete && {cached:cached[key]})});
      }
    }
  }
  return tasks.sort((a,b)=>a.month.localeCompare(b.month));
}

export function historyFunnelInputs(cached,archives,scope,requireFulfillment = false) {
  let included = false;
  const result = {...cached};
  for (const [key,archive] of Object.entries(archives)) {
    if (!marketplaceAccountInScope(archive,scope,key)) continue;
    const account = cached[key];
    const dates = {...syncedMonthRanges(account)};
    const observations = new Map();
    for (const [month,entry] of Object.entries(archive.months || {})) {
      if ((scope.year!=='ALL' && scope.year!==month.slice(0,4)) ||
          (scope.month!=='ALL' && scope.month!==month.slice(5)) ||
          (entry.allSchemesOnly && scope.scheme!=='ALL') || (requireFulfillment && !entry.fulfillment)) continue;
      const previous = dates[month];
      const preferFulfillment = entry.fulfillment && archive.market==='OZON' &&
        !(account?.ozonReturnMonths?.[month]?.checked>=entry.through);
      if (!preferFulfillment && previous?.from<=entry.from && previous?.through>=entry.through && !previous.postingPartial &&
          currentOrdersSource(archive.market,previous)) continue;
      if (entry.partial) {
        const overlapping = (account?.orders || []).filter(row=>row.ordered!=null &&
          row.date>=entry.from && row.date<=entry.through &&
          (scope.scheme==='ALL' || marketplaceOrderScheme(row.scheme)===marketplaceOrderScheme(scope.scheme)));
        const refreshedYandex = archive.market==='YM' && currentOrdersSource(archive.market,entry) &&
          !currentOrdersSource(archive.market,previous);
        const archiveRows = entry.rows.filter(row=>scope.scheme==='ALL' ||
          marketplaceOrderScheme(row.scheme)===marketplaceOrderScheme(scope.scheme));
        if (overlapping.length && (!refreshedYandex || comparableOrders(archiveRows)<=comparableOrders(overlapping))) continue;
      }
      observations.set(month,entry);
      dates[month] = {from:entry.from,through:entry.through,sourceVersion:entry.sourceVersion,
        postingPartial:Boolean(entry.partial)};
    }
    if (!observations.size) continue;
    const orders = (account?.orders || []).filter(row=>{
      const saved = observations.get(row.date.slice(0,7));
      return !saved || row.date<saved.from || row.date>saved.through;
    });
    for (const [month,entry] of observations) {
      for (const [index,row] of entry.rows.entries()) {
        orders.push({...row,id:'history/'+month+'/'+index,date:entry.from});
      }
    }
    const {org,market,store,syncFrom,syncTo} = archive;
    result[key] = {...account,org,market,store,syncFrom,syncTo,orders,syncedMonths:dates};
    included = true;
  }
  return included ? result : null;
}
