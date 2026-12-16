import test from 'node:test';
import assert from 'node:assert/strict';
import {buildExecutiveOrderFunnel,buildSummaryReconciliation,compareReconciliationAmounts,summarizeReconciliationReports}
  from '../summary-reconciliation-data.mjs';
import {renderExecutiveOrderFunnel} from '../summary-reconciliation.mjs';

const amount = (value,partial = false)=>({value,partial});

test('revenue threshold uses report turnover and applies only above one percent',()=>{
  assert.deepEqual(compareReconciliationAmounts(amount(101),amount(100)),{delta:1,deltaPercent:1,status:'ok'});
  assert.equal(compareReconciliationAmounts(amount(101.01),amount(100)).status,'warning');
  assert.equal(compareReconciliationAmounts(amount(99),amount(100,true)).status,'partial');
  assert.equal(compareReconciliationAmounts(amount(0),amount(null)).status,'missing');
  assert.deepEqual(compareReconciliationAmounts(amount(100),amount(0)),{delta:100,deltaPercent:null,status:'warning'});
});

test('finance reports exclude overlapping all-scheme and single-scheme documents within the same cabinet',()=>{
  const key = {period:'2026-01',org:'A',market:'OZON'};
  const subtotal = summarizeReconciliationReports([
    {...key,shop:'1',scheme:'ALL',realization:120},
    {...key,shop:'1',scheme:'FBO',realization:45},
    {...key,shop:'2',scheme:'FBO',realization:10},
    {...key,org:'B',legacyRevenue:80}
  ],{available:true});
  assert.equal(subtotal.value,10);
  assert.equal(subtotal.ambiguous,2);
  assert.equal(subtotal.partial,true);
  assert.equal(summarizeReconciliationReports([],{empty:true}).value,0);
});

test('panel keeps first order prices, estimated revenue and payout availability distinct',()=>{
  const orders = {totals:{orderedUnits:amount(40),orders:amount(12),netUnits:amount(20),inProgressUnits:amount(5),recentOpenUnits:amount(4),
    cancelledBeforeDispatch:amount(5),notRedeemed:amount(7),returnedAfterBuyout:amount(3),netBuyerRub:amount(109,true),
    recentOpenBuyerRub:amount(19,true),inProgressBuyerRub:amount(27),
    orderedSellerRub:amount(200),orderedBuyerRub:amount(185),marketplaceDiscountRub:amount(15)},
    coverage:{comparisonPartial:true},honestBuyoutRate:amount(66.67)};
  const panel = buildSummaryReconciliation({orders,finance:[{market:'OZON',realization:100}],
    payout:{totals:{netBuyout:10000,expected:7000,paid:5000},notes:['Выплаты по датам перечисления.']},scope:{market:'OZON'}});
  const [funnel,prices,revenue,payout] = panel.sections;
  assert.equal(funnel.layout,'stairs');
  assert.equal(funnel.rows[0].secondary.value,12);
  assert.equal(funnel.rows[0].amount,185);
  assert.equal(funnel.rows[2].amount,27);
  assert.equal(funnel.rows[3].share,10);
  assert.equal(funnel.rows[3].amount,19);
  assert.equal(funnel.rows[3].amountPartial,true);
  assert.equal(funnel.rows[7].share,50);
  assert.equal(funnel.rows.at(-1).actual,66.67);
  assert.equal(prices.rows[1].actual,-15);
  assert.equal(prices.rows[3].actual,109);
  assert.equal(revenue.layout,'comparison');
  assert.equal(revenue.note,undefined);
  assert.equal(revenue.rows[0].actualPartial,true);
  assert.equal(revenue.rows[0].deltaPartial,true);
  assert.equal(revenue.rows[0].delta,9);
  assert.equal(payout.rows.at(-1).actual,70);
  assert.equal(payout.rows.at(-1).reference,50);
  assert.equal(payout.rows.at(-1).delta,undefined);
});

test('the executive funnel groups losses without counting returned goods in net purchases',()=>{
  const orders = {totals:{
    orderedUnits:amount(100),orderedBuyerRub:amount(200.15),netUnits:amount(61),netBuyerRub:amount(135.05,true),
    inProgressUnits:amount(12),inProgressBuyerRub:amount(15),cancelledBeforeDispatch:amount(5),
    notRedeemed:amount(16),returnedAfterBuyout:amount(6),cancelledBeforeDispatchBuyerRub:amount(11.01),
    notRedeemedBuyerRub:amount(33.09),returnedAfterBuyoutBuyerRub:amount(6)
  },honestBuyoutRate:amount(61/83*100)};
  const section = buildExecutiveOrderFunnel({orders,finance:[
    {period:'2026-11',market:'OZON',org:'A',scheme:'FBO',realization:120.05}
  ],coverage:{missing:1}});
  assert.deepEqual(section.rows.map(row=>row.label),['Заказано','Выкуплено','В пути / Ожидает','Отмены и возвраты']);
  assert.deepEqual(section.rows.map(row=>row.qty.value),[100,61,12,27]);
  assert.deepEqual(section.rows.map(row=>row.share),[100,61,12,27]);
  assert.deepEqual(section.rows.at(-1).money,amount(50.1));
  assert.deepEqual(section.report,amount(120.05,true));
  assert.deepEqual(section.api,amount(135.05,true));
  assert.deepEqual(section.rate,orders.honestBuyoutRate);
  assert.equal(section.donut.total,100);
  assert.deepEqual(section.donut.parts.map(({id,share})=>[id,share]),[['redeemed',61],['open',12],['cancelled',27]]);
  assert.equal(section.donut.unresolved,0);
  const container = {classList:{add:()=>{}}};
  renderExecutiveOrderFunnel(container,section);
  assert.equal((container.innerHTML.match(/data-stage=/g) || []).length,4);
  assert.match(container.innerHTML,/conic-gradient\(var\(--order-bought\) 0% 61%,var\(--order-open\) 61% 73%,var\(--order-lost\) 73% 100%\)/);
  assert.match(container.innerHTML,/role="img" aria-label="Заказано 100/);
  assert.match(container.innerHTML,/Честный выкуп/);
  assert.match(container.innerHTML,/Реализация по закрытым финотчётам/);
  assert.doesNotMatch(container.innerHTML,/данные отсутствуют|Разница|Предварительное расхождение/);
});

test('the executive funnel preserves partial loss subtotals and confirmed zeros',()=>{
  const section = buildExecutiveOrderFunnel({orders:{totals:{orderedUnits:amount(10),netUnits:amount(0),
    netBuyerRub:amount(0),inProgressUnits:amount(null),cancelledBeforeDispatch:amount(2),
    returnedAfterBuyoutBuyerRub:amount(0)}},finance:[],coverage:{empty:true}});
  assert.deepEqual(section.rows[1].qty,amount(0));
  assert.equal(section.rows[1].share,0);
  assert.deepEqual(section.rows[2].qty,amount(null));
  assert.deepEqual(section.rows[3].qty,amount(2,true));
  assert.deepEqual(section.rows[3].money,amount(null,true));
  assert.equal(section.rows[3].share,20);
  assert.equal(section.rows[3].sharePartial,true);
  assert.deepEqual(section.report,amount(0));
  assert.deepEqual(section.api,amount(0));
  assert.equal(section.rate.value,null);
  assert.deepEqual(section.donut,{total:10,
    parts:[{id:'cancelled',label:'Отмены и возвраты',value:2,share:20,partial:true}],unresolved:8,partial:true});
});

test('the executive donut uses observed quantities for partial cohorts and suppresses contradicted totals',()=>{
  const totals = {orderedUnits:amount(10),netUnits:amount(6),inProgressUnits:amount(1),
    cancelledBeforeDispatch:amount(1),notRedeemed:amount(null),returnedAfterBuyout:amount(0)};
  const funnel = totals=>buildExecutiveOrderFunnel({orders:{totals}});
  const section = funnel(totals);
  assert.deepEqual(section.donut.parts.map(({id,share,partial})=>[id,share,partial]),
    [['redeemed',60,false],['open',10,false],['cancelled',10,true]]);
  assert.equal(section.donut.unresolved,2);
  const container = {classList:{add:()=>{}}};
  renderExecutiveOrderFunnel(container,section);
  assert.match(container.innerHTML,/var\(--order-unresolved\) 80% 100%/);
  assert.match(container.innerHTML,/Статус не подтверждён <strong>20/);
  const observed = funnel({...totals,orderedUnits:amount(10,true)});
  assert.deepEqual(observed.rows.map(row=>[row.share,row.sharePartial]),[[100,true],[60,true],[10,true],[10,true]]);
  assert.equal(observed.donut.unresolved,2);
  assert.equal(observed.donut.parts.every(part=>part.partial),true);
  renderExecutiveOrderFunnel(container,observed);
  assert.match(container.innerHTML,/Заказано · 100%<sup/);
  assert.match(container.innerHTML,/60\s%<sup/);
  assert.equal(funnel({...totals,orderedUnits:amount(0)}).donut,null);
  const inconsistent = funnel({...totals,netUnits:amount(10)});
  assert.equal(inconsistent.donut,null);
  assert.deepEqual(inconsistent.rows.map(row=>row.share),[100,null,null,null]);
});
