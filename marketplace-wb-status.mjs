import {makeWbStatusRequester} from './marketplace-api.mjs?v=20261212-funnel-shares';
import {accountKey,shiftDays} from './marketplace-operations.mjs?v=20261211-wb-status';

export const wbStatusSourceVersion = 3;
const pageSize = 1000;
const unavailable = error => [400,401,402,403,404].includes(error.status);
const localDay = value => {
  if (typeof value!=='string') return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed+10800000).toISOString().slice(0,10) : '';
};
const midnight = day=>Date.parse(day+'T00:00:00+03:00')/1000;
const nonempty = value=>typeof value==='string' && value.trim();
const integer = value=>typeof value==='number' ? value :
  typeof value==='string' && /^\d+$/.test(value) ? Number(value) : NaN;
function wbCursor(value) {
  if (value===null) return 0;
  const number = integer(value);
  if (Number.isSafeInteger(number) && number>=0) return number;
  if (typeof value==='string' && /^\d{1,19}$/.test(value) && BigInt(value)<=9223372036854775807n) return value;
  return null;
}
function snapshotKey(value) {
  if (Number.isSafeInteger(value) && value>=0) return String(value);
  if (!nonempty(value)) return '';
  const text = value.trim();
  const iso = /^(\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$/.exec(text);
  if (!iso) return text;
  const stamp = Date.parse(iso[1]+iso[3]);
  return Number.isFinite(stamp) ? stamp+'.'+(iso[2] || '').replace(/0+$/,'') : text;
}

export function wbFbsArchiveBoundary(today) {
  const [year,month,day] = today.split('-').map(Number);
  const last = new Date(Date.UTC(year,month-3,0)).getUTCDate();
  return new Date(Date.UTC(year,month-4,Math.min(day,last))).toISOString().slice(0,10);
}

function evidence(refused = null,sold = null,returned = null,open = null,preDispatch = null) {
  return {refused,sold,returned,open,preDispatch};
}

function feedEvidence({status,cancelType}) {
  if (status==='created') return evidence(null,null,null,1,0);
  if (status==='buyout') return evidence(0,1,null,0,0);
  if (status==='returnDefective') return {...evidence(0,1,1,0,0),returnReason:'Возврат по браку'};
  if (status==='return') return evidence(0,1,1,0,0);
  if (status==='cancel' && ['receipt','expire'].includes(cancelType)) return evidence(1,0,0,0,0);
  // Cancellation in the app is before receipt, which does not establish whether it shipped.
  if (status==='cancel' && cancelType==='app') return evidence(0,0,0,0);
  if (status==='cancel') return evidence(null,null,null,0);
  return evidence();
}

const openFbsStatuses = new Set(['waiting','sorted','ready_for_pickup','accepted_by_carrier','sent_to_carrier']);

function fbsEvidence(status) {
  if (status==='canceled_by_client') return evidence(1,0,0,0,0);
  // This FBS cancellation is available to the buyer only before assembly.
  if (status==='declined_by_client') return evidence(0,0,0,0,1);
  if (status==='sold') return evidence(0,1,null,0,0);
  if (openFbsStatuses.has(status)) return evidence(null,null,null,1,0);
  if (status==='defect') return {...evidence(null,null,null,0),cancelReason:'Отмена по браку'};
  if (status==='canceled') return evidence(null,null,null,0);
  return evidence();
}

async function loadFbsPages(load) {
  const seen = new Set(), rows = [];
  let next = 0;
  do {
    if (seen.has(next) || seen.size>=1000) throw new Error('WB повторил страницу сборочных заданий.');
    seen.add(next);
    const page = await load(next);
    const orders = page?.orders;
    const following = wbCursor(page?.next);
    if (!Array.isArray(orders) || (orders.length && following===null)) {
      throw new Error('WB прислал неполную страницу сборочных заданий.');
    }
    rows.push(...orders);
    next = orders.length ? following : 0;
  } while (next);
  return rows;
}

async function fbsArchive(request, account, month, from, through) {
  const [year,number] = month.split('-').map(Number);
  const rows = await loadFbsPages(next=>request(account,'wb-fbs-archive',{year,month:number,next,limit:pageSize}));
  return rows.map(({rid,createdAt,wbStatus})=>{
    const date = localDay(createdAt);
    if (!nonempty(rid) || !date || !nonempty(wbStatus)) throw new Error('WB прислал архивное задание без даты, ID или статуса.');
    return {id:rid.trim(),date,scheme:'FBS',...fbsEvidence(wbStatus)};
  }).filter(row=>row.date>=from && row.date<=through);
}

async function currentFbs(request, account, from, through, onProgress) {
  const tasks = new Map();
  for (let first=from;first<=through;first=shiftDays(first,28)) {
    const last = shiftDays(first,27);
    const end = last<through ? last : through;
    const rows = await loadFbsPages(next=>request(account,'wb-fbs-orders',
      {dateFrom:midnight(first),dateTo:midnight(shiftDays(end,1))-1,next,limit:pageSize}));
    for (const {id:rawId,rid,createdAt,deliveryType} of rows) {
      const id = integer(rawId);
      const date = localDay(createdAt);
      if (!Number.isSafeInteger(id) || id<=0 || !nonempty(rid) || !date) {
        throw new Error('WB прислал сборочное задание без даты или ID.');
      }
      if (date<first || date>end || (deliveryType && deliveryType!=='fbs')) continue;
      const row = {id:rid.trim(),date,scheme:'FBS'};
      const prior = tasks.get(id);
      if (prior && (prior.id!==row.id || prior.date!==row.date)) throw new Error('WB прислал противоречивые ID сборки.');
      tasks.set(id,row);
    }
  }
  const keys = [...tasks.keys()], records = [];
  for (let offset=0;offset<keys.length;offset+=pageSize) {
    onProgress('Запрашиваем статусы заказов FBS');
    const batch = new Set(keys.slice(offset,offset+pageSize));
    const response = await request(account,'wb-fbs-status',{},{orders:[...batch]});
    if (!Array.isArray(response?.orders)) throw new Error('WB прислал неизвестный формат статусов FBS.');
    for (const {id:rawId,wbStatus} of response.orders) {
      const id = integer(rawId);
      if (!batch.delete(id) || !nonempty(wbStatus)) throw new Error('WB не подтвердил однозначную привязку статуса FBS.');
      records.push({...tasks.get(id),...fbsEvidence(wbStatus)});
    }
  }
  return records;
}

async function orderFeed(request, account, from, through, today, onProgress) {
  const rows = new Map();
  const selectedPeriod = {start:from+'T00:00:00+03:00',...(through<today ? {end:through+'T23:59:59+03:00'} : {})};
  let snapshotTime, offset = 0;
  const splitFeed = async ()=>{
    if (from===through) throw new Error('WB не подтвердил снимок для продолжения ленты за '+from+'.');
    const middle = shiftDays(from,Math.floor((Date.parse(through)-Date.parse(from))/172800000));
    const first = await orderFeed(request,account,from,middle,today,onProgress);
    const second = await orderFeed(request,account,shiftDays(middle,1),through,today,onProgress);
    return [...first,...second];
  };
  for (let pageNumber=1;pageNumber<=1000;pageNumber++) {
    onProgress('Лента заказов WB · страница '+pageNumber);
    const response = await request(account,'wb-order-feed',{},
      {selectedPeriod,pagination:{offset,limit:pageSize,...(snapshotKey(snapshotTime) && {snapshotTime})}});
    const data = response?.data ?? response;
    const returnedSnapshot = data?.snapshotTime ?? data?.pagination?.snapshotTime ?? response?.snapshotTime;
    const returnedKey = snapshotKey(returnedSnapshot);
    if (!Array.isArray(data?.orders) || data.orders.length>pageSize) {
      throw new Error('WB прислал неизвестный формат ленты заказов.');
    }
    if (returnedKey && snapshotKey(snapshotTime) && returnedKey!==snapshotKey(snapshotTime)) {
      return splitFeed();
    }
    if (!snapshotKey(snapshotTime) && returnedKey) snapshotTime = returnedSnapshot;
    let added = 0;
    for (const row of data.orders) {
      const date = localDay(row.createdAt);
      if (!nonempty(row.srid) || !date || !nonempty(row.status)) throw new Error('WB прислал заказ без даты, ID или статуса.');
      const entry = {id:row.srid.trim(),date,scheme:row.isMp===false ? 'FBO' : row.isMp===true ? 'FBS' : '',...feedEvidence(row)};
      const prior = rows.get(entry.id);
      if (prior && JSON.stringify(prior)!==JSON.stringify(entry)) throw new Error('WB прислал разные статусы заказа в одном снимке.');
      if (!prior) added++;
      rows.set(entry.id,entry);
    }
    if (data.orders.length<pageSize) return [...rows.values()];
    if (!snapshotKey(snapshotTime)) return splitFeed();
    if (!added) throw new Error('WB повторил страницу ленты заказов.');
    offset += data.orders.length;
  }
  throw new Error('Превышен размер одной выгрузки ленты заказов WB.');
}

function combine(left,right) {
  if (!left) return right;
  const differs = field=>left[field]!=null && right[field]!=null && left[field]!==right[field];
  const conflict = left.conflict || left.date!==right.date || (left.scheme && right.scheme && left.scheme!==right.scheme) ||
    ['refused','sold','returned'].some(differs);
  if (conflict) return {id:right.id,date:right.date,scheme:'',...evidence(),conflict:true};
  const stateConflict = differs('open') || differs('preDispatch');
  return {...right,scheme:right.scheme || left.scheme,
    ...evidence(right.refused ?? left.refused,right.sold ?? left.sold,right.returned ?? left.returned,
      stateConflict ? null : right.open ?? left.open,stateConflict ? null : right.preDispatch ?? left.preDispatch)};
}

export function createWbStatusLoader(config,dependencies) {
  const request = makeWbStatusRequester(config,dependencies);
  const blocked = new Map(), feeds = new Map();
  const disabled = (key,source)=>blocked.get(key)?.has(source);
  const canLoad = (account,through,today)=>{
    const key = accountKey(account);
    return !disabled(key,'fbs') || (through>=shiftDays(today,-29) && !disabled(key,'feed'));
  };
  return {canLoad,async load(account,task,today,previous = {},onProgress = ()=>{}) {
    const key = accountKey(account);
    const {month,from,through} = task;
    const cutoff = wbFbsArchiveBoundary(today);
    const groups = {}, issues = [];
    const read = async (source,load)=>{
      if (disabled(key,source)) return;
      try {
        groups[source] = await load();
      } catch (error) {
        dependencies?.signal?.throwIfAborted();
        issues.push(error);
        if (unavailable(error)) {
          if (!blocked.has(key)) blocked.set(key,new Set());
          blocked.get(key).add(source);
        }
      }
    };
    const recent = shiftDays(today,-29);
    if (through>=recent) {
      await read('feed',async ()=>{
        const last = account.syncTo && account.syncTo<today.slice(0,7) ?
          (through<today ? through : today) : today;
        const cacheKey = key+'/'+recent+'/'+last;
        if (!feeds.has(cacheKey)) feeds.set(cacheKey,await orderFeed(request,account,recent,last,today,onProgress));
        return feeds.get(cacheKey);
      });
    }
    await read('fbs',async ()=>{
      const archive = from<cutoff ? await fbsArchive(request,account,month,from,
        through<cutoff ? through : shiftDays(cutoff,-1)) : [];
      const active = through>=cutoff ? await currentFbs(request,account,from>cutoff ? from : cutoff,through,onProgress) : [];
      return [...archive,...active];
    });
    if (!Object.keys(groups).length) return {months:previous,issues,updated:false};
    const months = {...previous};
    const rows = new Map();
    for (const row of [...(groups.fbs || []),...(groups.feed || [])]) {
      if (row.date<from || row.date>through) continue;
      rows.set(row.id,combine(rows.get(row.id),row));
    }
    const saved = new Map((previous[month]?.facts || []).map(row=>[row.id,row]));
    for (const [id,row] of rows) {
      if (['refused','sold','returned','open','preDispatch'].every(field=>row[field]==null)) saved.delete(id);
      else saved.set(id,row);
    }
    months[month] = {checked:today,sourceVersion:wbStatusSourceVersion,facts:[...saved.values()],sources:Object.keys(groups)};
    return {months,issues,updated:true};
  }};
}
