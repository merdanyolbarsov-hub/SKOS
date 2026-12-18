import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildSummaryChartData} from '../summary-chart-data.mjs';

function finance(stats = {}, scope = {}) {
  return {
    stats:{grossSales:1000,ret:100,rev:900,mpFee:400,ads:50,log:120,com:230,cogs:300,...stats},
    coverage:{available:true},...scope
  };
}

test('financial ratios and marginal profit follow the selected report amounts',()=>{
  const {current,comparison} = buildSummaryChartData({
    current:finance(),previous:finance({rev:850,mpFee:360,cogs:320})
  });
  assert.equal(current.netShare,90);
  assert.equal(current.returnRate,10);
  assert.equal(current.expenseRate,400/900*100);
  assert.equal(current.advertisingRate,50/900*100);
  assert.equal(current.costRate,300/900*100);
  assert.equal(current.marginalProfit,200);
  assert.equal(current.margin,200/900*100);
  assert.deepEqual(comparison.marginalProfit,{current:200,previous:170,delta:30,ratio:30/170*100,knownPrior:true});
});

test('no report stays unknown, while an available report recognizes known costs including zero',()=>{
  const noReport = finance({}, {coverage:{available:false,missing:1}});
  const empty = finance({}, {coverage:{available:true,empty:true}});
  const incomplete = finance({cogs:null}, {costIncomplete:true});
  const knownSubset = finance({cogs:-56.75}, {costIncomplete:true});
  const {periods,comparison} = buildSummaryChartData({periods:[noReport,empty,incomplete,knownSubset],current:incomplete,previous:empty});
  assert.equal(periods[0].netRevenue,null);
  assert.equal(periods[0].cost,null);
  assert.equal(periods[0].marginalProfit,null);
  assert.equal(periods[1].netRevenue,0);
  assert.equal(periods[1].marginalProfit,0);
  assert.equal(periods[1].margin,null);
  assert.equal(periods[2].cost,0);
  assert.equal(periods[2].costRate,null);
  assert.equal(periods[2].netRevenue,900);
  assert.equal(periods[2].marginalProfit,null);
  assert.equal(periods[2].partialMarginalProfit,500);
  assert.equal(periods[2].costIncomplete,true);
  assert.equal(periods[3].cost,-56.75);
  assert.equal(periods[3].marginalProfit,null);
  assert.equal(periods[3].partialMarginalProfit,556.75);
  assert.deepEqual(comparison.marginalProfit,{current:null,previous:0,delta:null,ratio:null,knownPrior:true});
});

test('monthly charts use each series gross denominator and suppress partial deltas',()=>{
  const periods = [finance({}, {period:'2026-01',fullLabel:'Январь 2026',selected:true}),
    finance({grossSales:3000}, {coverage:{available:true,missing:1}}),
    finance({}, {future:true,coverage:{available:false}})];
  const previousPeriods = [finance({grossSales:2000}),finance({grossSales:2000}),null];
  const data = buildSummaryChartData({periods,previousPeriods});
  assert.deepEqual(data.periods.map(row=>row.grossShare),[25,75,null]);
  assert.deepEqual(data.previousPeriods.map(row=>row?.grossShare ?? null),[50,50,null]);
  assert.equal(data.periods[0].grossSharePartial,true);
  assert.equal(data.periods[0].selected,true);
  assert.equal(data.periods[0].fullLabel,'Январь 2026');
  assert.equal(data.periods[0].year,'2026');
  assert.equal(data.periods[0].month,'01');
  assert.equal(data.periods[0].comparison.grossSales.delta,-1000);
  assert.equal(data.periods[1].comparison.grossSales.delta,null);
});

test('a report spanning schemes flags a selected known subset even when other sources are available',()=>{
  const partial = finance({}, {coverage:{available:true,financeSubset:true,schemeUnknown:true}});
  const result = buildSummaryChartData({current:partial,previous:finance(),markets:[partial]});
  assert.equal(result.current.partial,true);
  assert.equal(result.current.financeSubset,true);
  assert.equal(result.current.netRevenue,900);
  assert.equal(result.comparison.netRevenue.delta,null);
});

test('expense detail reconciles through a signed residual without double counting commission',()=>{
  const data = buildSummaryChartData({current:finance({}, {expenseDetails:{
    commission:110,storage:{total:40},penalties:20,other:90
  }})});
  const {total,parts,donut} = data.expenses;
  assert.equal(total,400);
  assert.deepEqual(parts.map(part=>[part.id,part.value]),[
    ['advertising',50],['logistics',120],['commission',110],['storage',40],['penalties',20],['other',90],['adjustment',-30]
  ]);
  assert.equal(parts.reduce((sum,part)=>sum+part.value,0),total);
  assert.equal(donut.drawable,false);
  assert.equal(donut.reason,'negative');
  assert.equal(donut.parts.at(-1).share,-30/900*100);
  assert.equal(donut.parts.at(-1).expenseShare,null);
});

test('unavailable expense detail uses the published services subtotal and keeps confirmed zero amounts',()=>{
  const {expenses} = buildSummaryChartData({current:finance({mpFee:230,ads:0,log:0})});
  assert.deepEqual(expenses.parts.map(part=>[part.id,part.value,part.share,part.expenseShare]),[
    ['advertising',0,0,0],['logistics',0,0,0],['commission',230,230/900*100,100],['other',0,0,0]
  ]);
  assert.equal(expenses.donut.drawable,true);
  const partial = buildSummaryChartData({current:finance({}, {expenseDetails:{commission:{total:110,partial:true}}})});
  assert.equal(partial.expenses.donut.drawable,false);
  assert.equal(partial.expenses.donut.reason,'incomplete');
});

test('a confirmed fee total without advertising and logistics detail keeps those categories unknown',()=>{
  const {current,expenses} = buildSummaryChartData({current:finance({mpFee:230,ads:0,log:0},{expenseDetails:{
    advertising:{total:null},logistics:{total:null},commission:{total:null}
  }})});
  assert.equal(current.marketplaceExpenses,230);
  assert.equal(current.marginalProfit,370);
  assert.equal(current.advertising,null);
  assert.equal(current.advertisingRate,null);
  assert.equal(current.logistics,null);
  assert.deepEqual(expenses.parts.map(part=>[part.id,part.value]),[
    ['advertising',null],['logistics',null],['commission',null],['unallocated',230]
  ]);
});

test('mixed reporting keeps verified nonzero expense subtotals and flags an incomplete split',()=>{
  const {current,expenses} = buildSummaryChartData({current:finance({mpFee:400},{expenseDetails:{
    advertising:{total:50,partial:true},logistics:{total:0,partial:true},commission:{total:120,partial:true},
    storage:{total:10}
  }})});
  assert.equal(current.advertisingRate,null);
  assert.equal(current.logistics,null);
  assert.deepEqual(expenses.parts.map(part=>[part.id,part.value,part.sourcePartial]),[
    ['advertising',50,true],['logistics',null,true],['commission',120,true],['storage',10,false],['unallocated',220,false]
  ]);
  assert.equal(expenses.parts.reduce((sum,part)=>sum+(part.value ?? 0),0),400);
  const complete = buildSummaryChartData({current:finance({mpFee:230,ads:0,log:0},{expenseDetails:{
    advertising:{total:0},logistics:{total:0}
  }})});
  assert.equal(complete.current.advertisingRate,0);
  assert.equal(complete.current.logistics,0);
});

test('a selected marketplace preserves company shares without drawing other marketplaces as zero',()=>{
  const company = finance({grossSales:2000,rev:1800,mpFee:800,cogs:600});
  const current = finance({}, {market:'WB',label:'Wildberries'});
  const previous = finance({rev:850,mpFee:360,cogs:320}, {market:'WB'});
  const {marketplaces,marketDonuts} = buildSummaryChartData({company,markets:[current],
    previousMarkets:[finance({}, {market:'OZON'}),previous]});
  assert.equal(marketplaces[0].revenueShare,50);
  assert.equal(marketplaces[0].profitShare,50);
  assert.equal(marketplaces[0].previousProfit,170);
  assert.equal(marketplaces[0].profitDelta,30);
  assert.equal(marketDonuts.netRevenue.drawable,false);
  assert.equal(marketDonuts.netRevenue.reason,'incomplete');
  assert.equal(buildSummaryChartData({company:current,markets:[current]}).marketDonuts.netRevenue.drawable,false);
});

test('market charts keep losses visible and draw only complete nonnegative compositions',()=>{
  const wb = finance({rev:800,mpFee:500,cogs:500}, {market:'WB'});
  const ozon = finance({rev:800,mpFee:100,cogs:100}, {market:'OZON'});
  const empty = finance({}, {market:'YM',coverage:{available:true,empty:true}});
  const data = buildSummaryChartData({markets:[wb,ozon,empty]});
  assert.deepEqual(data.marketplaces.map(row=>row.profit),[-200,600,0]);
  assert.deepEqual(data.marketDonuts.netRevenue.parts.map(part=>part.share),[50,50,0]);
  assert.equal(data.marketDonuts.marginalProfit.drawable,false);
  assert.equal(data.marketDonuts.marginalProfit.reason,'negative');
  assert.equal(buildSummaryChartData({markets:[wb,empty]}).marketDonuts.marginalProfit.reason,'nonpositive');
  const gap = finance({}, {market:'OZON',coverage:{available:false,missing:1}});
  assert.equal(buildSummaryChartData({markets:[wb,gap,empty]}).marketDonuts.netRevenue.reason,'incomplete');
  const negative = buildSummaryChartData({current:finance({rev:-100})});
  assert.equal(negative.current.marginalProfit,-800);
  assert.equal(negative.current.margin,null);
  assert.equal(negative.current.expenseRate,null);
  assert.ok(negative.expenses.parts.every(part=>part.share==null));
});
