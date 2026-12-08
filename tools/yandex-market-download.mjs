import { mkdir, rmdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { stdin, stderr } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const origin = 'https://api.partner.market.yandex.ru';
const maxFileBytes = 64 * 1024 * 1024;
const waitLimit = 5 * 60 * 1000;

async function readKey() {
  const key = process.env.YANDEX_MARKET_API_KEY?.trim();
  if (key) return key;
  if (!stdin.isTTY) throw new Error('В этой среде задайте секрет YANDEX_MARKET_API_KEY.');
  const silent = new Writable({ write(_chunk, _encoding, callback) { callback(); } });
  const prompt = createInterface({ input: stdin, output: silent, terminal: true, historySize: 0 });
  try {
    stderr.write('Api-Key Яндекс Маркета (ввод скрыт): ');
    const answer = (await prompt.question('')).trim();
    if (!answer) throw new Error('Введите токен Яндекс Маркета.');
    return answer;
  } finally {
    prompt.close();
    stderr.write('\n');
  }
}

async function apiRequest(fetcher, key, path, body) {
  const headers = {'Api-Key':key, 'Accept':'application/json'};
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetcher(origin + path, {
    headers, method:body ? 'POST' : 'GET', body:body ? JSON.stringify(body) : undefined,
    redirect:'error', signal:AbortSignal.timeout(30_000)
  });
  if (response.status === 401 || response.status === 403) {
    throw new Error('Маркет отклонил запрос. Проверьте срок токена, доступ к финансовым отчётам и выбранный кабинет.');
  }
  if (response.status === 429) throw new Error('Достигнут лимит запросов Маркета. Повторите позже.');
  if (!response.ok) throw new Error(`Маркет вернул HTTP ${response.status}. Проверьте кабинет, магазин и период.`);
  const payload = await response.json();
  if (payload.status === 'ERROR') throw new Error('Маркет вернул ошибку при выполнении запроса.');
  return payload;
}

export async function listCampaigns(key, fetcher = fetch) {
  const campaigns = [];
  const seen = new Set();
  let page = '';
  do {
    const query = new URLSearchParams({limit:'100'});
    if (page) query.set('pageToken', page);
    const payload = await apiRequest(fetcher, key, '/v2/campaigns?' + query);
    if (!Array.isArray(payload.campaigns)) throw new Error('Маркет вернул неизвестный формат списка магазинов.');
    campaigns.push(...payload.campaigns.map(campaign => ({
      businessId:campaign.business?.id, campaignId:campaign.id, name:campaign.domain, model:campaign.placementType
    })));
    page = payload.paging?.nextPageToken;
    if (page && seen.has(page)) throw new Error('Маркет повторил страницу списка магазинов.');
    if (page) seen.add(page);
  } while (page);
  return campaigns;
}

const positiveId = value => /^\d+$/.test(value ?? '') && Number.isSafeInteger(Number(value)) && Number(value) > 0;

function reportRequests({period, businessId, campaignId, contract}) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(period ?? '') || !positiveId(businessId) || !positiveId(campaignId)) {
    throw new Error('Укажите --period ГГГГ-ММ, --business-id и --campaign-id из команды --list.');
  }
  const [year, month] = period.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const store = Number(campaignId);
  return [
    {name:`ЯМ-заказы-${period}.xlsx`, path:'united-orders/generate?format=FILE&language=RU',
      body:{businessId:Number(businessId),campaignIds:[store],dateFrom:period+'-01',dateTo:period+'-'+lastDay}},
    {name:`ЯМ-реализация-${period}.xlsx`, path:'goods-realization/generate?format=FILE',
      body:{campaignId:store,year,month,...(contract ? {placementContracts:[contract]} : {})}},
    {name:`ЯМ-закрывающие-${period}.zip`, path:'closure-documents/generate',
      body:{campaignId:store,monthOfYear:{year,month},contractTypes:['INCOME']}}
  ];
}

async function reportFile(fetcher, key, report, sleep) {
  const start = await apiRequest(fetcher, key, '/v2/reports/' + report.path, report.body);
  const id = start.result?.reportId;
  if (typeof id !== 'string' || !id) throw new Error('Маркет не вернул идентификатор отчёта.');
  const deadline = Date.now() + waitLimit;
  while (Date.now() < deadline) {
    const {result} = await apiRequest(fetcher, key, '/v2/reports/info/' + encodeURIComponent(id));
    if (result?.subStatus === 'NO_DATA') return null;
    if (result?.status === 'DONE') {
      const url = URL.canParse(result.file) ? new URL(result.file) : null;
      if (url?.protocol !== 'https:' || url.username || url.password) throw new Error('Маркет вернул недопустимую ссылку на файл.');
      // Download URLs are signed separately. The API key is only for the official API host.
      const response = await fetcher(url, {signal:AbortSignal.timeout(120_000)});
      if (!response.ok || !response.body) throw new Error(`Не удалось скачать отчёт (HTTP ${response.status}).`);
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size > maxFileBytes) throw new Error('Размер файла превышает 64 МиБ.');
        chunks.push(chunk);
      }
      const file = Buffer.concat(chunks);
      if (file.length < 4 || file.readUInt32LE(0) !== 0x04034b50) {
        throw new Error('Вместо XLSX или ZIP Маркет вернул другой формат.');
      }
      return file;
    }
    if (result?.status !== 'PENDING' && result?.status !== 'PROCESSING') {
      throw new Error(result?.subStatus === 'TOO_LARGE' ? 'Маркет отклонил слишком большой отчёт.' : 'Маркет не сформировал отчёт.');
    }
    await sleep(4000);
  }
  throw new Error('Маркет формирует отчёт дольше пяти минут. Проверьте готовый отчёт в кабинете.');
}

export async function downloadReports(key, options, {fetcher = fetch, sleep = delay} = {}) {
  const reports = reportRequests(options);
  const target = resolve(options.output || `ЯМ-${options.campaignId}-${options.period}`);
  const output = [], missing = [];
  await mkdir(target, {mode:0o700}).catch(error => {
    if (error.code === 'EEXIST') throw new Error('Папка уже существует. Укажите другую папку через --output.');
    throw error;
  });
  try {
    for (const report of reports) {
      let file;
      try { file = await reportFile(fetcher, key, report, sleep); }
      catch (error) { throw new Error(report.name + ' — ' + error.message); }
      if (file) {
        await writeFile(join(target, report.name), file, {mode:0o600,flag:'wx'});
        output.push(report.name);
      } else {
        missing.push(report.name);
      }
    }
    if (!output.length) await rmdir(target);
    return {target,output,missing};
  } catch (error) {
    await Promise.allSettled(output.map(name => unlink(join(target,name))));
    await rmdir(target).catch(() => {});
    throw error;
  }
}

async function main() {
  const {values} = parseArgs({options:{
    help:{type:'boolean',short:'h'},list:{type:'boolean'},period:{type:'string'},
    'business-id':{type:'string'},'campaign-id':{type:'string'},contract:{type:'string'},output:{type:'string'}
  }});
  if (values.help || (!values.list && !values.period)) {
    console.log('Список магазинов: node tools/yandex-market-download.mjs --list');
    console.log('Скачать отчёты: node tools/yandex-market-download.mjs --period 2026-11 --business-id 123 --campaign-id 456');
    console.log('Дополнительно: --contract 12345/26 для отчёта по реализации, --output папка.');
    return;
  }
  const options = {period:values.period,businessId:values['business-id'],campaignId:values['campaign-id'],
    contract:values.contract,output:values.output};
  if (!values.list) reportRequests(options);
  const key = await readKey();
  if (values.list) {
    console.table(await listCampaigns(key));
    return;
  }
  const result = await downloadReports(key, options);
  if (result.output.length) console.log('Скачано в папку',result.target,'\n'+result.output.join('\n'));
  if (result.missing.length) console.log('Маркет сообщил об отсутствии данных:',result.missing.join(', '));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
