import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSummaryStockData} from '../summary-stock-data.mjs';

const date = '2026-11-30';
const snapshot = Object.freeze({rate:80,rawUsd:100,wipUsd:75,fgUsd:200,totalUsd:375,finished:Object.freeze([
  Object.freeze({product:'A',usd:120,ruQty:3,tmQty:2,wayQty:1}),
  Object.freeze({product:'B',usd:80,ruQty:0,tmQty:0,wayQty:4})
])});

test('warehouse stocks include transit once and only add the enabled FBO valuation',()=>{
  const value = buildSummaryStockData({date,stock:snapshot,fboIncluded:true,fboRub:4000});
  assert.equal(value.total,34000);
  assert.equal(value.warehouse,30000);
  assert.deepEqual([value.raw,value.wip,value.finished,value.transitQty],[8000,6000,16000,5]);
  assert.equal(value.finishedShare,16000/34000*100);
  assert.equal(value.rawShare,8000/34000*100);
  assert.equal(value.transitRub,null);
  assert.equal(value.transitFboRub,4000);
  assert.equal(value.transitFboPartial,true);
  assert.equal(value.transitFboShare,4000/34000*100);
  assert.equal(value.totalPartial,false);
  const excluded = buildSummaryStockData({date,stock:snapshot,fboRub:4000,fboIncluded:false});
  assert.equal(excluded.total,30000);
  assert.equal(excluded.fbo,null);
  assert.equal(excluded.fboExcluded,true);
  assert.equal(excluded.fboUnavailable,false);
  assert.equal(excluded.transitFboRub,null);
});

test('transit is priced only by explicit place value or a model located entirely in transit',()=>{
  const stock = {...snapshot,finished:[{...snapshot.finished[0],wayUsd:20},snapshot.finished[1]]};
  const priced = buildSummaryStockData({date,stock,fboIncluded:true,fboRub:4000});
  assert.equal(priced.total,34000);
  assert.equal(priced.transitRub,8000);
  assert.equal(priced.transitFboRub,12000);
  assert.equal(priced.transitFboPartial,false);
  assert.equal(priced.transitFboShare,12000/34000*100);
  const noTransit = buildSummaryStockData({date,stock:{...snapshot,finished:[
    {product:'A',usd:200,ruQty:10,tmQty:0,wayQty:0}
  ]},fboRub:0,fboIncluded:true});
  assert.equal(noTransit.transitRub,0);
  assert.equal(noTransit.fbo,0);
  assert.equal(noTransit.transitFboShare,0);
});

test('earlier and partial FBO snapshots stay reference only and never raise the stock total',()=>{
  const fboReference = {date:'2026-11-22',value:6000,partial:true};
  const pending = buildSummaryStockData({date,stock:snapshot,fboIncluded:true,fboRub:null,fboReference});
  assert.equal(pending.total,30000);
  assert.equal(pending.totalPartial,true);
  assert.equal(pending.fboUnavailable,true);
  assert.equal(pending.fbo,null);
  assert.equal(pending.transitFboShare,null);
  assert.equal(pending.fboReference,fboReference);
  assert.equal(buildSummaryStockData({date,stock:snapshot,fboIncluded:true,
    fboReference:{date:'2026-12-01',value:6000}}).fboReference,null);
});

test('known zero stock and missing stock inputs have different amounts and shares',()=>{
  const empty = buildSummaryStockData({date,stock:{rate:80,rawUsd:0,wipUsd:0,fgUsd:0,finished:[]}});
  assert.equal(empty.total,0);
  assert.equal(empty.transitRub,0);
  assert.equal(empty.finishedShare,null);
  const absent = buildSummaryStockData({date,stock:{rate:0,totalUsd:200},fboIncluded:true,fboRub:30});
  assert.equal(absent.total,null);
  assert.equal(absent.fbo,30);
  assert.equal(absent.fboUnavailable,false);
  assert.equal(absent.transitFboShare,null);
});
