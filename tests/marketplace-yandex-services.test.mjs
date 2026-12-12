import assert from 'node:assert/strict';
import {test} from 'node:test';
import {yandexServicesTable} from '../marketplace-yandex-services.mjs';

const account = {store:'42',business:'12'};
const identity = {name:'Кабинет Маркета',business:'12'};
const headings = ['Информация о бизнесе/ID магазинов','Информация о бизнесе/ID бизнес-аккаунта',
  'Информация о бизнесе/Названия магазинов','Информация о заказе и товаре/Номер заказа или отгрузки',
  'Информация об услуге/Дата и время оказания услуги','Информация об услуге/Дата формирования акта',
  'Информация об услуге/Стоимость услуги до мин. тарифа','Информация об услуге/Стоимость услуги'];
const read = sheets=>yandexServicesTable(sheets,account,'2026-11-01','2026-11-30',identity);

test('dated services are charged once in their service month and only to the verified shop',()=>{
  const row = ['991','12',identity.name,'27','29.11.2026, 11:20','2026-12-01','900','40,50'];
  const result = read([
    {name:'Размещение товаров и услуг',rows:[headings,row,
      ['992','12','Другой магазин','28','2026-11-14','','','300'],
      ['991','12',identity.name,'29','2026-12-01','','','90'],
      ['Итого','','','','','','','430,50']]},
    {name:'Хранение невыкупов и возвратов',rows:[headings,[...row.slice(0,3),'',...row.slice(4,7),'15']]}
  ]);
  assert.deepEqual(result.slice(1),[
    ['оказана','27','991','2026-11-29','40.5','','','','40.5',''],
    ['оказана','','991','2026-11-29','15','','15','','','']
  ]);
});

test('undated charges and unidentified shops are kept out of a financial report',()=>{
  assert.throws(()=>read([{name:'Доставка покупателю',rows:[headings,
    ['42','12',identity.name,'27','','2026-11-01','','35']]}]),/Не подтверждены дата/);
  assert.throws(()=>read([{name:'Платное хранение',rows:[headings,
    ['','12',identity.name,'','2026-11-07','','','39']]}]),/Не подтверждён магазин/);
});
