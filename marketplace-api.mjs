import {accountKey, marketplaceOrderScheme, mergeAccount, number, ozonFunnelLine, shiftDays, startDate, sum}
  from './marketplace-operations.mjs?v=20261218-order-filters';
import {reconcileFbsReturns} from './marketplace-fbs-fifo.mjs?v=20261212-api-recovery';
import './marketplace-colors.js?v=20261216-color-aliases';
import {coverageBounds,marketplaceMonthInPeriod,recentStart,rememberMarketplaceOrderRange,syncedMonthRanges,yandexOrderSourceVersion}
  from './marketplace-months.mjs?v=20261220-order-ranges';

const gatewayStatuses = new Set([502,503,504]);
const transientStatuses = new Set([408,429,500,...gatewayStatuses]);
const retryDelays = [10000,30000,60000];
const wbStatistics = new Set(['wb-orders','wb-sales']);
const ozonPostingOperations = [['FBO','ozon-fbo'],['FBS','ozon-fbs']];
const ozonOpenStatuses = new Set(['acceptance_in_progress','arbitration','awaiting_approve','awaiting_deliver',
  'awaiting_packaging','awaiting_registration','awaiting_verification','client_arbitration','delivering','driver_pickup']);
const ozonPostingChecks = new Set(['ozon-roles','ozon-fbo','ozon-fbs','ozon-stock']);
const ozonFinanceReads = new Set(['ozon-accruals','ozon-returns','ozon-accrual-types','ozon-accrual-postings','ozon-balance']);
const yandexReports = new Set(['ym-netting','ym-services','ym-finance-orders']);
const financialChecks = new Set(['wb-finance',...ozonFinanceReads,...yandexReports,'ym-report-info']);
const financeIdentifierFields = new Set(['accrual_id','id','sku','last_id','rrdId','rrd_id']);

function readFinanceJson(text) {
  return JSON.parse(text,(key,value,context)=>
    financeIdentifierFields.has(key) && Number.isInteger(value) && !Number.isSafeInteger(value) &&
    /^\d+$/.test(context?.source || '') ? context.source : value);
}
function sleep(ms,signal) {
  return new Promise((resolve,reject)=>{
    signal?.throwIfAborted();
    const complete = () => {
      signal?.removeEventListener('abort',cancel);
      resolve();
    };
    const timer = setTimeout(complete,ms);
    const cancel = () => { clearTimeout(timer); reject(signal.reason); };
    signal?.addEventListener('abort',cancel,{once:true});
  });
}
const day = value=>String(value || '').match(/^\d{4}-\d{2}-\d{2}/)?.[0] || '';
const code = value=>String(value ?? '').trim();
const colorFields = row => {
  const value = [row.color,row.colorName,row.color_name].find(label=>typeof label==='string' && label.trim());
  const color = globalThis.normalizeSkosColor(value);
  return color ? {color} : {};
};
const positive = value=>Math.max(0,number(value) ?? 0);
const multiply = (price,qty)=>price == null ? null : price * qty;
const check = (value, label) => {
  if (!Array.isArray(value)) throw new Error('Неизвестный формат ответа: '+label+'.');
  return value;
};

function scheduledAt(timing,key) {
  return Math.max(timing.deadlines?.get(key) || 0,timing.read?.(key) || 0);
}
function scheduleAt(timing,key,until) {
  (timing.deadlines ||= new Map()).set(key,until);
  timing.write?.(key,until);
}
const marketplacePauseKey = (market,scope) => 'pause-'+market+(scope ? '-'+scope : '');
export const marketplacePauseUntil = (timing,market,scope) => scheduledAt(timing,marketplacePauseKey(market,scope));
export const isTemporaryMarketplaceError = error => error?.temporary || transientStatuses.has(error?.status);

function validMarketplaceWorker(relay) {
  if (typeof relay?.proxy!=='string' || typeof relay.relayKey!=='string' || !relay.relayKey.trim()) return null;
  try {
    const url = new URL(relay.proxy);
    if (url.protocol==='https:' && !url.username && !url.password && !url.search && !url.hash) return relay;
  } catch {}
  return null;
}

export function marketplaceWorker(config,market) {
  const dedicated = market==='WB' || market==='YM' ? config.workers?.[market] : null;
  return validMarketplaceWorker(dedicated ?? config);
}

async function workerLacksOperation(response,signal) {
  if (response.status!==400) return false;
  const reply = await response.clone().json().catch(()=>null);
  signal?.throwIfAborted();
  return ['Неизвестная операция или пустой ключ.','Неизвестная операция Яндекс Маркета или пустой ключ.',
    'Неизвестная операция WB или пустой ключ.'].includes(reply?.error);
}

function serverDelay(response,now) {
  const value = response.headers.get('Retry-After');
  const parsed = /^\d+(\.\d+)?$/.test(value || '') ? Number(value)*1000 : Date.parse(value)-now;
  const rateLimitDelay = Number(response.headers.get('X-Ratelimit-Retry'))*1000;
  return Math.max(0,Number.isFinite(parsed) ? parsed : 0,Number.isFinite(rateLimitDelay) ? rateLimitDelay : 0);
}

async function requestError(response,operation,signal) {
  let message = `${operation}: HTTP ${response.status}.`;
  let workerOperationUnavailable = false;
  if ([401,403].includes(response.status)) {
    const reply = await response.json().catch(()=>null);
    signal?.throwIfAborted();
    const upstreamRejected = reply?.error==='Площадка отклонила запрос.';
    const accessSource = reply?.error==='Проверьте ключ Worker.' ? 'worker' :
      reply?.error==='Недоступный источник.' ? 'origin' : upstreamRejected ? 'marketplace' : 'unknown';
    if (accessSource==='worker') {
      message += ' Worker отклонил свой ключ. Проверьте ключ в «Настройки Worker».';
    } else if (accessSource==='origin') {
      message += ' Worker запрещает запросы с этого адреса SKOS.';
    } else if (operation.startsWith('wb-') && upstreamRejected) {
      const category = operation.startsWith('wb-fbs-') ? 'Маркетплейс' :
        operation==='wb-order-feed' || operation==='wb-buyout-history' || operation.startsWith('wb-stock-') ? 'Аналитика' :
        operation==='wb-finance' ? 'Финансы' : 'Статистика';
      message += ' Wildberries отклонил API-токен кабинета. Проверьте срок токена и категорию «'+category+'».';
    } else if (ozonPostingChecks.has(operation) && upstreamRejected) {
      message += response.status===401
        ? ' Ozon отклонил ключ кабинета. Проверьте, что Client ID и API-ключ из одного кабинета.'
        : ' Ozon не разрешил этот метод. Проверьте права API-ключа кабинета.';
    } else if (upstreamRejected) {
      const service = operation.startsWith('ozon-') ? 'Ozon' : 'Яндекс Маркет';
      message += ' '+service+' отклонил ключ кабинета. Проверьте срок ключа и права на '+
        (financialChecks.has(operation) ? 'чтение финансов и возвратов.' : 'чтение заказов, магазинов и остатков.');
    } else {
      message += ' Проверьте ключ API кабинета и настройки Worker.';
    }
    return Object.assign(new Error(message),{status:response.status,upstreamRejected,accessSource});
  }
  if (financialChecks.has(operation) && [400,404].includes(response.status)) {
    const reply = await response.json().catch(()=>null);
    signal?.throwIfAborted();
    if (reply?.error?.startsWith?.('Неизвестная операция') || response.status===404) {
      message += ' Проверьте, опубликована ли версия Worker с методом финансового API.';
    }
  }
  if (operation==='wb-buyout-history' || operation==='wb-order-feed' || operation.startsWith('wb-fbs-')) {
    if ([400,404].includes(response.status)) {
      const reply = await response.json().catch(()=>null);
      signal?.throwIfAborted();
      if (reply?.error?.startsWith?.('Неизвестная операция')) {
        workerOperationUnavailable = true;
        message += operation==='wb-buyout-history' ? ' Настроенный Worker ещё не поддерживает историю выкупа WB.' :
          ' Настроенный Worker ещё не поддерживает этот запрос статусов WB.';
      }
    }
  }
  if (operation.startsWith('ozon-') && gatewayStatuses.has(response.status)) {
    const reply = await response.json().catch(()=>null);
    signal?.throwIfAborted();
    if (reply?.error==='Площадка отклонила запрос.') {
      message += ' Worker получил этот код от Ozon.';
    } else if (reply?.error==='Не удалось связаться с площадкой.') {
      message += ' Worker сообщил о сбое связи с Ozon.';
    }
  }
  let upstreamRejected = false;
  if (ozonPostingChecks.has(operation) && [400,404].includes(response.status)) {
    const reply = await response.json().catch(()=>null);
    signal?.throwIfAborted();
    workerOperationUnavailable = reply?.error==='Неизвестная операция или пустой ключ.';
    upstreamRejected = reply?.error==='Площадка отклонила запрос.';
    if (workerOperationUnavailable) message += ' В настроенном Worker нет этого метода Ozon.';
    if (reply?.error==='Некорректный Client ID.') message += ' Проверьте Client ID кабинета Ozon.';
    if (upstreamRejected) message += ' Запрос отклонил Ozon.';
  }
  return Object.assign(new Error(message),{status:response.status,workerOperationUnavailable,upstreamRejected});
}

export function makeRequester(config,{fetcher=fetch,wait=sleep,now=Date.now,random=Math.random,signal,timing={},
  rateScope,onAccess,retries=retryDelays.length}={}) {
  const common = validMarketplaceWorker(config);
  const commonOperations = new Set();
  return async function request(account,operation,params={},body) {
    const primary = marketplaceWorker(config,account.market);
    if (!primary) throw new Error('Сначала сохраните HTTPS-адрес и ключ Worker для выбранной площадки.');
    const operationKey = account.market+'/'+operation;
    const fallback = primary!==common && common && new URL(primary.proxy).href!==new URL(common.proxy).href &&
      typeof account.token==='string' && account.token.trim() && account.token.length<=3072 ? common : null;
    let relay = fallback && commonOperations.has(operationKey) ? fallback : primary;
    const send = destination => {
      const timeout = AbortSignal.timeout(40000);
      return fetcher(destination.proxy,{method:'POST',cache:'no-store',redirect:'error',credentials:'omit',
        signal:signal ? AbortSignal.any([signal,timeout]) : timeout,
        headers:{'Content-Type':'application/json','X-SKOS-Relay-Key':destination.relayKey},
        body:JSON.stringify({operation,params,body,token:account.token,client:account.client,store:account.store,business:account.business})});
    };
    const pauseKey = marketplacePauseKey(account.market,rateScope);
    const marketPauseError = (retryAt,status) => Object.assign(
      new Error(operation+(status ? ': HTTP '+status : '')+' · пауза API до '+new Date(retryAt).toLocaleString('ru-RU')+'.'),
      {status,retryAt,temporary:true});
    for (let attempt=0; attempt<=retries; attempt++) {
      signal?.throwIfAborted();
      const paused = scheduledAt(timing,pauseKey);
      if (paused>now()) throw marketPauseError(paused);
      const paced = wbStatistics.has(operation) ? ['wb-statistics',61000] :
        operation==='wb-finance' ? ['wb-finance',61000] :
        operation==='wb-order-feed' ? ['wb-order-feed',61000] :
        operation==='wb-buyout-history' ? [operation+'-'+accountKey(account),21000] :
        yandexReports.has(operation) ? [operation+'-'+account.business,121000] : null;
      const pause = Math.max(2000, Number(config.pause) || 0) + 300 + Math.round(random()*500);
      const nextRequest = Math.max(timing.lastRequest!=null ? timing.lastRequest+pause : 0,
        paced ? scheduledAt(timing,paced[0]) : 0);
      if (nextRequest>now()) await wait(nextRequest-now(),signal);
      signal?.throwIfAborted();
      const nextPause = scheduledAt(timing,pauseKey);
      if (nextPause>now()) throw marketPauseError(nextPause);
      timing.lastRequest = now();
      if (paced) scheduleAt(timing,paced[0],timing.lastRequest+paced[1]);
      let response;
      try {
        response = await send(relay);
        if (fallback && relay===primary && await workerLacksOperation(response,signal)) {
          relay = fallback;
          response = null;
          response = await send(relay);
        }
        if (response.ok) {
          const payload = (ozonFinanceReads.has(operation) || operation==='wb-finance') ?
            readFinanceJson(await response.text()) : await response.json();
          if (relay===fallback) commonOperations.add(operationKey);
          onAccess?.(account,operation,relay);
          return payload;
        }
      } catch {
        signal?.throwIfAborted();
        if (attempt===retries) {
          throw Object.assign(new Error(`${operation} · Worker недоступен или не ответил вовремя.`),{temporary:true});
        }
      }
      if (response?.ok) {
        await wait(retryDelays[attempt],signal);
        continue;
      }
      const retryAfter = response ? serverDelay(response,now()) : 0;
      if (response?.status===429 || (transientStatuses.has(response?.status) && retryAfter>=60000)) {
        const retryAt = now()+Math.max(60000,retryAfter);
        scheduleAt(timing,pauseKey,retryAt);
        throw marketPauseError(retryAt,response.status);
      }
      if (response && (!transientStatuses.has(response.status) || attempt===retries)) {
        const error = await requestError(response,operation,signal);
        if (error.accessSource) onAccess?.(account,operation,relay,error);
        throw error;
      }
      await wait(Math.max(retryDelays[attempt],retryAfter),signal);
    }
  };
}

export function makeWbStatusRequester(config,dependencies) {
  const configured = makeRequester(config,dependencies);
  const commonConfig = {...config,workers:{}};
  const common = marketplaceWorker(commonConfig,'WB');
  const separate = marketplaceWorker(config,'WB');
  if (!common || !separate || new URL(common.proxy).href===new URL(separate.proxy).href) return configured;
  const shared = makeRequester(commonConfig,dependencies);
  const unsupported = new Set();
  return async (account,operation,...args)=>{
    if (unsupported.has(operation)) return configured(account,operation,...args);
    try { return await shared(account,operation,...args); }
    catch (error) {
      if (!error.workerOperationUnavailable) throw error;
      unsupported.add(operation);
      return configured(account,operation,...args);
    }
  };
}

export async function testMarketplaceFinance(config,account,period,today,dependencies) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) ||
      period>today.slice(0,7) || !marketplaceMonthInPeriod(account,period)) {
    throw new Error('Выберите прошедший или текущий месяц из периода работы кабинета.');
  }
  const request = makeRequester(config,{...dependencies,retries:0});
  const [year,month] = period.split('-').map(Number);
  const from = period+'-01';
  const end = new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
  const through = today<end ? today : end;
  if (account.market==='WB') {
    const rows = check(await request(account,'wb-finance',{},{
      dateFrom:from,dateTo:through,limit:1,rrdId:0,period:'daily'
    }),'финансовый отчёт WB');
    return rows.length ? 'WB подтвердил доступ. Получена первая строка финансового отчёта.' :
      'WB подтвердил доступ. Финансовых строк за этот период в ответе нет.';
  }
  if (account.market==='OZON') {
    const results = [];
    try {
      const page = await request(account,'ozon-accruals',{},{date:through,last_id:''});
      const rows = check(page?.accruals,'финансовые начисления Ozon');
      results.push('Начисления '+through+' — '+(rows.length ? 'ответ со строками получен.' : 'пустой ответ.'));
    } catch (error) {
      dependencies?.signal?.throwIfAborted();
      results.push(error.message);
    }
    try {
      const page = await request(account,'ozon-returns',{},{limit:1,last_id:0,filter:{logistic_return_date:{
        time_from:from+'T00:00:00Z',time_to:through+'T23:59:59.999Z'
      }}});
      const rows = check(page?.returns,'возвраты Ozon');
      results.push(rows.length ? 'Возвраты — ответ со строками получен.' : 'Возвраты — пустой ответ.');
    } catch (error) {
      dependencies?.signal?.throwIfAborted();
      results.push(error.message);
    }
    return results.join(' ');
  }
  if (account.market==='YM') {
    const body = {businessId:Number(account.business),campaignIds:[Number(account.store)],dateFrom:from,dateTo:through};
    const results = [];
    for (const [operation,label] of [['ym-finance-orders','По заказам'],['ym-netting','По платежам']]) {
      try {
        const reply = await request(account,operation,{format:'FILE',language:'RU'},body);
        results.push(label+' — '+(reply?.status==='OK' && reply.result?.reportId ?
          'запрос принят.' : 'площадка не подтвердила формирование отчёта.'));
      } catch (error) {
        dependencies?.signal?.throwIfAborted();
        results.push(label+' — '+error.message);
      }
    }
    return results.join(' ');
  }
  throw new Error('Выберите кабинет WB, Ozon или Яндекс Маркета.');
}

async function tokenPages(load, read) {
  let token = '';
  const tokens = new Set(), rows = [];
  do {
    if (tokens.has(token) || tokens.size>=1000) throw new Error('Маркетплейс вернул неполный список страниц.');
    tokens.add(token);
    const [items,next] = read(await load(token));
    rows.push(...items);
    token = next || '';
  } while (token);
  return rows;
}

async function offsetPages(load, read, limit) {
  const rows = [];
  for (let offset=0; offset<limit*1000; offset+=limit) {
    const {items,more} = read(await load(offset));
    rows.push(...items);
    if (!more) return rows;
    if (items.length!==limit) throw new Error('Не удалось подтвердить полноту списка.');
  }
  throw new Error('Маркетплейс вернул слишком много страниц за один диапазон.');
}

function ranges(from,to,width) {
  const result = [];
  for (let date=from; date<=to; date=shiftDays(date,width)) {
    result.push([date,[shiftDays(date,width-1),to].sort()[0]]);
  }
  return result;
}

const gatewayError = error => gatewayStatuses.has(error.status) && !error.retryAt;
const windowError = (error,window) => Object.assign(new Error(error.message+' Период '+window+'.',{cause:error}),{status:error.status});

function dateWindowReader(load,onProgress,readShorter) {
  return async function read(since,to,limit) {
    onProgress(since,to);
    try {
      return await load(since,to,limit);
    } catch (error) {
      if (!gatewayError(error)) throw error;
      if (since!==to) {
        const daysBetween = (Date.parse(to)-Date.parse(since))/86400000;
        const middle = shiftDays(since,Math.floor(daysBetween/2));
        const first = await read(since,middle,limit);
        const second = await read(shiftDays(middle,1),to,limit);
        return first.concat(second);
      }
      const smaller = {100:50,50:25,25:10}[limit];
      if (smaller) return read(since,to,smaller);
      if (readShorter) return readShorter(since,limit);
      throw windowError(error,since);
    }
  };
}

function wbScheme(warehouseType) {
  if (warehouseType==='Склад WB') return 'FBO';
  if (warehouseType==='Склад продавца') return 'FBS';
  return '';
}

function wbWarehouseRows(payload) {
  return check(payload,'отчёт об остатках WB').flatMap(item=>{
    const bc = code(item.barcode), art = code(item.vendorCode), size = code(item.techSize);
    const sku = bc || (item.nmId ? `wb:${item.nmId}:${size}` : '');
    if (!sku) throw new Error('В отчёте остатков WB есть товар без штрихкода и артикула WB.');
    const product = {sku,bc,art,size,title:code(item.subjectName),...colorFields(item)};
    const amounts = new Map();
    for (const row of check(item.warehouses,'склады в отчёте WB')) {
      const warehouse = code(row.warehouseName), qty = number(row.quantity);
      if (!warehouse || !Number.isSafeInteger(qty) || qty<0 || amounts.has(warehouse)) {
        throw new Error('Некорректная разбивка остатков WB по складам.');
      }
      amounts.set(warehouse,qty);
    }
    const inWayToClient = amounts.get('В пути до получателей') ?? null;
    const inWayFromClient = amounts.get('В пути возвраты на склад WB') ?? null;
    const total = amounts.get('Всего находится на складах');
    for (const label of ['Всего находится на складах','В пути до получателей','В пути возвраты на склад WB']) amounts.delete(label);
    if (total!=null && total!==sum([...amounts.values()],qty=>qty)) {
      throw new Error('Итог остатков WB расходится с разбивкой по складам.');
    }
    return [
      ...[...amounts].map(([warehouse,qty])=>({...product,warehouse,qty,transitByCabinet:true})),
      {...product,warehouse:'',qty:0,transitByCabinet:true,inWayToClient,inWayFromClient}
    ];
  });
}

async function fetchWbWarehouseStock({account,request,wait,signal,onProgress,wbStockTasks,now}) {
  const key = accountKey(account);
  let task = wbStockTasks.get(key);
  if (!task || now()-task.createdAt>=110*60000) {
    onProgress('Создаём отчёт по остаткам WB');
    const id = (await request(account,'wb-stock-create')).data?.taskId;
    if (typeof id!=='string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
      throw new Error('WB не вернул ID отчёта по остаткам.');
    }
    const createdAt = now();
    task = {id,createdAt,checkAt:createdAt+15000,ready:false};
    wbStockTasks.set(key,task);
  }
  const params = {taskId:task.id};
  if (!task.ready) {
    const remaining = Math.max(0,task.checkAt-now());
    onProgress('WB формирует отчёт по остаткам'+(remaining>=60000 ? ' · до проверки '+Math.ceil(remaining/60000)+' мин.' : ''));
    if (remaining) await wait(remaining,signal);
    task.checkAt = now()+15*60000;
    const status = (await request(account,'wb-stock-status',params)).data?.status;
    if (status==='done') task.ready = true;
    else if (status!=='new' && status!=='processing') {
      wbStockTasks.delete(key);
      throw new Error('WB завершил формирование остатков без готового отчёта.');
    }
  }
  if (!task.ready) throw Object.assign(new Error('WB ещё формирует отчёт по остаткам.'),{temporary:true,retryAt:task.checkAt});
  onProgress('Скачиваем отчёт по остаткам WB');
  const stock = wbWarehouseRows(await request(account,'wb-stock-download',params));
  wbStockTasks.delete(key);
  return stock;
}

async function fetchWb({account,request,from,through,onProgress}) {
  const load = async (operation,date)=>{
    const rows = check(await request(account,operation,{dateFrom:date,flag:1}),'WB');
    if (rows.length>=80000) throw new Error('WB вернул предельное число записей за '+date+'.');
    return rows.filter(row=>day(row.date)===date);
  };
  const orderRows = [], sales = [];
  for (let date=from; date<=through; date=shiftDays(date,1)) {
    onProgress(date);
    orderRows.push(...await load('wb-orders',date));
    sales.push(...await load('wb-sales',date));
  }
  const orders = new Map();
  for (const row of orderRows) {
    const id = code(row.srid), barcode = code(row.barcode);
    if (!id || !barcode || !day(row.date)) continue;
    const key = JSON.stringify([id,barcode]);
    const scheme = wbScheme(row.warehouseType), cancelled = row.isCancel===true && day(row.cancelDate)>=day(row.date);
    orders.set(key,{id,sku:barcode,bc:barcode,title:code(row.subject),
      art:code(row.supplierArticle),size:code(row.techSize),scheme,date:day(row.date),...colorFields(row),
      ...(scheme==='FBS' ? {fbsReturnQty:cancelled ? 1 : 0, fbsReturnAt:cancelled ? code(row.cancelDate) : ''} : {}),
      ordered:1,orderedRub:number(row.finishedPrice)>0 ? number(row.finishedPrice) : null,wbOps:[],
      recon:{orderId:code(row.gNumber),seller:kopecks(row.priceWithDisc),buyer:kopecks(row.finishedPrice)}});
  }
  const unique = new Map(sales.filter(row=>row.saleID && row.srid && row.barcode).map(row=>[row.saleID,row]));
  for (const row of unique.values()) {
    const key = JSON.stringify([code(row.srid),code(row.barcode)]);
    const order = orders.get(key);
    const sale = /^S/.test(row.saleID), refund = /^R/.test(row.saleID);
    if (!sale && !refund) continue;
    const line = order || {id:code(row.srid),sku:code(row.barcode),bc:code(row.barcode),art:code(row.supplierArticle),
      title:code(row.subject),size:code(row.techSize),scheme:wbScheme(row.warehouseType),date:day(row.date),wbOps:[]};
    if (!line.color) Object.assign(line,colorFields(row));
    const price = number(row.finishedPrice);
    line.wbOps.push([code(row.saleID),day(row.date),price ? Math.abs(price) : null,code(row.date),
      kopecks(row.priceWithDisc,true),kopecks(row.finishedPrice,true)]);
    if (line.date) orders.set(key,line);
  }
  return {orders:[...orders.values()],empty:!orderRows.length && !sales.length};
}

function kopecks(value,signed = false) {
  if (typeof value!=='number' && !(typeof value==='string' && /^-?\d+(?:\.\d+)?$/.test(value.trim()))) return null;
  const amount = signed ? Math.abs(Number(value)) : Number(value);
  const cents = Math.round(amount*100);
  return amount>=0 && Number.isSafeInteger(cents) && Math.abs(amount*100-cents)<0.000001 ? cents : null;
}

const rubles = currency=>currency==='RUB' || currency==='RUR';

function unitTotal(price,quantity) {
  return price!=null && Number.isSafeInteger(price*quantity) ? price*quantity : null;
}

function ozonOrderFacts(order,product,scheme,quantity,financial) {
  const status = order.status;
  const cancelled = status==='cancelled';
  const open = ozonOpenStatuses.has(status);
  const sellerCurrency = financial?.currency_code ?? product.price?.currency ?? product.currency_code;
  const seller = financial && rubles(sellerCurrency) ? kopecks(financial.price) : null;
  const buyerPrice = financial?.customer_price;
  const buyer = scheme==='FBS' && rubles(buyerPrice?.currency) ? kopecks(buyerPrice.amount) : null;
  const reliableId = Number.isSafeInteger(order.order_id) && order.order_id>0 ||
    typeof order.order_id==='string' && /^[1-9]\d*$/.test(order.order_id);
  const orderId = reliableId ? code(order.order_id) : code(order.order_number);
  const cancelReason = cancelled && typeof order.cancellation?.cancel_reason==='string' ? order.cancellation.cancel_reason.trim() : '';
  return {orderId,status:code(status),seller:unitTotal(seller,quantity),buyer:unitTotal(buyer,quantity),
    ...(cancelReason && {cancelReason}),
    open:open ? quantity : cancelled || status==='delivered' ? 0 : null,
    preDispatch:cancelled ? (order.cancellation?.cancelled_after_ship===false && !order.delivering_date ? quantity : null)
      : status==='delivered' ? 0 : null};
}

function ozonPostingRequest(since,to,limit,cursor = '',financialData = false) {
  return {
    sort_dir:'ASC',limit,...(cursor && {cursor}),filter:{since,to},
    with:{analytics_data:false,financial_data:financialData}
  };
}

function ozonPostingPage(payload,operation) {
  const page = payload?.result ?? payload;
  const items = check(page?.postings,operation);
  const {has_next:more,cursor} = page;
  if ((more!=null && typeof more!=='boolean') || (more && (typeof cursor!=='string' || !cursor.trim()))) {
    throw new Error(operation+': не удалось подтвердить полноту списка страниц.');
  }
  return [items,more ? cursor : ''];
}

const ozonSourceDenied = error=>error.upstreamRejected && [400,403,404].includes(error.status);

async function fetchOzon({account,request,from,through,liveStock,onProgress,wait = sleep,signal,now = Date.now}) {
  const orders = [];
  const postingIssues = new Map();
  const latest = new Date(Math.floor(now()/1000)*1000).toISOString().replace('.000Z','Z');
  let empty = true;
  const readers = ozonPostingOperations.map(([scheme,operation])=>{
    let withPrices = true;
    const postings = (since,to,limit) => since>latest ? [] : tokenPages(async cursor=>{
      if (cursor) await wait(300,signal);
      const end = to<latest ? to : latest;
      const readPage = financialData=>request(account,operation,{},ozonPostingRequest(since,end,limit,cursor,financialData));
      if (!withPrices) return readPage(false);
      try {
        return await readPage(true);
      } catch (error) {
        if (cursor || !ozonSourceDenied(error) || error.status===404) throw error;
        const page = await readPage(false);
        withPrices = false;
        return page;
      }
    },payload=>ozonPostingPage(payload,operation));
    const read = dateWindowReader(
      (since,to,limit)=>postings(since+'T00:00:00Z',to+'T23:59:59Z',limit), onProgress,
      async (date,limit)=>{
        const rows = [];
        for (const [start,end] of [['00:00','05:59'],['06:00','11:59'],['12:00','17:59'],['18:00','23:59']]) {
          const window = date+' · '+start+'–'+end+' UTC';
          onProgress(window);
          try {
            const batch = await postings(date+'T'+start+':00Z',date+'T'+end+':59Z',limit);
            rows.push(...batch);
          } catch (error) {
            if (!gatewayError(error)) throw error;
            throw windowError(error,window);
          }
        }
        return rows;
      }
    );
    return {scheme,read};
  });
  for (const [since,to] of ranges(from,through,5)) {
    for (const {scheme,read} of readers) {
      if (postingIssues.has(scheme)) continue;
      let rows;
      try {
        rows = await read(since,to,100);
      } catch (error) {
        if (!ozonSourceDenied(error)) throw error;
        postingIssues.set(scheme,scheme+' — '+error.message);
        continue;
      }
      if (rows.length) empty = false;
      for (const order of rows) {
        const placed = day(order.in_process_at || order.created_at);
        if (!order.posting_number || !placed || placed<since || placed>to) continue;
        const products = check(order.products,'товары Ozon');
        const finance = new Map();
        const skuCounts = new Map();
        for (const product of products) {
          const sku = code(product.sku);
          if (sku) skuCounts.set(sku,(skuCounts.get(sku) || 0)+1);
        }
        for (const line of Array.isArray(order.financial_data?.products) ? order.financial_data.products : []) {
          const sku = code(line?.product_id);
          if (sku && skuCounts.get(sku)===1) finance.set(sku,finance.has(sku) ? null : line);
        }
        for (const product of products) {
          const sku = code(product.sku || product.offer_id);
          if (!sku || !product.quantity) continue;
          const ordered = positive(product.quantity);
          const delivered = order.status==='delivered';
          const unredeemed = order.status==='cancelled' && order.cancellation?.cancelled_after_ship===true;
          const currency = product.price?.currency || product.currency_code;
          const price = currency && !['RUB','RUR'].includes(currency) ? null : number(product.price?.amount ?? product.price);
          const orderedRub = multiply(price,ordered);
          const detail = finance.get(code(product.sku));
          const financial = detail && ((scheme==='FBO' && detail.quantity==null) || Number(detail.quantity)===ordered) ?
            detail : null;
          orders.push({id:code(order.posting_number),sku,art:code(product.offer_id),title:code(product.name),date:placed,
            ...colorFields(product),
            ...(scheme==='FBS' ? {fbsReturnQty:unredeemed ? ordered : 0} : {}),
            scheme,ordered,orderedRub,sold:delivered ? ordered : 0,soldRub:delivered ? orderedRub : 0,
            recon:ozonOrderFacts(order,product,scheme,ordered,financial)});
        }
      }
    }
  }
  if (postingIssues.size===readers.length && !orders.length) {
    throw new Error([...postingIssues.values()].join(' / '));
  }
  const warehouse = liveStock ? await fetchOzonStock(account,request) : {};
  return {orders,empty:empty && !postingIssues.size,postingIssues:[...postingIssues.values()],...warehouse};
}

async function fetchOzonStock(account,request) {
  const limit = 100;
  try {
    const raw = await offsetPages(offset=>request(account,'ozon-stock',{},{limit,offset,warehouse_type:'ALL'}),payload=>{
      const items = check(payload.result?.rows,'остатки Ozon');
      return {items,more:items.length===limit};
    },limit);
    return {stock:raw.flatMap(row=>row.sku && row.warehouse_name ? [{sku:code(row.sku),art:code(row.item_code),
      title:code(row.item_name),...colorFields(row),warehouse:code(row.warehouse_name),qty:positive(row.free_to_sell_amount),
      inWayToClient:null,inWayFromClient:null}] : [])};
  } catch (error) {
    if (!ozonSourceDenied(error)) throw error;
    return {stockIssue:error.message};
  }
}

function ymPrice(prices) {
  if (!prices?.payment || !['RUB','RUR'].includes(prices.payment.currencyId)) return null;
  if (prices.cashback && !['RUB','RUR'].includes(prices.cashback.currencyId)) return null;
  const payment = number(prices.payment.value);
  return payment==null ? null : payment + (number(prices.cashback?.value) ?? 0);
}

function wholeYmLineAmount(quantity,total,amount) {
  if (quantity===0) return 0;
  return quantity===total ? amount : null;
}

const ymUnpurchasedItemStatuses = new Set(['CANCELLED','LOST','REJECTED']);
const ymFinalItemStatuses = new Set([...ymUnpurchasedItemStatuses,'DELIVERED_TO_BUYER','RETURNED']);
const ymItemStatuses = new Set([...ymFinalItemStatuses,'CREATED','SHIPPED']);
const ymOpenStatuses = new Set(['PLACING','RESERVED','UNPAID','PROCESSING','DELIVERY','PICKUP','PENDING']);
const ymClosedStatuses = new Set(['CANCELLED','DELIVERED','PARTIALLY_RETURNED','RETURNED']);
const ymBeforeDispatch = new Set(['RESERVATION_EXPIRED','USER_NOT_PAID','PAYMENT_ATTEMPT_REPLACED']);

function ymOrderFacts(order,states) {
  const {quantity,units,validCounts,reported,complete,cancelled,sold,returned,prices} = states;
  const open = ymOpenStatuses.has(order.status);
  const reportedOpen = units('CREATED')+units('SHIPPED');
  const allUnitsReported = validCounts && reported===quantity && (complete || open);
  const knownOpen = allUnitsReported ? reportedOpen : null;
  const preDispatch = cancelled && ymBeforeDispatch.has(order.substatus) && !units('SHIPPED') && !units('REJECTED');
  const explicitlyFinished = complete || cancelled;
  const payment = rubles(prices?.payment?.currencyId) ? kopecks(prices.payment.value) : null;
  const points = prices?.cashback==null ? 0 : rubles(prices.cashback.currencyId) ? kopecks(prices.cashback.value) : null;
  const buyer = payment!=null && points!=null && Number.isSafeInteger(payment+points) ? payment+points : null;
  const purchases = units('DELIVERED_TO_BUYER')+units('RETURNED');
  const bought = allUnitsReported ? purchases : validCounts && sold!=null ? sold : validCounts && purchases || null;
  const returnedUnits = allUnitsReported ? units('RETURNED') : returned ?? (validCounts && units('RETURNED') || null);
  const refusedUnits = allUnitsReported ? units('REJECTED') : validCounts && units('REJECTED') || null;
  const net = bought!=null && returnedUnits!=null ? bought-returnedUnits : null;
  return {status:code(order.status),buyer,orderId:code(order.orderId),
    ...(order.status==='CANCELLED' && typeof order.substatus==='string' && order.substatus.trim() && {cancelReason:order.substatus.trim()}),
    open:knownOpen ?? (open && reported===0 ? quantity : explicitlyFinished || ymClosedStatuses.has(order.status) ? 0 : null),
    preDispatch:preDispatch ? quantity : sold===quantity ||
      allUnitsReported && !units('CANCELLED') && !units('LOST') ? 0 : null,
    bought,returned:returnedUnits,refused:refusedUnits,statusPartial:!(allUnitsReported || explicitlyFinished),
    netBuyer:net===0 ? 0 : net===quantity ? buyer : null};
}

async function fetchYandex({account,request,from,through,liveStock,recent,activeNow,cached,yandexCampaign,onProgress}) {
  const campaign = await yandexCampaign(account);
  const fboApplicable = campaign.placementType ? campaign.placementType==='FBY' : undefined;
  const orderScheme = marketplaceOrderScheme(campaign.placementType);
  const orders = [];
  let empty = true;
  const read = dateWindowReader((since,to,limit)=>tokenPages(
      token=>request(account,'ym-orders',{limit,pageToken:token || undefined},
        {campaignIds:[Number(account.store)],dates:{creationDateFrom:since,creationDateTo:shiftDays(to,1)},fake:false}),
      payload=>[check(payload.orders,'заказы Яндекс Маркета'),payload.paging?.nextPageToken]
    ),onProgress);
  for (const [since,to] of ranges(from,through,7)) {
    const batch = await read(since,to,50);
    if (batch.length) empty = false;
    for (const order of batch) {
      const placed = day(order.creationDate);
      if (order.fake || code(order.campaignId)!==code(account.store) || !order.orderId || !placed || placed<since || placed>to) continue;
      for (const item of check(order.items,'товары Яндекс Маркета')) {
        if (!item.offerId || !item.count) continue;
        const unitStates = Array.isArray(item.itemStatuses) ? item.itemStatuses : [];
        const units = status=>sum(unitStates.filter(row=>row?.status===status),row=>positive(row.count));
        const quantity = positive(item.count);
        const reported = unitStates.every(row=>ymItemStatuses.has(row?.status) &&
          Number.isSafeInteger(row.count) && row.count>=0) ? sum(unitStates,row=>row.count) : null;
        const complete = quantity>0 && reported===quantity && unitStates.every(row=>ymFinalItemStatuses.has(row.status));
        const purchases = units('DELIVERED_TO_BUYER')+units('RETURNED');
        const validCounts = reported!=null && reported<=quantity;
        const delivered = order.status==='DELIVERED' && validCounts &&
          !unitStates.some(row=>row.count>0 && ymUnpurchasedItemStatuses.has(row.status));
        // A cancelled order accounts for unresolved units when none is reported purchased.
        const cancelled = order.status==='CANCELLED' && quantity>0 && validCounts && purchases===0;
        const sold = complete ? purchases : delivered ? quantity : cancelled ? 0 : null;
        const refused = complete ? units('REJECTED') : null;
        const returned = complete ? units('RETURNED') : cancelled ? 0 : null;
        const orderAmount = ymPrice(item.prices);
        const shipped = day(order.delivery?.shipments?.find(shipment=>shipment.shipmentDate)?.shipmentDate);
        const scheme = marketplaceOrderScheme(order.programType) || orderScheme;
        orders.push({id:code(order.orderId),line:code(item.id),sku:code(item.offerId),art:code(item.offerId),
          title:code(item.offerName),...colorFields(item),date:placed,scheme,
          ordered:quantity,orderedRub:orderAmount,sold,soldRub:wholeYmLineAmount(sold,quantity,orderAmount),
          refused,returned,returnedRub:wholeYmLineAmount(returned,quantity,orderAmount),
          ...(scheme==='FBS' && complete ? {fbsReturnQty:refused,fbsReturnAt:code(order.updateDate)} : {}),
          shippedAt:scheme==='FBS' ? shipped : '',
          recon:ymOrderFacts(order,{quantity,units,validCounts,reported,complete,cancelled,sold,returned,prices:item.prices})});
      }
    }
  }
  const stock = liveStock && fboApplicable ? await fetchYandexStock(account,request) : undefined;
  if (recent && campaign.placementType==='FBS' && (orders.some(row=>row.fbsReturnQty>0) || cached?.fbsReturnBuffer?.length)) {
    // The relay's returns query has an open-ended range and is only used for active cabinets.
    if (!activeNow) return {orders,stock,fboApplicable,orderScheme,empty:false};
    const picked = await tokenPages(
      token=>request(account,'ym-picked-returns',{limit:50,pageToken:token || undefined,fromDate:from}),
      payload=>[check(payload.result?.returns,'выданные невыкупы Яндекс Маркета'),payload.result.paging?.nextPageToken]
    );
    if (picked.some(row=>{
      const updated = day(row.updateDate);
      return !updated || (updated>=from && updated<=through);
    })) empty = false;
    const byItem = new Map();
    for (const row of new Map(picked.map(row=>[row.id,row])).values()) {
      if (row.returnType!=='UNREDEEMED' || row.shipmentStatus!=='PICKED') continue;
      for (const item of row.items || []) {
        const key = JSON.stringify([code(row.orderId),code(item.shopSku)]);
        byItem.set(key,(byItem.get(key) || 0)+positive(item.count));
      }
    }
    const identity = row=>JSON.stringify([row.id,row.sku,row.line || '']);
    const present = new Set(orders.map(identity));
    for (const old of cached?.orders || []) {
      const key = JSON.stringify([old.id,old.sku]);
      if (old.fbsReturnQty>0 && byItem.has(key) && !present.has(identity(old))) {
        orders.push({...old});
      }
    }
    for (const row of orders.filter(row=>row.fbsReturnQty>0).sort((a,b)=>identity(a).localeCompare(identity(b)))) {
      const key = JSON.stringify([row.id,row.sku]);
      const count = Math.min(byItem.get(key) || 0,row.fbsReturnQty);
      if (count>0) {
        row.returnedToSellerQty = count;
        byItem.set(key,byItem.get(key)-count);
      }
    }
  }
  return {orders,stock,fboApplicable,orderScheme,empty};
}

async function fetchYandexStock(account,request) {
  const raw = await tokenPages(
    token=>request(account,'ym-stock',{limit:200,pageToken:token || undefined},{}),
    payload=>[check(payload.result?.warehouses,'остатки Яндекс Маркета'),payload.result.paging?.nextPageToken]
  );
  return raw.flatMap(warehouse=>check(warehouse.offers,'остатки Яндекс Маркета').flatMap(row=>row.offerId ? [{
    sku:code(row.offerId),art:code(row.offerId),...colorFields(row),warehouse:code(warehouse.warehouseId),
    qty:sum(check(row.stocks,'тип остатка').filter(stock=>stock.type==='FIT'),stock=>positive(stock.count)),inWayToClient:null,inWayFromClient:null
  }] : []));
}

const connectors = {WB:fetchWb,OZON:fetchOzon,YM:fetchYandex};
export async function testMarketplaceConnection(config, account, today, dependencies) {
  const request = makeRequester(config,account.market==='OZON' ? {...dependencies,retries:0} : dependencies);
  if (account.market==='WB') {
    const options = {...dependencies,retries:0};
    const statistics = makeRequester(config,{...options,rateScope:'wb-check-statistics'});
    const finances = makeRequester(config,{...options,rateScope:'wb-check-finances'});
    const analytics = makeWbStatusRequester(config,{...options,rateScope:'wb-check-analytics'});
    const marketplace = makeWbStatusRequester(config,{...options,rateScope:'wb-check-marketplace'});
    const midnight = Date.parse(shiftDays(today,-1)+'T00:00:00+03:00')/1000;
    const probes = [
      ['Статистика',async()=>check(await statistics(account,'wb-orders',{dateFrom:today,flag:1}),'заказы WB')],
      ['Финансы',async()=>check(await finances(account,'wb-finance',{},{dateFrom:today,dateTo:today,
        limit:1,rrdId:0,period:'daily'}),'финансовый отчёт WB')],
      ['Аналитика',async()=>{
        const feed = await analytics(account,'wb-order-feed',{},{selectedPeriod:{start:today+'T00:00:00+03:00'},
          pagination:{offset:0,limit:1}});
        return check(feed?.data?.orders ?? feed?.orders,'лента заказов WB');
      }],
      ['Маркетплейс',async()=>{
        const page = await marketplace(account,'wb-fbs-orders',{dateFrom:midnight,dateTo:midnight+86399,next:0,limit:100});
        return check(page?.orders,'задания FBS WB');
      }]
    ];
    const results = [];
    for (const [label,probe] of probes) {
      dependencies?.onProgress?.(label);
      try {
        await probe();
        results.push(label+' — доступ подтверждён.');
      } catch (error) {
        dependencies?.signal?.throwIfAborted();
        results.push(label+' — '+error.message);
      }
    }
    return results.join('\n');
  } else if (account.market==='OZON') {
    const results = [];
    let keyAccepted = false, roleIssue = '';
    dependencies?.onProgress?.('Client ID и API-ключ');
    try {
      const apiKey = await request(account,'ozon-roles');
      keyAccepted = Array.isArray(apiKey?.roles);
      if (!keyAccepted) roleIssue = 'Ozon вернул неизвестный формат списка ролей.';
    } catch (error) {
      dependencies?.signal?.throwIfAborted();
      if (!error.workerOperationUnavailable && !ozonSourceDenied(error) && !isTemporaryMarketplaceError(error)) throw error;
      roleIssue = error.message;
    }
    const date = shiftDays(today,-1);
    const body = ozonPostingRequest(date+'T00:00:00Z',date+'T23:59:59Z',1);
    for (const [scheme,operation] of ozonPostingOperations) {
      dependencies?.onProgress?.(scheme);
      try {
        ozonPostingPage(await request(account,operation,{},body),operation);
        keyAccepted = true;
        results.push(scheme+' — доступ подтверждён.');
      } catch (error) {
        dependencies?.signal?.throwIfAborted();
        results.push(scheme+' — '+error.message);
      }
    }
    const status = keyAccepted ? 'Ozon принял Client ID и API-ключ.' : 'Доступ к Ozon не удалось подтвердить.';
    return [status,...results,...(!keyAccepted && roleIssue ? ['Роли API-ключа — '+roleIssue] : [])].join('\n');
  } else if (account.market==='YM') {
    const campaigns = await tokenPages(
      token=>request(account,'ym-campaigns',{limit:100,pageToken:token || undefined}),
      payload=>[check(payload.campaigns,'магазины Яндекс Маркета'),payload.paging?.nextPageToken]
    );
    if (!campaigns.some(row=>code(row.id)===code(account.store) && code(row.business?.id)===code(account.business))) {
      throw new Error('У ключа нет доступа к выбранному магазину Яндекс Маркета.');
    }
  }
}

export function createMarketplaceBuyoutLoader(config,dependencies) {
  const request = makeRequester(config,dependencies);
  const campaigns = new Map();
  async function yandexCampaign(account) {
    const key = accountKey(account);
    if (!campaigns.has(key)) {
      campaigns.set(key,await findYandexCampaign(request,account));
    }
    return campaigns.get(key);
  }
  return async ({account,from,through,cached},onProgress = ()=>{}) => {
    if (account.market==='WB') {
      const limit = 1000, cards = new Set();
      const row = {scheme:'',ordered:0,sold:0,orderedRub:0,soldRub:0};
      for (let offset=0; ; offset+=limit) {
        onProgress(from,through);
        const result = await request(account,'wb-buyout-history',{},
          {selectedPeriod:{start:from,end:through},limit,offset});
        const page = check(result?.data?.products,'воронка продаж WB');
        for (const item of page) {
          const id = code(item?.product?.nmId);
          const {orderCount,buyoutCount,orderSum,buyoutSum} = item?.statistic?.selected || {};
          if (!id || cards.has(id) || ![orderCount,buyoutCount].every(value=>Number.isSafeInteger(value) && value>=0) ||
              buyoutCount>orderCount) throw new Error('В отчёте WB есть повтор карточки или несопоставимые количества.');
          cards.add(id);
          row.ordered += orderCount;
          row.sold += buyoutCount;
          for (const [field,value] of [['orderedRub',orderSum],['soldRub',buyoutSum]]) {
            row[field] = row[field]!=null && Number.isFinite(value) ? row[field]+value : null;
          }
        }
        if (page.length<limit) return {from,through,rows:[row],allSchemesOnly:true};
        if (offset>=1000000) throw new Error('Слишком много страниц отчёта WB.');
      }
    }
    const result = Array.isArray(cached?.orders) ? {orders:cached.orders.filter(row=>row.date>=from && row.date<=through)} :
      await connectors[account.market]({account,request,from,through,yandexCampaign,onProgress,
        signal:dependencies?.signal,wait:dependencies?.wait,now:dependencies?.now});
    const totals = new Map();
    const seen = new Set();
    let partial = Boolean(result.postingIssues?.length);
    let fulfillment = account.market==='YM' || !result.orders.length && !partial;
    let returnsIssue;
    let orders = result.orders;
    if (account.market==='OZON' && orders.length && dependencies?.ozonHistoryReturns) {
      try {
        orders = (await dependencies.ozonHistoryReturns({account,from,through,orders,partial})).map(ozonFunnelLine);
        fulfillment = true;
      } catch (error) {
        dependencies.signal?.throwIfAborted();
        returnsIssue = error.message;
      }
    }
    const record = (row,field,value) => {
      if (Number.isFinite(value)) row[field] = (row[field] ?? 0)+value;
      else row.unavailable.add(field);
    };
    for (const order of orders) {
      const id = JSON.stringify([order.scheme,order.id,order.line,order.sku]);
      if (seen.has(id)) throw new Error('В отчёте о заказах есть повторяющиеся строки.');
      seen.add(id);
      if (!Number.isSafeInteger(order.ordered) || order.ordered<0) throw new Error('В отчёте нет количества заказа.');
      const row = totals.get(order.scheme) || {scheme:order.scheme,ordered:0,sold:0,comparable:0,placed:0,
        unavailable:new Set()};
      row.placed += order.ordered;
      record(row,'placedRub',order.orderedRub);
      if (fulfillment) {
        record(row,'refused',order.refused);
        record(row,'refusedRub',order.refusedRub ?? (order.refused===0 ? 0 :
          order.refused===order.ordered ? order.orderedRub : null));
        record(row,'returned',order.returned);
        record(row,'returnedRub',order.returnedRub);
        row.confirmedRefused = (row.confirmedRefused || 0)+(order.refused ?? order.confirmedRefused ?? 0);
      }
      if (Number.isSafeInteger(order.sold) && order.sold>=0 && order.sold<=order.ordered) {
        row.ordered += order.ordered;
        row.sold += order.sold;
        row.comparable++;
        for (const field of ['orderedRub','soldRub']) {
          record(row,field,order[field]);
        }
      } else partial = true;
      totals.set(order.scheme,row);
    }
    const rows = [...totals.values()].filter(row=>row.comparable || row.placed)
      .map(({comparable,unavailable,...row})=>{
        const available = {};
        for (const field of unavailable) {
          if (Number.isFinite(row[field])) available[field] = row[field];
          row[field] = null;
        }
        return {...row,...(!comparable && {sold:null,soldRub:null}),...(
          Object.keys(available).length && {available})};
      });
    return {from,through,rows,partial,fulfillment,
      ...(account.market==='YM' && {sourceVersion:yandexOrderSourceVersion}),...(returnsIssue && {returnsIssue})};
  };
}

async function findYandexCampaign(request,account) {
  const rows = await tokenPages(
    token=>request(account,'ym-campaigns',{page_token:token || undefined}),
    payload=>[check(payload.campaigns,'магазины Яндекс Маркета'),payload.paging?.nextPageToken]
  );
  const campaign = rows.find(row=>code(row.id)===code(account.store) && code(row.business?.id)===code(account.business));
  if (!campaign) throw new Error('ID бизнеса и магазина Яндекс Маркета не совпадают с ответом API.');
  return campaign;
}

export function createMarketplaceMonthLoader(config,dependencies) {
  const request = makeRequester(config,dependencies);
  const ordersOnly = Boolean(dependencies?.ordersOnly);
  const campaigns = new Map();
  const wbStockTasks = new Map();
  async function yandexCampaign(account) {
    const key = accountKey(account);
    if (campaigns.has(key)) return campaigns.get(key);
    const campaign = await findYandexCampaign(request,account);
    campaigns.set(key,campaign);
    return campaign;
  }
  return async (previous,{account,month,from,through,onlySupplement,onlyStock},today,onProgress = ()=>{}) => {
    const key = accountKey(account), cached = previous[key];
    const currentMonth = today.slice(0,7);
    const activeNow = marketplaceMonthInPeriod(account,currentMonth);
    const liveStock = !ordersOnly && month===currentMonth, recent = through>=recentStart(today);
    if (!ordersOnly && (onlyStock || account.market==='WB' && onlySupplement)) {
      const {org,market,store} = account;
      let stock, fboApplicable;
      if (market==='WB') {
        stock = await fetchWbWarehouseStock({account,request,onProgress,wbStockTasks,
          signal:dependencies?.signal,wait:dependencies?.wait || sleep,now:dependencies?.now || Date.now});
      } else if (market==='OZON') {
        const result = await fetchOzonStock(account,request);
        if (result.stockIssue) throw new Error(result.stockIssue);
        stock = result.stock;
      } else {
        const campaign = await yandexCampaign(account);
        fboApplicable = campaign.placementType ? campaign.placementType==='FBY' : undefined;
        if (fboApplicable) stock = await fetchYandexStock(account,request);
      }
      if (!stock && fboApplicable==null) return previous;
      const next = {...previous,[key]:{org,market,store:store || '',...cached,
        ...(fboApplicable!=null && {fboApplicable}),...(stock && {stock,stockDay:today})}};
      if (stock) reconcileFbsReturns(previous,next,new Map([[key,[]]]),today);
      return next;
    }
    const result = await connectors[account.market]({account,request,from,through,cached,liveStock,recent:recent && !ordersOnly,activeNow,yandexCampaign,
      signal:dependencies?.signal,wait:dependencies?.wait,now:dependencies?.now,wbStockTasks,onProgress});
    const orders = result.orders.filter(row=>row.date>=startDate && row.date>=from && row.date<=through);
    const syncedMonths = {...syncedMonthRanges(cached)};
    const prior = syncedMonths[month];
    const previousFullMonth = prior && !prior.postingPartial && prior.from<=from && prior.through>=through &&
      month!==currentMonth;
    const observed = {
      from,through,checked:today,
      ...(account.market==='YM' && {sourceVersion:yandexOrderSourceVersion}),
      ...(result.postingIssues?.length && {postingIssues:result.postingIssues,postingPartial:true,postingsChecked:{from,through}}),
      ...(result.orderScheme && {orderScheme:result.orderScheme}),
      ...(result.stockIssue && {stockIssue:result.stockIssue}),
      empty:result.empty===true
    };
    const remembered = ordersOnly ? rememberMarketplaceOrderRange(prior,cached?.separateOrderRanges?.[month],observed,account.market) : null;
    syncedMonths[month] = remembered ? {...remembered.primary} : {
      ...observed,from:prior && prior.from<from ? prior.from : from,
      through:prior && prior.through>through ? prior.through : through,
      ...(observed.postingPartial && previousFullMonth && {postingPartial:false})
    };
    const {org,market,store} = account;
    const catalog = market==='YM' ? account.business : market==='OZON' ? account.client : '';
    const updated = mergeAccount(cached,{...cached,org,market,store:store || '',...(catalog ? {catalog} : {}),
      orders,syncedMonths,...coverageBounds(syncedMonths),
      ...(remembered && {lastOrderRequest:observed,separateOrderRanges:{...cached?.separateOrderRanges,[month]:remembered.ranges}}),
      stock:result.stock ?? cached?.stock ?? null,stockDay:result.stock ? today : cached?.stockDay || ''});
    if (result.fboApplicable!=null) updated.fboApplicable = result.fboApplicable;
    updated.returnCoverage = ordersOnly && Boolean(cached?.returnCoverage);
    if (market==='WB') {
      const recentFrom = shiftDays(today,-29);
      const hasRecentOp = row=>row.wbOps?.some(([,date])=>date>=recentFrom && date<=today);
      const relevant = updated.orders.filter(row=>row.date>=recentFrom || hasRecentOp(row));
      updated.returnCoverage = relevant.some(hasRecentOp) && relevant.every(row=>row.scheme);
    }
    const next = {...previous,[key]:updated};
    if (!ordersOnly && recent && activeNow) {
      const fresh = new Map([[key,orders]]);
      if (market==='YM') {
        for (const sibling of config.accounts) {
          const id = accountKey(sibling);
          if (id!==key && sibling.market===market && sibling.org===org && previous[id]?.catalog===catalog &&
              marketplaceMonthInPeriod(sibling,currentMonth)) fresh.set(id,[]);
        }
      }
      reconcileFbsReturns(previous,next,fresh,today);
    }
    if (result.empty) {
      const inMonth = date=>day(date).slice(0,7)===month;
      const saved = next[key];
      const savedOperations = saved.orders.some(row=>
        (inMonth(row.date) && (!row.wbOps || row.ordered!=null)) ||
        inMonth(row.fbsReturnAt) ||
        row.wbOps?.some(([,date])=>inMonth(date)));
      syncedMonths[month].empty = !savedOperations && !(saved.fboTransfers || []).some(row=>inMonth(row.date));
    }
    return next;
  };
}
