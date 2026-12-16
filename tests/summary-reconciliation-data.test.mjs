import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSummaryReconciliation,compareReconciliationAmounts,summarizeReconciliationReports} from '../summary-reconciliation-data.mjs';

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
