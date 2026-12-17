import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  combineSummaryFinancials, fullSummaryMonths, presetSummaryDates, summaryDateRange,
  summaryFinancials, summaryMetricCards, summaryOrderDays, summaryPayout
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

test('financial cards use gross sales for returns and net revenue for margins and expenses', () => {
  const data = summaryFinancials({available:true,grossSales:1000,netRevenue:800,returns:200,netProfit:-80,
    logistics:50,advertising:0,cost:100,costIncomplete:true,parts:[{id:'commission',label:'Комиссия',value:100}]});
  const cards = Object.fromEntries(summaryMetricCards(data,null,'Финансовые отчёты').map(card=>[card.id,card]));
  assert.equal(cards.returns.meta,'20% от продаж');
  assert.equal(cards.returns.rows.at(-1).value,20);
  assert.equal(cards.profit.meta,'-10% маржа');
  assert.equal(cards.profit.partial,true);
  assert.equal(cards.commission.meta,'12,5% от выручки');
  assert.equal(cards.logistics.meta,'6,25% от выручки');
  assert.equal(cards.advertising.meta,'0% от выручки');
  assert.equal(cards.cost.partial,true);

  const unavailableRatios = summaryMetricCards({...data,netRevenue:0,grossSales:null},null,'');
  for (const card of unavailableRatios.filter(card=>['profit','returns','commission'].includes(card.id))) {
    assert.equal(card.meta,'');
  }
});

test('order cards retain unknowns and label an observed buyout cohort as partial', () => {
  const orders = {
    totals:{orders:fact(null,true),orderedUnits:fact(11,true),orderedBuyerRub:fact(null,true),
      netUnits:fact(8,true),netBuyerRub:fact(null,true)},
    honestBuyoutRate:fact(null,true),
    observedBuyoutRate:{...fact(62.5,true),eligibleUnits:8,netUnits:5,netBuyerRub:fact(631.13,true)},
    coverage:{notes:['Часть истории недоступна.']}
  };
  const [placed,buyout] = summaryMetricCards(summaryFinancials(),orders,'');
  assert.deepEqual([placed.value,placed.unit,placed.partial],[11,'qty',true]);
  assert.equal(placed.rows[0].value,null);
  assert.deepEqual([buyout.value,buyout.unit,buyout.partial],[631.13,'rub',true]);
  assert.equal(buyout.meta,'5 шт.* · 62,5%*');
  assert.deepEqual(buyout.rows[0],{label:'Чистый выкуп',value:5,unit:'qty',partial:true});
  assert.equal(buyout.rows[2].value,8);
  assert.deepEqual(buyout.rows.at(-1),{
    label:'Доля выкупа',value:62.5,unit:'rate',partial:true
  });
  assert.equal(buyout.note,'Часть истории недоступна.');
});

test('buyout cards with a different partial cohort withhold unrelated money', () => {
  const totals = {netUnits:fact(8),netBuyerRub:fact(1200)};
  const observedBuyoutRate = {...fact(62.5,true),netUnits:5,eligibleUnits:8,netBuyerRub:fact(500,true)};
  const partial = {totals,observedBuyoutRate,honestBuyoutRate:{...fact(50,true),netUnits:8,eligibleUnits:16}};
  const [,partialCard] = summaryMetricCards(summaryFinancials(),partial,'');
  assert.deepEqual([partialCard.value,partialCard.unit,partialCard.partial],[8,'qty',true]);
  assert.equal(partialCard.meta,'50%*');
  assert.equal(partialCard.rows[1].value,null);

  const exact = {...partial,honestBuyoutRate:{...fact(50),netUnits:8,eligibleUnits:16}};
  const [,exactCard] = summaryMetricCards(summaryFinancials(),exact,'');
  assert.deepEqual([exactCard.value,exactCard.unit,exactCard.partial],[1200,'rub',false]);
  assert.equal(exactCard.meta,'8 шт. · 50%');
});

test('daily orders combine cabinets by date without replacing unknowns with zeros', () => {
  const rows = [
    {date:'2026-12-31',totals:{orders:fact(1),orderedUnits:fact(2),orderedBuyerRub:fact(0.1),netUnits:fact(2)}},
    {date:'2027-01-02',totals:{orders:fact(0),orderedUnits:fact(0),orderedBuyerRub:fact(0),netUnits:fact(0)}},
    {date:'2026-12-31',totals:{orders:fact(2),orderedUnits:fact(3,true),orderedBuyerRub:fact(0.2),netUnits:fact(null,true)}},
    {date:'2027-01-01',totals:{orders:fact(null,true),orderedUnits:fact(1),orderedBuyerRub:fact(null,true),netUnits:fact(null,true)}}
  ];
  const expected = [
    {date:'2027-01-02',orders:fact(0),ordered:fact(0),buyer:fact(0),net:fact(0)},
    {date:'2027-01-01',orders:fact(null,true),ordered:fact(1),buyer:fact(null,true),net:fact(null,true)},
    {date:'2026-12-31',orders:fact(3),ordered:fact(5,true),buyer:fact(0.3),net:fact(2,true)}
  ];
  assert.deepEqual(summaryOrderDays({rows,coverage:{missing:0}}),expected);

  const scoped = summaryOrderDays({rows,coverage:{missing:0},totals:{orders:fact(3,true),orderedBuyerRub:fact(0.3,true)}});
  assert.deepEqual(scoped,expected.map(row=>({...row,orders:{...row.orders,partial:true},buyer:{...row.buyer,partial:true}})));

  const incomplete = summaryOrderDays({rows,coverage:{missing:1}});
  assert.ok(incomplete.every(row=>row.orders.partial && row.ordered.partial && row.buyer.partial && row.net.partial));
  assert.deepEqual(summaryOrderDays(),[]);
});
