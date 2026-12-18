import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMarketplaceBuyoutLoader} from '../marketplace-api.mjs';
import {historyFunnelInputs,planBuyoutHistory,summarizeMarketplaceBuyoutArchive} from '../marketplace-buyout-history.mjs';
import {marketplaceOrderCoverage,yandexOrderSourceVersion} from '../marketplace-months.mjs';
import {accountKey,funnel,marketplaceOrgResolver} from '../marketplace-operations.mjs';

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

test('archive summary only uses fully selected months and keeps aggregate buyouts separate from net sales',()=>{
  const january = {from:'2026-01-01',through:'2026-01-31',allSchemesOnly:true,
    rows:[{scheme:'',ordered:300,sold:112,orderedRub:90000,soldRub:38000}]};
  const february = {from:'2026-02-01',through:'2026-02-28',allSchemesOnly:true,rows:[{scheme:'',ordered:80,sold:30}]};
  const archives = {[accountKey(wb)]:{...wb,months:{'2026-01':january,'2026-02':february}}};
  const read = (selection,connections=[wb])=>summarizeMarketplaceBuyoutArchive(archives,
    {...scope,market:'WB',...selection},'2026-03-15',{connections});
  assert.deepEqual(read({}),{orderedUnits:{value:300,partial:false},boughtUnits:{value:112,partial:false},
    basis:'archived-order-month',orderedBuyerRub:{value:90000,partial:false},orderedBuyerSources:['WB'],
    periods:['2026-01'],sources:['WB'],coverage:{total:1,ordered:1,bought:1,orderedBuyer:1}});
  assert.equal(read({from:'2026-01-01',through:'2026-01-01'}),null);
  assert.equal(read({from:'2026-01-02',through:'2026-01-31'}),null);
  assert.equal(read({scheme:'FBO'}),null);
  assert.deepEqual(read({month:'ALL',from:'2026-01-16',through:'2026-03-05'}),{
    orderedUnits:{value:80,partial:true},boughtUnits:{value:30,partial:true},
    basis:'archived-order-month',orderedBuyerRub:{value:null,partial:true},orderedBuyerSources:[],
    periods:['2026-02'],sources:['WB'],coverage:{total:3,ordered:1,bought:1,orderedBuyer:0}});
  assert.deepEqual(read({month:'ALL',from:'2026-01-01',through:'2026-02-28'}).boughtUnits,{value:142,partial:false});
});

test('the archive pools comparable WB and Yandex order amounts without Ozon posting prices',()=>{
  const dates = {from:'2026-01-01',through:'2026-01-31'};
  const sources = [
    [wb,{allSchemesOnly:true,rows:[{ordered:10,sold:4,orderedRub:0.1,soldRub:0.03}]}],
    [yandex,{sourceVersion:yandexOrderSourceVersion,rows:[{scheme:'FBY',placed:20,ordered:20,sold:10,placedRub:'0,2',orderedRub:8}]}],
    [ozon,{rows:[{scheme:'FBO',placed:50,ordered:50,sold:12,placedRub:400,orderedRub:390}]}]
  ];
  const archives = Object.fromEntries(sources.map(([account,entry])=>
    [accountKey(account),{...account,months:{'2026-01':{...dates,...entry}}}]));
  const read = delta=>summarizeMarketplaceBuyoutArchive(archives,{...scope,...delta},'2026-12-17',
    {connections:sources.map(([account])=>account)});
  const all = read({});
  assert.deepEqual(all.orderedUnits,{value:80,partial:false});
  assert.deepEqual(all.orderedBuyerRub,{value:0.3,partial:true});
  assert.deepEqual(all.orderedBuyerSources,['WB','YM']);
  assert.deepEqual(all.coverage,{total:3,ordered:3,bought:2,orderedBuyer:2});
  assert.deepEqual(read({market:'WB'}).orderedBuyerRub,{value:0.1,partial:false});
  assert.deepEqual(read({market:'YM',scheme:'FBO'}).orderedBuyerRub,{value:0.2,partial:false});
  assert.deepEqual(read({market:'OZON'}).orderedBuyerRub,{value:null,partial:true});
  assert.equal(read({market:'WB',scheme:'FBO'}),null);
  assert.equal(read({from:'2026-01-10',through:'2026-01-31'}),null);
});

test('archive buyer amounts use the placed cohort and preserve honest partial sums and zero',()=>{
  const dates = {from:'2026-01-01',through:'2026-01-31'};
  const read = rows=>summarizeMarketplaceBuyoutArchive({[accountKey(yandex)]:{...yandex,
    months:{'2026-01':{...dates,sourceVersion:yandexOrderSourceVersion,rows}}}},
    {...scope,market:'YM'},'2026-12-17',{connections:[yandex]});
  const row = {scheme:'FBO',ordered:10,sold:4};
  assert.deepEqual(read([{...row,orderedRub:120}]).orderedBuyerRub,{value:120,partial:false});
  assert.deepEqual(read([{...row,placed:12,orderedRub:120}]).orderedBuyerRub,{value:null,partial:true});
  assert.deepEqual(read([{...row,placed:12,placedRub:null,available:{placedRub:125}}]).orderedBuyerRub,{value:125,partial:true});
  assert.deepEqual(read([{...row,placed:12,placedRub:0}]).orderedBuyerRub,{value:0,partial:false});
  assert.deepEqual(read([{...row,placed:12,available:{placedRub:0}}]).orderedBuyerRub,{value:null,partial:true});
  assert.deepEqual(read([{...row,orderedRub:-10}]).orderedBuyerRub,{value:null,partial:true});
  assert.deepEqual(read([]).orderedBuyerRub,{value:0,partial:false});
});

test('archive subtotals filter by marketplace, legal entity, exact shop and known fulfilment scheme',()=>{
  const dates = {from:'2026-01-01',through:'2026-01-31'};
  const ozon2 = {...ozon,store:'5678'};
  const archives = {
    [accountKey(wb)]:{...wb,months:{'2026-01':{...dates,allSchemesOnly:true,rows:[{ordered:12,sold:5}]}}},
    [accountKey(ozon)]:{...ozon,months:{'2026-01':{...dates,fulfillment:true,
      rows:[{scheme:'FBO',ordered:10,sold:4,refused:3,returned:1},{scheme:'FBS',ordered:20,sold:8,refused:5,returned:0}]}}},
    [accountKey(ozon2)]:{...ozon2,months:{'2026-01':{...dates,fulfillment:true,
      rows:[{scheme:'FBS',ordered:13,sold:6,refused:7,returned:0}]}}},
    [accountKey(yandex)]:{...yandex,months:{'2026-01':{...dates,sourceVersion:yandexOrderSourceVersion,
      rows:[{scheme:'FBY',ordered:100,sold:75}]}}}
  };
  const connections = [wb,ozon,ozon2,yandex];
  const read = selection=>summarizeMarketplaceBuyoutArchive(archives,{...scope,...selection},'2026-03-15',{connections});
  assert.deepEqual(read({}).orderedUnits,{value:155,partial:false});
  assert.deepEqual(read({org:'a'}).boughtUnits,{value:23,partial:false});
  assert.deepEqual(read({market:'Озон',scheme:'FBS'}).orderedUnits,{value:33,partial:false});
  assert.deepEqual(read({org:'b',market:'Яндекс Маркет',scheme:'FBO'}).boughtUnits,{value:75,partial:false});
  assert.deepEqual(read({shop:accountKey(ozon),scheme:'FBO'}).orderedUnits,{value:10,partial:false});
  assert.deepEqual(read({scheme:'FBO'}).orderedUnits,{value:110,partial:true});
  assert.equal(read({org:'b',shop:accountKey(ozon)}),null);
});

test('archive summary prefers canonical coverage without adding duplicate or incomplete months',()=>{
  const org = marketplaceOrgResolver([{id:'a',name:'ООО «Скос»'}]);
  const dates = {from:'2026-01-01',through:'2026-01-31'};
  const archive = (rows,extra={})=>({...ozon,months:{'2026-01':{...dates,rows,fulfillment:true,...extra}}});
  const rows = [{scheme:'FBO',ordered:10,sold:4,refused:3,returned:1}];
  const legacy = {...ozon,org:'ООО Скос',market:'Ozon'};
  const old = {...archive([{scheme:'FBO',ordered:12,sold:7}]),...legacy};
  const key = accountKey(ozon), oldKey = accountKey(legacy);
  const read = (archives,extra={})=>summarizeMarketplaceBuyoutArchive(archives,{...scope,org:'ООО «Скос»',market:'OZON'},
    '2026-03-15',{connections:[ozon],resolveOrg:org,...extra});
  assert.deepEqual(read({[oldKey]:old,[key]:archive(rows)}).orderedUnits,{value:10,partial:false});
  assert.deepEqual(read({[key]:archive(rows),[oldKey]:old}).orderedUnits,{value:10,partial:false});
  assert.deepEqual(read({[oldKey]:old}).orderedUnits,{value:12,partial:false});
  assert.equal(read({[oldKey]:old,anotherLegacyRecord:old}),null);
  assert.equal(read({[oldKey]:old,[key]:archive(rows,{partial:true})}),null);
  assert.equal(read({[key]:archive(rows,{from:'2026-01-03'})}),null);
  assert.equal(read({[key]:archive([...rows,{...rows[0],scheme:'FBY'}])}),null);
  assert.deepEqual(read({[key]:archive(rows)},{connections:undefined}).boughtUnits,{value:4,partial:true});
  const missing = {...ozon,store:'missing'};
  assert.deepEqual(read({[key]:archive(rows)},{connections:[ozon,missing]}).boughtUnits,{value:4,partial:true});
  assert.deepEqual(read({[key]:archive([])}).orderedUnits,{value:0,partial:false});
  assert.deepEqual(read({[key]:archive([])},{connections:[ozon,missing]}).orderedUnits,{value:null,partial:true});
  const incompleteCohort = read({[key]:archive([{scheme:'FBO',placed:10,ordered:8,sold:4}])});
  assert.deepEqual(incompleteCohort.orderedUnits,{value:10,partial:false});
  assert.deepEqual(incompleteCohort.boughtUnits,{value:null,partial:true});
  const deliveredOnly = read({[key]:archive(rows,{fulfillment:false})});
  assert.deepEqual(deliveredOnly.orderedUnits,{value:10,partial:false});
  assert.deepEqual(deliveredOnly.boughtUnits,{value:null,partial:true});
  const unmatchedOutcomes = read({[key]:archive([{...rows[0],refused:null}])});
  assert.deepEqual(unmatchedOutcomes.boughtUnits,{value:null,partial:true});
});
