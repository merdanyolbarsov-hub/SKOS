import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const app = readFileSync(new URL('../app.js',import.meta.url),'utf8');
const section = (start,end)=>app.slice(app.indexOf(start),app.indexOf(end,app.indexOf(start)+start.length));
const report = {id:'report-1',per:'2026-11',mp:'OZON',source:'marketplace-api',rev:600,ret:100,sQty:2,rQty:1,cogs:0};

function costReader(items,resolveImportedMarketplaceItem = ()=>({})) {
  const window = {
    db:{itemSales:items},reportPeriod:row=>row.per,
    num:value=>Number(value)||0,buildSkuIndex:()=>({}),
    resolveImportedMarketplaceItem,getAccountingRate:()=>80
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
  const item = {rId:' report-1 ',sQty:2,rQty:1,cogs:0};
  const read = costReader([item],()=>({rub:120}));
  assert.equal(read(report).value,12000);
  assert.equal(read.dated(report,item),12000);
  const archive = {...report,source:'sheets-2026',cogs:90};
  assert.equal(read(archive).value,9000);
  assert.equal(read.dated(archive,item),null);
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
