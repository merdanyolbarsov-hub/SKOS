import test from 'node:test';
import assert from 'node:assert/strict';
import {computeAssortment,classify,parseArticle,xyz} from '../abc-ozon.mjs';
import schema from '../sales-detail-schema.js';
const d='2026-12-01',asOf='2026-12-22T10:00:00Z';
const snap=(shop,kind,rows,from=d,through=d)=>({shop,kind,asOf,from,through,rows});
const row=(k,q,c,sku='123',article='SKOS-FK серый L',reason='')=>[d,k,sku,article,'Костюм',q,c,'',reason];
test('financial detail codec accepts signed money and zero quantity only for finance',async()=>{
 const v=snap('3382282','finance',[row('realization',0,1000),row('reverse',0,-50)]);
 const b={type:'skos-sales-detail-batch',version:1,snapshots:[v]};
 let parts=await schema.split(b);
 assert.deepEqual(schema.assemble(parts.map(v=>schema.decodePart(v.body))),[v]);
 for(const [kind,r] of [['finance',row('realization',1,100)],['finance',row('reverse',0,null)],['orders',row('buyout',0,100)],['orders',row('cancelled',1,-100)]]){
  assert.throws(()=>schema.normalizeBatch({...b,snapshots:[snap('3382282',kind,[r])]}));
 }
});
test('order states count once; net buyout and refunds are subgroups; finance is independent',()=>{
 const o=snap('3382282','orders',[row('cancelled',2,900000,'123','SKOS-FK серый L','Не подошёл'),row('delivered',3,1350000),row('buyout',2,900000),row('refund',1,450000,'123','SKOS-FK серый L','Передумал'),row('transit',1,450000)]);
 const f=snap('3382282','finance',[row('realization',0,450000),row('reverse',0,-5000),row('outbound',0,-10000),row('commission',0,-2000),row('recalc',0,100000)]);
 const stock=snap('3382282','warehouse',[row('available',6,2700000)]);
 const data=computeAssortment([o,f,stock],{shop:'3382282',from:d,through:d},{'123':'https://ir-20.ozone.ru/s3/multimedia-1/abc.jpg'});
 assert.equal(data.coverage,1);assert.equal(data.financialCoverage,1);
 const x=data.models[0];assert.equal(x.q.cancelled,2);assert.equal(x.q.buyout,2);assert.equal(x.q.refund,1);assert.equal(x.stock,6);
 assert.equal(classify(data.models,'orders')[0].value,6);
 assert.equal(classify(data.models,'buyout')[0].value,2);
 assert.equal(classify(data.models,'revenue')[0].value,450000);
 assert.equal(x.f.reverse,-5000);assert.equal(x.f.outbound,-10000);
 assert.equal(data.f[0].photos.size,1);assert.equal(data.sizes[0].size,'L');
 assert.equal(x.reasons.get('cancelled|Не подошёл'),2);
 assert.equal(computeAssortment([o,f,stock],{shop:'3382282',from:d,through:'2026-12-02'}).financialCoverage,0);
 assert.equal(computeAssortment([o,f,stock],{shop:'189791',from:d,through:d}).all.length,0);
});
test('grouping and ranking preserve individual shops and exact SKU, size, color',()=>{
 const o=snap('3382282','orders',[row('delivered',3,1350000,'123'),row('buyout',2,900000,'123'),row('cancelled',2,900000,'456','SKOS-FK черный XL')]);
 const o2=snap('189791','orders',[row('delivered',1,600000,'123'),row('buyout',1,600000,'123')]);
 const r=computeAssortment([o,o2],{shop:'ALL',from:d,through:d});
 assert.equal(r.all.length,3);assert.equal(r.models.length,1);assert.equal(r.colors.length,2);assert.equal(r.sizes.length,2);assert.equal(r.models[0].q.buyout,3);
 assert.equal(computeAssortment([o,o2],{shop:'ALL',from:d,through:d},{},{size:'XL'}).total.q.cancelled,2);
 assert.deepEqual(parseArticle('SKOS-FK черный l'),{model:'SKOS-FK',color:'черный',size:'L'});
 assert.deepEqual(parseArticle('SKOS-B темно-серые брюки 32'),{model:'SKOS-B',color:'темно-серые брюки',size:'32'});
 assert.deepEqual(parseArticle('SKOS-FK графит 2XL'),{model:'SKOS-FK',color:'графит',size:'XXL'});
 assert.deepEqual(parseArticle('SKOS-KK бежевый меланж М'),{model:'SKOS-KK',color:'бежевый меланж',size:'M'});
 assert.deepEqual(parseArticle('SKOS-YR синийXL'),{model:'SKOS-YR',color:'синий',size:'XL'});
 assert.deepEqual(parseArticle('SKOS-FKKчерно-молочный XXL'),{model:'SKOS-FKK',color:'черно-молочный',size:'XXL'});
 assert.deepEqual(parseArticle('TW01 xxs'),{model:'TW01',color:'Не указан',size:'XXS'});
});
test('XYZ not fabricated for partial month; computes CV only across three complete months',()=>{
 const x={days:new Map([['2026-09',20],['2026-10',21],['2026-11',19]])};
 assert.equal(xyz(x,{from:'2026-09-01',through:'2026-11-30'},[{from:'2026-09-01',through:'2026-11-30'}]),'X');
 assert.equal(xyz(x,{from:'2026-11-01',through:'2026-12-20'},[{from:'2026-11-01',through:'2026-12-20'}]),null);
});
