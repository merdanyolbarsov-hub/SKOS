import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import '../marketplace-finance-period.js';
import '../report-quantities.js';
import {parseSummaryMoney} from '../summary-accounting.mjs';

const app = readFileSync(new URL('../app.js',import.meta.url),'utf8');
const section = (start,end)=>app.slice(app.indexOf(start),app.indexOf(end,app.indexOf(start)+start.length));
const report = {id:'report-1',per:'2026-11',mp:'OZON',source:'marketplace-api',rev:600,ret:100,sQty:2,rQty:1,cogs:0};

function costReader(items,resolveImportedMarketplaceItem = ()=>({}),getAccountingRate=()=>80,db={},buildSkuIndex=()=>({})) {
  const window = {
    db:{...db,itemSales:items},reportPeriod:row=>row.per,
    num:value=>Number(value)||0,buildSkuIndex,
    resolveImportedMarketplaceItem,getAccountingRate,marketplaceFinanceScope:globalThis.marketplaceFinanceScope,
    skosReportQuantities:globalThis.skosReportQuantities,
    skosSummaryPeriod:{parseSummaryMoney}
  };
  const declarations = `const reportDocumentAmounts = ()=>({});
    const verificationCents = value=>Math.round(value*100);
  `;
  const read = runInNewContext(declarations+
    section('  const reportItemId','  window.reportQuantities')+
    section('  const executiveAmount','  function executiveReportStats')+
    '\nexecutiveReportCosts()', {window});
  read.catalogue = window.createSummaryCatalogCostReader();
  return read;
}

function costs(items,overrides = {}) {
  const {value,incomplete} = costReader(items)({...report,...overrides});
  return {value,incomplete};
}

test('executive cost recognizes a recorded legacy alias when current item fields are blank',()=>{
  const item = {repId:' ',rId:' report-1 ',sQty:2,rQty:1,cogs:' ',cost:200,hasCost:true};
  assert.deepEqual(costs([item]),{value:20000,incomplete:false});
  assert.deepEqual(costs([{...item,repId:'other-report'}]),{value:0,incomplete:true});
});

test('a partial report subtotal does not replace known linked costs or get added to them',()=>{
  const items = [
    {repId:'report-1',sQty:1,rQty:1,cogs:200,hasCost:true},
    {repId:'report-1',sQty:1,rQty:0,cogs:0}
  ];
  assert.deepEqual(costs(items,{cogs:50,partialDetails:['cogs']}),{value:20000,incomplete:true});
  assert.deepEqual(costs(items,{source:'sheets-2026',cogs:60}),{value:6000,incomplete:false});
});

test('recorded report cost survives partial coverage and zero-only detail across all marketplaces',()=>{
  const item = Object.freeze({repId:'report-1',art:'ONE',sQty:2,rQty:1,cogs:0,hasCost:true,operationDate:'2026-11-03'});
  for (const catalog of [()=>({}),()=>({rub:125})]) {
    const read = costReader([item],catalog);
    for (const mp of ['WB','OZON','YM']) {
      const entry = Object.freeze({...report,mp,cogs:'72 041,50',financeThrough:'2026-11-18',
        ymPeriodReview:mp==='YM',partialDetails:['cogs']});
      const {value,incomplete,known,datedIncomplete} = read(entry);
      assert.deepEqual({value,incomplete,known,datedIncomplete},
        {value:7204150,incomplete:true,known:true,datedIncomplete:true});
      assert.equal(read.dated(entry,item),null);
    }
  }
});

test('a zero from matching raw costs plus an estimated return cannot erase the recorded report subtotal',()=>{
  const sale = {repId:'report-1',art:'ONE',sQty:1,rQty:0,cogs:120,operationDate:'2026-11-03'};
  const returned = {repId:'report-1',art:'ONE',sQty:0,rQty:1,cogs:0,operationDate:'2026-11-07'};
  const read = costReader([sale,returned],()=>({rub:120}));
  for (const partialDetails of [['cogs'],['cogs','sQty']]) {
    const entry = {...report,sQty:1,rQty:1,cogs:120,partialDetails};
    const {value,incomplete,known,datedIncomplete} = read(entry);
    assert.deepEqual({value,incomplete,known,datedIncomplete},
      {value:12000,incomplete:true,known:true,datedIncomplete:true});
    assert.equal(read.dated(entry,sale),12000);
    assert.equal(read.dated(entry,returned),null);
  }
});

test('an unpriced historical zero stays incomplete and a recorded signed return is preserved',()=>{
  const item = {repId:'report-1',sQty:2,rQty:1,cogs:0,hasCost:true};
  assert.deepEqual(costs([{...item,source:'sheets-2026'}],{source:'sheets-2026'}),{value:0,incomplete:true});
  assert.deepEqual(costs([item]),{value:0,incomplete:false});
  assert.deepEqual(costs([{...item,sQty:0,cogs:-25}],{sQty:0}),{value:-2500,incomplete:false});
});

test('unpriced remaining sales and returns do not establish a complete lot cost when their net quantity is zero',()=>{
  const item = {repId:'report-1',sQty:2,rQty:2,cogs:0,lotCosts:[
    {kind:'sale',qty:1,unitRub:70},{kind:'return',qty:1,unitRub:30}
  ]};
  assert.deepEqual(costs([item],{rQty:2,partialDetails:['cogs']}),{value:4000,incomplete:true});
});

test('dated cost repeats the priced booked row and does not distribute an unmatched monthly total',()=>{
  const item = {rId:' report-1 ',sQty:2,rQty:1,cogs:0,art:'TEST'};
  const read = costReader([item],()=>({rub:120}));
  assert.equal(read(report).value,12000);
  assert.equal(read.dated(report,item),12000);
  const archive = {...report,source:'sheets-2026',cogs:90};
  assert.equal(read(archive).value,9000);
  assert.equal(read.dated(archive,item),null);
});

test('zero and missing item costs use the verified catalog across all marketplaces, including review periods',()=>{
  const dates = [];
  const items = Object.freeze([
    Object.freeze({rId:'report-1',barcode:' 000508 ',sellerSku:'  OZN-JACKET  ',sQty:'2,0',rQty:0,cogs:0,hasCost:true,
      operationDate:'31.10.2026 23:50:00'}),
    Object.freeze({reportId:'report-1',article:'OZN-JACKET',sQty:0,rQty:'−1',operationDate:'2026-11-01T00:10:00+03:00'})
  ]);
  const read = costReader(items,(_index,row,market)=>{
    dates.push([row.bc,row.art,row.per,market]);
    return {usd:2};
  },per=>per==='2026-10' ? 75 : 85);
  for (const mp of ['WB','OZON','YM']) {
    const entry = Object.freeze({...report,mp,ymPeriodReview:true,financeThrough:'2026-11-15'});
    assert.equal(read(entry).value,13000);
    assert.equal(read(entry).incomplete,false);
    assert.equal(read.dated(entry,items[0]),30000);
    assert.equal(read.dated(entry,items[1]),-17000);
  }
  assert.deepEqual(dates,['WB','OZON','YM'].flatMap(market=>[
    ['000508','','2026-10',market],['','OZN-JACKET','2026-11',market]
  ]));
  assert.equal(items[0].cogs,0);
  assert.equal(items[1].cogs,undefined);
});

test('catalogue cascades from normalized barcode through seller SKU to a unique dated model',()=>{
  const attempts = [];
  const read = costReader([],(_index,row,market)=>{
    attempts.push([row.bc,row.art,row.name,row.folderArt,market]);
    if (row.bc==='502') return {rub:320};
    if (row.art==='YM-OFFER') return {usd:4};
    if (row.folderArt==='JACKET') return {rub:450};
    return {};
  },()=>90,{erp:{directoryModels:{JACKET:{name:'Осенняя куртка',dirLabel:'Куртка новая'},
    OTHER:{name:'Другая куртка',dirLabel:'Все куртки'},OTHER2:{name:'Летняя куртка',dirLabel:'Все куртки'}}}});
  const month = '2026-12';
  assert.equal(read.catalogue({barcode:'000502',offer_id:'YM-OFFER',folderArt:'JACKET'},month,'Яндекс Маркет'),320);
  assert.deepEqual(attempts,[['000502','','','','YM'],['502','','','','YM']]);
  assert.equal(read.catalogue({barcode:'000777',offer_id:'YM-OFFER',folderArt:'JACKET'},month,'YM'),360);
  assert.deepEqual(attempts.slice(2),[['000777','','','','YM'],['777','','','','YM'],['','YM-OFFER','','','YM']]);
  assert.equal(read.catalogue({sku:'unknown',model:' Куртка\u00a0новая '},month,'YM'),450);
  assert.equal(read.catalogue({model:'Все куртки'},month,'YM'),null);
});

test('Ozon accrued SKU uses the seller article of the exact posting in the correct cabinet',()=>{
  const matching = Object.freeze({id:'1000-2-1',sku:'123456',art:'RIGHT-MODEL'});
  const db = {orgs:[{id:'legal',name:'ООО «Скос»'}],erp:{marketplaceApi:{accounts:{
    '["legal","OZON","77"]':{org:'legal',market:'OZON',store:'77',orders:[matching,
      {id:'1000-4-1',sku:'123456',art:'OTHER-MODEL'},
      {id:'1000-2-1',sku:'876543',art:'OTHER-SKU'}]},
    '["legal","OZON","99"]':{org:'legal',market:'OZON',store:'99',orders:[
      {id:'1000-2-1',sku:'123456',art:'OTHER-CABINET'}]}
  }}}};
  const sale = Object.freeze({repId:'report-1',bc:'OZN000123456',operationRef:'1000-2-1',
    sQty:2,rQty:1,operationDate:'2026-12-11',cogs:0});
  const read = costReader([sale],(_index,row)=>row.art==='RIGHT-MODEL' ? {rub:575} : {},()=>80,db);
  const entry = {...report,org:'ООО Скос',per:'2026-12',financeThrough:'2026-12-11',marketplaceShop:'["legal","OZON","77"]'};
  assert.equal(read(entry).value,57500);
  assert.equal(read(entry).incomplete,false);
  assert.equal(read.dated(entry,sale),57500);
  assert.equal(read({...entry,marketplaceShop:'["legal","OZON","99"]'}).incomplete,true);
  assert.equal(read.catalogue({bc:sale.bc,org:'ООО Скос',marketplaceShop:entry.marketplaceShop},entry.per,'OZON'),null);
  assert.equal(read.catalogue({bc:sale.bc,org:'Другой продавец',marketplaceShop:entry.marketplaceShop,operationRef:sale.operationRef},entry.per,'OZON'),null);
  assert.equal(sale.cogs,0);
});

test('an older explicit SKU price is read without changing the catalogue or choosing between variants',()=>{
  const index = {byExact:new Map([['555',Object.freeze({usd:0,costUsd:'2.5'})]]),
    byYmVariant:new Map([['unique',{count:1,first:{costRub:276}}],['ambiguous',{count:2,first:{costRub:392}}]])};
  const read = costReader([],()=>({}),()=>82,{},()=>index);
  assert.equal(read.catalogue({bc:'555'},'2026-12','OZON'),205);
  assert.equal(read.catalogue({sku:'unique'},'2026-12','YM'),276);
  assert.equal(read.catalogue({sku:'ambiguous'},'2026-12','YM'),null);
});

test('one missing item quantity uses only the remainder from a complete booked total',()=>{
  const known = {repId:'report-1',art:'OTHER',sQty:1,rQty:0,cogs:75,rev:100};
  const missing = {repId:'report-1',art:'TARGET',sQty:0,rQty:0,rev:500,missingQuantity:true,operationDate:'2026-11-11'};
  const priced = (_index,row)=>row.art==='TARGET' ? {rub:50} : {};
  const read = costReader([known,missing],priced);
  const entry = {...report,sQty:3,rQty:0,ret:0,partialDetails:['cogs']};
  assert.equal(read(entry).value,17500);
  assert.equal(read(entry).incomplete,false);
  assert.equal(read.dated(entry,missing),10000);
  const unknown = {...entry,partialDetails:['sQty','cogs']};
  assert.equal(read(unknown).value,7500);
  assert.equal(read(unknown).incomplete,true);
  assert.equal(read.dated(unknown,missing),null);
  const twoMissing = costReader([known,missing,{...missing,rev:50}],priced);
  assert.equal(twoMissing(entry).value,7500);
  assert.equal(twoMissing(entry).incomplete,true);
});

test('a dated signed book entry stays visible when a complete monthly cost cannot be allocated to its items',()=>{
  const item = Object.freeze({repId:'report-1',art:'sku',operationDate:'2026-11-10',missingQuantity:true,cogs:0,cost:'−250,75'});
  const entry = Object.freeze({...report,cogs:600});
  const read = costReader([item],()=>assert.fail('explicit item cost must take priority over catalog'));
  const {value,incomplete,datedIncomplete} = read(entry);
  assert.deepEqual({value,incomplete,datedIncomplete},{value:60000,incomplete:false,datedIncomplete:true});
  assert.equal(read.dated(entry,item),-25075);
});

test('a report with one identified SKU and validated quantities may use catalog cost without fabricating a dated row',()=>{
  const read = costReader([],(_index,item)=>item.art==='ONE' ? {rub:300} : {});
  const entry = Object.freeze({...report,article:'ONE',sQty:3,rQty:1});
  assert.equal(read(entry).value,60000);
  assert.equal(read(entry).incomplete,false);
  assert.equal(read(entry).datedIncomplete,true);
  assert.equal(read.dated(entry,entry),null);
  assert.equal(read({...entry,article:'',name:'Отчёт № 1'}).incomplete,true);
  assert.equal(read({...entry,rQty:null}).incomplete,true);
  assert.equal(read({...entry,sQty:0,rQty:0}).incomplete,true);
});

test('legacy negative net quantity and signed returns preserve the return cost direction',()=>{
  const item = {repId:'report-1',art:'TEST',q:-1,rq:-2};
  const entry = {...report,sQty:1,rQty:2};
  const read = costReader([item],()=>({rub:120}));
  assert.equal(read(entry).value,-12000);
  assert.equal(read(entry).incomplete,false);
});

test('checked financial reports price verified net quantities despite legacy gross and return zero placeholders',()=>{
  const sale = Object.freeze({repId:'report-1',article:'SALE',sQty:0,rQty:0,sold:3,rev:800,cogs:0,operationDate:'2026-10-31'});
  const refund = Object.freeze({repId:'report-1',sellerSku:'RETURN',netQuantity:-1,rev:-200,cogs:0,operationDate:'2026-11-01'});
  const read = costReader([sale,refund],(_index,row)=>row.art ? {usd:'2,125'} : {},
    month=>month==='2026-10' ? 80 : 100);
  for (const mp of ['WB','OZON','YM']) {
    const entry = Object.freeze({...report,mp,sQty:3,rQty:1,checked:true,source:'marketplace-csv'});
    assert.equal(read(entry).value,29750);
    assert.equal(read(entry).incomplete,false);
    assert.equal(read.dated(entry,sale),51000);
    assert.equal(read.dated(entry,refund),-21250);
    assert.equal(read({...entry,sQty:4}).incomplete,true);
  }
});

test('positive realization does not turn legacy empty quantity into a genuine zero-cost line',()=>{
  const priced = (_index,row)=>row.art ? {rub:200} : {};
  const item = {repId:'report-1',article:'ONE',sQty:0,rQty:0,rev:600,cogs:0,hasCost:true};
  const read = costReader([item],priced);
  assert.equal(read({...report,sQty:null,rQty:0,ret:0}).incomplete,true);
  const exact = {...report,sQty:2,rQty:0,ret:0};
  assert.equal(read(exact).value,40000);
  assert.equal(read(exact).incomplete,false);
  assert.equal(read.dated(exact,item),40000);
});

test('native Ozon SKU matches a scoped marketplace article before any unrelated physical barcode',()=>{
  const account = {orders:[{posting_number:'p-1',sku:'123',offerId:'OZ-ARTICLE'}]};
  const read = costReader([],(_index,row)=>row.art==='OZ-ARTICLE' ? {rub:'1 200,50'} :
    row.bc==='123' ? {rub:7} : {},()=>80,{erp:{marketplaceApi:{accounts:{'["org","OZON","77"]':account}}}});
  const item = {bc:'00OZN123',sku:'123',operationRef:'p-1',org:'org',marketplaceShop:'["org","OZON","77"]'};
  assert.equal(read.catalogue(item,'2026-11','OZON'),1200.5);
  assert.equal(read.catalogue({...item,marketplaceShop:'["org","OZON","88"]'},'2026-11','OZON'),null);
  assert.equal(read.catalogue({bc:'123'},'2026-11','WB'),7);
});

test('model costs fall back to the canonical dated price without replacing the original dated price',()=>{
  const original = {art:'OLD',bc:'123',usd:0};
  const index = {byExact:new Map([['123',original]]),byClean:new Map(),byYmVariant:new Map(),
    byYmModel:new Map([['old',{first:original,costs:new Set()}]]),fNames:{},period:'2026-11'};
  const prices = new Map([['NEW:2026-11',200]]);
  const window = {
    normStr:value=>String(value ?? '').trim(),normKey:value=>String(value ?? '').trim().toLowerCase(),
    num:value=>Number(value)||0,marketplaceArticleKey:value=>String(value).toLowerCase(),
    canonicalDirectoryModel:article=>article==='OLD' ? 'NEW' : article,
    directoryModelRubCost:(article,month)=>prices.get(article+':'+month),
    directoryModelCost:(article,month)=>prices.has(article+':'+month) ? prices.get(article+':'+month)/80 : undefined,
    canonicalMarketVariant:value=>value
  };
  const resolve = runInNewContext(`const ymSkuKey = value=>window.normStr(value).toLowerCase();
      const marketVariantValue = value=>window.normStr(value);
      const marketProductKey = ()=>'';
    `+section('  window.resolveMarketplaceMeta = function','  let liveAbcSelection')+
    '\nwindow.resolveMarketplaceMeta',{window});
  const lookup = month=>{
    const {art,rub} = resolve(index,'123','OLD','Example','','OZON',month);
    return {art,rub};
  };
  assert.deepEqual(lookup('2026-11'),{art:'NEW',rub:200});
  assert.deepEqual(lookup('2026-10'),{art:'NEW',rub:undefined});
  prices.set('OLD:2026-11',150);
  assert.deepEqual(lookup('2026-11'),{art:'NEW',rub:150});
});
