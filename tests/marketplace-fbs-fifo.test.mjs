import assert from 'node:assert/strict';
import {test} from 'node:test';
import {reconcileFbsReturns} from '../marketplace-fbs-fifo.mjs';

test('WB sale prices do not change the timestamp used to match FBS returns',()=>{
  const date = '2026-12-12';
  const pending = {key:'return',item:'["seller","WB","","barcode"]',at:date+'T12:00:00',qty:2};
  const before = {org:'seller',market:'WB',through:date,orders:[],fbsReturnBuffer:[pending]};
  const sale = (id,time)=>({id,sku:'barcode',scheme:'FBO',wbOps:[[id,date,990,date+'T'+time]]});
  const orders = [sale('S2','13:00:00'),sale('S1','11:00:00')];
  const next = {seller:{...before,orders}};
  reconcileFbsReturns({seller:before},next,new Map([['seller',orders]]),date);
  assert.equal(next.seller.fboTransfers.length,1);
  assert.equal(next.seller.fboTransfers[0].qty,1);
  assert.equal(next.seller.fbsReturnBuffer[0].qty,1);
});
