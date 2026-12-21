import test from 'node:test';
import assert from 'node:assert/strict';
import {collectionCandidates,approvedCollection,collectionIdentity,startsInCollectionPeriod} from '../marketplace-collection-scope.mjs';

const rows = ['a','b','c','closed'].flatMap(org=>['WB','OZON','YM'].map(market=>({org,market,client:market==='OZON'?org:'',store:market==='YM'?org:''})));
const active = org=>org!=='closed';
const valid = rows.filter(r=>active(r.org));
const scope = (accounts,registry=active)=>approvedCollection(collectionCandidates(accounts,registry));
test('the exact 3 × 3 matrix is derived automatically without local settings and excludes other organizations',()=>{
  const ready = scope(rows);
  assert.deepEqual([...ready],valid.map(collectionIdentity));
  assert.equal(ready.has(collectionIdentity(rows.at(-1))),false);
  assert.equal(scope(valid.slice(0,6)),null);
  assert.equal(scope(rows.filter(row=>!(row.org==='a' && row.market==='OZON'))),null);
  assert.equal(scope(rows.map(row=>row.org==='a' && row.market==='OZON'?{...row,archived:true}:row)),null);
});
test('a duplicate, extra cabinet or substitute for a missing market blocks collection',()=>{
  assert.equal(scope([...rows,rows[0]]),null);
  const extra={...rows[2],store:'new-store'};
  assert.equal(scope([...rows,extra]),null);
  assert.equal(scope([...rows.filter(row=>row!==rows[1]),extra]),null);
});
test('collection begins on December 2026; older saved data is not used as a queue target',()=>{
  assert.equal(startsInCollectionPeriod('2026-11'),false);
  assert.equal(startsInCollectionPeriod('2026-12'),true);
  assert.equal(startsInCollectionPeriod('2027-01'),true);
  assert.equal(startsInCollectionPeriod('2026-99'),false);
});
test('bank aliases still count as one entity and duplicate remote cabinet IDs cannot pass',()=>{
  const edited=rows.map(r=>r.org==='a' && r.market==='OZON'?{...r,org:'a-bank'}:r);
  const registry=org=>org==='a-bank'?'a':active(org)?org:'';
  assert.equal(scope(edited,registry)?.size,9);
  assert.equal(scope(edited.map(r=>r.org==='b' && r.market==='OZON'?{...r,client:'a'}:r),registry),null);
});
