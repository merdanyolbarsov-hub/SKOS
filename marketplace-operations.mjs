export const startDate = '2026-01-01';
export const marketNames = {WB:'Wildberries', OZON:'Ozon', YM:'Яндекс Маркет'};
export const accountKey = ({org,market,store}) => JSON.stringify([org,market,store || '']);
const marketAliases = new Map([
  ['WILDBERRIES','WB'],['ВБ','WB'],['ВАЙЛДБЕРРИЗ','WB'],['ОЗОН','OZON'],['ЯМ','YM'],
  ['ЯНДЕКС МАРКЕТ','YM'],['ЯНДЕКС.МАРКЕТ','YM'],['YANDEX MARKET','YM']
]);
export const marketplaceMarket = value=>{
  const market = String(value || '').trim().replace(/\s+/g,' ').toUpperCase();
  return marketAliases.get(market) || market;
};
const orgLabel = value=>String(value || '').normalize('NFKC').replace(/[«»„“”]/g,'"').trim().replace(/\s+/g,' ').toLowerCase();
const unquotedOrgLabel = value=>orgLabel(value.replace(/"/g,''));

export function marketplaceOrgResolver(records) {
  const ids = new Map(), aliases = new Map(), unquoted = new Map(), legalNames = new Map();
  for (const record of records) {
    if (!record.id) continue;
    ids.set(String(record.id),record.id);
    const legalName = orgLabel(record.name);
    if (legalName) {
      if (!legalNames.has(legalName)) legalNames.set(legalName,new Set());
      legalNames.get(legalName).add(record.id);
    }
    for (const name of [record.name,record.dirLabel,...(record.aliases || [])]) {
      const label = orgLabel(name);
      if (!label) continue;
      for (const [index,key] of [[aliases,label],[unquoted,unquotedOrgLabel(label)]]) {
        if (!index.has(key)) index.set(key,record.id);
        else if (index.get(key)!==record.id) index.set(key,null);
      }
    }
  }
  const resolve = value=>{
    if (ids.has(String(value))) return ids.get(String(value));
    const label = orgLabel(value);
    if (aliases.has(label)) return aliases.get(label) ?? value;
    return unquoted.get(unquotedOrgLabel(label)) ?? value;
  };
  resolve.group = value=>{
    const group = !ids.has(String(value)) && legalNames.get(orgLabel(value));
    return group?.size>1 ? [...group] : undefined;
  };
  return resolve;
}

function cacheOrderMonth(date) {
  return typeof date==='string' && /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(date) ? date.slice(0,7) : '';
}

function cacheOrderRanges(account) {
  if (account.syncedMonths) return account.syncedMonths;
  const from = account.since>=startDate ? account.since : startDate;
  const through = account.through;
  if (!cacheOrderMonth(account.since) || !cacheOrderMonth(through) || from>through) return {};
  const ranges = {};
  for (let first = from; first<=through;) {
    const month = first.slice(0,7);
    const [year,number] = month.split('-').map(Number);
    const next = new Date(Date.UTC(year,number,1)).toISOString().slice(0,10);
    ranges[month] = {from:first,through:next>through ? through : shiftDays(next,-1)};
    first = next;
  }
  return ranges;
}

function verifiedOrderRange(range,month) {
  const valid = date=>cacheOrderMonth(date)===month && Number.isFinite(Date.parse(date)) &&
    new Date(date+'T00:00:00Z').toISOString().slice(0,10)===date;
  return range && !range.postingPartial && valid(range.from) && valid(range.through) && range.from<=range.through;
}

function mergeLegacyOrderMonths(current,legacy,recoverSeparateDates) {
  const orders = current.orders || [], primary = cacheOrderRanges(current);
  const months = new Set([...Object.keys(primary),...orders.map(order=>cacheOrderMonth(order.date))]);
  const accepted = month=>Boolean(month) && !months.has(month);
  const oldRanges = Object.entries(cacheOrderRanges(legacy)).filter(([month])=>accepted(month));
  const separate = new Map(), separateOrderRanges = {...current.separateOrderRanges};
  const combined = {};
  if (recoverSeparateDates) for (const [month,range] of Object.entries(legacy.syncedMonths || {})) {
    const existing = separateOrderRanges[month] || [current.syncedMonths?.[month]];
    if (!verifiedOrderRange(range,month) || existing.some(saved=>!verifiedOrderRange(saved,month) ||
      (saved.from<=range.through && range.from<=saved.through))) continue;
    const parts = [...existing,range].sort((a,b)=>a.from.localeCompare(b.from));
    separate.set(month,range);
    separateOrderRanges[month] = parts;
    if (parts.every((part,index)=>part.sourceVersion===parts[0].sourceVersion &&
        (!index || part.from===shiftDays(parts[index-1].through,1)))) {
      const checked = parts.map(part=>part.checked || '').sort()[0];
      const orderScheme = parts.every(part=>part.orderScheme===parts[0].orderScheme) ? parts[0].orderScheme : undefined;
      combined[month] = {...primary[month],from:parts[0].from,through:parts.at(-1).through,checked,orderScheme,
        empty:parts.every(part=>part.empty===true)};
    }
  }
  const oldOrders = (legacy.orders || []).filter(order=>{
    const month = cacheOrderMonth(order.date);
    const range = separate.get(month);
    return accepted(month) || (range && range.from<=order.date && order.date<=range.through);
  });
  if (!oldRanges.length && !oldOrders.length && !separate.size) return current;
  const knownIds = new Set(orders.map(id));
  const mergedOrders = [...orders,...oldOrders.filter(order=>{
    const key = id(order);
    if (knownIds.has(key)) return false;
    if (recoverSeparateDates) knownIds.add(key);
    return true;
  })];
  const supplement = field=>({...Object.fromEntries(Object.entries(legacy[field] || {}).filter(([month])=>accepted(month))),
    ...current[field]});
  return {...current,orders:mergedOrders,syncedMonths:{...Object.fromEntries(oldRanges),...primary,...combined},
    ...(separate.size && {separateOrderRanges}),
    wbStatusMonths:supplement('wbStatusMonths'),ozonReturnMonths:supplement('ozonReturnMonths')};
}

export function normalizeMarketplaceOrderCache(cached,resolveOrg,{recoverSeparateDates=false} = {}) {
  const normalized = new Map();
  for (const [originalKey,account] of Object.entries(cached)) {
    const org = resolveOrg(account.org), market = marketplaceMarket(account.market);
    const entry = org===account.org && market===account.market ? account : {...account,org,market};
    const key = accountKey(entry);
    const group = normalized.get(key);
    if (!group) normalized.set(key,{primary:entry,legacy:[]});
    else if (originalKey===key) {
      group.legacy.unshift(group.primary);
      group.primary = entry;
    } else group.legacy.push(entry);
  }
  return Object.fromEntries([...normalized].map(([key,{primary,legacy}])=>[key,
    legacy.reduce((current,entry)=>mergeLegacyOrderMonths(current,entry,recoverSeparateDates),primary)]));
}

export function marketplaceAccountInScope(account,{org = 'ALL',orgIds,market = 'ALL',shop = ''},key = accountKey(account)) {
  const selectedMarket = marketplaceMarket(market);
  const matchesOrg = org==='ALL' || org===account.org || orgIds?.includes(account.org) ||
    Boolean(orgIds?.length && orgLabel(org)===orgLabel(account.org));
  return matchesOrg && (selectedMarket==='ALL' || selectedMarket===marketplaceMarket(account.market)) &&
    (!shop || shop==='ALL' || shop===key);
}
export const marketplaceOrderScheme = value=>{
  const scheme = String(value || '').trim().toUpperCase();
  return scheme==='FBY' ? 'FBO' : scheme;
};
export const shiftDays = (day,count) => new Date(Date.parse(day+'T00:00:00Z') + count*86400000).toISOString().slice(0,10);
export const sum = (rows, get) => rows.reduce((total,row)=>total + get(row),0);
export const number = value => value != null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
const ratio = (amount, base) => amount != null && base > 0 ? amount/base : null;
const optionalSum = values => values.length && values.every(Number.isFinite) ? sum(values,x=>x) : null;
const id = line => JSON.stringify([line.id,line.sku,line.line || '']);

export function mergeAccount(previous, batch) {
  const orders = new Map((previous?.orders || []).map(line=>[id(line),line]));
  for (const line of batch.orders) {
    const key = id(line);
    const old = orders.get(key);
    const result = {...old,...line};
    if (Array.isArray(line.wbOps)) {
      const operations = new Map([...(old?.wbOps || []),...line.wbOps].map(row=>[row[0],row]));
      result.wbOps = [...operations.values()];
      if (old?.ordered!=null && line.ordered==null) {
        result.date = old.date;
      }
      result.scheme = (line.ordered!=null ? line.scheme || old?.scheme : old?.scheme || line.scheme) || '';
      const sales = result.wbOps.filter(row=>row[0].startsWith('S'));
      const returns = result.wbOps.filter(row=>row[0].startsWith('R'));
      result.sold = sales.length || (result.ordered!=null ? 0 : null);
      result.soldRub = sales.length ? optionalSum(sales.map(row=>row[2])) : result.sold===0 ? 0 : null;
      result.soldDate = sales.map(row=>row[1]).sort()[0] || '';
      result.returned = returns.length || (result.ordered!=null ? 0 : null);
      result.returnedRub = result.returned===0 ? 0 : optionalSum(returns.map(row=>row[2]));
      result.returnedDate = returns.map(row=>row[1]).sort().at(-1) || '';
    }
    orders.set(key,result);
  }
  const merged = [...orders.values()].sort((a,b)=>a.date.localeCompare(b.date));
  const fboTransfers = confirmedFboTransfers(merged,previous?.fboTransfers,batch.through);
  return {...batch, orders:merged, ...(fboTransfers.length ? {fboTransfers} : {})};
}

function salesOf(row) {
  const sold = row.sold ?? 0, returned = row.returned ?? 0;
  return {sold,returned,net:sold-returned};
}

export function ozonFunnelLine(order) {
  const facts = order.ozonFunnel;
  if (!facts || facts.ordered!==order.ordered || facts.sold!==order.sold) return order;
  const money = count => count===0 ? 0 : count==null || !order.ordered || order.orderedRub==null ?
    null : Math.round(order.orderedRub*count*100/order.ordered)/100;
  const sold = facts.partial ? order.sold-facts.partial : order.sold;
  return {...order,sold,soldRub:facts.partial ? money(sold) : order.soldRub,
    refused:facts.refused,refusedRub:money(facts.refused),confirmedRefused:facts.confirmedRefused,
    returned:facts.refunded,returnedRub:money(facts.refunded)};
}

function wbFunnelLine(order) {
  if (!Array.isArray(order.wbOps)) return order;
  if (order.returned>order.sold) return {...order,returned:null,returnedRub:null};
  return {...order,orderedRub:order.orderedRub || null,soldRub:order.sold && !order.soldRub ? null : order.soldRub,
    returnedRub:order.returned && !order.returnedRub ? null : order.returnedRub};
}

function wbFunnelEvidence(order,fact) {
  if (!fact || order.date!==fact.date || (order.scheme && fact.scheme && order.scheme!==fact.scheme)) return order;
  const sold = fact.sold===1 && !order.sold ? 1 : order.sold ?? fact.sold;
  const refusedBeforeBuyout = fact.refused===1 && sold===0;
  const returned = refusedBeforeBuyout ? 0 : fact.returned===1 && !order.returned ? 1 : order.returned ?? fact.returned;
  const conflict = fact.refused===1 && sold>0;
  return {...order,sold,returned,refused:conflict ? null : fact.refused ?? order.refused,
    soldRub:sold===0 ? 0 : sold!==order.sold ? null : order.soldRub,
    returnedRub:returned===0 ? 0 : returned!==order.returned ? null : order.returnedRub};
}

function funnelShare(lines,numerator,denominator) {
  let total = 0, matched = 0, comparable = 0;
  for (const line of lines) {
    const value = numerator(line), base = denominator(line);
    if (!Number.isFinite(value) || !Number.isFinite(base) || value<0 || base<value) continue;
    total += base;
    matched += value;
    comparable++;
  }
  return total>0 ? {value:matched/total,comparable,partial:comparable<lines.length} : null;
}

const funnelOrderIndexes = new WeakMap();
const funnelFactIndexes = new WeakMap();

function funnelDateIndex(rows) {
  const periods = new Map();
  for (const row of rows) {
    if (typeof row.date!=='string' || row.date[4]!=='-') continue;
    for (const period of [row.date.slice(0,4),row.date.slice(0,7)]) {
      if (!periods.has(period)) periods.set(period,[]);
      periods.get(period).push(row);
    }
  }
  return {rows,periods};
}

function funnelRowsFor(index,{year,month}) {
  if (year==='ALL') return month==='ALL' ? index.rows : index.rows.filter(row=>row.date?.slice(5,7)===month);
  if (month!=='ALL' && typeof month!=='string') return [];
  return index.periods.get(month==='ALL' ? String(year) : year+'-'+month) || [];
}

function indexedFunnelOrders(orders) {
  let index = funnelOrderIndexes.get(orders);
  if (!index || index.length!==orders.length) {
    index = {...funnelDateIndex(orders.filter(order=>!Array.isArray(order.wbOps) || order.ordered!=null)),length:orders.length};
    funnelOrderIndexes.set(orders,index);
  }
  return index;
}

function indexedFunnelFacts(months) {
  const arrays = Object.values(months).map(month=>month.facts).filter(Array.isArray);
  let index = funnelFactIndexes.get(months);
  if (!index || index.arrays.length!==arrays.length || arrays.some((array,i)=>
      index.arrays[i]!==array || index.lengths[i]!==array.length)) {
    index = {...funnelDateIndex(arrays.flat()),arrays,lengths:arrays.map(array=>array.length)};
    funnelFactIndexes.set(months,index);
  }
  return index;
}

export function funnel(accounts, scope, official) {
  const scoped = accounts.filter(row=>marketplaceAccountInScope(row,scope));
  const inScheme = order=>scope.scheme==='ALL' || marketplaceOrderScheme(order.scheme)===marketplaceOrderScheme(scope.scheme);
  let schemeIncomplete = false;
  let unmatchedRefusals = 0;
  const lines = scoped.flatMap(account=>{
    const index = indexedFunnelOrders(account.orders);
    const orders = funnelRowsFor(index,scope);
    if (!schemeIncomplete && scope.scheme!=='ALL') schemeIncomplete = orders.some(order=>!order.scheme && order.ordered!=null);
    const selected = scope.scheme==='ALL' ? orders : orders.filter(inScheme);
    if (account.market!=='WB' || !account.wbStatusMonths) {
      return selected.map(order=>wbFunnelLine(ozonFunnelLine(order)));
    }
    if (!index.byId) {
      index.byId = new Map();
      for (const order of index.rows) index.byId.set(order.id,(index.byId.get(order.id) || 0)+1);
    }
    const facts = new Map();
    for (const fact of funnelRowsFor(indexedFunnelFacts(account.wbStatusMonths),scope)) {
      if (!inScheme(fact)) continue;
      const matches = index.byId.get(fact.id);
      if (!matches && fact.refused===1) unmatchedRefusals++;
      if (matches===1) facts.set(fact.id,fact);
    }
    return selected.map(order=>wbFunnelLine(wbFunnelEvidence(order,facts.get(order.id))));
  });
  const amounts = lines.map(salesOf);
  const placed = lines.filter(row=>row.ordered!=null), purchased = lines.filter(row=>row.sold!=null);
  const refusals = lines.filter(row=>row.refused!=null), refunds = lines.filter(row=>row.returned!=null);
  const allPlaced = placed.length===lines.length, allPurchased = purchased.length===lines.length;
  const completeReturns = refunds.length===lines.length;
  const orders = allPlaced ? optionalSum(placed.map(row=>row.ordered)) : null;
  const orderedRub = allPlaced ? optionalSum(placed.map(row=>row.orderedRub)) : null;
  const sold = allPurchased ? optionalSum(purchased.map(row=>row.sold)) : null;
  const soldRub = allPurchased ? optionalSum(purchased.map(row=>row.soldRub)) : null;
  const refused = !unmatchedRefusals && refusals.length===lines.length ? optionalSum(refusals.map(row=>row.refused)) : null;
  const knownRefusals = row=>{
    const quantity = row.refused ?? row.confirmedRefused;
    return Number.isSafeInteger(quantity) && quantity>0 ? quantity : 0;
  };
  const confirmedRefusals = unmatchedRefusals + sum(lines,knownRefusals);
  const refusalRub = row=>row.refusedRub ?? (row.refused===0 ? 0 :
    row.refused!=null && row.refused===row.ordered ? row.orderedRub : null);
  const refusedRub = refused == null ? null : optionalSum(refusals.map(refusalRub));
  const returned = completeReturns ? optionalSum(refunds.map(row=>row.returned)) : null;
  const returnedRub = completeReturns ? optionalSum(refunds.map(row=>row.returnedRub)) : null;
  const net = sold!=null && returned!=null ? sum(amounts,row=>row.net) : null;
  const netRub = soldRub!=null && returnedRub!=null ? soldRub-returnedRub : null;
  const share = (numerator,denominator)=>funnelShare(lines,
    typeof numerator==='function' ? numerator : row=>row[numerator],row=>row[denominator]);
  const linkedRefusals = sum(placed,row=>knownRefusals(row)<=row.ordered ? knownRefusals(row) : 0);
  const refusalShare = refused==null && orders>0 && linkedRefusals>0
    ? {value:linkedRefusals/orders,partial:true,minimum:true}
    : share('refused','ordered');
  const known = get => {
    let total = null;
    for (const line of lines) {
      const value = get(line);
      if (Number.isFinite(value)) total = (total ?? 0)+value;
    }
    return total;
  };
  const knownField = field => known(row=>row[field] ?? row.available?.[field]);
  const netUnits = row=>row.sold==null || row.returned==null ? null : row.sold-row.returned;
  const netAmount = row=>row.soldRub==null || row.returnedRub==null ? null : row.soldRub-row.returnedRub;
  const available = [
    [known(row=>row.placed ?? row.ordered),known(row=>row.placed==null || row.placed===row.ordered ?
      row.orderedRub ?? row.available?.orderedRub : row.placedRub ?? row.available?.placedRub)],
    [knownField('sold'),knownField('soldRub')],
    [null,known(row=>refusalRub(row) ?? row.available?.refusedRub)],
    [knownField('returned'),knownField('returnedRub')],
    [known(netUnits),known(netAmount)]
  ];
  const separateOrderCount = lines.some(row=>row.placed!=null && row.placed!==row.ordered);
  const placedQty = separateOrderCount ? available[0][0] : orders;
  const placedRub = separateOrderCount && lines.some(row=>row.placed!==row.ordered && row.placed!=null && row.placedRub==null)
    ? null : separateOrderCount ? available[0][1] : orderedRub;
  let costs = [];
  if (official) {
    const metrics = [['Маржа',official.profit],['Себестоимость',official.cost],['Реклама / ДРР',official.ads],
      ['Логистика',official.log],['Комиссия и услуги',official.com]];
    costs = metrics.map(([name,value])=>({name,value,share:ratio(value,official.rev)}));
  }
  return {
    count:lines.length, costs, confirmedRefusals, schemeIncomplete, available,
    stages:[
      ['Заказано',placedQty,placedRub,share('ordered','ordered'),share('orderedRub','orderedRub')],
      ['Выкуплено до возвратов',sold,soldRub,share('sold','ordered'),share('soldRub','orderedRub')],
      [scope.market==='OZON' ? 'Невыкуп при вручении' : 'Невыкуп',refused,refusedRub,refusalShare,share(refusalRub,'orderedRub')],
      ['Возвраты после выкупа',returned,returnedRub,share('returned','sold'),share('returnedRub','soldRub')],
      ['Чистые продажи',net,netRub,share(netUnits,'ordered'),share(netAmount,'orderedRub')]
    ]
  };
}

export function wbTransactionSummary(accounts, scope) {
  const labels = new Map([['FBO','FBO'],['FBS','FBS'],['','Схема не указана']]);
  const groups = new Map();
  let unlinked = 0, unspecified = 0;
  for (const account of accounts) {
    if (marketplaceMarket(account.market)!=='WB' || !marketplaceAccountInScope(account,scope)) continue;
    const operations = new Map();
    for (const line of account.orders) {
      const scheme = labels.has(line.scheme) ? line.scheme : '';
      for (const [id,date,amount] of line.wbOps || []) {
        if (!/^[SR]/.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        const old = operations.get(id);
        const entry = {date,scheme,amount:number(amount)>0 ? number(amount) : null,linked:line.ordered!=null};
        if (old) {
          if (old.date!==date) entry.date = '';
          if (old.scheme!==scheme) entry.scheme = '';
          if (old.amount!==entry.amount) entry.amount = null;
          entry.linked ||= old.linked;
        }
        operations.set(id,entry);
      }
    }
    for (const [id,{date,scheme,amount,linked}] of operations) {
      if (!date || (scope.year!=='ALL' && date.slice(0,4)!==scope.year) ||
          (scope.month!=='ALL' && date.slice(5,7)!==scope.month)) continue;
      if (!scheme) unspecified++;
      if (scope.scheme!=='ALL' && scope.scheme!==scheme) continue;
      if (!linked) unlinked++;
      if (!groups.has(scheme)) groups.set(scheme,{sold:[],returned:[]});
      groups.get(scheme)[id.startsWith('S') ? 'sold' : 'returned'].push(amount);
    }
  }
  return {unlinked,unspecified,rows:[...labels].flatMap(([scheme,label])=>{
    const row = groups.get(scheme);
    return row ? [{scheme,label,sold:row.sold.length,returned:row.returned.length,
      soldRub:row.sold.length ? optionalSum(row.sold) : 0,returnedRub:row.returned.length ? optionalSum(row.returned) : 0}] : [];
  })};
}

function confirmedFboTransfers(orders, previous = [], through = '9999-12-31') {
  const entries = new Map(previous.map(row=>[row.key,row]));
  for (const order of orders) {
    const {fboReceivedAt:date, shippedAt, refused, ordered, fboReceivedQty} = order;
    if (order.scheme!=='FBS' || !order.id || !order.sku || !shippedAt ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date || '') || date<shippedAt || date>through) continue;
    const qty = Math.min(number(refused) ?? 0,number(ordered) ?? 0,number(fboReceivedQty) ?? 0);
    if (!Number.isSafeInteger(qty) || qty<=0) continue;
    const key = id(order), prior = entries.get(key);
    if (prior && (qty<=prior.qty || date<prior.date)) continue;
    // The warehouse snapshot already includes receipts. A movement only records their origin.
    entries.set(key,{key,id:order.id,sku:order.sku,date,stage:'received',from:'В доставке FBS',to:'Склад МП FBO',qty});
  }
  return [...entries.values()];
}

export function tracking(orders, savedTransfers, through) {
  const events = new Map();
  for (const order of orders) {
    if (order.scheme!=='FBS' || !order.shippedAt || !order.ordered) continue;
    events.set(id(order),{id:order.id,sku:order.sku,stage:'shipped',date:order.shippedAt,from:'Склад РФ',to:'В доставке FBS',qty:order.ordered});
  }
  return [...events.values(),...confirmedFboTransfers(orders,savedTransfers,through)].sort((a,b)=>b.date.localeCompare(a.date));
}

export function reportStock(accounts, scope, day, metaFor) {
  const recent = shiftDays(day,-29);
  const selected = accounts.filter(row=>(scope.org==='ALL' || scope.org===row.org) &&
    (scope.market==='ALL' || scope.market===row.market) && row.stockDay<=day);
  const groups = new Map();
  const details = [];
  for (const account of selected) {
    if (!Array.isArray(account.stock)) continue;
    const demand = new Map();
    const dayCoverage = account.returnCoverage && account.since<=recent && account.through>=day && account.stockDay===day;
    if (dayCoverage) {
      for (const line of account.orders) {
        if (line.scheme!=='FBO') continue;
        const sold = line.soldDate>=recent && line.soldDate<=day ? (line.sold ?? 0) : 0;
        const returned = line.returnedDate>=recent && line.returnedDate<=day ? (line.returned ?? 0) : 0;
        demand.set(line.sku,(demand.get(line.sku) || 0)+sold-returned);
      }
    }
    for (const stock of account.stock) {
      if (scope.warehouse!=='ALL' && stock.warehouse!==scope.warehouse) continue;
      const meta = metaFor(stock,account);
      const article = meta.art || stock.sku;
      const title = meta.title || stock.title || article;
      const query = [article,title,stock.sku,stock.bc,stock.size,meta.color].join(' ').toLowerCase().replace(/ё/g,'е');
      if (scope.query && !query.includes(scope.query.toLowerCase().replace(/ё/g,'е').trim())) continue;
      const key = JSON.stringify([article,meta.color]);
      const group = groups.get(key) || {article,title,color:meta.color,markets:new Set(),sizes:new Map(),fbo:0,
        toClient:0,fromClient:0,toClientKnown:true,fromClientKnown:true,value:0,unknownQty:0,demand:0,unknownDemand:false,demandKeys:new Set()};
      const size = meta.size || 'Без размера';
      const sizeRow = group.sizes.get(size) || {qty:0,demand:0,complete:true};
      const qty = stock.qty;
      const value = meta.cost>0 ? qty * meta.cost : null;
      const skuKey = JSON.stringify([accountKey(account),stock.sku]);
      const rate = dayCoverage ? Math.max(demand.get(stock.sku) || 0,0)/30 : null;
      if (!group.demandKeys.has(skuKey)) {
        if (rate==null) group.unknownDemand = true;
        else { group.demand += rate; sizeRow.demand += rate; }
        group.demandKeys.add(skuKey);
      }
      if (rate==null) sizeRow.complete = false;
      sizeRow.qty += qty;
      group.sizes.set(size,sizeRow);
      group.markets.add(account.market);
      group.fbo += qty;
      // WB's warehouse report includes transit only as a total across warehouses.
      const cabinetTransit = stock.transitByCabinet && Boolean(stock.warehouse);
      const toClient = cabinetTransit ? (scope.warehouse==='ALL' ? 0 : null) : number(stock.inWayToClient);
      // Older WB snapshots stored only the return journey in way.
      const fromClient = cabinetTransit ? (scope.warehouse==='ALL' ? 0 : null) :
        number(stock.inWayFromClient ?? (account.market==='WB' ? stock.way : null));
      group.toClient += toClient ?? 0;
      group.fromClient += fromClient ?? 0;
      group.toClientKnown &&= toClient!=null;
      group.fromClientKnown &&= fromClient!=null;
      group.value += value ?? 0;
      if (value==null) group.unknownQty += qty;
      groups.set(key,group);
      details.push({account,stock,article,title,size,color:meta.color,value,
        toClient:cabinetTransit ? null : toClient,fromClient:cabinetTransit ? null : fromClient});
    }
  }
  const rows = [...groups.values()].map(group=>{
    const days = !group.unknownDemand && group.demand>0 ? group.fbo/group.demand : null;
    const deficient = [...group.sizes.values()].filter(row=>row.complete && row.demand>0 && row.qty/row.demand<7).length;
    const low = [...group.sizes.values()].some(row=>row.qty<5);
    return {...group,days,deficient,status:!group.fbo || deficient ? 'Дефицит' : low ? 'Подсортировка' : 'В норме'};
  }).sort((a,b)=>a.article.localeCompare(b.article,'ru',{numeric:true}));
  return {rows, details, selected};
}
