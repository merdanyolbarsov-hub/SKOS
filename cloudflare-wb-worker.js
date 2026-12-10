// Standalone Cloudflare Worker for Wildberries. Configure SKOS_RELAY_KEY as a Secret.
const defaultOrigin = 'https://merdanyolbarsov-hub.github.io';
const statistics = 'https://statistics-api.wildberries.ru';
const analytics = 'https://seller-analytics-api.wildberries.ru';
const routes = {
  'wb-ping': statistics + '/ping',
  'wb-orders': statistics + '/api/v1/supplier/orders',
  'wb-sales': statistics + '/api/v1/supplier/sales',
  'wb-finance': 'https://finance-api.wildberries.ru/api/finance/v1/sales-reports/detailed',
  'wb-stock-create': analytics + '/api/v1/warehouse_remains',
  'wb-stock-status': analytics + '/api/v1/warehouse_remains/tasks/{task}/status',
  'wb-stock-download': analytics + '/api/v1/warehouse_remains/tasks/{task}/download'
};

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

    try {
      const finance = operation==='wb-finance';
      const upstreamHeaders = {Accept:'application/json',Authorization:token};
      if (finance) upstreamHeaders['Content-Type'] = 'application/json';
      const upstream = await fetch(url,{
        method:finance ? 'POST' : 'GET',headers:upstreamHeaders,body:finance ? JSON.stringify(body || {}) : undefined,
        redirect:'manual',signal:AbortSignal.timeout(30000)
      });
      const {status} = upstream;
      if ([301,302,303,307,308].includes(status)) return answer(502,'Не удалось связаться с площадкой.');
      for (const name of ['Retry-After','X-Ratelimit-Retry']) {
        if (upstream.headers.has(name)) headers[name] = upstream.headers.get(name);
      }
      if (!upstream.ok) return answer(status,'Площадка отклонила запрос.');
      if ((operation==='wb-stock-download' || finance) && status===204) return Response.json([],{headers});
      return new Response(upstream.body,{status,headers:{...headers,'Content-Type':'application/json'}});
    } catch {
      return answer(502,'Не удалось связаться с площадкой.');
    }
  }
};
