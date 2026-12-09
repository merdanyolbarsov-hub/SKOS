import {accountKey, mergeAccount, number, shiftDays, startDate, sum} from './marketplace-operations.mjs?v=20261209-unit-margin';
import {reconcileFbsReturns} from './marketplace-fbs-fifo.mjs?v=20261209-polish';
import './marketplace-colors.js?v=20261209-guide-colors';

const sleep = ms=>new Promise(resolve=>setTimeout(resolve,ms));
const backoff = [5000,15000,30000,60000];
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

export function makeRequester(config,{fetcher=fetch,wait=sleep,now=Date.now,random=Math.random}={}) {
  let lastRequest = 0;
  const timestamps = new Map();
  return async function request(account,operation,params={},body) {
    for (let attempt=0; attempt<=backoff.length; attempt++) {
      const scope = accountKey(account)+'/'+operation;
      const perRoute = operation.startsWith('wb-') ? 61000 : 0;
      const pause = Math.max(2000, Number(config.pause) || 0) + 300 + Math.round(random()*500);
      const spacing = Math.max(lastRequest ? lastRequest+pause-now() : 0,
        timestamps.has(scope) ? timestamps.get(scope)+perRoute-now() : 0);
      if (spacing>0) await wait(spacing);
      lastRequest = now();
      timestamps.set(scope,lastRequest);
      let response;
      try {
        response = await fetcher(config.proxy,{method:'POST',cache:'no-store',redirect:'error',credentials:'omit',
          signal:AbortSignal.timeout(40000),
          headers:{'Content-Type':'application/json','X-SKOS-Relay-Key':config.relayKey},
          body:JSON.stringify({operation,params,body,token:account.token,client:account.client,store:account.store,business:account.business})});
      } catch {
        throw new Error('Worker недоступен. Проверьте HTTPS-адрес и разрешённый источник.');
      }
      if (response.ok) return response.json();
      const transient = response.status===429 || response.status>=500;
      if (!transient || attempt===backoff.length) throw new Error(`${operation}: HTTP ${response.status}.`);
      const value = response.headers.get('Retry-After') || response.headers.get('X-Ratelimit-Retry');
      const seconds = value && Number(value);
      const retryAfter = !value ? 0 : Number.isFinite(seconds) ? seconds*1000 : Date.parse(value)-now();
      await wait(Math.max(backoff[attempt],retryAfter || 0));
    }
  };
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

function wbScheme(warehouseType) {
  if (warehouseType==='Склад WB') return 'FBO';
  if (warehouseType==='Склад продавца') return 'FBS';
  return '';
}

async function fetchWb({account, request, from, today}) {
  const actual = [from,shiftDays(today,-89)].sort().at(-1);
  const load = operation=>tokenPages(
    cursor=>request(account,operation,{dateFrom:cursor || actual,flag:0}),
    json=>{
      const items = check(json,'WB');
      return [items,items.length>=80000 ? items.at(-1).lastChangeDate : ''];
    }
  );
  const orderRows = await load('wb-orders');
  const orders = new Map();
  for (const row of orderRows) {
    const key = JSON.stringify([row.srid,code(row.barcode)]);
    if (!row.srid || !row.barcode || !day(row.date)) continue;
    const scheme = wbScheme(row.warehouseType), cancelled = row.isCancel===true && day(row.cancelDate)>=day(row.date);
    orders.set(key,{id:code(row.srid),sku:code(row.barcode),bc:code(row.barcode),title:code(row.subject),
      art:code(row.supplierArticle),size:code(row.techSize),scheme,date:day(row.date),...colorFields(row),
      ...(scheme==='FBS' ? {fbsReturnQty:cancelled ? 1 : 0, fbsReturnAt:cancelled ? code(row.cancelDate) : ''} : {}),
      ordered:1,orderedRub:number(row.finishedPrice),wbOps:[]});
  }
  const sales = await load('wb-sales');
  const unique = new Map(sales.filter(row=>row.saleID && row.srid && row.barcode).map(row=>[row.saleID,row]));
  for (const row of unique.values()) {
    const key = JSON.stringify([row.srid,code(row.barcode)]);
    const order = orders.get(key);
    const sale = /^S/.test(row.saleID), refund = /^R/.test(row.saleID);
    if (!sale && !refund) continue;
    const line = order || {id:code(row.srid),sku:code(row.barcode),bc:code(row.barcode),art:code(row.supplierArticle),
      title:code(row.subject),size:code(row.techSize),scheme:wbScheme(row.warehouseType),date:day(row.date),wbOps:[]};
    if (!line.color) Object.assign(line,colorFields(row));
    line.wbOps.push([code(row.saleID),day(row.date),number(row.finishedPrice)==null ? null : Math.abs(Number(row.finishedPrice)),code(row.date)]);
    if (line.date) orders.set(key,line);
  }
  const raw = check(await request(account,'wb-stock',{dateFrom:'2019-06-20'}),'остатки WB');
  const stock = raw.flatMap(row=>row.barcode && row.warehouseName ? [{sku:code(row.barcode),bc:code(row.barcode),art:code(row.supplierArticle),
    title:code(row.subject),size:code(row.techSize),...colorFields(row),warehouse:code(row.warehouseName),qty:positive(row.quantity),
    inWayToClient:number(row.inWayToClient),inWayFromClient:number(row.inWayFromClient)}] : []);
  return {orders:[...orders.values()],stock,since:actual,returnCoverage:unique.size>0 && [...orders.values()].every(row=>row.scheme)};
}

async function fetchOzon({account,request,from,today}) {
  const orders = [];
  for (const [since,to] of ranges(from,today,30)) {
    for (const [scheme,operation] of [['FBO','ozon-fbo'],['FBS','ozon-fbs']]) {
      const limit = 100;
      const rows = await offsetPages(offset=>request(account,operation,{},{
        dir:'ASC',limit,offset,filter:{since:since+'T00:00:00Z',to:to+'T23:59:59Z'},
        with:{analytics_data:false,financial_data:false}
      }),payload=>{
        const items = check(scheme==='FBO' ? payload.result : payload.result?.postings,operation);
        return {items,more:scheme==='FBO' ? items.length===limit : payload.result.has_next===true};
      },limit);
      for (const order of rows) {
        const placed = day(order.in_process_at || order.created_at);
        if (!order.posting_number || !placed) continue;
        for (const product of check(order.products,'товары Ozon')) {
          const sku = code(product.sku || product.offer_id);
          if (!sku || !product.quantity) continue;
          const ordered = positive(product.quantity);
          const delivered = order.status==='delivered';
          const unredeemed = order.status==='cancelled' && order.cancellation?.cancelled_after_ship===true;
          orders.push({id:code(order.posting_number),sku,art:code(product.offer_id),title:code(product.name),date:placed,
            ...colorFields(product),
            ...(scheme==='FBS' ? {fbsReturnQty:unredeemed ? ordered : 0} : {}),
            scheme,ordered,orderedRub:multiply(product.currency_code && !['RUB','RUR'].includes(product.currency_code) ? null : number(product.price),ordered),
            sold:delivered ? ordered : 0,soldRub:delivered ? multiply(product.currency_code && !['RUB','RUR'].includes(product.currency_code) ? null : number(product.price),ordered) : 0});
        }
      }
    }
  }
  const limit = 100;
  const raw = await offsetPages(offset=>request(account,'ozon-stock',{},{
    limit,offset,warehouse_type:'ALL'
  }),payload=>{
    const items = check(payload.result?.rows,'остатки Ozon');
    return {items,more:items.length===limit};
  },limit);
  const stock = raw.flatMap(row=>row.sku && row.warehouse_name ? [{sku:code(row.sku),art:code(row.item_code),
    title:code(row.item_name),...colorFields(row),warehouse:code(row.warehouse_name),qty:positive(row.free_to_sell_amount),
    inWayToClient:null,inWayFromClient:null}] : []);
  return {orders,stock,since:from,returnCoverage:false};
}

function ymPrice(prices) {
  if (!prices?.payment || !['RUB','RUR'].includes(prices.payment.currencyId)) return null;
  if (prices.cashback && !['RUB','RUR'].includes(prices.cashback.currencyId)) return null;
  const payment = number(prices.payment.value);
  return payment==null ? null : payment + (number(prices.cashback?.value) ?? 0);
}

async function fetchYandex({account,request,from,today,cached}) {
  const campaigns = await tokenPages(
    token=>request(account,'ym-campaigns',{page_token:token || undefined}),
    payload=>[check(payload.campaigns,'магазины Яндекс Маркета'),payload.paging?.nextPageToken]
  );
  const campaign = campaigns.find(row=>code(row.id)===account.store && code(row.business?.id)===account.business);
  if (!campaign) throw new Error('ID бизнеса и магазина Яндекс Маркета не совпадают с ответом API.');
  const orders = [];
  for (const [since,to] of ranges(from,today,30)) {
    const batch = await tokenPages(
      token=>request(account,'ym-orders',{limit:50,pageToken:token || undefined},
        {campaignIds:[Number(account.store)],dates:{creationDateFrom:since,creationDateTo:to},fake:false}),
      payload=>[check(payload.orders,'заказы Яндекс Маркета'),payload.paging?.nextPageToken]
    );
    for (const order of batch) {
      if (order.fake || code(order.campaignId)!==account.store || !order.orderId || !day(order.creationDate)) continue;
      for (const item of check(order.items,'товары Яндекс Маркета')) {
        if (!item.offerId || !item.count) continue;
        const unitStates = Array.isArray(item.itemStatuses) ? item.itemStatuses : [];
        const units = status=>sum(unitStates.filter(row=>row.status===status),row=>positive(row.count));
        const complete = unitStates.length && sum(unitStates,row=>positive(row.count))===Number(item.count);
        const sold = complete ? units('DELIVERED_TO_BUYER')+units('RETURNED') :
          order.status==='DELIVERED' ? positive(item.count) : null;
        const orderAmount = ymPrice(item.prices);
        const shipped = day(order.delivery?.shipments?.find(shipment=>shipment.shipmentDate)?.shipmentDate);
        orders.push({id:code(order.orderId),line:code(item.id),sku:code(item.offerId),art:code(item.offerId),
          title:code(item.offerName),...colorFields(item),date:day(order.creationDate),scheme:order.programType==='FBY' ? 'FBO' : order.programType==='FBS' ? 'FBS' : '',
          ordered:positive(item.count),orderedRub:orderAmount,sold,soldRub:sold===item.count ? orderAmount : sold===0 ? 0 : null,
          refused:complete ? units('REJECTED') : null,returned:complete ? units('RETURNED') : null,
          returnedRub:complete && !units('RETURNED') ? 0 : null,
          ...(order.programType==='FBS' && complete ? {fbsReturnQty:units('REJECTED'),fbsReturnAt:code(order.updateDate)} : {}),
          shippedAt:order.programType==='FBS' ? shipped : ''});
      }
    }
  }
  let stock = null;
  if (campaign.placementType==='FBY') {
    const raw = await tokenPages(
      token=>request(account,'ym-stock',{limit:200,pageToken:token || undefined},{}),
      payload=>[check(payload.result?.warehouses,'остатки Яндекс Маркета'),payload.result.paging?.nextPageToken]
    );
    stock = raw.flatMap(warehouse=>check(warehouse.offers,'остатки Яндекс Маркета').flatMap(row=>row.offerId ? [{
      sku:code(row.offerId),art:code(row.offerId),...colorFields(row),warehouse:code(warehouse.warehouseId),
      qty:sum(check(row.stocks,'тип остатка').filter(stock=>stock.type==='FIT'),stock=>positive(stock.count)),inWayToClient:null,inWayFromClient:null
    }] : []));
  }
  if (campaign.placementType==='FBS' && (orders.some(row=>row.fbsReturnQty>0) || cached?.fbsReturnBuffer?.length)) {
    try {
      const picked = await tokenPages(
        token=>request(account,'ym-picked-returns',{limit:50,pageToken:token || undefined,fromDate:from}),
        payload=>[check(payload.result?.returns,'выданные невыкупы Яндекс Маркета'),payload.result.paging?.nextPageToken]
      );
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
    } catch {
      // Older relays and read-only keys may lack the return endpoint.
    }
  }
  return {orders,stock,since:from,returnCoverage:false};
}

const connectors = {WB:fetchWb,OZON:fetchOzon,YM:fetchYandex};
export async function testMarketplaceConnection(config, account, today, dependencies) {
  const request = makeRequester(config,dependencies);
  if (account.market==='WB') {
    await request(account,'wb-ping');
  } else if (account.market==='OZON') {
    const payload = await request(account,'ozon-fbo',{},{
      dir:'ASC',limit:1,offset:0,filter:{since:today+'T00:00:00Z',to:today+'T23:59:59Z'}
    });
    check(payload.result,'Ozon');
  } else if (account.market==='YM') {
    const campaigns = await tokenPages(
      token=>request(account,'ym-campaigns',{page_token:token || undefined}),
      payload=>[check(payload.campaigns,'магазины Яндекс Маркета'),payload.paging?.nextPageToken]
    );
    if (!campaigns.some(row=>code(row.id)===account.store && code(row.business?.id)===account.business)) {
      throw new Error('У ключа нет доступа к выбранному магазину Яндекс Маркета.');
    }
  }
}

export async function synchronize(config, previous, today, onProgress, dependencies) {
  const request = makeRequester(config,dependencies);
  const next = {...previous};
  const fresh = new Map();
  const failed = [];
  let success = 0;
  for (const account of config.accounts) {
    const key = accountKey(account), cached = previous[key];
    const from = cached?.through ? [startDate,shiftDays(cached.through,-44)].sort().at(-1) : startDate;
    onProgress(account);
    try {
      const result = await connectors[account.market]({account,request,from,today,cached});
      const orders = result.orders.filter(row=>row.date>=startDate);
      const since = cached?.since && cached.through>=shiftDays(result.since,-1) ?
        [cached.since,result.since].sort()[0] : result.since;
      const {org,market,store} = account;
      const catalog = market==='YM' ? account.business : market==='OZON' ? account.client : '';
      next[key] = mergeAccount(cached,{org,market,store:store || '',...(catalog ? {catalog} : {}),orders,stock:result.stock,since,through:today,
        stockDay:result.stock ? today : '',returnCoverage:result.returnCoverage});
      fresh.set(key,orders);
      success++;
    } catch (error) {
      failed.push({org:account.org,market:account.market,message:error.message});
    }
  }
  reconcileFbsReturns(previous,next,fresh,today);
  return {next,failed,success};
}
