// Cloudflare Workers, ES module. Deploy this file with wrangler deploy cloudflare-worker.js --name skos-market-relay.
// Set a unique secret via wrangler secret put SKOS_RELAY_KEY. Enter the same secret in SKOS API settings.
// Optional SKOS_ORIGIN overrides https://merdanyolbarsov-hub.github.io for a separate installation.
import wbStatusWorker from './cloudflare-wb-worker.js';

const defaultOrigin = 'https://merdanyolbarsov-hub.github.io';
const operations = {
  'wb-ping':['https://statistics-api.wildberries.ru','/ping','GET'],
  'wb-orders':['https://statistics-api.wildberries.ru','/api/v1/supplier/orders','GET'],
  'wb-sales':['https://statistics-api.wildberries.ru','/api/v1/supplier/sales','GET'],
  'wb-finance':['https://finance-api.wildberries.ru','/api/finance/v1/sales-reports/detailed','POST'],
  'wb-stock-create':['https://seller-analytics-api.wildberries.ru','/api/v1/warehouse_remains','GET'],
  'wb-stock-status':['https://seller-analytics-api.wildberries.ru','/api/v1/warehouse_remains/tasks/{task}/status','GET'],
  'wb-stock-download':['https://seller-analytics-api.wildberries.ru','/api/v1/warehouse_remains/tasks/{task}/download','GET'],
  'ozon-fbo':['https://api-seller.ozon.ru','/v3/posting/fbo/list','POST'],
  'ozon-fbs':['https://api-seller.ozon.ru','/v4/posting/fbs/list','POST'],
  'ozon-stock':['https://api-seller.ozon.ru','/v2/analytics/stock_on_warehouses','POST'],
  'ozon-accruals':['https://api-seller.ozon.ru','/v1/finance/accrual/by-day','POST'],
  'ozon-accrual-types':['https://api-seller.ozon.ru','/v1/finance/accrual/types','POST'],
  'ozon-accrual-postings':['https://api-seller.ozon.ru','/v1/finance/accrual/postings','POST'],
  'ozon-balance':['https://api-seller.ozon.ru','/v1/finance/balance','POST'],
  'ozon-returns':['https://api-seller.ozon.ru','/v1/returns/list','POST'],
  'ym-campaigns':['https://api.partner.market.yandex.ru','/v2/campaigns','GET'],
  'ym-orders':['https://api.partner.market.yandex.ru','/v1/businesses/{id}/orders','POST'],
  'ym-picked-returns':['https://api.partner.market.yandex.ru','/v2/campaigns/{id}/returns','GET'],
  'ym-netting':['https://api.partner.market.yandex.ru','/v2/reports/united-netting/generate','POST'],
  'ym-finance-orders':['https://api.partner.market.yandex.ru','/v2/reports/united-orders/generate','POST'],
  'ym-report-info':['https://api.partner.market.yandex.ru','/v2/reports/info/{report}','GET'],
  'ym-stock':['https://api.partner.market.yandex.ru','/v2/campaigns/{id}/offers/stocks','POST']
};

export default {
  async fetch(request, env) {
    const origin = env.SKOS_ORIGIN || defaultOrigin;
    const allowed = request.headers.get('Origin') === origin;
    const cors = allowed ? {
      'Access-Control-Allow-Origin':origin,
      'Access-Control-Allow-Methods':'POST, OPTIONS',
      'Access-Control-Allow-Headers':'Content-Type, X-SKOS-Relay-Key',
      'Access-Control-Expose-Headers':'Retry-After, X-Ratelimit-Retry',
      'Cache-Control':'no-store',
      'Vary':'Origin'
    } : {'Cache-Control':'no-store','Vary':'Origin'};
    const answer = (status, error) => Response.json({error},{status,headers:cors});
    if (!allowed) return answer(403,'Недоступный источник.');
    if (request.method === 'OPTIONS') return new Response(null,{status:204,headers:cors});
    if (request.method !== 'POST') return answer(405,'Требуется POST.');
    if (!env.SKOS_RELAY_KEY || request.headers.get('X-SKOS-Relay-Key') !== env.SKOS_RELAY_KEY) {
      return answer(401,'Проверьте ключ Worker.');
    }
    try {
      const source = await request.text();
      if (source.length > 16000) return answer(413,'Слишком большой запрос.');
      const input = JSON.parse(source);
      const {operation,store,business,token,client,params,body} = input;
      if (operation==='wb-order-feed' || typeof operation==='string' && operation.startsWith('wb-fbs-')) {
        return wbStatusWorker.fetch(new Request(request.url,{method:'POST',headers:request.headers,body:source}),env);
      }
      const pathId = operation==='ym-orders' ? business : store;
      if (!Object.hasOwn(operations,operation) || typeof token!=='string' || !token.trim() || token.length>3072) {
        return answer(400,'Неизвестная операция или пустой ключ.');
      }
      const [base,path,method] = operations[operation];
      if (path.includes('{id}') && !/^\d{1,16}$/.test(pathId || '')) return answer(400,'Некорректный ID магазина.');
      if (operation.startsWith('ozon-') && !/^\d{1,16}$/.test(client || '')) return answer(400,'Некорректный Client ID.');
      const task = params?.taskId;
      if (path.includes('{task}') && (typeof task!=='string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(task))) {
        return answer(400,'Некорректный ID отчёта WB.');
      }
      const report = params?.reportId;
      if (path.includes('{report}') && (typeof report!=='string' || !/^[A-Za-z0-9_-]{1,128}$/.test(report))) {
        return answer(400,'Некорректный ID отчёта Яндекс Маркета.');
      }
      const url = new URL(path.replace('{id}',pathId).replace('{task}',task).replace('{report}',report),base);
      if (operation==='wb-stock-create') {
        url.searchParams.set('locale','ru');
        for (const group of ['groupBySubject','groupBySa','groupByNm','groupByBarcode','groupBySize']) {
          url.searchParams.set(group,'true');
        }
      }
      if (['ym-netting','ym-finance-orders'].includes(operation) && params?.format==='FILE') {
        url.searchParams.set('format','FILE');
        if (params.language==='RU') url.searchParams.set('language','RU');
      }
      if (operation==='ym-picked-returns') {
        url.searchParams.set('type','UNREDEEMED');
        url.searchParams.set('shipmentStatuses','PICKED');
        if (/^\d{4}-\d{2}-\d{2}$/.test(params?.fromDate || '')) url.searchParams.set('fromDate',params.fromDate);
      }
      for (const key of ['dateFrom','flag','page_token','pageToken','limit','page_size']) {
        if (params?.[key]!=null) url.searchParams.set(key,String(params[key]).slice(0,2000));
      }
      const headers = new Headers({Accept:'application/json'});
      if (operation.startsWith('wb-')) headers.set('Authorization',token);
      if (operation.startsWith('ym-')) headers.set('Api-Key',token);
      if (operation.startsWith('ozon-')) {
        headers.set('Api-Key',token);
        headers.set('Client-Id',client);
      }
      if (method==='POST') headers.set('Content-Type','application/json');
      const startedAt = Date.now();
      const logOzonIssue = details => {
        if (operation.startsWith('ozon-')) {
          console.warn('SKOS Ozon API',{operation,...details,elapsedMs:Date.now()-startedAt});
        }
      };
      let upstream;
      try {
        upstream = await fetch(url,{method,headers,body:method==='POST' ? JSON.stringify(body || {}) : undefined,
          redirect:'manual', signal:AbortSignal.timeout(30000)});
      } catch (error) {
        logOzonIssue({stage:'fetch',errorType:error instanceof Error ? error.name : 'UnknownError'});
        throw error;
      }
      const status = upstream.status;
      if (!upstream.ok) logOzonIssue({stage:'upstream',status});
      if ([301,302,303,307,308].includes(status)) return answer(502,'Не удалось связаться с площадкой.');
      for (const name of ['Retry-After','X-Ratelimit-Retry']) {
        if (upstream.headers.has(name)) cors[name] = upstream.headers.get(name);
      }
      if (!upstream.ok) return answer(status,'Площадка отклонила запрос.');
      if ((operation==='wb-stock-download' || operation==='wb-finance') && status===204) return Response.json([], {headers:cors});
      return new Response(upstream.body,{status,headers:{...cors,'Content-Type':'application/json'}});
    } catch {
      return answer(502,'Не удалось связаться с площадкой.');
    }
  }
};
