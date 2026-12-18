import assert from 'node:assert/strict';
import test from 'node:test';
import {buildDotSummary,dotBusinessDate} from '../dot-summary-finance.mjs';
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
  assert.equal(finance.netProfit,2520);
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
  assert.equal(data.netProfit,1800);
  assert.equal(dotBusinessDate(new Date('2026-12-31T21:05:00Z')),'2027-01-01');
});
