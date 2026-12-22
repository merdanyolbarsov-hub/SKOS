const firstDay = '2020-01-01';
const liveDays = 90;
const idle = Object.freeze({status:'idle',snapshots:Object.freeze([])});

function addDays(day,amount) {
  if (typeof day!=='string' || !/^\d{4}-\d{2}-\d{2}$/u.test(day)) return '';
  const date = new Date(day+'T00:00:00Z');
  if (date.toJSON()?.slice(0,10)!==day) return '';
  date.setUTCDate(date.getUTCDate()+amount);
  return date.toISOString().slice(0,10);
}

function newer(row,previous) {
  if (!previous) return true;
  if (row.accountVersions || previous.accountVersions) return JSON.stringify(row.accountVersions)!==JSON.stringify(previous.accountVersions) || (row.receivedAt || '')>(previous.receivedAt || '');
  if (row.slot!==previous.slot) return row.slot>previous.slot;
  return (row.receivedAt || '')>(previous.receivedAt || '');
}

export function createDotSummarySource({onChange=()=>{}}={}) {
  let session;

  function notify(current) {
    if (current!==session || current.queued) return;
    current.queued = true;
    queueMicrotask(()=>{
      current.queued = false;
      if (current===session) onChange();
    });
  }

  function merge(current,rows,from,through) {
    let changed = false;
    for (const row of rows) {
      const day = row?.date;
      if (!addDays(day,0) || day<from || day>through ||
          !Number.isInteger(row.slot) || row.slot<0 || row.slot>21 || row.slot%3) continue;
      if (!newer(row,current.byDay.get(day))) continue;
      current.byDay.set(day,row);
      changed = true;
    }
    if (changed) current.snapshots = [...current.byDay.values()].sort((a,b)=>a.date.localeCompare(b.date));
    return changed;
  }

  function stopRecent(current) {
    const old = current.recent;
    current.recent = null;
    old?.stop?.();
  }

  function reset() {
    const previous = session;
    session = undefined;
    if (previous) stopRecent(previous);
  }

  async function readHistory(current) {
    const target = current.cutoff;
    if (current.fetchingHistory || current.historyThrough>=target || current.historyError===target) return;
    const from = addDays(current.historyThrough,1);
    current.fetchingHistory = true;
    try {
      const rows = await current.store.listRange(from,target);
      if (current!==session) return;
      merge(current,rows,from,target);
      current.historyThrough = target;
      current.historyError = '';
    } catch {
      if (current===session) current.historyError = target;
    } finally {
      if (current===session) {
        current.fetchingHistory = false;
        if (current.cutoff!==target) void readHistory(current);
        notify(current);
      }
    }
  }

  function watchRecent(current) {
    stopRecent(current);
    const liveFrom = addDays(current.today,-liveDays);
    const from = liveFrom<firstDay ? firstDay : liveFrom;
    const through = addDays(current.today,1);
    const recent = current.recent = {status:'loading'};
    const active = ()=>current===session && current.recent===recent;
    const accept = rows=>{
      if (!active()) return;
      const changed = merge(current,rows,from,through);
      const wasReady = recent.status==='ready';
      recent.status = 'ready';
      if (changed || !wasReady) notify(current);
    };
    const fail = ()=>{
      if (!active()) return;
      recent.status = 'error';
      notify(current);
    };
    if (typeof current.store.watchRange==='function') {
      try {
        recent.stop = current.store.watchRange(from,through,accept,fail);
      } catch {
        fail();
      }
    } else {
      Promise.resolve().then(()=>current.store.listRange(from,through)).then(accept,fail);
    }
  }

  function read(store,today) {
    if (typeof store?.listRange!=='function' || !addDays(today,0) || today<firstDay) {
      reset();
      return idle;
    }
    if (store!==session?.store) {
      reset();
      session = {store,byDay:new Map(),snapshots:idle.snapshots,historyThrough:addDays(firstDay,-1)};
    }
    const current = session;
    if (today!==current.today) {
      current.today = today;
      current.cutoff = addDays(today,-liveDays-1);
      void readHistory(current);
      watchRecent(current);
    }
    const status = current.historyError===current.cutoff || current.recent.status==='error' ? 'error' :
      current.historyThrough<current.cutoff || current.recent.status!=='ready' ? 'loading' : 'ready';
    const stale = Boolean(current.snapshots.length && (status!=='ready' || current.refreshFailed));
    return {status,snapshots:current.snapshots,...(stale && {stale})};
  }

  async function refresh(day=session?.today) {
    const current = session;
    if (!current || !addDays(day,0) || day<firstDay) return false;
    try {
      const rows = await current.store.listRange(day,day);
      if (current!==session) return false;
      merge(current,rows,day,day);
      current.refreshFailed = false;
      return true;
    } catch {
      if (current===session) current.refreshFailed = true;
      return false;
    } finally {
      notify(current);
    }
  }

  return {read,refresh,reset};
}
