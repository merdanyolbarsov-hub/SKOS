(() => {
  'use strict';

  const {esc, num} = window;
  const places = ['ru','tm','way'];
  const columns = ['РФ','Фабрика','В пути'];
  const displayPlaces = [1,0]; // physical warehouses; transit stays in the accounting ledger
  const displayNames = ['На фабрике','Склад РФ'];
  const number = new Intl.NumberFormat('ru-RU');
  const fmt = value => value == null ? '—' : number.format(value);
  const ordered = (a,b) => a.localeCompare(b,'ru',{numeric:true});
  const compareVariant = (field,a,b) => field==='size' ? window.compareSkosSizes(a,b) : ordered(a,b);
  const dateLabel = date => date.split('-').reverse().join('.');
  const isDay = date => /^\d{4}-\d{2}-\d{2}$/.test(date || '') &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date;
  const fresh = value => places.map(()=>value);
  const add = (a,b) => a.map((qty,i)=>qty+b[i]);
  const total = qty => qty.some(value=>value==null) ? null : qty.reduce((sum,value)=>sum+value,0);
  const physicalTotal = qty => displayPlaces.some(index=>qty[index]==null) ? null : displayPlaces.reduce((sum,index)=>sum+qty[index],0);
  const qtyCells = qty => [...displayPlaces.map(index=>qty[index]),physicalTotal(qty)].map(value=>`<td class="stock-qty">${fmt(value)}</td>`).join('');
  const photoKey = value => String(value||'').trim().toUpperCase().replace(/Ё/g,'Е').replace(/[–—]/g,'-').replace(/\s+/g,' ').replace(/^SKOS[ _-]+/,'SKOS-');
  const modelPhoto = (model) => stockPhotos[photoKey(model.articleCode||model.art)];
  const stockPhotos = {"SKOS-B":"https://mow-basket-cdn-40.geobasket.ru/vol1610/part161073/161073758/images/big/1.webp?picsUpdate=2","SKOS-FK":"https://ir-20.ozone.ru/s3/multimedia-1-a/wc50/22008154582.jpg","SKOS-FKPY":"https://ir-20.ozone.ru/s3/multimedia-1-j/wc50/20327728807.jpg","SKOS-FKY":"https://ir-20.ozone.ru/s3/multimedia-1-7/wc50/20351233951.jpg","SKOS-FKZD":"https://ir-20.ozone.ru/s3/multimedia-1-q/wc50/20733427898.jpg","SKOS-FKZJ":"https://ir-20.ozone.ru/s3/multimedia-1-e/wc50/15324849698.jpg","SKOS-GK":"https://ir-20.ozone.ru/s3/multimedia-1-0/wc50/12351436200.jpg","SKOS-KDYK":"https://ir-20.ozone.ru/s3/multimedia-1-1/wc50/20172908809.jpg","SKOS-KK":"https://ir-20.ozone.ru/s3/multimedia-1-1/wc50/12313040833.jpg","SKOS-MR":"https://ir-20.ozone.ru/s3/multimedia-1-3/wc50/12450908739.jpg","SKOS-RK":"https://ir-20.ozone.ru/s3/multimedia-1-h/wc50/8593311797.jpg","SKOS-RYK":"https://ir-20.ozone.ru/s3/multimedia-1-l/wc50/20176288689.jpg","SKOS-S":"https://ir-20.ozone.ru/s3/multimedia-1-i/wc50/8018265582.jpg","SKOS-SK":"https://ir-20.ozone.ru/s3/multimedia-1-z/wc50/12311944307.jpg","SKOS-SR":"https://ir-20.ozone.ru/s3/multimedia-1-v/wc50/8171802067.jpg","SKOS-TN":"https://basket-26.wbbasket.ru/vol4713/part471365/471365654/images/big/1.webp?picsUpdate=0","SKOS-TR":"https://ir-20.ozone.ru/s3/multimedia-1-e/wc50/10965281738.jpg","SKOS-YN":"https://mow-basket-cdn-15.geobasket.ru/vol4713/part471365/471365653/images/big/1.webp?picsUpdate=0","SKOS-YR":"https://ir-20.ozone.ru/s3/multimedia-1-p/wc50/11683774393.jpg","YR":"https://ir-20.ozone.ru/s3/multimedia-1-p/wc50/11681256553.jpg","SKOS-BR":"https://mow-basket-cdn-18.geobasket.ru/vol3763/part376386/376386136/images/big/1.webp?picsUpdate=0","SKOS-FKJ":"https://mow-basket-cdn-08.geobasket.ru/vol16830/part1683077/1683077226/images/big/1.webp?picsUpdate=0","SKOS-FKK":"https://mow-basket-cdn-12.geobasket.ru/vol5512/part551261/551261830/images/big/1.webp?picsUpdate=0","SKOS-FKZ":"https://mow-basket-cdn-22.geobasket.ru/vol5515/part551563/551563520/images/big/1.webp?picsUpdate=0","SKOS-FKZK":"https://mow-basket-cdn-08.geobasket.ru/vol5515/part551560/551560866/images/big/1.webp?picsUpdate=1","SKOS-KSYR":"https://mow-basket-cdn-54.geobasket.ru/vol12754/part1275445/1275445612/images/big/1.webp?picsUpdate=0","SKOS-KYR":"https://mow-basket-cdn-50.geobasket.ru/vol12780/part1278000/1278000228/images/big/1.webp?picsUpdate=0","SKOS-LB":"https://mow-basket-cdn-26.geobasket.ru/vol4713/part471306/471306564/images/big/1.webp?picsUpdate=0","SKOS-R":"https://mow-basket-cdn-55.geobasket.ru/vol1117/part111761/111761033/images/big/1.webp?picsUpdate=0","SKOS-SH":"https://mow-basket-cdn-26.geobasket.ru/vol5376/part537682/537682344/images/big/1.webp?picsUpdate=0"};
  const stockImage = model => { const src=modelPhoto(model); return src?`<img class="fs-model-photo" src="${esc(src)}" alt="Фото модели ${esc(model.articleCode||model.art)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`:'<span class="fs-model-photo fs-model-placeholder" aria-label="Фото модели не найдено">SKOS</span>'; };
  const key = window.marketplaceArticleKey;
  const variantKey = (color,size) => JSON.stringify([
    window.normalizeMarketVariant(color,'color'),window.normalizeMarketVariant(size,'size')
  ]);
  const unassigned = variantKey('','');
  const records = (store,date,version = Infinity) => (store.finishedStockMoves || []).filter(move=>
    move.date<date || move.date===date && move.version<=version);
  const afterCount = (row,count) => !count || row.date>count.date || row.date===count.date && row.version>count.version;
  const pageSize = 25;

  function stockReportDates(store,today) {
    const dates = new Map();
    const remember = (date,label) => {
      if (isDay(date) && date<=today) dates.set(date,label);
    };
    for (const row of [...(store.finishedStockCounts || []),...store.fgStocks]) {
      remember(row.date || window.stockMonthEnd(row.month),'Фактический остаток');
    }
    for (const month of Object.keys(store.stockMonthFacts || {})) remember(window.stockMonthEnd(month),'Складская сверка');
    for (const month of Object.keys(store.stockClosures || {})) remember(window.stockMonthEnd(month),'Закрытый месяц');
    const year = Number(today.slice(0,4));
    const dated = [...dates.keys(),...store.orders.map(row=>row.date),...(store.finishedStockMoves || []).map(row=>row.date)];
    const start = dated.reduce((first,day)=>isDay(day) && day<=today ? Math.min(first,Number(day.slice(0,4))) : first,year);
    for (let y=start;y<=year;y++) for (let m=1;m<=12;m++) {
      const end = window.stockMonthEnd(`${y}-${String(m).padStart(2,'0')}`);
      if (end>today) break;
      const label = dates.get(end);
      dates.set(end,label ? 'Конец месяца · '+label : 'Конец месяца');
    }
    return dates;
  }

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
    let readBalances;
    const stockKey = product => catalog.resolve(product) || product;
    function remember(product,day) {
      const art = stockKey(product);
      if (day<=date && (!counted.has(art) || day>counted.get(art))) counted.set(art,day);
    }
    for (const row of store.fgStocks) if (row.product && row.month && window.activeFinishedStockCount(store,row,date)) {
      remember(row.product,window.stockMonthEnd(row.month));
    }
    for (const row of historical?.finished || []) remember(row.product,date);
    function asOf(day,version = Infinity) {
      const cacheKey = [day,version].join('/');
      if (!totals.has(cacheKey)) {
        const month = day.slice(0,7);
        const saved = version!==Infinity ? null : day===date && historical ? historical.finished :
          day===window.stockMonthEnd(month) ? closures[month]?.finished : null;
        const map = new Map();
        for (const row of saved || (readBalances ||= window.finishedGoodsByLocationReader(store))(day,version)) {
          if (!row.product) continue;
          const art = stockKey(row.product);
          map.set(art,add(map.get(art) || fresh(0),places.map(place=>num(row[place+'Qty']))));
        }
        const reset=window.finishedStockResetAt(store,day);
        if (!saved) for (const move of records(store,day,version)) {
          if (!move.looseQty || reset && move.version<=reset.version) continue;
          const art = stockKey(move.model);
          const qty = map.get(art) || fresh(0);
          for (const [place,sign] of [[move.from,-1],[move.to,1]]) if (places.includes(place)) qty[places.indexOf(place)] += sign*move.looseQty;
          map.set(art,qty);
        }
        totals.set(cacheKey,map);
      }
      return totals.get(cacheKey);
    }
    return {asOf,counted};
  }

  function changeVariant(changes,art,color,size,place,delta) {
    if (!places.includes(place) || !delta || !color || !size) return;
    if (!changes.has(art)) changes.set(art,new Map());
    const variants=changes.get(art), key=variantKey(color,size);
    const row=variants.get(key) || {color,size,qty:fresh(0)};
    row.qty[places.indexOf(place)] += delta;
    variants.set(key,row);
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
        changeVariant(changes,model,color,size,'ru',(sale ? -1 : 1)*num(posting.qty));
      }
      const start = baseline.get(art)?.date || '';
      const day = window.marketplaceFinanceScope?.localDay(row.operationDate) || '';
      if ((day && (day>date || day<=start)) || (!day && window.stockMonthEnd(period)<=start)) continue;
      if (sold>0 || returned>0) issues.push({report,art,variant,sold:Math.max(0,sold),returned:Math.max(0,returned)});
    }
    return issues;
  }

  function project(model, count, current, atCount, changes) {
    if (!count && !changes?.size) {
      if (current) model.variants.set(unassigned,{color:'',size:'',qty:current});
      model.qty = current || fresh(null);
      return;
    }
    const fact = count?.rows.reduce((sum,row)=>add(sum,row.qty),fresh(0));
    const qty = fact ? fact.map((value,i)=>value+(current?.[i] || 0)-(atCount?.[i] || 0)) : current || fresh(0);
    const variants = new Map();
    for (const row of count?.rows || []) {
      const variant = variantKey(row.color,row.size);
      const known=variants.get(variant);
      if (known) known.qty=add(known.qty,row.qty);
      else variants.set(variant,{color:window.canonicalMarketVariant(row.color,'color'),size:window.canonicalMarketVariant(row.size,'size'),qty:row.qty});
    }
    for (const [key,change] of changes || []) if (!variants.has(key) && change.qty.some(value=>value>0)) {
      variants.set(key,{...change,qty:fresh(0)});
    }
    for (const [variant,row] of variants) {
      const adjusted = [...row.qty];
      const delta = changes?.get(variant)?.qty;
      for (const [i,value] of (delta || []).entries()) {
        if (adjusted[i]+value>=0) adjusted[i] += value;
        else {
          adjusted[i] = null;
          model.review = true;
        }
      }
      model.variants.set(variant,{color:row.color,size:row.size,qty:adjusted});
    }

    // Keep the total for a location even when a movement cannot be distributed across its variants.
    const rows = [...model.variants.entries()].filter(([variant])=>variant!==unassigned).map(([,row])=>row);
    const rest = qty.map((value,i)=> {
      const detailed = rows.reduce((sum,row)=>sum+(row.qty[i] ?? 0),0);
      if (value!=null && value>=detailed) return value-detailed;
      for (const row of rows) row.qty[i] = null;
      model.review = true;
      return value!=null && value>=0 ? value : null;
    });
    if (rest.some(value=>value!==0) || model.variants.has(unassigned)) {
      model.variants.set(unassigned,{color:'',size:'',qty:rest});
    }
    model.qty = qty.map(value=>value!=null && value>=0 ? value : null);
  }

  function buildReport(date) {
    const store = window.ensureStore();
    const canonical = window.canonicalDirectoryModel;
    const consolidated = new Set((store.finishedStockCounts || []).filter(row=>row.mergedModel && row.date<=date &&
      window.activeFinishedStockCount(store,row,date)).map(row=>canonical(row.model)));
    // Project each original stock count before grouping models with different count dates.
    const catalog = catalogFor(date,article=>consolidated.has(canonical(article)) ? canonical(article) : article);
    const month = date.slice(0,7);
    const historical = date===window.stockMonthEnd(month) ? store.stockMonthFacts?.[month] : null;
    const reset=window.finishedStockResetAt(store,date);
    const stock = stockSources(store,date,catalog,historical);
    const baseline = new Map();
    for (const row of store.finishedStockCounts || []) {
      if (row.date>date || historical && row.date!==date || !window.activeFinishedStockCount(store,row,date)) continue;
      const art = catalog.resolve(row.model) || row.model;
      if (!baseline.has(art) || baseline.get(art).date<row.date) baseline.set(art,{date:row.date,version:0,rows:[]});
      if (baseline.get(art).date===row.date) {
        baseline.get(art).rows.push(row);
        baseline.get(art).version=Math.max(baseline.get(art).version,row.stockVersion || 0);
      }
      catalog.get(art);
    }
    for (const [art,day] of stock.counted) {
      if ((baseline.get(art)?.date || '')<day) baseline.set(art,{date:day,rows:null});
    }
    const changes = new Map();
    const issues = reportEvents(store,catalog,date,baseline,changes);
    if (!historical) for (const move of records(store,date)) {
      const art=catalog.resolve(move.model) || move.model;
      if (!afterCount(move,baseline.get(art))) continue;
      const color=window.canonicalMarketVariant(move.color,'color'), size=window.canonicalMarketVariant(move.size,'size');
      const tracked=(move.lots || []).reduce((sum,part)=>sum+part.qty,0);
      const priorToReset=reset && move.version<=reset.version;
      const from=priorToReset ? (move.from==='tm' ? 0 : tracked) : move.exactQty;
      changeVariant(changes,art,color,size,move.from,-from);
      changeVariant(changes,art,color,size,move.to,priorToReset ? tracked : move.qty);
    }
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
      project(model,fact,current.get(model.art) || (reset && !historical ? fresh(0) : undefined),
        fact && stock.asOf(fact.date,historical ? Infinity : fact.version).get(model.art),changes.get(model.art));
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
        options(fields[field],[...choices].sort((a,b)=>compareVariant(field,a[1],b[1])),'Без указания',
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
          row.stockVersion = window.finishedStockMoveVersion(store);
          row.stockGeneration = window.finishedStockResetAt(store,date)?.id;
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
    host.hidden = !issues.length;
    if (!issues.length) return;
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
    host.innerHTML = `<summary><strong>Требует сверки</strong>
      <span class="badge badge-amber">Продажи ${fmt(sold)} · возвраты ${fmt(returned)}</span></summary>
      <p class="section-hint">Продажи без привязки к складу и возвраты без подтверждения приёмки в остатки не входят.</p>
      <div data-stock-pages></div><div class="director-table director-scroll"><table><thead><tr><th>Период</th><th>Площадка</th><th>Аккаунт</th><th>Продажи, шт.</th><th>Возвраты, шт.</th></tr></thead>
      <tbody></tbody></table></div>
      <button type="button" class="btn" onclick="tab('rep')">Открыть отчёты МП</button>`;
    const reports = [...byReport.values()].sort((a,b)=>window.reportPeriod(b.report).localeCompare(window.reportPeriod(a.report)));
    const body = host.querySelector('tbody');
    const pages = host.querySelector('[data-stock-pages]');
    window.paginateRows(pages,reports,entries=>{
      body.innerHTML = entries.map(({report,sold,returned})=>`<tr><td>${esc(window.reportPeriod(report))}</td><td>${esc(report.mp)}</td>
          <td>${esc(window.db.orgs.find(org=>org.id===report.org)?.name || report.org)}</td>
          <td>${fmt(sold)}</td><td>${fmt(returned)}</td></tr>`).join('');
    },pageSize);
  }

  function sumKnown(rows) {
    return places.map((_,i)=>{
      const known = rows.map(row=>row.qty[i]).filter(qty=>qty!=null);
      return known.length ? known.reduce((sum,value)=>sum+value,0) : null;
    });
  }

  function moveCapacity(model,color,size,place) {
    const index=places.indexOf(place), limit=model?.qty[index] || 0;
    const exact=model?.variants.get(variantKey(color,size))?.qty[index] || 0;
    const loose=model?.variants.get(unassigned)?.qty[index] || 0;
    return {exact,loose,available:Math.min(limit,exact+loose),source:limit};
  }

  function openStockMovement(store,kind,selected) {
    if (window.__skosReadOnly) return;
    const date=window.today(), from=kind==='send' ? 'tm' : 'ru', to=kind==='send' ? 'way' : 'mp';
    if (window.stockClosingLock(date)) return alert('Склад закрыт. Выберите открытый день для операции.');
    const title=kind==='send' ? 'Отправить с Фабрики в РФ' : 'Отгрузить со склада РФ на МП';
    const report=buildReport(date);
    const dialog=document.createElement('dialog');
    dialog.className='card report-column-dialog finished-move-dialog';
    dialog.setAttribute('aria-labelledby','finished-move-title');
    dialog.innerHTML=`<h2 id="finished-move-title">${title}</h2>
      ${kind==='market' ? '<p class="section-hint">Используйте для фиксации оптовой поставки со склада РФ на склад маркетплейса (FBO). Заказы FBS загружаются по API. Списание со склада РФ проверяйте по продажам, привязанным к складским партиям.</p>' : ''}
      <form>
      <label>Модель<select class="select" name="model" required></select></label>
      <label>Цвет<select class="select" name="color" required></select></label>
      <label>Размер<select class="select" name="size" required></select></label>
      <label>Количество, шт.<input class="input" name="qty" type="number" min="1" step="1" required></label>
      <p class="section-hint" data-available aria-live="polite"></p><p class="text-red" role="alert"></p>
      <div class="row-actions"><button class="btn btn-primary" type="submit">${kind==='send' ? 'Отправить' : 'Отгрузить'}</button>
      <button class="btn" type="button" data-cancel>Отмена</button></div></form>`;
    const form=dialog.querySelector('form'), fields=form.elements;
    const fill=(field,placeholder,items,preferred = '')=>{
      fields[field].replaceChildren(new Option(placeholder,''),...items.map(([id,label])=>new Option(label,id)));
      if (items.some(([id])=>id===preferred)) fields[field].value=preferred;
    };
    const models=window.directoryModels(date).filter(model=>!model.arch && window.canonicalDirectoryModel(model.art)===model.art);
    const balance=new Map(report.models.map(model=>[model.art,model]));
    fill('model','Выберите модель',models.map(model=>[model.art,window.directoryModelCaption(model)]).sort((a,b)=>ordered(a[1],b[1])),selected.model);
    for (const [field,key,label] of [['color','dictColors','Выберите цвет'],['size','dictSizes','Выберите размер']]) {
      const options=window.directoryRows(key,date).filter(row=>!row.arch).map(row=>[row.name,row.dirLabel])
        .sort((a,b)=>compareVariant(field,a[1],b[1]));
      const preferred=options.find(([value])=>window.normalizeMarketVariant(value,field)===selected[field]);
      fill(field,label,options,preferred?.[0]);
    }
    const hint=dialog.querySelector('[data-available]'), warning=dialog.querySelector('[role=alert]');
    function showAvailable() {
      const {available,exact,source}=moveCapacity(balance.get(fields.model.value),fields.color.value,fields.size.value,from);
      const chosen=fields.model.value && fields.color.value && fields.size.value;
      hint.textContent = fields.model.value ? (from==='tm' ? 'Фабрика' : 'Склад РФ')+' · '+fmt(source)+' шт.'+
        (chosen ? ' · доступно к операции '+fmt(available)+' шт.'+(available>exact ? ' · часть без разбивки будет отнесена к выбранному цвету и размеру' : '') : '') : '';
      fields.qty.max=chosen ? available : 0;
      form.querySelector('[type=submit]').disabled=!chosen || !available;
    }
    for (const field of ['model','color','size']) fields[field].onchange=showAvailable;
    dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
    dialog.onclose=()=>dialog.remove();
    form.onsubmit=event=>{
      event.preventDefault();
      if (window.__skosReadOnly || store!==window.ensureStore() || !dialog.open) return;
      const {model,color,size,qty:value}=Object.fromEntries(new FormData(form)), qty=Number(value);
      if (!models.some(row=>row.art===model) || !color || !size) return;
      const current=buildReport(date).models.find(row=>row.art===model);
      const {exact,available,source}=moveCapacity(current,color,size,from);
      if (!Number.isSafeInteger(qty) || qty<=0 || qty>available) {warning.textContent='Доступно '+fmt(available)+' шт. Обновите количество.';return;}
      const error=window.recordFinishedStockMove(store,{date,model,from,to,color,size,qty,exactQty:Math.min(exact,qty)},null,source);
      if (error) {warning.textContent=error;return;}
      dialog.close();
      window.renderFinishedStockReport();
    };
    showAvailable();
    document.body.append(dialog);
    dialog.showModal();
  }

  function transitRows(store,date,models) {
    const known=window.finishedStockShipments(store,date);
    const pending=[...known];
    const shippedByModel = new Map();
    for (const row of known) {
      const sent = shippedByModel.get(row.model) || {qty:0,variants:new Map()};
      const key = variantKey(row.color,row.size);
      sent.qty += row.qty;
      sent.variants.set(key,(sent.variants.get(key) || 0)+row.qty);
      shippedByModel.set(row.model,sent);
    }
    for (const model of models) {
      const shipments = shippedByModel.get(model.art);
      let left=(model.qty[2] || 0)-(shipments?.qty || 0);
      if (left<=0) continue;
      for (const [key,row] of model.variants) {
        const documented=shipments?.variants.get(key) || 0;
        const qty=Math.min(left,Math.max(0,(row.qty[2] || 0)-documented));
        if (!qty) continue;
        pending.push({model:model.art,color:row.color,size:row.size,qty});
        left-=qty;
      }
    }
    return pending;
  }

  function drawTransit(host,store,date,models) {
    const rows=transitRows(store,date,models).sort((a,b)=>ordered(a.model,b.model) ||
      ordered(a.color,b.color) || window.compareSkosSizes(a.size,b.size));
    host.hidden=!rows.length;
    if (!rows.length) return false;
    const today=window.today(), editable=!window.__skosReadOnly && date===today && !window.stockClosingLock(today);
    const name=window.directoryModelLookup();
    const colors = new Map(window.directoryRows('dictColors',date).map(row=>[row.name,row.dirLabel]));
    const sizes = new Map(window.directoryRows('dictSizes',date).map(row=>[row.name,row.dirLabel]));
    const units = rows.reduce((sum,row)=>sum+row.qty,0);
    host.innerHTML=`<summary><strong>Ожидают приёмки на склад РФ</strong><span class="badge badge-blue">${fmt(units)} шт.</span></summary>
      <div data-stock-pages></div><div class="director-table director-scroll"><table><thead><tr>
      <th>Модель</th><th>Цвет</th><th>Размер</th><th class="num">Кол-во</th><th>Дата отправки</th><th>Срок</th>${editable ? '<th>Действие</th>' : ''}
      </tr></thead><tbody></tbody></table></div>`;
    const body = host.querySelector('tbody');
    const pages = host.querySelector('[data-stock-pages]');
    let shown = [];
    window.paginateRows(pages,rows,page=>{
      shown = page;
      body.innerHTML = page.map((row,index)=>{
        const days=row.date ? Math.max(0,Math.round((Date.parse(date)-Date.parse(row.date))/86400000)) : null;
        const model=name(row.model,date);
        const color=window.canonicalMarketVariant(row.color,'color'), size=window.canonicalMarketVariant(row.size,'size');
        return `<tr><td>${esc(model ? window.directoryModelCaption(model) : row.model)}</td><td>${esc(colors.get(color) || color || '—')}</td>
          <td>${esc(sizes.get(size) || size || '—')}</td><td class="num">${fmt(row.qty)} шт.</td><td>${row.date ? dateLabel(row.date) : '—'}</td>
          <td>${days==null ? 'По фактическому остатку' : 'В пути: '+days+' дн.'}</td>
          ${editable ? '<td><button class="btn" type="button" data-arrive="'+index+'">✓ Принять в РФ</button></td>' : ''}</tr>`;
      }).join('');
    },pageSize);
    host.onclick=event=>{
      const button=event.target.closest('[data-arrive]');
      if (!button || window.__skosReadOnly || store!==window.ensureStore() || button.disabled) return;
      const row=shown[Number(button.dataset.arrive)];
      const current=buildReport(today).models;
      const fresh=transitRows(store,today,current).find(candidate=>row.id ? candidate.id===row.id :
        !candidate.id && candidate.model===row.model && variantKey(candidate.color,candidate.size)===variantKey(row.color,row.size));
      if (!fresh || fresh.qty!==row.qty) {host.closest('dialog')?.close();window.renderFinishedStockReport();return;}
      button.disabled=true;
      const source=current.find(model=>model.art===row.model)?.qty[2] || 0;
      const error=window.recordFinishedStockMove(store,{date:today,model:row.model,from:'way',to:'ru',color:row.color,size:row.size,
        qty:row.qty,exactQty:row.color && row.size ? row.qty : 0},row.id ? row : null,source);
      if (error) {alert(error);button.disabled=false;return;}
      host.closest('dialog')?.close();
      window.renderFinishedStockReport();
    };
    return true;
  }

  function resetManualStock(store) {
    const date=window.today();
    if (window.__skosReadOnly || store!==window.ensureStore() || window.stockClosingLock(date)) return;
    const activeManual=window.finishedStockShipments(store,date).some(row=>row.looseQty || row.manual?.length);
    if (activeManual) return alert('Сначала примите отправки, созданные из ручного остатка. Затем можно очистить старые остатки.');
    if (!confirm('Очистить ранее введённые вручную остатки с сегодняшнего дня? Принятые производственные партии и история сохранятся.')) return;
    (store.finishedStockResets ||= []).push({date,id:crypto.randomUUID(),version:window.finishedStockMoveVersion(store)});
    window.save(true);
    window.renderFinishedStockReport();
  }

  window.renderFinishedStockReport = () => {
    const root = document.getElementById('tab-finished');
    const state = window.loadViewFilter('finished-stock',{});
    const store = window.ensureStore(), today = window.today();
    const dates = stockReportDates(store,today);
    const monthEnd = window.stockMonthEnd(today.slice(0,7));
    if (!dates.has(state.date)) state.date = '';
    const date = state.date || today;
    const period = date.slice(0,7);
    const canCount = !window.__skosReadOnly && !window.stockClosingLock(date);
    const canMove = canCount && date===today;
    const operational=date===today && state.stockSource!=='physical';
    const viewNames=operational?['На фабрике','Склад РФ · доступно FBS']:displayNames;
    const openModels = new Set([...root.querySelectorAll('[data-stock-model][open]')].map(row=>row.dataset.stockModel));
    const issuesOpen = root.querySelector('[data-stock-issues]')?.open;
    const showOptions = [['','Все модели'],['positive','С остатком'],['zero','Нулевой остаток'],['unknown','Есть неизвестный остаток']];
    if (!showOptions.some(([value])=>value===state.availability)) state.availability = '';
    if (!['','tm','ru'].includes(state.warehouse)) state.warehouse='';
    root.innerHTML = `<div class="card finished-stock fs-visual">
      <div class="card-header finished-header">
        <div><div class="fs-eyebrow">SKOS FINANCE / СКЛАДСКОЙ УЧЁТ</div><h1>Остатки готовых товаров</h1><p class="section-hint">На ${dateLabel(date)}${state.date ? ' · '+esc(dates.get(date)) : ''}${date===today && monthEnd>today ? ' · конец месяца '+dateLabel(monthEnd) : ''}</p></div>
        <div class="row-actions finished-commands">
          ${canCount ? '<button type="button" class="btn btn-primary" data-count>Внести остаток</button>' : ''}
          ${canMove ? '<button type="button" class="btn" data-move="send">Отправить в РФ</button><button type="button" class="btn" data-move="market">Отгрузить на МП</button>' : ''}
          <details class="finished-tools"><summary>Ещё</summary><div class="finished-tool-list">
            <button type="button" class="btn" data-export-summary>Скачать остатки по складам</button>
            ${!operational?'<button type="button" class="btn" data-export>Скачать полный учётный CSV</button>':''}
            <button type="button" class="btn" data-receive>Приёмка на склад РФ</button>
            ${canCount ? '<button type="button" class="btn" data-import>Загрузить CSV</button>' : ''}
            ${canMove ? '<button type="button" class="btn btn-danger" data-reset-stock>Очистить ручные остатки</button>' : ''}
          </div></details>
        </div>
      </div>
      <div class="row-actions" style="margin:10px 0">${date===today?`<button type="button" class="btn ${operational?'btn-primary':''}" data-stock-source="available">Доступно к продаже (РФ)</button><button type="button" class="btn ${!operational?'btn-primary':''}" data-stock-source="physical">Физическая инвентаризация</button>`:''}</div><div class="finished-totals fs-warehouse-totals" aria-live="polite"></div>
      <p class="fs-scope-note">${operational?'Склад РФ: единый доступный FBS из отчётов площадок, без дублей и резервов. Фабрика — ручной факт. Это не инвентаризация.':'Итоги физических остатков: фабрика + склад РФ. Остатки маркетплейсов учитываются отдельно.'}</p><p class="section-hint" data-cards-status>${operational?'Загружаем остатки FBS в карточки…':''}</p>
      <details class="finished-panel finished-issues" data-stock-issues hidden ${issuesOpen ? 'open' : ''}></details>
      <div class="finished-list-heading"><h2>Ассортимент</h2><span class="section-hint" data-stock-count aria-live="polite"></span></div>
      <div class="form-grid finished-filters" data-view-filters>
        <label>Поиск товара<input type="search" class="input" data-field="query" placeholder="Артикул или название" value="${esc(state.query || '')}"></label>
        <label>Дата остатка<select class="select" data-field="date"><option value="">Сегодня · ${dateLabel(today)}</option>
          ${monthEnd>today ? `<option disabled value="${monthEnd}">${dateLabel(monthEnd)} · конец месяца (ещё не наступил)</option>` : ''}
          ${[...dates].sort((a,b)=>b[0].localeCompare(a[0])).map(([day,label])=>
            `<option value="${day}">${dateLabel(day)} · ${label}</option>`).join('')}</select></label>
        <label>Модель / артикул<select class="select" data-field="model"></select></label>
        <label>Цвет<select class="select" data-field="color"></select></label>
        <label>Размер<select class="select" data-field="size"></select></label>
        <label>Наличие на складе<select class="select" data-field="warehouse"><option value="">Все склады</option><option value="tm">На фабрике</option><option value="ru">Склад РФ</option></select></label>
        <label>Наличие<select class="select" data-field="availability">${showOptions.map(([value,label])=>
          `<option value="${value}" ${value===state.availability ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      </div>
      <div class="finished-list-tools"><p class="section-hint">Прочерк означает, что остаток неизвестен. «Без разбивки» — количество без указания цвета и размера.</p>
        <button type="button" class="btn" data-clear-filters hidden>Сбросить фильтры</button></div>
      <div data-model-pages></div>
      <div data-stock-models class="fs-model-grid"></div>
      <section class="fs-cost-footer" aria-label="Себестоимость остатков"><div><h2>Себестоимость остатков</h2><p>Рассчитаем после ввода и сверки новых себестоимостей.</p></div><div><strong>— ₽</strong><small>Расчёт пока не подключён</small></div></section>
    </div>`;
    const field = id => root.querySelector(`[data-field="${id}"]`);
    const setOptions = (id,label,options) => {
      const select = field(id);
      select.replaceChildren(new Option(label,''),...options.map(([value,text])=>new Option(text,value)));
      if (options.some(([value])=>value===state[id])) select.value = state[id];
      else state[id] = '';
    };
    field('date').value = state.date;
    const physicalReport = buildReport(date);
    let report=physicalReport;
    if(operational)report={...physicalReport,models:physicalReport.models.map(m=>({...m,qty:[null,m.qty[1],m.qty[2]],variants:new Map([...m.variants].map(([k,v])=>[k,{...v,qty:[null,v.qty[1],v.qty[2]]}]))}))};
    field('warehouse').value=state.warehouse;
    setOptions('model','Все модели',report.models.map(model=>[model.art,model.caption]));
    let visible = [];
    const modelsHost = root.querySelector('[data-stock-models]');
    const clear = root.querySelector('[data-clear-filters]');
    const filterFields = ['query','model','color','size','warehouse','availability'];
    const selected = () => ({...state,model:state.model || (visible.length===1 ? visible[0].art : '')});
    const matchesAvailability = qty => {
      if(state.warehouse && !(qty[places.indexOf(state.warehouse)]>0)) return false;
      return state.availability==='positive' ? displayPlaces.some(index=>qty[index]>0) :
        state.availability==='zero' ? physicalTotal(qty)===0 : state.availability==='unknown' ? displayPlaces.some(index=>qty[index]==null) : true;
    };
    let modelSearch = new Map(report.models.map(model=>[model.art,key([model.art,model.articleCode,model.dirLabel].join(' ')).replace(/ё/g,'е')]));
    function show() {
      const query = key(state.query).replace(/ё/g,'е').split(' ').filter(Boolean);
      const models = report.models.filter(model=>(!state.model || state.model===model.art) &&
        query.every(word=>modelSearch.get(model.art).includes(word)));
      const variants = models.flatMap(model=>[...model.variants.values()]);
      for (const [id,label] of [['color','Все цвета'],['size','Все размеры']]) {
        const values = new Map();
        for (const row of variants) if (row[id]) values.set(window.normalizeMarketVariant(row[id],id),row[id]);
        setOptions(id,label,[...values].sort((a,b)=>compareVariant(id,a[1],b[1])));
      }
      const filtered = Boolean(state.color || state.size);
      const matches = row => ['color','size'].every(id=>!state[id] || window.normalizeMarketVariant(row[id],id)===state[id]);
      visible = models.map(model=>{
        const rows = [...model.variants.values()].filter(matches)
          .sort((a,b)=>ordered(a.color,b.color) || window.compareSkosSizes(a.size,b.size));
        return {...model,rows,qty:filtered ? sumKnown(rows) : model.qty};
      }).filter(model=>(!filtered || model.rows.length) && matchesAvailability(model.qty));
      const constrained = filterFields.some(id=>state[id]);
      clear.hidden = !constrained;
      root.querySelector('[data-stock-count]').textContent = `${fmt(visible.length)} из ${fmt(report.models.length)}`;
      const totals = sumKnown(visible);
      root.querySelector('.finished-stock .finished-totals').innerHTML = [...viewNames,operational?'Итого по известным складам':'Итого по складам'].map((title,i)=> {
        const place=displayPlaces[i], qty=place==null ? physicalTotal(totals) : totals[place];
        const partialQty = qty!=null && visible.some(model=>place==null ? physicalTotal(model.qty)==null : model.qty[place]==null);
        const sub = ['Физический склад производства',operational?'Доступное количество из Ozon / WB / Яндекс':'Физический склад РФ',operational?'Фабрика + доступно на складе РФ (если оба известны)':'Фабрика + склад РФ'][i];
        const icons=['🏭','📦','▦'];
        return `<div class="fs-warehouse-card fs-warehouse-${i}"><span class="fs-warehouse-label"><i aria-hidden="true">${icons[i]}</i>${title}</span><strong>${qty==null ? '—' : fmt(qty)+' <small>шт.</small>'}</strong>
          <small>${qty==null ? 'Нет подтверждённого количества' : partialQty ? 'Количество по известным остаткам' : sub}</small></div>`;
      }).join('');
      window.paginateRows(root.querySelector('[data-model-pages]'),visible,page=>{
        modelsHost.innerHTML = page.map(model=>{
          const sizes=[...new Set(model.rows.map(row=>row.size).filter(Boolean))].sort(window.compareSkosSizes);
          const colors=[...new Set(model.rows.map(row=>row.color).filter(Boolean))];
          return `<details class="finished-model fs-model-card" data-stock-model="${esc(model.art)}" ${openModels.has(model.art) ? 'open' : ''}>
          <summary><span class="fs-model-head">${stockImage(model)}<span class="finished-model-name"><strong>${esc(model.articleCode || model.art)}</strong>
            ${model.dirLabel && model.dirLabel!==(model.articleCode||model.art) ? `<small>${esc(model.dirLabel)}</small>` : ''}
            ${model.review ? '<span class="badge badge-amber">На сверку</span>' : ''}</span></span>
          <span class="fs-model-stats">${displayPlaces.map((index,i)=>`<span class="fs-model-place fs-place-${i}"><small>${viewNames[i]}</small><strong>${fmt(model.qty[index])}${model.qty[index]==null?'':' шт.'}</strong></span>`).join('')}
            <span class="fs-model-place fs-model-total"><small>Итого</small><strong>${fmt(physicalTotal(model.qty))}${physicalTotal(model.qty)==null?'':' шт.'}</strong></span></span>
          <span class="fs-size-chips" aria-label="Размеры справочника">${sizes.slice(0,8).map(size=>`<small>${esc(size)}</small>`).join('')}${sizes.length>8?`<small>+${sizes.length-8}</small>`:''}${!sizes.length?'<small>Размеры не указаны</small>':''}</span>
          <span class="fs-model-more">Цвета и размеры <small>${fmt(colors.length)} цветов · ${fmt(sizes.length)} размеров</small></span></summary>
          </details>`;
        }).join('') || '<p class="section-hint">По выбранным фильтрам товаров нет.</p>';
        modelsHost.querySelectorAll('.fs-model-photo[src]').forEach(img=>img.addEventListener('error',()=>{const placeholder=document.createElement('span');placeholder.className='fs-model-photo fs-model-placeholder';placeholder.textContent='SKOS';img.replaceWith(placeholder);},{once:true}));
        for (const [i,panel] of [...modelsHost.querySelectorAll('[data-stock-model]')].entries()) {
          const model = page[i];
          const mount = () => {
            if (panel.querySelector('.finished-model-body')) return;
            const body = document.createElement('div');
            body.className = 'finished-model-body';
            body.innerHTML = `${model.review ? '<p class="section-hint">Перемещения или списания требуют сверки разбивки по вариантам.</p>' : ''}
              ${model.factDate ? `<p class="section-hint">Последний учтённый факт · ${dateLabel(model.factDate)}</p>` : ''}
              ${canCount && !operational && !model.arch ? '<button type="button" class="btn" data-model-count>Внести остаток по модели</button>' : ''}
              ${model.rows.length ? `<div data-stock-pages></div><div class="director-table"><table>
              <thead><tr><th>Цвет</th><th>Размер</th>${[...viewNames,'Итого'].map(title=>`<th class="stock-qty">${title} (шт.)</th>`).join('')}</tr></thead>
              <tbody></tbody><tfoot><tr><th colspan="2">Итого по модели</th>${qtyCells(model.qty)}</tr></tfoot></table></div>` :
              '<p class="section-hint">Остатки по модели пока не внесены.</p>'}`;
            panel.append(body);
            body.querySelector('[data-model-count]')?.addEventListener('click',()=>openCountDialog({...state,model:model.art},false));
            if (!model.rows.length) return;
            const table = body.querySelector('tbody');
            window.paginateRows(body.querySelector('[data-stock-pages]'),model.rows,rows=>{
              table.innerHTML = rows.map(row=>`<tr><td>${esc(row.color || (row.size?'—':'Без разбивки'))}</td>
              <td>${esc(row.size || '—')}</td>${qtyCells(row.qty)}</tr>`).join('');
            },pageSize);
          };
          if (panel.open) mount();
          panel.ontoggle = () => {
            if (!panel.isConnected) return;
            if (panel.open) {openModels.add(model.art);mount();}
            else openModels.delete(model.art);
          };
        }
      },pageSize);
      const visibleModels = constrained ? new Set(visible.map(row=>row.art)) : null;
      renderIssues(root.querySelector('[data-stock-issues]'),report.issues.filter(issue=>{
        if (visibleModels && !visibleModels.has(issue.art)) return false;
        const [color,size] = JSON.parse(issue.variant);
        return (!state.color || state.color===color) && (!state.size || state.size===size);
      }));
      window.saveViewFilter('finished-stock',state);
    }
    for (const filter of root.querySelectorAll('select[data-field]')) filter.onchange = () => {
      state[filter.dataset.field] = filter.value;
      if (filter===field('date')) {
        window.saveViewFilter('finished-stock',state);
        window.renderFinishedStockReport();
      } else show();
    };
    field('query').oninput = event => {state.query=event.target.value;show();};
    clear.onclick = () => {
      for (const fieldName of filterFields) state[fieldName] = field(fieldName).value = '';
      show();
    };
    root.querySelector('[data-count]')?.addEventListener('click',()=>openCountDialog(selected(),false));
    root.querySelector('[data-import]')?.addEventListener('click',()=>openCountDialog(state,true));
    for (const button of root.querySelectorAll('[data-move]')) {
      button.onclick=()=>openStockMovement(store,button.dataset.move,selected());
    }
    root.querySelector('[data-reset-stock]')?.addEventListener('click',()=>resetManualStock(store));
    root.querySelector('[data-receive]').onclick = () => {
      const dialog=document.createElement('dialog');
      dialog.className='card report-column-dialog fs-receive-dialog';
      dialog.innerHTML='<h2>Приёмка на склад РФ</h2><p class="section-hint">Служебная операция по ранее отправленным партиям; остаток склада изменяется только после фактического приёма.</p><details class="finished-panel finished-transit" open></details><p data-no-receive class="section-hint" hidden>Нет зарегистрированных партий для приёмки.</p><button type="button" class="btn" data-close>Закрыть</button>';
      document.body.append(dialog);
      if(!drawTransit(dialog.querySelector('details'),store,date,report.models)) dialog.querySelector('[data-no-receive]').hidden=false;
      dialog.querySelector('[data-close]').onclick=()=>dialog.close();
      dialog.onclose=()=>dialog.remove();
      dialog.showModal();
    };
    root.querySelector('[data-export-summary]').onclick = () => {
      const rows=visible.flatMap(model=>(model.rows.length?model.rows:[{color:'',size:'',qty:model.qty}]).map(row=>[date,model.articleCode||model.art,model.dirLabel,row.color,row.size,...displayPlaces.map(index=>row.qty[index]),physicalTotal(row.qty)]));
      download([['Остаток на','Артикул','Модель','Цвет','Размер','Фабрика',operational?'Склад РФ доступно FBS':'Склад РФ','Итого по складам'],...rows],(operational?'SKOS-доступно-РФ-':'SKOS-физические-склады-')+date);
    };
    if(!operational)root.querySelector('.finished-stock [data-export]').onclick = () => {
      const date = field('date').value || today;
      const rows = visible.flatMap(model=>(model.rows.length ? model.rows : [{color:'',size:'',qty:model.qty}])
        .map(row=>[date,model.articleCode || model.art,model.dirLabel,row.color,row.size,...row.qty,total(row.qty)]));
      download([['Остаток на','Артикул','Модель','Цвет','Размер',...columns,'Итого'],...rows],'SKOS-остатки-'+date);
    };
    for(const button of root.querySelectorAll('[data-stock-source]'))button.onclick=()=>{state.stockSource=button.dataset.stockSource;window.saveViewFilter('finished-stock',state);window.renderFinishedStockReport();};
    show();
    if(date===today) window.mountVerifiedStock?.(root,'own', operational?result=>{
      if(!modelsHost.isConnected||!window.projectOwnStockCards)return;
      report={...physicalReport,models:window.projectOwnStockCards(physicalReport.models,result.rows,{modelKey:key,variantKey,canonical:window.canonicalDirectoryModel})};
      report.models.sort((a,b)=>ordered(a.caption||a.art,b.caption||b.art));
      modelSearch=new Map(report.models.map(model=>[model.art,key([model.art,model.articleCode,model.dirLabel].join(' ')).replace(/ё/g,'е')]));
      setOptions('model','Все модели',report.models.map(model=>[model.art,model.caption||model.art]));
      root.querySelector('[data-cards-status]').textContent=result.rows.length?'Карточки используют проверенный доступный FBS. Источник и дата среза — в таблице выше.':'Нет подтверждённых FBS-данных; прочерк не означает ноль.';
      show();
    }:undefined);
  };
})();
