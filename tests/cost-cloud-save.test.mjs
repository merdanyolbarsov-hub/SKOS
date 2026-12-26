import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const window={SkosCostV2:{},db:{},tab(){},renderSkuTab(){},renderDictTab(){}};
const document={getElementById:()=>null,addEventListener(){}};
vm.runInNewContext(fs.readFileSync(new URL('../cost-catalog.js',import.meta.url),'utf8'),{window,document});
const pending=window.skosCostCatalogTest.pendingPriceEdits;
const rows={A:{art:'A',rub:null},B:{art:'B',rub:100},C:{art:'C',arch:true}};
const find=(month,a)=>rows[a],open=m=>m==='2026-12'||m==='2027-01';
test('collects entered values on separate catalog pages and months',()=>{
 const result=pending({'2026-12|A':'1240.50','2027-01|B':'999.99'},find,open);
 assert.equal(result.length,2);assert.equal(result[0].value,1240.5);assert.equal(result[1].month,'2027-01');
});
test('blank unknown price skipped, previous price clearing explicit',()=>{
 assert.equal(pending({'2026-12|A':'','2026-12|B':'100'},find,open).length,0);
 assert.equal(pending({'2026-12|B':''},find,open)[0].value,null);
});
test('validation rejects invalid or locked before returning edits',()=>{
 for(const v of ['0','-1','abc','100000001','1.111'])assert.throws(()=>pending({'2026-12|A':v},find,open));
 assert.throws(()=>pending({'2026-11|B':'123'},find,open));assert.throws(()=>pending({'2026-12|C':'123'},find,open));assert.throws(()=>pending({'2026-12|D':'123'},find,open));
});
