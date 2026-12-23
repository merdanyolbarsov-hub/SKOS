import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildDirectorData} from '../summary-director.mjs';
const day='2026-12-01', shop='3382282';
const stages=Object.fromEntries(['assembly','dispatch','transit','pickup','delivered','cancelled','other'].map((k,i)=>[k,{qty:[1,2,3,4,5,5,0][i]}]));
const record={date:day,shop,closed:true,values:{orders:15,orderedUnits:20,orderedSellerRub:2000,orderedBuyerRub:1000,rev:400,ret:50,sQty:8,rQty:1,com:-5,log:25,adv:10,storage:2,penalties:0,other:3,payoutAdjustments:100,pay:415},orderFlow:{stages,netBuyout:{qty:4,sellerRub:400},moneyReturn:{qty:1}}};
test('director uses signed fees and payout adjustments, not buyer-order totals',()=>{
  const m=buildDirectorData([record],[day],shop);
  assert.equal(m.totals.realization,350);
  assert.equal(m.totals.fees,35);
  assert.equal(m.totals.payDiff,0);
  assert.equal(m.totals.receivedPayout,null);
  assert.equal(m.cohort.rate,20);
  assert.equal(m.cohort.open,10);
  assert.equal(m.totals.netUnits,7);
  assert.equal(m.complete,true);
});
test('unknown values and missing dates remain unknown, no false reconciliation',()=>{
  const r={...record,values:{...record.values,adv:undefined}};
  const m=buildDirectorData([r],[day,'2026-12-02'],'ALL');
  assert.equal(m.coverage,1);assert.equal(m.expected,6);assert.equal(m.complete,false);
  assert.equal(m.totals.fees,null);
  assert.equal(m.totals.payDiff,null);
  assert.equal(m.daily[1].realization,null);
  assert.equal(m.byShop[1].pay,null);
});
test('broken cohort is rejected, rather than comparing finance postings to orders',()=>{
  const m=buildDirectorData([{...record,values:{...record.values,orderedUnits:21}}],[day],shop);
  assert.equal(m.cohort,null);
});
test('board labels amounts by source and distinguishes accrual, actual bank and cohort',async()=>{
  const {renderDirectorBoard}=await import('../summary-director.mjs');
  const host={hidden:true,innerHTML:'',querySelector:()=>null};
  const m=buildDirectorData([record],[day],shop);
  renderDirectorBoard(host,m,{costIncomplete:true,chargeIncomplete:true,fieldPartial:{netProfit:true}});
  assert.equal(host.hidden,false);
  assert.match(host.innerHTML,/Сверка начислений: разница 0 ₽/);
  assert.match(host.innerHTML,/Фактически поступило в банк<\/span><b>—/);
  assert.match(host.innerHTML,/20,0%/);
  assert.match(host.innerHTML,/Чистая прибыль пока не подтверждена/);
  assert.match(host.innerHTML,/Реклама по начислениям/);
});
