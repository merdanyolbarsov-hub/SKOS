import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMarketplaceBuyoutLoader,createMarketplaceMonthLoader,testMarketplaceFinance} from '../marketplace-api.mjs';
import {yandexOrderSourceVersion} from '../marketplace-months.mjs';
import {accountKey,funnel} from '../marketplace-operations.mjs';

const account = {market:'YM',org:'org',store:'12',business:'21',token:'test',syncFrom:'2026-11'};
const config = {proxy:'https://relay.example',relayKey:'test',accounts:[account]};
const period = {account,month:'2026-11',from:'2026-11-01',through:'2026-11-01'};

function order(orderId,status,count,itemStatuses) {
  return {orderId,status,campaignId:12,programType:'FBY',creationDate:period.from,
    items:[{offerId:'sku',count,itemStatuses,prices:{payment:{value:100*count,currencyId:'RUB'}}}]};
}

function relay(orders) {
  let clock = 0;
  return {
    now:()=>clock,wait:async ms=>{clock += ms;},retries:0,
    fetcher:async (_,options)=>{
      const {operation} = JSON.parse(options.body);
      if (operation==='ym-campaigns') return Response.json({campaigns:[{id:12,business:{id:21},placementType:'FBY'}]});
      assert.equal(operation,'ym-orders');
      return Response.json({orders});
    }
  };
}

test('Yandex distinguishes final cancellations, partial purchases and pending items',async ()=>{
  const load = createMarketplaceMonthLoader(config,relay([
    order(1,'CANCELLED',2),
    order(2,'CANCELLED',3,[{status:'REJECTED',count:1}]),
    order(3,'CANCELLED',3,[{status:'RETURNED',count:1}]),
    order(4,'CANCELLED',3,[{status:'DELIVERED_TO_BUYER',count:1},{status:'RETURNED',count:1},{status:'CANCELLED',count:1}]),
    order(5,'DELIVERY',2,[{status:'SHIPPED',count:2}]),
    order(6,'CANCELLED',2,[{status:'UNKNOWN',count:2}]),
    order(7,'CANCELLED',2,[{status:'SHIPPED',count:2}]),
    order(8,'DELIVERED',3,[{status:'DELIVERED_TO_BUYER',count:1},{status:'CANCELLED',count:1}])
  ]));
  const result = await load({},period,'2026-12-11');
  const orders = result[accountKey(account)].orders;
  assert.deepEqual(orders.map(row=>[row.ordered,row.sold,row.soldRub,row.refused,row.returned]),[
    [2,0,0,null,0],
    [3,0,0,null,0],
    [3,null,null,null,null],
    [3,2,null,0,1],
    [2,null,null,null,null],
    [2,null,null,null,null],
    [2,0,0,null,0],
    [3,null,null,null,null]
  ]);
});

test('Yandex archived buyout includes cancellations in the denominator',async ()=>{
  const load = createMarketplaceBuyoutLoader(config,relay([
    order(1,'DELIVERED',1),
    order(2,'CANCELLED',3)
  ]));
  const archive = await load(period);
  assert.equal(archive.partial,false);
  assert.equal(archive.sourceVersion,yandexOrderSourceVersion);
  const orders = archive.rows.map(row=>({...row,date:period.from}));
  const {stages} = funnel([{...account,orders}],{org:'org',market:'YM',year:'2026',month:'11',scheme:'FBO'});
  assert.equal(stages[1][3].value,0.25);
  assert.equal(stages[1][4].value,0.25);
});

test('Yandex finance diagnostics check report scopes independently in the selected shop',async ()=>{
  const requested = [];
  const result = await testMarketplaceFinance(config,account,'2026-12','2026-12-11',{
    ...relay([]),fetcher:async (_,options)=>{
      const request = JSON.parse(options.body);
      requested.push(request.operation);
      assert.deepEqual(request.body,{businessId:21,campaignIds:[12],dateFrom:'2026-12-01',dateTo:'2026-12-11'});
      assert.equal(request.params.format,'FILE');
      return request.operation==='ym-finance-orders' ? new Response(null,{status:401}) :
        Response.json({status:'OK',result:{reportId:'report-test'}});
    }
  });
  assert.deepEqual(requested,['ym-finance-orders','ym-netting']);
  assert.match(result,/По заказам.*HTTP 401.*По платежам.*запрос принят/);
});
