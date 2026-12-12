import assert from 'node:assert/strict';
import {test} from 'node:test';
import {makeRequester,testMarketplaceConnection} from '../marketplace-api.mjs';

const common = {proxy:'https://common.example/',relayKey:'common-key'};
const yandex = {proxy:'https://yandex.example/',relayKey:'yandex-key'};
const config = {...common,workers:{YM:yandex}};
const account = {market:'YM',business:'12',store:'42',token:'account-token'};
const unsupported = {error:'Неизвестная операция Яндекс Маркета или пустой ключ.'};

function requester(answer,settings = config) {
  const calls = [];
  let time = 0;
  const request = makeRequester(settings,{
    fetcher:async (proxy,options)=>{
      const call = {proxy,key:options.headers['X-SKOS-Relay-Key'],...JSON.parse(options.body)};
      calls.push(call);
      return answer(call);
    },
    wait:async ms=>{time += ms;},now:()=>time,retries:0
  });
  return {request,calls};
}

test('Yandex report generation and status use the configured common Worker when the dedicated version lacks them',async ()=>{
  const {request,calls} = requester(({proxy,operation})=>{
    if (proxy===yandex.proxy && operation!=='ym-orders') return Response.json(unsupported,{status:400});
    return Response.json({status:'OK'});
  });
  const body = {businessId:12,campaignIds:[42],dateFrom:'2026-11-01',dateTo:'2026-11-30'};
  await request(account,'ym-finance-orders',{format:'FILE'},body);
  await request(account,'ym-report-info',{reportId:'report-42'});
  await request(account,'ym-finance-orders',{format:'FILE'},body);
  await request(account,'ym-orders');
  assert.deepEqual(calls.map(({proxy})=>proxy),[yandex.proxy,common.proxy,yandex.proxy,common.proxy,common.proxy,yandex.proxy]);
  assert.deepEqual(calls.map(({key})=>key),[yandex.relayKey,common.relayKey,yandex.relayKey,common.relayKey,common.relayKey,yandex.relayKey]);
  assert.equal(calls[1].token,account.token);
  assert.deepEqual(calls[1].body,body);
  assert.equal(calls[3].params.reportId,'report-42');
});

test('marketplace errors and Worker authorization errors stay on the original route',async ()=>{
  for (const [status,error] of [[400,'Площадка отклонила запрос.'],[400,'Некорректный ID магазина.'],[401,'Проверьте ключ Worker.']]) {
    const {request,calls} = requester(()=>Response.json({error},{status}));
    await assert.rejects(request(account,'ym-finance-orders'),{status});
    assert.equal(calls.length,1);
    assert.equal(calls[0].proxy,yandex.proxy);
  }
});

test('an unconfigured or identical shared destination is never contacted as a fallback',async ()=>{
  for (const settings of [{workers:{YM:yandex}},{...config,proxy:'https://yandex.example'}]) {
    const {request,calls} = requester(()=>Response.json(unsupported,{status:400}),settings);
    await assert.rejects(request(account,'ym-finance-orders'),{status:400});
    assert.equal(calls.length,1);
  }
});

test('WB access diagnostics test all four data categories and keep individual errors visible',async ()=>{
  const requests = [];
  let time = 0;
  const result = await testMarketplaceConnection(common,{market:'WB',token:'test'},'2026-12-12',{
    now:()=>time,wait:async ms=>{time+=ms;},
    fetcher:async (_,options)=>{
      const {operation} = JSON.parse(options.body);
      requests.push(operation);
      if (operation==='wb-orders') return Response.json([]);
      if (operation==='wb-finance') return Response.json({error:'Площадка отклонила запрос.'},{status:403});
      if (operation==='wb-order-feed') return Response.json({data:{orders:[]}});
      return Response.json({orders:[],next:0});
    }
  });
  assert.deepEqual(requests,['wb-orders','wb-finance','wb-order-feed','wb-fbs-orders']);
  assert.match(result,/Статистика — доступ подтверждён/);
  assert.match(result,/Финансы — wb-finance: HTTP 403/);
  assert.match(result,/Аналитика — доступ подтверждён/);
  assert.match(result,/Маркетплейс — доступ подтверждён/);
});
