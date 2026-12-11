import {makeRequester} from './marketplace-api.mjs?v=20261211-finance-sources';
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

export async function requestYandexFinanceMonth(config,account,month,today,dependencies,{orders = false} = {}) {
  const {from,through} = monthRange(account,month,today);
  const request = makeRequester(config,dependencies);
  const reply = await request(account,orders ? 'ym-finance-orders' : 'ym-netting',{format:'FILE',language:'RU'},{
    businessId:Number(account.business),campaignIds:[Number(account.store)],dateFrom:from,dateTo:through
  });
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
