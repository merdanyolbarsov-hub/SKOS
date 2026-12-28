import test from 'node:test';
import assert from 'node:assert/strict';
import {parseArticle} from '../abc-ozon.mjs';
import {calculateOrders,abcRank,closed,outstanding,rate,leaders,calendarFinance} from '../abc-leaders.mjs';
const d='2026-12-01',r={from:d,through:d,shop:'ALL',market:'ALL'};
const snap=(shop,kind,rows,through=d,stale=false)=>({shop,kind,rows,from:d,through,asOf:'2026-12-02T00:05:00Z',stale});
const row=(kind,q,c,sku='1',art='SKOS-FK черный L')=>[d,kind,sku,art,'костюм',q,c,'',''];
const wb=(kind,q,c,sku='1')=>[d,kind,sku,'костюм','SKOS-FK черный',q,c,'','L / 48 | -'];
test('all three marketplace statuses are mutually exclusive; Ozon net buyout and refund subgroups not counted twice',()=>{
 const data=calculateOrders([
 snap('3382282','orders',[row('delivered',4,40000),row('cancelled',2,20000),row('transit',4,40000),row('buyout',2,20000),row('refund',1,10000)]),
 snap('250037737','wbOrders',[wb('purchased',5,50000),wb('returned',1,10000),wb('refused',2,20000),wb('active',2,20000)]),
 snap('82853934','ymOrders',[row('purchased',4,40000,'0'),row('returnedReceived',1,10000,'0'),row('refusedTransit',3,30000,'0'),row('cancelled',1,10000,'0'),row('pickup',1,10000,'0')])
 ],r,parseArticle);
 assert.equal(data.total.ordered,30);assert.equal(data.total.bought,11);assert.equal(data.total.refused,8);assert.equal(data.total.returned,3);
 assert.equal(closed(data.total),22);assert.equal(outstanding(data.total),8);assert.equal(rate(data.total),.5);
 assert.equal(data.total.buyoutValue,110000);assert.equal(data.total.ordersValue,300000);
 assert.equal(data.full,3);assert.equal(data.expected,9);assert.equal(data.models.length,1);
 assert.equal(data.items.length,3);assert.equal(data.items.find(x=>x.mp==='WB').size,'L');
});
test('coverage distinguishes unavailable, partial and stale; filters exclude other legal entities',()=>{
 const data=calculateOrders([snap('3382282','orders',[row('delivered',1,null)],d,true),snap('189791','orders',[row('delivered',2,200)])],{...r,shop:'3382282'},parseArticle);
 assert.equal(data.expected,3);assert.equal(data.full,0);assert.equal(data.available,1);assert.equal(data.total.orderPriceMissing,1);assert.equal(data.total.ordered,1);assert.equal(data.status[0].stale,true);
});
test('ABC thresholds use positive contribution only; null and loss remain distinct; rate requires resolved sample',()=>{
 const arr=[{key:'a',v:80},{key:'b',v:15},{key:'c',v:5},{key:'d',v:-20},{key:'e',v:null}];
 assert.deepEqual(abcRank(arr,x=>x.v).map(x=>x.cls),['A','B','C','−','—']);
 const ls=leaders([{key:'x',ordered:100,bought:20,refused:30,returned:0},{key:'y',ordered:3,bought:3,refused:0,returned:0}]);
 assert.deepEqual(ls.conversion.map(x=>x.key),['x']);assert.equal(ls.buy[0].key,'x');
 assert.equal(rate({ordered:2,bought:4,refused:0,returned:0}),null);
});
test('calendar contribution is from separate ledger date and unknown cost is not zero',()=>{
 const f=calendarFinance([snap('3382282','ozLedger',[[d,'sale','1','SKOS-FK черный L','костюм',2,50000,d,''],[d,'commission','1','SKOS-FK черный L','костюм',0,-10000,d,''],[d,'other','0','','',0,-200,d,'']])],{...r,shop:'3382282',market:'OZON'},()=>null,parseArticle);
 assert.equal(f.available,1);assert.equal(f.models[0].revenue,50000);assert.equal(f.models[0].accrued,40000);assert.equal(f.models[0].contribution,null);assert.equal(f.models[0].costMissing,2);
 const g=calendarFinance([snap('3382282','ozLedger',[[d,'sale','1','SKOS-FK черный L','костюм',2,50000,d,'']])],{...r,shop:'3382282',market:'OZON'},()=>({rub:100}),parseArticle);
 assert.equal(g.models[0].contribution,30000);
});
