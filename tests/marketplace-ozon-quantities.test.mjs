import assert from 'node:assert/strict';
import {test} from 'node:test';
import {loadOzonOrderReturns,readOzonFinanceTable} from '../marketplace-ozon-finance.mjs';

const config = {proxy:'https://relay.example',relayKey:'test'};
const account = {org:'org',market:'OZON',store:'12',client:'12',token:'test',syncFrom:'2026-12'};
const day = '2026-12-01';
const money = cents=>({amount:(cents/100).toFixed(2),currency:'RUB'});
const types = [
  {id:1,name:'SaleCommission',description:'Вознаграждение за продажу'},
  {id:2,description:'Сумма реализации'},{id:3,description:'Возврат суммы реализации'},
  {id:4,name:'Shipment',description:'Магистраль'}
];
function daily(id,posting,sku,sale,commission,price) {
  return {accrual_id:id,accrued_category:'POSTING',date:day,unit_number:posting,total_amount:money(sale+commission),
    posting:{products:[{sku,commission:{sale_amount:money(sale),sale_commission:money(commission),seller_price:money(price)}}]}};
}
function item(sku,type,amount,quantity,price,date = day+'T00:00:00Z') {
  return {sku,type_id:type,accrued:money(amount),seller_price:money(price),accrual_date:date,quantity};
}
const posting = (id,accruals)=>({posting_number:id,accruals});

test('Ozon saves explicit customer return reasons only on uniquely matched return quantities',async ()=>{
  const line = (id,sku,ordered,sold,extra={})=>({id,sku,date:day,ordered,sold,scheme:'FBS',...extra});
  const orders = [line('p1','101',3,3),line('p2','102',1,0),line('p3','103',1,1,
    {returnReasons:[{reason:'Старые данные',qty:1}]}),line('p4','104',1,1),line('p4','104',1,1)];
  const input = (id,posting,sku,quantity,type,reason,date='2026-12-02')=>({id,posting_number:posting,
    schema:'FBS',type,return_reason_name:reason,product:{sku,quantity},visual:{status:{sys_name:'Returned'}},
    logistic:{return_date:date+'T12:00:00Z'}});
  const returns = [input(1,'p1',101,1,'ClientReturn','Не подошёл размер'),
    input(2,'p1',101,1,'ClientReturn','Брак','2026-12-03'),
    input(3,'p1',101,1,'ClientReturn','—'),
    input(4,'p2',102,1,'Cancellation','Вы отменили заказ'),
    input(5,'p4',104,1,'ClientReturn','Несопоставимая строка')];
  const result = await loadOzonOrderReturns(config,account,'2026-12','2026-12-04',
    {orders,syncedMonths:{'2026-12':{from:day,through:'2026-12-04'}}},
    {retries:0,fetcher:async (_,options)=>{
      assert.equal(JSON.parse(options.body).operation,'ozon-returns');
      return Response.json({returns,has_next:false});
    }});
  assert.equal(result.facts[0].ozonFunnel.refunded,3);
  assert.deepEqual(result.facts[0].returnReasons,[{reason:'Не подошёл размер',qty:1,returnDate:'2026-12-02'},
    {reason:'Брак',qty:1,returnDate:'2026-12-03'}]);
  assert.equal(result.summary.cancelled,1);
  assert.equal(result.summary.unmatched,1);
  assert.ok(result.facts.slice(1).every(order=>!Object.hasOwn(order,'returnReasons')));
});

async function read(rows,details,{signal} = {}) {
  let clock = 0;
  return readOzonFinanceTable(config,account,'2026-12',day,{
    signal,now:()=>clock,wait:async ms=>{clock += ms;},retries:0,
    fetcher:async (_,options)=>{
      const {operation,body} = JSON.parse(options.body);
      if (operation==='ozon-accruals') return Response.json({last_id:'',accruals:rows});
      if (operation==='ozon-accrual-types') return Response.json({accrual_types:types});
      assert.equal(operation,'ozon-accrual-postings');
      const result = await details(body.posting_numbers);
      return result instanceof Response ? result : Response.json({posting_accruals:result});
    }
  });
}

const movements = table => table.slice(1).filter(([group])=>group==='Продажи' || group==='Возвраты')
  .map(([group,,amount,quantity,sku,,,posting])=>[group,amount,quantity,sku,posting]);

test('Ozon finance accepts only uniquely matched posting, SKU, date, type and exact financial amounts',async ()=>{
  const rows = [daily(1,'p1',987,20000,-1000,10000),daily(2,'p2',987,-10000,500,10000),
    daily(3,'p3',987,20000,-1000,10000),daily(4,'p4',987,20000,0,10000),
    daily(5,'p5',987,20000,0,10000),daily(6,'p6',987,20000,-1000,10000),daily(7,'p6',987,20000,-1000,10000),
    daily(8,'p8',987,20000,-1000,10000),daily(9,'p9',987,-20000,0,10000)];
  const table = await read(rows,numbers=>{
    assert.deepEqual(numbers,['p1','p2','p3','p4','p5','p6','p8','p9']);
    return [posting('p1',[item(987,1,-1000,2,10000),item(987,4,20000,4,5000)]),
      posting('p2',[item(987,1,500,-1,10000)]),
      posting('p3',[item(987,1,-1000,2,10000,'2026-11-30'),item(989,1,-1000,2,10000),item(987,1,-1001,2,10000)]),
      posting('p4',[item(987,1,0,2,10000)]),
      posting('p5',[item(987,2,20000,2,10000),item(987,2,20000,2,10000)]),
      posting('p6',[item(987,1,-1000,2,10000)]),
      posting('p8',[item(987,1,1000,2,10000),item(987,1,-1000,2,11000)]),
      posting('p9',[item(987,3,-20000,2,10000)]),
      posting('foreign',[item(987,1,-1000,100,10000)])];
  });
  assert.deepEqual(movements(table),[
    ['Продажи','200.00','2','987','p1'],['Возвраты','-100.00','1','987','p2'],['Продажи','200.00','0','987','p3'],
    ['Продажи','200.00','2','987','p4'],['Продажи','200.00','0','987','p5'],['Продажи','200.00','0','987','p6'],
    ['Продажи','200.00','0','987','p6'],['Продажи','200.00','0','987','p8'],['Возвраты','-200.00','2','987','p9']
  ]);
  assert.equal(table.slice(1).reduce((sum,row)=>sum+Number(row[2])*100,0),
    rows.reduce((sum,row)=>sum+Number(row.total_amount.amount)*100,0));
});

test('Ozon fetches at most 200 postings per request and keeps money when quantity is unavailable',async ()=>{
  const rows = Array.from({length:201},(_,i)=>daily(i+1,'p'+i,987,20000,-1000,10000));
  const sizes = [];
  const table = await read(rows,numbers=>{
    sizes.push(numbers.length);
    if (numbers.length===1) return Response.json({error:'Request failed'}, {status:503});
    return numbers.map(number=>posting(number,[item(987,2,20000,2,10000)]));
  });
  assert.deepEqual(sizes,[200,1]);
  const sales = movements(table);
  assert.equal(sales.length,201);
  assert.ok(sales.slice(0,200).every(([,amount,quantity])=>amount==='200.00' && quantity==='2'));
  assert.deepEqual(sales[200],['Продажи','200.00','0','987','p200']);
});

test('Ozon does not return a monetary-only report after the quantity request is cancelled',async ()=>{
  const controller = new AbortController(), cancelled = new Error('Cancelled');
  const result = read([daily(1,'p1',987,20000,-1000,10000)],()=>{
    controller.abort(cancelled);
    return [];
  },{signal:controller.signal});
  await assert.rejects(result,error=>error===cancelled);
});
