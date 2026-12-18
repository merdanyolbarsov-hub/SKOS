import {scopedYandexPartner,yandexReportDay} from './marketplace-finance-reports.mjs?v=20261220-summary-kernel';
import {yandexMoneyCents} from './marketplace-yandex-payments.mjs?v=20261220-summary-kernel';

const normalize = value=>String(value ?? '').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const columns = {
  id:['id магазинов','id магазина'], business:['id бизнес аккаунта'], name:['названия магазинов','название магазина'], inn:['инн'],
  order:['номер заказа или отгрузки','номер заказа'], date:['дата и время оказания услуги','дата оказания услуги'],
  amount:['стоимость услуги','стоимость платного хранения']
};
const serviceHeaders = ['статус заказа','номер заказа','id магазинов','дата услуги','все услуги маркета за заказы',
  'доставка покупателю','хранение','буст продаж','размещение товаров на витрине','штрафы'];

function serviceColumns(rows) {
  for (const [index,row] of rows.slice(0,40).entries()) {
    const labels = row.map(normalize);
    const fields = Object.fromEntries(Object.entries(columns).map(([field,options])=>{
      const matches = labels.flatMap((value,i)=>options.some(label=>value===label || value.endsWith(' '+label)) ? [i] : []);
      return [field,matches.length===1 ? matches[0] : undefined];
    }));
    if (fields.amount!=null) return {fields,rows:rows.slice(index+1)};
  }
  return null;
}

export function yandexServicesTable(sheets,account,from,through,identity) {
  const table = [serviceHeaders];
  if (!sheets) return table;
  const staged = [];
  let recognized = false;
  for (const sheet of sheets) {
    const layout = serviceColumns(sheet.rows);
    if (!layout) continue;
    recognized = true;
    const title = normalize(sheet.name);
    const charge = /хранени/.test(title) ? 6 :
      /доставк|перевозк|логистик|забор заказов|обработк[аи] заказов|складская обработка/.test(title) ? 5 :
      /буст|реклам|баннер|рассылк|уведомлен|полки/.test(title) ? 7 :
      /размещение товаров|поручение на продажу|вознаграждение за продажу/.test(title) ? 8 :
      /штраф|неустойк/.test(title) ? 9 : 4;
    for (const row of layout.rows) {
      const field = key=>String(row[layout.fields[key]] ?? '').trim();
      const value = field('amount');
      if (!value || /^[-—–]$/.test(value)) continue;
      const date = yandexReportDay(field('date'));
      if (!date && !field('business') && !field('order') && !/^\d+$/.test(field('id')) &&
          row.some(cell=>/^(?:итого|всего)(?:\s|:|$)/i.test(cell))) continue;
      if (date && (date<from || date>through)) continue;
      staged.push({id:field('id'),business:field('business'),name:field('name'),inn:field('inn'),order:field('order'),date,value,charge});
    }
  }
  if (!recognized) throw new Error('В отчёте Маркета по стоимости услуг отсутствуют колонки стоимости.');
  const partner = scopedYandexPartner(staged,identity) || String(account.store);
  const inns = staged.filter(row=>row.id===partner).map(row=>row.inn).filter(inn=>/^(?:\d{10}|\d{12})$/.test(inn));
  if (new Set(inns).size>1) throw new Error('В расходах одного магазина есть несколько ИНН. Проверьте «Сверить магазины и ИНН».');
  for (const row of staged) {
    if (!/^\d+$/.test(row.id)) throw new Error('Не подтверждён магазин для части услуг Маркета.');
    if (row.id!==partner) continue;
    if (!row.date || (row.business && row.business!==String(account.business))) {
      throw new Error('Не подтверждены дата или кабинет для части услуг Маркета.');
    }
    const amount = String(yandexMoneyCents(row.value)/100);
    const values = ['оказана',row.order,row.id,row.date,amount,'','','','',''];
    values[row.charge] = amount;
    table.push(values);
  }
  if (staged.length && table.length===1) throw new Error('Отчёт по стоимости услуг не подтвердил данные выбранного магазина.');
  return table;
}
