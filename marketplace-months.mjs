import {accountKey,shiftDays,startDate} from './marketplace-operations.mjs?v=20261209-unit-margin';

const nextMonth = month => {
  const [year,number] = month.split('-').map(Number);
  return new Date(Date.UTC(year,number,1)).toISOString().slice(0,10);
};
const later = (a,b) => a>b ? a : b;
const earlier = (a,b) => a<b ? a : b;

function* periods(from,to) {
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
    return [...periods(availableFrom,today)].filter(({month,from,through})=>{
      const saved = cached[month];
      if (!saved || saved.from>from || saved.through<through) return true;
      return through>=refreshFrom && saved.checked!==today;
    }).map(({month,from,through})=>({account,month,from,through}));
  });
}
