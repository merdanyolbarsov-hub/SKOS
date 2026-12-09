import {accountKey,shiftDays,startDate} from './marketplace-operations.mjs?v=20261209-unit-margin';

const nextMonth = month => {
  const [year,number] = month.split('-').map(Number);
  return new Date(Date.UTC(year,number,1)).toISOString().slice(0,10);
};
const later = (a,b) => a>b ? a : b;
const earlier = (a,b) => a<b ? a : b;

export const defaultMarketplaceMonth = startDate.slice(0,7);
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

export function planMarketplaceMonths(accounts,previous,today) {
  const refreshFrom = recentStart(today);
  // Capture FBS changes before a known Yandex FBY cabinet can report a stock increase.
  const yandexWarehouse = account => Number(account.market==='YM' && Boolean(previous[accountKey(account)]?.stockDay));
  const ordered = [...accounts].sort((a,b)=>yandexWarehouse(a)-yandexWarehouse(b));
  return ordered.flatMap(account=>{
    const cached = syncedMonthRanges(previous[accountKey(account)]);
    const availableFrom = account.market==='WB' ? wbAvailableFrom(today) : startDate;
    const {start,end} = marketplaceSyncPeriod(account);
    const closed = Boolean(end && end<today.slice(0,7));
    const from = later(availableFrom,start+'-01');
    const to = closed ? shiftDays(nextMonth(end),-1) : today;
    return [...periods(from,to)].filter(({month,from,through})=>{
      const saved = cached[month];
      if (!saved || saved.from>from || saved.through<through) return true;
      return !closed && through>=refreshFrom && saved.checked!==today;
    }).map(({month,from,through})=>({account,month,from,through}));
  });
}
