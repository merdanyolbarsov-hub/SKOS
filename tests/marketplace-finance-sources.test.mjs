import assert from 'node:assert/strict';
import {test} from 'node:test';
import {downloadYandexFinanceFile,readWbFinanceMonth,readYandexFinanceStatus,requestYandexFinanceMonth}
  from '../marketplace-finance-sources.mjs';
import {readOzonAccrualMonth} from '../marketplace-ozon-finance.mjs';

const config = {proxy:'https://relay.example',relayKey:'test'};
const month = '2026-11';
const client = market => ({market,org:'org',store:'12',business:'21',client:'31',token:'test',syncFrom:month});
function relay(answer) {
  let clock = 0;
  return {fetcher:async (_,options)=>Response.json(answer(JSON.parse(options.body))),
    now:()=>clock,wait:async ms=>{clock += ms;},retries:0};
}

test('WB reads all pages and rejects a repeated cursor',async ()=>{
  const cursors = [];
  const result = await readWbFinanceMonth(config,client('WB'),month,'2026-11-03',relay(({body})=>{
    cursors.push(body.rrdId);
    assert.equal(body.dateTo,'2026-11-03');
    return body.rrdId<2 ? [{rrdId:body.rrdId+1}] : [];
  }));
  assert.deepEqual(cursors,[0,1,2]);
  assert.equal(result.rows.length,2);
  await assert.rejects(readWbFinanceMonth(config,client('WB'),month,'2026-11-03',relay(()=>[{rrdId:1}])),/курсор/);
});

test('Ozon returns complete accrual rows for each requested day',async ()=>{
  const result = await readOzonAccrualMonth(config,client('OZON'),month,'2026-11-02',relay(({body})=>{
    assert.equal(body.last_id,'');
    return {last_id:'0',accruals:[{date:body.date,accrual_id:body.date.slice(-2),total_amount:{amount:'1.25',currency:'RUB'}}]};
  }));
  assert.equal(result.rows.length,2);
  assert.equal(result.totals.net,250);
});

test('Yandex requests a report, reads its status and downloads without sending credentials',async ()=>{
  const account = client('YM');
  const report = await requestYandexFinanceMonth(config,account,month,'2026-12-11',relay(({operation,body})=>{
    assert.equal(operation,'ym-netting');
    assert.equal(body.dateTo,'2026-11-30');
    assert.deepEqual(body.campaignIds,[12]);
    return {status:'OK',result:{reportId:'report-1'}};
  }));
  const status = async result => readYandexFinanceStatus(config,account,report.reportId,relay(({operation,params})=>{
    assert.equal(operation,'ym-report-info');
    assert.equal(params.reportId,'report-1');
    return {status:'OK',result};
  }));
  assert.deepEqual(await status({status:'PENDING'}),{state:'pending'});
  assert.deepEqual(await status({subStatus:'NO_DATA'}),{state:'empty'});
  const ready = await status({status:'DONE',file:'https://files.example/finance.zip'});
  const bytes = Uint8Array.of(0x50,0x4b,3,4,0);
  assert.deepEqual(await downloadYandexFinanceFile(ready,{fetcher:async (url,options)=>{
    assert.equal(url.hostname,'files.example');
    assert.equal(options.credentials,'omit');
    assert.equal(options.headers,undefined);
    return new Response(bytes);
  }}),bytes);
});

test('both Workers restrict Yandex report status lookup to the official API and a valid report ID',async t=>{
  const requests = [];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    requests.push({url:String(url),method:options.method,key:options.headers.get?.('Api-Key') || options.headers['Api-Key']});
    return Response.json({status:'OK',result:{status:'PROCESSING'}});
  });
  for (const file of ['cloudflare-worker.js','cloudflare-ym-worker.js']) {
    const {default:worker} = await import('../'+file);
    const submit = reportId => worker.fetch(new Request('https://relay.example',{
      method:'POST',headers:{Origin:'https://merdanyolbarsov-hub.github.io','X-SKOS-Relay-Key':'relay'},
      body:JSON.stringify({operation:'ym-report-info',token:'yandex',params:{reportId}})
    }),{SKOS_RELAY_KEY:'relay'});
    assert.equal((await submit('report-1')).status,200);
    assert.equal((await submit('../reports')).status,400);
  }
  assert.deepEqual(requests,Array.from({length:2},()=>({
    url:'https://api.partner.market.yandex.ru/v2/reports/info/report-1',method:'GET',key:'yandex'
  })));
});
