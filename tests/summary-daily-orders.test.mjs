import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyOrderMonths,dailyOrderRows} from '../summary-daily-orders.mjs';

test('daily pages respect one-day date range and calendar filters without showing future days',()=>{
  const today='2026-12-22';
  assert.deepEqual(dailyOrderMonths({year:'ALL',month:'ALL',from:'2026-12-01',through:'2026-12-01'},today),
    [{key:'2026-12',from:'2026-12-01',through:'2026-12-01'}]);
  assert.deepEqual(dailyOrderMonths({year:'2026',month:'11'},today),
    [{key:'2026-11',from:'2026-11-01',through:'2026-11-30'}]);
  assert.equal(dailyOrderMonths({year:'2026',month:'ALL'},today).at(-1).through,today);
  assert.deepEqual(dailyOrderMonths({year:'2027',month:'12'},today),[]);
  assert.equal(dailyOrderMonths({year:'ALL',month:'12'},today).every(row=>row.key.endsWith('-12')),true);
});

test('rows pass organization, platform, scheme and day predicates and retain certified zero vs missing',()=>{
  const scope={org:'o7',market:'OZON',scheme:'FBS',year:'2026',month:'12'};
  const days={from:'2026-12-01',through:'2026-12-03'};
  let req;
  const rows=dailyOrderRows(scope,days,input=>{
    req=input;
    return {partitions:{
      '2026-12-01':{totals:{orders:{value:0,partial:false}}},
      '2026-12-02':{totals:{orders:{value:2,partial:true}}}
    }};
  });
  assert.deepEqual([req.org,req.market,req.scheme,req.from,req.through],['o7','OZON','FBS','2026-12-01','2026-12-03']);
  assert.deepEqual(req.partitions.map(p=>[p.from,p.through]),
    [['2026-12-01','2026-12-01'],['2026-12-02','2026-12-02'],['2026-12-03','2026-12-03']]);
  assert.deepEqual(rows.map(row=>[row.source,row.facts.orders?.value]),[['API',0],['API',2],['—',undefined]]);
  assert.equal(rows[1].facts.orders.partial,true);
});

test('DOT totals supersede the same day rather than being added and never infer missing stages',()=>{
  const window={from:'2026-12-01',through:'2026-12-01'};
  const source=()=>({partitions:{'2026-12-01':{totals:{orders:{value:8},cancelledBeforeDispatch:{value:3}}}}});
  const rows=dailyOrderRows({market:'OZON'},window,source,
    ()=>({actualOrders:{count:{value:5}},reportedNetUnits:2,reportedNetUnitsPartial:true}));
  assert.equal(rows[0].source,'DOT');
  assert.equal(rows[0].facts.orders.value,5);
  assert.equal(rows[0].facts.cancelledBeforeDispatch,undefined);
  assert.equal(rows[0].facts.netUnits.partial,true);
});
