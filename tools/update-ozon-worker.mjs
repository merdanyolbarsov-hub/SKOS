import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {appendFile,readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const ozon = 'https://api-seller.ozon.ru';
const routes = [
  ['ozon-roles','/v1/roles'],
  ['ozon-accruals','/v1/finance/accrual/by-day'],
  ['ozon-accrual-types','/v1/finance/accrual/types'],
  ['ozon-accrual-postings','/v1/finance/accrual/postings'],
  ['ozon-balance','/v1/finance/balance'],
  ['ozon-returns','/v1/returns/list']
];
const routeCode = ([name,path]) => `'${name}':['${ozon}','${path}','POST']`;
const quoted = name => `['"]${name.replaceAll('.','\\.')}['"]`;
const posting = /^([ \t]*)['"]ozon-fbs['"]\s*:\s*\[\s*['"]https:\/\/api-seller\.ozon\.ru['"]\s*,\s*['"]\/v[34]\/posting\/fbs\/list['"]\s*,\s*['"]POST['"]\s*\][ \t]*,?[ \t]*(?=\r?$)/gm;

export function addOzonRoutes(source) {
  const upgraded = [];
  for (const [name,from,to] of [['ozon-fbo','/v2/posting/fbo/list','/v3/posting/fbo/list'],
    ['ozon-fbs','/v3/posting/fbs/list','/v4/posting/fbs/list']]) {
    const prefix = `(${quoted(name)}\\s*:\\s*\\[\\s*${quoted(ozon)}\\s*,\\s*)`;
    const entry = new RegExp(prefix+`(['"])(?:${from}|${to})\\2(?=\\s*,\\s*${quoted('POST')}\\s*\\])`,'g');
    const matches = [...source.matchAll(entry)];
    if (matches.length!==1) throw new Error(`Маршрут ${name} в Worker не распознан.`);
    if (!matches[0][0].includes(from)) continue;
    source = source.replace(entry,(_match,start,quote)=>start+quote+to+quote);
    upgraded.push(name);
  }
  const additions = routes.filter(([name,path]) => {
    const existing = [...source.matchAll(new RegExp(`${quoted(name)}\\s*:`,'g'))];
    if (!existing.length) return true;
    const expected = new RegExp(`${quoted(name)}\\s*:\\s*\\[\\s*${quoted(ozon)}\\s*,\\s*${quoted(path)}\\s*,\\s*${quoted('POST')}\\s*\\]`);
    if (existing.length!==1 || !expected.test(source)) {
      throw new Error(`Маршрут ${name} уже задан в другом формате.`);
    }
    return false;
  });
  if (!additions.length) return {source,added:upgraded};
  const anchors = [...source.matchAll(posting)];
  if (anchors.length!==1) throw new Error('Таблица маршрутов Ozon в опубликованном Worker не распознана.');
  const [line,indent] = anchors[0];
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const insert = additions.map(route => indent+routeCode(route)+',').join(newline);
  const start = anchors[0].index;
  return {
    source:source.slice(0,start)+insert+newline+line+source.slice(start+line.length),
    added:[...upgraded,...additions.map(([name])=>name)]
  };
}

export function addYandexFinanceRoutes(source) {
  const orders = /^([ \t]*)(['"]ym-orders['"]\s*:\s*\[)(['"]https:\/\/api\.partner\.market\.yandex\.ru['"]\s*,\s*)?['"]\/v1\/businesses\/\{id\}\/orders['"]\s*,\s*['"]POST['"]\s*\],?[ \t]*(?=\r?$)/gm;
  const anchors = [...source.matchAll(orders)];
  if (anchors.length!==1) throw new Error('Таблица маршрутов Яндекс Маркета в Worker не распознана.');
  const [line,indent,,base=''] = anchors[0];
  const paths = {
    'ym-finance-orders': ['/v2/reports/united-orders/generate','POST'],
    'ym-report-info': ['/v2/reports/info/{report}','GET'],
    'ym-netting': ['/v2/reports/united-netting/generate','POST'],
    'ym-services': ['/v2/reports/united-marketplace-services/generate','POST']
  };
  const added = Object.keys(paths).filter(name=>{
    const match = new RegExp(`['"]${name}['"]\\s*:`).test(source);
    if (match && !source.includes(paths[name][0])) {
      throw new Error('Существующий маршрут '+name+' требует проверки.');
    }
    return !match;
  });
  const missingGeneration = added.includes('ym-finance-orders');
  const missingStatus = added.includes('ym-report-info');
  if (missingGeneration!==missingStatus || (!missingStatus && !source.includes("replace('{report}',report)"))) {
    throw new Error('Настройка маршрута статуса отчётов Яндекс Маркета требует проверки.');
  }
  if (!added.length) return {source,added};
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const route = name => {
    const [path,method] = paths[name];
    const query = method==='POST' ? '?format=FILE&language=RU' : '';
    return indent+`'${name}':[${base}'${path}${query}','${method}'],`;
  };
  source = source.replace(line,added.map(route).join(newline)+newline+line);
  if (!missingStatus) return {source,added};
  const urlLine = /^([ \t]*)const url = new URL\((path\.replace\('\{id\}',(?:pathId|id)\)(?:\.replace\('\{task\}',task\))?),(base|market)\);[ \t]*$/gm;
  const urls = [...source.matchAll(urlLine)];
  if (urls.length!==1) throw new Error('Сборка URL в существующем Worker не распознана.');
  const [oldUrl,prefix,expression,origin] = urls[0];
  return {added,source:source.replace(oldUrl,[
    prefix+'const report = params?.reportId;',
    prefix+"if (path.includes('{report}') && (typeof report!=='string' || !/^[A-Za-z0-9_-]{1,128}$/.test(report))) {",
    prefix+"  return answer(400,'Некорректный ID отчёта Яндекс Маркета.');",
    prefix+'}',
    prefix+`const url = new URL(${expression}.replace('{report}',report),${origin});`
  ].join(newline))};
}

export function addWbFinanceRoute(source) {
  const path = 'https://finance-api.wildberries.ru';
  const endpoint = '/api/finance/v1/sales-reports/detailed';
  const matches = [...source.matchAll(/['"]wb-finance['"]\s*:/g)];
  const commonRoute = "'wb-finance':['"+path+"','"+endpoint+"','POST']";
  const emptyResponse = /^([ \t]*)return new Response\(upstream\.body,\{status,headers:\{\.\.\.cors,/gm;
  const emptyCheck = /operation\s*===\s*'wb-finance'[^\n]*status\s*===\s*204/;
  const added = [];
  if (matches.length) {
    if (matches.length!==1 || !source.includes(commonRoute) || !emptyCheck.test(source)) {
      throw new Error('Маршрут финансов WB уже есть, но требует проверки ответа без строк.');
    }
    return {source,added};
  }
  const wb = /^([ \t]*)['"]wb-sales['"]\s*:\s*\[['"]https:\/\/statistics-api\.wildberries\.ru['"],['"]\/api\/v1\/supplier\/sales['"],['"]GET['"]\],?[ \t]*(?=\r?$)/gm;
  const sales = [...source.matchAll(wb)];
  const responses = [...source.matchAll(emptyResponse)];
  if (sales.length!==1 || responses.length!==1) throw new Error('Маршруты или ответы WB не распознаны.');
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const [oldRoute,indent] = sales[0];
  const [oldResponse,prefix] = responses[0];
  source = source.replace(oldRoute,indent+commonRoute+','+newline+oldRoute)
    .replace(oldResponse,prefix+"if (operation==='wb-finance' && status===204) return Response.json([], {headers:cors});"+newline+oldResponse);
  return {source,added:['wb-finance']};
}

const wbStatusModule = 'cloudflare-wb-worker.js';
const wbStockOperations = ['wb-stock-create','wb-stock-status','wb-stock-download'];
export function addWbStatusRoutes(source) {
  const workerImport = "import wbStatusWorker from './"+wbStatusModule+"';";
  const legacyBranch = "if (operation==='wb-order-feed' || typeof operation==='string' && operation.startsWith('wb-fbs-')) {";
  const stockBranch = "if (operation==='wb-order-feed' || typeof operation==='string' && (operation.startsWith('wb-fbs-') || operation.startsWith('wb-stock-'))) {";
  const branchStart = stockBranch.replace("if (","if (operation==='wb-buyout-history' || ");
  const registered = source.includes(workerImport) && source.includes('return wbStatusWorker.fetch(new Request(');
  if (registered && source.includes("operation==='wb-buyout-history'") && source.includes("operation.startsWith('wb-stock-')")) return {source,added:[]};
  if (registered && source.includes(stockBranch)) {
    return {source:source.replace(stockBranch,branchStart),added:['wb-buyout-history']};
  }
  if (registered && source.includes(legacyBranch)) {
    return {source:source.replace(legacyBranch,branchStart),added:[...wbStockOperations,'wb-buyout-history']};
  }
  if (source.includes('wbStatusWorker') || source.includes(wbStatusModule)) {
    throw new Error('Подключение статусов WB в опубликованном Worker требует проверки.');
  }
  const input = /^([ \t]*)const \{operation,[^\r\n]*\} = input;[ \t]*(?=\r?$)/gm;
  const anchors = [...source.matchAll(input)];
  if (anchors.length!==1 || !source.includes('const input = JSON.parse(source);') ||
      !source.includes("'Недоступный источник.'") || !source.includes("'Проверьте ключ Worker.'")) {
    throw new Error('Обработчик общего Worker не распознан.');
  }
  const [line,indent] = anchors[0];
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const branch = [
    branchStart,
    "  return wbStatusWorker.fetch(new Request(request.url,{method:'POST',headers:request.headers,body:source}),env);",
    '}'
  ].map(code=>indent+code).join(newline);
  return {source:workerImport+newline+source.replace(line,line+newline+branch),
    added:['wb-order-feed','wb-fbs-orders','wb-fbs-status','wb-fbs-archive',...wbStockOperations,'wb-buyout-history']};
}

async function readWorker(request) {
  const response = await request('/content/v2');
  if (!response.headers.get('content-type')?.startsWith('multipart/form-data')) {
    throw new Error('Ожидался Worker с модулями JavaScript.');
  }
  const entrypoint = response.headers.get('cf-entrypoint');
  const fields = [...await response.formData()];
  const files = new Map(fields);
  if (fields.length!==files.size || !entrypoint || !files.has(entrypoint) || files.has('metadata') ||
      !fields.every(([,file])=>file instanceof Blob)) {
    throw new Error('Не удалось однозначно определить модули действующего Worker.');
  }
  return {entrypoint,files};
}

async function fingerprint({entrypoint,files}) {
  const hash = createHash('sha256').update(JSON.stringify(entrypoint));
  for (const name of [...files.keys()].sort()) {
    const file = files.get(name);
    hash.update(JSON.stringify([name,file.type,file.size])).update(Buffer.from(await file.arrayBuffer()));
  }
  return hash.digest('hex');
}

export function cloudflareToken(value) {
  const trimmed = value?.trim();
  if (!trimmed) throw new Error('GitHub не передал секрет CLOUDFLARE_SKOS_PROXY_TOKEN.');
  const bare = trimmed.replace(/^(['"])([^'"]+)\1$/,'$2');
  if (/^[\w.~/+-]{30,250}={0,2}$/.test(bare) && !/^[a-f0-9]{32}$/i.test(bare)) return bare;
  const matches = [...trimmed.matchAll(/(?:^|\s)CLOUDFLARE_API_TOKEN\s*=\s*(?:["']([\w.~-]{30,250})["']|([\w.~-]{30,250}))(?=\s|$)/g)];
  const candidates = new Set(matches.map(([,quoted,bare])=>quoted || bare));
  for (const token of trimmed.match(/(?<![\w-])cf(?:at|ut)_[\w-]{40,245}(?![\w-])/g) || []) candidates.add(token);
  if (candidates.size===1) return candidates.values().next().value;
  if (candidates.size>1) throw new Error('В GitHub Secret сохранено несколько токенов Cloudflare.');
  if (trimmed==='CLOUDFLARE_SKOS_PROXY_TOKEN') throw new Error('В GitHub Secret сохранено имя секрета вместо токена.');
  if (/^[a-f0-9]{32}$/i.test(bare)) throw new Error('В GitHub Secret сохранён Account ID вместо токена.');
  if (/^https?:\/\//i.test(trimmed)) throw new Error('В GitHub Secret сохранена ссылка вместо токена.');
  throw new Error('В секрете CLOUDFLARE_SKOS_PROXY_TOKEN должно быть только значение токена Cloudflare.');
}

async function update() {
  const token = cloudflareToken(process.env.CLOUDFLARE_API_TOKEN);
  const mode = process.env.MARKETPLACE_WORKER_MODE || 'ozon';
  const worker = process.env.SKOS_WORKER || 'skos-proxy';
  if (!['ozon','yandex','wb','wb-status','inspect'].includes(mode) || !/^skos-[a-z0-9-]{1,55}$/.test(worker)) {
    throw new Error('Укажите режим и имя Worker проекта SKOS.');
  }
  const cf = async (path,options) => {
    let result;
    try {
      result = await fetch('https://api.cloudflare.com/client/v4'+path,{
        ...options,headers:{Authorization:`Bearer ${token}`},redirect:'error',signal:AbortSignal.timeout(30000)
      });
    } catch {
      throw new Error('Запрос к Cloudflare не выполнен.');
    }
    return result;
  };
  let account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!account) {
    const response = await cf('/accounts?per_page=2');
    const accounts = response.ok ? (await response.json()).result : null;
    if (accounts?.length===1) account = accounts[0].id;
  }
  if (!/^[a-f0-9]{32}$/.test(account || '')) throw new Error('Укажите Cloudflare Account ID.');
  const root = `/accounts/${account}/workers/scripts`;
  const request = async (path,options) => {
    const result = await cf(root+'/'+worker+path,options);
    if (!result.ok) throw new Error(`Cloudflare вернул HTTP ${result.status} для ${options?.method || 'GET'} ${path}.`);
    return result;
  };
  if (mode==='inspect') {
    const response = await cf(root+'?per_page=100');
    const scripts = response.ok ? (await response.json()).result : null;
    if (!Array.isArray(scripts)) throw new Error('Cloudflare не разрешил прочитать список Worker.');
    const names = scripts.map(row=>row.id).filter(name=>/^skos-[a-z0-9-]{1,55}$/.test(name));
    process.stdout.write('Worker SKOS: '+names.join(', ')+'\n');
    const current = await readWorker(request);
    const code = await current.files.get(current.entrypoint).text();
    const settings = (await (await request('/settings')).json()).result;
    const relayBindingNames = [...new Set([...code.matchAll(/\benv\.([A-Z][A-Z0-9_]*KEY[A-Z0-9_]*)\b/g)].map(match=>match[1]))];
    const bindingTypes = (settings?.bindings || []).filter(binding=>/KEY/i.test(binding.name || ''))
      .map(({name,type})=>name+' ('+type+')');
    process.stdout.write('Имена ключей в коде Worker: '+relayBindingNames.join(', ')+'\n');
    process.stdout.write('Привязки ключей Worker: '+bindingTypes.join(', ')+'\n');
    const hasRelayKey = settings?.bindings?.some(binding=>relayBindingNames.includes(binding.name) &&
      (binding.type==='secret_text' || (binding.type==='plain_text' && typeof binding.text==='string' && binding.text.trim())));
    if (!hasRelayKey) {
      throw new Error('В Worker не подтверждён ключ авторизации.');
    }
    process.stdout.write('Ключ авторизации Worker настроен.\n');
    const requirements = {
      WB:['/api/finance/v1/sales-reports/detailed'],
      OZON:['/v1/finance/accrual/by-day','/v1/finance/accrual/types'],
      YM:['/v2/reports/united-orders/generate','/v2/reports/info/{report}','/v2/reports/united-netting/generate',
        '/v2/reports/united-marketplace-services/generate']
    };
    for (const [market,paths] of Object.entries(requirements)) {
      process.stdout.write('Финансовые маршруты '+worker+' '+market+': '+
        (paths.every(path=>code.includes(path)) ? 'есть' : 'неполный набор')+'\n');
    }
    const wbStatus = await current.files.get(wbStatusModule)?.text() || '';
    const operationRoutes = {
      WB:['wb-orders','wb-sales',...wbStockOperations],
      OZON:['ozon-roles','ozon-fbo','ozon-fbs','ozon-stock','ozon-accrual-postings','ozon-balance','ozon-returns'],
      YM:['ym-campaigns','ym-orders','ym-stock','ym-picked-returns']
    };
    for (const [market,ops] of Object.entries(operationRoutes)) {
      const missing = ops.filter(name=>{
        const route = new RegExp(`['"]${name}['"]\\s*:`);
        return !route.test(code) && !(wbStockOperations.includes(name) &&
          code.includes("operation.startsWith('wb-stock-')") && route.test(wbStatus));
      });
      process.stdout.write('Операции '+market+' через общий Worker: '+(missing.length ? 'отсутствуют '+missing.join(', ') : 'есть')+'\n');
    }
    process.stdout.write('Статусы WB через общий Worker: '+(code.includes('return wbStatusWorker.fetch(') &&
      wbStatus?.includes('/api/marketplace/v3/fbs/orders/archive') ? 'есть' : 'неполный набор')+'\n');
    return;
  }
  const current = await readWorker(request);
  const digest = await fingerprint(current);
  const main = current.files.get(current.entrypoint);
  const transform = {ozon:addOzonRoutes,yandex:addYandexFinanceRoutes,wb:addWbFinanceRoute,'wb-status':addWbStatusRoutes}[mode];
  const {source,added} = transform(await main.text());
  const statusModule = mode==='wb-status' ? await readFile(new URL('../'+wbStatusModule,import.meta.url),'utf8') : null;
  for (const code of [source,statusModule].filter(Boolean)) {
    const check = spawnSync(process.execPath,['--input-type=module','--check'],{input:code,stdio:['pipe','ignore','ignore']});
    if (check.status!==0) throw new Error('Синтаксис подготовленного JavaScript не прошёл проверку.');
  }
  if (statusModule && await current.files.get(wbStatusModule)?.text()!==statusModule) {
    if (!added.length) added.push('модуль статусов WB');
    current.files.set(wbStatusModule,new Blob([statusModule],{type:'application/javascript+module'}));
  }
  const summary = async (lines) => {
    const body = lines.join('\n')+'\n';
    process.stdout.write(body);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY,body);
  };
  if (!added.length) {
    await summary(['Требуемые маршруты уже опубликованы в '+worker+'.']);
    return;
  }
  if (process.env.APPLY!=='true') {
    await summary(['Проверка '+worker+' пройдена. К добавлению: '+added.join(', ')+'.','Отпечаток Worker: '+digest]);
    return;
  }
  if (digest!==process.env.EXPECTED_SHA256) throw new Error('Содержимое Worker изменилось. Нужен новый проверочный запуск.');
  const upload = new FormData();
  upload.set('metadata',new Blob([JSON.stringify({main_module:current.entrypoint})],{type:'application/json'}));
  current.files.set(current.entrypoint,new Blob([source],{type:'application/javascript+module'}));
  for (const [name,file] of current.files) upload.set(name,file,name);
  const result = await request('/content',{method:'PUT',body:upload});
  if ((await result.json()).success!==true) throw new Error('Cloudflare не подтвердил публикацию.');
  const published = await readWorker(request);
  if (published.entrypoint!==current.entrypoint || published.files.size!==current.files.size) {
    throw new Error('Количество модулей после публикации отличается.');
  }
  for (const [name,file] of current.files) {
    const deployed = published.files.get(name);
    if (!deployed || !Buffer.from(await file.arrayBuffer()).equals(Buffer.from(await deployed.arrayBuffer()))) {
      throw new Error('Содержимое одного из модулей после публикации отличается.');
    }
  }
  await summary(['Опубликованы и проверены маршруты '+worker+': '+added.join(', ')+'.']);
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  update().catch(error => {
    process.stderr.write(error.message+'\n');
    process.exitCode = 1;
  });
}
