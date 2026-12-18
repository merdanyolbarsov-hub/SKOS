import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordedSummaryOrders,combineRecordedSummaryOrders} from '../summary-recorded-orders.mjs';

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
