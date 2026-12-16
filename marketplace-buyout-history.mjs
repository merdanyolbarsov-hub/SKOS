import {accountKey,marketplaceAccountInScope,marketplaceOrderScheme,shiftDays,startDate,sum}
  from './marketplace-operations.mjs?v=20261218-order-filters';
import {marketplaceSyncPeriod,syncedMonthRanges,yandexOrderSourceVersion} from './marketplace-months.mjs?v=20261218-order-filters';

const currentOrdersSource = (market,range) => market!=='YM' || range?.sourceVersion===yandexOrderSourceVersion;
const comparableOrders = rows => sum(rows,row=>Number.isFinite(row.sold) && row.sold>=0 &&
  Number.isFinite(row.ordered) && row.sold<=row.ordered ? row.ordered : 0);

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
