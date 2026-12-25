import {test} from 'node:test';import assert from 'node:assert/strict';
import {NIGHTLY_TYPE,normalizeNightly,submitNightly} from '../dot-nightly-batch.mjs';
const batch=(shop,kind)=>({snapshots:[{shop,kind}]});
const h={reports:[{date:'2026-12-25'}]};
const checks={normalizeDetails:x=>{if(!x.snapshots)throw Error('bad');return x},normalizeHistory:x=>x,today:'2026-12-26'};
const input={type:NIGHTLY_TYPE,version:1,detailBatches:[batch('1','a'),batch('2','b')],history:h};
test('validates all sections and rejects duplicated or invalid reports',()=>{
 assert.equal(normalizeNightly(input,checks).detailBatches.length,2);
 assert.throws(()=>normalizeNightly({...input,detailBatches:[batch('1','a'),batch('1','a')]},checks),/Дублирующийся/);
 assert.throws(()=>normalizeNightly({...input,detailBatches:[batch('1','a'),{}]},checks));
 assert.throws(()=>normalizeNightly({...input,extra:42},checks));
});
test('one payload executes sequentially, identifies confirmed parts and corrects daily history',async()=>{
 const calls=[];const payload=normalizeNightly(input,checks);
 const session={submitDetails:async({payload})=>{calls.push(payload.snapshots[0].shop);return {total:3,saved:2,duplicate:1}},
 submitHistory:async({correct})=>{assert.equal(correct,true);calls.push('history');return [{date:'2026-12-25',status:'saved'}]}};
 const x=await submitNightly({session,payload,today:checks.today,correct:true});
 assert.deepEqual(calls,['1','2','history']);assert.deepEqual(x,{batches:2,parts:6,dates:1,failedDates:0,totalDates:1,complete:true});
});
test('failure stops safely and returns partial instead of claiming success',async()=>{
 let n=0;const payload=normalizeNightly(input,checks);
 const session={submitDetails:async()=>{if(n++)throw Error('quota');return {total:2,saved:1,duplicate:1}},submitHistory:async()=>assert.fail('must not write further')};
 const x=await submitNightly({session,payload,today:checks.today});
 assert.equal(x.complete,false);assert.equal(x.batches,1);assert.equal(x.parts,2);assert.equal(x.error,'quota');
});
test('history conflicts are incomplete and sessions must be active',async()=>{
 const payload=normalizeNightly({...input,detailBatches:[]},checks);
 const session={submitHistory:async()=>[{date:'2026-12-25',status:'error'}]};
 assert.equal((await submitNightly({session,payload})).complete,false);
 assert.equal((await submitNightly({session,payload,active:()=>false})).complete,false);
});
