import assert from 'node:assert/strict';
import {test} from 'node:test';
import {downloadYandexFinanceFile,readWbFinanceMonth,readYandexFinanceStatus,readYandexReportIdentity,readYandexReportOrderStores,requestYandexFinanceMonth}
  from '../marketplace-finance-sources.mjs';
import {readOzonAccrualMonth} from '../marketplace-ozon-finance.mjs';
import {createMarketplaceMonthLoader} from '../marketplace-api.mjs';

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

test('Yandex order scoping uses saved confirmed orders and queries unresolved IDs within historical windows',async ()=>{
  const account = client('YM'), calls = [];
  const known = await readYandexReportOrderStores(config,account,'2026-11','2026-12-11',['201','202','203','204'],
    [{id:'201'},{id:'208'}],relay(({operation,params,body})=>{
      calls.push(body);
      assert.equal(operation,'ym-orders');
      assert.equal(params.limit,50);
      assert.ok(!body.orderIds.includes(201));
      if (!body.dates) return {orders:[{orderId:202,campaignId:999}]};
      if (body.dates.creationDateFrom==='2026-11-01') return {orders:[{orderId:203,campaignId:12}]};
      return {orders:[]};
    }));
  assert.deepEqual([...known],[['201','12'],['202','999'],['203','12']]);
  assert.deepEqual(calls.map(call=>call.orderIds),[[202,203,204],[203,204],[204],[204],[204]]);
  assert.equal(calls[2].dates.creationDateFrom,'2026-10-01');
  assert.equal(calls[2].dates.creationDateTo,'2026-10-31');
  assert.equal(calls[3].dates.creationDateFrom,'2026-10-31');
  assert.equal(calls[3].dates.creationDateTo,'2026-11-01');
  assert.equal(calls[4].dates.updateDateFrom,'2026-11-01T00:00:00Z');
});

test('Yandex order lookup continues after a rejected default search and uses the actual order date',async ()=>{
  let clock = 0;
  const known = await readYandexReportOrderStores(config,client('YM'),month,'2026-12-11',['777'],[],{
    now:()=>clock,wait:async ms=>{clock+=ms;},retries:0,
    fetcher:async (_,options)=>{
      const {body} = JSON.parse(options.body);
      if (!body.dates) return Response.json({}, {status:400});
      assert.deepEqual(body.dates,{creationDateFrom:'2026-10-31',creationDateTo:'2026-11-01'});
      return Response.json({orders:[{orderId:777,campaignId:12}]});
    }
  },new Map([['777',new Set(['2026-10-31'])]]));
  assert.deepEqual([...known],[['777','12']]);
});

test('Yandex order sync includes the last day of each API window and of the month',async ()=>{
  const account = client('YM');
  const load = createMarketplaceMonthLoader({...config,accounts:[account]},relay(({operation,body})=>{
    if (operation==='ym-campaigns') return {campaigns:[{id:12,business:{id:21},placementType:'FBS'}]};
    const {creationDateFrom,creationDateTo} = body.dates;
    const dates = ['2026-11-07','2026-11-14','2026-11-30'];
    return {orders:dates.filter(date=>date>=creationDateFrom && date<creationDateTo).map(date=>({
      orderId:Number(date.slice(-2)),campaignId:12,creationDate:date,items:[{offerId:'sku',count:1}]
    }))};
  }));
  const result = await load({}, {account,month,from:month+'-01',through:month+'-30'}, '2026-12-11');
  assert.deepEqual(Object.values(result)[0].orders.map(row=>row.date),['2026-11-07','2026-11-14','2026-11-30']);
});

test('Yandex order scoping rejects unrelated or ambiguous API rows',async ()=>{
  await assert.rejects(readYandexReportOrderStores(config,client('YM'),'2026-11','2026-12-11',['5'],[],
    relay(()=>({orders:[{orderId:55,campaignId:12}]}))),/неоднозначную привязку/);
});

test('a rejected older Yandex order report identifies the potential tariff limit',async ()=>{
  const account = {...client('YM'),syncFrom:'2026-01'};
  const run = month=>requestYandexFinanceMonth(config,account,month,'2026-12-12',{
    fetcher:async()=>Response.json({error:'Площадка отклонила запрос.'},{status:400}),retries:0
  },{orders:true});
  await assert.rejects(run('2026-09'),/тарифе «Лайт».*90 дней/);
  await assert.rejects(run('2026-12'),error=>error.status===400 && !error.message.includes('90 дней'));
});

test('Yandex campaign identity is confirmed within its own business and across pages',async ()=>{
  const account = client('YM');
  const identity = await readYandexReportIdentity(config,account,relay(({operation,params})=>{
    assert.equal(operation,'ym-campaigns');
    if (!params.pageToken) return {campaigns:[{id:99,business:{id:9},domain:'Test'}],paging:{nextPageToken:'next'}};
    return {campaigns:[{id:account.store,business:{id:account.business},domain:'Test'}]};
  }));
  assert.deepEqual(identity,{business:account.business,name:'Test'});
  const ambiguous = await readYandexReportIdentity(config,account,relay(()=>({campaigns:[
    {id:account.store,business:{id:account.business},domain:'Test'},
    {id:99,business:{id:account.business},domain:'Test'}
  ]})));
  assert.equal(ambiguous,null);
});

test('Yandex seller diagnostics request payments for the whole business outside the current shop period',async ()=>{
  const account = {...client('YM'),syncFrom:'2026-07'};
  const job = await requestYandexFinanceMonth(config,account,'2026-05','2026-12-12',relay(({operation,body})=>{
    assert.equal(operation,'ym-netting');
    assert.deepEqual(body,{businessId:Number(account.business),dateFrom:'2026-05-01',dateTo:'2026-05-31'});
    return {status:'OK',result:{reportId:'may-sellers'}};
  }),{allStores:true});
  assert.equal(job.reportId,'may-sellers');
});
