import {test} from 'node:test';
import assert from 'node:assert/strict';
import {computeLedger} from './finance-ledger.mjs';
import {taxEstimate} from './management-tax.mjs';
import {aggregateOPIU} from './opiu-360.mjs';
test('one unknown-cost position is excluded only from provisional margin, never from turnover',()=>{
 const a={id:'x',org:'x',kind:'ozLedger',mp:'OZON',name:'Store',platform:'Ozon'};
 const snap={shop:'x',kind:'ozLedger',from:'2026-12-01',through:'2026-12-01',asOf:'x',rows:[['2026-12-01','sale','1','known','known',1,50000,'','S'],['2026-12-01','commission','1','known','known',0,-5000,'','S'],['2026-12-01','sale','2','unknown','unknown',1,10000,'','S'],['2026-12-01','commission','2','unknown','unknown',0,-2000,'','S']]};
 const cost=x=>x.art==='known'?{rub:100}:null,range={from:snap.from,through:snap.through};
 const ledger=computeLedger([snap],[a],range,cost).accounts[0];
 assert.equal(ledger.revenue,60000);assert.equal(ledger.contribution,null);assert.equal(ledger.knownProjection.contribution,35000);assert.equal(ledger.knownProjection.excludedRevenue,10000);assert.equal(ledger.knownProjection.excludedAccrual,8000);
 assert.equal(taxEstimate(ledger.revenue,null,{turnover:8,profit:0}).total,4800);
 const p=aggregateOPIU([snap],[a],range,cost,null,{});
 assert.equal(p.contribution,null);assert.equal(p.projection.contribution,35000);assert.equal(p.net,null);
 const more=structuredClone(snap);more.rows.push(['2026-12-01','sale','3','also unknown','also unknown',1,10000,'','M']);
 assert.equal(aggregateOPIU([more],[a],range,cost,null,{}).projection,null);
});