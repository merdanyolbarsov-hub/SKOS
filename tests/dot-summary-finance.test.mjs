import assert from 'node:assert/strict';
import test from 'node:test';
import {buildDotSummary,buildDotFallback,dotBusinessDate} from '../dot-summary-finance.mjs';
import '../report-quantities.js';

const reasons = globalThis.skosReportQuantities.returnReasons;
const all = {year:'ALL',month:'ALL',org:'ALL',market:'ALL',scheme:'ALL'};
const scope = {...all,year:'2027',month:'01'};
const amounts = {orders:12,orderedUnits:15,orderedBuyerRub:3000,rev:2600,ret:400,sQty:13,rQty:2,
  com:240,log:120,adv:40,cogs:800,storage:0,penalties:0,other:0,
  tax:100,operatingExpenses:60,pay:1800,payoutAdjustments:0,taxPaid:0,receivedPayout:500};
const wy = {mp:'WB',org:'ООО Тест',scheme:'FBO',values:amounts,returnReasons:[{reason:'Не подошёл размер',qty:1}]};
const batch = (date,slot,rows)=>({date,slot,payload:{version:1,rows}});
const options = {scope,today:'2027-01-03',reasons};

test('DOT replaces each day with its latest interval and balances the existing Summary metrics',()=>{
  const early = {...wy,values:{...amounts,rev:200,ret:0,sQty:1,rQty:0},returnReasons:[]};
  const second = {...wy,mp:'OZON',org:'ООО Другой',scheme:'FBS',returnReasons:[{reason:'Не подошёл размер',qty:2}]};
  const snapshots = [batch('2027-01-02',21,[wy,second]),batch('2027-01-02',0,[early]),batch('2027-01-03',6,[wy])];
  const dashboard = buildDotSummary(snapshots,options);
  const finance = dashboard.finance;
  assert.equal(finance.actualOrders.amount.value,9000);
  assert.equal(finance.actualOrders.units.value,45);
  assert.equal(finance.actualOrders.count.value,36);
  assert.equal(finance.netRevenue,6600);
  assert.equal(finance.reportedNetUnits,33);
  assert.equal(finance.returns,1200);
  assert.equal(finance.reportedReturnUnits,6);
  assert.deepEqual(finance.returnReasons,[
    {reason:'Не подошёл размер',quantity:4,share:4*100/6},
    {reason:reasons.unreported,quantity:2,share:2*100/6}
  ]);
  assert.equal(finance.marketplaceExpenses,1200);
  assert.equal(finance.expectedPayout,5400);
  assert.equal(finance.receivedPayout,1500);
  assert.equal(finance.cost,2400);
  assert.equal(finance.netProfit,null); // current interval is preliminary, not closed profit
  assert.equal(finance.operatingSource,'dot');
  assert.equal(finance.provisional,true);
  assert.deepEqual(finance.accountingIssues,[]);
  assert.equal(dashboard.todayFinance.reportedReturnUnits,2);
  assert.equal(dashboard.readMonths()[0].finance.netProfit,finance.netProfit);
});

test('DOT isolates period, marketplace, aliases and scheme, and marks missing scopes without implying zero',()=>{
  const oz = {...wy,mp:'OZON',org:'ИП Другой',scheme:'FBS'};
  const ym = {...wy,mp:'YM',scheme:undefined};
  const rows = [batch('2026-12-31',21,[wy]),batch('2027-01-01',21,[wy,oz,ym]),batch('2027-01-03',21,[oz])];
  const filter = {...all,from:'2027-01-01',through:'2027-01-02',org:'Тест',market:'WB',scheme:'FBO'};
  const choose = extra=>buildDotSummary(rows,{...options,scope:{...filter,...extra},
    resolveOrg:value=>value.replace(/^ООО /u,'')});
  assert.equal(choose({}).finance.returns,400);
  assert.equal(choose({}).finance.coverageMissing,true);
  assert.match(choose({}).financeNote,/Дней без данных по фильтру · 1/u);
  assert.equal(choose({}).todayFinance.actualOrders.count.value,null);
  assert.equal(choose({market:'YM'}).finance.schemeUnknown,true);
  assert.equal(choose({market:'YM'}).finance.netRevenue,null);
  assert.equal(choose({market:'YM',scheme:'ALL'}).finance.netRevenue,2200);
  assert.equal(choose({market:'OZON',org:'ИП Другой',scheme:'FBS'}).finance.expectedPayout,1800);
  assert.equal(choose({from:'2026-12-01',through:'2026-12-30'}),null);
});

test('DOT computes net from matched inputs, preserves known zero and respects taxation mode and Moscow date',()=>{
  const first = {...wy,values:{...amounts,tax:0,cogs:0}};
  const second = {...wy,values:{rev:700,orders:2,sQty:2},returnReasons:[]};
  const reports = [batch('2027-01-01',21,[first]),batch('2027-01-02',21,[second])];
  const data = buildDotSummary(reports,{...options,scope:{...scope,from:'2027-01-01',through:'2027-01-02'},mode:'MP'}).finance;
  assert.equal(data.grossSales,3300);
  assert.equal(data.netRevenue,2200);
  assert.equal(data.fieldPartial.netRevenue,true);
  assert.equal(data.cost,0);
  assert.equal(data.costIncomplete,true);
  assert.equal(data.tax,0);
  assert.equal(data.operatingExpenses,0);
  assert.equal(data.netProfit,null); // missing financial fields cannot be interpreted as zero
  assert.equal(dotBusinessDate(new Date('2026-12-31T21:05:00Z')),'2027-01-01');
});

test('separate Ozon store filters, incomplete combined coverage, seller value, classified profit',()=>{
  const a={mp:'OZON',org:'ООО «Скос»',shop:'3382282',values:{...amounts,orderedSellerRub:5500,payoutAdjustments:700,pay:2500,incomeAdjustments:600}};
  const b={mp:'OZON',org:'MSKOS FASHION',shop:'189791',values:{...amounts,orders:3,orderedSellerRub:1500}};
  const rows=[batch('2027-01-01',21,[a,b])];
  const filter={...all,from:'2027-01-01',through:'2027-01-01',market:'OZON',explicitShop:true};
  const choose=shop=>buildDotSummary(rows,{...options,scope:{...filter,shop}});
  assert.equal(choose('3382282').finance.actualOrders.count.value,12);
  assert.equal(choose('3382282').finance.actualOrders.sellerAmount.value,5500);
  assert.equal(choose('3382282').finance.expectedPayout,2500);
  assert.equal(choose('3382282').finance.netProfit,1440);
  assert.deepEqual(choose('3382282').finance.accountingIssues,[]);
  assert.equal(choose('189791').finance.actualOrders.count.value,3);
  assert.equal(choose('189791').finance.netProfit,840);
  assert.equal(choose('721932').finance.actualOrders.count.value,null);
  assert.equal(choose('ALL').finance.actualOrders.count.value,15);
  assert.equal(choose('ALL').finance.coverageMissing,true);
  assert.equal(choose('ALL').finance.netProfit,null);
  assert.match(choose('ALL').financeNote,/магазинам\/датам: 1/);
  const noClass={...a,values:{...a.values}};delete noClass.values.incomeAdjustments;
  const unclassified=buildDotSummary([batch('2027-01-01',21,[noClass])],{...options,scope:{...filter,shop:'3382282'}}).finance;
  assert.equal(unclassified.netProfit,null);
  assert.equal(unclassified.expectedPayout,2500);
});

test('empty all-account dashboard shows the three verified Ozon stores without masking legacy results or other markets',()=>{
  const rows=['3382282','189791','721932'].map(shop=>({mp:'OZON',org:'ООО Тест',shop,values:amounts}));
  const data=[batch('2027-01-01',21,rows)];
  const filter={...all,from:'2027-01-01',through:'2027-01-01'};
  const select=(extra={},finance={})=>buildDotFallback(data,{...options,scope:{...filter,...extra},legacyFinance:finance});
  assert.equal(select().finance.actualOrders.amount.value,9000);
  assert.equal(select().finance.expectedPayout,5400);
  assert.match(select().financeNote,/только 3 магазина Ozon/);
  assert.equal(select({market:'WB'}),null);
  assert.equal(select({org:'ООО Тест'}),null);
  assert.equal(select({scheme:'FBS'}),null);
  assert.equal(select({},{available:true}),null);
  assert.equal(select({},{actualOrders:{source:'api'}}),null);
  assert.equal(select({},{tax:100}),null);
  assert.equal(select({from:'2026-12-01',through:'2026-12-31'}),null);
  assert.equal(select({},{available:false,actualOrders:{source:''}}).finance.expectedPayout,5400);
});
