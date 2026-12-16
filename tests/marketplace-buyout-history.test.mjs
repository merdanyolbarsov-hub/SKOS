import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMarketplaceBuyoutLoader} from '../marketplace-api.mjs';
import {historyFunnelInputs,planBuyoutHistory} from '../marketplace-buyout-history.mjs';
import {marketplaceOrderCoverage,yandexOrderSourceVersion} from '../marketplace-months.mjs';
import {accountKey,funnel} from '../marketplace-operations.mjs';

const wb = {org:'a',market:'WB',syncFrom:'2026-01'};
const ozon = {org:'a',market:'OZON',store:'1234',syncFrom:'2026-01'};
const yandex = {org:'b',market:'YM',store:'88',syncFrom:'2026-01',syncTo:'2026-02'};
const scope = {org:'ALL',market:'ALL',year:'2026',month:'01',scheme:'ALL'};

test('buyout plans missing months for all three marketplaces and skips covered months',()=>{
  const cached = {[accountKey(ozon)]:{
    syncedMonths:{'2026-01':{from:'2026-01-01',through:'2026-01-31'}},
    ozonReturnMonths:{'2026-01':{checked:'2026-03-15'}}
  }};
  const plan = planBuyoutHistory([wb,ozon,yandex],cached,{},'2026','2026-03-15');
  assert.deepEqual(plan.map(({account,month,through})=>[account.market,month,through]),[
    ['WB','2026-01','2026-01-31'],['YM','2026-01','2026-01-31'],['WB','2026-02','2026-02-28'],
    ['OZON','2026-02','2026-02-28'],['YM','2026-02','2026-02-28'],['WB','2026-03','2026-03-15'],['OZON','2026-03','2026-03-15']
  ]);
});

test('a selected Ozon period fills missing return data with cached postings',async ()=>{
  const orders = [
    {id:'delivered',scheme:'FBO',date:'2026-01-10',ordered:5,sold:5,orderedRub:500,soldRub:500},
    {id:'refused',scheme:'FBS',date:'2026-01-09',ordered:3,sold:0,orderedRub:300,soldRub:0}
  ];
  const key = accountKey(ozon);
  const cached = {[key]:{...ozon,orders,syncedMonths:{'2026-01':{from:'2026-01-01',through:'2026-01-31'}}}};
  const [task,...other] = planBuyoutHistory([ozon],cached,{},'2026','2026-03-15','01');
  assert.deepEqual(other,[]);
  assert.equal(task.cached,cached[key]);
  const load = createMarketplaceBuyoutLoader({},{
    fetcher:()=>assert.fail('Complete postings should be reused'),
    ozonHistoryReturns:async ({orders})=>orders.map(order=>({...order,ozonFunnel:{
      ordered:order.ordered,sold:order.sold,refused:order.sold ? 0 : 3,refunded:order.sold ? 2 : 0
    }}))
  });
  const archive = await load(task);
  assert.equal(archive.fulfillment,true);
  const result = historyFunnelInputs(cached,{[key]:{...ozon,months:{'2026-01':archive}}},
    {...scope,org:ozon.org,market:ozon.market},true);
  const {stages} = funnel(Object.values(result),scope);
  assert.deepEqual(stages.map(row=>row[1]),[8,5,3,2,3]);
  assert.deepEqual(stages.map(row=>row[2]),[800,500,300,200,300]);
});

test('a buyout archive fills an incomplete month once and respects cabinet and scheme filters',()=>{
  const key = accountKey(wb);
  const cached = {[key]:{...wb,orders:[{date:'2026-01-03',id:'old',scheme:'FBO',ordered:3,sold:2}]}};
  const archives = {[key]:{...wb,months:{'2026-01':{from:'2026-01-01',through:'2026-01-31',allSchemesOnly:true,
    rows:[{scheme:'',ordered:10,sold:4}]}}}};
  const merged = historyFunnelInputs(cached,archives,scope);
  assert.equal(funnel(Object.values(merged),scope).stages[1][3].value,0.4);
  assert.equal(cached[key].orders[0].ordered,3);
  assert.equal(historyFunnelInputs(cached,archives,{...scope,scheme:'FBO'}),null);
  assert.equal(historyFunnelInputs(cached,archives,{...scope,org:'b'}),null);
});

test('older Yandex archives remain visible as partial coverage and are eligible for reload',()=>{
  const key = accountKey(yandex);
  const dates = {from:'2026-01-01',through:'2026-01-31'};
  const entry = {...dates,fulfillment:true,rows:[{scheme:'FBO',ordered:8,sold:4}]};
  const archive = {[key]:{...yandex,months:{'2026-01':entry}}};
  const tasks = planBuyoutHistory([yandex],{},archive,'2026','2026-03-15','01');
  assert.equal(tasks.length,1);
  const inputs = historyFunnelInputs({},archive,scope);
  assert.equal(funnel(Object.values(inputs),scope).stages[1][3].value,0.5);
  assert.deepEqual(marketplaceOrderCoverage([yandex],inputs,scope,'2026-03-15'),{total:1,missing:1});
  entry.sourceVersion = yandexOrderSourceVersion;
  assert.deepEqual(planBuyoutHistory([yandex],{},archive,'2026','2026-03-15','01'),[]);
});

test('a refreshed Yandex archive can replace stale overlapping orders without double counting',()=>{
  const key = accountKey(yandex);
  const dates = {from:'2026-01-01',through:'2026-01-31'};
  const cached = {[key]:{...yandex,syncedMonths:{'2026-01':{...dates,sourceVersion:2}},
    orders:[{date:'2026-01-03',id:'old',scheme:'FBO',ordered:3,sold:null}]}};
  const entry = {...dates,fulfillment:true,partial:true,sourceVersion:yandexOrderSourceVersion,
    rows:[{scheme:'FBO',ordered:5,sold:2,placed:8}]};
  const archive = {[key]:{...yandex,months:{'2026-01':entry}}};
  const inputs = historyFunnelInputs(cached,archive,scope);
  assert.equal(inputs[key].orders.length,1);
  assert.equal(funnel(Object.values(inputs),scope).stages[1][3].value,0.4);
  assert.deepEqual(marketplaceOrderCoverage([yandex],inputs,scope,'2026-03-15'),{total:1,missing:1});
  entry.rows = [{scheme:'FBO',ordered:0,sold:null,placed:8}];
  assert.equal(historyFunnelInputs(cached,archive,scope),null);
});

test('archived WB data come from one seller report for the same order dates',async ()=>{
  const config = {proxy:'https://relay.example/',relayKey:'relay'};
  const fetcher = async (url,options)=>{
    const {operation,body} = JSON.parse(options.body);
    assert.equal(operation,'wb-buyout-history');
    assert.deepEqual(body,{selectedPeriod:{start:'2026-01-01',end:'2026-01-31'},limit:1000,offset:0});
    return Response.json({data:{products:[
      {product:{nmId:1},statistic:{selected:{orderCount:20,buyoutCount:6,orderSum:200,buyoutSum:60}}},
      {product:{nmId:2},statistic:{selected:{orderCount:10,buyoutCount:4,orderSum:100,buyoutSum:40}}}
    ]}});
  };
  const load = createMarketplaceBuyoutLoader(config,{fetcher});
  const archive = await load({account:{...wb,token:'token'},from:'2026-01-01',through:'2026-01-31'});
  assert.deepEqual(archive.rows,[{scheme:'',ordered:30,sold:10,orderedRub:300,soldRub:100}]);
});
