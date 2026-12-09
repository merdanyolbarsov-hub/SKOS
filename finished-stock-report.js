(() => {
  'use strict';

  const {esc, num} = window;
  const places = ['ru','tm','way'];
  const columns = ['РФ','Фабрика','В пути'];
  const number = new Intl.NumberFormat('ru-RU');
  const fmt = value => value == null ? '—' : number.format(value);
  const ordered = (a,b) => a.localeCompare(b,'ru',{numeric:true});
  const dateLabel = date => date.split('-').reverse().join('.');
  const isDay = date => /^\d{4}-\d{2}-\d{2}$/.test(date || '') &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date;
  const fresh = value => places.map(()=>value);
  const add = (a,b) => a.map((qty,i)=>qty+b[i]);
  const total = qty => qty.some(value=>value==null) ? null : qty.reduce((sum,value)=>sum+value,0);
  const qtyCells = qty => [...qty,total(qty)].map(value=>`<td class="stock-qty">${fmt(value)}</td>`).join('');
  const key = window.marketplaceArticleKey;
  const variantKey = (color,size) => JSON.stringify([
    window.normalizeMarketVariant(color,'color'),window.normalizeMarketVariant(size,'size')
  ]);
  const unassigned = variantKey('','');

  function catalogFor(date,canonical = window.canonicalDirectoryModel) {
    const directory = window.directoryModels(date);
    const models = new Map(directory.filter(model=>canonical(model.art)===model.art).map(model=>[model.art,{...model,variants:new Map()}]));
    const aliases = new Map();
    const barcodes = new Map();
    for (const model of directory) for (const alias of [model.art,model.name,model.articleCode,model.dirLabel]) {
      const code = key(alias);
      if (!code) continue;
      if (!aliases.has(code)) aliases.set(code,canonical(model.art));
      else if (aliases.get(code)!==canonical(model.art)) aliases.set(code,null);
    }
    const articleLinks = window.directoryArticleLinks(date);
    const resolve = name => {
      if (models.has(canonical(name))) return canonical(name);
      const code = key(name);
      return aliases.has(code) ? aliases.get(code) : canonical(articleLinks.get(code));
    };
    function get(art) {
      if (!models.has(art)) models.set(art,{art,dirLabel:art,articleCode:'',variants:new Map()});
      return models.get(art);
    }
    function register(model,color,size) {
      const variant = variantKey(color,size);
      if (!model.variants.has(variant)) model.variants.set(variant,{color,size,qty:fresh(null)});
    }
    for (const sku of window.db.skus || []) {
      const art=canonical(sku.art);
      if (!models.has(art) || sku.marketplaceSince>date.slice(0,7)) continue;
      const color = window.marketVariantValue(window.canonicalMarketVariant(sku.col,'color'));
      const size = window.marketVariantValue(window.canonicalMarketVariant(sku.siz,'size'));
      if (color || size) register(get(art),color,size);
      const barcode = window.normStr(sku.bc);
      if (!barcode) continue;
      const saved = barcodes.get(barcode);
      if (!barcodes.has(barcode)) barcodes.set(barcode,{art,color,size,since:sku.marketplaceSince || ''});
      else if (saved && (saved.art!==art || variantKey(saved.color,saved.size)!==variantKey(color,size))) {
        barcodes.set(barcode,null);
      }
    }
    return {models,resolve,get,register,barcodes};
  }

  function stockSources(store, date, catalog, historical) {
    const totals = new Map();
    const counted = new Map();
    const closures = store.stockClosures || {};
    const stockKey = product => catalog.resolve(product) || product;
    function remember(product,day) {
      const art = stockKey(product);
      if (day<=date && (!counted.has(art) || day>counted.get(art))) counted.set(art,day);
    }
    for (const row of store.fgStocks) if (row.product && row.month) {
      remember(row.product,window.stockMonthEnd(row.month));
    }
    for (const row of historical?.finished || []) remember(row.product,date);
    function asOf(day) {
      if (!totals.has(day)) {
        const month = day.slice(0,7);
        const saved = day===date && historical ? historical.finished :
          day===window.stockMonthEnd(month) ? closures[month]?.finished : null;
        const map = new Map();
        for (const row of saved || window.finishedGoodsByLocation(store,day)) {
          if (!row.product) continue;
          const art = stockKey(row.product);
          map.set(art,add(map.get(art) || fresh(0),places.map(place=>num(row[place+'Qty']))));
        }
        totals.set(day,map);
      }
      return totals.get(day);
    }
    return {asOf,counted};
  }

  function reportEvents(store, catalog, date, baseline, changes) {
    const reports = new Map((window.db.reports || []).map(report=>[String(report.id),report]));
    const issues = [];
    const lotModels = new Map(store.orders.flatMap(order=>(order.production?.releases || [])
      .filter(batch=>batch.tracking).map(batch=>[batch.id,catalog.resolve(order.product) || order.product])));
    for (const row of window.db.itemSales || []) {
      if (!(num(row.sQty)>0 || num(row.rQty)>0 || row.lotCosts?.length)) continue;
      const report = reports.get(String(row.repId || row.rId || row.reportId || ''));
      if (!report) continue;
      const period = window.reportPeriod(report);
      if (!period || period>date.slice(0,7)) continue;
      const entry = !row.omitFromProducts && catalog.barcodes.get(window.normStr(row.bc));
      const barcode = entry && entry.since<=period ? entry : null;
      const art = row.omitFromProducts ? '' : catalog.resolve(row.folderArt || row.art) || barcode?.art;
      const reported = {
        color:window.marketVariantValue(window.canonicalMarketVariant(row.color || row.col,'color')),
        size:window.marketVariantValue(window.canonicalMarketVariant(row.size || row.siz,'size'))
      };
      const matched = !row.variantReviewed && barcode && barcode.art===art && ['color','size'].every(field=>
        !reported[field] || window.normalizeMarketVariant(reported[field],field)===window.normalizeMarketVariant(barcode[field],field));
      const color = reported.color || (matched ? barcode.color : '');
      const size = reported.size || (matched ? barcode.size : '');
      const variant = variantKey(color,size);
      if (art && (color || size)) catalog.register(catalog.get(art),color,size);

      let sold = num(row.sQty), returned = num(row.rQty);
      for (const posting of row.lotCosts || []) {
        const sale = posting.kind==='sale';
        if (!isDay(posting.date) || posting.date>date) continue;
        if (sale) sold -= num(posting.qty);
        else returned -= num(posting.qty);
        const model = lotModels.get(posting.lot);
        if (!model || model!==art || !color || !size ||
            posting.date<=(baseline.get(model)?.date || '')) continue;
        if (!changes.has(model)) changes.set(model,new Map());
        const modelChanges = changes.get(model);
        modelChanges.set(variant,(modelChanges.get(variant) || 0)+(sale ? -1 : 1)*num(posting.qty));
      }
      const start = baseline.get(art)?.date || '';
      const day = isDay(row.operationDate) ? row.operationDate : '';
      if ((day && (day>date || day<=start)) || (!day && window.stockMonthEnd(period)<=start)) continue;
      if (sold>0 || returned>0) issues.push({report,art,variant,sold:Math.max(0,sold),returned:Math.max(0,returned)});
    }
    return issues;
  }

  function project(model, count, current, atCount, changes) {
    if (!count) {
      if (current) model.variants.set(unassigned,{color:'',size:'',qty:current});
      model.qty = current || fresh(null);
      return;
    }
    const fact = count.rows.reduce((sum,row)=>add(sum,row.qty),fresh(0));
    const qty = fact.map((value,i)=>value+(current?.[i] || 0)-(atCount?.[i] || 0));
    const variants = new Map();
    for (const row of count.rows) {
      const variant = variantKey(row.color,row.size);
      const known=variants.get(variant);
      if (known) known.qty=add(known.qty,row.qty);
      else variants.set(variant,{color:window.canonicalMarketVariant(row.color,'color'),size:window.canonicalMarketVariant(row.size,'size'),qty:row.qty});
    }
    for (const [variant,row] of variants) {
      const adjusted = [...row.qty];
      const delta = changes?.get(variant) || 0;
      if (adjusted[0]+delta>=0) adjusted[0] += delta;
      else {
        adjusted[0] = null;
        model.review = true;
      }
      model.variants.set(variant,{color:row.color,size:row.size,qty:adjusted});
    }

    // Keep the total for a location even when a movement cannot be distributed across its variants.
    const rows = [...model.variants.entries()].filter(([variant])=>variant!==unassigned).map(([,row])=>row);
    const rest = qty.map((value,i)=> {
      const detailed = rows.reduce((sum,row)=>sum+(row.qty[i] ?? 0),0);
      if (value>=detailed) return value-detailed;
      for (const row of rows) row.qty[i] = null;
      model.review = true;
      return value>=0 ? value : null;
    });
    if (rest.some(value=>value!==0) || model.variants.has(unassigned)) {
      model.variants.set(unassigned,{color:'',size:'',qty:rest});
    }
    model.qty = qty.map(value=>value>=0 ? value : null);
  }

  function buildReport(date) {
    const store = window.ensureStore();
    const canonical = window.canonicalDirectoryModel;
    const consolidated = new Set((store.finishedStockCounts || []).filter(row=>row.mergedModel && row.date<=date).map(row=>canonical(row.model)));
    // Project each original stock count before grouping models with different count dates.
    const catalog = catalogFor(date,article=>consolidated.has(canonical(article)) ? canonical(article) : article);
    const month = date.slice(0,7);
    const historical = date===window.stockMonthEnd(month) ? store.stockMonthFacts?.[month] : null;
    const stock = stockSources(store,date,catalog,historical);
    const baseline = new Map();
    for (const row of store.finishedStockCounts || []) {
      if (row.date>date || historical && row.date!==date) continue;
      const art = catalog.resolve(row.model) || row.model;
      if (!baseline.has(art) || baseline.get(art).date<row.date) baseline.set(art,{date:row.date,rows:[]});
      if (baseline.get(art).date===row.date) baseline.get(art).rows.push(row);
      catalog.get(art);
    }
    for (const [art,day] of stock.counted) {
      if ((baseline.get(art)?.date || '')<day) baseline.set(art,{date:day,rows:null});
    }
    const changes = new Map();
    const issues = reportEvents(store,catalog,date,baseline,changes);
    const current = stock.asOf(date);
    for (const art of current.keys()) catalog.get(art);
    const models = new Map();
    const addKnown = (a,b) => a.map((value,i)=>value==null && b[i]==null ? null : (value ?? 0)+(b[i] ?? 0));
    for (const model of catalog.models.values()) {
      const count = baseline.get(model.art);
      const currentQty = current.get(model.art);
      if (model.arch && !currentQty?.some(Boolean) && !count?.rows?.some(row=>row.qty.some(Boolean))) continue;
      const agrees = !historical || currentQty && count?.rows?.reduce((sum,row)=>add(sum,row.qty),fresh(0))
        .every((qty,i)=>qty===currentQty[i]);
      const fact = count?.rows && agrees ? count : null;
      project(model,fact,current.get(model.art),fact && stock.asOf(fact.date).get(model.art),changes.get(model.art));
      const art=canonical(model.art), main=catalog.models.get(art) || model;
      const group=models.get(art) || {...main,art,qty:fresh(null),variants:new Map(),caption:window.directoryModelCaption(main),factDate:''};
      group.qty=addKnown(group.qty,model.qty);
      group.review ||= model.review;
      if (count?.date && count.date>group.factDate) group.factDate=count.date;
      for (const [variant,row] of model.variants) {
        const prior=group.variants.get(variant);
        group.variants.set(variant,prior ? {...prior,qty:addKnown(prior.qty,row.qty)} : row);
      }
      models.set(art,group);
    }
    return {models:[...models.values()].sort((a,b)=>ordered(a.caption,b.caption)),
      issues:issues.map(issue=>({...issue,art:canonical(issue.art)}))};
  }

  const csvHeader = ['Артикул','Цвет','Размер',...columns];
  const csvValue = value => {
    if (value == null) return '';
    const text = typeof value==='string' && /^[=+\-@]/.test(value) ? "'"+value : String(value);
    return /[;",\r\n]/.test(text) ? '"'+text.replace(/"/g,'""')+'"' : text;
  };
  function download(rows,name) {
    const url = URL.createObjectURL(new Blob(['\uFEFF',rows.map(row=>row.map(csvValue).join(';')).join('\r\n')],
      {type:'text/csv;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = name+'.csv';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  function parseCounts(text,catalog) {
    const aliases = [['артикул','артикул товара','модель'],['цвет'],['размер'],
      ['рф','склад рф','москва остаток'],['фабрика','на фабрике','склад тм'],['в пути']];
    const fields = value => value.toLocaleLowerCase('ru').trim();
    for (const separator of [';',',','\t']) {
      const [header,...lines] = window.readSkosCsv(text,separator).filter(row=>row.some(Boolean));
      if (!header) break;
      const index = aliases.map(names=>header.findIndex(value=>names.includes(fields(value))));
      if (index.some(i=>i<0)) continue;
      return lines.map((line,i)=> {
        const [article,color,size,...quantities] = index.map(j=>line[j] || '');
        const model = catalog.resolve(article);
        if (!model) throw new Error(`Строка ${i+2}. Укажите однозначный артикул модели из справочника («${article}»).`);
        const qty = quantities.map(value=> {
          const normalized = value.replace(/\s/g,'');
          return /^\d+$/.test(normalized) ? Number(normalized) : NaN;
        });
        if (qty.some(value=>!Number.isSafeInteger(value))) {
          throw new Error(`Строка ${i+2}. Для каждого места укажите целое число от нуля.`);
        }
        return {model,color:window.marketVariantValue(color),size:window.marketVariantValue(size),qty};
      });
    }
    throw new Error('В CSV нужны столбцы «Артикул», «Цвет», «Размер», «РФ», «Фабрика», «В пути».');
  }

  function openCountDialog(selected, fileMode) {
    if (window.__skosReadOnly) return;
    const store = window.ensureStore();
    const dialog = document.createElement('dialog');
    dialog.className = 'report-column-dialog card finished-count-dialog';
    dialog.setAttribute('aria-labelledby','finished-count-title');
    dialog.innerHTML = `<h2 id="finished-count-title">${fileMode?'Загрузить остатки из CSV':'Внести факт по остаткам'}</h2>
      <p class="section-hint">Фактическое количество на конец дня. Для расчёта берётся последнее внесение по модели. Вносите её остатки за один день.</p>
      <form>
        <div class="form-grid">
          <label>Дата остатка<input class="input" type="date" name="date" max="${window.today()}" required></label>
          ${fileMode ? '<label>Файл CSV<input class="input" type="file" name="file" accept=".csv,text/csv" required></label>' :
          `<label>Модель<select class="select" name="model" required></select></label>
          <label>Цвет<select class="select" name="color"></select></label>
          <label>Размер<select class="select" name="size"></select></label>
          ${columns.map((label,i)=>`<label>${label}, шт.<input class="input" type="number" name="qty${i}" min="0" step="1" required></label>`).join('')}`}
        </div>
        ${fileMode ? '<p class="section-hint">Одна строка на цвет и размер. Можно оставить оба поля пустыми для остатка по модели без разбивки.</p><button type="button" class="btn" data-template>Скачать шаблон</button>' : ''}
        <p class="section-hint" role="alert"></p>
        <div class="row-actions"><button class="btn btn-primary" type="submit">${fileMode?'Проверить и сохранить':'Сохранить факт'}</button><button class="btn" type="button" data-cancel>Отмена</button></div>
      </form>`;
    document.body.append(dialog);
    const form = dialog.querySelector('form'), fields = form.elements;
    const message = form.querySelector('[role="alert"]');
    fields.date.value = selected.date || window.today();
    const options = (select,items,placeholder,preferred = select.value) => {
      select.replaceChildren(new Option(placeholder,''),...items.map(([value,label])=>new Option(label,value)));
      if ([...select.options].some(option=>option.value===preferred)) select.value = preferred;
    };
    let catalog;
    const loadQuantities = () => {
      const variant = variantKey(fields.color.value,fields.size.value);
      const count = (store.finishedStockCounts || []).find(row=>row.date===fields.date.value &&
        row.model===fields.model.value && variantKey(row.color,row.size)===variant);
      columns.forEach((_,i)=>fields['qty'+i].value = count?.qty[i] ?? '');
    };
    function setVariants(preferFilter = false) {
      const variants = [...(catalog.models.get(fields.model.value)?.variants.values() || [])];
      for (const [field,dir] of [['color','dictColors'],['size','dictSizes']]) {
        const active = window.directoryRows(dir,fields.date.value).filter(row=>!row.arch).map(row=>[row.name,row.dirLabel]);
        const choices = new Map([...variants.map(row=>[row[field],row[field]]),...active]);
        choices.delete('');
        const firstSelection = [...choices.keys()].find(value=>window.normalizeMarketVariant(value,field)===selected[field]);
        options(fields[field],[...choices].sort((a,b)=>ordered(a[1],b[1])),'Без указания',
          preferFilter ? firstSelection || fields[field].value : fields[field].value);
      }
      loadQuantities();
    }
    function dateChanged(preferFilter = false) {
      catalog = catalogFor(fields.date.value || window.today());
      if (fileMode) return;
      const models = [...catalog.models.values()].filter(row=>!row.arch)
        .map(row=>[row.art,window.directoryModelCaption(row)]).sort((a,b)=>ordered(a[1],b[1]));
      options(fields.model,models,'Выберите модель',fields.model.value || selected.model);
      setVariants(preferFilter);
    }
    dateChanged(true);
    fields.date.onchange = () => dateChanged();
    if (fields.model) {
      fields.model.onchange = () => setVariants();
      fields.color.onchange = fields.size.onchange = loadQuantities;
    }
    dialog.querySelector('[data-template]')?.addEventListener('click',()=>download([csvHeader],'SKOS-шаблон-остатков'));
    dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    form.onsubmit = async event => {
      event.preventDefault();
      const date = fields.date.value;
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      message.textContent = '';
      try {
        if (!isDay(date) || date>window.today()) throw new Error('Выберите дату не позднее сегодня.');
        if (window.stockClosingLock(date)) throw new Error('Этот складской месяц закрыт.');
        const rows = fileMode ? parseCounts(await fields.file.files[0].text(),catalogFor(date)) :
          [{model:fields.model.value,color:fields.color.value,size:fields.size.value,
            qty:columns.map((_,i)=>Number(fields['qty'+i].value))}];
        if (!rows.length) throw new Error('В файле нет строк с остатками.');
        if (window.__skosReadOnly || window.ensureStore()!==store || window.stockClosingLock(date) || !dialog.open) return;
        const rowKey = row => JSON.stringify([row.date,row.model,variantKey(row.color,row.size)]);
        const imported = new Map();
        const byModel = new Map();
        const merged = new Set(Object.keys(store.modelMerges || {}).map(window.canonicalDirectoryModel));
        for (const row of rows) {
          row.date = date;
          if (merged.has(row.model)) row.mergedModel = true;
          const id = rowKey(row);
          if (imported.has(id)) throw new Error('Один артикул, цвет и размер встречаются несколько раз. Объедините строки.');
          imported.set(id,row);
          const mode = row.color || row.size ? 'variants' : 'model';
          if (byModel.has(row.model) && byModel.get(row.model)!==mode) {
            throw new Error('Для одной модели укажите либо общий остаток, либо остатки по цветам и размерам.');
          }
          byModel.set(row.model,mode);
        }
        const replaces = row => row.date===date && byModel.has(row.model) &&
          (imported.has(rowKey(row)) || byModel.get(row.model)!==(row.color || row.size ? 'variants' : 'model'));
        const saved = store.finishedStockCounts || [];
        const replacements = saved.filter(replaces).length;
        const label = `Остатки на ${dateLabel(date)}. Строк к сохранению: ${fmt(rows.length)}. Строк к замене: ${fmt(replacements)}.`;
        if ((fileMode || replacements) && !confirm(label+' Продолжить?')) return;
        store.finishedStockCounts = [...saved.filter(row=>!replaces(row)),...rows];
        window.save(true);
        dialog.close();
        window.showToastProgress('Фактические остатки сохранены в черновик',2600);
        window.renderFinishedStockReport();
      } catch (error) {
        message.textContent = error.message;
      } finally {
        submit.disabled = false;
      }
    };
    dialog.showModal();
  }

  function renderIssues(host,issues) {
    if (!issues.length) { host.replaceChildren(); return; }
    const byReport = new Map();
    let sold = 0, returned = 0;
    for (const issue of issues) {
      sold += issue.sold;
      returned += issue.returned;
      if (!byReport.has(issue.report.id)) byReport.set(issue.report.id,{report:issue.report,sold:0,returned:0});
      const group = byReport.get(issue.report.id);
      group.sold += issue.sold;
      group.returned += issue.returned;
    }
    host.innerHTML = `<details class="director-checks finished-issues">
      <summary>На сверку · продажи ${fmt(sold)} шт. · возвраты ${fmt(returned)} шт.</summary>
      <p class="section-hint">Продажи без привязки к складу и возвраты без подтверждения приёмки в остатки не входят.</p>
      <div class="director-table director-scroll"><table><thead><tr><th>Период</th><th>Площадка</th><th>Аккаунт</th><th>Продажи, шт.</th><th>Возвраты, шт.</th></tr></thead>
      <tbody>${[...byReport.values()].sort((a,b)=>window.reportPeriod(b.report).localeCompare(window.reportPeriod(a.report)))
        .map(({report,sold,returned})=>`<tr><td>${esc(window.reportPeriod(report))}</td><td>${esc(report.mp)}</td>
          <td>${esc(window.db.orgs.find(org=>org.id===report.org)?.name || report.org)}</td>
          <td>${fmt(sold)}</td><td>${fmt(returned)}</td></tr>`).join('')}</tbody></table></div>
      <button type="button" class="btn" onclick="document.getElementById('nav-rep').click()">Открыть отчёты МП</button>
      </details>`;
  }

  function sumKnown(rows) {
    return places.map((_,i)=>{
      const known = rows.map(row=>row.qty[i]).filter(qty=>qty!=null);
      return known.length ? known.reduce((sum,value)=>sum+value,0) : null;
    });
  }

  window.renderFinishedStockReport = () => {
    const root = document.getElementById('tab-finished');
    const state = window.loadViewFilter('finished-stock',{});
    const store = window.ensureStore(), today = window.today();
    const dates = new Map();
    for (const row of [...(store.finishedStockCounts || []),...store.fgStocks]) {
      const day = row.date || window.stockMonthEnd(row.month);
      if (isDay(day) && day<=today) dates.set(day,'Факт');
    }
    for (const month of Object.keys(store.stockClosures || {})) {
      const day = window.stockMonthEnd(month);
      if (day<=today) dates.set(day,'Закрытый месяц');
    }
    for (const month of Object.keys(store.stockMonthFacts || {})) {
      const day = window.stockMonthEnd(month);
      if (day<=today) dates.set(day,'Складская сверка');
    }
    root.innerHTML = `<div class="card finished-stock">
      <div class="card-header"><div><h1>Готовые товары на складах</h1><p class="section-hint">Остатки в штуках</p></div>
        <div class="row-actions">
          ${window.__skosReadOnly ? '' : '<button type="button" class="btn" data-count>Внести факт</button><button type="button" class="btn" data-import>Загрузить CSV</button>'}
          <button type="button" class="btn btn-primary" data-export>Скачать CSV</button>
        </div>
      </div>
      <div class="form-grid finished-filters" data-view-filters>
        <label>Остаток на<select class="select" data-field="date"><option value="">Сегодня · ${dateLabel(today)}</option>
          ${[...dates].sort((a,b)=>b[0].localeCompare(a[0])).map(([date,label])=>
            `<option value="${date}">${dateLabel(date)} · ${label}</option>`).join('')}</select></label>
        <label>Модель / артикул<select class="select" data-field="model"></select></label>
        <label>Цвет<select class="select" data-field="color"></select></label>
        <label>Размер<select class="select" data-field="size"></select></label>
      </div>
      <div class="finished-totals" aria-live="polite"></div>
      <p class="section-hint">Прочерк означает, что количество неизвестно. «Без разбивки» показывает остаток по модели или движения без точного цвета и размера.</p>
      <div data-stock-issues></div>
      <div data-stock-models></div>
    </div>`;
    const field = id => root.querySelector(`[data-field="${id}"]`);
    const setOptions = (id,label,options) => {
      const select = field(id);
      select.replaceChildren(new Option(label,''),...options.map(([value,text])=>new Option(text,value)));
      if (options.some(([value])=>value===state[id])) select.value = state[id];
      else state[id] = '';
    };
    if (dates.has(state.date)) field('date').value = state.date;
    else state.date = '';
    const report = buildReport(field('date').value || today);
    setOptions('model','Все модели',report.models.map(model=>[model.art,model.caption]));
    let visible = [];
    const matchModel = model => !state.model || state.model===model.art;
    function show() {
      const models = report.models.filter(matchModel);
      const variants = models.flatMap(model=>[...model.variants.values()]);
      for (const [id,label] of [['color','Все цвета'],['size','Все размеры']]) {
        const values = new Map();
        for (const row of variants) if (row[id]) values.set(window.normalizeMarketVariant(row[id],id),row[id]);
        setOptions(id,label,[...values].sort((a,b)=>ordered(a[1],b[1])));
      }
      const filtered = Boolean(state.color || state.size);
      const matches = row => ['color','size'].every(id=>!state[id] || window.normalizeMarketVariant(row[id],id)===state[id]);
      visible = models.map(model=>{
        const rows = [...model.variants.values()].filter(matches).sort((a,b)=>ordered(a.color,b.color) || ordered(a.size,b.size));
        return {...model,rows,qty:filtered ? sumKnown(rows) : model.qty};
      }).filter(model=>!filtered || model.rows.length);
      const totals = sumKnown(visible);
      root.querySelector('.finished-totals').innerHTML = [...columns,'Итого, шт.'].map((title,i)=>
        `<div><span>${title}</span><strong>${fmt([...totals,total(totals)][i])}</strong></div>`).join('');
      root.querySelector('[data-stock-models]').innerHTML = visible.map(model=>`<details class="finished-model">
        <summary><span>${esc(model.caption)}</span><span class="finished-model-meta">
          ${model.factDate ? 'Сверка '+dateLabel(model.factDate)+' · ' : ''}${total(model.qty)==null ? 'Нет полного остатка' : fmt(total(model.qty))+' шт.'}</span></summary>
        ${model.review ? '<p class="section-hint">Перемещения или списания требуют сверки разбивки по вариантам.</p>' : ''}
        ${model.rows.length ? `<div class="director-table"><table>
          <thead><tr><th>Цвет</th><th>Размер</th>${[...columns,'Итого'].map(title=>`<th class="stock-qty">${title}</th>`).join('')}</tr></thead>
          <tbody>${model.rows.map(row=>`<tr><td>${esc(row.color || (row.size?'—':'Без разбивки'))}</td>
            <td>${esc(row.size || '—')}</td>${qtyCells(row.qty)}</tr>`).join('')}</tbody>
          <tfoot><tr><th colspan="2">Итого по модели</th>${qtyCells(model.qty)}</tr></tfoot></table></div>` :
          '<p class="section-hint">Остатки по модели пока не внесены.</p>'}
        </details>`).join('') || '<p class="section-hint">По выбранным фильтрам товаров нет.</p>';
      renderIssues(root.querySelector('[data-stock-issues]'),report.issues.filter(issue=>{
        if (state.model && issue.art!==state.model) return false;
        const [color,size] = JSON.parse(issue.variant);
        return (!state.color || state.color===color) && (!state.size || state.size===size);
      }));
      window.saveViewFilter('finished-stock',state);
    }
    for (const filter of root.querySelectorAll('[data-field]')) filter.onchange = () => {
      state[filter.dataset.field] = filter.value;
      if (filter===field('date')) {
        window.saveViewFilter('finished-stock',state);
        window.renderFinishedStockReport();
      } else show();
    };
    root.querySelector('[data-count]')?.addEventListener('click',()=>openCountDialog(state,false));
    root.querySelector('[data-import]')?.addEventListener('click',()=>openCountDialog(state,true));
    root.querySelector('[data-export]').onclick = () => {
      const date = field('date').value || today;
      const rows = visible.flatMap(model=>(model.rows.length ? model.rows : [{color:'',size:'',qty:model.qty}])
        .map(row=>[date,model.articleCode || model.art,model.dirLabel,row.color,row.size,...row.qty,total(row.qty)]));
      download([['Остаток на','Артикул','Модель','Цвет','Размер',...columns,'Итого'],...rows],'SKOS-остатки-'+date);
    };
    show();
  };
})();
