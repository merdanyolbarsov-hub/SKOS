import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../marketplace-colors.js';
import '../verified-stock-panel.js';
const {variant,collect}=globalThis.skosVerifiedStockTest;
const day='2026-12-25',time='2026-12-24T22:00:00Z';
const snap=(shop,kind,rows)=>({shop,kind,asOf:time,rows});
const oz=(article,q,id='1',kind='fbsAvailable',title='Товар')=>[day,kind,id,article,title,q,null,'',''];
const wb=(article,q,size,key='Seller warehouse',id='2')=>[day,'stock',id,'Товар',article,q,null,key,size];
test('same shared Ozon/WB stock uses one source, including known zero',()=>{
 const d=[snap('189791','ozCatalogStock',[oz('SKOS-FK серый XXL',10),oz('SKOS-FK черный S',0,'2')]),snap('3382282','ozCatalogStock',[oz('SKOS-FK серый 2XL',12),oz('SKOS-FK черный S',13,'2')]),snap('208229','wbStock',[wb('SKOS-FK серый',11,'2XL'),wb('SKOS-FK черный',15,'S'),wb('SKOS-FK бежевый',7,'M')])];
 const r=collect(d,'own').rows;
 assert.equal(r.length,3);assert.equal(r.reduce((n,row)=>n+row.qty,0),17);assert.equal(r.find(x=>x.size==='S').qty,0);
});
test('FBO counts each actual marketplace cabinet; seller warehouse excluded',()=>{
 const d=[snap('189791','ozCatalogStock',[oz('SKOS-FK серый L',5,'1','fboAvailable')]),snap('208229','wbStock',[wb('SKOS-FK серый',100,'L'),wb('SKOS-FK серый',7,'L','WB Warehouse')]),snap('250037737','wbStock',[wb('SKOS-FK серый',3,'L','WB Warehouse')]),snap('70864889','ymStock',[[day,'ownAvailable','0','Товар','SKOS-FK серый L',200,null,'SKOS','']])];
 const r=collect(d,'fbo');assert.equal(r.rows.reduce((n,row)=>n+row.qty,0),15);assert.equal(r.byShop.get('70864889').reported,null);
});
test('checked trousers names and Cyrillic sizes normalize correctly',()=>{
 assert.equal(variant('SKOS-B светло-серые брюки 33','','','Брюки в клетку').key,variant('SKOS-B светлосерыйклетка','33').key);
 assert.equal(variant('SKOS-FK серый М').key,variant('SKOS-FK серый','M').key);
 assert.equal(variant('SKOS-TR бирюз XL').key,variant('SKOS-TR бирюзовый','XL').key);
});
test('zero-only FBS cabinet not treated as shared source',()=>{
 const d=[snap('721932','ozCatalogStock',[oz('SKOS-FK серый L',0)]),snap('208229','wbStock',[wb('SKOS-FK серый',7,'L')])];assert.equal(collect(d,'own').rows[0].qty,7);
});