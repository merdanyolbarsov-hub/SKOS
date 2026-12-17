import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  combineSummaryFinancials, fullSummaryMonths, presetSummaryDates, summaryDateRange,
  summaryFinancials, summaryMetricCards, summaryOrderDays, summaryPayout, summaryReportedNetUnits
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

test('month aggregation adds signed kopecks and retains unavailable individual fields', () => {
  const first = summaryFinancials({available:true,netRevenue:0.1,returns:0,netProfit:19.99,
    parts:[{id:'commission',label:'Комиссия',value:10.23}]},{},20.31);
  const second = summaryFinancials({available:true,netRevenue:0.2,returns:0,netProfit:-20,costIncomplete:true},
    {},-10.29);
  const totals = combineSummaryFinancials([first,second]);
  assert.equal(totals.netRevenue,0.3);
  assert.equal(totals.netProfit,-0.01);
  assert.equal(totals.expectedPayout,10.02);
  assert.equal(totals.returns,0);
  assert.equal(totals.commission,null);
  assert.equal(totals.available,true);
  assert.equal(totals.profitProvisional,true);
  assert.equal(totals.costIncomplete,true);

  for (const months of [[],[first,{...second,provisional:true}],[first,{...second,available:false}]]) {
    const unavailable = combineSummaryFinancials(months);
    assert.equal(unavailable.available,false);
    assert.equal(unavailable.netRevenue,null);
  }
});

test('payouts preserve signed corrections and require a verified value in every report', () => {
  assert.equal(summaryPayout([{expectedPayout:'10.01'},{expectedPayout:0.09},{expectedPayout:-1.05}]),9.05);
  assert.equal(summaryPayout([{expectedPayout:0}]),0);
  for (const reports of [[],[{}],[{expectedPayout:' '}],[{expectedPayout:5},{expectedPayout:null}],
    [{expectedPayout:5,partialDetails:['expectedPayout']}]
  ]) assert.equal(summaryPayout(reports),null);
});

test('reported monthly sales require confirmed sold and returned quantities in every report', () => {
  const completed = [{sQty:'50',rQty:9,ret:100},{sQty:0,rQty:2,ret:25}];
  assert.equal(summaryReportedNetUnits(completed,{}),39);
  assert.equal(summaryReportedNetUnits([], {empty:true}),0);
  assert.equal(summaryReportedNetUnits([{sQty:0,rQty:0}],{}),0);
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
  assert.equal(combineSummaryFinancials([november,finance]).reportedNetUnits,null);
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

test('incomplete cost suppresses the cost and profit headlines and leaves any booked cost in details', () => {
  for (const knownCost of [0,57.32]) {
    const finance = summaryFinancials({available:true,netRevenue:1000,cost:knownCost,costIncomplete:true,netProfit:400});
    assert.equal(finance.cost,knownCost);
    assert.equal(finance.netProfit,400);
    const cards = Object.fromEntries(summaryMetricCards(finance,null,'').map(card=>[card.id,card]));
    assert.equal(cards.cost.status,'Себестоимость не подтверждена');
    assert.equal(cards.profit.status,'Прибыль не подтверждена');
    for (const card of [cards.cost,cards.profit]) {
      assert.equal(card.value,null);
      assert.equal(card.headline.value,null);
      assert.equal(card.rate.value,null);
      const detail = card.rows.find(row=>row.label==='Учтённая себестоимость');
      if (knownCost===0) assert.equal(detail,undefined);
      else assert.deepEqual(detail,{label:'Учтённая себестоимость',value:knownCost,unit:'rub',partial:true});
    }
    assert.ok(!cards.profit.rows.some(row=>row.label==='Чистая прибыль' && Number.isFinite(row.value)));
  }
});

test('profit stays unavailable without full financial reports even when a subtotal exists', () => {
  const withoutReports = summaryFinancials();
  const incompleteReports = summaryFinancials({available:true,netRevenue:1000,cost:230,netProfit:400},{missing:1});
  for (const finance of [withoutReports,incompleteReports]) {
    const cards = Object.fromEntries(summaryMetricCards(finance,null,'').map(card=>[card.id,card]));
    assert.equal(cards.profit.value,null);
    assert.equal(cards.profit.headline.value,null);
    assert.equal(cards.profit.rate.value,null);
    assert.ok(!cards.profit.rows.some(row=>row.label==='Чистая прибыль' && Number.isFinite(row.value)));
  }
});

test('incomplete marketplace expenses suppress profit even when cost is known', () => {
  const finance = summaryFinancials({available:true,netRevenue:1000,netProfit:400,cost:230,feesIncomplete:true},{},550);
  const cards = Object.fromEntries(summaryMetricCards(finance,null,'').map(card=>[card.id,card]));
  assert.equal(cards.profit.status,'Не все расходы МП');
  assert.equal(cards.profit.headline.value,null);
  assert.equal(cards.profit.rate.value,null);
  assert.equal(cards.cost.headline.value,230);
  assert.equal(cards.payout.headline.value,550);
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
    label:'Доля выкупа',value:62.5,unit:'rate',partial:true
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
  assert.deepEqual(scoped,expected.map(row=>({...row,orders:{...row.orders,partial:true},buyer:{...row.buyer,partial:true}})));

  const incomplete = summaryOrderDays({rows,coverage:{missing:1}});
  assert.ok(incomplete.every(row=>row.orders.partial && row.ordered.partial && row.buyer.partial && row.net.partial && row.netBuyer.partial));
  assert.deepEqual(summaryOrderDays(),[]);
});

test('daily net buyer amounts combine signed kopecks and preserve scope-level uncertainty', () => {
  const rows = [0.1,0.2,-0.01].map(value=>({date:'2027-01-03',totals:{netBuyerRub:fact(value)}}));
  assert.deepEqual(summaryOrderDays({rows})[0].netBuyer,fact(0.29));
  assert.deepEqual(summaryOrderDays({rows,totals:{netBuyerRub:fact(0.29,true)}})[0].netBuyer,fact(0.29,true));
});
