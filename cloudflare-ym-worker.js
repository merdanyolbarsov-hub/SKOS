// Standalone Cloudflare Worker for Yandex Market. Configure SKOS_RELAY_KEY as a Secret.
const defaultOrigin = 'https://merdanyolbarsov-hub.github.io';
const market = 'https://api.partner.market.yandex.ru';
const routes = {
  'ym-campaigns': ['/v2/campaigns','GET'],
  'ym-orders': ['/v1/businesses/{id}/orders','POST'],
  'ym-picked-returns': ['/v2/campaigns/{id}/returns','GET'],
  'ym-netting': ['/v2/reports/united-netting/generate','POST'],
  'ym-services': ['/v2/reports/united-marketplace-services/generate','POST'],
  'ym-finance-orders': ['/v2/reports/united-orders/generate','POST'],
  'ym-report-info': ['/v2/reports/info/{report}','GET'],
  'ym-stock': ['/v2/campaigns/{id}/offers/stocks','POST']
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
    const {operation,store,business,token,params,body} = input || {};
    if (typeof operation!=='string' || !Object.hasOwn(routes,operation) || typeof token!=='string' || !token.trim() || token.length>3072) {
      return answer(400,'Неизвестная операция Яндекс Маркета или пустой ключ.');
    }

    const [path,method] = routes[operation];
    const id = operation==='ym-orders' ? business : store;
    if (path.includes('{id}') && !/^\d{1,16}$/.test(id || '')) return answer(400,'Некорректный ID магазина.');
    const report = params?.reportId;
    if (path.includes('{report}') && (typeof report!=='string' || !/^[A-Za-z0-9_-]{1,128}$/.test(report))) {
      return answer(400,'Некорректный ID отчёта Яндекс Маркета.');
    }
    const url = new URL(path.replace('{id}',id).replace('{report}',report),market);
    if (['ym-netting','ym-services','ym-finance-orders'].includes(operation) && params?.format==='FILE') {
      url.searchParams.set('format','FILE');
      if (params.language==='RU') url.searchParams.set('language','RU');
    }
    if (operation==='ym-picked-returns') {
      url.searchParams.set('type','UNREDEEMED');
      url.searchParams.set('shipmentStatuses','PICKED');
      if (/^\d{4}-\d{2}-\d{2}$/.test(params?.fromDate || '')) url.searchParams.set('fromDate',params.fromDate);
    }
    for (const name of ['page_token','pageToken','limit','page_size']) {
      if (params?.[name]!=null) url.searchParams.set(name,String(params[name]).slice(0,2000));
    }
    const upstreamHeaders = {Accept:'application/json','Api-Key':token};
    if (method==='POST') upstreamHeaders['Content-Type'] = 'application/json';

    try {
      const upstream = await fetch(url,{
        method,headers:upstreamHeaders,body:method==='POST' ? JSON.stringify(body || {}) : undefined,
        redirect:'manual',signal:AbortSignal.timeout(30000)
      });
      const {status} = upstream;
      if ([301,302,303,307,308].includes(status)) return answer(502,'Не удалось связаться с площадкой.');
      for (const name of ['Retry-After','X-Ratelimit-Retry']) {
        if (upstream.headers.has(name)) headers[name] = upstream.headers.get(name);
      }
      if (!upstream.ok) return answer(status,'Площадка отклонила запрос.');
      return new Response(upstream.body,{status,headers:{...headers,'Content-Type':'application/json'}});
    } catch {
      return answer(502,'Не удалось связаться с площадкой.');
    }
  }
};
