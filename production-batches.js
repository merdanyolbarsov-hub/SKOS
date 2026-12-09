(() => {
  'use strict';
  const {num,esc,fmtU} = window;
  const count = value => value.toLocaleString('ru-RU',{maximumFractionDigits:4});
  const inputs = production => production.issues || [];
  const epsilon = 1e-8;
  const included = (date,cutoff) => !cutoff || !date || date<=cutoff;
  const monthKey = /^\d{4}-(0[1-9]|1[0-2])$/;
  window.stockMonthEnd = month => {
    const normalized = String(month || '');
    if (!monthKey.test(normalized)) return normalized;
    return normalized + '-' + new Date(Date.UTC(Number(normalized.slice(0,4)),Number(normalized.slice(5)),0)).getUTCDate();
  };

  window.stockClosingLock = date => {
    const month = String(date || '').slice(0,7);
    const latest = [...Object.keys(window.db.locked || {}).filter(key=>window.db.locked[key]),
      ...Object.keys(window.db.erp?.stockClosures || {})].sort().at(-1);
    return latest && latest>=month ? latest : undefined;
  };

  function materialRequirements(lines) {
    const requirements = new Map();
    for (const line of lines || []) if (!line.service && line.norm>0) {
      const row = requirements.get(line.matName) || {norm:0,priceUsd:line.priceUsd};
      row.norm += num(line.norm);
      requirements.set(line.matName,row);
    }
    return requirements;
  }

  window.productionNeeds = (order,cutoff) => {
    const issued = new Map();
    for (const issue of inputs(order.production || {})) {
      if (!included(issue.date,cutoff)) continue;
      for (const line of issue.materials) {
        issued.set(line.matName,(issued.get(line.matName) || 0)+num(line.usedQty));
      }
    }
    return [...materialRequirements(order.production?.recipe)].map(([name,line])=>{
      const need = line.norm * order.qty;
      const given = issued.get(name) || 0;
      const missing = need-given;
      return {name,need,given,shortage:missing>epsilon ? missing : 0};
    });
  };

  window.productionBatchRemainder = (batch,cutoff) => {
    let remaining = batch.remainingQty ?? batch.qty;
    for (const change of batch.remainderChanges || []) if (included(change.date,cutoff)) remaining = change.qty;
    return remaining;
  };

  function inventoryAvailability(date,store) {
    const rows = new Map(window.calcStockStats(date,true).matRows.map(row=>[row.name,{...row,available:Math.max(0,row.qty)}]));
    // Dated adjustments must leave enough material for issues already posted later.
    const future = new Set();
    for (const order of store.orders) {
      if ((!order.production || order.production.legacy && !inputs(order.production).length) && order.doneDate>date) future.add(order.doneDate);
      for (const issue of order.production?.issues || []) if (issue.date>date) future.add(issue.date);
    }
    for (const defect of store.materialDefects || []) if (defect.date>date) future.add(defect.date);
    for (const at of future) {
      for (const row of window.calcStockStats(at,true).matRows) {
        const current = rows.get(row.name);
        current.available = Math.max(0,Math.min(current.available,row.qty));
      }
    }
    return rows;
  }

  window.stockMaterialAvailable = (date,name) => inventoryAvailability(date,window.ensureStore()).get(name);

  window.allocateProductionMaterials = (store,date,material = '') => {
    const fulfilled = new Map();
    if (!date || window.stockClosingLock(date)) return fulfilled;
    const pending = store.orders.slice().reverse().filter(order=>order.date<=date && order.status==='WIP' &&
      order.production?.autoAllocate && !order.production.paused).sort((a,b)=>a.date.localeCompare(b.date));
    if (!pending.length) return fulfilled;
    const rows = inventoryAvailability(date,store);
    for (const order of pending) {
      const materials = [];
      for (const need of window.productionNeeds(order)) {
        if (material && need.name!==material) continue;
        const row = rows.get(need.name);
        const usedQty = Math.min(need.shortage,row?.available || 0);
        if (usedQty<=epsilon) continue;
        materials.push({matName:need.name,usedQty,priceUsd:Math.max(0,row.avg)});
        row.available -= usedQty;
        fulfilled.set(need.name,(fulfilled.get(need.name) || 0)+usedQty);
      }
      if (materials.length) {
        const materialUsd = materials.reduce((sum,line)=>sum+line.usedQty*line.priceUsd,0);
        order.production.issues.push({date,qty:0,materials,materialUsd,auto:true});
        order.production.issues.sort((a,b)=>a.date.localeCompare(b.date));
      }
    }
    return fulfilled;
  };

  window.productionMaterialPlan = (store,lines,qty,date) => {
    const rows = inventoryAvailability(date,store);
    const earlier = store.orders.filter(order=>order.date<=date && order.status==='WIP' &&
      order.production?.autoAllocate && !order.production.paused).flatMap(order=>window.productionNeeds(order));
    for (const line of earlier) {
      const row = rows.get(line.name);
      if (row) row.available = Math.max(0,row.available-line.shortage);
    }
    return [...materialRequirements(lines)].map(([name,line])=>{
      const row = rows.get(name);
      const available = row?.available || 0;
      const need = line.norm*qty;
      const given = Math.min(need,available);
      return {name,unit:row?.unit || '',need,available,given,shortage:Math.max(0,need-given),
        left:Math.max(0,available-given),minimum:row?.minQty || 0};
    });
  };

  function materialCostForBatch(production,qty,cutoff) {
    const ready = releasesAt(production,cutoff).reduce((sum,batch)=>sum+batch.qty,0);
    const requirements = materialRequirements(production.recipe);
    const previous = new Map([...requirements].map(([name,line])=>[name,line.norm*ready]));
    const requested = new Map([...requirements].map(([name,line])=>[name,line.norm*qty]));
    let cost = 0;
    for (const issue of inputs(production)) if (included(issue.date,cutoff)) {
      for (const line of issue.materials) {
        if (!requested.has(line.matName)) continue;
        const used = Math.min(line.usedQty,previous.get(line.matName));
        previous.set(line.matName,previous.get(line.matName)-used);
        const take = Math.min(line.usedQty-used,requested.get(line.matName));
        requested.set(line.matName,requested.get(line.matName)-take);
        cost += take*line.priceUsd;
      }
    }
    return cost;
  }

  const releasesAt = (production,cutoff) => (production.releases || []).filter(row=>included(row.date,cutoff));

  window.stockMonthState = month => {
    const saved = window.db.erp?.stockClosures?.[month];
    const fact = window.db.erp?.stockMonthFacts?.[month];
    if (fact) return {...fact,openOrders:[],closedAt:saved?.closedAt};
    if (saved) return saved;
    const cutoff = window.stockMonthEnd(month);
    const stock = window.calcStockStats(cutoff);
    const openOrders = window.ensureStore().orders.filter(order=>included(order.date,cutoff) &&
      (order.status==='NEW' || order.status==='WIP' || !included(order.doneDate,cutoff))).map(order=>{
        const {issued,ready,wipUsd} = window.productionTotals(order.production || {},cutoff);
        return {date:order.date,product:order.product,qty:order.qty,issued,ready,wipUsd,
          shortages:order.production?.autoAllocate ? window.productionNeeds(order,cutoff).filter(row=>row.shortage>0) : []};
      });
    return {...stock,openOrders,rate:window.getRate(month)};
  };

  window.captureStockMonth = (month,source = 'finance') => {
    if (!monthKey.test(month)) return;
    const snapshot = window.stockMonthState(month);
    const closures = window.ensureStore().stockClosures ||= {};
    closures[month] ||= {...snapshot,source,closedAt:new Date().toISOString()};
  };
  window.reopenStockMonth = (month,source) => {
    const closures = window.db.erp?.stockClosures;
    if (closures?.[month]?.source===source) delete closures[month];
  };

  window.stockReceiptUsed = entry => window.ensureStore().orders.some(order=>
    order.production?.issues?.some(issue=>issue.auto && issue.date>=entry.date &&
      issue.materials.some(line=>line.matName===entry.matName)));

  window.toggleBomArchive = index => {
    if (window.__skosReadOnly) return;
    const card = window.ensureStore().bom[index];
    if (!card) return;
    card.arch = !card.arch;
    window.save(true);
    window.renderStkTab();
  };

  window.p4EditBom = index => {
    if (window.__skosReadOnly) return;
    const card = window.ensureStore().bom[index];
    if (!card?.items?.length) return alert('Сначала добавьте позицию в техкарту.');
    const dialog = document.createElement('dialog');
    dialog.className = 'bom-editor';
    dialog.innerHTML = `<h2>Редактировать техкарту</h2><p>${esc(card.product)}</p>
      <form>
        <label>Позиция в техкарте<select class="select" name="item">${card.items.map((item,i)=>
          `<option value="${i}">${esc(item.matName)} · норма ${count(num(item.norm))}</option>`).join('')}</select></label>
        <label>Норма на изделие<input class="input" name="norm" type="number" min="0.000001" step="any" required></label>
        <label>Цена за единицу, USD<input class="input" name="price" type="number" min="0" step="any" required></label>
        <p role="status">Выберите позицию и сохраните её изменения.</p>
        <div class="row-actions"><button type="submit" class="btn btn-primary">Сохранить позицию</button>
          <button type="button" class="btn" data-close>Закрыть</button></div>
      </form>`;
    const form = dialog.querySelector('form');
    const picker = form.querySelector('[name="item"]');
    const status = form.querySelector('[role=status]');
    function showItem() {
      const item = card.items[Number(picker.value)];
      form.elements.norm.value = num(item.norm);
      form.elements.price.value = num(item.priceUsd);
    }
    picker.onchange = () => {
      showItem();
      status.textContent = '';
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (window.__skosReadOnly || window.ensureStore().bom[index] !== card) return;
      const selected = Number(picker.value);
      const item = card.items[selected];
      const norm = Number(form.elements.norm.value), priceUsd = Number(form.elements.price.value);
      if (!item || !Number.isFinite(norm) || norm<=0 || !Number.isFinite(priceUsd) || priceUsd<0) return;
      Object.assign(item,{norm,priceUsd});
      picker.options[selected].textContent = item.matName+' · норма '+count(norm);
      window.save(true);
      window.renderStkTab();
      status.textContent = 'Позиция сохранена.';
    };
    showItem();
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  };

  window.productionTotals = (production,cutoff) => {
    const issues = inputs(production).filter(row=>included(row.date,cutoff));
    const releases = releasesAt(production,cutoff);
    const issued = production.autoAllocate
      ? window.productionNeeds({production,qty:production.targetQty},cutoff).reduce((lim,row)=>
          Math.min(lim,Math.floor((row.given+epsilon)/(row.need/production.targetQty))),production.targetQty)
      : issues.reduce((sum, row)=>sum + row.qty,0);
    const ready = releases.reduce((sum, row)=>sum + row.qty,0);
    const issuedCost = issues.reduce((sum,row)=>sum + row.materialUsd,0);
    const usedCost = releases.reduce((sum,row)=>sum + row.materialUsd,0);
    return {issued,ready,wipUsd:Math.max(0,issuedCost-usedCost),
      finishedUsd:releases.reduce((sum,row)=>sum+(row.materialUsd+row.serviceUsd)*window.productionBatchRemainder(row,cutoff)/row.qty,0)};
  };

  window.editProductionRemainder = (orderIndex,batchIndex) => {
    if (window.__skosReadOnly) return;
    const batch=window.ensureStore().orders[orderIndex]?.production?.releases[batchIndex];
    if (!batch || batch.tracking) return;
    window.editJournalRecord('Уточнить остаток партии',[
      ['date','Дата сверки',window.today(),'date'],
      ['qty','Фактический остаток на складе, шт.',window.productionBatchRemainder(batch),'number']
    ], ({date,qty})=>{
      if (window.ensureStore().orders[orderIndex]?.production?.releases[batchIndex]!==batch) return 'Откройте партию снова.';
      const locked = window.stockClosingLock(date);
      if (locked) return 'Склад закрыт по ' + locked + '.';
      if (date<batch.date || !Number.isSafeInteger(qty) || qty<0 || qty>batch.qty) return 'Проверьте дату и остаток от 0 до ' + batch.qty + '.';
      const changes = (batch.remainderChanges || []).filter(row=>row.date!==date);
      changes.push({date,qty});
      batch.remainderChanges = changes.sort((a,b)=>a.date.localeCompare(b.date));
      window.save(true);
      window.renderStkTab();
    });
  };

  function recipe(order,store) {
    if (order.production?.recipe) return order.production.recipe;
    const lines = order.lines?.length && order.qty ? order.lines.map(line=>({
      matName:line.matName,norm:num(line.usedQty)/num(order.qty),priceUsd:num(line.priceUsd)
    })) : store.bom.find(card=>card.product===order.product)?.items || [];
    return lines.map(line=>{
      const material = store.materials.find(item=>item.name===line.matName);
      const service = material ? /^услуг/i.test(material.cat || '') : /^пошив\b|^пошив\s|^пошив$/i.test(line.matName);
      return {matName:line.matName,norm:num(line.norm),priceUsd:num(line.priceUsd),service};
    }).filter(line=>line.norm>0);
  }

  const receiveLegacy = production => !production || production.legacy &&
    (production.receiveAsIssued || !production.issues?.length);

  window.startProductionOrder = index => {
    if (window.__skosReadOnly) return;
    const store = window.ensureStore(), order = store.orders[index], date = window.today();
    if (order?.status!=='NEW') return;
    if (order.date>date) return alert('Заказ можно передать в пошив начиная с даты заказа.');
    const locked = window.stockClosingLock(date);
    if (locked) return alert('Склад закрыт по ' + locked + '.');
    order.status='WIP';
    order.production.startedOn=date;
    window.allocateProductionMaterials(store,date);
    window.save(true);
    window.renderStkTab();
  };

  window.productionActions = (order,index,editable) => {
    const production = order.production;
    const totals = window.productionTotals(production || {});
    const qty = num(order.qty), ready = order.status==='DONE' ? qty : totals.ready;
    const left = Math.max(0,qty-ready);
    const status = order.status==='DONE' ? 'Завершён' : order.status==='NEW' ? 'Создан' : production?.paused ? 'На паузе' : 'В пошиве';
    const active = order.status==='WIP' && !production?.paused;
    const shortages = active && production?.autoAllocate ? window.productionNeeds(order).filter(row=>row.shortage>0) : [];
    const legacy = !production || production.legacy && !production.issues?.length;
    const primary = window.__skosReadOnly ? '' : order.status==='NEW'
      ? `<button class="btn btn-primary" type="button" onclick="startProductionOrder(${index})">▶ Отдать в пошив</button>`
      : active ? `<button class="btn btn-success" type="button" onclick="openProductionBatch(${index},'release')"
        ${totals.ready<totals.issued || receiveLegacy(production) ? '' : 'disabled title="Нет изделий с выданным сырьём для приёмки"'}>✓ Принять партию</button>` : '';
    const secondary = window.__skosReadOnly || order.status==='DONE' ? '' : [
      order.status==='WIP' && `<button class="btn" type="button" onclick="toggleProductionPause(${index})">${production?.paused?'Продолжить':'Пауза'}</button>`,
      editable && `<button class="btn" type="button" onclick="p4EditOrder(${index})">Редактировать</button>`,
      editable && `<button class="btn btn-danger" type="button" onclick="p4DelRow('orders',${index})">Удалить</button>`,
      active && legacy && editable && `<label>Дата завершения<input type="date" class="input" id="stock-done-date-${index}" value="${esc(window.today())}"></label>
        <button class="btn" type="button" onclick="p4OrderDone(${index})">Завершить целиком</button>`,
      active && production && !production.legacy && !production.autoAllocate &&
        totals.issued < order.qty && `<button class="btn" type="button" onclick="enableProductionAllocation(${index})">Включить автовыдачу</button>`,
      active && !production?.autoAllocate && !production?.receiveAsIssued && totals.issued < qty && `<button class="btn" type="button" onclick="openProductionBatch(${index},'issue')">Выдать сырьё в пошив</button>`
    ].filter(Boolean).join(' ');
    return `<div class="production-order-progress"><div><strong>${status}</strong>${production?.paused && production.pauseReason ? ' · '+esc(production.pauseReason) : ''}</div>
      <label>Принято: ${count(ready)} / ${count(qty)} шт. (осталось ${count(left)} шт.)
      <progress max="${Math.max(1,qty)}" value="${ready}"></progress></label></div>
      ${primary || secondary ? `<div class="production-order-actions">${primary}${secondary ? `<details><summary aria-label="Действия по заказу">•••</summary><div>${secondary}</div></details>` : ''}</div>` : ''}
      ${shortages.length ? `<details class="journal-details"><summary>Ждём материалы · ${shortages.length}</summary>
      <ul>${shortages.map(row=>`<li>${esc(row.name)} · не хватает ${count(row.shortage)} из ${count(row.need)}</li>`).join('')}</ul>
      ${window.__skosReadOnly ? '' : '<button type="button" class="btn" onclick="p4StkSub(\'inc\')">Внести приход</button>'}</details>`:''}
      ${production?.releases?.length ? `<details class="journal-details"><summary>Принятые партии · ${production.releases.length}</summary>
        <ul>${production.releases.map(batch=>`<li>${esc(batch.date)} · ${count(batch.qty)} шт.</li>`).join('')}</ul></details>`:''}`;
  };

  window.enableProductionAllocation = index => {
    if (window.__skosReadOnly) return;
    const store = window.ensureStore(), order = store.orders[index], date = window.today();
    if (!order?.production || order.production.legacy || order.production.autoAllocate ||
        order.status!=='WIP' || order.production.paused) return;
    const locked = window.stockClosingLock(date);
    if (locked) return alert('Склад закрыт по ' + locked + '.');
    const lines = recipe(order,store);
    if (!lines.length || !order.qty) return;
    Object.assign(order.production,{recipe:lines,autoAllocate:true,targetQty:order.qty});
    window.allocateProductionMaterials(store,date);
    window.save(true);
    window.renderStkTab();
  };

  window.toggleProductionPause = index => {
    if (window.__skosReadOnly) return;
    const store = window.ensureStore(), order = store.orders[index];
    if (order?.status !== 'WIP') return;
    if (order.production?.paused) {
      if (order.production.autoAllocate) {
        const locked = window.stockClosingLock(window.today());
        if (locked) return alert('Склад закрыт по ' + locked + '.');
      }
      order.production.paused=false;
      if (order.production.autoAllocate) window.allocateProductionMaterials(store,window.today());
    } else {
      const reason = prompt('Причина паузы (необязательно):','');
      if (reason === null) return;
      if (!order.production) order.production={issues:[],releases:[],legacy:true};
      order.production.paused=true;
      order.production.pauseReason=reason.trim();
    }
    window.save(true);
    window.renderStkTab();
  };

  window.openProductionBatch = (index,operation) => {
    if (window.__skosReadOnly) return;
    const store=window.ensureStore();
    const order=store.orders[index];
    if (order?.status !== 'WIP' || order.production?.paused) return;
    const isIssue=operation==='issue';
    const production=order.production || {issues:[],releases:[],legacy:true};
    if (isIssue && (production.autoAllocate || production.receiveAsIssued)) return;
    const acceptLegacy = !isIssue && receiveLegacy(production);
    const lines=recipe(order,store);
    if (!lines.length) return alert('Сначала заполните состав модели во вкладке «Себестоимость».');
    const capacity = at => isIssue ? num(order.qty)-at.issued :
      acceptLegacy ? num(order.qty)-at.ready : at.issued-at.ready;
    const max=capacity(window.productionTotals(production));
    if (!Number.isSafeInteger(max) || max<=0) return;
    const latestOperation = () => [order.date,production.startedOn,production.autoAllocate ? null : production.issues.at(-1)?.date,
      production.releases.at(-1)?.date].filter(Boolean).sort().at(-1);
    const lastDate=latestOperation();
    const materialRows = new Map(window.calcStockStats().matRows.map(row=>[row.name,row]));
    const amounts=new Map();
    for (const line of lines.filter(item=>!item.service)) {
      const entry=amounts.get(line.matName) || {norm:0,priceUsd:line.priceUsd};
      entry.norm+=line.norm;
      amounts.set(line.matName,entry);
    }
    const serviceUsd=lines.filter(item=>item.service).reduce((sum,item)=>sum+item.norm*item.priceUsd,0);
    const dialog=document.createElement('dialog');
    dialog.className='card report-column-dialog production-batch-dialog';
    dialog.style.width=isIssue?'min(94vw,650px)':'min(94vw,420px)';
    const action=isIssue?'Выдать в пошив':'Принять партию';
    dialog.innerHTML=`<h2>${action}</h2><p style="margin:8px 0">${esc(order.product)} · максимум ${count(max)} шт.</p>
      <form style="display:grid;gap:10px">
      <label>Дата операции<input type="date" class="input" name="date" min="${esc(lastDate || '')}" value="${esc([lastDate,window.today()].filter(Boolean).sort().at(-1))}" required></label>
      <label>Количество изделий<input type="number" class="input" name="qty" min="1" max="${max}" step="1" required></label>
      ${isIssue ? '' : '<div class="row-actions"><button type="button" class="btn" data-all-ready>Весь доступный остаток</button></div>'}
      <div data-batch-preview></div><p role="status"></p>
      <div><button type="submit" class="btn btn-primary">${action}</button> <button type="button" class="btn" data-close>Отмена</button></div>
      </form>`;
    const form=dialog.querySelector('form');
    const preview=dialog.querySelector('[data-batch-preview]');
    const setPreview=()=>{
      const qty=Number(form.elements.qty.value);
      if (!Number.isSafeInteger(qty) || qty<1 || qty>max) {preview.textContent='Укажите количество для расчёта.';return;}
      if (isIssue) {
        preview.innerHTML=[...amounts].map(([name,item])=>{
          const material=materialRows.get(name);
          const need=item.norm*qty;
          return `<p>${esc(name)} · нужно ${count(need)} ${esc(material?.unit || '')} · на руках ${count(material?.qty || 0)}
            ${need>(material?.qty || 0)+1e-8?` · <strong class="text-red">Не хватает ${count(need-(material?.qty || 0))}</strong>`:''}</p>`;
        }).join('') || '<p>В составе модели есть только услуги.</p>';
      } else {
        const date=form.elements.date.value;
        const at=window.productionTotals(production,date);
        const limit=capacity(at);
        if (qty>limit) {preview.textContent='На эту дату обеспечено сырьём для партии: '+count(limit)+' шт.';return;}
        const materialsUsd = acceptLegacy ? [...amounts].reduce((sum,[name,item])=>sum+item.norm*qty*(materialRows.get(name)?.avg || 0),0) :
          production.autoAllocate ? materialCostForBatch(production,qty,date) : at.wipUsd*qty/limit;
        const cost=materialsUsd+serviceUsd*qty;
        preview.textContent='После приёмки готово '+count(at.ready+qty)+' из '+count(order.qty)+' шт. · Осталось '+count(order.qty-at.ready-qty)+
          ' шт. · Стоимость партии '+fmtU(cost)+' · Склад ТМ.';
      }
    };
    form.elements.qty.oninput=setPreview;
    form.elements.date.onchange=setPreview;
    const all = dialog.querySelector('[data-all-ready]');
    if (all) all.onclick = () => {
      const at = window.productionTotals(production,form.elements.date.value);
      form.elements.qty.value = capacity(at)>0 ? capacity(at) : '';
      setPreview();
    };
    setPreview();
    dialog.querySelector('[data-close]').onclick=()=>dialog.close();
    dialog.onclose=()=>dialog.remove();
    form.onsubmit=event=>{
      event.preventDefault();
      if (window.__skosReadOnly || !dialog.open || store.orders[index]!==order || order.status!=='WIP' ||
          order.production?.paused || (order.production && order.production!==production)) return;
      const qty=Number(form.elements.qty.value), date=form.elements.date.value;
      const current=window.productionTotals(production,date);
      const limit=capacity(current);
      const latestDate=latestOperation();
      const status=dialog.querySelector('[role=status]');
      if (!Number.isSafeInteger(qty) || qty<1 || !date || (latestDate && date<latestDate)) return;
      const locked = window.stockClosingLock(date);
      if (locked) {status.textContent='Склад закрыт по '+locked+'.';return;}
      if (qty>limit) {status.textContent='На эту дату можно принять '+count(limit)+' шт.';return;}
      let issuedUsd=0;
      if (isIssue || acceptLegacy) {
        const actualRows=inventoryAvailability(date,store);
        const materials=[];
        for (const [name,item] of amounts) {
          const source=actualRows.get(name);
          const usedQty=item.norm*qty;
          if (!source || usedQty>source.available+epsilon) {status.textContent='Недостаточно материала: '+name;return;}
          materials.push({matName:name,usedQty,priceUsd:source.avg});
        }
        if (production.legacy && !production.issues.length &&
            store.fgStocks.some(row=>row.product===order.product) &&
            !confirm('По этой модели уже есть ручные остатки. Подтвердите, что выпускаемая партия не включена в них.')) return;
        issuedUsd=materials.reduce((sum,row)=>sum+row.usedQty*row.priceUsd,0);
        production.issues.push({date,qty,materials,materialUsd:issuedUsd});
        if (acceptLegacy) production.receiveAsIssued=true;
      }
      if (!isIssue) {
        const materialUsd=acceptLegacy ? issuedUsd : production.autoAllocate ? materialCostForBatch(production,qty,date) : current.wipUsd*qty/limit;
        const stockVersion=window.finishedStockMoveVersion(store)+1;
        production.releases.push({id:crypto.randomUUID(),date,qty,materialUsd,serviceUsd:serviceUsd*qty,stockVersion});
        store.finishedStockVersion=stockVersion;
        if (current.ready+qty===num(order.qty)) {
          order.status='DONE';
          order.doneDate=date;
        }
      }
      production.recipe=lines;
      order.production=production;
      dialog.close();
      window.save(true);
      window.renderStkTab();
    };
    document.body.append(dialog);
    dialog.showModal();
  };
})();
