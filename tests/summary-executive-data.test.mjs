import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildSummaryChartData} from '../summary-chart-data.mjs';
import {buildExecutiveSummary} from '../summary-executive-data.mjs';

const finance = (stats = {},options = {})=>({period:'2026-04',
  stats:{grossSales:1000,ret:100,rev:900,mpFee:400,ads:50,log:100,com:250,cogs:300,...stats},
  coverage:{available:true},...options});
const charge = (fields = {})=>({taxRecorded:true,tax:0,expenses:0,scopedRevenue:900,totalRevenue:900,fullScope:true,...fields});
const executive = (rows,metric = finance())=>buildExecutiveSummary(buildSummaryChartData({current:metric}),()=>rows).current;
const stage = (row,id)=>row.waterfall.find(value=>value.id===id);

test('booked tax remains zero after close and net profit subtracts operating expenses',()=>{
  const row = executive([charge({closed:true,expenses:35.2})]);
  assert.equal(row.tax,0);
  assert.equal(row.taxReserveMonths,0);
  assert.equal(row.operatingExpenses,35.2);
  assert.equal(row.netProfit,164.8);
  assert.equal(row.netMargin,164.8/900*100);
  assert.equal(stage(row,'taxAndExpenses').to,164.8);
  assert.equal(stage(row,'netProfit').value,164.8);
});

test('open months with zero booked tax reserve 6 percent, while closed months report only booked tax',()=>{
  const open = executive([charge({closed:false,tax:0})]);
  assert.equal(open.tax,54);
  assert.equal(open.taxReserve,54);
  assert.equal(open.netProfit,146);
  const closed = executive([charge({closed:true,taxRecorded:false})]);
  assert.equal(closed.tax,0);
  assert.equal(closed.taxReserve,0);
  assert.equal(closed.netProfit,200);
});

test('the summary can use only recorded taxes and omit an unbooked reserve',()=>{
  const open = executive([charge({closed:false,taxRecorded:false,bookedTaxesOnly:true})]);
  assert.equal(open.tax,0);
  assert.equal(open.taxReserve,0);
  assert.equal(open.netProfit,200);
});

test('an explicitly verified report subset remains visible under incomplete period coverage',()=>{
  const metric = finance({}, {coverage:{available:true,missing:1,financeSubset:true}});
  const data = buildSummaryChartData({current:metric,previous:finance()});
  const {current,comparison} = buildExecutiveSummary(data,()=>[charge({tax:50})]);
  assert.equal(current.partial,true);
  assert.equal(current.netProfit,150);
  assert.equal(current.netMargin,150/900*100);
  assert.equal(comparison.netProfit.delta,null);
});

test('reserve uses the positive full net revenue for each organization and month',()=>{
  const row = executive([
    charge({taxRecorded:false,expenses:50,scopedRevenue:700}),
    charge({taxRecorded:true,tax:34.15,expenses:11,scopedRevenue:250}),
    charge({taxRecorded:false,scopedRevenue:-50})
  ]);
  assert.equal(row.taxReserve,42);
  assert.equal(row.taxReserveMonths,2);
  assert.equal(row.tax,76.15);
  assert.equal(row.operatingExpenses,61);
  assert.equal(row.netProfit,62.85);
});

test('a filtered scope allocates confirmed organizational charges using the same month total',()=>{
  const row = executive([charge({tax:130,expenses:45,fullScope:false,totalRevenue:1200})]);
  assert.equal(row.tax,97.50);
  assert.equal(row.operatingExpenses,33.75);
  assert.equal(row.netProfit,68.75);
  assert.equal(row.expensesAllocated,true);
  const incomplete = executive([charge({tax:130,expenses:45,fullScope:false,totalRevenue:1200,totalRevenueComplete:false})]);
  assert.equal(incomplete.tax,null);
  assert.equal(incomplete.netProfit,null);
  assert.equal(incomplete.profitBeforeUnallocatedCharges,200);
  assert.equal(incomplete.chargeIncomplete,true);
});

test('signed sales corrections do not distort documented nonnegative allocation weights',()=>{
  const selected = executive([charge({tax:130,expenses:45,fullScope:false,totalRevenue:800,
    allocationRevenue:900,allocationTotalRevenue:900,closed:true})]);
  assert.equal(selected.netProfit,25);
  assert.equal(selected.allocationEstimated,false);
  const refund = executive([charge({tax:130,expenses:45,fullScope:false,scopedRevenue:-100,totalRevenue:800,
    allocationRevenue:0,allocationTotalRevenue:900,closed:true})],finance({rev:-100}));
  assert.equal(refund.tax,0);
  assert.equal(refund.operatingExpenses,0);
  assert.equal(refund.netProfit,-800);
  assert.equal(refund.netMargin,null);
});

test('cumulative allocation partitions booked charges without losing a kopeck',()=>{
  const tax = [0,1,2].map(allocationBeforeRevenue=>executive([charge({tax:1,fullScope:false,closed:true,
    allocationRevenue:1,allocationTotalRevenue:3,allocationBeforeRevenue})]).tax);
  assert.deepEqual(tax,[0.33,0.34,0.33]);
});

test('open reserve is pooled per organization and then allocated to scopes without losing a kopeck',()=>{
  const pooled = executive([charge({taxRecorded:false,closed:false,scopedRevenue:20000.16})],finance({rev:20000.16}));
  const allocated = [0,10000.08].map(before=>executive([charge({taxRecorded:false,closed:false,fullScope:false,
    scopedRevenue:10000.08,totalRevenue:20000.16,allocationRevenue:10000.08,allocationTotalRevenue:20000.16,
    allocationSlices:[{before,weight:10000.08}]})],finance({rev:10000.08})).tax);
  assert.equal(pooled.tax,1200.01);
  assert.deepEqual(allocated,[600.01,600]);
  const signedPool = {taxRecorded:false,closed:false,fullScope:false,totalRevenue:500,allocationTotalRevenue:1000};
  const positive = executive([charge({...signedPool,scopedRevenue:1000,allocationRevenue:1000})],finance({rev:1000}));
  const loss = executive([charge({...signedPool,scopedRevenue:-500,allocationRevenue:0})],finance({rev:-500}));
  assert.equal(positive.tax,30);
  assert.equal(loss.tax,0);
});

test('a selected scheme can occupy disjoint allocation slices across marketplaces',()=>{
  const taxFor = slices=>executive([charge({tax:0.01,closed:true,fullScope:false,allocationRevenue:2,allocationTotalRevenue:4,
    allocationSlices:slices})]).tax;
  assert.deepEqual([
    taxFor([{before:0,weight:1},{before:2,weight:1}]),
    taxFor([{before:1,weight:1},{before:3,weight:1}])
  ],[0,0.01]);
  assert.equal(taxFor([{before:0,weight:1},{before:0,weight:1}]),null);
  assert.equal(taxFor([{before:0,weight:1}]),null);
});

test('only an authorized confirmed subset can estimate allocation, and estimates cannot create exact deltas',()=>{
  const data = buildSummaryChartData({current:finance(),previous:finance({}, {period:'2026-03'})});
  const known = charge({tax:120,expenses:40,fullScope:false,totalRevenueComplete:false,closed:true});
  assert.equal(executive([{...known,allowProvisionalAllocation:true}]).netProfit,null);
  const weighted = {...known,allocationRevenue:900,allocationTotalRevenue:1200};
  assert.equal(executive([weighted]).netProfit,null);
  const result = buildExecutiveSummary(data,row=>[row.period==='2026-04' ? {...weighted,allowProvisionalAllocation:true} : charge({closed:true})]);
  assert.equal(result.current.netProfit,80);
  assert.equal(result.current.allocationEstimated,true);
  assert.match(stage(result.current,'taxAndExpenses').note,/доступным отчётам/);
  assert.equal(result.comparison.netProfit.delta,null);
});

test('missing item costs leave a marked subtotal and do not establish net profit',()=>{
  const incompleteCost = executive([charge({tax:25})],finance({cogs:0},{costIncomplete:true}));
  assert.equal(incompleteCost.tax,25);
  assert.equal(incompleteCost.netProfit,null);
  assert.equal(incompleteCost.profitBeforeUnallocatedCharges,475);
  assert.equal(incompleteCost.netMargin,null);
  assert.equal(incompleteCost.fieldPartial.netProfit,true);
  assert.equal(incompleteCost.costIncomplete,true);
  assert.equal(stage(incompleteCost,'cost').value,null);
  assert.match(stage(incompleteCost,'cost').note,/частично/);
  assert.equal(executive([charge()],finance({}, {coverage:{available:true,missing:1}})).netProfit,null);
  assert.equal(executive([charge({scopedRevenue:800})]).netProfit,null);
  assert.equal(executive([]).netProfit,null);
});

test('waterfall reconciles revenue adjustments, signed costs, and missing commission breakdown',()=>{
  const documented = finance({rev:907},{expenseDetails:{commission:190,storage:20,other:40}});
  const row = executive([charge({tax:50,expenses:12,scopedRevenue:907})],documented);
  assert.equal(stage(row,'returns').value,-100);
  assert.equal(stage(row,'returns').share,-100/907*100);
  assert.equal(stage(row,'revenueAdjustments').value,7);
  assert.equal(stage(row,'netRevenue').to,907);
  assert.equal(stage(row,'commission').value,-190);
  assert.equal(stage(row,'otherExpenses').value,-60);
  assert.equal(stage(row,'taxAndExpenses').to,145);
  assert.equal(stage(row,'netProfit').value,145);
  const legacy = executive([charge({tax:50,expenses:12})]);
  assert.equal(stage(legacy,'commission').value,null);
  assert.equal(stage(legacy,'otherExpenses').value,-250);
  assert.equal(stage(legacy,'taxAndExpenses').to,138);
});

test('booked payout reconciles independently of sales and retains signed fees and charges',()=>{
  const row = executive([charge({closed:true,tax:20.01,expenses:5.02})],finance({
    mpFee:100.02,com:50.02,log:60,ads:-10,cogs:300.03,expectedPayout:810,payoutAdjustments:10.02
  }));
  assert.equal(row.netRevenue,900);
  assert.equal(stage(row,'advertising').value,10);
  assert.equal(row.expectedPayout,810);
  assert.equal(row.payoutAdjustments,10.02);
  assert.equal(stage(row,'afterMarketplace').to,799.98);
  assert.equal(stage(row,'marginalProfit').to,499.95);
  assert.equal(row.netProfit,474.92);
  assert.equal(stage(row,'taxAndExpenses').to,row.netProfit);
  const incomplete = executive([charge({closed:true})],finance({expectedPayout:810,payoutPartial:true}));
  assert.equal(incomplete.expectedPayout,810);
  assert.equal(incomplete.netProfit,200);
  const feesGap = executive([charge({closed:true,tax:20})],finance({expectedPayout:810,
    feesIncomplete:true,partialAfterMarketplace:520,partialMarginalProfit:220}));
  assert.equal(feesGap.marginalProfit,null);
  assert.equal(feesGap.profitBeforeUnallocatedCharges,200);
  assert.equal(feesGap.netProfit,null);
  assert.equal(feesGap.fieldPartial.netProfit,true);
});

test('booked journal costs are retained for a month without financial reports',()=>{
  const row = executive([charge({closed:true,tax:25,expenses:15,scopedRevenue:0})],
    finance({}, {coverage:{available:false}}));
  assert.equal(row.journalOnly,true);
  assert.equal(row.available,true);
  assert.equal(row.tax,25);
  assert.equal(row.operatingExpenses,15);
  assert.equal(row.netProfit,null);
});

test('unknown itemized fees stay in the known marketplace expenses residual',()=>{
  const metric = finance({ads:null,log:null,com:null});
  const row = executive([charge({tax:50,expenses:12})],metric);
  assert.equal(stage(row,'advertising').value,null);
  assert.equal(stage(row,'logistics').value,null);
  assert.equal(stage(row,'otherExpenses').value,-400);
  assert.equal(stage(row,'otherExpenses').to,500);
  assert.equal(stage(row,'netProfit').value,138);
});

test('exec charts return signed comparisons and shares only for complete profit evidence',()=>{
  const wb = finance({}, {market:'WB'}), ozon = finance({}, {market:'OZON'});
  const previous = finance({rev:700},{period:'2026-03'});
  const company = finance({grossSales:2000,ret:200,rev:1800,mpFee:800,ads:100,log:200,com:500,cogs:600},{market:'ALL'});
  const chart = buildSummaryChartData({current:company,company,previous,periods:[company],previousPeriods:[previous],
    markets:[wb,ozon],previousMarkets:[{...previous,market:'WB'}]});
  const result = buildExecutiveSummary(chart,row=>[charge({tax:row.period==='2026-03' ? 30 : row.market==='ALL' ? 20 : 10,
    scopedRevenue:row.netRevenue})]);
  assert.equal(result.current.netProfit,380);
  assert.equal(result.previous.netProfit,-30);
  assert.equal(result.comparison.netProfit.delta,410);
  assert.equal(result.comparison.netProfit.ratio,410/30*100);
  assert.equal(result.periods[0].comparison.netProfit.delta,410);
  assert.equal(result.marketplaces[0].displayProfit,190);
  assert.equal(result.marketplaces[0].profitShare,50);
  assert.equal(result.marketplaces[0].profitSharePartial,false);
  assert.equal(result.marketplaces[0].comparison.netProfit.delta,220);
  assert.equal(result.marketDonuts.netProfit.drawable,true);
  assert.equal(result.marketDonuts.netProfit.partial,false);
  assert.deepEqual(result.marketDonuts.netProfit.parts.map(part=>part.share),[50,50]);
});
