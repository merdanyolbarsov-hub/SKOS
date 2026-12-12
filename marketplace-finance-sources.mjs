import {makeRequester} from './marketplace-api.mjs?v=20261212-ym-finance';
import {shiftDays} from './marketplace-operations.mjs?v=20261211-wb-status';
import {isMarketplaceMonth,marketplaceMonthInPeriod} from './marketplace-months.mjs?v=20261211-month-refresh';

function monthRange(account,month,today) {
  if (!isMarketplaceMonth(month) || month>today.slice(0,7) || !marketplaceMonthInPeriod(account,month)) {
    throw new Error('Выберите прошедший или текущий месяц из периода работы кабинета.');
  }
  const [year,number] = month.split('-').map(Number);
  const end = new Date(Date.UTC(year,number,0)).toISOString().slice(0,10);
  return {from:month+'-01',through:today<end ? today : end};
}

export async function readWbFinanceMonth(config,account,month,today,dependencies) {
  const {from,through} = monthRange(account,month,today);
  const request = makeRequester(config,dependencies);
  const rows = [];
  let cursor = 0;
  for (let page=0; page<1000; page++) {
    const batch = await request(account,'wb-finance',{},{
      dateFrom:from,dateTo:through,limit:10000,rrdId:cursor,period:'daily'
    });
    if (!Array.isArray(batch)) throw new Error('WB прислал неизвестный формат финансового отчёта.');
    if (!batch.length) return {from,through,rows};
    for (const row of batch) {
      const id = row?.rrdId ?? row?.rrd_id;
      if (!['number','string'].includes(typeof id) || (typeof id==='number' && !Number.isSafeInteger(id)) ||
          !/^\d+$/.test(String(id)) || !Number.isSafeInteger(Number(id)) || Number(id)<=cursor) {
        throw new Error('WB прислал повторную строку или некорректный курсор финансового отчёта.');
      }
      cursor = Number(id);
      rows.push(row);
    }
  }
  throw new Error('WB не подтвердил окончание финансового отчёта.');
}

export async function requestYandexFinanceMonth(config,account,month,today,dependencies,{orders = false,services = false,allStores = false} = {}) {
  const {from,through} = monthRange(allStores ? {} : account,month,today);
  const request = makeRequester(config,dependencies);
  let reply;
  try {
    const operation = orders ? 'ym-finance-orders' : services ? 'ym-services' : 'ym-netting';
    reply = await request(account,operation,{format:'FILE',language:'RU'},{
      businessId:Number(account.business),...(!allStores && {campaignIds:[Number(account.store)]}),dateFrom:from,dateTo:through
    });
  } catch (error) {
    if (orders && error.status===400 && from<shiftDays(today,-89) &&
        !error.message.includes('опубликована ли версия Worker')) {
      error.olderOrderReportRejected = true;
      error.message += ' Яндекс Маркет отклонил запрос за '+month+'. Без подписки и на тарифе «Лайт» отчёт «По заказам» доступен за последние 90 дней.';
    }
    throw error;
  }
  const reportId = reply?.result?.reportId;
  if (reply?.status!=='OK' || typeof reportId!=='string' || !/^[A-Za-z0-9_-]{1,128}$/.test(reportId)) {
    throw new Error('Яндекс Маркет не подтвердил формирование финансового отчёта.');
  }
  return {reportId,from,through};
}

export async function readYandexFinanceStatus(config,account,reportId,dependencies) {
  const request = makeRequester(config,dependencies);
  const reply = await request(account,'ym-report-info',{reportId});
  const result = reply?.result;
  if (reply?.status!=='OK' || !result) throw new Error('Яндекс Маркет не вернул статус отчёта.');
  if (result.subStatus==='NO_DATA') return {state:'empty'};
  if (result.status==='PENDING' || result.status==='PROCESSING') return {state:'pending'};
  if (result.status==='DONE') {
    const url = URL.canParse(result.file) ? new URL(result.file) : null;
    if (url?.protocol!=='https:' || url.username || url.password) {
      throw new Error('Яндекс Маркет вернул недопустимую ссылку на отчёт.');
    }
    return {state:'ready',url:url.href};
  }
  throw Object.assign(new Error('Яндекс Маркет не сформировал отчёт'+
    (result.subStatus==='TOO_LARGE' ? ' · превышен размер' : '')+'.'),{reportFailed:true});
}

export async function readYandexBusinessCampaigns(config,account,dependencies) {
  const request = makeRequester(config,dependencies);
  const campaigns = new Map();
  const pages = new Set();
  let pageToken;
  do {
    if (pages.has(pageToken)) throw new Error('Яндекс Маркет повторил страницу списка магазинов.');
    pages.add(pageToken);
    const response = await request(account,'ym-campaigns',{limit:100,pageToken});
    if (!Array.isArray(response?.campaigns)) throw new Error('Яндекс Маркет не вернул список магазинов.');
    for (const item of response.campaigns) {
      if (String(item.business?.id)===String(account.business)) campaigns.set(String(item.id),item);
    }
    pageToken = response.paging?.nextPageToken;
  } while (pageToken);
  return campaigns;
}

export async function readYandexReportIdentity(config,account,dependencies) {
  const campaigns = await readYandexBusinessCampaigns(config,account,dependencies);
  const selected = campaigns.get(String(account.store));
  const normalize = value=>String(value ?? '').trim().toLocaleLowerCase('ru').replace(/\s+/g,' ');
  const name = normalize(selected?.domain);
  if (!name || [...campaigns.values()].filter(item=>normalize(item.domain)===name).length!==1) return null;
  return {business:String(account.business),name:selected.domain};
}

export async function readYandexReportOrderStores(config,account,month,today,orderNumbers,cachedOrders,dependencies,orderDates) {
  const request = makeRequester(config,dependencies);
  const wanted = new Set(orderNumbers);
  const known = new Map();
  for (const order of cachedOrders || []) {
    const id = String(order.id);
    if (wanted.has(id)) known.set(id,String(account.store));
  }
  const missing = ()=>[...wanted].filter(id=>!known.has(id) && /^\d+$/.test(id) && Number.isSafeInteger(Number(id)) && Number(id)>0);
  const dates = monthRange(account,month,today);
  const [year,number] = month.split('-').map(Number);
  const date = (offset,day)=>new Date(Date.UTC(year,number-1+offset,day)).toISOString().slice(0,10);
  const groups = new Map();
  for (const [id,days] of orderDates || []) {
    if (!wanted.has(id)) continue;
    for (const day of days) {
      const stamp = Date.parse(day+'T00:00:00Z');
      if (!Number.isFinite(stamp) || day>today || new Date(stamp).toISOString().slice(0,10)!==day) continue;
      if (!groups.has(day)) groups.set(day,new Set());
      groups.get(day).add(id);
    }
  }
  const windows = [{}];
  for (const [day,ids] of groups) windows.push({ids,range:{creationDateFrom:day,creationDateTo:shiftDays(day,1)}});
  function addWindows(from,through,updated = false) {
    for (let start=from;start<=through;start=shiftDays(start,30)) {
      const end = [shiftDays(start,30),shiftDays(through,1)].sort()[0];
      windows.push({range:updated ? {updateDateFrom:start+'T00:00:00Z',updateDateTo:end+'T00:00:00Z'} :
        {creationDateFrom:start,creationDateTo:end}});
    }
  }
  addWindows(dates.from,dates.through);
  addWindows(date(-1,1),date(0,0));
  addWindows(dates.from,dates.through,true);

  let rejected;
  for (const {ids:eligible,range} of windows) {
    const ids = missing().filter(id=>!eligible || eligible.has(id));
    for (let offset=0; offset<ids.length; offset+=50) {
      const batch = ids.slice(offset,offset+50);
      let result;
      try {
        result = await request(account,'ym-orders',{limit:50},{
          orderIds:batch.map(Number),fake:false,...(range && {dates:range})
        });
      } catch (error) {
        if (error.status!==400) throw error;
        rejected = error;
        continue;
      }
      if (!Array.isArray(result?.orders) || result.paging?.nextPageToken) {
        throw new Error('Яндекс Маркет не подтвердил полноту сверки заказов.');
      }
      for (const order of result.orders) {
        const id = String(order.orderId ?? ''), store = String(order.campaignId ?? '');
        if (order.fake || !batch.includes(id) || !/^\d+$/.test(store) || (known.has(id) && known.get(id)!==store)) {
          throw new Error('Ответ API содержит неоднозначную привязку заказа к магазину.');
        }
        known.set(id,store);
      }
    }
  }
  if (!known.size && rejected) throw rejected;
  return known;
}

export async function downloadYandexFinanceFile(status,{fetcher=fetch,signal} = {}) {
  const url = URL.canParse(status?.url) ? new URL(status.url) : null;
  if (status?.state!=='ready' || url?.protocol!=='https:' || url.username || url.password) {
    throw new Error('Яндекс Маркет не предоставил ссылку на готовый отчёт.');
  }
  const timeout = AbortSignal.timeout(120000);
  let response;
  try {
    response = await fetcher(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
      signal:signal ? AbortSignal.any([signal,timeout]) : timeout});
  } catch {
    signal?.throwIfAborted();
    throw new Error('Браузер не смог скачать готовый финансовый отчёт Яндекс Маркета.');
  }
  if (!response.ok || !response.body) throw new Error('Не удалось скачать отчёт Яндекс Маркета.');
  const limit = 64*1024*1024;
  const chunks = [];
  let length = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length>limit) throw new Error('Отчёт Яндекс Маркета превышает 64 МиБ.');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk,offset);
    offset += chunk.byteLength;
  }
  if (length<4 || new DataView(bytes.buffer).getUint32(0)!==0x504b0304) {
    throw new Error('Яндекс Маркет вернул файл неизвестного формата.');
  }
  return bytes;
}
