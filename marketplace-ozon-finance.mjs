import {makeRequester} from './marketplace-api.mjs?v=20261210-finance-id';
import {shiftDays} from './marketplace-operations.mjs?v=20261210-wb-stock';
import {isMarketplaceMonth,marketplaceMonthInPeriod} from './marketplace-months.mjs?v=20261209-account-periods';

const code = value => String(value ?? '').trim();
const outsideSales = new Set(['cancelled','rejected','crmrejected','cancelleddisputenotopen']);
const returnTypes = new Map([
  ['clientreturn','refunded'],['fullreturn','refused'],['partialreturn','refused']
]);

function amountCents(money) {
  const currency = code(money?.currency).toUpperCase();
  const match = code(money?.amount).match(/^(-?)(\d+)(?:\.(\d{1,2})0*)?$/);
  if (!match || (!['RUB','RUR'].includes(currency) && (currency || Number(money.amount)!==0))) {
    throw new Error('Ozon прислал начисление без суммы в рублях с точностью до копеек.');
  }
  const result = (match[1] ? -1 : 1) * (Number(match[2])*100+Number((match[3] || '').padEnd(2,'0')));
  if (!Number.isSafeInteger(result)) throw new Error('Сумма начисления Ozon выходит за пределы точного расчёта.');
  return result;
}

function rowId(value) {
  if (typeof value==='number' && !Number.isSafeInteger(value)) return '';
  const result = code(value);
  return /^\d+$/.test(result) ? result : '';
}

function optionalEmptyPage(page,itemsKey,cursorKey,done) {
  const rows = page?.[itemsKey];
  if (rows===undefined && done && page && typeof page==='object' && !Array.isArray(page) &&
      Object.keys(page).every(key=>key===cursorKey)) return [];
  return rows;
}

async function readPages(load,read,rows,idField,label) {
  let cursor = '';
  const seen = new Set();
  do {
    if (seen.has(cursor) || seen.size>=1000) throw new Error(label+' · обнаружена повторная страница.');
    seen.add(cursor);
    const [items,next] = read(await load(cursor));
    if (!Array.isArray(items)) throw new Error(label+' · Ozon прислал неизвестный формат страницы.');
    for (const row of items) {
      const id = rowId(row?.[idField]);
      if (!id) throw new Error(label+' · Ozon не передал точный идентификатор строки.');
      const old = rows.get(id);
      if (old && JSON.stringify(old)!==JSON.stringify(row)) {
        throw new Error(label+' · одна строка изменилась во время выгрузки. Повторите сверку.');
      }
      rows.set(id,row);
    }
    cursor = next;
  } while (cursor);
}

function summarizeAccruals(rows) {
  const totals = {credits:0,debits:0,net:0};
  for (const row of rows.values()) {
    const value = amountCents(row.total_amount);
    if (value<0) totals.debits -= value;
    else totals.credits += value;
  }
  totals.net = totals.credits-totals.debits;
  if (!Object.values(totals).every(Number.isSafeInteger)) {
    throw new Error('Итог начислений Ozon выходит за пределы точного расчёта.');
  }
  return totals;
}

function summarizeReturns(returns,orders,period) {
  const postings = new Map();
  for (const order of orders) {
    if (!order.date.startsWith(period+'-')) continue;
    const rows = postings.get(order.id) || [];
    rows.push(order);
    postings.set(order.id,rows);
  }
  const totals = {refunded:0,refused:0,unclassified:0,unmatched:0,otherPeriods:0};
  const matched = new Map();
  for (const row of returns.values()) {
    const status = code(row.visual?.status?.sys_name).toLowerCase();
    if (outsideSales.has(status)) continue;
    const posting = code(row.posting_number);
    const items = postings.get(posting);
    if (!items) {
      totals.otherPeriods++;
      continue;
    }
    const sku = code(row.product?.sku), offer = code(row.product?.offer_id);
    const scheme = code(row.schema).toUpperCase();
    const sameScheme = items.filter(item=>item.scheme===scheme);
    const matchingSku = sameScheme.filter(item=>sku && item.sku===sku);
    const matching = matchingSku.length ? matchingSku : sameScheme.filter(item=>offer && item.art===offer);
    const quantity = Number(row.product?.quantity);
    if (matching.length!==1 || !Number.isSafeInteger(quantity) || quantity<=0) {
      totals.unmatched++;
      continue;
    }
    const kind = (status && returnTypes.get(code(row.type).toLowerCase())) || 'unclassified';
    const order = matching[0];
    const counts = matched.get(order) || {refunded:0,refused:0,unclassified:0,rows:0};
    counts[kind] += quantity;
    counts.rows++;
    matched.set(order,counts);
  }
  for (const [order,counts] of matched) {
    if (counts.refunded>order.sold || counts.refunded+counts.refused>order.ordered) {
      totals.unmatched += counts.rows;
      continue;
    }
    totals.refunded += counts.refunded;
    totals.refused += counts.refused;
    totals.unclassified += counts.unclassified;
  }
  return {...totals,orders:postings.size};
}

export async function auditOzonFinanceMonth(settings,account,period,today,orders,{onProgress=()=>{},...dependencies} = {}) {
  if (account.market!=='OZON' || !isMarketplaceMonth(period) || period>today.slice(0,7) ||
      !marketplaceMonthInPeriod(account,period)) {
    throw new Error('Выберите прошедший или текущий месяц из периода работы кабинета Ozon.');
  }
  const request = makeRequester(settings,dependencies);
  const [year,month] = period.split('-').map(Number);
  const from = period+'-01', end = new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
  const through = today<end ? today : end;
  const rows = new Map();
  let days = 0;
  for (let date=from; date<=through; date=shiftDays(date,1)) {
    onProgress('Загружаем начисления за '+date);
    await readPages(
      last_id=>request(account,'ozon-accruals',{},{date,last_id}),
      page=>{
        if (page?.last_id!=null && typeof page.last_id!=='string' && !Number.isSafeInteger(page.last_id)) {
          throw new Error('Ozon не передал точный курсор начислений.');
        }
        const next = code(page?.last_id)==='0' ? '' : code(page?.last_id);
        const accruals = optionalEmptyPage(page,'accruals','last_id',!next);
        if (Array.isArray(accruals) && accruals.some(row=>code(row?.date).slice(0,10)!==date)) {
          throw new Error('Ozon прислал начисление за другой день.');
        }
        return [accruals,next];
      },rows,'accrual_id','Начисления '+date
    );
    days++;
  }
  const totals = summarizeAccruals(rows);
  const returns = new Map();
  onProgress('Сопоставляем возвраты с заказами '+period);
  try {
    await readPages(
      cursor=>request(account,'ozon-returns',{},{limit:100,
        last_id:Number.isSafeInteger(Number(cursor)) ? Number(cursor) : cursor,
        filter:{logistic_return_date:{time_from:from+'T00:00:00Z',time_to:today+'T23:59:59.999Z'}}
      }),
      page=>{
        const more = page?.has_next;
        const items = optionalEmptyPage(page,'returns','has_next',more==null || more===false);
        if (typeof more!=='boolean' && (more!=null || items?.length>=100)) {
          throw new Error('Ozon не подтвердил полноту списка возвратов.');
        }
        const next = more && Array.isArray(items) ? rowId(items.at(-1)?.id) : '';
        if (more && !next) throw new Error('Ozon не передал точный курсор возвратов.');
        return [items,next];
      },returns,'id','Возвраты Ozon'
    );
  } catch (error) {
    dependencies.signal?.throwIfAborted();
    return {period,through,days,accruals:rows.size,...totals,returnsError:error.message};
  }
  return {period,through,days,accruals:rows.size,...totals,returns:summarizeReturns(returns,orders,period)};
}
