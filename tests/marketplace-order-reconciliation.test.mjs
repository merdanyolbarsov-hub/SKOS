import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMarketplaceMonthLoader} from '../marketplace-api.mjs';
import {calculateHonestBuyout,reconcileMarketplaceOrders} from '../marketplace-order-reconciliation.mjs';
import {accountKey,marketplaceOrgResolver,normalizeMarketplaceOrderCache} from '../marketplace-operations.mjs';
import {marketplaceOrderCoverage,yandexOrderSourceVersion} from '../marketplace-months.mjs';

const today = '2026-12-17';
const scope = {year:'2026',month:'ALL',org:'ORG',market:'ALL',scheme:'ALL'};
const knownCoverage = {total:12,missing:0};
const unavailableRate = {value:null,partial:true,eligibleUnits:null,netUnits:null};
const monthLoader = (account,fetcher)=>createMarketplaceMonthLoader(
  {proxy:'https://relay.example',relayKey:'test',accounts:[account]},
  {fetcher,now:()=>Date.parse(today+'T12:00:00Z'),wait:async()=>{},retries:0});
const line = data=>({id:'1',sku:'item',date:'2026-12-01',ordered:1,scheme:'FBS',...data});

test('summary API orders exclude only dates, cabinets and schemes represented by a financial report',()=>{
  const order = (id,date,scheme='FBS')=>line({id,date,scheme,art:'local-SKU',sold:1,
    recon:{buyer:10000,seller:11000,status:'delivered'},ozonFunnel:{ordered:1,sold:1,partial:0,refunded:0,refused:0}});
  const covered = {org:'ORG',market:'OZON',store:'101',orders:[order('old','2026-12-10'),
    order('next','2026-12-11'),order('different-scheme','2026-12-10','FBO')]};
  const otherStore = {...covered,store:'202',orders:[order('other-store','2026-12-10')]};
  const otherEntity = {...covered,org:'OTHER',orders:[order('other-entity','2026-12-10')]};
  const result = reconcileMarketplaceOrders([covered,otherStore,otherEntity],{...scope,org:'ALL'},today,{
    ...knownCoverage,financeCoverage:[{org:'ORG',market:'OZON',store:'101',scheme:'FBS',from:'2026-12-01',through:'2026-12-10'}],
    partitions:[{...knownCoverage,key:'report-end',year:'2026',month:'12',from:'2026-12-10',through:'2026-12-10'}]
  });
  assert.equal(result.totals.orderedBuyerRub.value,400);
  assert.equal(result.partitions['report-end'].totals.orderedBuyerRub.value,300);
  assert.deepEqual(result.financeActivity.map(({art,quantity})=>[art,quantity]),
    [['local-SKU',2],['local-SKU',1],['local-SKU',1]]);
});

test('masked finance projection keeps verified return reasons for fully returned product lines',()=>{
  const order = (id,date,reason)=>line({id,date,art:'local-SKU',sold:1,
    returnReasons:[{reason,qty:1}],recon:{buyer:10000,status:'delivered'},
    ozonFunnel:{ordered:1,sold:1,partial:0,refunded:1,refused:0}});
  const account = {org:'ORG',market:'OZON',store:'101',orders:[order('closed','2026-12-10','Закрытая строка'),
    order('known','2026-12-11','Не подошёл размер'),{...order('overstated','2026-12-12','Лишнее'),
      returnReasons:[{reason:'Лишнее',qty:2}]}, {...order('cancel','2026-12-13','Из причины отмены'),
      sold:0,recon:{status:'cancelled',preDispatch:1,cancelReason:'Отклонён продавцом'},
      ozonFunnel:{ordered:1,sold:0,partial:0,refunded:0,refused:0}}]};
  const wb = {org:'ORG',market:'WB',store:'wb',orders:[line({id:'defect',date:'2026-12-11',art:'WB-SKU'})],
    wbStatusMonths:{'2026-12':{facts:[{id:'defect',date:'2026-12-11',scheme:'FBS',sold:1,returned:1,
      refused:0,preDispatch:0,open:0,returnReason:'Возврат по браку'}]}}};
  const result = reconcileMarketplaceOrders([account,wb],scope,today,{...knownCoverage,
    financeCoverage:[{org:'ORG',market:'OZON',store:'101',scheme:'ALL',from:'2026-12-01',through:'2026-12-10'}]});
  assert.equal(result.totals.returnedAfterBuyout.value,3);
  assert.deepEqual(result.financeActivity,[]);
  assert.deepEqual(result.financeReturnReasons.map(({market,art,reason,qty})=>[market,art,reason,qty]),
    [['OZON','local-SKU','Не подошёл размер',1],['WB','WB-SKU','Возврат по браку',1]]);
  assert.equal(reconcileMarketplaceOrders([account],scope,today,knownCoverage).financeReturnReasons,undefined);
});

test('keeps purchases in the chosen calendar scope and counts recent and stale open orders',()=>{
  const wb = {market:'WB',org:'ORG',store:'wb',orders:[
    line({date:'2026-11-30',recon:{orderId:'checkout-1',seller:13000,buyer:10000}}),
    line({id:'2',sku:'item2',date:'2026-11-30',recon:{orderId:'checkout-1',seller:15000,buyer:12000}}),
    line({id:'3',date:'2026-12-13',recon:{orderId:'checkout-2',seller:12500,buyer:11000}}),
    line({id:'4',date:'2026-12-15'})
  ],wbStatusMonths:{november:{facts:[
    {id:'1',date:'2026-11-30',scheme:'FBS',open:1,preDispatch:0},
    {id:'2',date:'2026-11-30',scheme:'FBS',open:0,preDispatch:1,sold:0,refused:0,returned:0}
  ]},december:{facts:[
    {id:'3',date:'2026-12-13',scheme:'FBS',open:1}
  ]}}};
  const {coverage,totals,rows,from,through} = reconcileMarketplaceOrders([wb],scope,today,knownCoverage);
  assert.equal(from,'2026-01-01');
  assert.equal(through,today);
  assert.equal(coverage.complete,false);
  assert.deepEqual(totals.orders,{value:2,partial:true});
  assert.deepEqual(totals.orderedUnits,{value:4,partial:false});
  assert.deepEqual(totals.orderedSellerRub,{value:405,partial:true});
  assert.deepEqual(totals.marketplaceDiscountRub,{value:75,partial:true});
  assert.deepEqual(totals.cancelledBeforeDispatch,{value:1,partial:true});
  assert.deepEqual(totals.inProgressUnits,{value:2,partial:true});
  assert.deepEqual(totals.recentOpenUnits,{value:1,partial:true});
  assert.equal(rows[0].totals.orders.value,1);
  const totalsOnly = reconcileMarketplaceOrders([wb],{...scope,includeRows:false},today,knownCoverage);
  assert.deepEqual(totalsOnly.totals,totals);
  assert.deepEqual(totalsOnly.coverage,coverage);
  assert.deepEqual(totalsOnly.rows,[]);
  const november = reconcileMarketplaceOrders([wb],{...scope,month:'11'},today,{total:1,missing:0});
  assert.equal(november.through,'2026-11-30');
  assert.deepEqual(november.totals.orders,{value:1,partial:false});
  assert.deepEqual(november.totals.recentOpenUnits,{value:0,partial:false});
});

test('uses directly linked WB sale and return prices without substituting ordered prices',()=>{
  const wb = {market:'WB',org:'ORG',orders:[
    line({ordered:2,recon:{orderId:'order-1',buyer:20000,seller:24000},
      wbOps:[['S1','2026-12-01',100,'',12100,10100],['S2','2026-12-02',102,'',12200,10200],
        ['R1','2026-12-06',100,'',12100,10100]]})
  ]};
  const {totals} = reconcileMarketplaceOrders([wb],scope,today,knownCoverage);
  assert.deepEqual(totals.boughtUnits,{value:2,partial:false});
  assert.deepEqual(totals.returnedAfterBuyout,{value:1,partial:false});
  assert.deepEqual(totals.netUnits,{value:1,partial:false});
  assert.deepEqual(totals.netBuyerRub,{value:102,partial:false});
  assert.deepEqual(totals.netSellerRub,{value:122,partial:false});
  assert.deepEqual(totals.netDiscountRub,{value:20,partial:false});
  assert.deepEqual(totals.boughtBuyerRub,{value:203,partial:false});
  assert.deepEqual(totals.returnedAfterBuyoutBuyerRub,{value:101,partial:false});
});

test('loads matching Ozon FBS price pairs and counts distinct customer orders across postings',async ()=>{
  const account = {market:'OZON',org:'ORG',store:'7',token:'test',syncFrom:'2026-01'};
  const posting = data=>({order_id:981,posting_number:'a-1',in_process_at:'2026-12-01T12:00:00Z',
    status:'delivered',products:[{sku:10,quantity:2,price:{amount:'120',currency:'RUB'}}],
    financial_data:{products:[{product_id:10,quantity:2,price:125.50,customer_price:{amount:'107.25',currency:'RUB'}}]},
    ...data});
  const calls = [];
  const load = monthLoader(account,async (_,options)=>{
    const {operation,body} = JSON.parse(options.body);
    if (operation==='ozon-stock') return Response.json({result:{rows:[]}});
    calls.push([operation,body]);
    const postings = operation==='ozon-fbs' ? [
      posting({}),posting({posting_number:'a-2',status:'delivering'}),
      posting({posting_number:'p-3',status:'cancelled_from_split_pending'}),
      posting({order_id:982,posting_number:'b-1',status:'cancelled',cancellation:{cancelled_after_ship:false,
        cancel_reason:'Товар закончился на складе'}}),
      posting({order_id:983,posting_number:'c-1',status:'cancelled',cancellation:{cancelled_after_ship:true}}),
      posting({order_id:984,posting_number:'d-1',status:'delivered',
        financial_data:{products:[{product_id:10,quantity:1,price:125.50,customer_price:{amount:'107.25',currency:'RUB'}}]}})
    ] : [posting({order_id:985,posting_number:'e-1',financial_data:{products:[{product_id:10,price:122}]}})];
    return Response.json({postings,has_next:false});
  });
  const saved = await load({}, {account,month:'2026-12',from:'2026-12-01',through:'2026-12-01'},today);
  const data = saved[accountKey(account)];
  assert.ok(calls.every(([,body])=>body.with.financial_data));
  assert.equal(data.orders.length,7);
  assert.equal(data.orders.find(row=>row.id==='b-1').recon.cancelReason,'Товар закончился на складе');
  assert.ok(data.orders.every(order=>!Object.hasOwn(order,'returnReason')));
  const bought = data.orders.find(row=>row.id==='a-1');
  bought.ozonFunnel = {ordered:2,sold:2,partial:0,refunded:1,refused:0};
  const refused = data.orders.find(row=>row.id==='c-1');
  refused.ozonFunnel = {ordered:2,sold:0,partial:0,refunded:0,refused:2};
  const {totals,coverage,honestBuyoutRate} = reconcileMarketplaceOrders([data],scope,today,knownCoverage);
  assert.deepEqual(totals.orders,{value:5,partial:false});
  assert.deepEqual(totals.orderedUnits,{value:12,partial:false});
  assert.deepEqual(totals.orderedSellerRub,{value:1004,partial:true});
  assert.deepEqual(totals.orderedBuyerRub,{value:858,partial:true});
  assert.deepEqual(totals.marketplaceDiscountRub,{value:146,partial:true});
  assert.deepEqual(totals.cancelledBeforeDispatch,{value:2,partial:false});
  assert.deepEqual(totals.notRedeemed,{value:2,partial:true});
  assert.deepEqual(totals.inProgressUnits,{value:2,partial:false});
  assert.deepEqual(totals.inProgressBuyerRub,{value:214.5,partial:false});
  assert.deepEqual(totals.recentOpenBuyerRub,{value:0,partial:false});
  assert.deepEqual(totals.cancelledBeforeDispatchBuyerRub,{value:214.5,partial:false});
  assert.deepEqual(totals.boughtBuyerRub,{value:214.5,partial:true});
  assert.deepEqual(totals.returnedAfterBuyoutBuyerRub,{value:107.25,partial:true});
  assert.deepEqual(totals.netBuyerRub,{value:107.25,partial:true});
  assert.deepEqual(totals.netSellerRub,{value:125.50,partial:true});
  assert.equal(coverage.comparisonPartial,true);
  assert.deepEqual(honestBuyoutRate,unavailableRate);
});

test('Yandex distinguishes checkout cancellation, refused items and returned buyer value',async ()=>{
  const account = {market:'YM',org:'ORG',store:'12',business:'21',token:'test',syncFrom:'2026-01'};
  const order = (orderId,status,itemStatuses,extra)=>({orderId,status,creationDate:'2026-12-01',campaignId:12,
    programType:'FBY',items:[{offerId:'sku',count:2,itemStatuses,prices:{payment:{value:150,currencyId:'RUB'},
      cashback:{value:30,currencyId:'RUB'},subsidy:{value:25,currencyId:'RUB'}}}],...extra});
  const load = monthLoader(account,async (_,options)=>{
    const {operation} = JSON.parse(options.body);
    if (operation==='ym-campaigns') return Response.json({campaigns:[{id:12,business:{id:21},placementType:'FBY'}]});
    if (operation==='ym-stock') return Response.json({result:{warehouses:[]}});
    assert.equal(operation,'ym-orders');
    return Response.json({orders:[
      order(1,'CANCELLED',[],{substatus:'USER_NOT_PAID'}),
      order(2,'PARTIALLY_RETURNED',[{status:'DELIVERED_TO_BUYER',count:1},{status:'RETURNED',count:1}]),
      order(3,'CANCELLED',[{status:'REJECTED',count:2}]),
      order(4,'DELIVERED',[{status:'DELIVERED_TO_BUYER',count:2}])
    ]});
  });
  const saved = await load({}, {account,month:'2026-12',from:'2026-12-01',through:'2026-12-01'},today);
  const data = saved[accountKey(account)];
  assert.equal(data.orders.find(row=>row.id==='1').recon.cancelReason,'USER_NOT_PAID');
  assert.ok(data.orders.every(row=>!Object.hasOwn(row,'returnReason')));
  const {totals,honestBuyoutRate} = reconcileMarketplaceOrders([data],scope,today,knownCoverage);
  assert.deepEqual(totals.cancelledBeforeDispatch,{value:2,partial:false});
  assert.deepEqual(totals.notRedeemed,{value:2,partial:false});
  assert.deepEqual(totals.returnedAfterBuyout,{value:1,partial:false});
  assert.deepEqual(totals.netUnits,{value:3,partial:false});
  assert.deepEqual(totals.orderedBuyerRub,{value:720,partial:false});
  assert.deepEqual(totals.notRedeemedBuyerRub,{value:180,partial:false});
  assert.deepEqual(totals.returnedAfterBuyoutBuyerRub,{value:null,partial:true});
  assert.deepEqual(totals.netBuyerRub,{value:180,partial:true});
  assert.deepEqual(totals.marketplaceDiscountRub,{value:null,partial:true});
  assert.deepEqual(honestBuyoutRate,{value:50,partial:false,eligibleUnits:6,netUnits:3});
});

test('the buyout denominator removes all open and pre-dispatch pieces and leaves other losses in scope',()=>{
  const fact = value=>({value,partial:false});
  const totals = {orderedUnits:fact(100),cancelledBeforeDispatch:fact(20),inProgressUnits:fact(30),
    recentOpenUnits:fact(10),notRedeemed:fact(10),returnedAfterBuyout:fact(5),netUnits:fact(35)};
  assert.deepEqual(calculateHonestBuyout(totals),{value:70,partial:false,eligibleUnits:50,netUnits:35});
  assert.deepEqual(calculateHonestBuyout(totals,false),unavailableRate);
  assert.deepEqual(calculateHonestBuyout({...totals,inProgressUnits:{value:10,partial:true}}),unavailableRate);
  assert.deepEqual(calculateHonestBuyout({...totals,inProgressUnits:fact(80),netUnits:fact(0)}),unavailableRate);
  assert.deepEqual(calculateHonestBuyout({...totals,inProgressUnits:fact(80),netUnits:fact(0),
    notRedeemed:fact(0),returnedAfterBuyout:fact(0)}),{value:null,partial:false,eligibleUnits:0,netUnits:0});
});

test('the annual rate labels a complete observed cohort when calendar coverage is partial',()=>{
  const left = line({ordered:10,recon:{orderId:'order',bought:7,returned:1,refused:1,preDispatch:1,open:1}});
  const account = {org:'ORG',market:'YM',store:'12',orders:[left]};
  const missingMonths = {total:12,missing:7};
  const annual = reconcileMarketplaceOrders([account],scope,today,missingMonths);
  assert.deepEqual(annual.honestBuyoutRate,{value:75,partial:true,eligibleUnits:8,netUnits:6});
  assert.deepEqual(annual.totals.orderedUnits,{value:10,partial:true});
  const monthly = reconcileMarketplaceOrders([account],{...scope,month:'12'},today,{total:1,missing:1});
  assert.deepEqual(monthly.honestBuyoutRate,unavailableRate);
  const unresolved = {...left,recon:{...left.recon,refused:null}};
  assert.deepEqual(reconcileMarketplaceOrders([{...account,orders:[unresolved]}],scope,today,missingMonths)
    .honestBuyoutRate,unavailableRate);
  assert.deepEqual(reconcileMarketplaceOrders([{...account,orders:[left,line({scheme:''})]}],
    {...scope,scheme:'FBS'},today,missingMonths).honestBuyoutRate,unavailableRate);
});

test('a contradictory order suppresses the rate even if another order offsets it in the aggregate',()=>{
  const outcomes = {returned:0,preDispatch:0,open:0};
  const account = {org:'ORG',market:'YM',store:'12',orders:[
    line({ordered:2,recon:{...outcomes,bought:2,refused:1}}),
    line({id:'second',ordered:2,recon:{...outcomes,bought:1,refused:0}})
  ]};
  const {totals,honestBuyoutRate} = reconcileMarketplaceOrders([account],scope,today,knownCoverage);
  assert.deepEqual(calculateHonestBuyout(totals),{value:75,partial:false,eligibleUnits:4,netUnits:3});
  assert.deepEqual(honestBuyoutRate,unavailableRate);
});

test('annual and monthly observed rates exclude unverified and contradictory orders from both counts',()=>{
  const classified = line({ordered:10,recon:{bought:6,returned:1,refused:2,preDispatch:1,open:1}});
  const incomplete = line({id:'incomplete',ordered:500,recon:{bought:400,returned:1,open:50,preDispatch:20}});
  const contradictory = line({id:'contradictory',ordered:8,recon:{bought:8,returned:0,refused:8,preDispatch:0,open:0}});
  const open = line({id:'open',ordered:2,recon:{bought:0,returned:0,refused:0,preDispatch:0,open:2}});
  const account = {org:'ORG',market:'YM',store:'12',orders:[classified,incomplete,contradictory,open]};
  const annual = reconcileMarketplaceOrders([account],scope,today,{total:12,missing:4});
  assert.deepEqual(annual.totals.orderedUnits,{value:520,partial:true});
  assert.deepEqual(annual.honestBuyoutRate,unavailableRate);
  assert.deepEqual(annual.observedBuyoutRate,{value:62.5,partial:true,eligibleUnits:8,netUnits:5,
    netBuyerRub:{value:null,partial:true}});
  const monthly = reconcileMarketplaceOrders([account],{...scope,month:'12'},today,knownCoverage);
  assert.deepEqual(monthly.honestBuyoutRate,unavailableRate);
  assert.deepEqual(monthly.observedBuyoutRate,annual.observedBuyoutRate);
  const none = reconcileMarketplaceOrders([{...account,orders:[incomplete,contradictory,open]}],scope,today,knownCoverage);
  assert.deepEqual(none.observedBuyoutRate,{value:null,partial:true,eligibleUnits:0,netUnits:0,
    netBuyerRub:{value:null,partial:true}});
});

test('monthly buyout pools verified units for selected marketplaces and schemes',()=>{
  const date = '2026-12-01';
  const wb = {org:'ORG',market:'WB',store:'7',orders:[
    line({id:'wb',wbOps:[['S1',date,100,'',10000,10000]],recon:{orderId:'wb'}})
  ],wbStatusMonths:{'2026-12':{facts:[{id:'wb',date,scheme:'FBS',sold:1,returned:0,refused:0,open:0,preDispatch:0}]}}};
  const ozon = {org:'ORG',market:'OZON',store:'8',orders:[
    line({id:'ozon',ordered:3,sold:0,recon:{status:'cancelled',open:0},ozonFunnel:{ordered:3,sold:0,partial:0,refunded:0,refused:3}})
  ]};
  const ym = {org:'ORG',market:'YM',store:'9',orders:[
    line({id:'ym',ordered:6,scheme:'FBY',recon:{bought:5,returned:1,refused:1,preDispatch:0,open:0}}),
    line({id:'ym-unknown',ordered:20,scheme:'FBY'})
  ]};
  const rates = selection=>reconcileMarketplaceOrders([wb,ozon,ym],{...scope,month:'12',...selection},today,{total:3,missing:1});
  assert.deepEqual(rates({}).observedBuyoutRate,{value:50,partial:true,eligibleUnits:10,netUnits:5,
    netBuyerRub:{value:100,partial:true}});
  assert.deepEqual(rates({market:'Wildberries'}).observedBuyoutRate,{value:100,partial:true,eligibleUnits:1,netUnits:1,
    netBuyerRub:{value:100,partial:false}});
  assert.deepEqual(rates({market:'Яндекс Маркет',scheme:'FBO'}).observedBuyoutRate,
    {value:4/6*100,partial:true,eligibleUnits:6,netUnits:4,netBuyerRub:{value:null,partial:true}});
  assert.equal(rates({market:'YM',scheme:'FBS'}).observedBuyoutRate.value,null);
});

test('refusals alone do not show 0 percent when other buyouts or dates are unverified',()=>{
  const refusal = line({id:'refused',ordered:3,sold:0,recon:{status:'cancelled',open:0},
    ozonFunnel:{ordered:3,sold:0,partial:0,refunded:0,refused:3}});
  const unverifiedRefunds = line({id:'pending-refunds',ordered:10,sold:10,recon:{status:'delivered',open:0}});
  const account = {org:'ORG',market:'OZON',store:'8',orders:[refusal,unverifiedRefunds]};
  const monthly = {...scope,month:'12',market:'OZON',scheme:'FBS'};
  const incomplete = reconcileMarketplaceOrders([account],monthly,today,{total:1,missing:0});
  assert.deepEqual(incomplete.honestBuyoutRate,unavailableRate);
  assert.deepEqual(incomplete.observedBuyoutRate,{value:null,partial:true,eligibleUnits:3,netUnits:0,
    netBuyerRub:{value:0,partial:false}});
  account.orders = [refusal];
  const undercovered = reconcileMarketplaceOrders([account],monthly,today,{total:1,missing:1});
  assert.equal(undercovered.observedBuyoutRate.value,null);
  const annual = reconcileMarketplaceOrders([account],{...monthly,month:'ALL'},today,{total:12,missing:1});
  assert.equal(annual.honestBuyoutRate.value,null);
  const full = reconcileMarketplaceOrders([account],monthly,today,{total:1,missing:0});
  assert.deepEqual(full.honestBuyoutRate,{value:0,partial:false,eligibleUnits:3,netUnits:0});
  assert.equal(full.observedBuyoutRate.value,0);
});

test('observed net buyer value uses the classified cohort and reports missing or estimated prices',()=>{
  const outcome = {preDispatch:0,open:0,refused:0,returned:0};
  const exact = line({id:'exact',ordered:3,recon:{...outcome,bought:3,buyer:60015}});
  const unclassified = line({id:'unclassified',ordered:20,recon:{...outcome,bought:20,netBuyer:100000,statusPartial:true}});
  const unpriced = line({id:'unpriced',ordered:2,recon:{...outcome,bought:2}});
  const ym = {org:'ORG',market:'YM',store:'7',orders:[exact,unclassified]};
  const ozon = {org:'ORG',market:'OZON',store:'8',orders:[
    line({id:'estimated',ordered:2,sold:2,recon:{status:'delivered',buyer:30010,open:0},
      ozonFunnel:{ordered:2,sold:2,partial:0,refunded:0,refused:0}})
  ]};
  const calculate = accounts=>reconcileMarketplaceOrders(accounts,{...scope,month:'12'},today,knownCoverage);
  const exactCohort = calculate([ym]);
  assert.equal(exactCohort.totals.netBuyerRub.value,1600.15);
  assert.deepEqual(exactCohort.observedBuyoutRate,{value:100,partial:true,eligibleUnits:3,netUnits:3,
    netBuyerRub:{value:600.15,partial:false}});
  assert.deepEqual(calculate([{...ym,orders:[...ym.orders,unpriced]}]).observedBuyoutRate,
    {value:100,partial:true,eligibleUnits:5,netUnits:5,netBuyerRub:{value:600.15,partial:true}});
  assert.deepEqual(calculate([ym,ozon]).observedBuyoutRate,
    {value:100,partial:true,eligibleUnits:5,netUnits:5,netBuyerRub:{value:900.25,partial:true}});
});

test('preserves closed estimates and distinguishes no loaded data from confirmed zero',()=>{
  const all = reconcileMarketplaceOrders([],scope,today,{total:12,missing:12});
  assert.deepEqual(all.totals.orderedUnits,{value:null,partial:true});
  assert.equal(all.coverage.complete,false);
  const empty = reconcileMarketplaceOrders([],scope,today,{total:12,missing:0});
  assert.deepEqual(empty.totals.orderedUnits,{value:0,partial:false});
  assert.equal(empty.coverage.complete,true);
  const selected = reconcileMarketplaceOrders([{market:'WB',org:'ORG',orders:[line({scheme:''})]}],
    {...scope,scheme:'FBS'},today,knownCoverage);
  assert.deepEqual(selected.totals.orderedUnits,{value:null,partial:true});
});

test('normalizes legal aliases, cabinet and market identifiers, and retains confirmed schemes across filters',()=>{
  const resolve = marketplaceOrgResolver([{id:'ORG',name:'ООО «Скос»',aliases:['Старое название']},{id:'OTHER',name:'ИП А'}]);
  const month = '2026-12';
  const period = {from:month+'-01',through:today};
  const wb = {org:'Старое название',market:'Wildberries',store:'',syncFrom:month,
    syncedMonths:{[month]:period},
    orders:[line({scheme:'',date:'2026-12-03',orderedRub:123.45})],
    wbStatusMonths:{[month]:{facts:[{id:'1',date:'2026-12-03',scheme:'FBO',open:1,sold:0}]}}};
  const ym = {org:'ООО Скос',market:'Яндекс Маркет',store:'12',syncFrom:month,
    syncedMonths:{[month]:{...period,sourceVersion:yandexOrderSourceVersion}},
    orders:[line({scheme:'FBY',ordered:4,orderedRub:410})]};
  const ozon = {org:'OTHER',market:'OZON',store:'8',syncFrom:month,
    syncedMonths:{[month]:{...period,postingPartial:true,postingIssues:['FBO — HTTP 403'],postingsChecked:period}},
    orders:[line({ordered:8,recon:{orderId:'120',buyer:50000}})]};
  const cached = normalizeMarketplaceOrderCache({wb,ym,ozon},resolve);
  const calculate = selection=>{
    const filter = {year:'2026',month:'12',org:'ALL',market:'ALL',scheme:'ALL',...selection};
    return reconcileMarketplaceOrders(Object.values(cached),filter,today,marketplaceOrderCoverage([],cached,filter,today));
  };
  assert.deepEqual(calculate({org:'ORG',scheme:'FBO'}).totals.orderedUnits,{value:5,partial:false});
  assert.deepEqual(calculate({market:'ВБ',scheme:'FBO'}).totals.inProgressUnits,{value:1,partial:false});
  assert.deepEqual(calculate({market:'YANDEX MARKET',scheme:'FBY'}).totals.orderedBuyerRub,{value:410,partial:false});
  assert.deepEqual(calculate({shop:accountKey({...ym,market:'YM',org:'ORG'}),scheme:'FBO'}).totals.orderedUnits,{value:4,partial:false});
  assert.deepEqual(calculate({org:'OTHER',scheme:'FBS'}).totals.orderedUnits,{value:8,partial:false});
  assert.deepEqual(calculate({org:'OTHER',scheme:'FBO'}).totals.orderedUnits,{value:null,partial:true});
});

test('unquoted legacy labels resolve only to an unambiguous legal entity',()=>{
  const resolve = marketplaceOrgResolver([
    {id:'A',name:'ООО «Скос»'},{id:'B',name:'ООО «Другой»'},{id:'C',name:'ООО "Дру гой"',aliases:['ООО Другой']}
  ]);
  assert.equal(resolve('ООО Скос'),'A');
  assert.equal(resolve('ООО Другой'),'C');
  assert.equal(resolve('ООО «Другой»'),'B');
  const ambiguous = marketplaceOrgResolver([{id:'B',name:'ООО «Другой»'},
    {id:'C',name:'ООО Другой',aliases:['ООО ДРУГОЙ']}]);
  assert.equal(ambiguous('ООО Другой'),'C');
  const conflicting = marketplaceOrgResolver([{id:'B',name:'ООО «Другой»'},{id:'C',name:'ООО "Другой"'}]);
  assert.equal(conflicting('ООО Другой'),'ООО Другой');
});

test('month indexing across all years matches a fresh per-snapshot selection',()=>{
  const account = {market:'YM',org:'ORG',store:'7',orders:[
    line({id:'a',date:'2026-12-01',ordered:2}),line({id:'b',date:'2027-12-01',ordered:3}),line({id:'c',date:'2027-11-01',ordered:10})
  ]};
  const view = {...scope,year:'ALL',month:'12'}, today = '2027-12-17';
  const snapshot = new WeakMap();
  const first = reconcileMarketplaceOrders([account],view,today,knownCoverage,snapshot);
  assert.deepEqual(first,reconcileMarketplaceOrders([account],view,today,knownCoverage));
  assert.equal(first.totals.orderedUnits.value,5);
  account.orders = account.orders.map(row=>row.id==='c' ? {...row,date:'2027-12-03'} : row);
  assert.equal(reconcileMarketplaceOrders([account],view,today,knownCoverage,snapshot).totals.orderedUnits.value,15);
  account.orders[0] = {...account.orders[0],date:'2026-11-30'};
  assert.equal(reconcileMarketplaceOrders([account],view,today,knownCoverage).totals.orderedUnits.value,13);
});

test('calendar partitions assign an order to its first admitted date and keep Today independent',()=>{
  const delivered = (id,date,ordered,buyer,orderId,scheme='FBS')=>line({id,date,ordered,sold:ordered,scheme,
    recon:{orderId,status:'delivered',buyer},ozonFunnel:{ordered,sold:ordered,partial:0,refunded:0,refused:0}});
  const december = delivered('b','2026-12-02',3,31500,'41');
  const shop = {market:'Озон',org:'ORG',store:'one',orders:[
    december,delivered('future',today,2,24000,'41'),delivered('a','2026-11-30',2,21000,41),
    delivered('c','2026-12-14',1,10500,'new'),{...december},delivered('invalid','2026-11-31',55,550000,'bad'),
    delivered('fbo','2026-11-29',5,null,'new','FBO')
  ]};
  const sibling = {...shop,market:'OZON',store:'two',orders:[delivered('d','2026-12-08',1,22000,'41')]};
  const main = {...scope,from:'2026-11-29',through:'2026-12-16',market:'OZON',scheme:'FBS'};
  const periods = [
    {key:'2026-11',year:'2026',month:'11',from:'2026-11-29',through:'2026-11-30',total:2,missing:0},
    {key:'2026-12',year:'2026',month:'12',from:'2026-12-01',through:main.through,total:2,missing:0},
    {key:'today',from:today,through:today,includeRows:true,total:2,missing:0}
  ];
  const result = reconcileMarketplaceOrders([shop,sibling],main,today,{total:4,missing:0,partitions:periods});
  const november = result.partitions['2026-11'], month = result.partitions['2026-12'], current = result.partitions.today;
  const measured = (value,partial=false)=>({value,partial});
  assert.deepEqual(result.totals.orders,measured(3));
  assert.deepEqual(result.totals.orderedUnits,measured(7));
  assert.deepEqual(result.totals.orderedBuyerRub,measured(850));
  assert.deepEqual(november.totals.orders,measured(1));
  assert.deepEqual(month.totals.orders,measured(2));
  assert.deepEqual(month.totals.orderedUnits,measured(5));
  assert.deepEqual(month.totals.orderedBuyerRub,measured(640));
  assert.deepEqual(month.totals.netBuyerRub,measured(640,true));
  assert.equal(month.orderCountBasis,'first-admitted-date');
  assert.deepEqual(month.rows,[]);
  assert.deepEqual(current.totals.orders,measured(1));
  assert.deepEqual(current.totals.orderedUnits,measured(2));
  assert.deepEqual(current.rows.map(row=>row.date),[today]);
  assert.equal(current.orderCountBasis,undefined);
  const {totals,honestBuyoutRate,observedBuyoutRate} = reconcileMarketplaceOrders([shop,sibling],
    {...main,...periods[1]},today,{total:2,missing:0});
  assert.deepEqual(totals.orders,measured(3));
  assert.deepEqual({...month.totals,orders:totals.orders},totals);
  assert.deepEqual(month.honestBuyoutRate,honestBuyoutRate);
  assert.deepEqual(month.observedBuyoutRate,observedBuyoutRate);
});

test('missing main history qualifies assigned counts without changing local quantities or standalone day coverage',()=>{
  const outcome = {bought:2,returned:0,refused:0,preDispatch:0,open:0,buyer:40000,orderId:'same'};
  const accounts = [{market:'YM',org:'ORG',store:'shop',orders:[
    line({id:'first',date:'2026-11-30',scheme:'FBY',ordered:2,recon:outcome}),
    line({id:'next',date:'2026-12-01',scheme:'FBY',ordered:2,recon:outcome})
  ]}];
  const periods = [
    {key:'2026-12',year:'2026',month:'12',total:1,missing:0},
    {key:'day',from:'2026-12-01',through:'2026-12-01',total:1,missing:0},
    {key:'unfetched',from:'2026-12-02',through:'2026-12-02',total:1,missing:1}
  ];
  const full = reconcileMarketplaceOrders(accounts,scope,today,{total:2,missing:0,partitions:periods});
  assert.deepEqual(full.partitions['2026-12'].totals.orders,{value:0,partial:false});
  const partial = reconcileMarketplaceOrders(accounts,scope,today,{total:2,missing:1,partitions:periods});
  const {partitions} = partial;
  assert.deepEqual(partitions['2026-12'].totals.orders,{value:null,partial:true});
  assert.deepEqual(partitions['2026-12'].totals.orderedUnits,{value:2,partial:false});
  assert.deepEqual(partitions.day.totals.orders,{value:1,partial:false});
  assert.deepEqual(partitions.unfetched.totals.orders,{value:null,partial:true});
});

test('a shared legal name includes linked wallet records while explicit IDs stay scoped',()=>{
  const org = 'Одна организация';
  const resolve = marketplaceOrgResolver([{id:'a',name:org},{id:'b',name:org},{id:'c',name:'Другая организация'}]);
  const accounts = ['a','b','c'].map((id,index)=>({org:id,market:'OZON',store:String(index),
    orders:[line({ordered:(index+1)*2})]}));
  assert.deepEqual(resolve.group(org),['a','b']);
  assert.equal(resolve.group('b'),undefined);
  const named = reconcileMarketplaceOrders(accounts,{...scope,org:resolve(org),orgIds:resolve.group(org)},today,knownCoverage);
  const selected = reconcileMarketplaceOrders(accounts,{...scope,org:'b'},today,knownCoverage);
  assert.deepEqual(named.totals.orderedUnits,{value:6,partial:false});
  assert.deepEqual(selected.totals.orderedUnits,{value:4,partial:false});
});

test('canonical snapshots win overlapping months and keep nonoverlapping legacy orders and coverage',()=>{
  const oldOrg = 'ООО «Скос»', resolve = marketplaceOrgResolver([{id:'ORG',name:oldOrg}]);
  const legacy = {org:oldOrg,market:'Ozon',store:'101',since:'2026-10-01',through:'2026-11-30',
    orders:[
      line({id:'excluded-by-empty',date:'2026-10-03',ordered:50}),
      line({id:'saved-history',date:'2026-11-10',ordered:7}),
      line({id:'moved',date:'2026-11-29',ordered:30}),
      line({id:'overlap',date:'2026-12-11',ordered:90})
    ],ozonReturnMonths:{'2026-11':{checked:'2026-12-10'}}};
  const canonical = {org:'ORG',market:'OZON',store:'101',orders:[line({id:'moved',date:'2026-12-02',ordered:3})],
    syncedMonths:{'2026-10':{from:'2026-10-01',through:'2026-10-31',empty:true},
      '2026-12':{from:'2026-12-01',through:today}}};
  const oldKey = accountKey(legacy), key = accountKey(canonical);
  const cached = normalizeMarketplaceOrderCache({[oldKey]:legacy,[key]:canonical},resolve);
  assert.deepEqual(normalizeMarketplaceOrderCache({[key]:canonical,[oldKey]:legacy},resolve),cached);
  assert.deepEqual(Object.keys(cached),[key]);
  assert.deepEqual(cached[key].orders.map(row=>row.id),['moved','saved-history']);
  assert.deepEqual(cached[key].ozonReturnMonths['2026-11'],{checked:'2026-12-10'});
  const select = month=>{
    const selected = {...scope,month};
    const coverage = marketplaceOrderCoverage([],cached,selected,today);
    return reconcileMarketplaceOrders(Object.values(cached),selected,today,coverage).totals.orderedUnits;
  };
  assert.deepEqual(select('10'),{value:0,partial:false});
  assert.deepEqual(select('11'),{value:7,partial:false});
  assert.deepEqual(select('12'),{value:3,partial:false});
  assert.equal(select('ALL').value,10);
  assert.equal(legacy.orders.length,4);
  assert.equal(canonical.orders.length,1);
});

test('Summary can recover separate saved date slices in one cabinet and month without double counting',()=>{
  const month = '2026-10', oldOrg = 'ООО «Скос»';
  const resolve = marketplaceOrgResolver([{id:'ORG',name:oldOrg}]);
  const canonical = {org:'ORG',market:'OZON',store:'101',orders:[line({date:'2026-10-03',ordered:2})],
    syncedMonths:{[month]:{from:'2026-10-01',through:'2026-10-14'}}};
  const legacy = {org:oldOrg,market:'Ozon',store:'101',
    orders:[line({date:'2026-10-18',ordered:20}),line({id:'2',date:'2026-10-16',ordered:3}),
      line({id:'2',date:'2026-10-16',ordered:3}),line({id:'outside',date:'2026-10-08',ordered:90})],
    syncedMonths:{[month]:{from:'2026-10-15',through:'2026-10-31'}}};
  const key = accountKey(canonical), oldKey = accountKey(legacy);
  const cache = {[key]:canonical,[oldKey]:legacy};
  const source = JSON.stringify(cache);
  const read = () => normalizeMarketplaceOrderCache(cache,resolve,{recoverSeparateDates:true});
  assert.deepEqual(normalizeMarketplaceOrderCache(cache,resolve)[key].orders,canonical.orders);
  const merged = read();
  const filter = {...scope,month:'10'};
  const report = source=>reconcileMarketplaceOrders(Object.values(source),filter,today,
    marketplaceOrderCoverage([],source,filter,today));
  assert.deepEqual(report(merged).totals.orderedUnits,{value:5,partial:false});
  assert.deepEqual(merged[key].orders.map(order=>order.id),['1','2']);
  assert.equal(merged[key].separateOrderRanges[month].length,2);
  assert.equal(JSON.stringify(cache),source);

  legacy.syncedMonths[month] = {from:'2026-10-16',through:'2026-10-31'};
  const gap = read();
  assert.deepEqual(report(gap).totals.orderedUnits,{value:5,partial:true});
  assert.equal(gap[key].syncedMonths[month].through,'2026-10-14');
  assert.equal(gap[key].separateOrderRanges[month][1].from,'2026-10-16');

  legacy.syncedMonths[month] = {from:'2026-10-14',through:'2026-10-31'};
  assert.deepEqual(read()[key],canonical);
  legacy.syncedMonths[month] = {from:'2026-10-15',through:'2026-10-31',postingPartial:true};
  assert.deepEqual(read()[key],canonical);
});
