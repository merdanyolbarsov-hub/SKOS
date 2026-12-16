import test from 'node:test';
import assert from 'node:assert/strict';
import {readOzonBalanceDetails,summarizeOzonBalancePages} from '../marketplace-ozon-finance.mjs';
import {buildPayoutReconciliation} from '../summary-reconciliation-payouts.mjs';

const period = '2026-10';
const org = 'ООО «Скос»';
const m = value=>({value,currency_code:'RUB'});
const page = (accrued,payments,services=[])=>({
  total:{accrued:m(accrued),...(payments && {payments})},
  cashflows:{sales:{amount:m(1200),fee:m(-40)},returns:{amount:m(-200),fee:m(5)},services}
});

test('Ozon sums transfers from disjoint balance windows and keeps earned amounts independent',()=>{
  const snapshot = summarizeOzonBalancePages([
    page(899.99,[m(570.01),m(0.01)],[{name:'logistics',amount:m(-20)}]),
    page(790.01,[m(303.99)],[{name:'logistics',amount:m(-10)}])
  ]);
  assert.equal(snapshot.accrued,169000);
  assert.equal(snapshot.paid,87401);
  assert.equal(snapshot.netBuyout,200000);
  assert.equal(snapshot.servicesNet,-3000);
  assert.deepEqual(snapshot.details.at(-1),['logistics',-3000]);
  assert.equal(summarizeOzonBalancePages([page(100,[])]).paid,0);
  assert.equal(summarizeOzonBalancePages([page(100,[]),page(100)]).paid,null);
  assert.equal(summarizeOzonBalancePages([page(100,[{currency_code:'USD',value:10}])]).paid,null);
});

test('Ozon requests overlapping-free balance windows for a 31-day month',async()=>{
  const requests = [];
  let clock = 0;
  const result = await readOzonBalanceDetails({proxy:'https://relay.example',relayKey:'fixture'},
    {org:'org',market:'OZON',store:'123',client:'123',token:'fixture'},'2026-10','2026-11-02',{
      now:()=>clock,wait:async ms=>{clock+=ms;},
      fetcher:async (_,options)=>{
        const {operation,body} = JSON.parse(options.body);
        assert.equal(operation,'ozon-balance');
        requests.push(body);
        return Response.json(page(30,[m(10)]));
      }
    });
  assert.deepEqual(requests,[{date_from:'2026-10-01',date_to:'2026-10-30'},
    {date_from:'2026-10-31',date_to:'2026-10-31'}]);
  assert.equal(result.from,'2026-10-01');
  assert.equal(result.through,'2026-10-31');
  assert.equal(result.paid,2000);
});

const reports = [{mp:'OZON',org,per:period,marketplaceShop:'shop',rev:1100,expectedPayout:850,realizationNet:1000,
  reverseLogistics:50,log:100,com:90,ads:60}];
const connections = [{key:'shop',market:'OZON',org,label:'Основной кабинет',start:period}];
const snapshot = {accrued:85100,paid:80000,through:'2026-10-31',from:'2026-10-01'};
const build = (options={})=>buildPayoutReconciliation({reports,connections,accounts:{shop:{ozonBalanceMonths:{[period]:snapshot}}},
  today:'2026-11-15',scope:{year:'2026',month:'10',market:'ALL',scheme:'ALL',org},...options});

test('financial buyout, verified services and transfers stay scoped to the Ozon cabinet',()=>{
  const result = build({reports:[...reports,{...reports[0],mp:'WB',expectedPayout:10000},
    {...reports[0],org:'Другое юрлицо',marketplaceShop:'second',expectedPayout:5000}]});
  assert.deepEqual(result.totals,{netBuyout:100000,serviceCosts:25000,reverseLogistics:5000,adjustments:10000,
    expected:85000,paid:80000,delta:5000,apiAccrued:85100,apiDifference:100});
  assert.equal(result.partial,false);
  assert.equal(result.rows[0].label,'Основной кабинет');
  assert.equal(build({scope:{year:'2026',month:'10',market:'OZON',scheme:'FBS'}}).applicable,false);
  assert.equal(build({scope:{year:'2026',month:'10',market:'YM'}}).applicable,false);
});

test('legacy and incomplete balance amounts never turn into confirmed transfers or control differences',()=>{
  const legacy = build({accounts:{shop:{ozonBalanceMonths:{[period]:{accrued:85100,through:'2026-10-31'}}}}});
  assert.equal(legacy.totals.paid,null);
  assert.equal(legacy.totals.delta,null);
  assert.equal(legacy.totals.apiDifference,100);
  const stale = build({accounts:{shop:{ozonBalanceMonths:{[period]:{...snapshot,through:'2026-10-29'}}}}});
  assert.equal(stale.totals.paid,80000);
  assert.equal(stale.rows[0].incomplete.paid,true);
  assert.equal(stale.rows[0].apiThrough,'2026-10-29');
  assert.equal(stale.totals.delta,null);
  assert.equal(stale.totals.apiDifference,null);
  const onlyFbs = build({reports:reports.map(report=>({...report,scheme:'FBS'}))});
  assert.equal(onlyFbs.totals.expected,85000);
  assert.equal(onlyFbs.rows[0].incomplete.expected,true);
  assert.equal(onlyFbs.totals.delta,null);
});

test('unassigned finance cannot be applied to two cabinets or added twice over an assigned document',()=>{
  const unassigned = {...reports[0],marketplaceShop:undefined};
  assert.equal(build({reports:[unassigned]}).totals.expected,85000);
  assert.equal(build({reports:[unassigned,...reports]}).totals.expected,null);
  const duplicate = build({reports:[unassigned],connections:[...connections,{...connections[0],key:'second'}]});
  assert.equal(duplicate.totals.expected,null);
  assert.equal(duplicate.totals.delta,null);
  assert.equal(duplicate.coverage.paid.complete,1);
  assert.equal(duplicate.coverage.paid.expected,2);
});

test('a matching Ozon read supplies realization only when the same saved payout is verified',()=>{
  const matching = realization=>[{...connections[0],checks:{[period]:{
    state:'matched',reconciliation:{expectedCents:85000,realization,reverseLogistics:17}
  }}}];
  const staleReport = {...reports[0],realizationNet:undefined,reverseLogistics:undefined};
  const model = build({reports:[staleReport],connections:matching(1000)});
  assert.equal(model.totals.netBuyout,100000);
  assert.equal(model.totals.reverseLogistics,1700);
  const unrelated = build({reports:[{...staleReport,expectedPayout:850.01}],connections:matching(1000)});
  assert.equal(unrelated.totals.netBuyout,null);
  assert.equal(unrelated.totals.reverseLogistics,null);
});
