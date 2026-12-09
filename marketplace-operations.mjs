export const startDate = '2026-01-01';
export const marketNames = {WB:'Wildberries', OZON:'Ozon', YM:'Яндекс Маркет'};
export const accountKey = ({org,market,store}) => JSON.stringify([org,market,store || '']);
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
        result.scheme = old.scheme || line.scheme;
      }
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
  return {...batch, orders:[...orders.values()].sort((a,b)=>a.date.localeCompare(b.date))};
}

function salesOf(row) {
  const sold = row.sold ?? 0, returned = row.returned ?? 0;
  return {sold,returned,net:sold-returned};
}

export function funnel(accounts, scope, official) {
  const scoped = accounts.filter(row=>(scope.org==='ALL' || scope.org===row.org) &&
    (scope.market==='ALL' || scope.market===row.market));
  const lines = scoped.flatMap(account=>account.orders).filter(order=>(scope.scheme==='ALL' || order.scheme===scope.scheme) &&
    (scope.year==='ALL' || order.date.startsWith(scope.year+'-')) &&
    (scope.month==='ALL' || order.date.slice(5,7)===scope.month));
  const amounts = lines.map(salesOf);
  const placed = lines.filter(row=>row.ordered!=null), purchased = lines.filter(row=>row.sold!=null);
  const refusals = lines.filter(row=>row.refused!=null), refunds = lines.filter(row=>row.returned!=null);
  const allPlaced = placed.length===lines.length, allPurchased = purchased.length===lines.length;
  const completeReturns = refunds.length===lines.length;
  const orders = allPlaced ? optionalSum(placed.map(row=>row.ordered)) : null;
  const orderedRub = allPlaced ? optionalSum(placed.map(row=>row.orderedRub)) : null;
  const sold = allPurchased ? optionalSum(purchased.map(row=>row.sold)) : null;
  const soldRub = allPurchased ? optionalSum(purchased.map(row=>row.soldRub)) : null;
  const refused = refusals.length===lines.length ? optionalSum(refusals.map(row=>row.refused)) : null;
  const returned = completeReturns ? optionalSum(refunds.map(row=>row.returned)) : null;
  const returnedRub = completeReturns ? optionalSum(refunds.map(row=>row.returnedRub)) : null;
  const net = sold!=null && returned!=null ? sum(amounts,row=>row.net) : null;
  const netRub = soldRub!=null && returnedRub!=null ? soldRub-returnedRub : null;
  let costs = [];
  if (official) {
    const metrics = [['Маржа',official.profit],['Себестоимость',official.cost],['Реклама / ДРР',official.ads],
      ['Логистика',official.log],['Комиссия и услуги',official.com]];
    costs = metrics.map(([name,value])=>({name,value,share:ratio(value,official.rev)}));
  }
  return {
    count:lines.length, costs,
    stages:[
      ['Заказано',orders,orderedRub,ratio(orders,orders),ratio(orderedRub,orderedRub)],
      ['Выкуплено до возвратов',sold,soldRub,ratio(sold,orders),ratio(soldRub,orderedRub)],
      ['Невыкуп на ПВЗ',refused,null,ratio(refused,orders),null],
      ['Возвраты после выкупа',returned,returnedRub,ratio(returned,sold),ratio(returnedRub,soldRub)],
      ['Чистые продажи',net,netRub,ratio(net,orders),ratio(netRub,orderedRub)]
    ]
  };
}

export function tracking(orders) {
  const events = new Map();
  for (const order of orders) {
    if (order.scheme!=='FBS' || !order.shippedAt || !order.ordered) continue;
    const qty = order.ordered;
    const add = (stage,date,from,to,units) => {
      if (date && units>0) events.set(JSON.stringify([id(order),stage]),{id:order.id,sku:order.sku,stage,date,from,to,qty:units});
    };
    add('shipped',order.shippedAt,'Склад РФ','В доставке FBS',qty);
    if (order.fboReceivedAt && order.refused>0 && order.fboReceivedAt>=order.shippedAt) {
      add('received',order.fboReceivedAt,'В доставке FBS','Склад МП FBO',Math.min(order.refused,qty));
    }
  }
  return [...events.values()].sort((a,b)=>b.date.localeCompare(a.date));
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
      const toClient = number(stock.inWayToClient);
      // Older WB snapshots stored only the return journey in way.
      const fromClient = number(stock.inWayFromClient ?? (account.market==='WB' ? stock.way : null));
      group.toClient += toClient ?? 0;
      group.fromClient += fromClient ?? 0;
      group.toClientKnown &&= toClient!=null;
      group.fromClientKnown &&= fromClient!=null;
      group.value += value ?? 0;
      if (value==null) group.unknownQty += qty;
      groups.set(key,group);
      details.push({account,stock,article,title,size,color:meta.color,value,toClient,fromClient});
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
