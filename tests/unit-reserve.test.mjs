import test from 'node:test';import assert from 'node:assert/strict';
import {reserveStore,calculateReserve,parseReserve} from '../unit-reserve.mjs';
function fixture(){let db={};const api=reserveStore({models:()=>[{art:'fleece',articleCode:'SKOS-FK'},{art:'trousers',articleCode:'SKOS-B'}],rate:m=>m==='2026-12'?80:m==='2027-01'?90:null,canChange:m=>m!=='2026-11',read:()=>db,write:x=>{db=x}});return {api,db:()=>db};}
const row=(d,k,q,art='SKOS-FK графит')=>[d,k,'123',art,'',q,100,null,'L'];
test('manual monthly USD, blank vs explicit zero, lock and validation',()=>{const {api,db}=fixture();assert.equal(api.get('2026-12','fleece'),null);api.set('2026-12','fleece','5,25');assert.equal(api.get('2026-12','fleece'),5.25);assert.equal(api.get('2027-01','fleece'),null);api.set('2027-01','fleece',0);assert.equal(api.get('2027-01','fleece'),0);assert.throws(()=>api.set('2026-11','fleece',4));assert.throws(()=>api.set('2026-12','fleece',-4));assert.throws(()=>api.set('2026-12','bad',4));assert.throws(()=>parseReserve('1e2'));api.set('2026-12','fleece','');assert.equal(api.get('2026-12','fleece'),null);assert.deepEqual(db(),{'2027-01':{fleece:0}});});
test('net financial movements by month/model across marketplaces, no double deduction',()=>{const {api}=fixture();api.set('2026-12','fleece',5);api.set('2027-01','fleece',3);const children=[{mp:'OZON',sourceRows:[row('2026-12-15','sale',2),row('2026-12-16','return',1)]},{mp:'WB',sourceRows:[row('2027-01-02','sale',3),row('2027-01-03','return',1),row('2027-01-03','logistics',20)]}];const actual=200000;const r=calculateReserve(children,actual,api);assert.equal(r.total,94000);assert.equal(r.adjusted,106000);assert.equal(actual,200000);assert.equal(calculateReserve(children,null,api).adjusted,null);});
test('unknown rates and costs do not silently equal zero; net returns reverse reserve',()=>{const {api}=fixture();api.set('2026-12','fleece',5);const children=[{mp:'OZON',sourceRows:[row('2026-12-16','return',1)]}];assert.equal(calculateReserve(children,0,api).total,-40000);assert.equal(calculateReserve(children,null,api).adjusted,null);api.set('2027-02','fleece',5);assert.equal(calculateReserve([{mp:'WB',sourceRows:[row('2027-02-03','sale',1)]}],100,api).total,null);assert.equal(calculateReserve([],100,api).total,null);});

import fs from 'node:fs';import vm from 'node:vm';
test('cost catalog and reserve share private market-only models, aliases excluded',()=>{
 const w={SkosCostV2:{rate:()=>80},db:{erp:{marketVariantsCatalogV2:{records:{'SKOS-FK':[],'SKOS-B':[],'YR':[],'SKOS-RK':[]}}}},directoryModels:()=>[],canonicalDirectoryModel:x=>x,today:()=> '2026-12-26'};
 const d={getElementById:()=>null,addEventListener:()=>{}};
 vm.runInNewContext(fs.readFileSync(new URL('../cost-catalog.js',import.meta.url),'utf8'),{window:w,document:d});
 const rows=w.skosCostCatalogModels('2026-12',[{kind:'orders',rows:[['2026-12-25','sale','x','SKOS-TN синий L','Летний костюм',1,100]]}]);
 assert.deepEqual(Array.from(rows,x=>x.art).sort(),['SKOS-B','SKOS-FK','SKOS-TN']);
 let saved={};const api=reserveStore({models:m=>w.skosCostCatalogModels(m),canonical:w.canonicalDirectoryModel,rate:m=>w.SkosCostV2.rate(m),canChange:()=>true,read:()=>saved,write:x=>{saved=x}});
 api.set('2026-12','SKOS-FK','5');assert.equal(api.resolve({art:'SKOS-FK серый L'},'2026-12'),'SKOS-FK');assert.equal(api.rate('2026-12'),80);
});

test('legacy grey and black suit use one model reserve, but unconfirmed other aliases do not',()=>{
 const api=reserveStore({models:()=>[{art:'suit',articleCode:'SKOS-KDYK'}],read:()=>({}),rate:()=>80});
 assert.equal(api.resolve({art:'двойкасерый',mp:'WB'},'2026-12'),'suit');
 assert.equal(api.resolve({art:'двойкачёрный',mp:'WB'},'2026-12'),'suit');
 assert.equal(api.resolve({art:'двойкабелый',mp:'WB'},'2026-12'),null);
});
