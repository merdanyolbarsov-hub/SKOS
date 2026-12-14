(() => {
  'use strict';

  const {num,esc,fmtU,fmtR} = window;
  const places = {tm:'Склад ТМ',way:'В пути',ru:'Склад РФ'};
  const units = value => num(value).toLocaleString('ru-RU');
  const before = (date,cutoff) => !cutoff || date<=cutoff;
  const qtyValid = qty => Number.isSafeInteger(qty) && qty>0;
  const lotUnitUsd = batch => (num(batch.materialUsd)+num(batch.serviceUsd))/num(batch.qty);
  const dateValid = date => /^\d{4}-\d{2}-\d{2}$/.test(date || '') &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date;
  const productKey = value => window.normStr(value).toLocaleLowerCase('ru').replace(/ё/g,'е');
  const reportKey = row => String(row.repId || row.rId || row.reportId || '');

  const movementIncluded = (row,date,version = Infinity) => !date || row.date<date ||
    row.date===date && (row.stockVersion || row.version || 0)<=version;
  const variant = (color,size) => JSON.stringify([window.normalizeMarketVariant(color,'color'),window.normalizeMarketVariant(size,'size')]);

  window.finishedStockMoveVersion = store => Math.max(store.finishedStockVersion || 0,(store.finishedStockMoves || []).at(-1)?.version || 0);
  window.finishedStockResetAt = (store,cutoff) => {
    const resets = store.finishedStockResets || [];
    for (let i=resets.length-1;i>=0;i--) if (!cutoff || resets[i].date<=cutoff) return resets[i];
  };
  window.activeFinishedStockCount = (store,row,cutoff) => {
    const reset = window.finishedStockResetAt(store,cutoff);
    return !reset || row.stockGeneration===reset.id;
  };
  const countedBeforeReset = (store,product,batch,cutoff) => Boolean(window.finishedStockResetAt(store,cutoff)) &&
    store.fgStocks.some(row=>row.product===product && !window.activeFinishedStockCount(store,row,cutoff) && row.month>=batch.date.slice(0,7));

  function batches(store) {
    return store.orders.flatMap((order,orderIndex)=>(order.production?.releases || [])
      .map((batch,batchIndex)=>({batch,product:order.product,orderIndex,batchIndex})));
  }

  function postings() {
    const list = new Map();
    for (const row of window.db.itemSales || []) {
      for (const entry of row.lotCosts || []) {
        if (!list.has(entry.lot)) list.set(entry.lot,[]);
        list.get(entry.lot).push(entry);
      }
    }
    return list;
  }

  function events(batch,ledger) {
    const sales = ledger.get(batch.id) || [];
    return [
      ...(batch.transfers || []),
      ...sales.map(row=>({id:row.id,date:row.date,qty:row.qty,
        from: row.kind==='sale' ? 'ru' : '',to:row.kind==='return' ? 'ru' : ''}))
    ];
  }

  function lotState(batch,cutoff,ledger,version) {
    if (!batch.tracking || !movementIncluded(batch.tracking,cutoff,version)) return null;
    const state = {tm:batch.tracking.qty,way:0,ru:0};
    for (const row of events(batch,ledger)) {
      if (!movementIncluded(row,cutoff,version)) continue;
      if (Object.hasOwn(places,row.from)) state[row.from] -= row.qty;
      if (Object.hasOwn(places,row.to)) state[row.to] += row.qty;
    }
    return state;
  }

  function availability(batch,date,place,ledger) {
    const state = lotState(batch,date,ledger);
    if (!state) return 0;
    let current = state[place], available = current;
    const later = new Map();
    for (const row of events(batch,ledger)) {
      if (row.date<=date) continue;
      const step = (row.to===place ? row.qty : 0)-(row.from===place ? row.qty : 0);
      later.set(row.date,(later.get(row.date) || 0)+step);
    }
    for (const day of [...later.keys()].sort()) {
      current += later.get(day);
      available = Math.min(available,current);
    }
    return Math.max(0,available);
  }

  window.productionLotBalances = store => {
    const ledger = postings();
    return new Map(batches(store).filter(({batch})=>batch.tracking)
      .map(({batch})=>[batch.id,lotState(batch,'',ledger)]));
  };

  window.finishedGoodsByLocationReader = store => {
    const catalog = batches(store);
    const ledger = catalog.some(({batch})=>batch.tracking) ? postings() : new Map();
    return (cutoff,version,manual) => finishedGoodsByLocation(store,cutoff,version,manual,catalog,ledger);
  };

  window.finishedGoodsByLocation = (store,cutoff,version,manual) =>
    window.finishedGoodsByLocationReader(store)(cutoff,version,manual);

  function finishedGoodsByLocation(store,cutoff,version,manual,catalog,ledger) {
    const counted = new Map();
    for (const stock of store.fgStocks) {
      if (!stock.product || !stock.month || !before(window.stockMonthEnd(stock.month),cutoff) ||
          !window.activeFinishedStockCount(store,stock,cutoff)) continue;
      const prior = counted.get(stock.product);
      if (!prior || stock.month>prior.month) counted.set(stock.product,{month:stock.month,rows:[stock]});
      else if (stock.month===prior.month) prior.rows.push(stock);
    }
    const finished = new Map();
    const find = product => {
      if (!finished.has(product)) finished.set(product,{product,ruQty:0,tmQty:0,wayQty:0,usd:0});
      return finished.get(product);
    };
    const included = new Map();
    for (const {batch,product} of catalog) {
      if (!movementIncluded(batch,cutoff,version)) continue;
      const unit = lotUnitUsd(batch);
      const stock = counted.get(product);
      const balance = lotState(batch,cutoff,ledger,version);
      if (!balance && (stock && batch.date.slice(0,7)<=stock.month || countedBeforeReset(store,product,batch,cutoff))) continue;
      const row = find(product);
      if (!balance) {
        const qty = window.productionBatchRemainder(batch,cutoff);
        row.tmQty += qty;
        row.usd += qty * unit;
        continue;
      }
      for (const [place,qty] of Object.entries(balance)) {
        row[place+'Qty'] += qty;
        row.usd += qty*unit;
      }
      if (stock) {
        const atCount = lotState(batch,window.stockMonthEnd(stock.month),ledger);
        if (!atCount) continue;
        const total = included.get(product) || {tm:0,way:0,ru:0};
        for (const place of Object.keys(places)) total[place] += atCount[place];
        included.set(product,total);
      }
    }
    for (const [product,{rows}] of counted) {
      const row = find(product);
      const tracked = included.get(product);
      const total = {ru:0,tm:0,way:0};
      let usd = 0;
      for (const entry of rows) {
        const qty = num(entry.ruQty)+num(entry.tmQty)+num(entry.wayQty);
        usd += num(entry.lockedUsd) || qty*num(entry.unitUsd);
        for (const place of Object.keys(total)) total[place] += num(entry[place+'Qty']);
      }
      const countedQty = total.ru+total.tm+total.way;
      const untrackedUnit = countedQty ? usd/countedQty : 0;
      for (const [place,qty] of Object.entries(total)) {
        const remainder = Math.max(0,qty-(tracked?.[place] || 0));
        row[place+'Qty'] += remainder;
        if (manual) {
          if (!manual.has(product)) manual.set(product,{});
          manual.get(product)[place] = {qty:remainder,usd:remainder*untrackedUnit};
        }
        if (tracked) row.usd += remainder*untrackedUnit;
      }
      if (!tracked) row.usd += usd;
    }
    const reset = window.finishedStockResetAt(store,cutoff);
    for (const move of store.finishedStockMoves || []) {
      if (!movementIncluded(move,cutoff,version) || reset && move.version<=reset.version) continue;
      for (const part of move.manual || []) {
        const month = counted.get(part.product)?.month;
        if (month && move.date<=window.stockMonthEnd(month)) continue;
        const row = find(part.product);
        const amounts = manual && (manual.get(part.product) || {});
        for (const [place,sign] of [[move.from,-1],[move.to,1]]) if (Object.hasOwn(places,place)) {
          row[place+'Qty'] += sign*part.qty;
          row.usd += sign*part.qty*part.unitUsd;
          if (amounts) {
            const balance = amounts[place] ||= {qty:0,usd:0};
            balance.qty += sign*part.qty;
            balance.usd += sign*part.qty*part.unitUsd;
          }
        }
        if (manual) manual.set(part.product,amounts);
      }
    }
    return [...finished.values()];
  }

  window.productionCountConflict = (store,product,month,values) => {
    const ledger = postings(), date = window.stockMonthEnd(month);
    const counts = {ru:0,tm:0,way:0};
    for (const lot of batches(store)) {
      if (lot.product!==product) continue;
      const balance = lotState(lot.batch,date,ledger);
      if (balance) for (const place of Object.keys(places)) counts[place] += balance[place];
    }
    return Object.keys(places).filter(place=>num(values[place+'Qty'])<counts[place])
      .map(place=>places[place]+' · по партиям '+units(counts[place])+' шт.').join(', ');
  };

  function checkFutureCounts(store,product,date) {
    const months = new Map();
    for (const row of store.fgStocks) if (row.product===product && window.stockMonthEnd(row.month)>=date &&
        window.activeFinishedStockCount(store,row,date)) {
      if (!months.has(row.month)) months.set(row.month,{tmQty:0,wayQty:0,ruQty:0});
      for (const key of ['tmQty','wayQty','ruQty']) months.get(row.month)[key] += num(row[key]);
    }
    for (const [month,counts] of months) {
      if (window.productionCountConflict(store,product,month,counts)) return 'Сверьте остатки по местам за '+month+'.';
    }
    return '';
  }

  const lotLabel = batch => 'Партия '+batch.date+' · '+(batch.id ? batch.id.slice(0,8).toUpperCase() : units(batch.qty)+' шт.');
  const batchAt = (store,orderIndex,batchIndex) => store.orders[orderIndex]?.production?.releases?.[batchIndex];

  window.finishedStockShipments = (store,date) => {
    const journal = (store.finishedStockMoves || []).filter(move=>move.date<=date);
    const received = new Set(journal.map(move=>move.shipmentId).filter(Boolean));
    const legacyReceipts = new Map(journal.filter(move=>move.shipmentId?.startsWith('lot:'))
      .map(move=>[move.id,move.shipmentId]));
    const shipments = journal.filter(move=>move.to==='way' && !received.has(move.id));
    const resolve = lotProducts();
    for (const {batch,product} of batches(store)) {
      const inTransit = [];
      const moves = (batch.transfers || []).map((move,index)=>({move,index})).filter(({move})=>
        move.date<=date && (!move.stockMoveId || legacyReceipts.has(move.stockMoveId))).sort((a,b)=>a.move.date.localeCompare(b.move.date));
      for (const {move,index} of moves) {
        if (move.to==='way') inTransit.push({id:'lot:'+batch.id+':'+(move.id || index),date:move.date,model:window.canonicalDirectoryModel(resolve(product)),
          color:'',size:'',qty:move.qty,lots:[{id:batch.id,qty:move.qty}],manual:[],looseQty:0});
        if (move.from==='way') {
          let left = move.qty;
          const linked = legacyReceipts.get(move.stockMoveId);
          for (const shipment of inTransit) {
            if (linked && linked!==shipment.id) continue;
            const used = Math.min(shipment.qty,left);
            shipment.qty -= used;
            shipment.lots[0].qty -= used;
            left -= used;
            if (!left) break;
          }
        }
      }
      // Receipts made in the finished stock journal also reduce legacy departures.
      for (const shipment of inTransit) if (shipment.qty>0 && !received.has(shipment.id)) shipments.push(shipment);
    }
    return shipments.sort((a,b)=>a.date.localeCompare(b.date));
  };

  function taggedAvailable(batch,date,from,ledger,color,size) {
    const available = availability(batch,date,from,ledger);
    if (!available) return 0;
    const tags = new Map();
    for (const move of batch.transfers || []) {
      if (!move.color || !move.size || move.date>date) continue;
      const key = variant(move.color,move.size);
      const delta = (move.to===from ? move.qty : 0)-(move.from===from ? move.taggedQty || 0 : 0);
      tags.set(key,(tags.get(key) || 0)+delta);
    }
    const exact = Math.max(0,tags.get(variant(color,size)) || 0);
    const tagged = [...tags.values()].reduce((sum,qty)=>sum+Math.max(0,qty),0);
    return Math.min(available,exact+Math.max(0,available-tagged));
  }

  window.recordFinishedStockMove = (store,move,shipment,sourceQty) => {
    if (window.__skosReadOnly || store!==window.ensureStore() || !dateValid(move.date) || move.date>window.today() ||
        !qtyValid(move.qty) || window.stockClosingLock(move.date)) return 'Выберите открытый складской день и положительное количество.';
    const {date,model,from,to,color,size} = move;
    if (!model || !['tm/way','way/ru','ru/mp'].includes(from+'/'+to) || shipment && from!=='way') return 'Проверьте направление перемещения.';
    const resolver = lotProducts(), ledger = postings();
    const candidates = batches(store).filter(entry=>window.canonicalDirectoryModel(resolver(entry.product))===model &&
      entry.batch.date<=date).sort((a,b)=>a.batch.date.localeCompare(b.batch.date));
    const version = window.finishedStockMoveVersion(store)+1;
    const record = {...move,id:crypto.randomUUID(),version,lots:[],manual:[],looseQty:0};
    const allocations = [];
    let remaining = move.qty;
    if (shipment) {
      const current = window.finishedStockShipments(store,date).find(row=>row.id===shipment.id);
      if (!current || current.qty!==move.qty) return 'Партия уже принята или её остаток изменился.';
      Object.assign(record,{shipmentId:current.id,manual:current.manual,looseQty:current.looseQty});
      for (const part of current.lots) {
        const source = candidates.find(({batch})=>batch.id===part.id);
        if (!source || availability(source.batch,date,'way',ledger)<part.qty) return 'Проверьте движения этой партии.';
        allocations.push({...source,qty:part.qty,opening:0,taggedQty:part.qty});
      }
    } else {
      for (const source of candidates) {
        if (!remaining || from==='way') break;
        const {batch,product} = source;
        const opening = !batch.tracking && from==='tm' && !countedBeforeReset(store,product,batch,date) && !store.fgStocks.some(row=>row.product===product &&
          window.activeFinishedStockCount(store,row,date) && window.stockMonthEnd(row.month)>=batch.date)
          ? window.productionBatchRemainder(batch,date) : 0;
        const available = opening || taggedAvailable(batch,date,from,ledger,color,size);
        const qty = Math.min(remaining,available);
        if (!qtyValid(qty)) continue;
        const taggedQty = Math.min(qty,Math.max(0,(batch.transfers || []).reduce((sum,entry)=>{
          if (!entry.color || variant(entry.color,entry.size)!==variant(color,size) || entry.date>date) return sum;
          return sum+(entry.to===from ? entry.qty : 0)-(entry.from===from ? entry.taggedQty || 0 : 0);
        },0)));
        allocations.push({...source,qty,opening,taggedQty});
        remaining -= qty;
      }
      if (remaining) {
        const manual = new Map();
        const base = window.finishedGoodsByLocation(store,date,Infinity,manual);
        for (const [product,balances] of manual) {
          if (window.canonicalDirectoryModel(resolver(product))!==model || !remaining) continue;
          const balance = balances[from];
          if (!(balance?.qty>0)) continue;
          const qty = Math.min(remaining,balance.qty);
          record.manual.push({product,qty,unitUsd:balance.usd/balance.qty});
          remaining -= qty;
        }
        const accounted = base.filter(row=>window.canonicalDirectoryModel(resolver(row.product))===model)
          .reduce((sum,row)=>sum+row[from+'Qty'],0);
        if (remaining>Math.max(0,num(sourceQty)-accounted)) return 'Для этого цвета и размера недостаточно доступного остатка.';
      }
      record.looseQty = remaining;
    }

    const backups = allocations.map(({batch})=>[batch,batch.id,batch.tracking,batch.transfers]);
    for (const {batch,qty,opening,taggedQty} of allocations) {
      batch.id ||= crypto.randomUUID();
      if (opening) batch.tracking={date,qty:opening,stockVersion:version};
      batch.transfers = [...(batch.transfers || []),{id:crypto.randomUUID(),stockMoveId:record.id,stockVersion:version,date,from,to,qty,color,size,taggedQty}];
      record.lots.push({id:batch.id,qty});
    }
    const conflict = allocations.map(({product})=>checkFutureCounts(store,product,date)).find(Boolean);
    if (conflict) {
      for (const [batch,id,tracking,transfers] of backups) for (const [key,value] of Object.entries({id,tracking,transfers})) {
        if (value===undefined) delete batch[key];
        else batch[key]=value;
      }
      return conflict;
    }
    (store.finishedStockMoves ||= []).push(record);
    store.finishedStockVersion=version;
    window.save(true);
    return '';
  };

  function reservedInTransit(store,batch,date) {
    return window.finishedStockShipments(store,date).filter(row=>!row.id.startsWith('lot:'))
      .reduce((sum,row)=>sum+(row.lots || []).filter(part=>part.id===batch.id).reduce((total,part)=>total+part.qty,0),0);
  }

  window.startProductionLot = (orderIndex,batchIndex) => {
    if (window.__skosReadOnly) return;
    const store = window.ensureStore(), product = store.orders[orderIndex]?.product;
    const batch = batchAt(store,orderIndex,batchIndex);
    if (!batch || batch.tracking) return;
    if (store.fgStocks.some(row=>row.product===product && window.stockMonthEnd(row.month)>=batch.date)) {
      return alert('Эта партия уже входит в месячный остаток модели.');
    }
    window.editJournalRecord('Начать учёт партии на складе ТМ',[
      ['date','Дата начала учёта',window.today(),'date'],
      ['qty','Остаток партии на складе ТМ, шт.',window.productionBatchRemainder(batch),'number']
    ],({date,qty})=>{
      if (window.ensureStore()!==store || batchAt(store,orderIndex,batchIndex)!==batch || batch.tracking) return 'Откройте партию снова.';
      const lock = window.stockClosingLock(date);
      if (lock) return 'Склад закрыт по '+lock+'.';
      const latest = batch.remainderChanges?.at(-1)?.date || batch.date;
      if (!dateValid(date) || date<latest || !Number.isSafeInteger(qty) || qty<0 || qty>batch.qty) {
        return 'Проверьте дату и остаток до '+units(batch.qty)+' шт.';
      }
      if (store.fgStocks.some(row=>row.product===product && window.stockMonthEnd(row.month)>=batch.date)) {
        return 'Партия уже входит в месячный остаток.';
      }
      batch.id ||= crypto.randomUUID();
      batch.tracking = {date,qty};
      window.save(true);
      window.renderStkTab();
    });
  };

  window.moveProductionLot = (orderIndex,batchIndex,from) => {
    if (window.__skosReadOnly || !['tm','way'].includes(from)) return;
    const store = window.ensureStore(), product = store.orders[orderIndex]?.product;
    const batch = batchAt(store,orderIndex,batchIndex);
    if (!batch || (!batch.tracking && from!=='tm')) return;
    const to = from==='tm' ? 'way' : 'ru';
    const title = from==='tm' ? 'Отправить партию из ТМ' : 'Принять партию на складе РФ';
    const latest = batch.tracking?.date || batch.remainderChanges?.at(-1)?.date || batch.date;
    const dateDefault = [latest,window.today()].sort().at(-1);
    const available = batch.tracking ? availability(batch,dateDefault,from,postings()) -
      (from==='way' ? reservedInTransit(store,batch,dateDefault) : 0) : window.productionBatchRemainder(batch);
    if (available<=0) return alert('Примите отправку в разделе «Остатки готовых товаров».');
    window.editJournalRecord(title,[
      ['date','Дата операции',dateDefault,'date'],
      ['qty',places[from]+' · доступно '+units(available)+' шт.',available || '', 'number']
    ],({date,qty})=>{
      if (window.ensureStore()!==store || batchAt(store,orderIndex,batchIndex)!==batch) return 'Откройте партию снова.';
      const lock = window.stockClosingLock(date);
      if (lock) return 'Склад закрыт по '+lock+'.';
      if (!dateValid(date) || date<latest || !qtyValid(qty)) return 'Проверьте дату и количество.';
      const opening = !batch.tracking;
      if (opening && store.fgStocks.some(row=>row.product===product && window.stockMonthEnd(row.month)>=batch.date)) {
        return 'Партия уже входит в месячный остаток.';
      }
      const possible = opening ? window.productionBatchRemainder(batch,date) : availability(batch,date,from,postings()) -
        (from==='way' ? reservedInTransit(store,batch,date) : 0);
      if (qty>possible) return 'На эту дату доступно '+units(possible)+' шт. · '+places[from]+'.';
      if (opening) {
        batch.id ||= crypto.randomUUID();
        batch.tracking = {date,qty:possible};
      }
      const moves = batch.transfers ||= [];
      moves.push({id:crypto.randomUUID(),date,from,to,qty});
      const conflict = checkFutureCounts(store,product,date);
      if (conflict) {
        moves.pop();
        if (opening) delete batch.tracking;
        return conflict;
      }
      window.save(true);
      window.renderStkTab();
    });
  };

  window.undoProductionMove = (orderIndex,batchIndex,id) => {
    if (window.__skosReadOnly) return;
    const store = window.ensureStore(), product = store.orders[orderIndex]?.product;
    const batch = batchAt(store,orderIndex,batchIndex);
    const move = batch?.transfers?.find(entry=>entry.id===id);
    if (!move) return;
    if (move.stockMoveId) return;
    const lock = window.stockClosingLock(move.date);
    if (lock) return alert('Склад закрыт по '+lock+'.');
    if (move.qty>availability(batch,move.date,move.to,postings())) {
      return alert('Сначала отмените последующие движения или списания этой партии.');
    }
    if (!confirm('Отменить перемещение '+units(move.qty)+' шт.?')) return;
    const previous = batch.transfers;
    batch.transfers = previous.filter(entry=>entry!==move);
    const conflict = checkFutureCounts(store,product,move.date);
    if (conflict) {
      batch.transfers = previous;
      return alert(conflict);
    }
    window.save(true);
    window.renderStkTab();
  };

  window.setProductionLotScope = (orderIndex,batchIndex) => {
    if (window.__skosReadOnly) return;
    const store = window.ensureStore();
    const batch = batchAt(store,orderIndex,batchIndex);
    if (!batch?.tracking) return;
    const manual = 'Вручную', model = 'Автоматически по модели', variant = 'Автоматически по артикулу или ШК';
    const options = new Map([['manual',manual],['model',model],['variant',variant]]);
    window.editJournalRecord('Сопоставление продаж партии',[
      ['mode','Режим',options.get(batch.salesScope?.mode) || manual,[manual,model,variant]],
      ['code','Артикул или ШК варианта для точного совпадения',batch.salesScope?.code || '','optional'],
      ['date','Начать автосписание с',batch.salesScope?.date || window.today(),'date']
    ],({mode,code,date})=>{
      if (window.ensureStore()!==store || batchAt(store,orderIndex,batchIndex)!==batch) return 'Откройте партию снова.';
      const key = [...options].find(([,label])=>label===mode)?.[0];
      if (!key || !dateValid(date) || (key==='variant' && !code)) return 'Проверьте дату и артикул.';
      batch.salesScope = {mode:key,code:key==='variant' ? code : '',date};
      window.save(true);
      window.renderStkTab();
    });
  };

  const saleCount = (row,kind) => num(kind==='sale' ? row.sQty : row.rQty);
  const postedQty = (row,kind) => (row.lotCosts || []).filter(entry=>entry.kind===kind).reduce((sum,entry)=>sum+entry.qty,0);
  const leftToLink = (row,kind) => saleCount(row,kind)-postedQty(row,kind);
  const reportPeriod = report => window.reportPeriod(report);
  const canUseReport = report => Boolean(report && report.source!=='sheets-2026' && reportPeriod(report));

  function lotProducts() {
    const models = window.directoryModels(undefined,true);
    const byName = new Map();
    for (const row of models) {
      for (const name of new Set([row.name,row.art])) {
        if (!byName.has(name)) byName.set(name,row.art);
        else if (byName.get(name)!==row.art) byName.set(name,null);
      }
    }
    return product => byName.has(product) ? byName.get(product) : product;
  }

  function matchingLots(store) {
    const model = lotProducts();
    const byProduct = new Map();
    for (const lot of batches(store)) {
      const key = window.canonicalDirectoryModel(model(lot.product));
      if (!lot.batch.tracking || !key) continue;
      if (!byProduct.has(key)) byProduct.set(key,[]);
      byProduct.get(key).push(lot);
    }
    for (const list of byProduct.values()) list.sort((a,b)=>a.batch.date.localeCompare(b.batch.date) ||
      b.orderIndex-a.orderIndex || a.batchIndex-b.batchIndex);
    return row => row.omitFromProducts || !row.folderArt ? [] : byProduct.get(window.canonicalDirectoryModel(row.folderArt)) || [];
  }

  window.hasProductionLots = () => window.db.erp?.orders?.some(order=>order.production?.releases?.some(batch=>batch.tracking));
  window.marketplaceRowsWithLots = () => {
    if (!window.hasProductionLots()) return () => false;
    const match = matchingLots(window.ensureStore());
    return row => match(row).length>0;
  };
  window.productionReportLinks = () => {
    const result = new Map();
    for (const row of window.db.itemSales || []) if (row.source==='marketplace-csv' &&
      row.folderArt && (num(row.sQty)>0 || num(row.rQty)>0)) {
      const id = reportKey(row);
      result.set(id,Boolean(result.get(id) || row.lotCosts?.length));
    }
    return result;
  };

  function modelPricing(row,report,index) {
    const net = num(row.sQty)-num(row.rQty);
    const amount = num(row.cogs);
    const meta = !net && row.hasCost ? window.resolveImportedMarketplaceItem(index,row) : null;
    const unit = net ? amount/net : meta ? meta.rub ?? meta.usd*window.getAccountingRate(reportPeriod(report)) : 0;
    return {amount,known:Boolean(row.hasCost),unit};
  }

  function priceRow(row,report) {
    const before = num(row.cogs);
    const {amount,known,unit} = row.lotPricing;
    const adjustment = (row.lotCosts || []).reduce((sum,entry)=>sum +
      (entry.kind==='sale' ? 1 : -1)*entry.qty*(entry.unitRub-unit),0);
    row.cogs = amount+adjustment;
    row.hasCost = known || (row.lotCosts?.length>0 && leftToLink(row,'sale')<=0 && leftToLink(row,'return')<=0);
    report.cogs = num(report.cogs)+(row.cogs-before);
  }

  window.repriceProductionLotRow = (row,report,modelUnit) => {
    if (!row.lotPricing || !row.lotCosts?.length) return false;
    row.lotPricing = {unit:modelUnit,known:true,amount:(num(row.sQty)-num(row.rQty))*modelUnit};
    priceRow(row,report);
    return true;
  };

  function addPosting(row,report,lot,kind,date,qty,original,index) {
    const entry = {id:crypto.randomUUID(),lot:lot.batch.id,kind,date,qty,
      unitRub: original ? original.unitRub : lotUnitUsd(lot.batch)*window.getAccountingRate(reportPeriod(report))};
    if (original) entry.saleId = original.id;
    row.lotPricing ||= modelPricing(row,report,index || window.buildSkuIndex());
    (row.lotCosts ||= []).push(entry);
    priceRow(row,report);
    return entry;
  }

  function variantMatches(batch,row) {
    const scope = batch.salesScope;
    return scope?.mode!=='variant' || [row.bc,row.art].some(value=>productKey(value)===productKey(scope.code));
  }

  function scopeMatches(batch,row,date) {
    const scope = batch.salesScope;
    if (!scope || !['model','variant'].includes(scope.mode) || scope.date>date) return false;
    return variantMatches(batch,row);
  }

  window.allocateMarketplaceProductionLots = (report,rows) => {
    if (!canUseReport(report) || !window.hasProductionLots() || window.stockClosingLock(reportPeriod(report))) return 0;
    const store = window.ensureStore(), matches = matchingLots(store);
    const ledger = postings(), index = window.buildSkuIndex();
    let assigned = 0;
    for (const row of rows.slice().sort((a,b)=>(a.operationDate || '').localeCompare(b.operationDate || ''))) {
      const date = row.operationDate;
      if (!dateValid(date) || date.slice(0,7)!==reportPeriod(report) || window.stockClosingLock(date) || !qtyValid(leftToLink(row,'sale'))) continue;
      let left = leftToLink(row,'sale');
      for (const lot of matches(row)) {
        if (!left) break;
        if (!scopeMatches(lot.batch,row,date)) continue;
        const qty = Math.min(left,availability(lot.batch,date,'ru',ledger));
        if (!qtyValid(qty)) continue;
        // A sale reduces this lot's RF balance and cannot invalidate a later physical stock count.
        const entry = addPosting(row,report,lot,'sale',date,qty,null,index);
        if (!ledger.has(lot.batch.id)) ledger.set(lot.batch.id,[]);
        ledger.get(lot.batch.id).push(entry);
        left -= qty;
        assigned += qty;
      }
    }
    return assigned;
  };

  function sameVariant(sale,returned) {
    if (sale.org!==returned.org || sale.mp!==returned.mp || sale.folderArt!==returned.folderArt) return false;
    const identity = row => productKey(row.bc || row.art);
    return Boolean(identity(sale) && identity(sale)===identity(returned) &&
      window.normalizeMarketVariant(sale.color,'color')===window.normalizeMarketVariant(returned.color,'color') &&
      window.normalizeMarketVariant(sale.size,'size')===window.normalizeMarketVariant(returned.size,'size'));
  }

  function returnOptions(row,lots,ledger) {
    const byId = new Map(lots.map(lot=>[lot.batch.id,lot]));
    const options = [];
    const candidateRows = (window.db.itemSales || []).filter(candidate=>candidate.lotCosts?.length && sameVariant(candidate,row));
    for (const source of candidateRows) {
      if (row.operationRef && source.operationRef && source.operationRef!==row.operationRef) continue;
      for (const entry of source.lotCosts) {
        const lot = byId.get(entry.lot);
        if (entry.kind!=='sale' || !lot) continue;
        const reversed = (ledger.get(entry.lot) || []).filter(post=>post.saleId===entry.id).reduce((sum,post)=>sum+post.qty,0);
        if (entry.qty>reversed) options.push({lot,original:entry,remaining:entry.qty-reversed});
      }
    }
    return options.sort((a,b)=>b.original.date.localeCompare(a.original.date));
  }

  function reportRows(report) {
    return (window.db.itemSales || []).filter(row=>row.source==='marketplace-csv' && reportKey(row)===String(report.id) &&
      row.folderArt && !row.omitFromProducts && (num(row.sQty)>0 || num(row.rQty)>0));
  }

  function removeReportPosting(row,report,entry,store) {
    const lock = window.stockClosingLock(entry.date) || window.stockClosingLock(reportPeriod(report));
    if (lock) return 'Склад закрыт по '+lock+'.';
    const lot = batches(store).find(candidate=>candidate.batch.id===entry.lot);
    const ledger = postings();
    if (entry.kind==='sale' && ledger.get(entry.lot)?.some(post=>post.saleId===entry.id)) {
      return 'Сначала снимите связанные возвраты.';
    }
    if (entry.kind==='return' && lot && entry.qty>availability(lot.batch,entry.date,'ru',ledger)) {
      return 'Сначала снимите продажи, использовавшие вернувшийся остаток.';
    }
    const previous = row.lotCosts;
    row.lotCosts = previous.filter(post=>post!==entry);
    const conflict = lot && checkFutureCounts(store,lot.product,entry.date);
    if (conflict) {
      row.lotCosts = previous;
      return conflict;
    }
    priceRow(row,report);
    if (!row.lotCosts.length) {
      delete row.lotCosts;
      delete row.lotPricing;
    }
    return '';
  }

  window.openProductionReportLink = id => {
    const report = (window.db.reports || []).find(row=>String(row.id)===String(id));
    if (!canUseReport(report)) return;
    const store = window.ensureStore();
    const dialog = document.createElement('dialog');
    dialog.className = 'card report-column-dialog';
    dialog.style.margin = 'auto';
    dialog.innerHTML = `<h2>Себестоимость продаж по партиям</h2>
      <p>${esc(report.mp)} · ${esc(report.org)} · ${esc(reportPeriod(report))}</p>
      <form data-view-form><div class="form-grid" data-view-filters>
      <label>Строка отчёта<select name="line" class="select"></select></label>
      <label data-owner-action>Операция<select name="kind" class="select"><option value="sale">Списать продажу со склада РФ</option>
        <option value="return">Принять возврат на склад РФ</option></select></label>
      <label data-owner-action>Дата складской операции<input name="date" class="input" type="date" required></label>
      <label data-owner-action>Партия или исходная продажа<select name="lot" class="select" required></select></label>
      <label data-owner-action>Количество, шт.<input name="qty" class="input" type="number" step="1" min="1" required></label>
      </div><p data-lot-link-info class="section-hint"></p><p role="status"></p>
      <div class="row-actions"><button type="submit" class="btn btn-primary" data-owner-action>Записать</button>
        <button type="button" class="btn" data-owner-action data-auto-link>Автосписание по отчёту</button>
        <button type="button" class="btn" data-close>Закрыть</button></div></form>
      <div data-lot-link-history></div>`;
    const form = dialog.querySelector('form'), fields = form.elements;
    const write = form.querySelector('[type=submit]');
    const auto = form.querySelector('[data-auto-link]');
    const status = form.querySelector('[role=status]');
    const info = form.querySelector('[data-lot-link-info]');
    const history = dialog.querySelector('[data-lot-link-history]');
    const match = matchingLots(store);
    const rows = reportRows(report).filter(row=>row.lotCosts?.length || (!window.__skosReadOnly && match(row).length));
    const locked = () => window.__skosReadOnly || window.db.locked?.[reportPeriod(report)] || Boolean(window.stockClosingLock(reportPeriod(report)));
    let options = [];
    function updateRows() {
      const current = fields.line.value;
      fields.line.replaceChildren(...rows.map((row,i)=>new Option([
        row.operationDate || 'Дата без детализации',row.art || row.folderArt,row.bc,
        'Продажи '+units(row.sQty)+' · Возвраты '+units(row.rQty)
      ].filter(Boolean).join(' · '),String(i))));
      if (current && rows[Number(current)]) fields.line.value = current;
    }
    function renderHistory(row) {
      history.replaceChildren();
      if (!row?.lotCosts?.length) return;
      const labels = new Map(batches(store).map(({batch})=>[batch.id,lotLabel(batch)]));
      const heading = document.createElement('h3');
      heading.textContent = 'Привязки строки';
      history.append(heading);
      for (const entry of row.lotCosts) {
        const line = document.createElement('p');
        line.textContent = [entry.date,entry.kind==='sale'?'Продажа':'Возврат',labels.get(entry.lot) || entry.lot,
          units(entry.qty)+' шт.',fmtR(entry.unitRub)+' за шт.'].join(' · ');
        if (!locked()) {
          const undo = document.createElement('button');
          undo.type = 'button';
          undo.className = 'btn';
          undo.textContent = 'Снять привязку';
          undo.onclick = () => {
            if (locked() || window.ensureStore()!==store || !window.db.reports.includes(report)) return;
            if (!confirm('Снять привязку и отменить складское движение по этой строке?')) return;
            const error = removeReportPosting(row,report,entry,store);
            refresh();
            status.textContent = error || 'Привязка снята.';
            if (!error) window.save(true);
          };
          line.append(' ',undo);
        }
        history.append(line);
      }
    }
    function refresh() {
      const row = rows[Number(fields.line.value)];
      if (window.__skosReadOnly) {
        info.textContent = row ? 'Подтверждённые складские операции по строке.' : 'В этой версии нет привязок к партиям.';
        renderHistory(row);
        return;
      }
      const kind = fields.kind.value;
      const date = fields.date.value;
      const ledger = postings();
      const lots = row ? match(row) : [];
      options = !row ? [] : kind==='sale' ? lots.filter(lot=>variantMatches(lot.batch,row)).map(lot=>({
        lot,remaining:availability(lot.batch,date,'ru',ledger)
      })).filter(option=>option.remaining>0) : returnOptions(row,lots,ledger)
        .filter(option=>option.original.date<=date);
      const previous = fields.lot.value;
      fields.lot.replaceChildren(new Option('Выберите',''),...options.map(({lot,original,remaining},i)=>
        new Option(lotLabel(lot.batch)+(original ? ' · Продажа '+original.date+' · '+fmtR(original.unitRub) : ' · '+fmtU(lotUnitUsd(lot.batch))) +
          ' · '+units(remaining)+' шт.',String(i))));
      if (previous!=='' && options[Number(previous)]) fields.lot.value = previous;
      write.disabled = locked() || !row || leftToLink(row,kind)<=0 || !options.length;
      auto.disabled = locked() || !rows.some(item=>item.operationDate && leftToLink(item,'sale')>0);
      info.textContent = locked() ? 'Период закрыт. Доступен просмотр.' : !row ? 'В отчёте нет строк с подходящими партиями.' :
        'Осталось сопоставить '+units(Math.max(0,leftToLink(row,kind)))+' шт. ' +
        (kind==='return' ? 'Запишите возврат после фактического приёма на складе РФ.' :
          'Можно списать только остаток, который был в РФ на выбранную дату.');
      renderHistory(row);
    }
    function selectLine() {
      const row = rows[Number(fields.line.value)];
      fields.date.value = row?.operationDate || '';
      fields.kind.value = row && leftToLink(row,'sale')<=0 && num(row.rQty)>0 ? 'return' : 'sale';
      fields.lot.value = '';
      fields.qty.value = '';
      refresh();
    }
    fields.line.onchange = selectLine;
    fields.kind.onchange = fields.date.onchange = () => {fields.lot.value='';refresh();};
    fields.lot.onchange = () => {
      const row = rows[Number(fields.line.value)];
      const option = fields.lot.value==='' ? null : options[Number(fields.lot.value)];
      fields.qty.value = option ? Math.min(option.remaining,leftToLink(row,fields.kind.value)) : '';
    };
    auto.onclick = () => {
      if (locked() || window.ensureStore()!==store || !window.db.reports.includes(report)) return;
      const linked = window.allocateMarketplaceProductionLots(report,reportRows(report));
      if (linked) window.save(true);
      fields.lot.value = '';
      fields.qty.value = '';
      refresh();
      status.textContent = linked ? 'Списано по партиям '+units(linked)+' шт.' :
        'На даты продаж нет доступного остатка по партиям с автосписанием.';
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (locked() || window.ensureStore()!==store || !window.db.reports.includes(report)) return;
      const row = rows[Number(fields.line.value)], kind = fields.kind.value;
      const option = fields.lot.value==='' ? null : options[Number(fields.lot.value)];
      const qty = fields.qty.valueAsNumber, date = fields.date.value;
      if (!row || !window.db.itemSales.includes(row) || !option || !qtyValid(qty) || qty>leftToLink(row,kind) || !dateValid(date)) {
        status.textContent = 'Проверьте выбор, дату и количество.';
        return;
      }
      const lock = window.stockClosingLock(date);
      if (lock) { status.textContent = 'Склад закрыт по '+lock+'.';return; }
      const ledger = postings();
      const remaining = kind==='sale' ? (variantMatches(option.lot.batch,row) ? availability(option.lot.batch,date,'ru',ledger) : 0) :
        returnOptions(row,match(row),ledger).find(value=>value.original.id===option.original?.id && value.original.date<=date)?.remaining || 0;
      if (qty>remaining) { status.textContent = 'На эту дату доступно '+units(remaining)+' шт.';return; }
      const previous = {amount:row.cogs,known:row.hasCost,reportCost:report.cogs,pricing:row.lotPricing,entries:row.lotCosts?.slice()};
      addPosting(row,report,option.lot,kind,date,qty,option.original);
      const conflict = checkFutureCounts(store,option.lot.product,date);
      if (conflict) {
        Object.assign(row,{cogs:previous.amount,hasCost:previous.known,lotPricing:previous.pricing,lotCosts:previous.entries});
        report.cogs = previous.reportCost;
        status.textContent = conflict;
        return;
      }
      window.save(true);
      fields.lot.value = '';
      fields.qty.value = '';
      refresh();
      status.textContent = 'Связь сохранена. Себестоимость строки '+fmtR(row.cogs)+'.';
    };
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.onclose = () => {dialog.remove();window.render();};
    document.body.append(dialog);
    updateRows();
    selectLine();
    dialog.showModal();
  };

  window.renderProductionLots = store => {
    const ledger = postings();
    const known = lotProducts();
    const modelLookup = window.directoryModelLookup();
    const nameOf = product => {
      const model = modelLookup(known(product));
      return model ? window.directoryModelCaption(model) : product;
    };
    const writable = !window.__skosReadOnly;
    const catalog = batches(store).sort((a,b)=>b.batch.date.localeCompare(a.batch.date));
    const counted = new Map();
    for (const row of store.fgStocks) {
      if (row.month>(counted.get(row.product) || '')) counted.set(row.product,row.month);
    }
    const mode = batch => batch.salesScope?.mode==='model' ? 'Авто по модели' :
      batch.salesScope?.mode==='variant' ? 'Авто · '+batch.salesScope.code : 'Вручную';
    return `<div class="card-header"><h3>Партии готовой продукции</h3>
      <button type="button" class="btn" data-production-sales>Открыть отчёты МП</button></div>
      <p class="section-hint">Отгружайте из ТМ и принимайте в РФ по датам. Автосписание продаж включается для выбранной партии.</p>
      <div style="overflow-x:auto"><table><thead><tr><th>Партия / модель</th><th>Выпущено</th><th>ТМ</th><th>В пути</th><th>РФ</th>
      <th>За шт., USD</th><th>Продажи</th><th>Действия</th></tr></thead><tbody>
      ${catalog.map(({batch,product,orderIndex,batchIndex})=>{
        const state = lotState(batch,'',ledger);
        const blocked = counted.get(product) && batch.date.slice(0,7)<=counted.get(product);
        const args = orderIndex+','+batchIndex;
        const movements = events(batch,ledger).sort((a,b)=>b.date.localeCompare(a.date));
        const actions = !writable ? '' : batch.tracking ? [
          state.tm>0 ? `<button class="btn" type="button" onclick="moveProductionLot(${args},'tm')">Отправить из ТМ</button>` : '',
          state.way>0 ? `<button class="btn" type="button" onclick="moveProductionLot(${args},'way')">Принять в РФ</button>` : '',
          `<button class="btn" type="button" onclick="setProductionLotScope(${args})">Настроить списание</button>`
        ].join(' ') : blocked ? 'В месячном остатке за '+esc(counted.get(product)) :
          `${window.productionBatchRemainder(batch)>0 ?
            `<button class="btn" type="button" onclick="moveProductionLot(${args},'tm')">Отправить из ТМ</button>` : ''}
          <button class="btn" type="button" onclick="startProductionLot(${args})">Начать учёт партии</button>`;
        const history = movements.length ? `<details class="journal-details"><summary>Движения · ${movements.length}</summary>
          <ul>${movements.map(entry=>{
            const direction = entry.to==='mp' ? 'Отгрузка со склада РФ на МП' : entry.from && entry.to ? places[entry.from]+' → '+places[entry.to] :
              entry.from ? 'Продажа со склада РФ' : 'Возврат на склад РФ';
            return `<li>${esc(entry.date)} · ${esc(direction)} · ${units(entry.qty)} шт.
              ${writable && !entry.stockMoveId && entry.from && entry.to && !window.stockClosingLock(entry.date) ?
                `<button class="btn" type="button" data-undo-lot-move="${esc(entry.id)}" data-order="${orderIndex}" data-batch="${batchIndex}">Отменить</button>` : ''}</li>`;
          }).join('')}</ul></details>` : '';
        return `<tr data-journal-period="${esc(batch.date)}"><td><strong>${esc(nameOf(product))}</strong><br>${esc(lotLabel(batch))}${history}</td>
          <td>${units(batch.qty)}</td><td>${state ? units(state.tm) : blocked ? '—' : units(window.productionBatchRemainder(batch))}</td>
          <td>${state ? units(state.way) : '—'}</td><td>${state ? units(state.ru) : '—'}</td><td>${fmtU(lotUnitUsd(batch))}</td>
          <td>${batch.tracking ? esc(mode(batch)) : '—'}</td><td>${actions}</td></tr>`;
      }).join('') || '<tr><td colspan="8">Партии появятся после приёмки готовых изделий.</td></tr>'}
      </tbody></table></div>`;
  };
})();
