import test from 'node:test';
import assert from 'node:assert/strict';
import {ozonAccrualTable} from '../marketplace-ozon-finance.mjs';

const money = amount=>({amount,currency:'RUB'});
const sale = (id,posting,sku)=>({accrued_category:'POSTING',accrual_id:id,date:'2026-12-14',unit_number:posting,
  total_amount:money('100'),posting:{products:[{sku,commission:{sale_amount:money('100')}}]}});

function reportRows(rows,cached) {
  const [head,...lines] = ozonAccrualTable(rows,[],cached);
  return lines.map(line=>Object.fromEntries(head.map((key,index)=>[key,line[index]])));
}

test('an Ozon accrual uses the exact posting and SKU before unambiguous cabinet-wide offers',()=>{
  const cached = {orders:[
    {id:'old',sku:'42',art:'SKOS-OLD',title:'Старая модель'},
    {id:'new',sku:'42',art:'SKOS-NEW',title:'Новая модель'},
    {id:'repeat',sku:'66',art:'SKOS-SAME',title:'Прежнее название'},
    {id:'again',sku:'66',art:'SKOS-SAME',title:'Новое название'},
    {id:'fallback',sku:'91',art:'91',title:'Номер предложения'},
    {id:'conflict',sku:'57',art:'SKOS-LEFT'},
    {id:'conflict',sku:'57',art:'SKOS-RIGHT'}
  ],stock:[{sku:'77',art:'SKOS-STOCK',title:'Модель со склада'}]};
  const accruals = [sale('1','old','42'),sale('2','new','42'),sale('3','unseen','42'),sale('4','unknown','77'),
    sale('5','fallback','91'),sale('6','conflict','57'),sale('7','unseen','66')];
  const snapshot = JSON.stringify([accruals,cached]);
  const rows = reportRows(accruals,cached);
  assert.deepEqual(rows.map(row=>[row['артикул из кабинета'],row['название из кабинета']]),[
    ['SKOS-OLD','Старая модель'],['SKOS-NEW','Новая модель'],['',''],['SKOS-STOCK','Модель со склада'],
    ['',''],['',''],['SKOS-SAME','']
  ]);
  assert.deepEqual(rows.map(row=>[row['сумма итого'],row['количество'],row.sku,row['номер отправления']]),
    accruals.map(row=>['100.00','0',row.posting.products[0].sku,row.unit_number]));
  assert.equal(JSON.stringify([accruals,cached]),snapshot);
});

test('Ozon seller articles stay scoped to each cabinet and do not attach to common charges',()=>{
  const rows = [sale('1','P','42'),{accrued_category:'NON_ITEM',date:'2026-12-14',accrual_id:'2',unit_number:'P',
    total_amount:money('-20'),non_item_fee:{type_id:1,accrued:money('-20')}}];
  const types = [{id:1,name:'Продвижение'}];
  const first = {stock:[{sku:42,art:'SKOS-A'}]};
  const second = {stock:[{sku:42,art:'SKOS-B'}]};
  assert.equal(ozonAccrualTable(rows,types,first)[1][8],'SKOS-A');
  assert.equal(ozonAccrualTable(rows,types,second)[1][8],'SKOS-B');
  assert.equal(ozonAccrualTable(rows,types,first)[2][8],'');
  assert.equal(ozonAccrualTable(rows,types)[1].length,8);
});
