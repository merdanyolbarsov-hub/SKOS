import assert from 'node:assert/strict';
import {test} from 'node:test';
import {summarizeYandexPayments,yandexPaymentSellers} from '../marketplace-yandex-payments.mjs';

const header = ['ID транзакции','Дата транзакции','Сумма транзакции','Тип транзакции','ID магазинов','ID бизнес-аккаунта','Названия магазинов'];
const account = {business:'12',store:'42'};
const identity = {business:'12',name:'Кабинет'};
const row = (id,date,amount,type,store = '991',name = 'Кабинет')=>[id,date,amount,type,store,'12',name];
const read = rows=>summarizeYandexPayments([{rows:[header,...rows]}],account,'2026-11-01','2026-11-30',identity);

test('monthly payment totals use transaction dates, divide by store and count each transaction once',()=>{
  const accrual = row('t1','25.11.2026','1 000,00','Начисление');
  const result = read([accrual,accrual,row('t2','2026-11-26','-100','Удержание'),row('t3','2026-11-27','50','Возврат'),
    row('t4','2026-12-01','700','Начисление'),row('t5','2026-11-27','800','Начисление','992','Соседний магазин')]);
  assert.deepEqual(result,{from:'2026-11-01',through:'2026-11-30',net:85000,
    accrued:100000,withheld:10000,refunded:5000,transactions:3});
});

test('conflicting signed data and unassigned amounts cannot produce a published total',()=>{
  assert.throws(()=>read([row('t1','2026-11-25','20','Начисление'),row('t1','2026-11-25','40','Начисление')]),
    /разные суммы/);
  assert.throws(()=>read([row('t1','2026-11-25','20','Начисление'),row('t2','2026-11-25','40','Начисление','')]),
    /не подтвердил магазин/);
  assert.throws(()=>read([row('t1','2026-11-25','-20','Начисление')]),/отрицательным знаком/);
});

test('the transaction sheet takes priority over similar export tabs',()=>{
  const result = summarizeYandexPayments([
    {name:'Данные о начислениях',rows:[header,row('t2','2026-11-25','80','Начисление')]},
    {name:'transaction_date',rows:[header,row('t1','2026-11-25','30','Начисление')]}
  ],account,'2026-11-01','2026-11-30',identity);
  assert.equal(result.net,3000);
});

test('localized dates and Excel serials are accepted while incomplete rows stay outside a partial payment total',()=>{
  const excel = (Date.UTC(2026,10,27)-Date.UTC(1899,11,30))/86400000;
  const result = read([
    row('a','25.11.2026, 10:30','100','Начисление'),
    row('b',excel,'-15','Удержание'),
    row('—','26.11.2026','400','Начисление'),
    row('c','31.11.2026','800','Начисление'),
    row('','2026-12-01','500','Начисление'),
    ['Итого','','1385'],
    row('t','—','800','Начисление','992','Соседний магазин')
  ]);
  assert.equal(result.net,8500);
  assert.equal(result.transactions,2);
  assert.deepEqual(result.partial,{undated:1,withoutId:1});
  assert.throws(()=>read([row('—','25.11.2026','400','Начисление')]),/не подтверждены дата или ID/);
});

test('unknown Yandex payment types leave verified transactions available as a partial total',()=>{
  const accrual = row('a','2026-11-25','120','Начисление');
  const result = read([
    accrual,accrual,row('b','2026-11-26','-20','Удержание'),row('c','2026-11-27','10','Возврат'),
    row('d','2026-11-27','500','Неизвестная операция'),row('e','2026-11-28','нет суммы','Неизвестная операция'),
    row('f','2026-12-01','200','Неизвестная операция'),
    row('g','2026-11-28','300','Неизвестная операция','992','Соседний магазин')
  ]);
  assert.deepEqual(result,{from:'2026-11-01',through:'2026-11-30',net:9000,
    accrued:12000,withheld:2000,refunded:1000,transactions:3,partial:{undated:0,withoutId:0,unknownType:2}});
});

test('unknown types cannot produce a complete payment total or share the ID of a verified transaction',()=>{
  const unknown = row('a','2026-11-25','20','Неизвестная операция');
  assert.throws(()=>read([unknown]),/нет подтверждённых платёжных транзакций.*неизвестным типом: 1/);
  assert.throws(()=>read([unknown,row('a','2026-11-25','20','Начисление')]),/разные типы по одному ID/);
  assert.throws(()=>read([unknown,row('b','2026-11-25','20','Начисление','')]),/не подтвердил магазин/);
  assert.throws(()=>read([unknown,row('b','2026-11-25','-20','Начисление')]),/отрицательным знаком/);
});

test('seller diagnostics distinguish two tax IDs sharing the same report store and protect its financial total',()=>{
  const first = [...row('t1','2026-05-05','120','Начисление'), '123456789012','001/26'];
  const second = [...row('t2','2026-05-19','240','Начисление'), '2234567890','002/26'];
  const final = [...row('t3','2026-05-27','10','Возврат'), '123456789012','001/26'];
  const undated = [...row('t4','','10','Возврат'), '2234567890','002/26'];
  const sheets = [{name:'Отчёт о платежах',rows:[
    [...header,'Информация о бизнесе/ИНН','Информация о бизнесе/Номера договоров на размещение'],first,second,final,undated
  ]}];
  assert.deepEqual(yandexPaymentSellers(sheets,account,'2026-05-01','2026-05-31'),{
    sellers:[
      {id:'991',name:'Кабинет',inn:'123456789012',contract:'001/26',first:'2026-05-05',last:'2026-05-27'},
      {id:'991',name:'Кабинет',inn:'2234567890',contract:'002/26',first:'2026-05-19',last:'2026-05-19'}
    ],unconfirmed:1
  });
  assert.throws(()=>summarizeYandexPayments(sheets,account,'2026-05-01','2026-05-31',identity),/несколько ИНН/);
});
