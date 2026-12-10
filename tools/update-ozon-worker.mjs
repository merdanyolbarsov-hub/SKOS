import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {appendFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const ozon = 'https://api-seller.ozon.ru';
const routes = [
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
  const additions = routes.filter(([name,path]) => {
    const existing = [...source.matchAll(new RegExp(`${quoted(name)}\\s*:`,'g'))];
    if (!existing.length) return true;
    const expected = new RegExp(`${quoted(name)}\\s*:\\s*\\[\\s*${quoted(ozon)}\\s*,\\s*${quoted(path)}\\s*,\\s*${quoted('POST')}\\s*\\]`);
    if (existing.length!==1 || !expected.test(source)) {
      throw new Error(`Маршрут ${name} уже задан в другом формате.`);
    }
    return false;
  });
  if (!additions.length) return {source,added:[]};
  const anchors = [...source.matchAll(posting)];
  if (anchors.length!==1) throw new Error('Таблица маршрутов Ozon в опубликованном Worker не распознана.');
  const [line,indent] = anchors[0];
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const insert = additions.map(route => indent+routeCode(route)+',').join(newline);
  const start = anchors[0].index;
  return {
    source:source.slice(0,start)+insert+newline+line+source.slice(start+line.length),
    added:additions.map(([name])=>name)
  };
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
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!/^[a-f0-9]{32}$/i.test(account || '')) throw new Error('Укажите Cloudflare Account ID.');
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/skos-proxy`;
  const request = async (path,options) => {
    let result;
    try {
      result = await fetch(endpoint+path,{
        ...options,headers:{Authorization:`Bearer ${token}`},redirect:'error',signal:AbortSignal.timeout(30000)
      });
    } catch {
      throw new Error(`Запрос ${options?.method || 'GET'} ${path} к Cloudflare не выполнен.`);
    }
    if (!result.ok) throw new Error(`Cloudflare вернул HTTP ${result.status} для ${options?.method || 'GET'} ${path}.`);
    return result;
  };
  const current = await readWorker(request);
  const digest = await fingerprint(current);
  const main = current.files.get(current.entrypoint);
  const {source,added} = addOzonRoutes(await main.text());
  const check = spawnSync(process.execPath,['--input-type=module','--check'],{input:source,stdio:['pipe','ignore','ignore']});
  if (check.status!==0) throw new Error('Синтаксис подготовленного JavaScript не прошёл проверку.');
  const summary = async (lines) => {
    const body = lines.join('\n')+'\n';
    process.stdout.write(body);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY,body);
  };
  if (!added.length) {
    await summary(['Маршруты Ozon уже опубликованы в skos-proxy.']);
    return;
  }
  if (process.env.APPLY!=='true') {
    await summary(['Проверка skos-proxy пройдена. К добавлению: '+added.join(', ')+'.','Отпечаток Worker: '+digest]);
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
  await summary(['Опубликованы и проверены маршруты skos-proxy: '+added.join(', ')+'.']);
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  update().catch(error => {
    process.stderr.write(error.message+'\n');
    process.exitCode = 1;
  });
}
