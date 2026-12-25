import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../cost-model-v2.js',import.meta.url),'utf8');
function fixture(){
 const erp={costRatesV2:{'2026-12':80}},db={erp,locked:{},skus:[]};
 const window={db,ensureStore:()=>erp,save:()=>{},getAccountingRate:()=>80,directoryCanChange:m=>!db.locked[m],directoryModels:()=>[{art:'SKOS-B',articleCode:'SKOS-B'}],canonicalDirectoryModel:x=>x};
 vm.runInNewContext(source,{window});return {v:window.SkosCostV2,db,erp};
}
test('single ruble price saves confirmed and applies in subsequent months',()=>{const {v,erp}=fixture();const r=v.writeSingle('SKOS-B','2026-12',1200);assert.equal(r.rub,1200);assert.equal(r.known,true);assert.equal(v.read('SKOS-B','2027-01'),1200);assert.equal(v.read('SKOS-B','2026-11'),undefined);assert.equal(Object.keys(erp.modelRubCostsV2['SKOS-B'][0].items).length,0);assert.equal(erp.modelRubCostsV2['SKOS-B'][0].manual.currency,'RUB');assert.equal(r.rub/v.rate('2026-12'),15);});
test('changing currency rate changes USD only, not ruble amount',()=>{const {v}=fixture();v.writeSingle('SKOS-B','2026-12',1200);v.setRate('2026-12',100);assert.equal(v.read('SKOS-B','2026-12'),1200);assert.equal(v.read('SKOS-B','2026-12')/v.rate('2026-12'),12);});
test('empty price remains unknown, invalid amounts rejected, closed month protected',()=>{const {v,db}=fixture();v.writeSingle('SKOS-B','2026-12',1200);v.writeSingle('SKOS-B','2026-12',null);assert.equal(v.read('SKOS-B','2026-12'),undefined);assert.equal(v.read('SKOS-B','2027-01'),undefined);for(const x of [0,-1,Infinity,'abc'])assert.throws(()=>v.writeSingle('SKOS-B','2026-12',x));db.locked['2026-12']=true;assert.throws(()=>v.writeSingle('SKOS-B','2026-12',1000));});
test('future locked month preserved',()=>{const {v,db}=fixture();v.writeSingle('SKOS-B','2026-11',900);db.locked['2027-01']=true;v.writeSingle('SKOS-B','2026-12',1200);assert.equal(v.read('SKOS-B','2026-12'),1200);assert.equal(v.read('SKOS-B','2027-01'),900);});
