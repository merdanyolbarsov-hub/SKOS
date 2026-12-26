import {test} from 'node:test';import assert from 'node:assert/strict';import {selectedRange,scopedAccounts,aggregateOPIU,fullClosedCalendarMonth,reviewSignature} from '../opiu-360.mjs';
const range={from:'2026-12-01',through:'2026-12-02'};
const account=scopedAccounts('3382282','OZON')[0];
const row=(date,kind,q,c,art='SKOS-FK')=>[date,kind,'123',art,'Model',q,c,date,'L'];
const snap={shop:account.id,kind:'ozLedger',from:range.from,through:range.through,asOf:'2026-12-03T00:00:00Z',rows:[row(range.from,'sale',2,200000),row(range.through,'return',1,-100000),row(range.from,'commission',0,-12000),row(range.from,'logistics',0,-8000),row(range.from,'adjustment',0,2000)]};
const cost=()=>({rub:300});const reserve={resolve:()=> 'FK',get:()=>5,rate:()=>80};
test('selected month clips to last closed Moscow day',()=>{assert.deepEqual(selectedRange('2026','12','2026-12-26'),{from:'2026-12-01',through:'2026-12-25'});assert.equal(selectedRange('2027','01','2026-12-26'),null)});
test('all three stores and marketplaces select nine different IDs',()=>{let a=scopedAccounts('ALL','ALL');assert.equal(a.length,9);assert.equal(new Set(a.map(x=>x.id)).size,9)});
test('ledger accounting reconciles sale, return, cost, deduction and adjustments once',()=>{let a=aggregateOPIU([snap],[account],range,cost,reserve,{company:15000,tax:5000,confirmed:true,adjustmentsConfirmed:true});
 assert.equal(a.rev,100000);assert.equal(a.cogs,30000);assert.equal(a.gross,70000);assert.equal(a.feeTotal,20000);assert.equal(a.adjust,2000);assert.equal(a.accrual,82000);assert.equal(a.contribution,52000);assert.equal(a.beforeTax,37000);assert.equal(a.net,32000);assert.equal(a.reserve,40000);assert.equal(a.afterReserve,-8000);});
test('missing prices and charges never become zero, nor result',()=>{let a=aggregateOPIU([snap],[account],range,()=>null,reserve,{});assert.equal(a.cogs,null);assert.equal(a.gross,null);assert.equal(a.net,null);assert.equal(a.afterReserve,null);assert.equal(a.company,null)});
test('partial day coverage retains known subtotal and blocks net & reserve total',()=>{let a=aggregateOPIU([{...snap,through:range.from,rows:snap.rows.filter(r=>r[0]===range.from)}],[account],range,cost,reserve,{company:0,tax:0,confirmed:true,adjustmentsConfirmed:true});assert.equal(a.full,false);assert.equal(a.rev,200000);assert.equal(a.confirmedDays,1);assert.equal(a.net,null);assert.equal(a.reserve,null)});
test('missing accounts do not invent zeros and unverified adjustments prevent final profit',()=>{let a=aggregateOPIU([snap],scopedAccounts('ALL','ALL'),range,cost,reserve,{company:0,tax:0,confirmed:true});assert.equal(a.total,9);assert.equal(a.available,1);assert.equal(a.rev,100000);assert.equal(a.net,null);assert.equal(a.wbUnconfirmed,true);assert.equal(a.unclassifiedAdjust,true)});

test('month-to-date never qualifies for final approval, even if every available day is loaded',()=>{
 assert.equal(fullClosedCalendarMonth({from:'2026-12-01',through:'2026-12-25'},'2026-12-26'),false);
 assert.equal(fullClosedCalendarMonth({from:'2026-12-01',through:'2026-12-31'},'2026-12-31'),false);
 assert.equal(fullClosedCalendarMonth({from:'2026-12-01',through:'2026-12-31'},'2027-01-01'),true);
 assert.equal(fullClosedCalendarMonth({from:'2026-12-02',through:'2026-12-31'},'2027-01-01'),false);
});
test('offsetting financial lines and changed source revision invalidate review even if total is equal',async()=>{
 const charges={company:15000,tax:5000};
 const a=aggregateOPIU([snap],[account],range,cost,reserve,charges);
 const b=aggregateOPIU([{...snap,rows:[...snap.rows,row(range.from,'advertising',0,-500),row(range.from,'adjustment',0,500)]}],[account],range,cost,reserve,charges);
 assert.equal(a.accrual,b.accrual);
 assert.notEqual(await reviewSignature(a,charges,range),await reviewSignature(b,charges,range));
 const c=aggregateOPIU([{...snap,asOf:'2026-12-04T00:00:00Z'}],[account],range,cost,reserve,charges);
 assert.notEqual(await reviewSignature(a,charges,range),await reviewSignature(c,charges,range));
 assert.notEqual(await reviewSignature(a,charges,range),await reviewSignature(a,{...charges,evidence:[[['x',5000]]]},range));
 assert.equal(await reviewSignature(a,charges,range),await reviewSignature(a,charges,range));
});
