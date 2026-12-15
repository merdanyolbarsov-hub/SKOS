// Standalone Cloudflare Worker for Wildberries. Configure SKOS_RELAY_KEY as a Secret.
const defaultOrigin = 'https://merdanyolbarsov-hub.github.io';
const statistics = 'https://statistics-api.wildberries.ru';
const analytics = 'https://seller-analytics-api.wildberries.ru';
const marketplace = 'https://marketplace-api.wildberries.ru';
const routes = {
  'wb-ping': statistics + '/ping',
  'wb-orders': statistics + '/api/v1/supplier/orders',
  'wb-sales': statistics + '/api/v1/supplier/sales',
  'wb-finance': 'https://finance-api.wildberries.ru/api/finance/v1/sales-reports/detailed',
  'wb-stock-create': analytics + '/api/v1/warehouse_remains',
  'wb-stock-status': analytics + '/api/v1/warehouse_remains/tasks/{task}/status',
  'wb-stock-download': analytics + '/api/v1/warehouse_remains/tasks/{task}/download',
  'wb-order-feed': analytics + '/api/analytics/v1/order-feed',
  'wb-buyout-history': analytics + '/api/analytics/v3/sales-funnel/products',
  'wb-fbs-orders': marketplace + '/api/v3/orders',
  'wb-fbs-status': marketplace + '/api/v3/orders/status',
  'wb-fbs-archive': marketplace + '/api/marketplace/v3/fbs/orders/archive'
};

const isInteger = (value,min,max = Number.MAX_SAFE_INTEGER)=>
  Number.isSafeInteger(value) && value>=min && value<=max;
const isCursor = value=>isInteger(value,0) || (typeof value==='string' && /^\d{1,19}$/.test(value) &&
  BigInt(value)<=9223372036854775807n);

function orderFeedBody(body) {
  const {start,end} = body?.selectedPeriod || {};
  const {offset,limit,snapshotTime} = body?.pagination || {};
  const dateTime = value=>typeof value==='string' && value.length<=40 && Number.isFinite(Date.parse(value));
  const snapshot = dateTime(snapshotTime) || isInteger(snapshotTime,0) ||
    (typeof snapshotTime==='string' && /^\d{1,20}$/.test(snapshotTime));
  if (!dateTime(start) || (end!=null && (!dateTime(end) || Date.parse(end)<Date.parse(start))) ||
      !isInteger(offset,0) || !isInteger(limit,1,1000) || (offset>0 && !snapshot)) return null;
  return {selectedPeriod:{start,...(end ? {end} : {})},pagination:{offset,limit,...(offset ? {snapshotTime} : {})}};
}

function buyoutHistoryBody(body) {
  const {start,end} = body?.selectedPeriod || {};
  const isDay = value=>typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
  const {limit,offset} = body || {};
  if (!isDay(start) || !isDay(end) || start>end || start.slice(0,7)!==end.slice(0,7) ||
      !isInteger(limit,1,1000) || !isInteger(offset,0,1000000)) return null;
  return {selectedPeriod:{start,end},skipDeletedNm:false,limit,offset};
}

function statusPayload(operation,payload) {
  const mapOrders = (rows,select)=>Array.isArray(rows) ? rows.map(row=>select(row || {})) : null;
  if (operation==='wb-order-feed') {
    const data = payload?.data ?? payload ?? {};
    const snapshotTime = data.snapshotTime ?? data.pagination?.snapshotTime ?? payload?.snapshotTime;
    return {data:{snapshotTime,orders:mapOrders(data.orders,
      ({srid,createdAt,updatedAt,status,cancelType,isMp})=>({srid,createdAt,updatedAt,status,cancelType,isMp}))}};
  }
  const data = payload?.data ?? payload;
  if (operation==='wb-fbs-archive') {
    return {next:data?.next,orders:mapOrders(data?.orders,
      ({id,rid,createdAt,status,wbStatus})=>({id,rid,createdAt,wbStatus:status?.wbStatus ?? wbStatus}))};
  }
  if (operation==='wb-fbs-orders') {
    return {next:data?.next,orders:mapOrders(data?.orders,
      ({id,rid,createdAt,deliveryType})=>({id,rid,createdAt,deliveryType}))};
  }
  return {orders:mapOrders(data?.orders,({id,wbStatus})=>({id,wbStatus}))};
}

export default {
  async fetch(request, env) {
    const origin = env.SKOS_ORIGIN || defaultOrigin;
    const allowed = request.headers.get('Origin') === origin;
    const headers = {'Cache-Control':'no-store', 'Vary':'Origin'};
    const answer = (status,error) => Response.json({error},{status,headers});
    if (!allowed) return answer(403,'Недоступный источник.');
    Object.assign(headers,{
      'Access-Control-Allow-Origin':origin,
      'Access-Control-Allow-Methods':'POST, OPTIONS',
      'Access-Control-Allow-Headers':'Content-Type, X-SKOS-Relay-Key',
      'Access-Control-Expose-Headers':'Retry-After, X-Ratelimit-Retry'
    });
    if (request.method === 'OPTIONS') return new Response(null,{status:204,headers});
    if (request.method !== 'POST') return answer(405,'Требуется POST.');
    if (!env.SKOS_RELAY_KEY || request.headers.get('X-SKOS-Relay-Key') !== env.SKOS_RELAY_KEY) {
      return answer(401,'Проверьте ключ Worker.');
    }

    const source = await request.text();
    if (source.length>16000) return answer(413,'Слишком большой запрос.');
    let input;
    try { input = JSON.parse(source); }
    catch { return answer(400,'Некорректный JSON.'); }
    const {operation,token,params,body} = input || {};
    if (typeof operation!=='string' || !Object.hasOwn(routes,operation) || typeof token!=='string' || !token.trim() || token.length>3072) {
      return answer(400,'Неизвестная операция WB или пустой ключ.');
    }

    const path = routes[operation], task = params?.taskId;
    if (path.includes('{task}') && (typeof task!=='string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(task))) {
      return answer(400,'Некорректный ID отчёта WB.');
    }
    const url = new URL(path.replace('{task}',task));
    if (operation==='wb-stock-create') {
      url.searchParams.set('locale','ru');
      for (const group of ['groupBySubject','groupBySa','groupByNm','groupByBarcode','groupBySize']) {
        url.searchParams.set(group,'true');
      }
    }
    if (operation==='wb-orders' || operation==='wb-sales') {
      for (const name of ['dateFrom','flag']) {
        if (params?.[name]!=null) url.searchParams.set(name,String(params[name]).slice(0,2000));
      }
    }
    let postBody;
    if (operation==='wb-finance') postBody = body || {};
    if (operation==='wb-order-feed') {
      postBody = orderFeedBody(body);
      if (!postBody) return answer(400,'Некорректный период или страница ленты заказов WB.');
    }
    if (operation==='wb-buyout-history') {
      postBody = buyoutHistoryBody(body);
      if (!postBody) return answer(400,'Некорректный период или страница истории выкупа WB.');
    }
    if (operation==='wb-fbs-status') {
      const orders = body?.orders;
      if (!Array.isArray(orders) || !isInteger(orders.length,1,1000) || !orders.every(id=>isInteger(id,1))) {
        return answer(400,'Некорректные ID сборочных заданий WB.');
      }
      postBody = {orders};
    }
    if (operation==='wb-fbs-orders' || operation==='wb-fbs-archive') {
      const {limit,next,dateFrom,dateTo,year,month} = params || {};
      if (!isInteger(limit,100,1000) || !isCursor(next)) return answer(400,'Некорректная страница заданий WB.');
      const query = operation==='wb-fbs-orders' ? {dateFrom,dateTo} : {year,month};
      const valid = operation==='wb-fbs-orders' ?
        isInteger(dateFrom,1) && isInteger(dateTo,dateFrom,dateFrom+30*86400) :
        isInteger(year,2026,9999) && isInteger(month,1,12);
      if (!valid) return answer(400,'Некорректный период заданий WB.');
      for (const [name,value] of Object.entries({limit,next,...query})) url.searchParams.set(name,String(value));
    }

    try {
      const finance = operation==='wb-finance';
      const upstreamHeaders = {Accept:'application/json',Authorization:token};
      if (postBody) upstreamHeaders['Content-Type'] = 'application/json';
      const upstream = await fetch(url,{
        method:postBody ? 'POST' : 'GET',headers:upstreamHeaders,body:postBody ? JSON.stringify(postBody) : undefined,
        redirect:'manual',signal:AbortSignal.timeout(30000)
      });
      const {status} = upstream;
      if ([301,302,303,307,308].includes(status)) return answer(502,'Не удалось связаться с площадкой.');
      for (const name of ['Retry-After','X-Ratelimit-Retry']) {
        if (upstream.headers.has(name)) headers[name] = upstream.headers.get(name);
      }
      if (!upstream.ok) return answer(status,'Площадка отклонила запрос.');
      if (operation==='wb-buyout-history') {
        const products = (await upstream.json()).data?.products;
        if (!Array.isArray(products)) return answer(502,'Площадка вернула неверный формат истории выкупа.');
        return Response.json({data:{products:products.map(row=>{
          const {orderCount,buyoutCount,orderSum,buyoutSum} = row?.statistic?.selected || {};
          return {product:{nmId:row?.product?.nmId},statistic:{selected:{orderCount,buyoutCount,orderSum,buyoutSum}}};
        })}},{headers});
      }
      if (operation==='wb-order-feed' || operation.startsWith('wb-fbs-')) {
        const payload = JSON.parse(await upstream.text(),(key,value,context)=>
          key==='next' && typeof value==='number' && !Number.isSafeInteger(value) &&
          isCursor(context?.source) ? context.source : value);
        return Response.json(statusPayload(operation,payload),{headers});
      }
      if ((operation==='wb-stock-download' || finance) && status===204) return Response.json([],{headers});
      return new Response(upstream.body,{status,headers:{...headers,'Content-Type':'application/json'}});
    } catch {
      return answer(502,'Не удалось связаться с площадкой.');
    }
  }
};
