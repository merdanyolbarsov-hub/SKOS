import {accountKey,marketplaceAccountInScope,marketplaceOrderScheme,shiftDays,startDate}
  from './marketplace-operations.mjs?v=20261218-order-filters';

const nextMonth = month => {
  const [year,number] = month.split('-').map(Number);
  return new Date(Date.UTC(year,number,1)).toISOString().slice(0,10);
};
const later = (a,b) => a>b ? a : b;
const earlier = (a,b) => a<b ? a : b;

export const defaultMarketplaceMonth = startDate.slice(0,7);
export const yandexFinanceSourceVersion = 4;
export const ozonFinanceSourceVersion = 1;
export const yandexOrderSourceVersion = 3;
export const isMarketplaceMonth = value => typeof value==='string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) &&
  value>=defaultMarketplaceMonth;

export function marketplaceSyncPeriod(account) {
  return {
    start: isMarketplaceMonth(account.syncFrom) ? account.syncFrom : defaultMarketplaceMonth,
    end: isMarketplaceMonth(account.syncTo) ? account.syncTo : ''
  };
}

export function marketplaceMonthInPeriod(account,month) {
  const {start,end} = marketplaceSyncPeriod(account);
  return month>=start && (!end || month<=end);
}

function* periods(from,to) {
  if (from>to) return;
  for (let start=from.slice(0,7)+'-01'; start<=to; start=nextMonth(start.slice(0,7))) {
    const month = start.slice(0,7);
    yield {month,from:later(start,from),through:earlier(shiftDays(nextMonth(month),-1),to)};
  }
}

export function syncedMonthRanges(cached) {
  if (cached?.syncedMonths) return cached.syncedMonths;
  if (!cached?.since || !cached.through || cached.since>cached.through) return {};
  return Object.fromEntries([...periods(later(startDate,cached.since),cached.through)]
    .map(({month,...range})=>[month,range]));
}

export function coverageBounds(syncedMonths) {
  let since = '', through = '';
  for (const {from,through:end} of Object.values(syncedMonths).sort((a,b)=>a.from.localeCompare(b.from))) {
    if (!through || from>shiftDays(through,1)) since = from;
    through = later(through,end);
  }
  return {since,through};
}

export const recentStart = today => shiftDays(today.slice(0,7)+'-01',-1).slice(0,7)+'-01';
export const wbAvailableFrom = today => later(startDate,shiftDays(today,-89));

export function inactiveMarketplaceMonth(account, checks, cached, today, lastReport = '') {
  const {start,end} = marketplaceSyncPeriod(account);
  if (account.archived || account.paused || end) return '';
  const current = today.slice(0,7);
  const through = Object.keys(checks).filter(month=>isMarketplaceMonth(month) && month<current).sort().at(-1);
  if (!through) return '';
  const previous = month=>shiftDays(month+'-01',-1).slice(0,7);
  const first = previous(previous(through));
  if (first<start || lastReport>=first) return '';

  const confirmedEmpty = month => {
    const check = checks[month];
    return check?.state==='empty' && check.empty===true && check.checked>=nextMonth(month) &&
      (!check.payments || (!check.payments.partial && !check.payments.accrued && !check.payments.withheld &&
        !check.payments.refunded && !check.payments.net)) &&
      (account.market!=='YM' || check.sourceVersion===yandexFinanceSourceVersion);
  };
  if (![first,previous(through),through].every(confirmedEmpty)) return '';
  if (Object.entries(checks).some(([month,check])=>month>through && check?.state!=='empty') ||
      Object.entries(syncedMonthRanges(cached)).some(([month,check])=>month>=first && check.empty===false)) {
    return '';
  }
  return through;
}

export function planMarketplaceFinanceMonths(accounts,checks,today,selectedMonth,{automatic = false, isClosed = ()=>false} = {}) {
  const recent = recentStart(today).slice(0,7);
  const tasks = accounts.flatMap(account=>{
    const checked = checks[accountKey(account)] || {};
    const {start,end} = marketplaceSyncPeriod(account);
    const to = end && end<today.slice(0,7) ? shiftDays(nextMonth(end),-1) : today;
    const from = selectedMonth ? later(start,selectedMonth) : start;
    const through = selectedMonth ? earlier(to,shiftDays(nextMonth(selectedMonth),-1)) : to;
    return [...periods(from+'-01',through)].filter(({month,through:endOfRange})=>{
      if (isClosed(month)) return false;
      const check = checked[month];
      const day = check?.checked;
      const oldYandexSource = account.market==='YM' && check?.sourceVersion!==yandexFinanceSourceVersion;
      const oldOzonSource = account.market==='OZON' && month>=recent && check && !check.empty &&
        check.sourceVersion!==ozonFinanceSourceVersion;
      if (automatic && !selectedMonth && !oldYandexSource && check?.retryOn>today) return false;
      return selectedMonth || oldYandexSource || oldOzonSource || (month>=recent ? day!==today : !day || day<=endOfRange);
    }).map(period=>({...period,account}));
  });
  return tasks.sort((a,b)=>Number(b.month>=recent)-Number(a.month>=recent) || a.month.localeCompare(b.month));
}

export function marketplaceOrderCoverage(connections, cached, scope, today) {
  const accounts = new Map(Object.entries(cached));
  for (const account of connections) accounts.set(accountKey(account),account);
  let total = 0, missing = 0;
  for (const [key,account] of accounts) {
    if (!marketplaceAccountInScope(account,scope,key)) continue;
    const saved = syncedMonthRanges(cached[key]);
    const {start,end} = marketplaceSyncPeriod(account);
    const lastMonth = end || (account.archived ? Object.keys(saved).sort().at(-1) : today.slice(0,7));
    if (!lastMonth) continue;
    const first = later(start+'-01',scope.from || startDate);
    const last = earlier(earlier(today,scope.through || today),shiftDays(nextMonth(lastMonth),-1));
    for (const {month,from,through} of periods(first,last)) {
      if ((scope.year!=='ALL' && month.slice(0,4)!==scope.year) ||
          (scope.month!=='ALL' && month.slice(5)!==scope.month)) continue;
      total++;
      const range = saved[month];
      if (!range?.from || !range.through || range.from>from || range.through<through ||
          !marketplacePostingSchemeCovered(range,scope.scheme,from,through) ||
          (account.market==='YM' && range.sourceVersion!==yandexOrderSourceVersion)) missing++;
    }
  }
  return {total,missing};
}

export function marketplacePostingSchemeCovered(range,scheme = 'ALL',from,through) {
  if (!range?.postingPartial) return true;
  const requested = marketplaceOrderScheme(scheme);
  if (requested!=='FBO' && requested!=='FBS') return false;
  if (range.postingsChecked && (range.postingsChecked.from>from || range.postingsChecked.through<through)) return false;
  const unavailable = range.postingIssues?.map(issue=>marketplaceOrderScheme(String(issue).split(' — ')[0]));
  return Boolean(unavailable?.length && unavailable.every(item=>['FBO','FBS'].includes(item)) &&
    !unavailable.includes(requested));
}

export function planMarketplaceMonths(accounts,previous,today,needsSupplement = ()=>false, {
  month: selectedMonth, refreshed = new Set(), isClosed = ()=>false, prioritizeCurrent = false
} = {}) {
  const refreshFrom = recentStart(today);
  const currentMonth = today.slice(0,7);
  // Capture FBS changes before a known Yandex FBY cabinet can report a stock increase.
  const yandexWarehouse = account => Number(account.market==='YM' && Boolean(previous[accountKey(account)]?.stockDay));
  const ordered = [...accounts].sort((a,b)=>yandexWarehouse(a)-yandexWarehouse(b));
  const pending = ordered.flatMap(account=>{
    const cached = syncedMonthRanges(previous[accountKey(account)]);
    const availableFrom = account.market==='WB' ? wbAvailableFrom(today) : startDate;
    const {start,end} = marketplaceSyncPeriod(account);
    const probeCurrent = prioritizeCurrent && !selectedMonth && account.inferredInactive;
    const closed = Boolean(end && end<currentMonth && !probeCurrent);
    const to = closed ? shiftDays(nextMonth(end),-1) : today;
    const selectedFrom = selectedMonth ? later(start+'-01',selectedMonth+'-01') : start+'-01';
    const selectedThrough = selectedMonth ? earlier(to,shiftDays(nextMonth(selectedMonth),-1)) : to;
    const tasks = [...periods(selectedFrom,selectedThrough)].flatMap(({month,from,through})=>{
      if (isClosed(month) || (probeCurrent && end && month>end && month!==currentMonth)) return [];
      const saved = cached[month];
      const taskAccount = probeCurrent && month===currentMonth ? {...account,syncTo:''} : account;
      const task = {account:taskAccount,month,from,through};
      const available = later(from,availableFrom);
      const force = selectedMonth===month && !refreshed.has(accountKey(account));
      const oldYandexSource = account.market==='YM' && saved?.sourceVersion!==yandexOrderSourceVersion;
      const refresh = (!account.inferredInactive || month===currentMonth) && through>=refreshFrom;
      if (available<=through && (force || !saved || saved.from>available || saved.through<through ||
          oldYandexSource || ((refresh || saved.postingPartial) && saved.checked!==today))) return [{...task,from:available}];
      if (account.inferredInactive && saved?.empty) return [];
      return needsSupplement(task,previous[accountKey(account)]) ? [{...task,onlySupplement:true}] : [];
    });
    return account.market==='WB' ? tasks.sort((a,b)=>{
      if (a.onlySupplement && b.onlySupplement) return b.month.localeCompare(a.month);
      return Number(Boolean(a.onlySupplement))-Number(Boolean(b.onlySupplement));
    }) : tasks;
  });
  const currentOrders = task=>Number(task.month===currentMonth && !task.onlySupplement);
  return prioritizeCurrent ? pending.sort((a,b)=>currentOrders(b)-currentOrders(a)) : pending;
}
