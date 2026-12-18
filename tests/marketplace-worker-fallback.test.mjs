import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMarketplaceMonthLoader,makeRequester,testMarketplaceConnection} from '../marketplace-api.mjs';
import {marketplaceOrderCoverage,planMarketplaceMonths} from '../marketplace-months.mjs';
import {accountKey} from '../marketplace-operations.mjs';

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

test('access outcomes distinguish key rejections and successful operations per cabinet',async ()=>{
  const observations = [];
  let time = 0, reply = Response.json({error:'Площадка отклонила запрос.'},{status:401});
  const request = makeRequester(config,{
    fetcher:async ()=>reply,wait:async ms=>{time += ms;},now:()=>time,retries:0,
    onAccess:({store},operation,{proxy},error)=>observations.push([store,operation,proxy,error?.accessSource,error?.status])
  });
  await assert.rejects(request(account,'ym-campaigns'),{status:401,accessSource:'marketplace'});
  reply = Response.json({error:'Проверьте ключ Worker.'},{status:401});
  await assert.rejects(request({...account,store:'43'},'ym-campaigns'),{status:401,accessSource:'worker'});
  reply = Response.json({error:'Недоступный источник.'},{status:403});
  await assert.rejects(request(account,'ym-orders'),{status:403,accessSource:'origin'});
  reply = Response.json({campaigns:[]});
  await request(account,'ym-campaigns');
  reply = Response.json({error:'Площадка отклонила запрос.'},{status:500});
  await assert.rejects(request(account,'ym-orders'),{status:500});
  assert.deepEqual(observations,[
    ['42','ym-campaigns',yandex.proxy,'marketplace',401],
    ['43','ym-campaigns',yandex.proxy,'worker',401],
    ['42','ym-orders',yandex.proxy,'origin',403],
    ['42','ym-campaigns',yandex.proxy,undefined,undefined]
  ]);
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

const ozonAccount = {org:'seller',market:'OZON',token:'ozon-key',client:'124',store:'124',syncFrom:'2026-07'};
const denied = status=>Response.json({error:'Площадка отклонила запрос.'},{status});

test('Ozon verifies the key independently and checks both posting schemes without a future timestamp',async ()=>{
  const requests = [];
  let time = 0;
  const result = await testMarketplaceConnection(common,ozonAccount,'2026-12-12',{
    now:()=>time,wait:async ms=>{time+=ms;},
    fetcher:async (_,options)=>{
      const request = JSON.parse(options.body);
      requests.push(request);
      if (request.operation==='ozon-roles') return Response.json({roles:[]});
      if (request.operation==='ozon-fbo') return denied(400);
      return Response.json({result:{postings:[],has_next:false}});
    }
  });
  assert.deepEqual(requests.map(row=>row.operation),['ozon-roles','ozon-fbo','ozon-fbs']);
  assert.ok(requests.every(row=>row.client==='124'));
  for (const {body} of requests.slice(1)) {
    assert.equal(Object.hasOwn(body,'cursor'),false);
    assert.deepEqual(body.filter,{since:'2026-12-11T00:00:00Z',to:'2026-12-11T23:59:59Z'});
  }
  assert.match(result,/Ozon принял Client ID и API-ключ/);
  assert.match(result,/FBO — ozon-fbo: HTTP 400/);
  assert.match(result,/FBS — доступ подтверждён/);
});

test('Ozon confirms working posting operations even if the roles method rejects the request',async ()=>{
  for (const accessible of ['ozon-fbo','ozon-fbs','']) {
    const calls = [];
    let time = 0;
    const result = await testMarketplaceConnection(common,ozonAccount,'2026-12-12',{
      now:()=>time,wait:async ms=>{time+=ms;},
      fetcher:async (_,options)=>{
        const {operation} = JSON.parse(options.body);
        calls.push(operation);
        return operation===accessible ? Response.json({postings:[],has_next:false}) : denied(400);
      }
    });
    assert.deepEqual(calls,['ozon-roles','ozon-fbo','ozon-fbs']);
    if (accessible) {
      assert.match(result,/Ozon принял Client ID и API-ключ/);
      assert.match(result,new RegExp(accessible.slice(-3).toUpperCase()+' — доступ подтверждён'));
      assert.doesNotMatch(result,/ozon-roles/);
    } else {
      assert.match(result,/Доступ к Ozon не удалось подтвердить/);
      assert.match(result,/FBO — ozon-fbo: HTTP 400/);
      assert.match(result,/FBS — ozon-fbs: HTTP 400/);
      assert.match(result,/Роли API-ключа — ozon-roles: HTTP 400/);
    }
  }
});

test('an invalid Worker key stays an explicit authorization error in Ozon diagnostics',async ()=>{
  const calls = [];
  await assert.rejects(testMarketplaceConnection(common,ozonAccount,'2026-12-12',{
    fetcher:async (_,options)=>{
      calls.push(JSON.parse(options.body).operation);
      return Response.json({error:'Проверьте ключ Worker.'},{status:401});
    }
  }),/Worker отклонил свой ключ/);
  assert.deepEqual(calls,['ozon-roles']);
});

test('Ozon saves available FBS orders once, marks partial coverage and retries after the missing scheme returns',async ()=>{
  let time = Date.parse('2026-12-12T10:14:27.123Z'), fboDenied = true;
  const requests = [];
  const fetchMonth = createMarketplaceMonthLoader(common,{
    now:()=>time,wait:async ms=>{time+=ms;},
    fetcher:async (_,options)=>{
      const {operation,body} = JSON.parse(options.body);
      requests.push({operation,body});
      if (operation==='ozon-fbo' && fboDenied) return denied(400);
      if (operation==='ozon-stock') return denied(403);
      const postings = operation==='ozon-fbs' && !body.cursor ? [{posting_number:'posting',status:'delivered',
        created_at:'2026-07-01T04:00:00Z',products:[{sku:10,quantity:1,price:'150'}]}] : [];
      return Response.json({postings,has_next:postings.length>0,...(postings.length && {cursor:'page-2'})});
    }
  });
  const key = accountKey(ozonAccount), month = '2026-07', today = '2026-12-12';
  const task = {account:ozonAccount,month,from:month+'-01',through:month+'-31'};
  const loaded = await fetchMonth({},task,today);
  assert.equal(loaded[key].orders.length,1);
  assert.equal(loaded[key].syncedMonths[month].postingPartial,true);
  assert.equal(loaded[key].syncedMonths[month].empty,false);
  assert.ok(requests.some(row=>row.body.cursor==='page-2'));
  const scope = {org:'ALL',market:'OZON',year:'2026',month:'07'};
  assert.deepEqual(marketplaceOrderCoverage([ozonAccount],loaded,scope,today),{total:1,missing:1});
  assert.ok(!planMarketplaceMonths([ozonAccount],loaded,today).some(task=>task.month===month));
  assert.ok(planMarketplaceMonths([ozonAccount],loaded,'2026-12-13').some(task=>task.month===month));
  fboDenied = false;
  const recovered = await fetchMonth(loaded,task,'2026-12-13');
  assert.equal(recovered[key].orders.length,1);
  assert.deepEqual(marketplaceOrderCoverage([ozonAccount],recovered,scope,today),{total:1,missing:0});
  const cutoff = new Date(time).toISOString().replace(/\.\d+Z$/,'Z');
  const recent = await fetchMonth(recovered,{...task,month:'2026-12',from:today,through:today},today);
  const currentCalls = requests.filter(row=>row.body.filter?.since.startsWith(today));
  assert.ok(currentCalls.length>=2 && currentCalls.every(row=>row.body.filter.to===cutoff));
  assert.match(recent[key].syncedMonths['2026-12'].stockIssue,/ozon-stock: HTTP 403/);
});
