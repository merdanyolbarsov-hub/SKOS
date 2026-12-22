import assert from 'node:assert/strict';
import {test} from 'node:test';
import {reconcileMarketplaceOrders} from '../marketplace-order-reconciliation.mjs';
import {
  combineSummaryFinancials, fullSummaryMonths, presetSummaryDates, summaryDateRange, summaryLast90Days,
  summaryFinancials, summaryMetricCards, summarySellerOrderCard, summaryOperatingFinance, summaryOrderDays, summaryOverlappingMonths,
  summaryPayout, summaryPayoutSubtotal, summaryReportedNetUnits, summaryReportedSalesSubtotal, summaryScopeRates
} from '../summary-period-data.mjs';

const fact = (value, partial = false) => ({value, partial});

test('date ranges validate real calendar days, order, and the supported reporting window', () => {
  const today = '2027-01-05';
  const crossYear = {from:'2026-12-27',through:'2027-01-03'};
  assert.deepEqual(summaryDateRange(crossYear,today),crossYear);
  assert.deepEqual(summaryDateRange({from:'2024-02-29',through:'2024-02-29'},today),
    {from:'2024-02-29',through:'2024-02-29'});

  for (const range of [
    null, {from:'2026-12-27'}, {from:'2026-12-30',through:'2026-12-29'},
    {from:'2026-02-29',through:'2026-03-01'}, {from:'2026-12-31',through:'2027-01-06'},
    {from:'2019-12-31',through:'2020-01-01'}, {from:'2026-12-1',through:'2026-12-02'}
  ]) assert.equal(summaryDateRange(range,today),null,JSON.stringify(range));
});

test('month presets stop at today and full financial periods enumerate across years', () => {
  const today = '2027-01-15';
  assert.deepEqual(presetSummaryDates('2027','ALL',today),{from:'2027-01-01',through:today});
  assert.deepEqual(presetSummaryDates('2024','02',today),{from:'2024-02-01',through:'2024-02-29'});
  assert.deepEqual(fullSummaryMonths({from:'2026-11-01',through:'2027-02-28'}),[
    {year:'2026',month:'11'}, {year:'2026',month:'12'},
    {year:'2027',month:'01'}, {year:'2027',month:'02'}
  ]);
  assert.deepEqual(fullSummaryMonths({from:'2026-11-02',through:'2027-02-28'}),[]);
  assert.deepEqual(fullSummaryMonths({from:'2026-11-01',through:'2027-02-15'}),[]);
});

test('the recent range includes its day-90 boundary and local calendar today', () => {
  assert.deepEqual(summaryLast90Days('2027-01-05'),{from:'2026-10-07',through:'2027-01-05'});
  assert.deepEqual(summaryLast90Days('2024-03-01'),{from:'2023-12-02',through:'2024-03-01'});
  assert.deepEqual(summaryLast90Days('2026-04-01'),{from:'2026-01-01',through:'2026-04-01'});
  assert.deepEqual(summaryLast90Days('2020-01-05'),{from:'2020-01-01',through:'2020-01-05'});
  assert.equal(summaryLast90Days('2026-02-29'),null);
});

test('daily filters identify all overlapping financial months without treating them as full months', () => {
  assert.deepEqual(summaryOverlappingMonths({from:'2026-12-27',through:'2027-02-03'}),[
    {year:'2026',month:'12'}, {year:'2027',month:'01'}, {year:'2027',month:'02'}
  ]);
  assert.deepEqual(summaryOverlappingMonths({from:'2027-01-17',through:'2027-01-17'}),[{year:'2027',month:'01'}]);
  for (const range of [null,{from:'2026-12-29',through:'2026-12-28'},{from:'2026-11-31',through:'2027-01-01'}]) {
    assert.deepEqual(summaryOverlappingMonths(range),[]);
  }
});

test('financial summaries retain known zero commission and distinguish provisional sources', () => {
  const metric = {available:true,netRevenue:100,cost:0,costIncomplete:true};
  const booked = summaryFinancials({...metric,parts:[{id:'commission',label:'Комиссия',value:0}]},
    {financePending:false},0);
  assert.equal(booked.commission,0);
  assert.equal(booked.expectedPayout,0);
  assert.equal(booked.provisional,false);
  assert.equal(booked.profitProvisional,true);
  assert.equal(booked.costIncomplete,true);

  const mixed = summaryFinancials({...metric,parts:[{id:'commission',label:'Комиссия и услуги',value:12.25}]},
    {financePending:true},null);
  assert.equal(mixed.commission,null);
  assert.equal(mixed.provisional,true);
  assert.equal(summaryFinancials({...metric,parts:[
    {id:'commission',label:'Комиссия',value:12.25,sourcePartial:true}
  ]}).commission,null);
});

test('month aggregation adds signed kopecks and distinguishes known subtotals from complete totals', () => {
  const first = summaryFinancials({available:true,netRevenue:0.1,returns:0,netProfit:19.99,
    parts:[{id:'commission',label:'Комиссия',value:10.23}]},{},20.31);
  const second = summaryFinancials({available:true,netRevenue:0.2,returns:0,netProfit:-20,costIncomplete:true},
    {},-10.29);
  const totals = combineSummaryFinancials([first,second]);
  assert.equal(totals.netRevenue,0.3);
  assert.equal(totals.netProfit,-0.01);
  assert.equal(totals.expectedPayout,10.02);
  assert.equal(totals.returns,0);
  assert.equal(totals.commission,10.23);
  assert.equal(totals.fieldPartial.commission,true);
  assert.equal(totals.available,true);
  assert.equal(totals.profitProvisional,true);
  assert.equal(totals.costIncomplete,true);

  const unavailable = combineSummaryFinancials([]);
  assert.equal(unavailable.available,false);
  assert.equal(unavailable.netRevenue,null);
  const complete = {...second,costIncomplete:false,profitProvisional:false,commission:-0.23};
  assert.equal(combineSummaryFinancials([first,complete]).netProfit,-0.01);
  assert.equal(combineSummaryFinancials([first,complete]).commission,10);

  for (const missing of [summaryFinancials(),{...second,provisional:true,financePending:true}]) {
    const subtotal = combineSummaryFinancials([first,missing]);
    assert.equal(subtotal.available,true);
    assert.equal(subtotal.provisional,true);
    assert.equal(subtotal.netProfit,missing.available ? -0.01 : 19.99);
    assert.equal(subtotal.commission,10.23);
    const cards = Object.fromEntries(summaryMetricCards(subtotal,null,'').map(card=>[card.id,card]));
    assert.deepEqual(cards.commission.headline,{value:10.23,unit:'rub',partial:true});
    assert.deepEqual(cards.profit.headline,{value:subtotal.netProfit,unit:'rub',partial:true});
    assert.equal(cards.profit.rate.value,missing.available ? -100/30 : 19990);
    assert.equal(cards.profit.rate.partial,true);
  }
});

test('payouts preserve signed corrections and require a verified value in every report', () => {
  assert.equal(summaryPayout([{expectedPayout:'10.01'},{expectedPayout:0.09},{expectedPayout:-1.05}]),9.05);
  assert.equal(summaryPayout([{expectedPayout:'1 200,07'},{expectedPayout:'−2,05'}]),1198.02);
  assert.equal(summaryPayout([{expectedPayout:0}]),0);
  for (const reports of [[],[{}],[{expectedPayout:' '}],[{expectedPayout:5},{expectedPayout:null}],
    [{expectedPayout:5,partialDetails:['expectedPayout']}],[{expectedPayout:false}]
  ]) assert.equal(summaryPayout(reports),null);
});

test('available payout subtotals preserve signed amounts and distinguish complete zero from missing money', () => {
  const documents = [
    {expectedPayout:'100.04'},{expectedPayout:-0.03},{expectedPayout:null},
    {expectedPayout:12,partialDetails:['expectedPayout']}
  ];
  assert.deepEqual(summaryPayoutSubtotal(documents),fact(100.01,true));
  assert.deepEqual(summaryPayoutSubtotal(documents.slice(0,2)),fact(100.01));
  assert.deepEqual(summaryPayoutSubtotal([{expectedPayout:0}]),fact(0));
  assert.deepEqual(summaryPayoutSubtotal([{expectedPayout:0},{}]),fact(0,true));
  assert.deepEqual(summaryPayoutSubtotal([{}]),fact(null,true));
  assert.deepEqual(summaryPayoutSubtotal([]),fact(null,true));

  const finance = summaryFinancials({available:true,netRevenue:400}, {}, summaryPayoutSubtotal(documents));
  const payout = summaryMetricCards(finance,null,'').find(card=>card.id==='payout');
  assert.equal(finance.expectedPayout,100.01);
  assert.equal(finance.fieldPartial.expectedPayout,true);
  assert.equal(payout.headline.partial,true);
  assert.equal(payout.headline.value,100.01);
  assert.equal(payout.rate.value,null);
  assert.equal(payout.rate.partial,true);
});

test('a missing month keeps the known expense, payout, and document units with explicit partial coverage', () => {
  const known = {...summaryFinancials({available:true,netRevenue:1000,marketplaceExpenses:95,logistics:29.99,
    advertising:25.01,cost:170,netProfit:700,parts:[{id:'commission',label:'Комиссия',value:40}]}, {}, 621.25),
    reportedNetUnits:8};
  const monthly = combineSummaryFinancials([known,summaryFinancials()]);
  assert.equal(monthly.available,true);
  assert.equal(monthly.provisional,true);
  assert.equal(monthly.marketplaceExpenses,95);
  assert.equal(monthly.reportedNetUnits,8);
  assert.equal(monthly.reportedNetUnitsPartial,true);
  assert.equal(monthly.netProfit,700);
  for (const [field,value] of Object.entries({commission:40,logistics:29.99,advertising:25.01,expectedPayout:621.25})) {
    assert.equal(monthly[field],value);
  }
  const cards = Object.fromEntries(summaryMetricCards(monthly,null,'').map(card=>[card.id,card]));
  for (const [id,value] of Object.entries({commission:40,logistics:29.99,advertising:25.01,payout:621.25})) {
    assert.deepEqual(cards[id].headline,{value,unit:'rub',partial:true});
  }
  assert.deepEqual(cards.profit.headline,{value:700,unit:'rub',partial:true});
  assert.equal(cards.profit.rate.value,70);
  assert.equal(cards.profit.rate.partial,true);
  assert.ok(cards.profit.rows.some(row=>row.label==='Прибыль по доступным отчётам' && row.value===700 && row.partial));
});

test('confirmed cost and profit zeros remain visible and an incomplete period is qualified', () => {
  const confirmedZero = {...summaryFinancials({available:true,netRevenue:0,marketplaceExpenses:0,logistics:0,
    advertising:0,cost:0,netProfit:0,parts:[{id:'commission',label:'Комиссия',value:0}]}, {}, 0),reportedNetUnits:0};
  const exact = combineSummaryFinancials([confirmedZero,confirmedZero]);
  const uncertain = combineSummaryFinancials([confirmedZero,summaryFinancials()]);
  for (const key of ['netRevenue','marketplaceExpenses','commission','logistics','advertising','cost','netProfit',
    'expectedPayout','reportedNetUnits']) {
    assert.equal(exact[key],0,key);
    assert.equal(uncertain[key],['cost','netProfit','expectedPayout','reportedNetUnits'].includes(key) ? 0 : null,key);
  }
  assert.equal(exact.reportedNetUnitsPartial,false);
  assert.equal(uncertain.reportedNetUnitsPartial,true);
  const cards = Object.fromEntries(summaryMetricCards(exact,null,'').map(card=>[card.id,card]));
  assert.deepEqual(cards.profit.headline,{value:0,unit:'rub',partial:false});
  assert.equal(cards.profit.rate.value,null);
  const partial = Object.fromEntries(summaryMetricCards(uncertain,null,'').map(card=>[card.id,card]));
  assert.deepEqual(partial.cost.headline,{value:0,unit:'rub',partial:true});
  assert.deepEqual(partial.profit.headline,{value:0,unit:'rub',partial:true});
});

test('reported monthly sales require confirmed sold and returned quantities in every report', () => {
  const completed = [{sQty:'50',rQty:9,ret:100},{sQty:0,rQty:2,ret:25}];
  assert.equal(summaryReportedNetUnits(completed,{}),39);
  assert.equal(summaryReportedNetUnits([], {empty:true}),0);
  assert.equal(summaryReportedNetUnits([{sQty:0,rQty:0}],{}),0);
  assert.equal(summaryReportedNetUnits([{sQty:'1 200',rQty:'−19'}],{}),1181);
  for (const report of [
    {sQty:50,ret:100}, {sQty:50,rQty:0,ret:100}, {sQty:50,rQty:0,realizationReturns:100},
    {sQty:50,rQty:9,partialDetails:['rQty']}, {sQty:50,rQty:'  '}, {sQty:true,rQty:0}, {sQty:1.2,rQty:0}
  ]) assert.equal(summaryReportedNetUnits([completed[0],report],{}),null);
  for (const coverage of [{missing:1},{financePending:true},{schemeUnknown:true}]) {
    assert.equal(summaryReportedNetUnits(completed,coverage),null);
  }

  const finance = summaryFinancials({available:true});
  const november = {...finance,reportedNetUnits:39};
  const december = {...finance,reportedNetUnits:-2};
  assert.equal(combineSummaryFinancials([november,december]).reportedNetUnits,37);
  assert.equal(combineSummaryFinancials([november,december]).reportedNetUnitsPartial,false);
  assert.equal(combineSummaryFinancials([november,finance]).reportedNetUnits,39);
  assert.equal(combineSummaryFinancials([november,finance]).reportedNetUnitsPartial,true);
});

test('confirmed document sales can remain a partial subtotal when reports or explicit quantities are missing', () => {
  const confirmed = [{sQty:'50',rQty:9},{sQty:0,rQty:2,ret:25}];
  const unavailable = [{sQty:200,rQty:0,realizationReturns:100},{sQty:100,rQty:2,partialDetails:['sQty']}];
  assert.deepEqual(summaryReportedSalesSubtotal(confirmed,{}),fact(39));
  assert.deepEqual(summaryReportedSalesSubtotal([...confirmed,...unavailable],{}),fact(39,true));
  assert.deepEqual(summaryReportedSalesSubtotal(confirmed,{missing:1}),fact(39,true));
  assert.deepEqual(summaryReportedSalesSubtotal([], {empty:true}),fact(0));
  assert.deepEqual(summaryReportedSalesSubtotal([], {}),fact(null,true));
  assert.deepEqual(summaryReportedSalesSubtotal([{sQty:0,rQty:0},...unavailable],{}),fact(0,true));
});

test('legacy zero quantity placeholders cannot report zero sales when sales money is present', () => {
  const placeholder = {sQty:0,rQty:0};
  const positiveSales = [
    {...placeholder,rev:100}, {...placeholder,realizationNet:'100'},
    {...placeholder,mp:'OZON',marketDocumentAmounts:{revenue:'100'}},
    {...placeholder,mp:'YM',ymDocuments:{revenue:100}},
    {...placeholder,mp:'YM',ymDocuments:{returns:10}}
  ];
  for (const row of positiveSales) assert.deepEqual(summaryReportedSalesSubtotal([row],{}),fact(null,true));
  assert.deepEqual(summaryReportedSalesSubtotal([positiveSales[0],{sQty:7,rQty:2}],{}),fact(5,true));
  assert.deepEqual(summaryReportedSalesSubtotal([{...placeholder,rev:100,marketDocumentAmounts:{compensation:100}}],{}),fact(0));
  assert.deepEqual(summaryReportedSalesSubtotal([{...placeholder,rev:0,rQty:2,ret:50}],{}),fact(-2));
  assert.deepEqual(summaryReportedSalesSubtotal([{...placeholder,realizationNet:-50,rQty:2,ret:50}],{}),fact(-2));
});

test('ten cards use the right denominators for order outcomes and financial ratios', () => {
  const data = summaryFinancials({available:true,grossSales:1000,netRevenue:800,returns:200,netProfit:-80,
    logistics:50,advertising:0,cost:100,tax:24,parts:[{id:'commission',label:'Комиссия',value:100}]},
    {},640);
  const orders = {
    totals:{orderedUnits:fact(20),orderedBuyerRub:fact(1600),cancelledBeforeDispatch:fact(3),
      boughtUnits:fact(11),returnedAfterBuyout:fact(2),netUnits:fact(9),netBuyerRub:fact(720),
      boughtBuyerRub:fact(880),returnedAfterBuyoutBuyerRub:fact(160)},
    honestBuyoutRate:{...fact(75),netUnits:9,eligibleUnits:12}
  };
  const list = summaryMetricCards(data,orders,'Финансовые отчёты');
  assert.deepEqual(list.map(card=>card.id),[
    'orders','buyout','returns','commission','logistics','cost','advertising','tax','payout','profit'
  ]);
  assert.ok(list.every(card=>card.rate.unit==='rate'));
  assert.deepEqual(Object.fromEntries(list.map(card=>[card.id,card.rate.value])),{
    orders:15,buyout:75,profit:-10,returns:20,commission:12.5,logistics:6.25,cost:12.5,advertising:0,payout:80,tax:3
  });
  const cards = Object.fromEntries(list.map(card=>[card.id,card]));
  assert.deepEqual(cards.orders.headline,{value:20,unit:'qty',partial:false});
  assert.deepEqual(cards.buyout.headline,{value:9,unit:'qty',partial:false});
  const buyoutRows = Object.fromEntries(cards.buyout.rows.map(row=>[row.label,row.value]));
  assert.equal(buyoutRows['Выкуплено до возвратов'],11);
  assert.equal(buyoutRows['Возвращено после выкупа'],2);
  assert.equal(buyoutRows['Выкуп до возвратов в ценах покупателя'],880);
  assert.equal(buyoutRows['Возвраты в ценах покупателя'],160);
  assert.deepEqual(cards.payout.headline,{value:640,unit:'rub',partial:false});
  assert.equal(cards.returns.rows.at(-1).value,20);
  assert.equal(cards.profit.rate.partial,false);
  assert.equal(cards.cost.rate.partial,false);
  assert.equal(cards.logistics.rate.partial,false);
  assert.equal(cards.payout.rate.partial,false);
  assert.equal(cards.tax.rate.partial,false);
});

test('Summary card percentages use displayed order and buyout amounts', () => {
  const cards = Object.entries({orders:2500,buyout:1200,returns:130,commission:187.25,logistics:211.12,
    cost:129.75,advertising:15,tax:0,payout:700.25,profit:-85.34}).map(([id,value])=>({id,unit:'rub',value}));
  const rates = summaryScopeRates(cards,{netRevenue:1200});
  assert.equal(rates.get('orders').value,0);
  assert.equal(rates.get('orders').unavailable,true);
  assert.equal(rates.get('buyout').label,'От суммы заказов');
  assert.equal(rates.get('returns').label,'От суммы заказов');
  assert.equal(rates.get('profit').label,'Маржа от чистого выкупа');
  const expected = {buyout:48,returns:5.2,commission:187.25/12,logistics:211.12/12,cost:129.75/12,
    advertising:1.25,tax:0,payout:700.25/12,profit:-85.34/12};
  for (const [id,value] of Object.entries(expected)) {
    assert.ok(Math.abs(rates.get(id).value-value)<0.000001,id);
    assert.equal(rates.get(id).partial,false,id);
  }
  assert.equal(summaryScopeRates(cards,{netRevenue:2000}).get('profit').value,null);
});

test('a zero amount and an unavailable ruble basis have different evidence', () => {
  const orders = {id:'orders',unit:'rub',value:100};
  const buyout = {id:'buyout',unit:'rub',value:0};
  const cost = {id:'cost',unit:'rub',value:50};
  const rates = summaryScopeRates([orders,buyout,cost]);
  assert.deepEqual(rates.get('buyout'),{label:'От суммы заказов',value:0,unit:'rate',partial:false});
  assert.deepEqual(rates.get('cost'),{label:'От суммы выкупа',value:0,unit:'rate',partial:false,
    note:'Сумма выкупа равна нулю.'});
  const qty = summaryScopeRates([orders,{...buyout,unit:'qty',value:4},cost]);
  const missing = summaryScopeRates([orders,{...buyout,value:null},cost]);
  for (const result of [qty,missing]) {
    for (const id of ['buyout','cost']) {
      assert.equal(result.get(id).value,0);
      assert.equal(result.get(id).partial,true);
      assert.equal(result.get(id).unavailable,true);
    }
  }
  const partial = summaryScopeRates([orders,{...buyout,value:80,partial:true},cost]);
  assert.equal(partial.get('cost').value,62.5);
  assert.equal(partial.get('cost').partial,true);
  const rounded = summaryScopeRates([{...orders,value:0.004},buyout,cost]);
  assert.equal(rounded.get('buyout').note,'Сумма заказов равна нулю.');
  const cancellations = {label:'Доля отмен до отгрузки',value:6.2,unit:'rate',partial:false};
  assert.deepEqual(summaryScopeRates([{...orders,rate:cancellations}]).get('orders'),cancellations);
  assert.equal(summaryScopeRates([{...orders,value:0,unit:'qty'}]).get('orders').partial,false);
});

test('coherent purchase rates use real order amounts and show a separate quantity ratio for incomplete prices',()=>{
  const finance = {coherentSources:true};
  const orders = {id:'orders',unit:'rub',value:1000,quantity:{value:20,unit:'qty'}};
  const buyout = {id:'buyout',unit:'rub',value:400,quantity:{value:12,unit:'qty'},
    referenceRate:{value:51,unit:'rate',basis:'manual'}};
  const returns = {id:'returns',unit:'rub',value:-50,quantity:{value:2,unit:'qty'}};
  const complete = summaryScopeRates([orders,buyout,returns],finance);
  assert.deepEqual(complete.get('buyout'),{
    label:'От суммы заказов',value:40,unit:'rate',partial:false,basis:'money',quantityRate:null
  });
  assert.equal(complete.get('returns').value,5);
  const partial = summaryScopeRates([{...orders,partial:true},buyout,returns],finance);
  assert.equal(partial.get('buyout').value,40);
  assert.equal(partial.get('buyout').partial,true);
  assert.equal(partial.get('buyout').quantityRate.value,60);
  assert.equal(partial.get('buyout').quantityRate.basis,'units');
  const absent = summaryScopeRates([{...orders,value:null},buyout,returns],finance);
  assert.equal(absent.get('buyout').value,60);
  assert.equal(absent.get('buyout').basis,'units');
  assert.equal(absent.get('returns').value,null);
  const beforeReturns = summaryScopeRates([{...orders,value:null},{...buyout,quantityBeforeReturns:true}],finance);
  assert.equal(beforeReturns.get('buyout').basis,'manual');
  const unknown = summaryScopeRates([{...orders,value:null,quantity:null},{...buyout,referenceRate:null}],finance);
  assert.equal(unknown.get('buyout').value,null);
});

test('expense cards show the magnitude of the signed totals and keep profit reconciliation signed', () => {
  const finance = summaryFinancials({available:true,grossSales:350,netRevenue:460,returns:-10,
    marketplaceExpenses:-16.23,services:-7.17,advertising:-4.01,logistics:-5.05,cost:-34.02,tax:9.18,
    expectedPayout:473.08,payoutAdjustments:-3.15,afterMarketplace:476.23,marginalProfit:510.25,netProfit:501.07,parts:[
      {id:'commission',label:'Комиссия',value:-3.02},{id:'storage',value:-4.15}
    ]}, {}, {value:450,partial:true});
  const cards = Object.fromEntries(summaryMetricCards(finance).map(card=>[card.id,card]));
  assert.equal(cards.commission.label,'Комиссия и услуги');
  for (const [id,value] of Object.entries({returns:10,commission:7.17,logistics:5.05,cost:34.02,advertising:4.01,tax:9.18,
    payout:473.08,profit:501.07})) assert.equal(cards[id].value,value,id);
  assert.equal(finance.marketplaceExpenses,-16.23);
  assert.equal(finance.cost,-34.02);
  assert.equal(cards.commission.rows.find(row=>row.label==='В том числе комиссия').value,3.02);
  assert.ok(cards.advertising.rate.value>0);
  const profitLines = Object.fromEntries(cards.profit.rows.map(row=>[row.label,row.value]));
  assert.equal(profitLines['Итого расходы площадок'],-16.23);
  assert.equal(profitLines['Комиссия и услуги'],-7.17);
  assert.equal(profitLines['Себестоимость'],-34.02);
  assert.equal(profitLines['После расходов площадок'],476.23);
  assert.equal(profitLines['Маржинальная прибыль'],510.25);
  assert.equal(profitLines['Начислено к перечислению'],undefined);
  assert.equal(profitLines['Хранение'],undefined);
  assert.equal(cards.payout.rows.find(row=>row.label==='Корректировки к перечислению').value,-3.15);
});

test('known-zero charges survive a partial month and missing payout leaves calculated profit visible', () => {
  const first = summaryFinancials({available:true,netRevenue:10.35,advertising:0,knownZeros:['advertising'],cost:0,tax:0,
    marketplaceExpenses:0.35,afterMarketplace:10,marginalProfit:10,netProfit:10,payoutPartial:true,
    fieldPartial:{expectedPayout:true,tax:false}});
  const scoped = combineSummaryFinancials([first,summaryFinancials()]);
  assert.deepEqual(scoped.knownZeros,['advertising','tax']);
  assert.equal(scoped.advertising,0);
  assert.equal(scoped.tax,0);
  const cards = Object.fromEntries(summaryMetricCards(first).map(card=>[card.id,card]));
  assert.deepEqual(cards.profit.headline,{value:10,unit:'rub',partial:false});
  assert.equal(cards.profit.headlineCaption,'Чистая прибыль');
  assert.equal(cards.payout.headline.value,null);
  assert.equal(first.fieldPartial.expectedPayout,true);
  assert.equal(first.fieldPartial.netProfit,false);
  assert.equal(cards.profit.rows.find(row=>row.label==='Маржинальная прибыль').value,10);
});

test('preliminary operating steps retain known monetary values while carrying source gaps', () => {
  const finance = summaryFinancials({available:true,netRevenue:1000,marketplaceExpenses:200,cost:90,
    partialAfterMarketplace:800,partialMarginalProfit:710,profitBeforeUnallocatedCharges:700,
    fieldPartial:{netRevenue:true,marketplaceExpenses:true}});
  const profit = summaryMetricCards(finance).find(card=>card.id==='profit');
  assert.deepEqual(profit.rows.find(row=>row.label==='После расходов площадок'),
    {label:'После расходов площадок',value:800,unit:'rub',partial:true});
  assert.deepEqual(profit.rows.find(row=>row.label==='Маржинальная прибыль'),
    {label:'Маржинальная прибыль',value:710,unit:'rub',partial:true});
  assert.deepEqual(profit.headline,{value:700,unit:'rub',partial:true});
  assert.equal(summaryScopeRates([profit],finance).get('profit').value,null);
  assert.equal(summaryScopeRates([profit],finance).get('profit').partial,true);
});

test('API operating result subtracts canonical signed fees once and excludes corporate costs in MP mode', () => {
  const raw = {netRevenue:1000,marketplaceExpenses:120.02,marketplaceServiceGroup:90,logistics:50,
    advertising:-19.98,cost:230.02,tax:36.01,operatingExpenses:10,expectedPayout:900,
    reportedNetRevenue:1000,reportedNetRevenueMatched:true};
  const total = summaryOperatingFinance(raw);
  assert.equal(total.marketplaceExpenses,120.02);
  assert.equal(total.afterMarketplace,879.98);
  assert.equal(total.marginalProfit,649.96);
  assert.equal(total.netProfit,603.95);
  assert.equal(total.expectedPayout,900);
  assert.equal(total.fieldPartial.expectedPayout,true);
  const profit = summaryMetricCards(total).find(card=>card.id==='profit');
  assert.equal(summaryScopeRates([profit,{id:'buyout',unit:'rub',value:1000}],total).get('profit').value,60.395);
  const mp = summaryOperatingFinance({...raw,marketplaceExpenses:null,taxReserve:2,taxReserveMonths:1,
    allocationEstimated:true,expensesAllocated:true},{mode:'MP'});
  assert.equal(mp.marketplaceExpenses,120.02);
  assert.equal(mp.tax,0);
  assert.equal(mp.operatingExpenses,0);
  assert.equal(mp.taxReserveMonths,0);
  assert.equal(mp.expensesAllocated,false);
  assert.equal(mp.netProfit,649.96);
});

test('mixed finance uses all available net revenue and deductions once in preliminary profit', () => {
  const api = summaryOperatingFinance({netRevenue:1000,reportedNetRevenue:1000,cost:120,feesIncomplete:true});
  assert.equal(api.netProfit,880);
  assert.equal(api.marketplaceExpenses,null);
  assert.equal(api.profitUnavailable,false);
  assert.equal(api.expectedPayout,undefined);
  const report = {available:true,netRevenue:1000,reportedNetRevenue:1000,marketplaceExpenses:200,cost:350,
    operatingExpenses:50,tax:40,netProfit:360,afterMarketplace:800,marginalProfit:450};
  const blend = combineSummaryFinancials([report,api]);
  const cards = Object.fromEntries(summaryMetricCards(blend).map(card=>[card.id,card]));
  assert.equal(blend.netRevenue,2000);
  assert.equal(blend.marketplaceExpenses,200);
  assert.equal(blend.netProfit,1240);
  assert.equal(blend.profitUnavailable,false);
  assert.equal(cards.profit.status,'Остаток после учтённых расходов');
  const rates = summaryScopeRates([cards.profit,{id:'buyout',unit:'rub',value:2000}],blend);
  assert.equal(rates.get('profit').value,62);
  assert.equal(rates.get('profit').partial,true);
  assert.equal(summaryScopeRates([cards.profit,{id:'buyout',unit:'rub',value:1200}],blend).get('profit').value,null);
});

test('API amounts with an unknown zero expense or cost preserve only the proven steps', () => {
  const raw = {netRevenue:500,marketplaceExpenses:0,feesIncomplete:true,
    marketplaceServiceGroup:20,logistics:15,cost:0,costIncomplete:true};
  const incomplete = summaryOperatingFinance(raw,{mode:'MP'});
  assert.equal(incomplete.marketplaceExpenses,35);
  assert.equal(incomplete.cost,null);
  assert.equal(incomplete.afterMarketplace,465);
  assert.equal(incomplete.netProfit,465);
  assert.equal(incomplete.profitProvisional,true);
  const confirmed = summaryOperatingFinance({...raw,costKnown:true},{mode:'MP'});
  assert.equal(confirmed.cost,0);
  assert.equal(confirmed.netProfit,465);
  assert.equal(confirmed.fieldPartial.netProfit,true);
});

test('partial operating profit uses known signed expense lines while keeping absent charges unknown', () => {
  const report = summaryOperatingFinance({netRevenue:500.10,expectedPayout:41,tax:30.15,
    commission:50.01,logistics:12.10,advertising:-4.45,storage:7.11,feeAdjustments:-1.10,
    cost:-15.06,costIncomplete:true,reportReview:true},{source:'reports'});
  assert.equal(report.marketplaceExpenses,63.67);
  assert.equal(report.afterMarketplace,436.43);
  assert.equal(report.marginalProfit,451.49);
  assert.equal(report.netProfit,421.34);
  assert.equal(report.operatingExpenses,null);
  assert.equal(report.expectedPayout,41);
  const profit = summaryMetricCards(report).find(card=>card.id==='profit');
  assert.equal(profit.partial,true);
  assert.match(profit.note,/Полная прибыль и маржа могут отличаться/u);
  assert.equal(summaryOperatingFinance({netRevenue:0,operatingExpenses:2.5}).netProfit,-2.5);
  assert.equal(summaryOperatingFinance({netRevenue:null,expectedPayout:900}).netProfit,undefined);
});

test('combined report-sales money keeps its cohort evidence across months', () => {
  const data = summaryFinancials({available:true});
  const january = {...data,preferReportedSales:true,reportedNetUnits:5,reportedNetRevenue:0.1,reportedReturnUnits:3};
  const february = {...data,reportedNetUnits:1,reportedNetRevenue:0.2,reportedReturnUnits:4};
  const scope = combineSummaryFinancials([january,february,summaryFinancials()]);
  assert.equal(scope.preferReportedSales,true);
  assert.equal(scope.reportedNetUnits,6);
  assert.equal(scope.reportedNetRevenue,0.3);
  assert.equal(scope.reportedNetRevenuePartial,true);
  assert.equal(scope.reportedNetRevenueMatched,true);
  assert.equal(scope.reportedReturnUnits,7);
  assert.equal(scope.reportedReturnUnitsPartial,true);
  const returns = summaryMetricCards(scope).find(card=>card.id==='returns');
  assert.deepEqual(returns.quantity,{label:'Возвращено по финотчётам',value:7,unit:'qty',partial:true});
  assert.equal(combineSummaryFinancials([january,{...february,reportedNetUnits:null}]).reportedNetRevenueMatched,false);
});

test('an accounting discrepancy keeps the source amount visible and marked for review', () => {
  const finance = summaryFinancials({available:true,netRevenue:100,expectedPayout:80,netProfit:20});
  const cards = summaryMetricCards({...finance,accountingIssues:['expectedPayout','netProfit']});
  assert.deepEqual(cards.find(card=>card.id==='payout').headline,{value:80,unit:'rub',partial:true});
  const profit = cards.find(card=>card.id==='profit');
  assert.equal(profit.status,'Требует сверки');
  assert.equal(profit.headlineCaption,'Предварительная чистая прибыль');
  assert.match(profit.note,/расхождение/);
});

test('rates are unknown with a missing or zero denominator and retain provisional flags', () => {
  for (const denominator of [null,0]) {
    const data = summaryFinancials({available:true,grossSales:denominator,netRevenue:denominator,returns:3,netProfit:10,
      logistics:10,advertising:10,cost:10,tax:6,parts:[{id:'commission',label:'Комиссия',value:10}]},{},45);
    const orders = {totals:{orderedUnits:fact(denominator),cancelledBeforeDispatch:fact(1)}};
    assert.ok(summaryMetricCards(data,orders,'').every(card=>card.rate.value===null));
  }

  const provisionalFinance = summaryFinancials({available:true,netRevenue:100,grossSales:125,
    returns:25,netProfit:10,logistics:10},{financePending:true},75);
  const partialOrders = {totals:{orderedUnits:fact(10,true),cancelledBeforeDispatch:fact(2)}};
  const cards = Object.fromEntries(summaryMetricCards(provisionalFinance,partialOrders,'').map(card=>[card.id,card]));
  assert.equal(cards.orders.rate.value,20);
  assert.equal(cards.orders.rate.partial,true);
  assert.equal(cards.logistics.rate.value,10);
  assert.equal(cards.logistics.rate.partial,true);
  assert.equal(cards.payout.rate.value,75);
  assert.equal(cards.payout.rate.partial,true);
});

test('a tax reserve marks tax and profit as preliminary without changing booked revenue', () => {
  const booked = summaryFinancials({available:true,netRevenue:100,tax:6,taxReserve:0,netProfit:80});
  const reserve = summaryFinancials({available:true,netRevenue:200,tax:12,taxReserve:12,taxReserveMonths:1,netProfit:160});
  const finance = combineSummaryFinancials([booked,reserve]);
  const cards = Object.fromEntries(summaryMetricCards(finance,null,'').map(card=>[card.id,card]));
  assert.deepEqual(cards.tax.headline,{value:18,unit:'rub',partial:true});
  assert.equal(cards.tax.rate.value,6);
  assert.equal(cards.tax.rate.partial,true);
  assert.equal(cards.tax.status,'Налоги и резерв');
  assert.equal(summaryMetricCards(reserve,null,'').find(card=>card.id==='tax').status,'Налоговый резерв');
  assert.equal(cards.profit.rate.value,80);
  assert.equal(cards.profit.rate.partial,true);
  const taxRows = Object.fromEntries(cards.tax.rows.map(({label,value,unit,partial})=>[label,{value,unit,partial}]));
  assert.deepEqual(taxRows['Начисленные налоги'],{value:6,unit:'rub',partial:false});
  assert.deepEqual(taxRows['Налоговый резерв 6%'],{value:12,unit:'rub',partial:true});
  assert.deepEqual(taxRows['Выручка по финотчётам'],{value:300,unit:'rub',partial:false});
});

test('incomplete cost uses known booked expense and labels the calculated residual', () => {
  for (const [booked,costKnown,known] of [[0,false,null],[0,true,0],[57.32,false,57.32]]) {
    const finance = summaryFinancials({available:true,netRevenue:1000,cost:booked,costIncomplete:true,costKnown,netProfit:400});
    assert.equal(finance.cost,known);
    assert.equal(finance.netProfit,400);
    const cards = Object.fromEntries(summaryMetricCards(finance,null,'').map(card=>[card.id,card]));
    assert.equal(cards.cost.status,known==null ? 'Нужны количество и цена товара' : 'Учтённая себестоимость');
    assert.equal(cards.profit.status,'Остаток после учтённых расходов');
    assert.deepEqual(cards.cost.headline,{value:known,unit:'rub',partial:true});
    assert.deepEqual(cards.profit.headline,{value:400,unit:'rub',partial:true});
    assert.equal(cards.cost.rate.value,null);
    assert.equal(cards.profit.rate.value,40);
    assert.equal(cards.profit.rate.partial,true);
    assert.deepEqual(cards.cost.rows.find(row=>row.label==='Учтённая себестоимость'),
      {label:'Учтённая себестоимость',value:known,unit:'rub',partial:true});
    assert.ok(!cards.profit.rows.some(row=>row.label==='Чистая прибыль' && Number.isFinite(row.value)));
  }
});

test('profit remains empty without evidence and shows a subtotal when report coverage is partial', () => {
  const withoutReports = summaryFinancials();
  const incompleteReports = summaryFinancials({available:true,netRevenue:1000,cost:230,netProfit:400},{missing:1});
  for (const finance of [withoutReports,incompleteReports]) {
    const cards = Object.fromEntries(summaryMetricCards(finance,null,'').map(card=>[card.id,card]));
    assert.equal(cards.profit.value,finance.available ? 400 : null);
    assert.equal(cards.profit.headline.value,finance.available ? 400 : null);
    assert.equal(cards.profit.rate.value,finance.available ? 40 : null);
    assert.equal(cards.profit.rate.partial,finance.available);
    assert.ok(!cards.profit.rows.some(row=>row.label==='Чистая прибыль' && Number.isFinite(row.value)));
  }
});

test('incomplete marketplace expenses keep the known residual separate from full profit', () => {
  const finance = summaryFinancials({available:true,netRevenue:1000,netProfit:400,cost:230,feesIncomplete:true},{},550);
  const cards = Object.fromEntries(summaryMetricCards(finance,null,'').map(card=>[card.id,card]));
  assert.equal(cards.profit.status,'Остаток после учтённых расходов');
  assert.deepEqual(cards.profit.headline,{value:400,unit:'rub',partial:true});
  assert.equal(cards.profit.rate.value,40);
  assert.equal(cards.profit.rate.partial,true);
  assert.equal(cards.cost.headline.value,230);
  assert.equal(cards.payout.headline.value,550);
});

test('reported zero under review remains visible and dated amounts disclose their source', () => {
  const inputs = {available:true,netRevenue:100,cost:0,netProfit:0};
  const reviewed = combineSummaryFinancials([summaryFinancials(inputs,{reportReview:1})]);
  const list = finance=>Object.fromEntries(summaryMetricCards(finance,null,'').map(card=>[card.id,card]));
  const cards = list(reviewed);
  assert.equal(reviewed.coverageMissing,false);
  assert.equal(reviewed.reportReview,true);
  for (const id of ['cost','profit']) {
    assert.deepEqual(cards[id].headline,{value:0,unit:'rub',partial:true});
    assert.equal(cards[id].status,'Отчёт на проверке');
  }
  const dated = list({...summaryFinancials(inputs),dated:true});
  assert.equal(dated.cost.status,'По датированным операциям');
  assert.equal(dated.profit.status,'По датированным операциям');
});

test('scope charges that are still unallocated keep only the verified signed residual', () => {
  const recorded = netProfit=>summaryFinancials({available:true,netRevenue:0.11,cost:0,netProfit});
  const beforeCharges = summaryFinancials({available:true,netRevenue:0.09,cost:0,chargeIncomplete:true,
    profitBeforeUnallocatedCharges:-0.1});
  const accumulated = combineSummaryFinancials([recorded(0.12),beforeCharges,recorded(-0.02)]);
  const profit = summaryMetricCards(accumulated).find(card=>card.id==='profit');
  assert.deepEqual(profit.headline,{value:0,partial:true,unit:'rub'});
  assert.equal(profit.headlineCaption,'Остаток после учтённых расходов');
  assert.equal(profit.rate.value,0);
  assert.equal(profit.rate.partial,true);
  const unknown = summaryFinancials({available:true,chargeIncomplete:true,cost:0});
  assert.equal(summaryMetricCards(unknown).find(card=>card.id==='profit').value,null);
});

test('order cards retain unknowns and label an observed buyout cohort as partial', () => {
  const orders = {
    totals:{orders:fact(null,true),orderedUnits:fact(11,true),orderedBuyerRub:fact(null,true),
      netUnits:fact(8,true),netBuyerRub:fact(null,true),boughtUnits:fact(10),returnedAfterBuyout:fact(2)},
    honestBuyoutRate:fact(null,true),
    observedBuyoutRate:{...fact(62.5,true),eligibleUnits:8,netUnits:5,netBuyerRub:fact(631.13,true)},
    coverage:{notes:['Часть истории недоступна.']}
  };
  const [placed,buyout] = summaryMetricCards(summaryFinancials(),orders,'');
  assert.deepEqual([placed.value,placed.unit,placed.partial],[11,'qty',true]);
  assert.equal(placed.rows[0].value,null);
  assert.deepEqual([buyout.value,buyout.unit,buyout.partial],[631.13,'rub',true]);
  assert.deepEqual(buyout.headline,{value:5,unit:'qty',partial:true});
  assert.equal(buyout.rate.value,62.5);
  assert.equal(buyout.rate.partial,true);
  assert.equal(buyout.meta,'5 шт.* · 62,5%*');
  assert.deepEqual(buyout.rows[0],{label:'Чистый выкуп',value:5,unit:'qty',partial:true});
  assert.equal(buyout.rows[2].value,8);
  assert.deepEqual(buyout.rows.at(-1),{
    label:'Доля выкупа среди товаров с известным исходом',value:62.5,unit:'rate',partial:true
  });
  assert.equal(buyout.rows.some(row=>row.label==='Выкуплено до возвратов'||row.label==='Возвращено после выкупа'),false);
  assert.equal(buyout.note,'Часть истории недоступна.');
});

test('buyout cards with a different partial cohort withhold unrelated money', () => {
  const totals = {netUnits:fact(8),netBuyerRub:fact(1200),boughtUnits:fact(11),returnedAfterBuyout:fact(3),
    boughtBuyerRub:fact(1400),returnedAfterBuyoutBuyerRub:fact(100)};
  const observedBuyoutRate = {...fact(62.5,true),netUnits:5,eligibleUnits:8,netBuyerRub:fact(500,true)};
  const partial = {totals,observedBuyoutRate,honestBuyoutRate:{...fact(50,true),netUnits:8,eligibleUnits:16}};
  const [,partialCard] = summaryMetricCards(summaryFinancials(),partial,'');
  assert.deepEqual([partialCard.value,partialCard.unit,partialCard.partial],[8,'qty',true]);
  assert.deepEqual(partialCard.headline,{value:8,unit:'qty',partial:true});
  assert.equal(partialCard.rate.partial,true);
  assert.equal(partialCard.meta,'50%*');
  assert.equal(partialCard.rows[1].value,null);

  const exact = {...partial,honestBuyoutRate:{...fact(50),netUnits:8,eligibleUnits:16}};
  const [,exactCard] = summaryMetricCards(summaryFinancials(),exact,'');
  assert.deepEqual([exactCard.value,exactCard.unit,exactCard.partial],[1200,'rub',false]);
  assert.deepEqual(exactCard.headline,{value:8,unit:'qty',partial:false});
  assert.equal(exactCard.meta,'8 шт. · 50%');
  assert.ok(exactCard.rows.some(row=>row.label==='Выкуплено до возвратов'&&row.value===11));
  assert.equal(exactCard.rows.some(row=>row.label==='Выкуп до возвратов в ценах покупателя'),false);
});

test('daily orders combine cabinets by date without replacing unknowns with zeros', () => {
  const rows = [
    {date:'2026-12-31',totals:{orders:fact(1),orderedUnits:fact(2),orderedBuyerRub:fact(0.1),netUnits:fact(2),netBuyerRub:fact(0.05)}},
    {date:'2027-01-02',totals:{orders:fact(0),orderedUnits:fact(0),orderedBuyerRub:fact(0),netUnits:fact(0),netBuyerRub:fact(0)}},
    {date:'2026-12-31',totals:{orders:fact(2),orderedUnits:fact(3,true),orderedBuyerRub:fact(0.2),netUnits:fact(null,true)}},
    {date:'2027-01-01',totals:{orders:fact(null,true),orderedUnits:fact(1),orderedBuyerRub:fact(null,true),netUnits:fact(null,true)}}
  ];
  const expected = [
    {date:'2027-01-02',orders:fact(0),ordered:fact(0),buyer:fact(0),net:fact(0),netBuyer:fact(0)},
    {date:'2027-01-01',orders:fact(null,true),ordered:fact(1),buyer:fact(null,true),net:fact(null,true),netBuyer:fact(null,true)},
    {date:'2026-12-31',orders:fact(3),ordered:fact(5,true),buyer:fact(0.3),net:fact(2,true),netBuyer:fact(0.05,true)}
  ];
  assert.deepEqual(summaryOrderDays({rows,coverage:{missing:0}}),expected);

  const scoped = summaryOrderDays({rows,coverage:{missing:0},totals:{orders:fact(3,true),orderedBuyerRub:fact(0.3,true)}});
  assert.deepEqual(scoped,expected);

  for (const coverage of [{missing:1},{schemeIncomplete:true}]) {
    const incomplete = summaryOrderDays({rows,coverage});
    assert.ok(incomplete.every(row=>row.orders.partial && row.ordered.partial && row.buyer.partial && row.net.partial && row.netBuyer.partial));
    assert.deepEqual(incomplete[0],{date:'2027-01-02',orders:fact(null,true),ordered:fact(null,true),
      buyer:fact(null,true),net:fact(null,true),netBuyer:fact(null,true)});
  }
  assert.deepEqual(summaryOrderDays(),[]);
});

test('daily net buyer amounts combine signed kopecks and keep price uncertainty local to the date', () => {
  const rows = [0.1,0.2,-0.01].map(value=>({date:'2027-01-03',totals:{netBuyerRub:fact(value)}}));
  assert.deepEqual(summaryOrderDays({rows})[0].netBuyer,fact(0.29));
  assert.deepEqual(summaryOrderDays({rows,totals:{netBuyerRub:fact(0.29,true)}})[0].netBuyer,fact(0.29));
  const zeroAndUnknown = [rows[0],{...rows[1],totals:{netBuyerRub:fact(null,true)}},
    {...rows[2],totals:{netBuyerRub:fact(-0.1)}}];
  assert.deepEqual(summaryOrderDays({rows:zeroAndUnknown})[0].netBuyer,fact(null,true));
});

test('an unpriced FBO cabinet does not erase known buyer subtotals, other days, or confirmed unit buyout', () => {
  const ozon = (id,date,scheme,quantity,buyer)=>({id,date,scheme,ordered:quantity,sold:quantity,
    recon:{status:'delivered',orderId:id,buyer},
    ozonFunnel:{ordered:quantity,sold:quantity,partial:0,refunded:0,refused:0}});
  const accounts = [
    {org:'ORG1',market:'OZON',store:'FBO',orders:[ozon('A','2026-11-06','FBO',3,null)]},
    {org:'ORG1',market:'OZON',store:'FBS',orders:[ozon('B','2026-11-05','FBS',2,20000)]},
    {org:'ORG2',market:'YM',store:'YM',orders:[{id:'Y',date:'2026-11-07',scheme:'FBY',ordered:1,sold:1,
      recon:{orderId:'Y',bought:1,returned:0,refused:0,open:0,preDispatch:0,buyer:12500,netBuyer:12500}}]}
  ];
  const all = {year:'2026',month:'11',org:'ALL',market:'ALL',scheme:'ALL'};
  const load = scope=>reconcileMarketplaceOrders(accounts,{...all,...scope},'2026-12-03',{total:3,missing:0});
  const combined = load({});
  assert.deepEqual(combined.totals.orderedUnits,fact(6));
  assert.deepEqual(combined.totals.netUnits,fact(6));
  assert.deepEqual(combined.totals.netBuyerRub,fact(325,true));
  assert.deepEqual(combined.honestBuyoutRate,{...fact(100),eligibleUnits:6,netUnits:6});
  const days = Object.fromEntries(summaryOrderDays(combined).map(day=>[day.date,day.netBuyer]));
  assert.deepEqual(days,{'2026-11-05':fact(200,true),'2026-11-06':fact(null,true),'2026-11-07':fact(125)});
  const fbo = load({org:'ORG1',market:'OZON',scheme:'FBO'});
  assert.deepEqual(fbo.totals.netUnits,fact(3));
  assert.deepEqual(fbo.totals.netBuyerRub,fact(null,true));
  const ym = load({org:'ORG2',market:'YM',scheme:'FBO'});
  assert.deepEqual(ym.totals.netUnits,fact(1));
  assert.deepEqual(ym.totals.netBuyerRub,fact(125));
});

test('seller-price orders are distinct from buyer price, do not infer missing value, and preserve exact zero',()=>{
  const finance={actualOrders:{source:'dot',priceBasis:'buyer',sellerAmount:{value:92231897,partial:false},
    amount:{value:40473966.22},units:{value:18640},count:{value:15979}}};
  const card=summarySellerOrderCard(finance);
  assert.equal(card.value,92231897);
  assert.equal(card.headline.value,92231897);
  assert.equal(card.quantity.value,18640);
  assert.equal(card.rows[1].value,40473966.22);
  assert.equal(card.rate.value,null);
  assert.equal(summarySellerOrderCard({actualOrders:{amount:{value:40473966.22}}}).value,null);
  assert.equal(summarySellerOrderCard({actualOrders:{sellerAmount:{value:0}}}).value,0);
});
