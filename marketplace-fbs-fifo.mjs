const orderKey = line => JSON.stringify([line.id,line.sku,line.line || '']);
const qty = value => Number.isSafeInteger(value) && value>0 ? value : 0;
const day = value => String(value || '').slice(0,10);
const timestamp = value => typeof value==='string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value)
  ? value.replace(' ','T') : '';
const groupKey = (account,row) => {
  // WB provides the same barcode in orders, sales and stock. Market offer IDs are
  // catalog-specific, so keep them inside the same business or seller account.
  const item = account.market==='WB' ? row.bc || row.sku : row.sku;
  const catalog = account.market==='YM' ? account.catalog || account.store : account.market==='OZON' ? account.catalog || account.store : '';
  return item ? JSON.stringify([account.org,account.market,catalog || '',String(item)]) : '';
};

function stockByItem(account) {
  const items = new Map();
  for (const row of account.stock) {
    const key = groupKey(account,row);
    if (key) items.set(key,(items.get(key) || 0)+qty(row.qty));
  }
  return items;
}

function collectYandexStock(account,snapshot) {
  for (const row of account.stock) {
    const item = groupKey(account,row);
    if (!item) continue;
    const key = JSON.stringify([item,row.warehouse]);
    const quantity = Math.max(snapshot.get(key)?.qty || 0,qty(row.qty));
    snapshot.set(key,{item,qty:quantity});
  }
}

function sumWarehouses(snapshot) {
  const totals = new Map();
  for (const {item,qty} of snapshot.values()) totals.set(item,(totals.get(item) || 0)+qty);
  return totals;
}

function recordedTransfers(rows) {
  const direct = new Set(rows.filter(row=>row.stage==='received' && row.method!=='fifo').map(row=>row.key));
  return rows.filter(row=>row.method!=='fifo' || !direct.has(row.orderKey));
}

function transferQuantities(rows) {
  const amounts = new Map();
  for (const row of rows) {
    const key = row.orderKey || row.key;
    amounts.set(key,(amounts.get(key) || 0)+row.qty);
  }
  return amounts;
}

function removeSellerReturns(transfers,observed,priorOrders) {
  const limits = new Map();
  for (const [key,row] of observed) {
    const sellerQty = Math.max(qty(row.returnedToSellerQty),qty(priorOrders.get(key)?.returnedToSellerQty));
    if (sellerQty && row.scheme==='FBS') limits.set(key,Math.max(0,qty(row.fbsReturnQty)-sellerQty));
  }
  if (!limits.size) return transfers;
  for (const row of transfers) if (row.method!=='fifo' && limits.has(row.key)) limits.set(row.key,Math.max(0,limits.get(row.key)-row.qty));
  return transfers.flatMap(row=>{
    if (row.method!=='fifo' || !limits.has(row.orderKey)) return [row];
    const left = limits.get(row.orderKey), accepted = Math.min(left,row.qty);
    limits.set(row.orderKey,left-accepted);
    return accepted ? [{...row,qty:accepted}] : [];
  });
}

export function reconcileFbsReturns(previous,next,fresh,today) {
  const groups = new Map();
  const ledgers = new Map();
  const signals = [];
  const yandexBefore = new Map(), yandexAfter = new Map();
  const stockSignals = (prior,current) => {
    for (const [item,count] of current) {
      const increase = count-(prior.get(item) || 0);
      if (increase>0) signals.push({item,qty:increase,date:today,source:'stock'});
    }
  };
  for (const [accountId,lines] of fresh) {
    const after = next[accountId], before = previous[accountId];
    const batch = new Map(lines.map(row=>[orderKey(row),row]));
    const refreshed = new Set();
    const priorOrders = new Map((before?.orders || []).map(row=>[orderKey(row),row]));
    const currentOrders = new Map(after.orders.map(row=>[orderKey(row),row]));
    const pending = new Map((before?.fbsReturnBuffer || []).map(row=>[row.key,{...row,accountId}]));
    const transfers = removeSellerReturns(recordedTransfers(after.fboTransfers || []),batch,priorOrders);
    const transferred = transferQuantities(transfers), priorTransferred = transferQuantities(before?.fboTransfers || []);

    for (const [key,row] of batch) {
      if (row.scheme!=='FBS' || !Number.isSafeInteger(row.fbsReturnQty)) continue;
      refreshed.add(key);
      const old = pending.get(key), prior = priorOrders.get(key);
      const balance = Math.min(qty(row.fbsReturnQty),Math.max(0,qty(row.ordered)-qty(currentOrders.get(key)?.sold))) -
        (transferred.get(key) || 0) - Math.max(qty(row.returnedToSellerQty),qty(prior?.returnedToSellerQty));
      if (balance<=0) {
        pending.delete(key);
        continue;
      }
      const item = groupKey(after,row);
      const at = old?.at || row.fbsReturnAt || (Number.isSafeInteger(prior?.fbsReturnQty) ? today : row.date);
      if (!item || day(at)>today || (!old && day(at)<(before?.through || today))) continue;
      if (!old && prior?.fbsReturnQty===row.fbsReturnQty && prior.fbsReturnAt===row.fbsReturnAt) continue;
      pending.set(key,{key,item,id:row.id,sku:row.bc || row.sku,at,qty:balance,accountId});
    }
    for (const [key,row] of pending) {
      const movedNow = (transferred.get(key) || 0) - (priorTransferred.get(key) || 0);
      // A late exact confirmation takes precedence even if the source order was
      // missing from the current API page.
      if (movedNow>0 && !refreshed.has(key)) {
        row.qty = Math.max(0,row.qty-movedNow);
      }
      if (!row.qty) { pending.delete(key); continue; }
      if (!groups.has(row.item)) groups.set(row.item,[]);
      groups.get(row.item).push(row);
    }
    ledgers.set(accountId,{pending,transfers});

    if (Array.isArray(before?.stock) && before.stockDay && Array.isArray(after.stock) && after.stockDay===today) {
      const baseline = {...before,catalog:after.catalog};
      // Several FBY campaigns can report the same business warehouse.
      if (after.market==='YM') {
        collectYandexStock(baseline,yandexBefore);
        collectYandexStock(after,yandexAfter);
      } else stockSignals(stockByItem(baseline),stockByItem(after));
    }
    if (!before?.through) continue;
    for (const [key,row] of batch) {
      const item = groupKey(after,row);
      if (row.scheme!=='FBO' || !item) continue;
      const prior = priorOrders.get(key);
      if (Array.isArray(row.wbOps)) {
        const oldIds = new Set((prior?.wbOps || []).map(([id])=>id));
        for (const [id,date,amount,time] of row.wbOps) {
          if (id.startsWith('S') && !oldIds.has(id) && date>=before.through && date<=today) {
            signals.push({item,qty:1,date,time:timestamp(time) || timestamp(amount),source:'sale'});
          }
        }
      } else {
        const change = qty(row.sold)-qty(prior?.sold);
        const date = row.soldDate || (prior?.sold===0 || row.date>=before.through ? today : '');
        if (change>0 && date>=before.through && date<=today) signals.push({item,qty:change,date,source:'sale'});
      }
    }
  }

  stockSignals(sumWarehouses(yandexBefore),sumWarehouses(yandexAfter));
  for (const rows of groups.values()) rows.sort((a,b)=>a.at.localeCompare(b.at) || a.accountId.localeCompare(b.accountId) || a.key.localeCompare(b.key));
  signals.sort((a,b)=>(a.time || a.date).localeCompare(b.time || b.date));
  const positions = new Map();
  for (const signal of signals) {
    const rows = groups.get(signal.item) || [];
    let units = signal.qty;
    let position = positions.get(signal.item) || 0;
    while (units>0 && position<rows.length) {
      const row = rows[position];
      if (day(row.at)>signal.date || (signal.time && row.at>signal.time)) break;
      if (!row.qty) { position++; continue; }
      const quantity = Math.min(units,row.qty);
      const {transfers} = ledgers.get(row.accountId);
      transfers.push({
        key:JSON.stringify(['fifo',row.key,transfers.length]),orderKey:row.key,id:row.id,sku:row.sku,
        stage:'received',method:'fifo',source:signal.source,date:signal.date,qty:quantity,
        from:'В доставке FBS',to:'Склад МП FBO'
      });
      row.qty -= quantity;
      units -= quantity;
      if (!row.qty) position++;
    }
    positions.set(signal.item,position);
  }
  for (const [accountId,{pending,transfers}] of ledgers) {
    const account = next[accountId];
    const {fbsReturnBuffer,fboTransfers,...data} = account;
    const waiting = [...pending.values()].filter(row=>row.qty).map(({accountId,...row})=>row);
    next[accountId] = {...data,...(waiting.length ? {fbsReturnBuffer:waiting} : {}),...(transfers.length ? {fboTransfers:transfers} : {})};
  }
}
