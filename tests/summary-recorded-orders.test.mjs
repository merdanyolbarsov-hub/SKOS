import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordedSummaryOrders,recordedSummaryGrossOrders,combineRecordedSummaryOrders,summaryActualOrders,combineSummaryActualOrders}
  from '../summary-recorded-orders.mjs';

test('recorded order totals use order fields and preserve known money and quantity independently',()=>{
  const covered = recordedSummaryOrders({ordersRub:'5 251,35',orderedUnits:'24',rev:4200,sQty:19});
  const onlySales = recordedSummaryOrders({rev:120,ret:0,sQty:3,rQty:0});
  const onlyUnits = recordedSummaryOrders({ordersQty:'8',orderAmount:null});
  assert.equal(covered.reportedOrderRub,5251.35);
  assert.equal(covered.reportedOrderUnits,24);
  assert.equal(covered.reportedOrderRubMatched,true);
  assert.equal(onlySales.reportedOrderRub,null);
  assert.equal(onlySales.reportedOrderUnits,null);
  const combined = combineRecordedSummaryOrders([covered,onlySales,onlyUnits]);
  assert.equal(combined.reportedOrderRub,5251.35);
  assert.equal(combined.reportedOrderUnits,32);
  assert.equal(combined.reportedOrderRubPartial,true);
  assert.equal(combined.reportedOrderRubMatched,false);
});

test('booked gross sales and gross units stay separate from actual orders',()=>{
  const first = {...recordedSummaryOrders({ordersRub:900}),...recordedSummaryGrossOrders({
    gross:525135,soldUnits:24,returnUnits:5,fieldPartial:{grossSales:true}
  })};
  const second = recordedSummaryGrossOrders({gross:10825,soldUnits:1});
  const result = combineRecordedSummaryOrders([first,second]);
  assert.equal(result.reportedOrderRub,900);
  assert.equal(result.reportedGrossOrderRub,5359.60);
  assert.equal(result.reportedGrossOrderUnits,25);
  assert.equal(result.reportedGrossOrderRubPartial,true);
  assert.equal(result.reportedGrossOrderRubMatched,true);
  const unrelatedQuantity = combineRecordedSummaryOrders([first,recordedSummaryGrossOrders({soldUnits:8})]);
  assert.equal(unrelatedQuantity.reportedGrossOrderRubMatched,false);
});

test('actual orders retain placed API prices and units even when the registry records larger gross sales',()=>{
  const api = {totals:{orderedBuyerRub:{value:125.19,partial:false},orderedUnits:{value:11,partial:false},
    cancelledBeforeDispatch:{value:2,partial:false}}};
  const financials = {...recordedSummaryOrders({ordersRub:91.17}),...recordedSummaryGrossOrders({gross:88100,soldUnits:81})};
  const actual = summaryActualOrders(api,financials);
  assert.deepEqual(actual.amount,{value:125.19,partial:false});
  assert.deepEqual(actual.units,{value:11,partial:false});
  assert.equal(actual.cancellationRate.value,200/11);
  const onlyFinancialGross = summaryActualOrders(null,recordedSummaryGrossOrders({gross:88100,soldUnits:81}));
  assert.equal(onlyFinancialGross.amount.value,null);
  assert.equal(onlyFinancialGross.units.value,null);
});

test('per-month placed sources prefer covered archives to partial prices and preserve other partial evidence',()=>{
  const partial = {totals:{orderedBuyerRub:{value:20.40,partial:true},orderedUnits:{value:2,partial:true}}};
  const archive = {orderedBuyerRub:{value:93.01,partial:false},orderedUnits:{value:13,partial:false}};
  const complete = summaryActualOrders(partial,null,archive);
  assert.equal(complete.source,'archive');
  const seller = summaryActualOrders({totals:{orderedSellerRub:{value:21.09,partial:false},orderedUnits:{value:4,partial:false}}});
  assert.equal(seller.priceBasis,'seller');
  assert.equal(seller.amount.partial,true);
  assert.deepEqual(seller.sellerAmount,{value:21.09,partial:false});
  const combined = combineSummaryActualOrders([complete,seller,null]);
  assert.deepEqual(combined.amount,{value:114.10,partial:true});
  assert.deepEqual(combined.units,{value:17,partial:true});
  assert.equal(combined.source,'mixed');
  assert.deepEqual(combined.sellerAmount,{value:21.09,partial:true});
});
