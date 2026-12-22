import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {summarizeSalesProcess,stages} from '../sales-process.mjs';
import schema from '../dot-marketplace-schema.js';
const f=(qty,sellerRub,buyerRub)=>({qty,sellerRub,buyerRub});
const row={mp:'OZON',org:'ООО «СКОС»',shop:'3382282',values:{orders:8,orderedUnits:10,orderedSellerRub:5000,orderedBuyerRub:2500,rev:400,ret:100,pay:350,sQty:4,rQty:1},
 orderFlow:{statusAsOf:'2026-12-22T00:00:00Z',financeAsOf:'2026-12-22T00:00:00Z',
  stages:Object.fromEntries(stages.map(([k])=>[k,k==='delivered'?f(4,2000,1000):k==='cancelled'?f(3,1500,750):k==='transit'?f(3,1500,750):f(0,0,0)])),
  netBuyout:f(3,1500,700),moneyReturn:f(1,500,200)}};
const row2={mp:'OZON',org:'MSKOS FASHION',shop:'189791',values:{orders:1,orderedUnits:2,orderedSellerRub:1200,orderedBuyerRub:600,rev:50,ret:0,pay:50,sQty:1,rQty:0}};
const snap={date:'2026-12-01',payload:{version:1,rows:[row,row2]}};
test('order flow normalizes with exact count and price conservation, no change to finance values',()=>{
 const norm=schema.normalize([row]);assert.deepEqual(norm.rows[0].orderFlow,row.orderFlow);
 assert.deepEqual(norm.rows[0].values,row.values);
 assert.deepEqual(schema.decode(schema.encode([row])),norm);
 const invalid=structuredClone(row);invalid.orderFlow.stages.transit.qty=4;
 assert.throws(()=>schema.normalize([invalid]),/сумма стадий/);
 const impossible=structuredClone(row);impossible.orderFlow.netBuyout.qty=10;assert.throws(()=>schema.normalize([impossible]),/превышают/);
});
test('missing scope is not zero or valid denominator; separate cohort and posting counts',()=>{
 const all=summarizeSalesProcess([snap],{from:'2026-12-01',through:'2026-12-02'});
 assert.equal(all.sums.orderedUnits,12);assert.equal(all.covered,10);
 assert.equal(all.coverage,2);assert.equal(all.flowCoverage,1);assert.equal(all.expected,6);
 assert.equal(all.netBuyout.qty,3);assert.equal(all.moneyReturn.qty,1);
 assert.equal(all.sums.sQty,5);assert.equal(all.sums.receivedPayout,null);
 assert.equal(all.daily[1].units,null);
 const single=summarizeSalesProcess([snap],{from:'2026-12-01',through:'2026-12-01',shop:'189791'});
 assert.equal(single.sums.orderedUnits,2);assert.equal(single.netBuyout,null);
 assert.equal(single.stageMap.delivered,null);
});
test('reject duplicate scope and long periods',()=>{
 assert.throws(()=>summarizeSalesProcess([snap,snap],{from:'2026-12-01',through:'2026-12-01'}),/Повтор/);
 assert.throws(()=>summarizeSalesProcess([],{from:'2020-01-01',through:'2026-12-01'}),/366/);
});
test('page entry exists in the sidebar and navigation list and first price card is ours',()=>{
 const index=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8'),app=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8'),period=fs.readFileSync(new URL('../summary-period.mjs',import.meta.url),'utf8');
 assert.match(index,/id="nav-sales-process"/);assert.match(index,/id="tab-sales-process"/);assert.match(app,/'sales-process':'renderSalesProcess'/);
 assert.match(period,/cards\.unshift\(summarySellerOrderCard\(finance,orders\)\)/);
});
