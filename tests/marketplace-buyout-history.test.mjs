import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMarketplaceBuyoutLoader} from '../marketplace-api.mjs';
import {historyFunnelInputs,planBuyoutHistory} from '../marketplace-buyout-history.mjs';
import {accountKey,funnel} from '../marketplace-operations.mjs';

const wb = {org:'a',market:'WB',syncFrom:'2026-01'};
const ozon = {org:'a',market:'OZON',store:'1234',syncFrom:'2026-01'};
const yandex = {org:'b',market:'YM',store:'88',syncFrom:'2026-01',syncTo:'2026-02'};
const scope = {org:'ALL',market:'ALL',year:'2026',month:'01',scheme:'ALL'};

test('buyout plans missing months for all three marketplaces and skips covered months',()=>{
  const cached = {[accountKey(ozon)]:{syncedMonths:{'2026-01':{from:'2026-01-01',through:'2026-01-31'}}}};
  const plan = planBuyoutHistory([wb,ozon,yandex],cached,{},'2026','2026-03-15');
  assert.deepEqual(plan.map(({account,month,through})=>[account.market,month,through]),[
    ['WB','2026-01','2026-01-31'],['YM','2026-01','2026-01-31'],['WB','2026-02','2026-02-28'],
    ['OZON','2026-02','2026-02-28'],['YM','2026-02','2026-02-28'],['WB','2026-03','2026-03-15'],['OZON','2026-03','2026-03-15']
  ]);
});

test('a buyout archive fills a missing forecast period once and respects cabinet and scheme filters',()=>{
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
