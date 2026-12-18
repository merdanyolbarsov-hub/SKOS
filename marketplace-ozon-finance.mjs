import {makeRequester} from './marketplace-api.mjs?v=20261212-one-sync';
import {shiftDays} from './marketplace-operations.mjs?v=20261210-wb-stock';
import {isMarketplaceMonth,marketplaceMonthInPeriod,syncedMonthRanges} from './marketplace-months.mjs?v=20261220-order-ranges';

const code = value => String(value ?? '').trim();
const outsideSales = new Set(['cancelled','rejected','crmrejected','cancelleddisputenotopen']);
const returnTypes = new Map([
  ['clientreturn','refunded'],['fullreturn','refused'],['partialreturn','refused']
]);
const knownCancellationReasons = new Set([
  'покупатель не предоставил паспортные данные',
  'товар закончился на складе',
  'вы не отгрузили заказ вовремя',
  'вы отменили заказ',
  'не удалось доставить заказ',
  'не удалось обработать заказ',
  'не удалось зарегистрировать отправление в службе доставки'
]);

function returnKind(row,status,type) {
  if (!status) return 'unclassified';
  if (type!=='cancellation') return returnTypes.get(type) || 'unclassified';
  const reason = code(row.return_reason_name).toLowerCase().replace(/ё/g,'е')
    .replace(/\s+/g,' ').replace(/\.$/,'');
  if (reason==='покупатель не забрал заказ' || /^покупатель отказался при вручении(?:\s*:|$)/.test(reason)) {
    return 'refused';
  }
  return knownCancellationReasons.has(reason) ? 'cancelled' : 'unclassified';
}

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

function summarizeAccruals(rows,daily) {
  const totals = {credits:0,debits:0,net:0};
  for (const row of rows.values()) {
    const value = amountCents(row.total_amount);
    const day = daily.get(code(row.date).slice(0,10));
    day.net += value;
    day.rows++;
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
  const totals = {refunded:0,refused:0,cancelled:0,unclassified:0,unmatched:0,otherPeriods:0};
  const matched = new Map();
  const uncertain = new Set();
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
      for (const order of matching.length ? matching : items) uncertain.add(order);
      continue;
    }
    const type = code(row.type).toLowerCase();
    const kind = returnKind(row,status,type);
    const order = matching[0];
    const counts = matched.get(order) || {refunded:0,refused:0,partial:0,cancelled:0,unclassified:0,rows:0,returnReasons:[]};
    counts[kind] += quantity;
    const reason = typeof row.return_reason_name==='string' ? row.return_reason_name.trim() : '';
    if (kind==='refunded' && /\p{L}/u.test(reason) && !/^(?:unknown|неизвестно|не указана)$/iu.test(reason)) {
      const returnDate = /^\d{4}-\d{2}-\d{2}(?=T|$)/u.exec(code(row.logistic?.return_date))?.[0];
      counts.returnReasons.push({reason,qty:quantity,...(returnDate && {returnDate})});
    }
    if (kind==='refused' && type==='partialreturn' && order.sold>0) counts.partial += quantity;
    counts.rows++;
    matched.set(order,counts);
  }
  for (const [order,counts] of matched) {
    if (counts.refunded+counts.partial>order.sold || counts.refunded+counts.refused+counts.cancelled>order.ordered ||
        order.sold>0 && (counts.cancelled>0 || counts.refused>counts.partial)) {
      totals.unmatched += counts.rows;
      uncertain.add(order);
      continue;
    }
    totals.refunded += counts.refunded;
    totals.refused += counts.refused;
    totals.cancelled += counts.cancelled;
    totals.unclassified += counts.unclassified;
  }
  return {summary:{...totals,orders:postings.size},facts:orders.map(order=>{
    if (!order.date.startsWith(period+'-')) return order;
    const counts = matched.get(order);
    const valid = Number.isSafeInteger(order.sold) && Number.isSafeInteger(order.ordered) &&
      !uncertain.has(order);
    const ambiguousSale = counts?.unclassified>0 && order.sold>0;
    const ozonFunnel = {ordered:order.ordered,sold:order.sold,
      partial:valid && !ambiguousSale ? counts?.partial ?? 0 : null,
      refunded:valid && !ambiguousSale ? counts?.refunded ?? 0 : null,
      refused:valid && !counts?.unclassified ? counts?.refused ?? 0 : null,
      ...(valid && counts?.unclassified && counts.refused>0 ? {confirmedRefused:counts.refused} : {})};
    const {returnReasons,returnReason,...current} = order;
    return {...current,ozonFunnel,
      ...(ozonFunnel.refunded>0 && counts.returnReasons.length && {returnReasons:counts.returnReasons})};
  })};
}

function ozonPeriod(account,period,today) {
  if (account.market!=='OZON' || !isMarketplaceMonth(period) || period>today.slice(0,7) ||
      !marketplaceMonthInPeriod(account,period)) {
    throw new Error('Выберите прошедший или текущий месяц из периода работы кабинета Ozon.');
  }
  const [year,month] = period.split('-').map(Number);
  const from = period+'-01', end = new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
  return {from,through:today<end ? today : end};
}

async function fetchOzonReturns(request,account,from,today) {
  const returns = new Map();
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
  return returns;
}

async function fetchOzonBalance(request,account,from,through) {
  const pages = [];
  for (let start=from;start<=through;start=shiftDays(start,30)) {
    const end = shiftDays(start,29);
    pages.push(await request(account,'ozon-balance',{},{date_from:start,date_to:end<through ? end : through}));
  }
  return pages;
}

function balanceAccrued(pages) {
  let cents = 0;
  for (const page of pages) {
    const accrued = page?.total?.accrued;
    if (!accrued) throw new Error('В отчёте «Баланс» Ozon нет итоговой суммы начислений.');
    cents += amountCents({amount:accrued.value,currency:accrued.currency_code});
  }
  if (!Number.isSafeInteger(cents)) throw new Error('Итог баланса Ozon выходит за пределы точного расчёта.');
  return cents;
}

function balanceDetailCents(amounts) {
  try {
    let cents = 0;
    for (const amount of amounts) {
      if (amount?.value==null) return null;
      cents += amountCents({amount:amount.value,currency:amount.currency_code});
    }
    return Number.isSafeInteger(cents) ? cents : null;
  } catch {
    return null;
  }
}

export const ozonBalanceSourceVersion = 2;

export function summarizeOzonBalancePages(pages) {
  const cashflow = (side,field)=>balanceDetailCents(pages.map(page=>page?.cashflows?.[side]?.[field]));
  const sales = cashflow('sales','amount'), returns = cashflow('returns','amount');
  const details = [
    ['Продажи',sales], ['Возвраты',returns],
    ['Комиссия с продаж',cashflow('sales','fee')],
    ['Комиссия по возвратам',cashflow('returns','fee')]
  ];
  const services = pages.map(page=>page?.cashflows?.services);
  const knownServices = services.every(Array.isArray);
  const serviceRows = knownServices ? services.flat() : [];
  const groups = new Map();
  for (const service of serviceRows) {
    const name = code(service?.name);
    if (!name) continue;
    if (!groups.has(name)) groups.set(name,[]);
    groups.get(name).push(service.amount);
  }
  for (const [name,amounts] of groups) details.push([name,balanceDetailCents(amounts)]);

  const payments = pages.map(page=>page?.total?.payments);
  // Ozon documents total.payments as the transfers paid during the requested dates.
  const paid = payments.every(Array.isArray) ? balanceDetailCents(payments.flat()) : null;
  const servicesNet = knownServices ? balanceDetailCents(serviceRows.map(row=>row?.amount)) : null;
  const netBuyout = Number.isSafeInteger(sales) && Number.isSafeInteger(returns) && Number.isSafeInteger(sales+returns)
    ? sales+returns : null;
  return {sourceVersion:ozonBalanceSourceVersion,accrued:balanceAccrued(pages),netBuyout,servicesNet,paid,details};
}

export async function readOzonBalanceDetails(settings,account,period,today,dependencies) {
  const {from,through} = ozonPeriod(account,period,today);
  const pages = await fetchOzonBalance(makeRequester(settings,{...dependencies,retries:0}),account,from,through);
  return {...summarizeOzonBalancePages(pages),from,through};
}

export async function loadOzonOrderReturns(settings,account,period,today,cached,dependencies) {
  const {from,through} = ozonPeriod(account,period,today);
  const coverage = syncedMonthRanges(cached)[period];
  if (!coverage?.from || !coverage.through || coverage.from>from || coverage.through<through) {
    throw new Error('Сначала синхронизируйте заказы Ozon за выбранный месяц.');
  }
  const request = makeRequester(settings,dependencies);
  const returns = await fetchOzonReturns(request,account,from,today);
  const result = summarizeReturns(returns,cached.orders,period);
  if (coverage.postingPartial) result.summary.postingPartial = true;
  return result;
}

export async function readOzonAccrualMonth(settings,account,period,today,{onProgress=()=>{},...dependencies} = {}) {
  const {from,through} = ozonPeriod(account,period,today);
  const request = makeRequester(settings,dependencies);
  const rows = new Map();
  const daily = new Map();
  for (let date=from; date<=through; date=shiftDays(date,1)) {
    daily.set(date,{date,net:0,rows:0});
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
  }
  return {from,through,rows:[...rows.values()],totals:{period,through,days:daily.size,
    accruals:rows.size,...summarizeAccruals(rows,daily),daily:[...daily.values()]}};
}

export async function readOzonFinanceTable(settings,account,period,today,dependencies,cached) {
  const {rows} = await readOzonAccrualMonth(settings,account,period,today,dependencies);
  if (!rows.length) return null;
  const request = makeRequester(settings,dependencies);
  const types = (await request(account,'ozon-accrual-types',{},{}))?.accrual_types;
  if (!Array.isArray(types)) throw new Error('Ozon не вернул справочник типов начислений.');
  const sales = [];
  const table = ozonAccrualTable(rows,types,cached,sales);
  await fillOzonPostingQuantities(makeRequester(settings,{...dependencies,retries:0}),account,sales,types,dependencies);
  return table;
}

const optionalAmount = money=>money==null ? 0 : amountCents(money);
const accrualRub = cents=>(cents/100).toFixed(2)+' ₽';

function knownAccrualAmount(money) {
  try { return amountCents(money); }
  catch { return null; }
}

function accrualProductKey(posting,sku,date) {
  const id = rowId(sku);
  const day = /^\d{4}-\d{2}-\d{2}(?=$|T|\s)/.exec(code(date))?.[0];
  return posting && id && day ? JSON.stringify([posting,id,day]) : '';
}

function quantityAccrualTypes(types) {
  const categories = new Map([
    ['выручка','sale'],['сумма реализации','sale'],['возврат выручки','refund'],['возврат суммы реализации','refund'],
    ['salecommission','commission']
  ]);
  const known = new Map();
  for (const {id,name,description} of types) {
    const normalize = label=>code(label).toLocaleLowerCase('ru').replace(/\s+/g,' ');
    const fromName = categories.get(normalize(name));
    const fromDescription = categories.get(normalize(description));
    const kind = fromName && fromDescription && fromName!==fromDescription ? '' : fromName || fromDescription || '';
    const key = rowId(id);
    if (key) known.set(key,known.has(key) && known.get(key)!==kind ? '' : kind);
  }
  return known;
}

function postingQuantityMatches(sale,{kind,quantity,amount,price}) {
  if (quantity<0 && sale.amount>0) return false;
  if (kind!=='commission') return kind===(sale.amount>0 ? 'sale' : 'refund') && amount===sale.amount;
  return sale.commission!=null && amount===sale.commission && amount*Math.sign(sale.amount)<=0 &&
    price>0 && Math.abs(quantity)*price===Math.abs(sale.amount) && (sale.price==null || price===sale.price);
}

async function fillOzonPostingQuantities(request,account,sales,types,{signal,onProgress} = {}) {
  const byType = quantityAccrualTypes(types);
  const postings = [...new Set(sales.map(row=>row.posting))];
  const maxPostings = 200;
  const candidates = new Map();
  for (let index=0; index<postings.length; index+=maxPostings) {
    signal?.throwIfAborted();
    const batch = postings.slice(index,index+maxPostings);
    onProgress?.('Сверяем количество по отправлениям Ozon '+(index+1)+'–'+(index+batch.length));
    let records;
    try {
      const response = await request(account,'ozon-accrual-postings',{},{posting_numbers:batch});
      records = response?.posting_accruals;
    } catch {
      signal?.throwIfAborted();
      break;
    }
    if (!Array.isArray(records)) break;
    const unique = new Map();
    const requested = new Set(batch);
    for (const record of records) {
      const posting = code(record?.posting_number);
      if (!requested.has(posting)) continue;
      unique.set(posting,unique.has(posting) ? null : record.accruals);
    }
    for (const [posting,accruals] of unique) {
      if (!Array.isArray(accruals)) continue;
      for (const row of accruals) {
        const key = accrualProductKey(posting,row?.sku,row?.accrual_date);
        const kind = byType.get(rowId(row?.type_id));
        const rawQuantity = code(row?.quantity);
        const quantity = /^-?\d+$/.test(rawQuantity) ? Number(rawQuantity) : NaN;
        if (!key || !kind || !Number.isSafeInteger(quantity) || !quantity) continue;
        const amount = knownAccrualAmount(row.accrued);
        if (amount==null) continue;
        const list = candidates.get(key) || [];
        list.push({kind,quantity,amount,price:knownAccrualAmount(row.seller_price)});
        candidates.set(key,list);
      }
    }
  }
  signal?.throwIfAborted();
  const useCount = new Map(), matches = [];
  for (const sale of sales) {
    const found = (candidates.get(sale.key) || []).filter(candidate=>postingQuantityMatches(sale,candidate));
    for (const candidate of found) useCount.set(candidate,(useCount.get(candidate) || 0)+1);
    if (found.length===1) matches.push([sale.line,found[0]]);
  }
  for (const [line,candidate] of matches) {
    if (useCount.get(candidate)===1) line[3] = String(Math.abs(candidate.quantity));
  }
}

function accrualCatalog(cached) {
  const bySku = new Map(), byPosting = new Map();
  const skuKey = value => {
    const sku = rowId(value);
    return sku && Number.isSafeInteger(Number(sku)) ? sku : '';
  };
  const remember = (index,key,article,title) => {
    if (!index.has(key)) index.set(key,new Map());
    const offers = index.get(key);
    if (!offers.has(article)) offers.set(article,new Set());
    if (title) offers.get(article).add(title);
  };
  for (const [rows,orders] of [[cached?.orders,true],[cached?.stock,false]]) {
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const sku = skuKey(row?.sku), article = code(row?.art);
      if (!sku || !article || /^[-–—]+$/.test(article) || (orders && sku===article)) continue;
      const title = code(row.title), posting = orders && code(row.id);
      remember(bySku,sku,article,title);
      if (posting) remember(byPosting,JSON.stringify([posting,sku]),article,title);
    }
  }
  if (!bySku.size) return null;
  return (value,posting) => {
    const sku = skuKey(value);
    const exact = posting && byPosting.get(JSON.stringify([posting,sku]));
    const matches = exact || bySku.get(sku);
    if (matches?.size!==1) return ['', ''];
    const [article,titles] = matches.entries().next().value;
    return [article,titles.size===1 ? titles.values().next().value : ''];
  };
}

export function ozonAccrualTable(rows,types,cached,sales) {
  const labels = new Map(types.map(row=>[code(row.id),code(row.description || row.name)]));
  const table = [['группа услуг','тип начисления','сумма итого','количество','sku','идентификатор начисления','дата начисления','номер отправления']];
  const catalog = accrualCatalog(cached);
  if (catalog) table[0].push('артикул из кабинета','название из кабинета');
  const mismatches = [];
  for (const row of rows) {
    const expected = amountCents(row.total_amount);
    let sum = 0;
    const post = (group,kind,cents,sku = '') => {
      if (!cents) return;
      sum += cents;
      const posting = code(row.unit_number);
      const line = [group,kind,(cents/100).toFixed(2),'0',code(sku),code(row.accrual_id),code(row.date),posting];
      if (catalog) line.push(...catalog(sku,row.accrued_category==='POSTING' ? posting : ''));
      table.push(line);
      return line;
    };
    const fee = (entry,sku,group = 'Услуги') => {
      const amount = amountCents(entry?.accrued);
      const label = labels.get(code(entry?.type_id));
      if (amount && !label) throw new Error('Ozon вернул начисление с неизвестным типом.');
      post(group,label,amount,sku);
      return amount;
    };
    switch (row.accrued_category) {
      case 'POSTING': {
        const bonuses = [], coFunding = [], deliveryTotals = [];
        const delivery = (details,sku) => {
          const listed = (details?.services || []).reduce((total,entry)=>total+fee(entry,sku,'Доставка'),0);
          if (details?.total_accrued != null) {
            const difference = amountCents(details.total_accrued)-listed;
            if (!details.services?.length) post('Доставка','Доставка',difference,sku);
            else if (difference) deliveryTotals.push({group:'Доставка',kind:'Корректировка логистики',cents:difference,sku});
          }
        };
        const products = row.posting?.products || [];
        for (const product of products) {
          const charge = product.commission;
          if (charge) {
            const sale = optionalAmount(charge.sale_amount);
            const line = post(sale<0 ? 'Возвраты' : 'Продажи',sale<0 ? 'Возврат суммы реализации' : 'Сумма реализации',sale,product.sku);
            if (line && sales) {
              const posting = code(row.unit_number), key = accrualProductKey(posting,product.sku,row.date);
              if (key) sales.push({key,line,posting,amount:sale,
                commission:knownAccrualAmount(charge.sale_commission ?? charge.commission),
                price:knownAccrualAmount(charge.seller_price)});
            }
            post('Услуги','Вознаграждение Ozon',optionalAmount(charge.commission ?? charge.sale_commission),product.sku);
            const bonus = optionalAmount(charge.bonus), funding = optionalAmount(charge.coinvestment);
            if (bonus) bonuses.push({group:'Продажи',kind:'Баллы за скидки',cents:bonus,sku:product.sku});
            if (funding) coFunding.push({group:'Продажи',kind:'Софинансирование',cents:funding,sku:product.sku});
          }
          delivery(product.delivery,product.sku);
        }
        if (!products.some(product=>product.delivery?.services?.length || product.delivery?.total_accrued!=null)) {
          delivery(row.posting?.delivery);
        }
        if (sum!==expected) {
          let variants = [[]];
          for (const component of [deliveryTotals,bonuses,coFunding]) {
            if (component.length) variants = [...variants,...variants.map(entries=>[...entries,...component])];
          }
          const proposed = variants.filter(entries=>
            entries.reduce((total,entry)=>total+entry.cents,sum)===expected);
          // Add only documented components with a single reconciliation to Ozon's row total.
          if (proposed.length===1) {
            for (const {group,kind,cents,sku} of proposed[0]) post(group,kind,cents,sku);
          }
        }
        break;
      }
      case 'ITEM':
        for (const item of row.item_fees?.fees || []) for (const entry of item.fees || []) fee(entry,item.sku);
        break;
      case 'NON_ITEM':
        if (row.non_item_fee) fee(row.non_item_fee);
        break;
      case 'CONTAINER_FEES':
        for (const entry of row.container_fees?.fees || []) fee(entry);
        break;
      default:
        if (expected) throw new Error('Ozon прислал неизвестную категорию финансовой операции.');
    }
    if (sum!==expected) mismatches.push({date:code(row.date),category:code(row.accrued_category),sum,expected});
  }
  if (mismatches.length) {
    const first = mismatches[0];
    throw new Error('Состав начисления Ozon не сходится с итогом API для '+mismatches.length+' записей. '+
      first.date+' · '+first.category+' · по строкам '+accrualRub(first.sum)+', итог API '+accrualRub(first.expected)+
      ', разница '+accrualRub(first.expected-first.sum)+'.');
  }
  return table;
}

export async function auditOzonFinanceMonth(settings,account,period,today,orders,{onProgress=()=>{},...dependencies} = {}) {
  const {from,through,totals} = await readOzonAccrualMonth(settings,account,period,today,{onProgress,...dependencies});
  const request = makeRequester(settings,dependencies);

  let balance;
  try {
    onProgress('Проверяем итог отчёта «Баланс» Ozon');
    balance = {balanceAccrued:balanceAccrued(await fetchOzonBalance(request,account,from,through))};
  } catch (error) {
    dependencies.signal?.throwIfAborted();
    balance = {balanceError:error.message};
  }
  onProgress('Сопоставляем возвраты с заказами '+period);
  try {
    const returns = await fetchOzonReturns(request,account,from,today);
    return {...totals,...balance,returns:summarizeReturns(returns,orders,period).summary};
  } catch (error) {
    dependencies.signal?.throwIfAborted();
    return {...totals,...balance,returnsError:error.message};
  }
}
