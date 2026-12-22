import test from 'node:test';
import assert from 'node:assert/strict';
import schema from '../sales-detail-schema.js';
import {selectDetailRows,sumDetail,reasonsFor,renderSalesProcessBoard} from '../sales-process-board.mjs';
import {summarizeSalesProcess,stages} from '../sales-process.mjs';
const d='2026-12-01',asOf='2026-12-22T10:00:00Z',row=[d,'cancelled','123','SKOS-FK серый L','Костюм',2,900000,'','Без детализации'];
const snap={shop:'3382282',kind:'orders',asOf,from:d,through:d,rows:[row]};
const batch={type:'skos-sales-detail-batch',version:1,snapshots:[snap]};
test('chunk codec preserves source rows exactly and rejects untrusted fields',async()=>{
 const parts=await schema.split(batch);assert.equal(parts.length,1);
 const decoded=schema.decodePart(parts[0].body);assert.deepEqual(decoded.rows,[row]);
 assert.deepEqual(schema.assemble([decoded,decoded]),[snap]);
 assert.equal(schema.decodePart('{"type":"not-detail"}'),null);
 const bad=structuredClone(batch);bad.snapshots[0].rows[0][6]=-1;assert.throws(()=>schema.normalizeBatch(bad));
 assert.throws(()=>schema.normalizeBatch({...batch,anything:1}));
 const huge={...batch,snapshots:[{...snap,rows:Array.from({length:1000},(_,i)=>[d,'cancelled',String(i+1),'SKOS-A M','Костюм',1,500000,'','Без детализации'])}]};
 const many=await schema.split(huge);assert(many.length>1);assert(many.every(x=>new TextEncoder().encode(x.body).length<24000));
 assert.equal(schema.assemble(many.slice(0,-1).map(p=>schema.decodePart(p.body))).length,0);
 assert.equal(schema.assemble(many.map(p=>schema.decodePart(p.body)))[0].rows.length,1000);
});
test('order cohorts filter by date; warehouse/current returns do not share denominator; unknown price remains unknown',()=>{
 const stock={shop:'3382282',kind:'warehouse',asOf,from:'2026-12-22',through:'2026-12-22',rows:[['2026-12-22','available','456','SKOS-FK M','Костюм',3,null,'OZON RFЦ','']]};
 const ret={...stock,kind:'returns',rows:[['2026-12-21','retReceived','456','SKOS-FK M','Костюм',1,550000,'ПВЗ','']]};
 const range={from:d,through:d,shop:'3382282'};
 const all=[snap,stock,ret];
 assert.equal(sumDetail(selectDetailRows(all,'orders',range).rows).qty,2);
 assert.deepEqual(sumDetail(selectDetailRows(all,'warehouse',range).rows),{qty:3,amount:null,missing:3});
 assert.equal(sumDetail(selectDetailRows(all,'returns',range).rows).qty,1);
 assert.deepEqual(reasonsFor(selectDetailRows(all,'orders',range).rows),[{label:'Без детализации',qty:2}]);
 assert.equal(selectDetailRows(all,'orders',{...range,from:'2026-12-02',through:'2026-12-02'}).rows.length,0);
});
test('board shows only our order price, separate inventory and returns, no claim of disposal without status',()=>{
 const value=(qty,sellerRub,buyerRub)=>({qty,sellerRub,buyerRub});
 const r=summarizeSalesProcess([{date:d,payload:{rows:[{shop:'3382282',mp:'OZON',values:{orders:1,orderedUnits:2,orderedSellerRub:9000,orderedBuyerRub:3999},orderFlow:{statusAsOf:asOf,financeAsOf:asOf,stages:Object.fromEntries(stages.map(([k])=>[k,k==='cancelled'?value(2,9000,3999):value(0,0,0)])),netBuyout:value(0,0,0),moneyReturn:value(0,0,0)}}]}}],{from:d,through:d,shop:'3382282'});
 const fake={innerHTML:'',querySelector:()=>({}),querySelectorAll:()=>[]};
 renderSalesProcessBoard(fake,r,[snap],{from:d,through:d,shop:'3382282'});
 assert.match(fake.innerHTML,/01 · Судьба заказов/);assert.match(fake.innerHTML,/02 · Где сейчас товар Ozon/);assert.match(fake.innerHTML,/04 · Списание и утилизация/);assert.doesNotMatch(fake.innerHTML,/3[\s ]999/);assert.match(fake.innerHTML,/В выгрузке нет подтверждённого статуса/);
});
