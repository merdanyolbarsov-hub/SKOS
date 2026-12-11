import {accountKey} from './marketplace-operations.mjs?v=20261211-wb-status';

export function makeFinanceReport(account,org,month,files) {
  const shop = accountKey(account);
  const id = financeId(shop,month);
  const [yr,mo] = month.split('-');
  const report = {id,per:month,yr,mo,org,mp:account.market,marketplaceShop:shop,source:'marketplace-api'};
  const fields = ['rev','ret','ads','log','com','cogs','sQty','rQty','storage','penalties','advertising',
    'otherExpenses','commission','marketplacePoints','expectedPayout'];
  for (const field of fields) {
    const values = files.map(file=>file[field]).filter(value=>value!=null);
    if (values.some(value=>!Number.isFinite(value))) throw new Error('Некорректная сумма финансового отчёта.');
    if (values.length) report[field] = values.reduce((total,value)=>total+value,0);
  }
  return report;
}

const financeId = (shop,month) => 'api-finance:'+JSON.stringify([shop,month]);
const itemReportId = row => row.repId || row.rId || row.reportId;

export function financeReportCovered(data,account,org,month,shop = accountKey(account)) {
  const id = financeId(shop,month);
  if ((data.itemSales || []).some(row=>itemReportId(row)===id && row.lotCosts?.length)) return true;
  return (data.reports || []).some(row=>{
    if (row.id===id) return Boolean(row.apiEdited || row.ymPdfProof || row.ymShops?.length);
    return row.org===org && row.mp===account.market &&
      (row.per || String(row.yr)+'-'+String(row.mo).padStart(2,'0'))===month &&
      (!row.marketplaceShop || row.marketplaceShop===shop);
  });
}

export function applyFinanceReport(data,patch) {
  if (!patch) return;
  const {report,items} = patch;
  if (data.locked?.[report.per]) throw new Error('Месяц '+report.per+' закрыт для изменений.');
  const reports = data.reports || [];
  if (financeReportCovered(data,{market:report.mp},report.org,report.per,report.marketplaceShop)) {
    throw new Error('За '+report.per+' уже есть финансовый отчёт, покрывающий этот кабинет.');
  }
  data.reports = [report,...reports.filter(row=>row.id!==report.id)];
  data.itemSales = [...(data.itemSales || []).filter(row=>itemReportId(row)!==report.id),...items];
}

export function scopeYandexFinanceTables(tables,store) {
  const campaign = String(store);
  const stores = new Set();
  const orders = new Map();
  const candidates = tables.map(table=>{
    const {columns,lineIndex} = table.layout;
    const order = columns.get('номер заказа');
    const shop = columns.get('id магазинов');
    const rows = table.rows.slice(lineIndex+1).map(row=>{
      const number = String(row[order] ?? '').trim();
      const id = String(row[shop] ?? '').trim();
      if (number && /^\d+$/.test(id)) {
        stores.add(id);
        if (!orders.has(number)) orders.set(number,new Set());
        orders.get(number).add(id);
      }
      return {row,number,id};
    });
    return {table,lineIndex,rows};
  });
  if (!stores.size || (stores.size===1 && stores.has(campaign))) return tables;
  if (!stores.has(campaign)) {
    throw new Error('Яндекс Маркет вернул отчёт без строк магазина '+campaign+'. Проверьте ID магазина (Campaign ID) в настройках кабинета.');
  }
  return candidates.map(({table,lineIndex,rows})=>{
    const scoped = rows.filter(({number,id})=>{
      if (!number) return true;
      if (/^\d+$/.test(id)) return id===campaign;
      const matches = orders.get(number);
      if (matches?.size!==1) {
        throw new Error('Яндекс Маркет вернул строки без однозначной привязки к магазину. Суммы отчёта требуют сверки.');
      }
      return matches.has(campaign);
    });
    return {...table,rows:[...table.rows.slice(0,lineIndex+1),...scoped.map(({row})=>row)]};
  });
}
