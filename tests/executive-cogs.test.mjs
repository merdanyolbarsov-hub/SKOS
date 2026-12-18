import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import '../marketplace-finance-period.js';
import {parseSummaryMoney} from '../summary-accounting.mjs';

const app = readFileSync(new URL('../app.js',import.meta.url),'utf8');
const section = (start,end)=>app.slice(app.indexOf(start),app.indexOf(end,app.indexOf(start)+start.length));
const report = {id:'report-1',per:'2026-11',mp:'OZON',source:'marketplace-api',rev:600,ret:100,sQty:2,rQty:1,cogs:0};

function costReader(items,resolveImportedMarketplaceItem = ()=>({}),getAccountingRate=()=>80) {
  const window = {
    db:{itemSales:items},reportPeriod:row=>row.per,
    num:value=>Number(value)||0,buildSkuIndex:()=>({}),
    resolveImportedMarketplaceItem,getAccountingRate,marketplaceFinanceScope:globalThis.marketplaceFinanceScope,
    skosSummaryPeriod:{parseSummaryMoney}
  };
  const declarations = `const reportDocumentAmounts = ()=>({});
    const verificationCents = value=>Math.round(value*100);
  `;
  return runInNewContext(declarations+
    section('  const reportItemId','  window.reportQuantities')+
    section('  const executiveAmount','  function executiveReportStats')+
    '\nexecutiveReportCosts()', {window});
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
    ['000508','OZN-JACKET','2026-10',market],['','OZN-JACKET','2026-11',market]
  ]));
  assert.equal(items[0].cogs,0);
  assert.equal(items[1].cogs,undefined);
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
