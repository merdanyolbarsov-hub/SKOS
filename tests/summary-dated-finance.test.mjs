import assert from 'node:assert/strict';
import {test} from 'node:test';
import {summaryDatedFinancials} from '../summary-dated-finance.mjs';

const registry = {
  registry:true, totals:{period:'2026-12',netRevenue:18.54,grossSales:30.88,returns:12.34,
    cost:3.45,marketplaceExpenses:1.80,logistics:0.30,advertising:0.20,commission:1.30,
    expectedPayout:16.74,sold:2,returned:1},
  items:[
    {operationDate:'2026-12-17T23:30:00-08:00',rev:30.88,sQty:2,rQty:0,cogs:4.60,hasCost:true,
      fee:2.05,log:0.30,com:1.55,ads:0.20},
    {operationDate:'18.12.2026',rev:-12.34,sQty:0,rQty:1,cogs:-1.15,hasCost:true,
      fee:-0.25,log:0,com:-0.25,ads:0}
  ]
};

test('exact report slices preserve written days and signed kopecks',()=>{
  const report = summaryDatedFinancials([registry],{from:'2026-12-17',through:'2026-12-17'},{companyCosts:false});
  assert.equal(report.netRevenue,30.88);
  assert.equal(report.expectedPayout,28.83);
  assert.equal(report.netProfit,24.23);
  assert.equal(report.logistics,0.30);
  assert.equal(report.cost,4.60);
  assert.equal(report.reportedNetUnits,2);
  assert.equal(report.reportedGrossOrderRub,30.88);
  assert.equal(report.reportedGrossOrderUnits,2);
  assert.equal(report.reportedGrossOrderRubMatched,true);
  assert.equal(report.preferReportedSales,true);
  assert.equal(report.profitProvisional,false);
  const returned = summaryDatedFinancials([registry],{from:'2026-12-18',through:'2026-12-18'});
  assert.equal(returned.reportedNetUnits,-1);
  assert.equal(returned.reportedGrossOrderRub,0);
  assert.equal(returned.reportedGrossOrderUnits,0);
  assert.equal(returned.cost,-1.15);
  assert.equal(returned.expectedPayout,-12.09);
  assert.equal(returned.profitProvisional,true);
  const noOperations = summaryDatedFinancials([registry],{from:'2026-12-16',through:'2026-12-16'},{companyCosts:false});
  assert.equal(noOperations.cost,0);
  assert.equal(noOperations.netProfit,0);
});

test('undated values and unexplained discrepancies never fall on a selected day',()=>{
  const range = {from:'2026-12-17',through:'2026-12-17'};
  const withoutDetail = summaryDatedFinancials([{...registry,items:[]}],range);
  assert.equal(withoutDetail.available,false);
  assert.equal(withoutDetail.reportedGrossOrderRub,null);
  const live = summaryDatedFinancials([{...registry,registry:false}],range);
  assert.equal(live.grossSales,30.88);
  assert.equal(live.reportedGrossOrderRub,null);
  const undated = {...registry,items:[registry.items[0],{...registry.items[1],operationDate:''}]};
  const res = summaryDatedFinancials([undated],range);
  assert.equal(res.netRevenue,null);
  assert.equal(res.cost,null);
  assert.equal(res.netProfit,null);
  const unmatched = summaryDatedFinancials([{...registry,totals:{...registry.totals,expectedPayout:1000}}],range);
  assert.equal(unmatched.netRevenue,30.88);
  assert.equal(unmatched.expectedPayout,28.83);
  assert.equal(unmatched.fieldPartial.expectedPayout,true);
  assert.equal(unmatched.payoutAdjustments,null);
});

test('return reasons follow the dated return rather than the gross report period',()=>{
  const items = registry.items.map((item,index)=>({...item,returnReason:index===1 ? 'Повреждение' : 'Отменено'}));
  const selected = {...registry,items};
  assert.deepEqual(summaryDatedFinancials([selected],{from:'2026-12-17',through:'2026-12-17'}).returnReasons,[]);
  assert.deepEqual(summaryDatedFinancials([selected],{from:'2026-12-18',through:'2026-12-18'}).returnReasons,
    [{reason:'Повреждение',quantity:1,share:100}]);
});

test('a recorded cost or a known zero can remain visible with explicit partial coverage',()=>{
  const partial = {...registry,totals:{...registry.totals,cost:null,costIncomplete:true},partial:true};
  const res = summaryDatedFinancials([partial],{from:'2026-12-17',through:'2026-12-17'});
  assert.equal(res.cost,4.60);
  assert.equal(res.fieldPartial.cost,true);
  assert.equal(res.netProfit,24.23);
  assert.equal(res.fieldPartial.netProfit,true);
  assert.equal(res.reportedNetUnitsPartial,true);
});

test('booked taxes remain available inside an exact range even without dated sales',()=>{
  const range = {from:'2026-12-17',through:'2026-12-17'};
  const entry = {...registry,items:[]};
  const result = summaryDatedFinancials([entry],range,{charges:{tax:109,operatingExpenses:13}});
  assert.equal(result.available,true);
  assert.equal(result.tax,1.09);
  assert.equal(result.operatingExpenses,0.13);
  assert.equal(result.netProfit,null);
});

test('registry revenue remains authoritative and dated item quantities have their own coverage',()=>{
  const entry = {...registry,totals:{...registry.totals,sold:null,returned:null}};
  const result = summaryDatedFinancials([entry],{from:'2026-12-17',through:'2026-12-17'});
  assert.equal(result.reportedNetRevenue,30.88);
  assert.equal(result.reportedNetUnits,2);
  assert.equal(result.reportedNetUnitsPartial,true);
  assert.equal(result.reportedNetRevenueMatched,false);
  assert.equal(result.preferReportedSales,true);
});

test('dated operating profit excludes independently recorded settlement adjustments',()=>{
  const entry = {...registry,totals:{...registry.totals,expectedPayout:58},items:[
    {...registry.items[0],expectedPayout:70},{...registry.items[1],expectedPayout:-12}
  ]};
  const range = {from:'2026-12-17',through:'2026-12-17'};
  const result = summaryDatedFinancials([entry],range,{charges:{tax:109,operatingExpenses:13}});
  assert.equal(result.expectedPayout,70);
  assert.equal(result.afterMarketplace,28.83);
  assert.equal(result.marginalProfit,24.23);
  assert.equal(result.netProfit,23.01);
  assert.equal(result.profitProvisional,false);
  const unmatched = summaryDatedFinancials([{...entry,totals:{...entry.totals,expectedPayout:99}}],range,
    {charges:{tax:109,operatingExpenses:13}});
  assert.equal(unmatched.netProfit,23.01);
  assert.equal(unmatched.fieldPartial.expectedPayout,true);
  assert.equal(unmatched.profitProvisional,false);
});

test('an unresolved booked cost does not fall back to an unreconciled raw line',()=>{
  const entry = {...registry,totals:{...registry.totals,costIncomplete:true},items:registry.items.map((item,index)=>
    ({...item,bookedCostCents:index===0 ? null : -115}))};
  const result = summaryDatedFinancials([entry],{from:'2026-12-17',through:'2026-12-17'},{companyCosts:false});
  assert.equal(result.cost,null);
  assert.equal(result.netProfit,28.83);
  assert.equal(result.fieldPartial.netProfit,true);
});
