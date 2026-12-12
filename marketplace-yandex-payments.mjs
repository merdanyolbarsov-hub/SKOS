import {scopedYandexPartner,yandexReportDay} from './marketplace-finance-reports.mjs?v=20261212-ym-finance';

const fields = {
  id:['id транзакции'], date:['дата транзакции'], amount:['сумма транзакции'], type:['тип транзакции'],
  shop:['id магазинов','id магазина'], business:['id бизнес аккаунта','id кабинета'],
  name:['названия магазинов','название магазина']
};
const required = ['id','date','amount','type','shop'];
const types = new Map([['начисление','accrued'],['удержание','withheld'],['возврат','refunded']]);
const normalize = cell=>String(cell ?? '').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const missing = value=>!value || /^(?:[-—–]+|0+|нет|null|n\/a)$/i.test(value);

function findPaymentsTable(sheets) {
  const tables = sheets.flatMap(sheet=>{
    for (const [index,row] of sheet.rows.slice(0,40).entries()) {
      const headers = row.map(normalize);
      const columns = Object.fromEntries(Object.entries(fields).map(([key,labels])=>{
        const hits = headers.flatMap((cell,i)=>labels.some(label=>cell===label || cell.endsWith(' '+label)) ? [i] : []);
        return [key,hits.length===1 ? hits[0] : undefined];
      }));
      if (required.every(field=>columns[field]!=null)) {
        return [{name:normalize(sheet.name),columns,rows:sheet.rows.slice(index+1)}];
      }
    }
    return [];
  });
  const preferred = tables.filter(table=>['отчет о платежах','transaction date'].includes(table.name));
  const matching = preferred.length ? preferred : tables;
  if (matching.length!==1) throw new Error('В файле Маркета не найден однозначный лист «Отчёт о платежах».');
  return matching[0];
}

export function yandexMoneyCents(value) {
  const match = /^([+-]?)(\d+)(?:\.(\d{1,2})0*)?$/.exec(value.replace(/[\s₽]/g,'').replace(/(?:руб\.?|RUB)$/i,'')
    .replace(',','.').replace(/^−/,'-'));
  if (!match) throw new Error('Маркет передал сумму транзакции в неизвестном формате.');
  const cents = Number(match[2])*100+Number((match[3] || '').padEnd(2,'0'));
  if (!Number.isSafeInteger(cents)) throw new Error('Сумма транзакции Маркета превышает точность расчёта.');
  return match[1]==='-' ? -cents : cents;
}

export function summarizeYandexPayments(sheets,account,from,through,identity) {
  const {columns,rows} = findPaymentsTable(sheets);
  const staged = [];
  for (const row of rows) {
    const field = key=>String(row[columns[key]] ?? '').trim();
    const transaction = field('id'), type = normalize(field('type'));
    const date = yandexReportDay(field('date'));
    const id = field('shop'), business = field('business'), value = field('amount');
    if (!types.has(type) && !((type && !missing(transaction)) || ((id || business || date) && value))) continue;
    if (date && (date<from || date>through)) continue;
    staged.push({transaction,date,type,id,business,name:field('name'),value});
  }
  if (!staged.length) return null;
  const partner = scopedYandexPartner(staged,identity) || String(account.store);
  const relevant = staged.filter(row=>row.id===partner);
  if (!relevant.length || staged.some(row=>!/^\d+$/.test(row.id))) {
    throw new Error('Маркет не подтвердил магазин для строк отчёта по платежам.');
  }
  const seen = new Map();
  const totals = {accrued:0,withheld:0,refunded:0};
  let undated = 0, withoutId = 0;
  for (const row of relevant) {
    if (row.business && row.business!==String(account.business)) throw new Error('Отчёт по платежам содержит другой кабинет.');
    const type = types.get(row.type);
    if (!type) throw new Error('Маркет вернул неизвестный тип платёжной транзакции.');
    if (!row.date) undated++;
    if (missing(row.transaction)) withoutId++;
    if (!row.date || missing(row.transaction)) continue;
    const cents = yandexMoneyCents(row.value);
    if (type==='accrued' && cents<0) throw new Error('Маркет вернул начисление с отрицательным знаком.');
    const amount = Math.abs(cents);
    const signature = JSON.stringify([row.date,type,amount]);
    if (seen.has(row.transaction)) {
      if (seen.get(row.transaction)!==signature) throw new Error('Маркет передал разные суммы по одному ID транзакции.');
      continue;
    }
    seen.set(row.transaction,signature);
    totals[type] += amount;
  }
  const net = totals.accrued-totals.withheld-totals.refunded;
  if (![net,...Object.values(totals)].every(Number.isSafeInteger)) throw new Error('Итог отчёта Маркета превышает точность расчёта.');
  if (!seen.size) throw new Error('В платёжных строках выбранного магазина не подтверждены дата или ID транзакции.');
  return {from,through,net,...totals,transactions:seen.size,
    ...((undated || withoutId) && {partial:{undated,withoutId}})};
}
