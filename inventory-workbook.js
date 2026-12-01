(() => {
  'use strict';
  const renderExisting = window.renderStkTab;
  const esc = window.esc;
  const num = window.num;
  const money = window.fmtU;
  const tabs = [
    ['sum','Свод'], ['mat','Материалы и остатки'], ['inc','Приход материалов'],
    ['ord','Заказы в пошив'], ['mov','Списание / НЗП'],
    ['fg','Готовый товар и брак'], ['rawdef','Брак материалов'], ['cost','Себестоимость']
  ];
  let month = window.loadViewFilter('stockMonth',''), year = window.loadViewFilter('stockYear',''), edited = '';
  let costModel = window.loadViewFilter('stockCostModel','');

  const names = values => [...new Set(values.map(value=>String(value || '').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b, 'ru'));
  const period = date => String(date || '').slice(0,7);
  const table = (heads,rows) => `<div style="overflow-x:auto"><table><thead><tr>${heads.map(head=>`<th>${esc(head)}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${heads.length}">Нет записей.</td></tr>`}</tbody></table></div>`;
  const cells = values => '<tr>' + values.map(value=>'<td>'+esc(value)+'</td>').join('') + '</tr>';
  const monthField = () => `<label>Месяц <input class="input" type="month" data-stock-month value="${esc(month)}" style="width:auto"></label> <button type="button" class="btn" data-all-months>Все месяцы</button>`;

  function materialChoices(date, includeServices = false) {
    const keys = includeServices ? ['materials','stockInputs'] : ['materials'];
    return [...new Map(keys.flatMap(key=>window.directoryRows(key,date)).filter(row=>!row.arch)
      .map(row=>[row.name,row])).values()].sort((a,b)=>a.dirLabel.localeCompare(b.dirLabel,'ru'));
  }

  function isService(store, name) {
    const material = store.materials.find(row => row.name === name);
    return /^(услуг|пошив)/i.test(material?.cat || '') || /^пошив(?:\s|$)/i.test(name);
  }

  function costRows(store) {
    const journal = store.inventoryCosts || [];
    if (store.inventoryCostsIncludeLegacy) return journal;
    const legacy = new Map();
    for (const [cardIndex, card] of store.bom.entries()) {
      if (card.arch || !card.product) continue;
      for (const [lineIndex, item] of (card.items || []).entries()) {
        const qty = num(item.norm);
        if (!item.matName || qty <= 0) continue;
        const key = JSON.stringify([card.product, item.matName]);
        const row = legacy.get(key) || {
          id: `legacy-cost-${cardIndex}-${lineIndex}`, date: '', product: card.product, material: item.matName,
          qty: 0, total: 0, note: '', service: isService(store, item.matName)
        };
        row.qty += qty;
        row.total += qty * num(item.priceUsd);
        legacy.set(key, row);
      }
    }
    return [...journal, ...[...legacy.values()].map(({total, ...row}) => ({...row, price: total / row.qty}))];
  }

  function effectiveCosts(rows, cutoff, product = '') {
    const active = new Map();
    for (const row of rows) {
      if ((product && row.product !== product) || !row.product || !row.material ||
          (row.date && row.date > cutoff) || !(num(row.qty) > 0) || num(row.price) < 0) continue;
      const key = JSON.stringify([row.product, row.material]);
      const previous = active.get(key);
      if (!previous || (row.date || '') > (previous.date || '')) active.set(key, row);
    }
    return [...active.values()];
  }

  window.inventoryCostRecipe = (store, product, date) => {
    if (!product) return [];
    return effectiveCosts(costRows(store), date, product).map(row => ({
      matName: row.material, norm: num(row.qty), priceUsd: num(row.price),
      service: row.service ?? isService(store, row.material)
    }));
  };

  function editableCostRows(store) {
    if (!store.inventoryCostsIncludeLegacy) {
      store.inventoryCosts = costRows(store);
      store.inventoryCostsIncludeLegacy = true;
    }
    return store.inventoryCosts ||= [];
  }

  function renderMovements(store) {
    const rows = store.orders.flatMap(order => {
      if (order.production && (!order.production.legacy || order.production.issues.length)) {
        return order.production.issues.flatMap(issue=>issue.materials.map(line=>({
          date:issue.date,product:order.product,material:line.matName,qty:num(line.usedQty),
          price:num(line.priceUsd),status:'Выдано в пошив',note:order.comment
        })));
      }
      return (order.lines || []).map(line=>({
        date:order.date, completed:order.doneDate, product:order.product, material:line.matName,
        qty:num(line.usedQty), price:num(line.priceUsd), status:order.status==='DONE'?'Списано':'В работе', note:order.comment
      }));
    }).filter(row=>!month || period(row.date)===month || period(row.completed)===month)
      .sort((a,b)=>String(b.date || '').localeCompare(String(a.date || '')))
      .map(row=>cells([period(row.date),row.date,quantity(row.qty),money(row.price),money(row.qty*row.price),
        row.material,row.product,row.note || '',row.completed || '—',row.status]));
    return `<p style="margin:8px 0">Здесь видна выдача сырья по партиям и списание по завершённым заказам старого формата.</p>
      <div style="margin:10px 0">${monthField()}</div>${table(['Месяц','Дата','Количество','Цена USD','Итого USD',
        'Материал','Товар','Комментарий','Дата изготовления','Статус'],rows)}`;
  }

  const quantity = value => num(value).toLocaleString('ru-RU',{maximumFractionDigits:6});
  function renderBalances() {
    const writable = !window.__skosReadOnly;
    const rows = window.calcStockStats().matRows;
    return table(['Материал','Категория','Ед.','Начальный','Приход','Списано по заказам','Брак','В пошиве','На руках','Сумма USD',
      ...(writable ? ['Действия'] : [])], rows.map(row => {
      const content = cells([row.name, row.cat, row.unit,
        ...[row.initialQty, row.receivedQty, row.orderQty, row.defectQty, row.plannedQty, row.qty].map(quantity), money(row.usd)]);
      return writable ? content.replace('</tr>', `<td><div class="row-actions">
        <button type="button" class="btn" onclick="p4EditMat(${row.idx})">Редактировать</button>
        <button type="button" class="btn btn-danger" onclick="p4DelRow('materials',${row.idx})">Удалить</button></div></td></tr>`) : content;
    }));
  }

  function renderMaterialDefects(store) {
    const writable = !window.__skosReadOnly;
    const options = window.getDictOptions(materialChoices(window.today()));
    return `<h3 style="margin:16px 0 8px">Списание брака сырья и фурнитуры</h3>
      <p>Вносите здесь материал, снятый со складского остатка. Брак готового изделия учитывается во вкладке «Готовый товар и брак».</p>
      ${writable?`<form class="form-grid" data-material-defect style="margin:10px 0">
        <label>Дата<input class="input" name="date" type="date" value="${esc(window.today())}" required></label>
        <label>Материал<select class="select" name="material" required><option value="">Выберите</option>${options}</select></label>
        <label>Количество<input class="input" name="qty" type="number" min="0.000001" step="any" required></label>
        <label>Причина<input class="input" name="reason" required></label>
        <button type="submit" class="btn btn-danger">Списать брак</button></form>`:''}
      ${table(['Дата','Материал','Списано','Причина',...(writable?['Действия']:[])],(store.materialDefects || []).map(row=>{
        const content = cells([row.date,row.material,quantity(row.qty),row.reason]);
        return writable?content.replace('</tr>',`<td><button type="button" class="btn" data-remove-material-defect="${esc(row.id)}">Отменить списание</button></td></tr>`):content;
      }))}`;
  }

  function costForm(store, current) {
    const date = current?.date || window.today();
    const materialOptions = materialChoices(date,true);
    if (current?.material && !materialOptions.some(row=>row.name===current.material)) materialOptions.push({name:current.material});
    const modelOptions = window.getModelsOptions(current?.product || '',date);
    const service = current && (current.service ?? isService(store, current.material));
    return `<form class="form-grid" id="stock-cost-form" style="margin:12px 0">
      <label>Дата<input name="date" type="date" class="input" ${current?.date === '' ? '' : 'required'} value="${esc(current?.date ?? window.today())}"></label>
      <label>Материал / услуга<select name="material" class="select" required><option value="">Выберите</option>
        ${window.getDictOptions(materialOptions,current?.material)}</select></label>
      <div>${window.withPlusBtn('Модель', 'models', 'Модель', 'stock-cost-product')}
        <select id="stock-cost-product" name="product" class="select" required>${modelOptions}</select></div>
      <label>Вид<select name="kind" class="select"><option value="material">Материал</option>
        <option value="service"${service?' selected':''}>Услуга</option></select></label>
      <label>Норма на 1 изделие<input name="qty" type="number" min="0.000001" step="any" class="input" required value="${esc(current?.qty ?? '')}"></label>
      <label>Цена за ед., USD<input name="price" type="number" min="0" step="any" class="input" required value="${esc(current?.price ?? '')}"></label>
      <label>Комментарий<input name="note" class="input" value="${esc(current?.note || '')}"></label>
      <button class="btn btn-primary" type="submit">${current?'Сохранить':'Добавить строку'}</button>
      ${current?'<button class="btn" type="button" data-cancel-cost>Отмена</button>':''}</form>`;
  }

  function renderCosts(store) {
    const list = costRows(store);
    const selected = list.find(row=>row.id===edited);
    const modelOptions = window.directoryModelOptions(month,costModel);
    if (costModel && !window.directoryModels(month).some(row=>!row.arch&&row.name===costModel) &&
      !window.directoryRows('models',month).some(row=>!row.arch&&row.name===costModel)) costModel = '';
    const rows = list.filter(row=>(!costModel || row.product===costModel) && (!month || period(row.date)===month)).sort((a,b)=>String(b.date || '').localeCompare(String(a.date || '')));
    const groups = new Map();
    const cutoff = month ? month + '-31' : window.today();
    for (const row of effectiveCosts(list, cutoff, costModel)) {
      groups.set(row.product, (groups.get(row.product) || 0) + num(row.qty) * num(row.price));
    }
    const writable = !window.__skosReadOnly;
    return `<p style="margin:8px 0">Здесь задаётся состав модели на одно изделие. Новый заказ берёт последнюю норму и цену каждого материала или услуги на дату заказа. Для изменения нормы или цены добавьте строку с новой датой либо исправьте существующую.</p>
      <div class="row-actions" style="margin:10px 0">${monthField()}
        <label>Модель <select class="select" data-stock-cost-model>
          <option value="">Все модели</option>${modelOptions}
        </select></label></div>
      ${writable?costForm(store, selected):''}
      ${table(['Месяц','Дата','Норма','Цена USD','Итого USD','Материал / услуга','Товар','Комментарий',
          ...(writable?['Действия']:[])],rows.map(row=>{
        const output = cells([period(row.date),row.date || 'Начальный состав',row.qty,money(row.price),money(num(row.qty)*num(row.price)),row.material + ((row.service ?? isService(store, row.material)) ? ' · услуга' : ''),row.product,row.note]);
        return writable?output.replace('</tr>',`<td><button type="button" class="btn" data-edit-stock-cost="${esc(row.id)}">Редактировать</button>
          <button type="button" class="btn btn-danger" data-delete-stock-cost="${esc(row.id)}">Удалить</button></td></tr>`):output;
      }))}
      ${costModel ? `<h3>Действующий состав на ${esc(month || cutoff)}</h3>
        ${table(['Материал / услуга','Норма','Цена USD','Итого USD'],effectiveCosts(list,cutoff,costModel).map(row=>
          cells([row.material,row.qty,money(row.price),money(num(row.qty)*num(row.price))]))) }` : ''}
      <h3 style="margin:16px 0 8px">Себестоимость на 1 изделие по моделям</h3>${table(['Товар','Итого USD'],[...groups].map(([name,total])=>cells([name,money(total)]))) }`;
  }

  function finishedBatches(store) {
    return store.orders.flatMap((order,orderIndex)=>(order.production?.releases || []).map((batch,batchIndex)=>({...batch,product:order.product,orderIndex,batchIndex})));
  }

  function renderFinishedBatches(store) {
    const batches=finishedBatches(store).sort((a,b)=>b.date.localeCompare(a.date));
    const editable=!window.__skosReadOnly;
    return `<h3 style="margin:16px 0 8px">Готовая продукция из пошива</h3>
      <p class="section-hint">Уточняйте остатки отдельных партий, пока по модели нет более позднего месячного остатка.</p>
      ${table(['Дата выпуска','Модель','Выпущено, шт.','Остаток, шт.','Склад выпуска','Себестоимость за шт., USD','Стоимость остатка, USD',...(editable?['Действия']:[])],batches.map(batch=>{
        const cost=(batch.materialUsd+batch.serviceUsd)/batch.qty;
        const left=batch.remainingQty ?? batch.qty;
        const row=cells([batch.date,batch.product,quantity(batch.qty),quantity(left),'ТМ',money(cost),money(cost*left)]);
        return editable?row.replace('</tr>',`<td><button class="btn" type="button" onclick="editProductionRemainder(${batch.orderIndex},${batch.batchIndex})">Уточнить остаток</button></td></tr>`):row;
      }))}`;
  }

  function renderMonthly(store) {
    if (!year) year = window.today().slice(0,4);
    const months = Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0'));
    const rows = [
      ['Приход материалов',store.matIn,entry=>entry.date,entry=>num(entry.totalUsd) || num(entry.qty)*num(entry.priceUsd)],
      ['Передано в пошив',store.orders.flatMap(order=>order.production && (!order.production.legacy || order.production.issues.length)
        ? order.production.issues : [{date:order.date,materialUsd:order.totalUsd}]),entry=>entry.date,entry=>num(entry.materialUsd)],
      ['Завершённые заказы (по техкарте)',store.orders.filter(entry=>entry.status==='DONE' && !entry.production?.releases.length),entry=>entry.doneDate,entry=>num(entry.totalUsd)],
      ['Выпуск по партиям',finishedBatches(store),entry=>entry.date,entry=>entry.materialUsd+entry.serviceUsd],
      ['Готовые товары (внесённые остатки)',store.fgStocks,entry=>entry.month,entry=>num(entry.lockedUsd) || (num(entry.ruQty)+num(entry.tmQty)+num(entry.wayQty))*num(entry.unitUsd)],
      ['Брак',store.defects,entry=>entry.date,entry=>num(entry.qty)*num(entry.unitUsd)]
    ].map(([label,list,date,amount])=>{
      const sums=new Map();
      for (const entry of list) {const key=period(date(entry));sums.set(key,(sums.get(key)||0)+amount(entry));}
      return cells([label,...months.map(key=>money(sums.get(key)||0))]);
    });
    return `<div class="card" style="margin-top:12px"><div class="card-header"><div class="card-title">Движение по месяцам, USD</div>
      <label>Год <input type="number" class="input" data-stock-year min="2000" max="2100" value="${esc(year)}" style="width:100px"></label></div>
      ${table(['Операция',...months.map(key=>key.slice(5))],rows)}</div>`;
  }

  window.renderStkTab = function () {
    const target = document.getElementById('tab-stk');
    if (!target) return;
    const store = window.ensureStore(), sub = store.stkSub || 'sum';
    if (['mov','cost','rawdef'].includes(sub)) {
      target.innerHTML = `<div class="card"><div class="card-header"><div class="card-title">🏭 Запасы, Брак и Фурнитура</div></div>
        <div data-stock-tabs style="display:flex;flex-wrap:wrap;gap:6px"></div>${sub==='mov'?renderMovements(store):sub==='cost'?renderCosts(store):renderMaterialDefects(store)}</div>`;
    } else {
      renderExisting.apply(this,arguments);
      target.querySelector('.card-header + div')?.setAttribute('data-stock-tabs','');
      if (sub==='fg') {
        target.querySelector('#sf-m')?.closest('.form-grid')?.insertAdjacentHTML('beforebegin',
          '<h3>Фактический остаток на конец месяца</h3><p class="section-hint">Распределите изделия по трём местам: склад РФ, склад ТМ и в пути в РФ. После приёмки перенесите количество из «В пути» на склад РФ. Последний остаток по модели учитывается в балансе вместе с партиями, выпущенными позже.</p>');
        target.firstElementChild?.insertAdjacentHTML('beforeend', renderFinishedBatches(store));
        for (const [modelId, dateId, priceId] of [['sf-p', 'sf-m', 'sf-u'], ['sd-p', 'sd-d', 'sd-u']]) {
          const model = target.querySelector('#' + modelId);
          const date = target.querySelector('#' + dateId);
          const price = target.querySelector('#' + priceId);
          if (!model || !date || !price) continue;
          let suggested = price.value;
          const fillPrice = () => {
            if (price.value !== suggested && price.value !== '') return;
            const cutoff = date.value.length === 7 ? date.value + '-31' : date.value || window.today();
            const snapshot = modelId === 'sf-p' ? store.fgStocks.filter(row=>row.product === model.value && row.month <= date.value)
              .sort((a,b)=>b.month.localeCompare(a.month))[0] : null;
            const recipe = window.inventoryCostRecipe(store, model.value, cutoff);
            suggested = recipe.length ? String(Math.round(recipe.reduce((sum, line) => sum + line.norm * line.priceUsd, 0) * 100) / 100) : String(snapshot?.unitUsd || 0);
            price.value = suggested;
          };
          model.addEventListener('change', fillPrice);
          date.addEventListener('change', fillPrice);
        }
      }
      if (sub==='sum') target.insertAdjacentHTML('beforeend',renderMonthly(store));
      if (sub === 'mat') target.firstElementChild?.insertAdjacentHTML('beforeend',renderBalances());
    }

    const orderModel = target.querySelector('#so-p');
    if (sub === 'ord' && orderModel) {
      const date = target.querySelector('#so-d');
      const qty = target.querySelector('#so-q');
      const preview = document.createElement('p');
      preview.setAttribute('role', 'status');
      orderModel.closest('.form-grid').after(preview);
      const updatePreview = () => {
        const recipe = window.inventoryCostRecipe(store, orderModel.value, date.value || window.today());
        const unitCost = recipe.reduce((sum, item) => sum + item.norm * item.priceUsd, 0);
        preview.textContent = !orderModel.value ? '' : !recipe.length
          ? 'Добавьте состав модели во вкладке «Себестоимость».'
          : 'Плановая себестоимость: ' + money(unitCost) + ' за изделие' +
            (num(qty.value) > 0 ? ' · ' + money(unitCost * num(qty.value)) + ' за заказ' : '') + '.';
      };
      orderModel.addEventListener('change', updatePreview);
      date.addEventListener('change', updatePreview);
      qty.addEventListener('input', updatePreview);
    }
    const navigation = target.querySelector('[data-stock-tabs]');
    if (!navigation) return;
    navigation.innerHTML = tabs.map(([id,label])=>`<button type="button" class="btn ${id===sub?'btn-primary':''}" data-inventory-tab="${id}">${esc(label)}</button>`).join('');
    for (const button of navigation.querySelectorAll('button')) button.onclick=()=>{
      edited='';
      window.p4StkSub(button.dataset.inventoryTab);
    };
    const dateFilter=target.querySelector('[data-stock-month]');
    if (dateFilter) {
      dateFilter.onchange=()=>{month=dateFilter.value;window.saveViewFilter('stockMonth',month);window.renderStkTab();};
      target.querySelector('[data-all-months]').onclick=()=>{month='';window.saveViewFilter('stockMonth',month);window.renderStkTab();};
    }
    const modelFilter = target.querySelector('[data-stock-cost-model]');
    if (modelFilter) modelFilter.onchange = () => {
      costModel = modelFilter.value;
      window.saveViewFilter('stockCostModel', costModel);
      window.renderStkTab();
    };
    const yearFilter=target.querySelector('[data-stock-year]');
    if (yearFilter) yearFilter.onchange=()=>{if(yearFilter.checkValidity()){year=yearFilter.value;window.saveViewFilter('stockYear',year);window.renderStkTab();}};

    const newMaterial=target.querySelector('#sm-nm');
    if (newMaterial) {
      const suggestions=document.createElement('datalist');
      suggestions.id='stock-material-suggestions';
      const registered = new Set(store.materials.map(row=>row.name.toLocaleLowerCase('ru')));
      suggestions.append(...materialChoices(window.today(),true).filter(row=>!registered.has(row.name.toLocaleLowerCase('ru')))
        .map(row=>new Option(row.dirLabel,row.name)));
      newMaterial.after(suggestions);
      newMaterial.setAttribute('list',suggestions.id);
    }
    const defectForm = target.querySelector('[data-material-defect]');
    if (defectForm) defectForm.elements.date.onchange = () => {
      const select = defectForm.elements.material;
      select.innerHTML = '<option value="">Выберите</option>' +
        window.getDictOptions(materialChoices(defectForm.elements.date.value),select.value);
    };
    if (defectForm) defectForm.onsubmit = event => {
      event.preventDefault();
      if (window.__skosReadOnly) return;
      const {date, material, qty: inputQty, reason} = Object.fromEntries(new FormData(defectForm));
      const qty = Number(inputQty);
      const row = window.calcStockStats().matRows.find(item => item.name === material);
      if (!date || !reason.trim() || !row || !Number.isFinite(qty) || qty <= 0) return;
      if (qty > row.qty + 1e-8) return alert('На складе недостаточно материала для списания.');
      store.materialDefects ||= [];
      store.materialDefects.unshift({id:crypto.randomUUID(),date,material,qty,reason:reason.trim()});
      window.save(true);
      window.renderStkTab();
    };
    for (const button of target.querySelectorAll('[data-remove-material-defect]')) button.onclick = () => {
      if (window.__skosReadOnly || !confirm('Отменить списание и вернуть количество в остаток?')) return;
      store.materialDefects = store.materialDefects.filter(row => row.id !== button.dataset.removeMaterialDefect);
      window.save(true);
      window.renderStkTab();
    };
    const form=target.querySelector('#stock-cost-form');
    if (!form || window.__skosReadOnly) return;
    form.elements.date.onchange = () => {
      const date = form.elements.date.value;
      const {product,material} = form.elements;
      product.innerHTML = window.getModelsOptions(product.value,date);
      material.innerHTML = '<option value="">Выберите</option>' + window.getDictOptions(materialChoices(date,true),material.value);
    };
    const save=()=>{edited='';window.save(true);window.renderStkTab();};
    form.elements.material.onchange = () => {
      form.elements.kind.value = isService(store, form.elements.material.value) ? 'service' : 'material';
    };
    form.onsubmit=event=>{
      event.preventDefault();
      if (window.__skosReadOnly) return;
      const values=Object.fromEntries(new FormData(form));
      const old = costRows(store).find(item => item.id === edited);
      const row={id:edited || crypto.randomUUID(),date:values.date || old?.date,product:values.product,material:values.material,
        service:values.kind==='service',
        qty:Number(values.qty),price:Number(values.price),note:values.note.trim()};
      if ((!row.date && old?.date !== '') || !row.product || !row.material || !Number.isFinite(row.qty) || row.qty<=0 ||
        !Number.isFinite(row.price) || row.price<0) return;
      const data = editableCostRows(store);
      const index = data.findIndex(item => item.id === row.id);
      if (index >= 0) data.splice(index, 1);
      data.unshift(row);
      save();
    };
    target.querySelector('[data-cancel-cost]')?.addEventListener('click',()=>{edited='';window.renderStkTab();});
    for (const button of target.querySelectorAll('[data-edit-stock-cost]')) button.onclick=()=>{
      if (window.__skosReadOnly) return;
      edited=button.dataset.editStockCost;window.renderStkTab();
      target.querySelector('#stock-cost-form [name=date]')?.focus();
    };
    for (const button of target.querySelectorAll('[data-delete-stock-cost]')) button.onclick=()=>{
      if (window.__skosReadOnly || !confirm('Удалить строку? Если есть предыдущая норма, она снова будет применяться к новым заказам.')) return;
      store.inventoryCosts=editableCostRows(store).filter(row=>row.id!==button.dataset.deleteStockCost);
      save();
    };
  };
})();
