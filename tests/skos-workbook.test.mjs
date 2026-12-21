import test from 'node:test';
import assert from 'node:assert/strict';
import XLSX from '../vendor/sheetjs-0.20.3/xlsx.full.min.js';
import {makeWorkbookSheets,makeWorkbook,exportSkosWorkbook} from '../skos-workbook.mjs';

const db = {
  orgs:[{id:'o1',name:'ООО «СКОС»'},{id:'o2',name:'ИП Архив',arch:true}],
  erp:{marketplaceApi:{accounts:{}},marketplaceConnections:[{token:'unused-token'}],
    payrollOps:[{emp:'=1+1',date:'2026-12-11',kind:'Выплачено',amt:4,cur:'RUB'}]},
  cashWallets:[{id:'w1',name:'Касса',org:'o1',cur:'RUB'}],
  dds:[{date:'2026-12-10',amt:10,wal:'w1',cat:'Оплата',note:'SECRETINNOTES',token:'SECRET'}],
  taxes:[{org:'o1',yr:'2026',kv:4,type:'Упрощённый',amt:10}],
  expenses:[{org:'o1',yr:'2026',mo:'12',cat:'Услуга',amt:8,cur:'RUB'}]
};
const order=(date,org,market)=>({date,org,market,store:'01',totals:{orders:{value:1},orderedUnits:{value:2},
  boughtUnits:{value:1},boughtBuyerRub:{value:500,partial:true},orderedBuyerRub:{value:500},
  orderedSellerRub:{value:null},marketplaceDiscountRub:{value:null}}});
const fixture={db,today:'2027-01-05',selection:{from:'2026-12-01',through:'2026-12-31',market:'Ozon'},
  orders:[order('2026-12-06','o1','OZON'),order('2026-11-06','o1','OZON'),order('2026-12-06','o2','OZON'),order('2026-12-06','o1','WB')],
  finance:[{org:'o1',market:'OZON',from:'2026-12-01',through:'2026-12-31',metric:{commission:10,netProfit:23},
    reasons:[{reason:'Покупатель передумал',qty:1}]}],
  accounts:[{org:'o1',market:'OZON',stockDay:'2026-12-31',store:'01',stock:[{sku:'007',qty:5,inWayToClient:2},
    {sku:'008',qty:1,transitByCabinet:true,warehouse:'склад',inWayToClient:4},
    {sku:'008',transitByCabinet:true,inWayToClient:4}]}]
};
test('exports all 23 sheets with date, entity, marketplace filters and explicit data coverage',()=>{
  const sheets=makeWorkbookSheets(fixture);
  assert.equal(sheets.size,23);
  assert.deepEqual(sheets.get('Заказы').slice(1),[['2026-12-06','ООО «СКОС»','Ozon','01',1,2,'Есть данные']]);
  assert.deepEqual(sheets.get('Выкупы')[1].slice(-3),[1,500,'Неполные данные']);
  assert.deepEqual(sheets.get('Цены и скидки')[1].slice(-4),[null,500,null,'Неполные данные']);
  assert.equal(sheets.get('Комиссии')[1][5],10);
  assert.equal(sheets.get('Товары в пути').length,3);
  assert.equal(sheets.get('Остатки товаров').length,3);
  assert.deepEqual(sheets.get('Архивные организации')[1],['ИП Архив','Архив']);
  assert.match(sheets.get('ДДС')[1][0],/Нет подтверждённых/);
});
test('does not prorate monthly finance or expenses and keeps archived operations separate',()=>{
  const selected={...fixture.selection,from:'2026-12-06',through:'2026-12-10',market:'ALL'};
  const sheets=makeWorkbookSheets({...fixture,selection:selected});
  assert.equal(sheets.get('Заказы').length,3);
  assert.match(sheets.get('Комиссии')[1][0],/Нет подтверждённых/);
  assert.match(sheets.get('Расходы')[1][0],/Нет подтверждённых/);
  assert.equal(sheets.get('ДДС')[1][5],10);
  const archive=makeWorkbookSheets({...fixture,selection:{...selected,archive:true,org:'o2'}});
  assert.equal(archive.get('Заказы').length,2);
  assert.equal(archive.get('Заказы')[1][1],'ИП Архив');
  assert.match(archive.get('ДДС')[1][0],/Нет подтверждённых/);
});
test('real SheetJS roundtrip emits no credentials and formula-like input is text',()=>{
  const sheets=makeWorkbookSheets({...fixture,selection:{...fixture.selection,market:'ALL'}});
  const result=XLSX.read(XLSX.write(makeWorkbook(XLSX,sheets),{type:'buffer',bookType:'xlsx'}),{type:'buffer'});
  assert.equal(result.SheetNames.length,23);
  assert.equal(result.Sheets['Зарплаты'].C2.t,'s');
  assert.equal(result.Sheets['Зарплаты'].C2.v,'=1+1');
  assert.equal(result.Sheets['Зарплаты'].C2.f,undefined);
  assert.equal(result.Sheets['Остатки товаров'].G2.v,'007');
  for(const name of result.SheetNames) assert.doesNotMatch(JSON.stringify(result.Sheets[name]),/unused-token|SECRETINNOTES/);
});
test('export entry point uses selected dashboard filters and generates valid downloadable book',async ()=>{
  let output, request;
  const app={db,today:()=>fixture.today,skosSummaryPeriod:{view:{range:{from:'2026-12-01',through:'2026-12-31'}}},
    document:{getElementById:id=>({value:id==='f-mp'?'OZON':'ALL'})},
    marketplaceOrderReconciliation:options=>{request=options;return {rows:fixture.orders};}};
  const result=await exportSkosWorkbook(app,{},async ()=>({...XLSX,writeFile(book,file){output={book,file};}}));
  assert.equal(result.sheetCount,23);
  assert.equal(output.file,'SKOS-2026-12-01_2026-12-31.xlsx');
  assert.equal(output.book.Sheets['Заказы'].B2.v,'ООО «СКОС»');
  assert.equal(request.org,'ООО «СКОС»');
  assert.equal(request.market,'OZON');
});
test('archived wallet entries do not leak into active cash-flow export',()=>{
  const data={...fixture,db:{...db,dds:[...db.dds,{date:'2026-12-11',wal:'o2',amt:999,cat:'Архивно'}]},
    selection:{...fixture.selection,market:'ALL'}};
  const sheets=makeWorkbookSheets(data);
  assert.equal(sheets.get('ДДС').length,2);
  assert.equal(sheets.get('ДДС')[1][5],10);
  const old=makeWorkbookSheets({...data,selection:{...data.selection,archive:true,org:'o2'}});
  assert.equal(old.get('ДДС').length,2);
  assert.equal(old.get('ДДС')[1][5],999);
});
test('partial-period financial amounts come from dated rows reconciled to registry totals',async ()=>{
  let output;
  const report={id:'R1',per:'2026-12',org:'o1',mp:'OZON',sQty:2,rQty:1};
  const state={...db,reports:[report],itemSales:[
    {repId:'R1',operationDate:'2026-12-17',rev:30.88,sQty:2,rQty:0,fee:2.05,log:0.3,com:1.55,ads:0.20},
    {repId:'R1',operationDate:'2026-12-18',rev:-12.34,sQty:0,rQty:1,fee:-0.25,log:0,com:-0.25,ads:0,returnReason:'Брак'}
  ]};
  const app={db:state,today:()=>fixture.today,
    reportPeriod:row=>row.per,skosReportQuantities:globalThis.skosReportQuantities,
    summarySoldGoodsReports:()=>[{report,sales:{net:1854,gross:3088,returned:1234,fees:180,log:30,ads:20,commission:130,payout:1674}}]};
  await exportSkosWorkbook(app,{from:'2026-12-17',through:'2026-12-17',org:'o1',market:'OZON'},async ()=>({...XLSX,
    writeFile(book){output=book;}}));
  assert.equal(output.Sheets['Комиссии'].F2.v,1.55);
  assert.equal(output.Sheets['Логистика'].F2.v,0.30);
  assert.equal(output.Sheets['Реклама'].F2.v,0.20);
  assert.match(output.Sheets['Прибыль'].A2.v,/Нет подтверждённых/);
  assert.match(output.Sheets['Причины возвратов'].A2.v,/Нет подтверждённых/);
});
