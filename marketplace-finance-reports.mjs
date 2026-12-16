import {accountKey} from './marketplace-operations.mjs?v=20261211-wb-status';
import './marketplace-finance-period.js?v=20261217-finance-period';

const reportPeriod = globalThis.marketplaceFinanceReportPeriod;

export function makeFinanceReport(account,org,month,files) {
  const shop = accountKey(account);
  const id = financeId(shop,month);
  const [yr,mo] = month.split('-');
  const report = {id,per:month,yr,mo,org,mp:account.market,marketplaceShop:shop,source:'marketplace-api'};
  const fields = ['rev','ret','ads','log','com','cogs','sQty','rQty','storage','penalties','advertising',
    'otherExpenses','commission','marketplacePoints','expectedPayout','realizationNet','reverseLogistics'];
  for (const field of fields) {
    const values = files.map(file=>file[field]).filter(value=>value!=null);
    if (values.some(value=>!Number.isFinite(value))) throw new Error('Некорректная сумма финансового отчёта.');
    if (values.length) report[field] = values.reduce((total,value)=>total+value,0);
  }
  const partialDetails = [...new Set(files.flatMap(file=>file.partialDetails || []))];
  if (partialDetails.length) report.partialDetails = partialDetails;
  return report;
}

const financeId = (shop,month) => 'api-finance:'+JSON.stringify([shop,month]);
const itemReportId = row => row.repId || row.rId || row.reportId;

function financeReportScope(data,market,org,month,shop) {
  const id = financeId(shop,month);
  const reports = (data.reports || []).filter(row=>row.org===org && row.mp===market &&
    reportPeriod(row)===month && (!row.marketplaceShop || row.marketplaceShop===shop));
  const linked = new Set((data.itemSales || []).filter(row=>row.lotCosts?.length).map(itemReportId));
  const conflicts = reports.filter(row=>row.id!==id);
  const api = reports.find(row=>row.id===id);
  const frozen = linked.has(id) || Boolean(api?.apiEdited || api?.ymPdfProof || api?.ymShops?.length);
  return {conflicts,linked,frozen,api};
}

function canReplaceManual(row,linked) {
  return typeof row.id==='string' && row.id && row.source!=='marketplace-api' && !linked.has(row.id) &&
    !row.scheme && !row.ymPdfProof && !row.ymShops?.length &&
    row.wbPayoutReference==null && row.marketplacePayoutReference==null;
}

export function planFinanceReportImport(data,account,org,month,{allowReplacement = false,unscoped = false,auditProtected = false} = {}) {
  const {conflicts,linked,frozen,api} = financeReportScope(data,account.market,org,month,accountKey(account));
  let reason = '';
  if ((frozen || conflicts.length) && !allowReplacement) reason = 'сверка сохранённого отчёта доступна после окончания месяца';
  else if (!unscoped && conflicts.some(row=>!row.marketplaceShop)) reason = 'сохранённый отчёт требует уточнения магазина';
  else if (frozen || conflicts.some(row=>!canReplaceManual(row,linked))) {
    const previous = frozen ? (api && !conflicts.length ? [api] : []) : conflicts;
    if (auditProtected && previous.length && previous.every(row=>!row.scheme)) {
      return {blocked:false,previous,auditOnly:true};
    }
    reason = 'сохранённый отчёт требует уточнения состава или связи с партиями';
  }
  return reason ? {blocked:true,previous:[],reason} : {blocked:false,previous:conflicts};
}

export function financeReportCovered(data,account,org,month) {
  return planFinanceReportImport(data,account,org,month).blocked;
}

function reportFingerprint(report) {
  return JSON.stringify(Object.keys(report).sort().map(key=>[key,report[key]]));
}

function payoutCents(report) {
  const value = report.expectedPayout;
  if ((typeof value!=='number' && typeof value!=='string') || !String(value).trim() ||
      report.partialDetails?.includes('expectedPayout')) return null;
  const scaled = Math.abs(Number(value))*100;
  const cents = Math.round(scaled+Number.EPSILON*scaled);
  return Number.isSafeInteger(cents) ? (Number(value)<0 ? -cents : cents) : null;
}

export function reconcileFinanceReport(finance,previous,{auditOnly = false} = {}) {
  if (!previous.length) return {finance,state:finance ? 'loaded' : 'empty'};
  const oldAmounts = previous.map(payoutCents);
  const oldTotal = oldAmounts.reduce((sum,amount)=>sum+amount,0);
  const apiTotal = finance ? payoutCents(finance.report) : null;
  if (apiTotal==null || oldAmounts.some(amount=>amount==null) || !Number.isSafeInteger(oldTotal)) {
    return {finance:null,state:'unverified'};
  }
  if (Math.abs(oldTotal-apiTotal)<=1) return {finance:null,state:'matched'};
  if (auditOnly) return {finance:null,state:'review',payout:{saved:oldTotal,api:apiTotal}};
  const replaces = previous.map(report=>({id:report.id,fingerprint:reportFingerprint(report)}));
  return {finance:{...finance,replaces},state:'replaced'};
}

function reportConflict(message) {
  return Object.assign(new Error(message),{financeConflict:true});
}

function losesOzonQuantities(report, items, previous, previousItems) {
  const hasSales = row => Number(row.sQty ?? row.sold ?? row.q ?? row.qty) > 0;
  const hasReturns = row => Number(row.rQty ?? row.rq ?? row.retQty) > 0;
  const incoming = [report,...items];
  const losesQuantity = hasQuantity => previousItems.some(hasQuantity) ? !items.some(hasQuantity) :
    previous.some(hasQuantity) && !incoming.some(hasQuantity);
  const returned = Number(report.ret ?? 0);
  const gross = Number(report.rev ?? 0) + returned;
  const partial = report.partialDetails || [];
  if ((gross > 0 && partial.includes('sQty') && previous.some(row=>!row.partialDetails?.includes('sQty')) &&
      [...previous,...previousItems].some(hasSales)) ||
      (returned > 0 && partial.includes('rQty') && previous.some(row=>!row.partialDetails?.includes('rQty')) &&
      [...previous,...previousItems].some(hasReturns))) return true;
  if ((gross > 0 && losesQuantity(hasSales)) || (returned > 0 && losesQuantity(hasReturns))) return true;
  const hasBookedCost = row => Boolean(Number(row.cogs));
  return (gross > 0 || returned > 0) &&
    !incoming.some(hasSales) && !incoming.some(hasReturns) &&
    (previous.some(hasBookedCost) || previousItems.some(hasBookedCost));
}

export function applyFinanceReport(data,patch) {
  if (!patch) return;
  const {report,items,replaces = []} = patch;
  const month = reportPeriod(report);
  if (!month) throw reportConflict('В финансовом отчёте указан некорректный месяц.');
  if (data.locked?.[month]) throw reportConflict('Месяц '+month+' закрыт для изменений.');
  const {conflicts,linked,frozen,api} = financeReportScope(data,report.mp,report.org,month,report.marketplaceShop);
  const expected = new Map(replaces.map(row=>[row.id,row.fingerprint]));
  const scoped = new Set(conflicts);
  const moved = (data.reports || []).some(row=>expected.has(row.id) && !scoped.has(row));
  if (frozen || moved || conflicts.some(row=>!canReplaceManual(row,linked) ||
      expected.get(row.id)!==reportFingerprint(row))) {
    throw reportConflict('За '+report.per+' уже есть финансовый отчёт, покрывающий этот кабинет, или данные изменились во время сверки.');
  }
  const replacedIds = new Set([report.id,...conflicts.map(row=>row.id)]);
  if (report.mp === 'OZON' && (api || conflicts.length)) {
    const previous = api ? [api,...conflicts] : conflicts;
    const previousItems = (data.itemSales || []).filter(row=>replacedIds.has(itemReportId(row)));
    if (losesOzonQuantities(report,items,previous,previousItems)) {
      throw reportConflict('Прежний отчёт Ozon сохранён: в новых начислениях нет количества для сверки продаж, возвратов или себестоимости.');
    }
  }
  data.reports = [report,...(data.reports || []).filter(row=>!replacedIds.has(row.id))];
  data.itemSales = [...(data.itemSales || []).filter(row=>!replacedIds.has(itemReportId(row))),...items];
}

function yandexFinanceOrderNumber(value) {
  const number = String(value ?? '').trim();
  return /^\d+$/.test(number) && Number.isSafeInteger(Number(number)) ? String(Number(number)) : number;
}

export function scopedYandexPartner(rows,identity) {
  if (!identity?.name || !identity.business) return '';
  const norm = value=>String(value ?? '').trim().toLocaleLowerCase('ru').replace(/\s+/g,' ');
  const name = norm(identity.name);
  const target = new Set(rows.filter(row=>(!row.business || row.business===identity.business) &&
    norm(row.name)===name && /^\d+$/.test(row.id))
    .map(row=>row.id));
  if (target.size!==1) return '';
  const id = target.values().next().value;
  return rows.some(row=>row.id===id && ((row.business && row.business!==identity.business) ||
    (row.name && norm(row.name)!==name))) ? '' : id;
}

export function yandexReportDay(value) {
  const text = String(value ?? '').trim();
  const ru = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?=[T,\s]|$)/i.exec(text);
  let date = ru ? ru[3]+'-'+ru[2].padStart(2,'0')+'-'+ru[1].padStart(2,'0') :
    /^\d{4}-\d{2}-\d{2}(?=[T,\s]|$)/i.exec(text)?.[0];
  if (!date && /^\d{5}(?:[.,]\d+)?$/.test(text)) {
    const serial = Math.floor(Number(text.replace(',','.')));
    if (serial>=40000 && serial<80000) date = new Date(Date.UTC(1899,11,30+serial)).toISOString().slice(0,10);
  }
  const timestamp = Date.parse(date+'T00:00:00Z');
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0,10)===date ? date : '';
}

export function scopeYandexFinanceTables(tables,store,verifiedStores,identity) {
  const campaign = String(store);
  const stores = new Set();
  const orders = new Map();
  const orderNumbers = new Set();
  const orderDates = new Map();
  const candidates = tables.map(table=>{
    const {columns,lineIndex,type} = table.layout;
    const order = columns.get('номер заказа');
    const shop = columns.get('id магазинов');
    const business = columns.get('id бизнес-аккаунта');
    const shopName = columns.get('названия магазинов');
    const created = columns.get('дата оформления заказа');
    const status = columns.get(type==='YM_ITEMS' ? 'статус товара' : 'статус заказа');
    const rows = table.rows.slice(lineIndex+1).map(row=>{
      const number = status==null || row[status] ? yandexFinanceOrderNumber(row[order]) : '';
      const id = String(row[shop] ?? '').trim();
      if (number) orderNumbers.add(number);
      const date = yandexReportDay(row[created]);
      if (number && date) {
        if (!orderDates.has(number)) orderDates.set(number,new Set());
        orderDates.get(number).add(date);
      }
      if (number && /^\d+$/.test(id)) {
        stores.add(id);
        if (!orders.has(number)) orders.set(number,new Set());
        orders.get(number).add(id);
      }
      return {row,number,id,business:String(row[business] ?? '').trim(),name:String(row[shopName] ?? '').trim()};
    });
    return {table,lineIndex,rows};
  });

  const reportRows = candidates.flatMap(({rows})=>rows.filter(row=>row.number));
  const partner = scopedYandexPartner(reportRows,identity);
  const acceptedId = partner || campaign;
  let belongs;
  if (verifiedStores) {
    const byPartner = new Map();
    for (const [number,ids] of orders) {
      const confirmed = verifiedStores.get(number);
      if (ids.size!==1 || !confirmed) continue;
      const id = ids.values().next().value;
      if (!byPartner.has(id)) byPartner.set(id,new Set());
      byPartner.get(id).add(confirmed);
    }
    const partners = new Map([...byPartner].filter(([id,campaigns])=>campaigns.size===1 &&
      !reportRows.some(row=>row.id===id && row.business && identity?.business && row.business!==identity.business))
      .map(([id,campaigns])=>[id,campaigns.values().next().value]));
    const campaignOf = number=>{
      if (verifiedStores.has(number)) return verifiedStores.get(number);
      const ids = orders.get(number);
      return ids?.size===1 ? partners.get(ids.values().next().value) : undefined;
    };
    const unknown = [...orderNumbers].filter(number=>!campaignOf(number));
    if (unknown.length) {
      throw new Error('API Яндекс Маркета не подтвердил магазин для '+unknown.length+' заказов из финансового отчёта.');
    }
    if (![...orderNumbers].some(number=>campaignOf(number)===campaign)) {
      throw new Error('По номерам заказов API подтвердил, что отчёт относится к другим магазинам. Кабинет '+campaign+' в отчёте отсутствует.');
    }
    if (reportRows.some(row=>campaignOf(row.number)===campaign && row.business &&
        identity?.business && row.business!==identity.business)) {
      throw new Error('Яндекс Маркет вернул противоречивые данные о бизнес-аккаунте заказа.');
    }
    belongs = ({number})=>campaignOf(number)===campaign;
  } else {
    const wrongBusiness = reportRows.some(({id,business})=>id===acceptedId && business &&
      identity?.business && business!==identity.business);
    if (!wrongBusiness && (!stores.size || (stores.size===1 && stores.has(acceptedId) &&
        reportRows.every(row=>row.id===acceptedId)))) return tables;
    const ambiguous = [...orders.values()].some(ids=>ids.size>1) || candidates.some(({rows})=>rows.some(({number,id})=>
      number && !/^\d+$/.test(id) && orders.get(number)?.size!==1));
    if (!stores.has(acceptedId) || ambiguous || wrongBusiness) {
      const message = !stores.has(acceptedId) ? 'В XLSX Яндекс Маркета нет ID магазина '+campaign+'.' :
        'Яндекс Маркет вернул строки без однозначной привязки к магазину. Суммы отчёта требуют сверки.';
      throw Object.assign(new Error(message),{orderNumbers:[...orderNumbers],orderDates});
    }
    belongs = ({number,id})=>/^\d+$/.test(id) ? id===acceptedId : orders.get(number).has(acceptedId);
  }

  return candidates.map(({table,lineIndex,rows})=>({...table,rows:[...table.rows.slice(0,lineIndex+1),
    ...rows.filter(row=>!row.number || belongs(row)).map(({row})=>row)]}));
}
