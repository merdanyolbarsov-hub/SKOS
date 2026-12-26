import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const window={};vm.runInNewContext(readFileSync(new URL('../cost-cloud-register.js',import.meta.url),'utf8'),{window});
const F=window.SkosCostCloud, A=new Set(['A','B','C']);
const R=(n,at='2026-12-26T08:00:00Z',monthOnly=false)=>({from:'2026-12',monthOnly,mode:'production',items:{},manual:n==null?null:{amount:n,currency:'RUB'},confirmed:n!=null,at,note:''});
const D=(reg={},extra={})=>({locked:{},rates:{'2026-12':88},erp:{modelRubCostsV2:reg,costLegacyClearedV2:{at:'2026-12-24T18:42:51Z'},marketplaceApi:{revision:'latest'}},...extra});
test('merge only edited cost records onto newest cloud data',()=>{
 const latest=D({B:[R(220)]}),base=D(),local=D({A:[R(100)]});local.erp.marketplaceApi.revision='old';
 const p=F.plan(latest,base,local,A);
 assert.equal(p.data.erp.marketplaceApi.revision,'latest');assert.equal(p.data.erp.modelRubCostsV2.B[0].manual.amount,220);assert.equal(p.data.erp.modelRubCostsV2.A[0].manual.amount,100);assert.equal(latest.erp.modelRubCostsV2.A,undefined);
});
test('conflicting cloud price rejected',()=>assert.throws(()=>F.plan(D({A:[R(200)]}),D(),D({A:[R(100)]}),A)));
test('recover only empty and confirmed post-reset prices',()=>{
 const p=F.recover(D({B:[R(220)]}),D({A:[R(100)],B:[R(200)],C:[R(20,'2026-12-23T00:00:00Z')]}),'2026-12',A);
 assert.equal(p.changes.join(),'A');assert.equal(p.data.erp.modelRubCostsV2.B[0].manual.amount,220);
});
test('do not resurrect explicit cleared cloud record',()=>assert.equal(F.recover(D({A:[R(null)]}),D({A:[R(100)]}),'2026-12',A).changes.length,0));
test('locked month cannot be published',()=>assert.throws(()=>F.plan(D({}, {locked:{'2026-12':true}}),D(),D({A:[R(100)]}),A)));
test('dirty second device receives newest prices but preserves conflicting local values',()=>{
 const p=F.mergeIncoming(D({A:[R(99)],B:[R(222)]}),D({A:[R(50)]}),D({A:[R(75)]}));
 assert.equal(p.register.A[0].manual.amount,75);assert.equal(p.register.B[0].manual.amount,222);assert.equal(p.changed,1);
});
test('cost rate change preserves general accounting rate',()=>{
 const l=D();l.erp.costRatesV2={'2026-12':85};const p=F.plan(D(),D(),l,A);
 assert.equal(p.rates,1);assert.equal(p.data.rates['2026-12'],88);assert.equal(p.data.erp.costRatesV2['2026-12'],85);
});
