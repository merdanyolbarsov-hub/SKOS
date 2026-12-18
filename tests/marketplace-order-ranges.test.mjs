import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMarketplaceMonthLoader} from '../marketplace-api.mjs';
import {marketplaceOrderCoverage,wbAvailableFrom,yandexOrderSourceVersion} from '../marketplace-months.mjs';
import {accountKey,shiftDays} from '../marketplace-operations.mjs';

const today = '2026-12-17';
const start = shiftDays(today,-90);
const month = start.slice(0,7);
const coverage = (account,cache,from,through,scheme='ALL')=>marketplaceOrderCoverage([account],cache,
  {year:'ALL',month:'ALL',from,through,org:account.org,market:account.market,scheme},today);
const ordersLoader = (account,fetcher)=>createMarketplaceMonthLoader({proxy:'https://fixture.invalid',relayKey:'relay',accounts:[account]}, {
  ordersOnly:true,fetcher,retries:0,now:()=>Date.parse(today+'T12:00:00Z'),wait:async()=>{}
});

test('WB respects its own oldest API day and links retried sales without replacing older order dates',async()=>{
  const account = {market:'WB',org:'ORG',token:'fixture'};
  const key = accountKey(account), first = wbAvailableFrom(today), last = shiftDays(first,1);
  const line = {id:'order-1',sku:'100',date:'2026-09-04',ordered:1,scheme:'FBO',wbOps:[]};
  const calls = [];
  const load = ordersLoader(account,async (_,options)=>{
    const {operation,params} = JSON.parse(options.body);
    calls.push([operation,params.dateFrom,params.flag]);
    const date = params.dateFrom;
    const common = {date:date+'T08:00:00',barcode:'100',finishedPrice:90,warehouseType:'Склад WB'};
    if (operation==='wb-orders') return Response.json([{...common,srid:'new-'+date}]);
    assert.equal(operation,'wb-sales');
    return Response.json(date===first ? [{...common,srid:'order-1',saleID:'S-1'}] : []);
  });
  const prior = {[key]:{...account,orders:[line],syncedMonths:{[month]:{from:line.date,through:line.date}}}};
  const task = {account,month,from:first,through:last};
  const loaded = await load(prior,task,today);
  const repeated = await load(loaded,task,today);
  assert.equal(first,shiftDays(start,1));
  assert.deepEqual(calls.slice(0,4),[['wb-orders',first,1],['wb-sales',first,1],['wb-orders',last,1],['wb-sales',last,1]]);
  assert.equal(repeated[key].orders.length,3);
  assert.equal(repeated[key].orders[0].date,line.date);
  assert.equal(repeated[key].orders[0].wbOps.length,1);
  assert.equal(prior[key].orders[0].wbOps.length,0);
  assert.deepEqual(coverage(account,repeated,start,last),{total:1,missing:1});
  assert.deepEqual(coverage(account,repeated,first,last),{total:1,missing:0});
});

test('Ozon paging and overlapping scheme retries keep clipped coverage and deduplicate existing postings',async()=>{
  const account = {market:'OZON',org:'ORG',store:'22',client:'22',token:'fixture'};
  const key = accountKey(account), through = shiftDays(start,2), adjacent = shiftDays(through,1);
  const old = {id:'old',sku:'1',scheme:'FBO',date:'2026-09-05',ordered:1};
  let denied = 'ozon-fbo';
  const calls = [];
  const load = ordersLoader(account,async (_,options)=>{
    const {operation,body} = JSON.parse(options.body);
    calls.push([operation,body.filter.since.slice(0,10),body.filter.to.slice(0,10),body.cursor]);
    if (operation===denied) return Response.json({error:'Площадка отклонила запрос.'},{status:403});
    const date = body.filter.since.slice(0,10);
    const posting = {posting_number:operation+'-'+date,order_id:1,in_process_at:date+'T11:00:00Z',status:'delivered',
      products:[{sku:1,quantity:2,price:'100'}]};
    return Response.json({postings:[posting],has_next:!body.cursor,...(!body.cursor && {cursor:'page2'})});
  });
  const task = {account,month,from:start,through};
  const cached = {[key]:{...account,orders:[old],syncedMonths:{[month]:{from:'2026-09-01',through:'2026-09-10'}}}};
  const partial = await load(cached,task,today);
  assert.deepEqual([partial[key].lastOrderRequest.from,partial[key].lastOrderRequest.through],[start,through]);
  assert.equal(partial[key].lastOrderRequest.postingPartial,true);
  assert.equal(partial[key].orders.length,2);
  assert.ok(calls.some(([,first,last,cursor])=>first===start && last===through && cursor==='page2'));
  assert.deepEqual(coverage(account,partial,start,through,'FBS'),{total:1,missing:0});
  assert.deepEqual(coverage(account,partial,start,through,'FBO'),{total:1,missing:1});

  denied = '';
  const narrow = await load(partial,{...task,from:adjacent,through:adjacent},today);
  assert.deepEqual(coverage(account,narrow,start,adjacent,'FBS'),{total:1,missing:0});
  assert.deepEqual(coverage(account,narrow,start,adjacent),{total:1,missing:1});
  assert.deepEqual(coverage(account,narrow,adjacent,adjacent),{total:1,missing:0});
  assert.deepEqual(coverage(account,narrow,'2026-09-11',shiftDays(start,-1)),{total:1,missing:1});
  denied = 'ozon-fbs';
  const complete = await load(narrow,task,today);
  assert.deepEqual(coverage(account,complete,start,adjacent),{total:1,missing:0});
  assert.deepEqual(complete[key].orders[0],old);
  assert.equal(complete[key].orders.length,5);
});

test('Yandex pages a clipped range without promoting older unverified dates or requesting open-ended pickups',async()=>{
  const account = {market:'YM',org:'ORG',store:'12',business:'21',token:'fixture'};
  const key = accountKey(account), current = today.slice(0,7), from = '2026-12-15', through = '2026-12-16';
  const old = {id:'old',sku:'sku',date:'2026-12-01',ordered:3,scheme:'FBS'};
  const calls = [];
  const load = ordersLoader(account,async (_,options)=>{
    const {operation,params,body} = JSON.parse(options.body);
    calls.push([operation,params.pageToken]);
    if (operation==='ym-campaigns') return Response.json({campaigns:[{id:12,business:{id:21},placementType:'FBS'}]});
    assert.equal(operation,'ym-orders');
    assert.deepEqual(body.dates,{creationDateFrom:from,creationDateTo:shiftDays(through,1)});
    const order = (id,date)=>({orderId:id,campaignId:12,creationDate:date,programType:'FBS',status:'CANCELLED',
      items:[{id:1,offerId:'sku',count:2,itemStatuses:[{status:'REJECTED',count:2}]}]});
    return Response.json(params.pageToken ? {orders:[order(2,through),order(3,today)]} :
      {orders:[order(1,from)],paging:{nextPageToken:'second'}});
  });
  const prior = {[key]:{...account,orders:[old],syncedMonths:{[current]:{from:'2026-12-01',through:today,
    sourceVersion:yandexOrderSourceVersion-1}},fbsReturnBuffer:[{qty:1}],returnCoverage:true}};
  const loaded = await load(prior,{account,month:current,from,through},today);
  assert.deepEqual(calls,[['ym-campaigns',undefined],['ym-orders',undefined],['ym-orders','second']]);
  assert.deepEqual(loaded[key].orders.map(row=>[row.date,row.id]),[[old.date,'old'],[from,'1'],[through,'2']]);
  assert.equal(loaded[key].lastOrderRequest.sourceVersion,yandexOrderSourceVersion);
  assert.equal(loaded[key].returnCoverage,true);
  assert.deepEqual(coverage(account,loaded,from,through),{total:1,missing:0});
  assert.deepEqual(coverage(account,loaded,old.date,through),{total:1,missing:1});
});
