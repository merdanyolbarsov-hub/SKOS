(() => {
  'use strict';
  const renderExisting = window.renderStkTab;
  const esc = window.esc;
  const num = window.num;
  const money = window.fmtU;
  const tabs = [
    ['sum','Свод'], ['mat','Материалы и остатки'], ['inc','Приход материалов'],
    ['ord','Заказы в пошив'], ['mov','Списание / НЗП'],
    ['fg','Готовый товар и брак'], ['lots','Партии'], ['rawdef','Брак материалов'], ['cost','Себестоимость'], ['close','Закрытие месяца']
  ];
  let month = window.loadViewFilter('stockMonth',''), year = window.loadViewFilter('stockYear',''), edited = '';
  let costModel = window.loadViewFilter('stockCostModel','');
  let closingMonth = window.loadViewFilter('stockClosingMonth',''), finishedEdit = null;
  const validMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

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
          (row.date && row.date > cutoff) || (!row.removed && !(num(row.qty) > 0)) || num(row.price) < 0) continue;
      const key = JSON.stringify([row.product, row.material]);
      const previous = active.get(key);
      if (!previous || (row.date || '') > (previous.date || '')) active.set(key, row);
    }
    return [...active.values()].filter(row=>!row.removed);
  }

  function costTotals(rows) {
    const totals = new Map();
    for (const row of rows) {
      totals.set(row.product, (totals.get(row.product) || 0) + num(row.qty) * num(row.price));
    }
    return totals;
  }

  window.inventoryModelCostTotals = (store, cutoff) => costTotals(effectiveCosts(costRows(store),cutoff));

  window.inventoryCostRecipe = (store, product, date) => {
    if (!product) return [];
    const rows = costRows(store);
    const model = productModel(window.directoryModels(date),product);
    const direct = effectiveCosts(rows,date,product);
    const alternate = model && (model.art===product ? model.name : model.art);
    const recipe = direct.length || !alternate ? direct : effectiveCosts(rows,date,alternate);
    return recipe.map(row => ({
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
          price:num(line.priceUsd),status:issue.auto ? 'Автовыдача в пошив' : 'Выдано в пошив',note:order.comment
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
    return table(['Материал','Категория','Ед.','Начальный','Приход','Выдано в пошив','Брак','Ждут прихода','План старых заказов','На руках','Сумма USD','Состояние',
      ...(writable ? ['Действия'] : [])], rows.map(row => {
      const content = cells([row.name, row.cat, row.unit,
        ...[row.initialQty, row.receivedQty, row.orderQty, row.defectQty, row.queuedQty, row.plannedQty, row.qty].map(quantity),
        money(row.usd),row.queuedQty>0 ? 'Не хватает ' + quantity(row.queuedQty) :
          row.qty<=0 ? 'Нет в наличии' : row.minQty>0 && row.qty<=row.minQty ? 'Мало' : '']);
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
    const product = current?.product || costModel;
    const model = productModel(window.directoryModels(date),product);
    const historicalOption = product && model && model.name!==product
      ? '<option value="'+esc(product)+'" selected>'+esc(window.directoryModelCaption(model))+'</option>' : '';
    const modelOptions = historicalOption + window.getModelsOptions(historicalOption ? '' : product,date);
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

  const productModel = (models,product) => models.find(model=>model.art===product) ||
    models.find(model=>model.name===product);

  function openRecipeEditor(store,model,product) {
    const date=window.today(), rows=effectiveCosts(costRows(store),date,product);
    const editor = {
      html:`<fieldset><legend>Техкарта на 1 изделие</legend>
        ${table(['Материал / услуга','Норма','Цена за ед., USD'],rows.map((row,i)=>`<tr><th scope="row">${esc(row.material)}</th>
          <td><input class="input" aria-label="Норма: ${esc(row.material)}" name="norm-${i}" type="number" min="0" step="any" value="${esc(row.qty)}" required></td>
          <td><input class="input" aria-label="Цена USD: ${esc(row.material)}" name="price-${i}" type="number" min="0" step="any" value="${esc(row.price)}" required></td></tr>`))}
        <p class="section-hint">Норма 0 убирает позицию из действующего состава. Новые строки добавляются во вкладке «Себестоимость».</p></fieldset>`,
      read(form) {
        const changes=rows.flatMap((row,i)=>{
          const qty=form.elements['norm-'+i].valueAsNumber, price=form.elements['price-'+i].valueAsNumber;
          return qty===num(row.qty) && price===num(row.price) ? [] : [{...row,id:crypto.randomUUID(),date,qty,price,removed:qty===0}];
        });
        if (changes.some(row=>!Number.isFinite(row.qty) || row.qty<0 || !Number.isFinite(row.price) || row.price<0)) return 'Проверьте нормы и цены техкарты.';
        const lock=changes.length && window.stockClosingLock(date);
        return lock ? 'Склад закрыт по '+lock+'.' : changes;
      },
      save(changes) {
        editableCostRows(store).unshift(...changes);
        window.initializeProductionModelCosts(true);
      }
    };
    window.openDirectoryModelCard(model.art,date,undefined,editor);
  }

  function openProductionModelMerge(store,model,product) {
    const date=window.today(), when=period(date);
    if (!window.directoryCanChange(when) || window.stockClosingLock(date)) return;
    const models=window.directoryModels(date);
    const alternatives=models.filter(row=>!row.arch && row.art!==model.art && window.canonicalDirectoryModel(row.art)===row.art);
    if (!alternatives.length) return window.showToastProgress('Добавьте эталонную модель.',3500);
    window.editJournalRecord('Объединить «'+window.directoryModelCaption(model)+'»',[
      ['target','Эталонная модель','',()=>alternatives.map(row=>[row.art,window.directoryModelCaption(row)])]
    ],({target})=>{
      const selected=alternatives.find(row=>row.art===target);
      if (!selected) return 'Выберите эталонную модель.';
      if (store!==window.ensureStore() || !window.directoryCanChange(when) || window.stockClosingLock(date)) return 'Откройте актуальный период.';
      if (!confirm('Объединить модели? У эталонной модели сохраняются её техкарта и цена. История партий и отчётов будет сгруппирована под эталоном.')) return 'Слияние отменено.';
      const rows=costRows(store);
      if (!effectiveCosts(rows,date,selected.art).length && !effectiveCosts(rows,date,selected.name).length) {
        editableCostRows(store).unshift(...effectiveCosts(rows,date,product).map(row=>({...row,id:crypto.randomUUID(),product:selected.name,date})));
      }
      if (!window.setDirectoryModelArchived(model,when,true)) return 'Модель обновилась. Откройте форму снова.';
      const aliases={...store.modelMerges,[model.art]:target};
      if (product!==model.art && !models.some(row=>row.art!==model.art && (row.art===product || row.name===product))) aliases[product]=target;
      store.modelMerges=aliases;
      window.initializeProductionModelCosts(true);
      costModel='';
      window.saveViewFilter('stockCostModel',costModel);
      window.save(true);
      window.renderStkTab();
    });
  }

  function renderCosts(store) {
    const list = costRows(store);
    const selected = list.find(row=>row.id===edited);
    const modelOptions = window.directoryModelOptions(month,costModel);
    if (costModel && !window.directoryModels(month).some(row=>!row.arch&&row.name===costModel) &&
      !window.directoryRows('models',month).some(row=>!row.arch&&row.name===costModel)) costModel = '';
    const models=window.directoryModels(month);
    const active = name => {
      const model=productModel(models,name);
      return !model?.arch && window.canonicalDirectoryModel(model?.art || name)===(model?.art || name);
    };
    const selectedModel=productModel(models,costModel);
    const matches = product => !costModel || product===costModel || product===selectedModel?.art;
    const rows = list.filter(row=>matches(row.product) && active(row.product) && (!month || period(row.date)===month)).sort((a,b)=>String(b.date || '').localeCompare(String(a.date || '')));
    const cutoff = month ? month + '-31' : window.today();
    const fixedRub = costModel ? window.directoryModelRubCost(productModel(models,costModel)?.art || costModel,cutoff) : undefined;
    const effective = effectiveCosts(list,cutoff).filter(row=>matches(row.product));
    const groups = costTotals(effective);
    const writable = !window.__skosReadOnly;
    const manageModels = writable && !window.stockClosingLock(window.today());
    return `<p style="margin:8px 0">Здесь задаётся состав модели на одно изделие. Новый заказ берёт последнюю норму и цену каждого материала или услуги на дату заказа. Для изменения нормы или цены добавьте строку с новой датой либо исправьте существующую.</p>
      <div class="row-actions" style="margin:10px 0">${monthField()}
        <label>Модель <select class="select" data-stock-cost-model>
          <option value="">Все модели</option>${modelOptions}
        </select></label></div>
      ${fixedRub == null ? '' : `<p class="section-hint">Зафиксировано в каталоге <strong>${window.fmtReportRub(fixedRub)} за шт.</strong></p>`}
      ${writable?costForm(store, selected):''}
      ${table(['Месяц','Дата','Норма','Цена USD','Итого USD','Материал / услуга','Товар','Комментарий',
          ...(writable?['Действия']:[])],rows.map(row=>{
        const output = cells([period(row.date),row.date || 'Начальный состав',row.qty,money(row.price),money(num(row.qty)*num(row.price)),row.material + ((row.service ?? isService(store, row.material)) ? ' · услуга' : ''),row.product,row.note]);
        return writable?output.replace('</tr>',`<td><button type="button" class="btn" data-edit-stock-cost="${esc(row.id)}">Редактировать</button>
          <button type="button" class="btn btn-danger" data-delete-stock-cost="${esc(row.id)}">Удалить</button></td></tr>`):output;
      }))}
      ${costModel ? `<h3>Действующий состав на ${esc(month || cutoff)}</h3>
        ${table(['Материал / услуга','Норма','Цена USD','Итого USD'],effective.map(row=>
          cells([row.material,row.qty,money(row.price),money(num(row.qty)*num(row.price))]))) }` : ''}
      <h3 style="margin:16px 0 8px">Себестоимость на 1 изделие по моделям</h3>${table(['Товар','Итого USD',...(manageModels?['Действия']:[])],
        [...groups].filter(([name])=>active(name)).map(([name,total])=>{
          const model=productModel(models,name);
          return `<tr><td>${esc(model ? window.directoryModelCaption(model) : name)}</td><td>${money(total)}</td>${manageModels ? `<td>${model ? `<div class="row-actions">
            <button type="button" class="btn" data-cost-model-action="edit" data-product="${esc(name)}">Редактировать</button>
            <button type="button" class="btn" data-cost-model-action="merge" data-product="${esc(name)}">Объединить дубль</button>
            <button type="button" class="btn" data-cost-model-action="archive" data-product="${esc(name)}">В архив</button></div>` : ''}</td>` : ''}</tr>`;
        })) }`;
  }

  function finishedBatches(store) {
    return store.orders.flatMap((order,orderIndex)=>(order.production?.releases || []).map((batch,batchIndex)=>({...batch,product:order.product,orderIndex,batchIndex})));
  }

  function renderFinishedBatches(store) {
    const batches=finishedBatches(store).sort((a,b)=>b.date.localeCompare(a.date));
    const locations = window.productionLotBalances(store);
    const editable=!window.__skosReadOnly;
    const counted = new Map();
    for (const row of store.fgStocks) if (row.month>(counted.get(row.product) || '')) counted.set(row.product,row.month);
    return `<h3 style="margin:16px 0 8px">Готовая продукция из пошива</h3>
      <p><button class="btn" type="button" onclick="p4StkSub('lots')">Перемещение партий</button></p>
      ${table(['Дата выпуска','Модель','Выпущено, шт.','Остаток, шт.','Где находится','Себестоимость за шт., USD','Стоимость остатка, USD',...(editable?['Действия']:[])],batches.map(batch=>{
        const cost=(batch.materialUsd+batch.serviceUsd)/batch.qty;
        const balance = locations.get(batch.id);
        const left = balance ? balance.tm+balance.way+balance.ru : window.productionBatchRemainder(batch);
        const place = balance ? 'ТМ '+quantity(balance.tm)+' · В пути '+quantity(balance.way)+' · РФ '+quantity(balance.ru) : 'ТМ';
        const row=cells([batch.date,batch.product,quantity(batch.qty),quantity(left),place,money(cost),money(cost*left)]);
        const month = counted.get(batch.product);
        const action = balance ? '<button class="btn" type="button" data-view-action onclick="p4StkSub(\'lots\')">Движения партии</button>' :
          month && period(batch.date)<=month ? 'Учтено в остатках за ' + esc(month) :
          `<button class="btn" type="button" onclick="editProductionRemainder(${batch.orderIndex},${batch.batchIndex})">Уточнить остаток</button>`;
        return editable?row.replace('</tr>',`<td>${action}</td></tr>`):row;
      }))}`;
  }

  function renderStockClosing() {
    if (!validMonth(closingMonth)) closingMonth = window.today().slice(0,7);
    const snapshot = window.stockMonthState(closingMonth);
    const locked = Boolean(snapshot.closedAt || window.db.locked?.[closingMonth]);
    const fromSheet = snapshot.source==='stock-sheet';
    const canEdit = !window.__skosReadOnly && !window.stockClosingLock(closingMonth);
    const canCount = canEdit && !fromSheet;
    const importAction = window.__skosReadOnly ? '' :
      '<label class="btn">Загрузить складскую сверку<input type="file" accept=".json,application/json" data-stock-facts-file hidden></label>';
    const closeAction = canEdit ? '<button type="button" class="btn btn-primary" data-freeze-stock>Зафиксировать остатки</button>' :
      snapshot.source==='warehouse' && !window.db.locked?.[closingMonth] && !window.__skosReadOnly
        ? '<button type="button" class="btn" data-unfreeze-stock>Открыть склад за месяц</button>' : '';
    return `<div class="card-header"><h3>Остатки на конец месяца</h3>
      <div class="row-actions"><label>Месяц <input class="input" type="month" data-stock-close-month value="${esc(closingMonth)}"></label>
      ${closeAction}${importAction}</div></div>
      <p class="section-hint">${fromSheet ? 'Остатки из складской таблицы на конец месяца.' : locked ? 'Период закрыт.' : 'Сверьте учётные остатки с фактом. Готовые изделия можно уточнить по каждому месту хранения.'}</p>
      <div class="kpi-grid">${[['Материалы',snapshot.rawUsd],['Незавершённое производство',snapshot.wipUsd],
        ['Готовая продукция',snapshot.fgUsd],['Итого запасы',snapshot.totalUsd]].map(([label,value])=>
          `<div class="kpi-card"><div>${label}</div><div class="kpi-val">${money(value)}</div></div>`).join('')}</div>
      <h3>Готовая продукция по местам</h3>
      ${canCount ? '<p><button type="button" class="btn" data-count-finished>Внести остаток модели</button></p>' : ''}
      ${table(['Модель','Склад РФ, шт.','Склад ТМ, шт.','В пути, шт.','Стоимость, USD',...(canCount?['Действия']:[])],
        snapshot.finished.map(row=>{
          const output = cells([row.product,quantity(row.ruQty),quantity(row.tmQty),quantity(row.wayQty),money(row.usd)]);
          return canCount ? output.replace('</tr>',`<td><button type="button" class="btn" data-count-finished="${esc(row.product)}">Уточнить</button></td></tr>`) : output;
        }))}
      <details class="journal-details"><summary>Материалы · ${snapshot.matRows.length}</summary>
        ${table(['Материал','Ед.','На руках',...(fromSheet ? [] : ['Не хватает заказам']),'Стоимость, USD'],snapshot.matRows.map(row=>
          cells([row.name,row.unit,row.qty===null ? '—' : quantity(row.qty),...(fromSheet ? [] : [quantity(row.queuedQty)]),money(row.usd)])))}</details>
      ${fromSheet ? `<details class="journal-details"><summary>НЗП по материалам и услугам</summary>
        ${table(['Материал или услуга','Стоимость, USD'],snapshot.wipRows.map(row=>cells([row.name,money(row.usd)])))}</details>` :
      `<details class="journal-details"><summary>Заказы в работе · ${snapshot.openOrders.length}</summary>
        ${table(['Модель','Дата заказа','Заказано','Готово','Осталось','В НЗП, USD','Ждём материалы'],snapshot.openOrders.map(row=>
          cells([row.product,row.date,quantity(row.qty),quantity(row.ready),quantity(row.qty-row.ready),money(row.wipUsd),
            row.shortages.map(item=>item.name+' '+quantity(item.shortage)).join(', ') || '—'])))}</details>`}`;
  }

  async function importStockFacts(event) {
    const file = event.target.files?.[0];
    if (!file || window.__skosReadOnly) return;
    event.target.value = '';
    const db = window.db;
    try {
      const payload = JSON.parse(await file.text());
      if (window.db !== db || window.__skosReadOnly) return;
      if (payload?.format !== 'skos-stock-month-facts-v1' || !Array.isArray(payload.months) || !payload.months.length) {
        throw new Error('Выберите файл складской сверки SKOS.');
      }
      const facts = Object.create(null);
      const recorded = window.ensureStore().stockMonthFacts || {};
      for (const row of payload.months) {
        const {month,rate,rawUsd,wipUsd,fgUsd,matRows,wipRows,finished} = row;
        const label = String(month || '');
        if (!validMonth(label) || facts[label] || window.stockMonthEnd(label) > window.today() ||
            ![rate,rawUsd,wipUsd,fgUsd].every(Number.isFinite) || rate <= 0 || [rawUsd,wipUsd,fgUsd].some(value=>value < 0)) {
          throw new Error('Проверьте период, курс и суммы складской сверки.');
        }
        for (const [list,field,total] of [[matRows,'name',rawUsd],[wipRows,'name',wipUsd],[finished,'product',fgUsd]]) {
          if (!Array.isArray(list) || !list.length || list.some(item=>typeof item?.[field]!=='string' || !item[field].trim() || !Number.isFinite(item.usd)) ||
              new Set(list.map(item=>item[field])).size !== list.length || Math.abs(list.reduce((sum,item)=>sum+item.usd,0)-total)>0.01) {
            throw new Error('Детализация и итог не сходятся за ' + label + '.');
          }
        }
        if (matRows.some(item=>typeof item.unit!=='string' || item.qty!==null && !Number.isFinite(item.qty)) ||
            finished.some(item=>[item.ruQty,item.tmQty,item.wayQty].some(qty=>!Number.isSafeInteger(qty) || qty<0) || item.usd<0)) {
          throw new Error('Проверьте складские количества за ' + label + '.');
        }
        facts[label] = {source:'stock-sheet',rate,rawUsd,wipUsd,fgUsd,totalUsd:rawUsd+wipUsd+fgUsd,matRows,wipRows,finished};
      }
      const months = Object.keys(facts).sort();
      const changed = months.filter(key=>JSON.stringify(facts[key])!==JSON.stringify(recorded[key]));
      if (!changed.length) return window.showToastProgress('Эта складская сверка уже загружена.',4000);
      if (!confirm('Загрузить складские остатки за ' + changed.join(', ') + '? В этих месяцах отчёты покажут суммы и количества из складской сверки.')) return;
      window.ensureStore().stockMonthFacts = {...recorded,...facts};
      closingMonth = months.at(-1);
      window.saveViewFilter('stockClosingMonth',closingMonth);
      window.save(true);
      window.renderStkTab();
      window.showToastProgress('Складская сверка загружена · месяцев: ' + changed.length,6500);
    } catch (error) {
      alert(error.message);
    }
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
      <details class="journal-details"><summary>${esc(year)}</summary>${table(['Операция',...months.map(key=>key.slice(5))],rows)}</details></div>`;
  }

  window.renderStkTab = function () {
    const target = document.getElementById('tab-stk');
    if (!target) return;
    const store = window.ensureStore(), sub = store.stkSub || 'sum';
    if (['mov','cost','rawdef','close','lots'].includes(sub)) {
      const views = {mov:renderMovements,cost:renderCosts,rawdef:renderMaterialDefects,close:renderStockClosing,lots:window.renderProductionLots};
      target.innerHTML = `<div class="card"><div class="card-header"><div class="card-title">🏭 Запасы, Брак и Фурнитура</div></div>
        <div data-stock-tabs style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px"></div>
        ${views[sub](store)}</div>`;
    } else {
      renderExisting.apply(this,arguments);
      target.querySelector('.card-header + div')?.setAttribute('data-stock-tabs','');
      if (sub==='fg') {
        target.querySelector('#sf-m')?.closest('.form-grid')?.insertAdjacentHTML('beforebegin',
          '<h3>Фактический остаток на конец месяца</h3><p class="section-hint">Введите общее количество по складу РФ, складу ТМ и товарам в пути. Перемещения отслеживаемых изделий записываются во вкладке «Партии». Для них используется фактическая себестоимость, для остатка без партии — цена из этой формы.</p>');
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
        if (finishedEdit) {
          const {month:period,product} = finishedEdit;
          finishedEdit = null;
          const picker = target.querySelector('#sf-m'), models = target.querySelector('#sf-p');
          picker.value = period;
          models.innerHTML = window.getModelsOptions(product,period);
          const fill = () => {
            if (!validMonth(picker.value)) return;
            const row = window.stockMonthState(picker.value).finished.find(item=>item.product===models.value);
            const qty = row ? row.ruQty+row.tmQty+row.wayQty : 0;
            for (const [id,key] of [['sf-ru','ruQty'],['sf-tm','tmQty'],['sf-way','wayQty']]) {
              target.querySelector('#'+id).value = row?.[key] ?? 0;
            }
            const unit = target.querySelector('#sf-u');
            if (qty) unit.value = (row.usd/qty).toFixed(8).replace(/\.?0+$/,'');
          };
          models.addEventListener('change',fill);
          if (models.value) fill();
          const save = target.querySelector('[onclick="p4FgAdd()"]');
          save.onclick = () => {
            closingMonth = picker.value;
            window.saveViewFilter('stockClosingMonth',closingMonth);
            window.p4FgAdd(true);
          };
        }
      }
      if (sub==='sum') target.insertAdjacentHTML('beforeend',renderMonthly(store));
      if (sub === 'mat') target.firstElementChild?.insertAdjacentHTML('beforeend',renderBalances());
      if (sub === 'inc') target.querySelector('#si-d')?.closest('.form-grid')?.insertAdjacentHTML('afterend',
        '<p class="section-hint">Приход сначала закрывает нехватку материалов по активным заказам, начиная с самого раннего. Свободный остаток остаётся на складе.</p>');
    }

    const orderModel = target.querySelector('#so-p');
    if (sub === 'ord' && orderModel) {
      const date = target.querySelector('#so-d');
      const qty = target.querySelector('#so-q');
      const preview = document.createElement('div');
      preview.className = 'reconciliation-block';
      preview.hidden = true;
      orderModel.closest('.form-grid').after(preview);
      const updatePreview = () => {
        preview.hidden = !orderModel.value;
        if (preview.hidden) return;
        const at = date.value || window.today();
        const recipe = window.inventoryCostRecipe(store,orderModel.value,at);
        const amount = Number(qty.value);
        if (!recipe.length || !Number.isSafeInteger(amount) || amount<=0) {
          preview.textContent = recipe.length ? 'Введите количество изделий для расчёта.' :
            'Добавьте состав модели во вкладке «Себестоимость».';
          return;
        }
        const unitCost = recipe.reduce((sum,item)=>sum+item.norm*item.priceUsd,0);
        const plan = window.productionMaterialPlan(store,recipe,amount,at);
        const shortages = plan.filter(row=>row.shortage>1e-8).length;
        const services = recipe.filter(row=>row.service).reduce((sum,row)=>sum+row.norm*row.priceUsd*amount,0);
        preview.innerHTML = `<h3>Расчёт на ${quantity(amount)} шт.</h3>
          <p>Плановая себестоимость <strong>${money(unitCost)} за шт. · ${money(unitCost*amount)} за заказ</strong>
          ${services ? ' · В том числе услуги фабрики ' + money(services) : ''}</p>
          ${plan.length ? table(['Материал','Ед.','Нужно','Свободно','Сразу в пошив','Ждём прихода','Останется'],
            plan.map(row=>cells([row.name,row.unit,quantity(row.need),quantity(row.available),quantity(row.given),
              row.shortage>1e-8 ? quantity(row.shortage) : '—',
              quantity(row.left)+(row.minimum>0 && row.left<=row.minimum ? ' · мало' : '')]))) : ''}
          ${shortages ? '<p class="text-red">Не хватает позиций: '+shortages+'. Заказ можно сохранить. Остаток потребности закроется из следующих приходов.</p>' : ''}`;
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
    target.querySelector('[data-production-sales]')?.addEventListener('click',()=>window.tab('rep'));
    for (const button of target.querySelectorAll('[data-undo-lot-move]')) {
      button.onclick = () => window.undoProductionMove(Number(button.dataset.order),Number(button.dataset.batch),button.dataset.undoLotMove);
    }
    const closing = target.querySelector('[data-stock-close-month]');
    target.querySelector('[data-stock-facts-file]')?.addEventListener('change',importStockFacts);
    if (closing) closing.onchange = () => {
      if (!validMonth(closing.value)) return;
      closingMonth = closing.value;
      window.saveViewFilter('stockClosingMonth',closingMonth);
      window.renderStkTab();
    };
    target.querySelector('[data-freeze-stock]')?.addEventListener('click',()=>{
      if (window.__skosReadOnly || window.stockClosingLock(closingMonth)) return;
      window.captureStockMonth(closingMonth,'warehouse');
      window.save(true);
      window.renderStkTab();
    });
    target.querySelector('[data-unfreeze-stock]')?.addEventListener('click',()=>{
      if (window.__skosReadOnly || window.db.locked?.[closingMonth]) return;
      window.reopenStockMonth(closingMonth,'warehouse');
      window.save(true);
      window.renderStkTab();
    });
    for (const button of target.querySelectorAll('[data-count-finished]')) button.onclick = () => {
      if (window.__skosReadOnly || window.stockClosingLock(closingMonth)) return;
      finishedEdit = {month:closingMonth,product:button.dataset.countFinished};
      window.p4StkSub('fg');
      target.querySelector(button.dataset.countFinished ? '#sf-ru' : '#sf-p')?.focus();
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
      if (!date || !material || !reason.trim() || !Number.isFinite(qty) || qty <= 0) return;
      const locked = window.stockClosingLock(date);
      if (locked) return alert('Склад закрыт по ' + locked + '.');
      const row = window.stockMaterialAvailable(date,material);
      if (!row || qty > row.available + 1e-8) return alert('На складе недостаточно свободного материала для списания.');
      store.materialDefects ||= [];
      store.materialDefects.unshift({id:crypto.randomUUID(),date,material,qty,priceUsd:Math.max(0,row.avg),reason:reason.trim()});
      window.save(true);
      window.renderStkTab();
    };
    for (const button of target.querySelectorAll('[data-remove-material-defect]')) button.onclick = () => {
      const defect = store.materialDefects.find(row=>row.id===button.dataset.removeMaterialDefect);
      if (window.__skosReadOnly || !defect) return;
      const locked = window.stockClosingLock(defect.date);
      if (locked) return alert('Склад закрыт по ' + locked + '.');
      if (!confirm('Отменить списание и вернуть количество в остаток?')) return;
      store.materialDefects = store.materialDefects.filter(row => row.id !== button.dataset.removeMaterialDefect);
      window.allocateProductionMaterials(store,defect.date,defect.material);
      window.save(true);
      window.renderStkTab();
    };
    const form=target.querySelector('#stock-cost-form');
    if (!form || window.__skosReadOnly) return;
    for (const button of target.querySelectorAll('[data-cost-model-action]')) button.onclick=()=>{
      const date=window.today(), product=button.dataset.product;
      const model=productModel(window.directoryModels(date),product);
      if (window.__skosReadOnly || !model || model.arch || window.stockClosingLock(date)) return;
      if (button.dataset.costModelAction==='edit') return openRecipeEditor(store,model,product);
      if (button.dataset.costModelAction==='merge') return openProductionModelMerge(store,model,product);
      if (confirm('Перенести модель «'+model.dirLabel+'» в архив?') && window.setDirectoryModelArchived(model,period(date),true)) {
        window.save(true);
        window.renderStkTab();
      }
    };
    form.elements.date.onchange = () => {
      const date = form.elements.date.value;
      const {product,material} = form.elements;
      product.innerHTML = window.getModelsOptions(product.value,date);
      material.innerHTML = '<option value="">Выберите</option>' + window.getDictOptions(materialChoices(date,true),material.value);
    };
    const save=()=>{edited='';window.initializeProductionModelCosts(true);window.save(true);window.renderStkTab();};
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
      if (row.product && !old) {
        const model=productModel(window.directoryModels(row.date),row.product);
        if (model && !costRows(store).some(entry=>entry.product===row.product) &&
            costRows(store).some(entry=>entry.product===model.art)) row.product=model.art;
      }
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
