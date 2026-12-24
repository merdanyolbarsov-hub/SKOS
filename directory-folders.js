(() => {
  const renderRecords = window.renderDictTab;
  const norm = value => String(value || '').trim().toLocaleLowerCase('ru');
  const validMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
  const monthOf = value => String(value || '').slice(0,7);
  window.directoryMonth = value => {
    const month = monthOf(value || window.curPer());
    return validMonth(month) ? month : monthOf(window.today());
  };
  let editingMonth = '';
  window.directoryEditingMonth = () => editingMonth || window.directoryMonth();

  function stateAt(record, base, period, field, locked = window.db.locked) {
    const history = record[field];
    if (locked?.[period] && history?.closed?.[period]) return history.closed[period];
    const state = {...base, ...history?.initial};
    for (const month of Object.keys(history?.changes || {}).sort()) {
      if (month > period) break;
      Object.assign(state, history.changes[month]);
    }
    return state;
  }

  window.directoryCanChange = period => !window.__skosReadOnly && validMonth(period) && !window.db.locked?.[period];
  function changeState(record, base, period, changes, field = 'directoryHistory') {
    if (!window.directoryCanChange(period)) return false;
    const history = record[field] ||= {initial:base,changes:{},closed:{}};
    for (const [month, locked] of Object.entries(window.db.locked || {})) {
      if (locked && month >= period && !history.closed[month]) history.closed[month] = stateAt(record,base,month,field);
    }
    history.changes[period] = {...history.changes[period],...changes};
    return true;
  }

  const rowBase = row => ({label:row.name,arch:Boolean(row.arch),exists:true});
  window.directoryRecordView = (row, date) => {
    const state = stateAt(row,rowBase(row),window.directoryMonth(date),'directoryHistory');
    return {...row, ...state.details, dirLabel:state.label, arch:state.arch, dirExists:state.exists};
  };
  window.updateDirectoryRecord = (row, period, changes, isNew = false) =>
    changeState(row,{...rowBase(row),exists:!isNew},period,changes);

  window.directoryReopen = period => {
    const store = window.ensureStore();
    const rows = [...window.db.orgs, ...window.db.cashWallets, ...window.db.ddsCats,
      ...Object.values(store).filter(Array.isArray).flat(), ...Object.values(store.directoryModels || {}),
      ...Object.values(store.marketVariantAliases || {})];
    for (const row of rows) {
      if (row?.directoryHistory?.closed) delete row.directoryHistory.closed[period];
      if (row?.bankHistory?.closed) delete row.bankHistory.closed[period];
      if (row?.folderHistory?.closed) delete row.folderHistory.closed[period];
      if (row?.articleLinkHistory?.closed) delete row.articleLinkHistory.closed[period];
    }
  };

  function records(store, folder) {
    if (folder.key === 'ddsCats' || folder.key === 'cashWallets') return window.db[folder.key] || [];
    return store[folder.key] || [];
  }
  const groups = [
    ['dds','ddsCats','Статьи ДДС'], ['opiu','dictOpiuArticles','Статьи ОПиУ'],
    ['ctrs','contractors','Контрагенты'], ['staff','staffList','Сотрудники'],
    ['taxes','dictTaxTypes','Виды налогов'], ['cats','dictMatCats','Категории сырья'],
    ['units','dictUnits','Единицы измерения'], ['sups','dictSuppliers','Поставщики'],
    ['sizes','dictSizes','Размерный ряд'], ['colors','dictColors','Цвета'],
    ['cash','cashWallets','Кассы ДДС'], ['materials','materials','Материалы и услуги'],
    ['tradeParties','tradeParties','Контрагенты купли-продажи']
  ];

  const destinations = new Map([
    ['', 'Только справочник'],
    ['orgs', 'Сводка и учёт → Юрлицо'],
    ['banks', 'Справочники → Банковские счета ДДС → Банк'],
    ['ddsCats', 'ДДС → Статья'],
    ['dictOpiuArticles', 'Расходы → Статья ОПиУ'],
    ['contractors', 'Поставщики и ОС → Контрагент'],
    ['tradeParties', 'Купля-продажа → Контрагент'],
    ['staffList', 'Зарплатная ведомость → Сотрудник'],
    ['dictTaxTypes', 'Налоги → Вид налога'],
    ['dictMatCats', 'Запасы → Категория сырья'],
    ['stockInputs', 'Запасы → Материалы / услуги'],
    ['dictUnits', 'Запасы → Единица измерения'],
    ['dictSuppliers', 'Запасы → Поставщик'],
    ['models', 'Запасы и производство → Модель'],
    ['marketplaceArticles', 'Каталог и импорт МП → Артикулы товаров'],
    ['dictSizes', 'Товары → Размер'],
    ['dictColors', 'Товары → Цвет']
  ]);
  const originalPurpose = folder => typeof folder.usage === 'string'
    ? (destinations.has(folder.usage) ? folder.usage : '')
    : (/банк|расч[её]тн[а-яё]*\s+сч[её]т/i.test(folder.title || '') ? 'banks' : '');
  const folderState = (folder, period, locked) => stateAt(folder,{
    label:folder.title, usage:originalPurpose(folder), arch:false, exists:true
  },period,'folderHistory',locked);
  window.directoryPurpose = (folder, date) => folderState(folder,window.directoryMonth(date)).usage;
  window.directoryFolderActive = (folder,date) => {
    const state = folderState(folder,window.directoryMonth(date));
    return state.exists && !state.arch && !window.db.erp?.dictFolderSettings?.[folder.id]?.removed;
  };

  const legalState = (row, period) => stateAt(row,{
    label:row.name, exists:true,
    arch:Boolean(row.archived && (!row.closedYear || Number(period.slice(0,4)) > row.closedYear))
  },period,'directoryHistory');
  const bankBase = row => ({label:row.bank, arch:Boolean(row.walletArchived), exists:true});
  const bankState = (row, period) => stateAt(row,bankBase(row),period,'bankHistory');
  window.getBankWallets = date => {
    const period = window.directoryMonth(date);
    return (window.db.orgs || []).filter(row => !row.directoryOnly).map(row => {
      const bank = bankState(row,period);
      const org = legalState(row,period);
      return {id:row.id,name:org.label + ' (' + bank.label + ')',cur:'RUB',bank:bank.label,legalName:org.label,
        arch:bank.arch || !bank.exists || org.arch || !org.exists};
    });
  };
  const cashWallets = window.getCashWallets;
  window.getCashWallets = date => cashWallets().map(row => {
    const view = window.directoryRecordView(row,date);
    return {...view,name:view.dirLabel,arch:view.arch || !view.dirExists};
  });
  window.directoryWallets = date => [...window.getBankWallets(date), ...window.getCashWallets(date)];
  window.directoryWallet = (id,date) => window.directoryWallets(date).find(wallet => wallet.id === id);

  window.directoryRows = (key, date) => {
    const period = window.directoryMonth(date);
    const store = window.ensureStore();
    const base = key === 'orgs' ? (window.db.orgs || []).map(row => {
      const state = legalState(row,period);
      return {...row,dirLabel:state.label,arch:state.arch,dirExists:state.exists};
    }) : records(store,{key});
    const entries = new Map();
    const variant = variantFields[key];
    function add(row, group) {
      if (variant==='color') {
        row = {...row,name:window.canonicalMarketVariant(row.name,variant),dirLabel:window.canonicalMarketVariant(row.dirLabel,variant)};
      } else if (variant && window.canonicalMarketVariant(row.name,variant)!==row.name) return;
      const name = norm(row?.name);
      if (!name || !row.dirExists || (entries.has(name) && (!entries.get(name).arch || row.arch))) return;
      entries.set(name, group && key === 'ddsCats' && !row.grp ? {...row,grp:group} : row);
    }
    for (const row of Array.isArray(base) ? base : []) {
      add(key === 'orgs' ? row : window.directoryRecordView(row,period));
    }
    for (const folder of store.customDictFolders) {
      const state = folderState(folder,period);
      if (!window.directoryFolderActive(folder,period) || state.usage !== key) continue;
      for (const row of records(store,folder)) add(window.directoryRecordView(row,period),state.label);
    }
    const rows = [...entries.values()];
    return key==='dictSizes' ? rows.sort((a,b)=>window.compareSkosSizes(a.dirLabel,b.dirLabel)) : rows;
  };
  window.directoryName = (key, value, date) => {
    const field = variantFields[key];
    const name = field ? window.canonicalMarketVariant(value,field) : value;
    return window.directoryRows(key,date).find(row => norm(row.name) === norm(name))?.dirLabel ?? name;
  };

  const variantFields = {dictColors:'color',dictSizes:'size'};
  window.marketplaceColorFolderRows = (store,period,locked) => (store.customDictFolders || []).flatMap(folder=>{
    const state = folderState(folder,period,locked);
    return state.usage==='dictColors' && state.exists && !state.arch && !store.dictFolderSettings?.[folder.id]?.removed
      ? records(store,folder) : [];
  });

  function variantEntries(store,key,period) {
    const folders = store.customDictFolders.filter(folder=>window.directoryFolderActive(folder,period) && window.directoryPurpose(folder,period)===key);
    return [{key},...folders].flatMap(folder=>records(store,folder)).map(row=>({row,view:window.directoryRecordView(row,period)}))
      .filter(({view})=>view.dirExists && !view.arch);
  }

  function rebindVariants(store,field) {
    const short = field==='color' ? 'col' : 'siz';
    let changed = false;
    const patch = row => {
      if (!row) return;
      for (const key of [field,short]) {
        const value = window.canonicalMarketVariant(row[key],field);
        if (value === row[key]) continue;
        row[key] = value;
        changed = true;
      }
    };
    for (const rows of [window.db.skus,window.db.itemSales,store.finishedStockCounts,store.fgStocks,store.finishedStockMoves]) (rows || []).forEach(patch);
    for (const order of store.orders) {
      patch(order);
      for (const batch of order.production?.releases || []) (batch.transfers || []).forEach(patch);
    }
    for (const states of [store.stockClosures,store.stockMonthFacts]) {
      for (const state of Object.values(states || {})) (state.finished || []).forEach(patch);
    }
    for (const account of Object.values(store.marketplaceApi?.accounts || {})) {
      (account.stock || []).forEach(patch);
      (account.orders || []).forEach(patch);
    }
    return changed;
  }

  function applyVariantMerges(store,key,period,plans) {
    const field = variantFields[key], aliases = new Map(Object.entries(store.variantMerges?.[field] || {}));
    const targets = new Map(store[key].map(row=>[row.name,row]));
    for (const {source,target,create} of plans) {
      if (create && !targets.has(target)) {
        const entry = {name:target};
        window.updateDirectoryRecord(entry,period,{exists:true},true);
        store[key].push(entry);
        targets.set(target,entry);
      } else if (create) {
        const row = targets.get(target);
        const view = window.directoryRecordView(row,period);
        if (!view.dirExists || view.arch) {
          window.updateDirectoryRecord(row,period,{exists:true,arch:false});
        }
      }
      for (const value of [source.row.name,source.view.dirLabel]) {
        const normalized = window.marketVariantKey(value,field);
        if (normalized) aliases.set(normalized,target);
      }
      window.updateDirectoryRecord(source.row,period,{arch:true});
    }
    if (plans.length) store.variantMerges = {...store.variantMerges,[field]:Object.fromEntries(aliases)};
    return rebindVariants(store,field) || plans.length > 0;
  }

  function mergeVariants(store,key,period,plans) {
    if (!window.directoryCanChange(period) || store!==window.ensureStore()) return false;
    if (!applyVariantMerges(store,key,period,plans)) return false;
    window.save(true);
    window.renderDictTab();
    return true;
  }

  function autoColorPlans(entries) {
    const groups = new Map();
    for (const entry of entries) {
      const label = window.canonicalMarketVariant(entry.row.name,'color');
      const key = window.marketVariantKey(label,'color');
      if (!key) continue;
      const group = groups.get(key) || {label,entries:[]};
      group.entries.push(entry);
      groups.set(key,group);
    }
    return [...groups.values()].flatMap(({label,entries}) => {
      const keep = entries.find(({row})=>row.name===label);
      return entries.filter(entry=>entry!==keep).map(source=>({source,target:label,create:!keep}));
    });
  }

  function autoVariantPlans(entries,field) {
    if (field==='color') return autoColorPlans(entries);
    const variants = new Map();
    const readKey = name => window.marketVariantKey(name,field);
    for (const entry of entries) if (!variants.has(readKey(entry.row.name))) variants.set(readKey(entry.row.name),entry);
    return entries.flatMap(source=>{
      const name = source.row.name, key = readKey(name);
      const withoutNumber = key.replace(/\s+\d+$/u,'');
      const short = /[a-z]/i.test(withoutNumber) ? variants.get(withoutNumber) : undefined;
      const standardSize = {xxl:'2xl',xxxl:'3xl',xxxxl:'4xl',xxxxxl:'5xl'}[key];
      const target = (short && short!==source ? short : undefined) ||
        variants.get(standardSize) || variants.get(key);
      if (target && target!==source) return [{source,target:target.row.name}];
      return [];
    });
  }

  function mountVariantMerges(host,folder,store,period) {
    const key = folder.key;
    if (!variantFields[key] || !window.directoryCanChange(period)) return;
    const readEntries = () => variantEntries(store,key,period);
    const auto = document.createElement('button');
    auto.type='button';
    auto.className='btn';
    auto.textContent='Авто-объединить дубли';
    host.querySelector('#skos-dir-add')?.before(auto);
    auto.onclick=()=>{
      const plans = autoVariantPlans(readEntries(),variantFields[key]);
      if (key==='dictColors') {
        const changed = mergeVariants(store,key,period,plans);
        return window.showToastProgress(changed ? 'Цвета и привязки обновлены.' : 'Очевидных дублей нет.',3500);
      }
      if (!plans.length) return window.showToastProgress('Очевидных дублей нет.',3500);
      const preview = plans.slice(0,12).map(({source,target})=>source.view.dirLabel+' → '+target).join('\n');
      if (confirm(`Объединить записи (${plans.length})?\n\n${preview}${plans.length>12?'\n…':''}`)) mergeVariants(store,key,period,plans);
    };
    for (const edit of host.querySelectorAll('[data-edit-directory]')) {
      const row = records(store,folder)[Number(edit.dataset.editDirectory)];
      if (!row || window.directoryRecordView(row,period).arch) continue;
      const button = document.createElement('button');
      button.type='button';
      button.className='btn';
      button.textContent='Объединить в…';
      edit.after(' ',button);
      button.onclick=()=>{
        const entries = readEntries(), source = entries.find(entry=>entry.row===row);
        const targets = entries.filter(entry=>entry.row!==row);
        if (!source || !targets.length) return window.showToastProgress('Добавьте эталонное значение в справочник.',3500);
        window.editJournalRecord('Объединить «'+source.view.dirLabel+'»',[
          ['target','Эталонное значение','',()=>targets.map(entry=>[entry.row.name,entry.view.dirLabel])]
        ],({target})=>{
          if (!targets.some(entry=>entry.row.name===target)) return 'Выберите эталонное значение.';
          mergeVariants(store,key,period,[{source,target}]);
        });
      };
    }
  }

  const legacyArticle = {name:'брюки мужские зауженные',code:'SKOS-B',start:'2026-12'};
  const validArticle = value => /^[\p{L}\p{N}][\p{L}\p{N}._/-]*$/u.test(value);
  const modelArticleKey = value => window.marketplaceModelKey(value);
  const caption = (code,title) => code && code!==title ? code + ' — ' + title : title || code;
  window.directoryModelCaption = row => caption(row.articleCode,row.dirLabel);

  window.canonicalDirectoryModel = article => {
    const aliases = window.db.erp?.modelMerges;
    if (!aliases || !Object.hasOwn(aliases,article)) return article;
    const visited = new Set();
    while (Object.hasOwn(aliases,article) && !visited.has(article)) {
      visited.add(article);
      article = aliases[article];
    }
    return article;
  };

  window.directoryModels = (date,includeLater = false) => {
    const period = window.directoryMonth(date);
    const store = window.ensureStore();
    const named = window.getFolderNames();
    const articles = new Map(Object.entries(store.reportProductFolders || {}));
    for (const {art,name} of window.db.skus || []) if (art && !articles.has(art)) articles.set(art,name || art);
    for (const [art,title] of Object.entries(named)) if (title) articles.set(art,title);
    const known = new Set(articles.values());
    for (const row of [...store.bom, ...(store.inventoryCosts || [])]) {
      if (row.product && !known.has(row.product) && !articles.has(row.product)) articles.set(row.product,row.product);
    }
    const hasLegacyCode = [...articles.keys()].some(art=>modelArticleKey(art)===modelArticleKey(legacyArticle.code));
    return [...articles].map(([art,name]) => {
      const meta = Object.hasOwn(store.directoryModels || {},art) ? store.directoryModels[art] : {name};
      const state = stateAt(meta,rowBase(meta),period,'directoryHistory');
      const originalCode = validArticle(art) ? art : norm(art)===legacyArticle.name && !hasLegacyCode ? legacyArticle.code : '';
      const articleCode = state.articleCode ?? (originalCode===art || period>=legacyArticle.start ? originalCode : '');
      return {...window.directoryRecordView(meta,period),art,name,articleCode,originalCode};
    }).filter(row=>includeLater || row.dirExists);
  };
  window.directoryModelOptions = (date,selected) => {
    const models = new Map(window.directoryModels(date).filter(row=>!row.arch && window.canonicalDirectoryModel(row.art)===row.art)
      .map(row=>[row.name,{...row,dirLabel:window.directoryModelCaption(row)}]));
    for (const row of window.directoryRows('models',date)) if (!row.arch && !models.has(row.name) &&
        window.canonicalDirectoryModel(row.name)===row.name) models.set(row.name,row);
    return window.getDictOptions([...models.values()].sort((a,b)=>a.dirLabel.localeCompare(b.dirLabel,'ru')),selected);
  };
  window.directoryModelLookup = () => {
    const cache = new Map();
    return (art,date) => {
      const period = window.directoryMonth(date);
      if (!cache.has(period)) cache.set(period,new Map(window.directoryModels(period).map(row=>[row.art,row])));
      return cache.get(period).get(window.canonicalDirectoryModel(art));
    };
  };
  function legacyModelCost(article,date) {
    const models = window.db.erp?.directoryModels;
    if (!models || !Object.hasOwn(models,article)) return undefined;
    const view = window.directoryRecordView(models[article],date);
    return view.dirExists && view.unitUsd > 0 ? view.unitUsd : undefined;
  }

  const modelPrices = (article) => {
    const rows = window.db.erp?.modelRubCosts;
    return rows && Object.hasOwn(rows,article) && Array.isArray(rows[article]) ? rows[article] : [];
  };
  const firstModelMonth = '2026-01';
  const initialModelRate = 82;
  const recipeModelPrices = new WeakMap();
  const firstModelRub = usd => window.reportCents(Number(usd) * initialModelRate) / 100;

  function recipeModelCosts(store,day,models) {
    const recipes = window.inventoryModelCostTotals(store,day);
    const keys = new Set(models.map(row=>row.art));
    const byName = new Map();
    for (const {name,art} of models) byName.set(name,byName.has(name) ? null : art);
    return new Map(models.map(({art,name})=>[art,recipes.get(art) ??
      (!keys.has(name) && byName.get(name)===art ? recipes.get(name) : undefined)]));
  }

  window.initializeProductionModelCosts = (refresh = false) => {
    if (!window.inventoryModelCostTotals) return;
    const store = window.ensureStore();
    if (!refresh && recipeModelPrices.has(store)) return;
    const day = window.today();
    const costs = recipeModelCosts(store,day,window.directoryModels(day));
    const cached = recipeModelPrices.get(store) || new Map();
    for (const [art,usd] of costs) {
      if (cached.has(art) || modelPrices(art).some(row=>!row.monthOnly)) continue;
      const rub = firstModelRub(usd);
      if (!Number.isFinite(rub) || rub<=0) continue;
      cached.set(art,rub);
    }
    recipeModelPrices.set(store,cached);
    if (window.__skosReadOnly) return;
    const added = [...cached].filter(([art])=>!modelPrices(art).some(row=>!row.monthOnly));
    if (added.length) store.modelRubCosts = {...store.modelRubCosts,...Object.fromEntries(added.map(([art,rub])=>
      [art,[...modelPrices(art),{from:firstModelMonth,rub,monthOnly:false}]]))};
  };

  window.directoryModelRubCost = (article,date) => {
    const period = window.directoryMonth(date);
    const prices = modelPrices(article);
    const active = prices.find(row=>row.from===period && row.monthOnly) ||
      prices.filter(row=>!row.monthOnly && row.from<=period).sort((a,b)=>b.from.localeCompare(a.from))[0];
    return active?.rub ?? (period>=firstModelMonth && !prices.some(row=>!row.monthOnly)
      ? recipeModelPrices.get(window.db.erp)?.get(article) : undefined);
  };
  window.directoryModelCost = (article,date) => {
    const rub = window.directoryModelRubCost(article,date);
    return rub > 0 ? rub / window.getAccountingRate(window.directoryMonth(date)) : legacyModelCost(article,date);
  };

  function saveModelPrice(store, article, from, rub, monthOnly) {
    const old = modelPrices(article).filter(row=>row.from!==from || !!row.monthOnly!==monthOnly);
    store.modelRubCosts = {...store.modelRubCosts, [article]:[...old,{from,rub,monthOnly}]};
  }

  // The dedicated private cost catalog uses the existing model price register.
  window.saveSkosCatalogCost = function(article, month, rub, scope, components, note, previousRub) {
    if (!window.directoryCanChange(month) || !['month','from'].includes(scope) ||
        !Number.isFinite(rub) || rub<=0 || rub>1e8 || !components || typeof components!=='object') throw Error('Проверьте сумму, период и доступ.');
    const store=window.ensureStore();
    const model=window.directoryModels(month).find(row=>row.art===article && !row.arch && window.canonicalDirectoryModel(row.art)===row.art);
    if (!model) throw Error('Модель не найдена или в архиве.');
    const allowed=['fabric','accessories','sewing','pack','delivery','customs','other'];
    if (Object.keys(components).some(k=>!allowed.includes(k)) ||
        Object.values(components).some(v=>v!==null&&(!Number.isFinite(v)||v<0||v>1e8))) throw Error('Проверьте расходы.');
    rub=Math.round(rub*100)/100;
    const monthOnly=scope==='month';
    // A forward change may not silently modify a closed month in its effective interval.
    if (!monthOnly && Object.keys(window.db.locked||{}).some(m=>m>=month && window.db.locked[m])) throw Error('В будущем периоде есть закрытый месяц. Используйте уточнение открытого месяца.');
    const normalized = value => String(value||'').trim().toUpperCase().replace(/Ё/g,'Е').replace(/[–—]/g,'-').replace(/\s+/g,' ').replace(/^SKOS[ _-]+/,'SKOS-');
    const code=normalized(model.articleCode||model.art);
    const overrides=Array.isArray(store.unitCostOverrides)?store.unitCostOverrides:[];
    const matching=o=>normalized(o.article)===code && o.month===month && (o.scope==='model'||!monthOnly&&o.scope==='model-from');
    const replaced=overrides.filter(matching);
    const next=overrides.filter(o=>!matching(o));
    // Preserve exact variant exceptions; they are editable separately in the catalog.
    if (!monthOnly) next.push({month,scope:'model-from',article:code,rub});
    if (monthOnly || replaced.some(o=>o.scope==='model')) next.push({month,scope:'model',article:code,rub});
    // Ensure the current month-only directory row cannot mask the new forward price.
    if (!monthOnly && modelPrices(article).some(p=>p.from===month&&p.monthOnly)) saveModelPrice(store,article,month,rub,true);
    const previous=Number.isFinite(previousRub)&&previousRub>0?previousRub:window.directoryModelRubCost(article,month)??null;
    saveModelPrice(store,article,month,rub,monthOnly);
    store.unitCostOverrides=next;
    const history=Array.isArray(store.modelCostAudit)?store.modelCostAudit:[];
    store.modelCostAudit=[...history,{id:crypto.randomUUID(),article,month,scope,rub,previous,components:{...components},note:String(note||'').slice(0,300),at:new Date().toISOString(),replaced}];
    window.recalculateMarketplaceModelCost(article,month,undefined,monthOnly?month:'');
    window.save(true);
    return true;
  };

  window.setDirectoryModelArchived = (model,period,arch) => {
    if (!window.directoryCanChange(period) || !model || window.canonicalDirectoryModel(model.art)!==model.art) return false;
    const store = window.ensureStore();
    const record = Object.hasOwn(store.directoryModels || {},model.art) ? store.directoryModels[model.art] : {name:model.name};
    if (!window.updateDirectoryRecord(record,period,{arch})) return false;
    store.directoryModels = {...store.directoryModels,[model.art]:record};
    return true;
  };

  function nextMonth(period) {
    const [year, month] = period.split('-').map(Number);
    return month===12 ? (year+1)+'-01' : year+'-'+String(month+1).padStart(2,'0');
  }

  window.migrateSkosModelCosts = () => {
    const day = window.today(), period = day.slice(0,7);
    if (!window.directoryCanChange(period)) return;
    window.initializeProductionModelCosts(true);
    const store = window.ensureStore();
    const costs = new Map();
    for (const sku of window.db.skus || []) {
      if (!sku.art || !(Number(sku.usd)>0)) continue;
      if (!costs.has(sku.art)) costs.set(sku.art,new Set());
      costs.get(sku.art).add(Number(sku.usd));
    }
    const plans = [];
    let conflicts = 0;
    const models = window.directoryModels(period);
    for (const {art} of models) {
      if (modelPrices(art).some(row=>!row.monthOnly)) continue;
      const modelUsd = legacyModelCost(art,period);
      const variants = costs.get(art);
      if (modelUsd == null && variants?.size>1) { conflicts++; continue; }
      const rub = firstModelRub(modelUsd ?? variants?.values().next().value);
      if (Number.isFinite(rub) && rub>0) plans.push([art,rub]);
    }
    if (!plans.length) return window.showToastProgress(conflicts ? 'У моделей разные цены. Укажите единую цену в карточке.' : 'Новых цен для переноса нет.', 4000);
    if (!confirm(`Зафиксировать ${plans.length} цен в рублях по курсу ${initialModelRate} ₽ за 1 $ с 01.01.2026?${conflicts ? ` Моделей с разными ценами: ${conflicts}.` : ''}`)) return;
    for (const [art,rub] of plans) saveModelPrice(store,art,firstModelMonth,rub,false);
    window.save(true);
    window.render();
    window.showToastProgress(`Перенесено моделей: ${plans.length}.`,4000);
  };
  const articleLinkBase = {model:''};
  const articleLink = (record,period) => stateAt(record,articleLinkBase,period,'articleLinkHistory').model;
  window.marketplaceArticleKey = value => norm(value).replace(/[–—]/g,'-').replace(/\s+/g,' ');
  window.directoryArticleLinks = date => {
    const period = window.directoryMonth(date);
    const links = new Map();
    const add = (text,model) => {
      const key = window.marketplaceArticleKey(text);
      if (!key) return;
      if (!links.has(key)) links.set(key,model);
      else if (links.get(key) !== model) links.set(key,null);
    };
    for (const row of window.directoryModels(period)) {
      if (row.arch) continue;
      add(row.articleCode,row.art);
      if (row.originalCode===row.art || period>=legacyArticle.start) add(row.originalCode,row.art);
      for (const start of Object.keys(row.directoryHistory?.changes || {})) {
        if (start<=period) add(row.directoryHistory.changes[start].articleCode,row.art);
      }
    }
    for (const record of window.directoryRows('marketplaceArticles',period)) {
      const model = articleLink(record,period);
      if (record.arch || !model) continue;
      for (const value of [record.name,record.dirLabel]) add(value,model);
    }
    return links;
  };

  function mountArticleLinks(target, folder, period) {
    const store = window.ensureStore(), recordsInFolder = records(store,folder);
    const articles = recordsInFolder.filter(row=>window.directoryRecordView(row,period).dirExists);
    if (!articles.length) return;
    const selected = () => window.directoryModels(period,true).filter(row=>!row.arch);
    const modelLabels = new Map(selected().map(row=>[row.art,window.directoryModelCaption(row)]));
    const heading = document.createElement('th');
    heading.textContent = 'Модель в каталоге';
    target.querySelector('thead tr').append(heading);
    for (const [index,line] of [...target.querySelectorAll('tbody tr')].entries()) {
      const row = articles[index];
      if (!row) continue;
      const cell = line.insertCell();
      const model = articleLink(row,period);
      if (model) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'btn';
        card.textContent = modelLabels.get(model) || model;
        card.onclick = () => window.openDirectoryModelCard(model,period);
        cell.append(card);
      } else cell.textContent = '—';
      if (!window.directoryCanChange(period) || window.directoryRecordView(row,period).arch) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn';
      button.textContent = model ? 'Изменить привязку' : 'Привязать к модели';
      button.onclick = () => {
        const models = selected();
        const dialog = document.createElement('dialog');
        dialog.className = 'card report-column-dialog';
        dialog.innerHTML = '<form><h2>Привязать артикул к модели</h2><p data-article></p>' +
          '<label>Модель<select class="select" name="model"></select></label><p role="status"></p>' +
          '<div class="row-actions"><button type="submit" class="btn btn-primary">Сохранить</button>' +
          '<button type="button" class="btn">Отмена</button></div></form>';
        dialog.querySelector('[data-article]').textContent = window.directoryRecordView(row,period).dirLabel;
        const form = dialog.querySelector('form');
        const field = form.elements.model;
        field.add(new Option('Без привязки',''));
        for (const entry of models) {
          field.add(new Option(window.directoryModelCaption(entry),entry.art));
        }
        field.value = model || '';
        form.querySelector('[type=button]').onclick = () => dialog.close();
        dialog.onclose = () => dialog.remove();
        form.onsubmit = event => {
          event.preventDefault();
          if (!window.directoryCanChange(period) || store !== window.ensureStore() || !recordsInFolder.includes(row)) return;
          const chosen = field.value;
          const key = window.marketplaceArticleKey(row.name);
          const existing = selected().find(entry=>[entry.art,entry.articleCode,entry.originalCode]
            .some(code=>modelArticleKey(code)===modelArticleKey(row.name)));
          if (chosen && existing && chosen !== existing.art) {
            form.querySelector('[role=status]').textContent = 'Этот артикул уже принадлежит другой модели в каталоге.';
            return;
          }
          const alreadyLinked = window.directoryArticleLinks(period).get(key);
          if (chosen && alreadyLinked && alreadyLinked !== model && alreadyLinked !== chosen) {
            form.querySelector('[role=status]').textContent = 'Этот артикул уже связан с другой моделью.';
            return;
          }
          if (!changeState(row,articleLinkBase,period,{model:chosen},'articleLinkHistory')) return;
          dialog.close();
          saveFolders();
        };
        document.body.append(dialog);
        dialog.showModal();
      };
      cell.append(' ',button);
    }
  }

  window.directorySelectMonth = id => {
    const value = key => document.getElementById(key)?.value;
    const pair = prefix => value(prefix + '-yr') + '-' + value(prefix + '-mo');
    const prefix = String(id || '').split('-')[0];
    const dates = {'d':'d-date', tr:'tr-date', zp:'zp-d', si:'si-d', so:'so-d', sf:'sf-m', sd:'sd-d'};
    if (id === 'stock-cost-product') return window.directoryMonth(document.querySelector('#stock-cost-form [name=date]')?.value);
    if (dates[prefix]) return window.directoryMonth(value(dates[prefix]));
    if (id === 'dds-wal' || prefix === 'dds') return window.directoryMonth(pair('dds-f'));
    if (prefix === 'tx') {
      const month = (Number(value('tx-kv')) - 1) * 3 + 1;
      return window.directoryMonth(value('tx-yr') + '-' + String(month).padStart(2,'0'));
    }
    if (['up','mn','ex','f'].includes(prefix)) return window.directoryMonth(pair(prefix));
    return window.directoryMonth();
  };

  document.addEventListener('change', event => {
    const id = event.target.id;
    if (/^(?:(?:f|up|mn|ex|dds-f)-(?:yr|mo)|tx-(?:yr|kv)|d-date|tr-date)$/.test(id)) window.fillAllSelects();
    const references = {
      'si-d':[['materials','si-m'],['dictSuppliers','si-s']],
      'so-d':[['models','so-p']],
      'sf-m':[['models','sf-p']],
      'sd-d':[['models','sd-p']]
    };
    for (const [key,select] of references[id] || []) window.refreshQuickSelect(key,select);
  });

  let openFolderId = '';
  function sections(store, period) {
    const settings = store.dictFolderSettings || {};
    return [
      {id:'skos-models',label:'Модели товаров',accountFolder:'model',
        count:window.directoryModels(period).filter(row=>!row.arch).length},
      {id:'skos-legal-entities', key:'orgs', label:'Юрлица', accountFolder:'legal',
        count: window.directoryRows('orgs',period).filter(row=>!row.arch).length},
      {id:'skos-dds-bank-accounts', key:'banks', label:'Банковские счета ДДС', accountFolder:'bank',
        count: window.getBankWallets(period).filter(row => !row.arch).length},
      ...groups.map(([id,key,label])=>({id,key,label})),
      ...(store.customDictFolders || []).flatMap(folder=>{
        const state = folderState(folder,period);
        return state.exists ? [{id:folder.id,key:folder.key,
          label:String(state.label || '').replace(/^📁\s*/u,''),custom:folder,arch:state.arch}] : [];
      })
    ].map(folder => ({...folder, ...settings[folder.id]}));
  }

  function saveFolders() {
    window.save(true);
    window.fillAllSelects();
    window.renderDictTab();
  }

  function editLegalEntity(entry,period,onSave) {
    const orgRows = window.db.orgs;
    if (!window.directoryCanChange(period)) return;
    window.editJournalRecord(entry ? 'Редактировать юрлицо' : 'Добавить юрлицо',
      [['name','Название ИП / ООО',entry?.state.label || '']], ({name}) => {
      if (!window.directoryCanChange(period) || orgRows!==window.db.orgs) return 'Откройте форму в актуальном открытом месяце.';
      if (orgRows.some(row=>row.name!==entry?.group[0].name && norm(row.name)===norm(name)) ||
        window.directoryRows('orgs',period).some(row=>row.name!==entry?.group[0].name && norm(row.dirLabel)===norm(name))) {
        return 'Юрлицо с таким названием уже существует.';
      }
      if (entry) {
        for (const row of entry.group) window.updateDirectoryRecord(row,period,{label:name});
        onSave?.(entry.group[0].id);
      } else {
        const row = {id:'o_' + crypto.randomUUID(),name,directoryOnly:true};
        window.updateDirectoryRecord(row,period,{exists:true},true);
        orgRows.push(row);
        onSave?.(row.id);
      }
      window.save(true);
      window.fillAllSelects();
    });
  }
  window.addDirectoryOrganization = (onSave,date) => editLegalEntity(null,window.directoryMonth(date),onSave);

  function editFolder(store, folder) {
    const period = window.directoryEditingMonth();
    if (!window.directoryCanChange(period)) return;
    const duplicate = name => sections(store,period).some(item => item.id !== folder?.id && norm(item.label) === norm(name));
    const dialog = document.createElement('dialog');
    dialog.style.cssText = 'width:min(520px,92vw);margin:auto;padding:20px;border:1px solid #cbd5e1;border-radius:14px';
    dialog.innerHTML = '<form><h3>Настройки папки</h3><label>Название<input class="input" name="name" required></label><label>Где показывать записи<select class="select" name="usage"></select></label><p role="status" style="color:#b91c1c"></p><div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px"><button type="button" class="btn">Отмена</button><button type="submit" class="btn btn-primary">Сохранить</button></div></form>';
    const form = dialog.querySelector('form');
    const nameField = form.elements.namedItem('name');
    const usageField = form.elements.namedItem('usage');
    for (const [value,label] of destinations) usageField.add(new Option(label,value));
    nameField.value = folder?.label || '';
    if (folder && !folder.custom) {
      if (folder.key === 'orgs') usageField.add(new Option('Учёт → Юрлицо', 'orgs'));
      if (folder.key === 'cashWallets') usageField.add(new Option('ДДС → Касса', 'cashWallets'));
      if (folder.key === 'materials') usageField.add(new Option('Запасы → Материал', 'materials'));
      if (folder.id === 'sku') usageField.add(new Option('Товары → Каталог', 'sku'));
      usageField.value = folder.key || (folder.id === 'skos-models' ? 'models' : 'sku');
      usageField.disabled = true;
    } else {
      usageField.value = folder ? window.directoryPurpose(folder.custom,period) : '';
    }
    form.querySelector('button[type=button]').onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    form.onsubmit = event => {
      event.preventDefault();
      if (!window.directoryCanChange(period) || store !== window.ensureStore()) return;
      const name = nameField.value.trim(), usage = usageField.value;
      if (!name || duplicate(name)) {
        form.querySelector('[role=status]').textContent = 'Укажите уникальное название папки.';
        return;
      }
      if (folder?.custom) changeState(folder.custom,{
        label:folder.custom.title,usage:originalPurpose(folder.custom),arch:false,exists:true
      },period,{label:name,usage},'folderHistory');
      else if (folder) folderSettings(store, folder).label = name;
      else {
        const id = 'cust_' + crypto.randomUUID();
        store[id] = [];
        const custom = {id,key:id,title:name,usage};
        changeState(custom,{label:name,usage,arch:false,exists:false},period,{exists:true},'folderHistory');
        store.customDictFolders.push(custom);
        openFolderId = id;
      }
      dialog.close();
      saveFolders();
    };
    document.body.append(dialog);
    dialog.showModal();
  }

  function folderSettings(store, folder) {
    store.dictFolderSettings ||= {};
    return store.dictFolderSettings[folder.id] ||= {};
  }

  function archiveFolder(folder, archive) {
    const period = window.directoryEditingMonth();
    const custom = folder.custom;
    if (changeState(custom,{label:custom.title,usage:originalPurpose(custom),arch:false,exists:true},
      period,{arch:archive},'folderHistory')) saveFolders();
  }

  let directoryQuery = '';
  function renderFolders(target, store, all, period) {
    const esc = window.esc;
    const canEdit = window.directoryCanChange(period);
    const visible = all.filter(folder => !folder.hidden && !folder.arch);
    const hidden = all.filter(folder => folder.hidden || folder.arch);
    const symbols = {
      sku:['parcel','catalog'], 'skos-models':['warehouse','models'], 'skos-legal-entities':['supplier','people'],
      'skos-dds-bank-accounts':['wallet','finance'], dds:['wallet','finance'], cash:['wallet','finance'],
      opiu:['trend','finance'], taxes:['expense','finance'], materials:['warehouse','stock'],
      cats:['warehouse','stock'], sups:['supplier','people'], ctrs:['supplier','people'], staff:['supplier','people']
    };
    const icon = name=>`<svg class="directory-card-icon" aria-hidden="true"><use href="#nav-icon-${name}"/></svg>`;
    const count = new Intl.NumberFormat('ru-RU');
    const card = folder=>{
      const [symbol,tone] = symbols[folder.id] || ['catalog','default'];
      const size = folder.count ?? records(store,folder).map(row=>window.directoryRecordView(row,period))
        .filter(row=>row.dirExists && !row.arch).length;
      return `<article class="directory-bento-card directory-tone-${tone}" data-directory-card="${esc(folder.id)}">
        <button type="button" class="directory-card-open" data-open-folder="${esc(folder.id)}">
          ${icon(symbol)}<span class="directory-card-title">${esc(folder.label)}</span>
          <span class="directory-card-count"><strong>${count.format(size)}</strong> позиций</span>
        </button>
        ${canEdit ? `<div class="directory-card-actions">
          <button type="button" class="btn" data-rename-folder="${esc(folder.id)}" aria-label="Настроить: ${esc(folder.label)}">Настроить →</button>
          ${folder.custom ? `<button type="button" class="btn" data-archive-folder="${esc(folder.id)}">В архив</button>` : ''}
        </div>` : ''}
      </article>`;
    };
    target.innerHTML = `<section class="card"><div class="card-header"><h2 class="card-title">Справочники SKOS</h2>
      ${canEdit ? '<button type="button" class="btn btn-primary" id="skos-add-folder">+ Новая папка</button>' : ''}</div>
      <input type="search" class="input directory-search" data-directory-search value="${esc(directoryQuery)}"
        aria-label="Поиск по справочникам" placeholder="Поиск по справочникам...">
      <div class="directory-bento-grid">
        ${visible.map(card).join('')}
        <details class="directory-bento-card directory-tone-people" data-directory-card="marketplaces">
          <summary class="directory-card-open">${icon('sold')}<span class="directory-card-title">Площадки маркетплейсов</span>
            <span class="directory-card-count"><strong>${window.directoryMarketplaces().length}</strong> позиций</span></summary>
          <ul>${window.directoryMarketplaces().map(([,label])=>`<li>${esc(label)}</li>`).join('')}</ul>
          ${window.__skosReadOnly ? '' : '<button type="button" class="btn" data-market-directory-settings>Кабинеты и магазины</button>'}</details>
        ${window.__skosReadOnly ? '' : `<article class="directory-bento-card" data-directory-card="settings">
          <button type="button" class="directory-card-open" data-open-settings>${icon('catalog')}
            <span class="directory-card-title">Облако и настройки</span></button></article>`}
      </div>
      <p class="section-hint" data-directory-empty role="status" hidden>Ничего не найдено.</p>
      ${hidden.length ? `<details class="journal-details"><summary>Архив папок (${hidden.length})</summary>
        ${hidden.map(folder=>`<div data-directory-archive="${esc(folder.id)}">${esc(folder.label)}
          ${canEdit ? `<button type="button" class="btn" data-restore-folder="${esc(folder.id)}">Восстановить</button>` : ''}</div>`).join('')}
      </details>` : ''}</section>`;
    const search = target.querySelector('[data-directory-search]');
    const index = new Map();
    const searchCards = [...target.querySelectorAll('[data-directory-card],[data-directory-archive]')];
    const folders = new Map(all.map(folder=>[folder.id,folder]));
    const rowTexts = (row,keys)=>keys.map(key=>row[key] ?? '').join(' ');
    const contents = id=>{
      if (id==='sku') return (window.db.skus || []).map(row=>rowTexts(row,['art','name','bc','col','siz']));
      if (id==='skos-models') return window.directoryModels(period).map(row=>rowTexts(row,['art','articleCode','dirLabel']));
      if (id==='skos-legal-entities') return window.directoryRows('orgs',period).map(row=>rowTexts(row,['name','dirLabel']));
      if (id==='skos-dds-bank-accounts') return window.getBankWallets(period).map(row=>row.name);
      if (id==='marketplaces') return window.directoryMarketplaces().map(([code,label])=>code+' '+label);
      const folder = folders.get(id);
      return folder ? records(store,folder).map(row=>rowTexts(window.directoryRecordView(row,period),['name','dirLabel','grp'])) : [];
    };
    const normalize = value=>String(value || '').toLocaleLowerCase('ru').replace(/ё/g,'е');
    const filter = () => {
      directoryQuery = search.value;
      const terms = normalize(directoryQuery).trim().split(/\s+/).filter(Boolean);
      let matched = false;
      for (const card of searchCards) {
        const id = card.dataset.directoryCard || card.dataset.directoryArchive;
        const title = normalize(folders.get(id)?.label || card.querySelector('.directory-card-title')?.textContent);
        let show = !terms.length || terms.every(term=>title.includes(term));
        if (!show) {
          if (!index.has(id)) index.set(id,contents(id).map(normalize));
          show = index.get(id).some(text=>terms.every(term=>text.includes(term) || title.includes(term)));
        }
        card.hidden = !show;
        matched ||= show;
      }
      const archive = target.querySelector('[data-directory-archive]')?.parentElement;
      if (archive) archive.hidden = [...archive.querySelectorAll('[data-directory-archive]')].every(row=>row.hidden);
      target.querySelector('[data-directory-empty]').hidden = matched;
    };
    search.oninput = filter;
    filter();
    const byId = new Map(all.map(folder => [folder.id,folder]));
    for (const button of target.querySelectorAll('[data-open-folder]')) button.onclick = () => {
      const id = button.dataset.openFolder;
      if (id === 'sku') window.tab('sku');
      else { openFolderId = id; window.renderDictTab(); }
    };
    const apiSettings = target.querySelector('[data-market-directory-settings]');
    if (apiSettings) apiSettings.onclick = () => document.getElementById('skos-api-settings').click();
    const settingsButton = target.querySelector('[data-open-settings]');
    if (settingsButton) settingsButton.onclick = () => {
      openFolderId = 'skos-cloud-settings';
      window.renderDictTab();
    };
    if (!canEdit) return;
    target.querySelector('#skos-add-folder').onclick = () => editFolder(store);
    for (const button of target.querySelectorAll('[data-rename-folder]')) button.onclick = () => editFolder(store, byId.get(button.dataset.renameFolder));
    for (const button of target.querySelectorAll('[data-archive-folder]')) button.onclick = () => archiveFolder(byId.get(button.dataset.archiveFolder),true);
    for (const button of target.querySelectorAll('[data-restore-folder]')) button.onclick = () => {
      const folder = byId.get(button.dataset.restoreFolder);
      if (folder.arch) return archiveFolder(folder,false);
      const settings = folderSettings(store, folder);
      settings.hidden = false;
      delete settings.removed;
      saveFolders();
    };
  }

  function renderAccountFolder(target, folder, period) {
    const esc = window.esc;
    const legal = folder.accountFolder === 'legal';
    const orgRows = window.db.orgs;
    const groups = new Map();
    for (const row of orgRows) {
      if (!groups.has(row.name)) groups.set(row.name, []);
      groups.get(row.name).push(row);
    }
    const canEdit = window.directoryCanChange(period);
    const rows = (legal ? [...groups.values()].map(group => ({
      group, state:legalState(group[0],period)
    })) : orgRows.filter(row=>!row.directoryOnly).map(row => ({
      row, state:bankState(row,period)
    }))).filter(({state})=>state.exists);
    const organizations = window.directoryRows('orgs',period).filter(row=>!row.arch);
    const save = () => {
      document.getElementById('skos-init-bal-box')?.remove();
      saveFolders();
    };
    const label = legal ? 'Юрлицо' : 'Банк / счёт';
    target.innerHTML = `<button type="button" class="btn" data-account-back style="margin-bottom:12px">← Все папки</button>
      <section class="card"><div class="card-header"><div class="card-title">${esc(folder.label)}</div>
      ${canEdit ? `<button type="button" class="btn btn-primary" data-account-add>${legal ? 'Добавить юрлицо' : 'Добавить счёт'}</button>` : ''}
      </div><div style="overflow-x:auto"><table><thead><tr>${legal ? '' : '<th>Юрлицо</th>'}
      <th>${label}</th><th>Статус</th>${canEdit ? '<th>Действия</th>' : ''}</tr></thead>
      <tbody>${rows.map(({row,state},index) => `<tr>${legal ? '' : `<td>${esc(legalState(row,period).label)}</td>`}
        <td>${esc(state.label)}</td><td>${state.arch ? 'В архиве' : 'Активно'}</td>
        ${canEdit ? `<td><button type="button" class="btn" data-account-edit="${index}">Редактировать</button>
        <button type="button" class="btn" data-account-toggle="${index}">${state.arch ? 'Восстановить' : 'В архив'}</button></td>` : ''}
        </tr>`).join('') || '<tr><td colspan="4">Нет записей.</td></tr>'}</tbody></table></div></section>`;
    target.querySelector('[data-account-back]').onclick = () => {openFolderId = ''; window.renderDictTab();};
    if (!canEdit) return;

    const editLegal = entry => editLegalEntity(entry,period,save);

    const editBank = entry => {
      const row = entry?.row;
      if (!row && !organizations.length) return alert('Сначала добавьте юрлицо в справочнике.');
      const dialog = document.createElement('dialog');
      dialog.className = 'card report-column-dialog';
      dialog.innerHTML = `<form><h2>${row ? 'Редактировать банковский счёт' : 'Добавить банковский счёт'}</h2>
        <label>Юрлицо<select name="org" class="select" required></select></label>
        <label>Банк / счёт<input name="bank" class="input" required list="skos-directory-bank-names"></label>
        <datalist id="skos-directory-bank-names"></datalist><p role="status"></p>
        <div class="row-actions"><button class="btn btn-primary" type="submit">Сохранить</button>
        <button class="btn" type="button">Отмена</button></div></form>`;
      const form = dialog.querySelector('form');
      for (const org of organizations) form.elements.org.add(new Option(org.dirLabel,org.name));
      const suggestions = new Set([
        ...window.directoryRows('banks',period).filter(item=>!item.arch).map(item=>item.dirLabel),
        ...orgRows.filter(item=>!item.directoryOnly).map(item=>bankState(item,period))
          .filter(state=>state.exists&&!state.arch).map(state=>state.label)
      ].filter(Boolean));
      dialog.querySelector('datalist').append(...[...suggestions].map(name=>new Option(name,name)));
      if (row) {
        form.elements.org.replaceChildren(new Option(legalState(row,period).label,row.name));
        form.elements.org.disabled = true;
        form.elements.bank.value = entry.state.label;
      }
      form.querySelector('[type=button]').onclick = () => dialog.close();
      dialog.onclose = () => dialog.remove();
      form.onsubmit = event => {
        event.preventDefault();
        if (!window.directoryCanChange(period) || orgRows !== window.db.orgs || (row && !orgRows.includes(row))) return;
        const name = form.elements.org.value, bank = form.elements.bank.value.trim();
        if (!bank || orgRows.some(item=>item !== row && !item.directoryOnly && item.name === name &&
          norm(bankState(item,period).label) === norm(bank))) {
          form.querySelector('[role=status]').textContent = 'Введите уникальное название счёта для выбранного юрлица.';
          return;
        }
        if (row) changeState(row,bankBase(row),period,{label:bank},'bankHistory');
        else {
          const account = {id:'o_' + crypto.randomUUID(),name,bank};
          const org = window.directoryRows('orgs',period).find(candidate=>candidate.name===name && !candidate.arch);
          if (!org) return;
          if (org.directoryHistory) account.directoryHistory = window.skosClone(org.directoryHistory);
          changeState(account,{...bankBase(account),exists:false},period,{exists:true},'bankHistory');
          orgRows.push(account);
        }
        dialog.close();
        save();
      };
      document.body.append(dialog);
      dialog.showModal();
    };
    const edit = legal ? editLegal : editBank;
    target.querySelector('[data-account-add]').onclick = () => edit();
    for (const button of target.querySelectorAll('[data-account-edit]')) {
      button.onclick = () => edit(rows[Number(button.dataset.accountEdit)]);
    }
    for (const button of target.querySelectorAll('[data-account-toggle]')) {
      button.onclick = () => {
        if (!window.directoryCanChange(period) || orgRows !== window.db.orgs) return;
        const {row,group,state} = rows[Number(button.dataset.accountToggle)];
        if (legal) {
          for (const member of group) window.updateDirectoryRecord(member,period,{arch:!state.arch});
        } else changeState(row,bankBase(row),period,{arch:!state.arch},'bankHistory');
        save();
      };
    }
  }

  function mountPeriod(target, period) {
    const header = document.createElement('div');
    header.className = 'row-actions';
    header.style.marginBottom = '12px';
    header.innerHTML = `<label>Месяц справочника <input type="month" class="input" value="${period}"></label>
      <span>${window.db.locked?.[period] ? 'Месяц закрыт' : ''}</span>`;
    const input = header.querySelector('input');
    input.onchange = () => {
      if (!validMonth(input.value)) { input.value = period; return; }
      editingMonth = input.value;
      window.renderDictTab();
    };
    target.prepend(header);
  }

  function modelArticleInUse(value, article, period) {
    const key = modelArticleKey(value);
    if (!key) return false;
    const used = window.directoryModels(period,true).some(row=>row.art!==article &&
      [row.art,row.originalCode,row.articleCode,...Object.values(row.directoryHistory?.changes || {}).map(change=>change.articleCode)]
        .some(code=>code && modelArticleKey(code)===key));
    if (used) return true;
    const links = window.directoryArticleLinks(period);
    const lookup = window.marketplaceArticleKey(value);
    return links.has(lookup) && links.get(lookup)!==article;
  }

  window.createDirectoryModel = (article,title,period) => {
    if (!title || !/[\p{L}\p{N}]/u.test(article) || modelArticleInUse(article,'',period)) return false;
    const model = {name:title};
    if (!window.updateDirectoryRecord(model,period,{exists:true,articleCode:article},true)) return false;
    const store = window.ensureStore();
    store.reportProductFolders = {...store.reportProductFolders,[article]:title};
    store.directoryModels = {...store.directoryModels,[article]:model};
    return true;
  };

  window.openDirectoryModelCard = (article,date,focusField,recipeEditor) => {
    const period = window.directoryMonth(date);
    const newModel = !article;
    const row = newModel ? {articleCode:'',dirLabel:''} : window.directoryModels(period).find(model=>model.art===article);
    if (!row || (newModel && !window.directoryCanChange(period))) return;
    const store = window.ensureStore();
    const esc = window.esc;
    const canEdit = window.directoryCanChange(period) && !row.arch;
    const currentMonth = window.today().slice(0,7);
    const futureMonth = nextMonth(currentMonth);
    const showCost = window.db.tab!=='dict' || Boolean(recipeEditor);
    const canPrice = showCost && !row.arch && (canEdit || window.directoryCanChange(futureMonth));
    const enteredCost = newModel ? undefined : window.directoryModelRubCost(article,period);
    const effectiveCost = newModel ? 0 : enteredCost ?? window.resolveMarketplaceMeta(window.buildSkuIndex(),'',
      article,'','','',period,article).usd * window.getAccountingRate(period);
    const scheduledCost = newModel ? undefined : window.directoryModelRubCost(article,futureMonth);
    const articleKey = window.marketplaceArticleKey(row.articleCode);
    const aliases = newModel ? [] : [...window.directoryArticleLinks(period)]
      .filter(([key,model])=>model===article && key!==articleKey).map(([key])=>key);
    const variants = new Map();
    const add = (barcode,color,size) => {
      const values = [window.marketVariantValue(barcode),window.marketVariantValue(color),window.marketVariantValue(size)];
      if (values.some(Boolean)) variants.set(JSON.stringify(values),values);
    };
    for (const sku of window.db.skus || []) {
      if (window.canonicalDirectoryModel(sku.art)===article && (!sku.marketplaceSince || sku.marketplaceSince<=period)) add(sku.bc,sku.col,sku.siz);
    }
    for (const item of window.db.itemSales || []) {
      if (window.canonicalDirectoryModel(item.folderArt)===article && window.reportPeriod(item)<=period && (item.sQty || item.rQty)) {
        add(item.bc,item.color,item.size);
      }
    }
    const orderedVariants = [...variants.values()].sort((a,b)=>a[1].localeCompare(b[1],'ru') || window.compareSkosSizes(a[2],b[2]));
    const dialog = document.createElement('dialog');
    dialog.className = 'card report-column-dialog';
    dialog.style.width = 'min(680px, 94vw)';
    dialog.style.margin = 'auto';
    dialog.innerHTML = `<form data-view-form><h2>${newModel ? 'Добавить модель' : canEdit ? 'Редактировать модель' : 'Карточка модели'}</h2>
      <p class="section-hint">${row.arch ? 'Модель в архиве.' : window.db.locked?.[period] ? 'Месяц закрыт · ' + esc(period) :
        'Изменения действуют с ' + esc(period) + ' для всех вариантов модели.'}</p>
      <div class="form-grid">
      <label>Артикул товара<input class="input" name="article" value="${esc(row.articleCode)}"
        placeholder="Например, SKOS-B" ${newModel || row.articleCode ? 'required' : ''} ${canEdit?'':'readonly'}></label>
      <label>Название модели<input class="input" name="title" value="${esc(row.dirLabel)}" required ${canEdit?'':'readonly'}></label>
      ${showCost ? `<label>Себестоимость за штуку, ₽<input class="input" name="cost" type="number" min="0.01"
        step="0.01" value="${esc(enteredCost ?? '')}" placeholder="${esc(effectiveCost ? (Math.round(effectiveCost*100)/100) : 'Не задана')}"
        ${canPrice ? '' : 'readonly'}></label>` : ''}
      ${canPrice ? `<label>Применить цену<select class="select" name="costScope">
        <option value="future">Со следующего месяца · ${futureMonth}</option>
        ${canEdit ? `<option value="month">Пересчитать только ${esc(period)}</option>` : ''}
      </select></label>` : ''}
      </div>
      ${showCost && scheduledCost!=null && scheduledCost!==enteredCost ? '<p class="section-hint">С ' + futureMonth + ' · ' + esc(window.fmtReportRub(scheduledCost)) + '</p>' : ''}
      ${aliases.length ? '<p>Дополнительные артикулы для импорта: ' + aliases.map(esc).join(', ') + '</p>' : ''}
      ${canEdit && recipeEditor ? recipeEditor.html : ''}
      ${newModel ? '' : `<details><summary>Варианты (${variants.size})</summary>
        <div style="max-height:35vh;overflow:auto"><table><thead><tr><th>Штрихкод</th><th>Цвет</th><th>Размер</th></tr></thead>
        <tbody>${orderedVariants.map(values=>`<tr>${values.map(value=>`<td>${esc(value || '—')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      </details>`}
      <p role="status"></p><div class="row-actions">${canEdit || canPrice?'<button class="btn btn-primary" type="submit">Сохранить</button>':''}
        <button class="btn" type="button">Закрыть</button></div></form>`;
    const form = dialog.querySelector('form');
    form.querySelector('[type=button]').onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    form.onsubmit = event => {
      event.preventDefault();
      if ((!canEdit && !canPrice) || window.__skosReadOnly || store!==window.ensureStore()) return;
      const title = form.elements.title.value.trim();
      const articleCode = form.elements.article.value.trim();
      const rub = form.elements.cost?.valueAsNumber;
      if (!title || (form.elements.cost?.value && (!Number.isFinite(rub) || rub<=0))) return;
      const status = form.querySelector('[role=status]');
      const codeChanged = articleCode!==row.articleCode;
      if ((newModel || codeChanged) && !/[\p{L}\p{N}]/u.test(articleCode)) {
        status.textContent = 'Укажите артикул товара.';
        return form.elements.article.focus();
      }
      if (codeChanged && modelArticleInUse(articleCode,article,period)) {
        status.textContent = 'Этот артикул уже используется другой моделью.';
        return form.elements.article.focus();
      }
      const key = newModel ? articleCode : article;
      const base = Object.hasOwn(store.directoryModels || {},key) ? store.directoryModels[key] : {name:row.name || title};
      const monthOnly = form.elements.costScope?.value==='month';
      const from = monthOnly ? period : futureMonth;
      const previousRub = monthOnly ? enteredCost : scheduledCost;
      const costChanged = showCost && (!recipeEditor || rub!==enteredCost || monthOnly) && Number.isFinite(rub) && (rub!==previousRub || (monthOnly && !modelPrices(key).some(price=>price.from===period && price.monthOnly)));
      const changes = {
        ...(title!==row.dirLabel && {label:title}),
        ...(codeChanged && {articleCode})
      };
      if (costChanged && !window.directoryCanChange(from)) {
        status.textContent = 'Период для цены закрыт.';
        return;
      }
      const recipeChanges = canEdit && recipeEditor ? recipeEditor.read(form) : [];
      if (typeof recipeChanges==='string') {
        status.textContent = recipeChanges;
        return;
      }
      if (newModel) {
        if (!window.createDirectoryModel(key,title,period)) return;
      } else {
        if (canEdit && !window.updateDirectoryRecord(base,period,changes)) return;
        if (!canEdit && !costChanged) return;
        store.directoryModels = {...store.directoryModels,[key]:base};
      }
      if (costChanged) {
        saveModelPrice(store,key,from,rub,monthOnly);
        if (monthOnly) window.recalculateMarketplaceModelCost(key,period,undefined,period);
      }
      if (recipeChanges.length) recipeEditor.save(recipeChanges);
      dialog.close();
      saveFolders();
      if (recipeEditor && window.db.tab==='stk') window.renderStkTab();
      if (window.db.tab==='sku') window.renderSkuTab();
      if (window.db.tab==='dash') window.render();
    };
    document.body.append(dialog);
    dialog.showModal();
    if (canEdit && focusField) form.elements[focusField]?.focus();
  };

  let modelQuery = '';
  function renderModelFolder(target, folder, period) {
    const esc = window.esc;
    const store = window.ensureStore();
    const rows = window.directoryModels(period).sort((a,b)=>a.dirLabel.localeCompare(b.dirLabel,'ru',{numeric:true}));
    const canEdit = window.directoryCanChange(period);
    const editable = (row,index,field,value) => canEdit && !row.arch
      ? `<button type="button" class="btn" data-model-card="${index}" data-model-field="${field}">${esc(value)}</button>`
      : esc(value);
    target.innerHTML = `<button class="btn" data-account-back>← Все папки</button>
      <section class="card"><div class="card-header"><h2 class="card-title">${esc(folder.label)}</h2>
      ${canEdit ? '<button type="button" class="btn btn-primary" data-model-add>Добавить модель</button>' : ''}</div>
      <p><label>Поиск модели <input type="search" class="input" data-model-search value="${esc(modelQuery)}" placeholder="Артикул или название"></label></p>
      <div style="overflow-x:auto"><table><thead><tr><th>Артикул товара</th><th>Название модели</th><th>Статус</th><th>Действия</th></tr></thead>
      <tbody>${rows.map((row,index)=>`<tr>
      <td>${editable(row,index,'article',row.articleCode || (canEdit && !row.arch ? 'Указать артикул' : '—'))}</td>
      <td>${editable(row,index,'title',row.dirLabel)}</td>
      <td>${row.arch?'В архиве':'Активно'}</td>
      <td><button class="btn" data-view-action data-model-card="${index}">${canEdit && !row.arch ? 'Редактировать' : 'Карточка'}</button>
      ${canEdit ? `<button class="btn" data-model-toggle="${index}">${row.arch?'Восстановить':'В архив'}</button>` : ''}</td></tr>`).join('')}
      <tr data-no-models hidden><td colspan="4">Модели не найдены.</td></tr></tbody></table></div></section>`;
    target.querySelector('[data-account-back]').onclick = () => {openFolderId = ''; window.renderDictTab();};
    for (const button of target.querySelectorAll('[data-model-card]')) {
      button.onclick = () => window.openDirectoryModelCard(rows[Number(button.dataset.modelCard)].art,period,button.dataset.modelField);
    }
    const search = target.querySelector('[data-model-search]');
    const tableRows = target.querySelectorAll('tbody tr');
    const updateSearch = () => {
      modelQuery = search.value;
      const words = norm(modelQuery).split(/\s+/).filter(Boolean);
      let any = false;
      for (const [index,row] of rows.entries()) {
        const matches = [row.articleCode,row.dirLabel,row.art,row.originalCode].map(norm).join(' ');
        tableRows[index].hidden = !words.every(word=>matches.includes(word));
        any ||= !tableRows[index].hidden;
      }
      target.querySelector('[data-no-models]').hidden = any;
    };
    search.oninput = updateSearch;
    updateSearch();
    if (!canEdit) return;
    target.querySelector('[data-model-add]').onclick = () => window.openDirectoryModelCard('',period,'article');
    for (const button of target.querySelectorAll('[data-model-toggle]')) button.onclick = () => {
      const row = rows[Number(button.dataset.modelToggle)];
      if (!row || store !== window.ensureStore()) return;
      if (!window.setDirectoryModelArchived(row,period,!row.arch)) return;
      saveFolders();
    };
  }

  window.openDirectoryFolder = (id,date) => {
    if (date) editingMonth = window.directoryMonth(date);
    openFolderId = id;
    window.tab('dict');
  };

  let colorScan = null;
  document.addEventListener('skos-section-change', () => { colorScan = null; });
  window.renderDictTab = function () {
    const target = document.getElementById('tab-dict');
    if (!target) return;
    const store = window.ensureStore();
    const period = window.directoryEditingMonth();
    const all = sections(store,period);
    if (openFolderId === 'skos-cloud-settings' && !window.__skosReadOnly) {
      const template = document.getElementById('skos-settings-template');
      target.replaceChildren(template.content.cloneNode(true));
      const status = document.getElementById('skos-cloud-button').title;
      if (status) target.querySelector('#skos-cloud-settings').textContent = status;
      target.querySelector('[data-settings-back]').onclick = () => {
        openFolderId = '';
        window.renderDictTab();
      };
      return;
    }
    const current = all.find(folder => folder.id === openFolderId && !folder.hidden && !folder.arch);
    if (current?.key !== 'dictColors') colorScan = null;
    if (current?.key === 'dictColors' && window.directoryCanChange(period)) {
      const plans = autoColorPlans(variantEntries(store,'dictColors',period));
      if (plans.length || colorScan?.store !== store || colorScan.period !== period) {
        if (applyVariantMerges(store,'dictColors',period,plans)) {
          window.save(true);
          window.showToastProgress('Цвета и привязки обновлены.',3500);
        }
        colorScan = {store,period};
      }
    }
    if (!current) {
      openFolderId = '';
      renderFolders(target, store, all, period);
      mountPeriod(target,period);
      return;
    }

    if (current.accountFolder) {
      if (current.accountFolder === 'model') renderModelFolder(target,current,period);
      else renderAccountFolder(target, current, period);
      mountPeriod(target,period);
      return;
    }
    const previousSection = store.dictSub;
    store.dictSub = current.id;
    try {
      renderRecords();
    } finally {
      store.dictSub = previousSection;
    }

    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'btn';
    back.style.marginBottom = '12px';
    back.textContent = '← Все папки';
    back.onclick = () => {
      openFolderId = '';
      window.renderDictTab();
    };
    target.firstElementChild.replaceWith(back);
    if (current.custom) {
      const usage = window.directoryPurpose(current.custom,period);
      const note = document.createElement('p');
      note.textContent = 'Используется в: ' + (destinations.get(usage) || destinations.get(''));
      target.querySelector('.card-header')?.after(note);
      if (usage === 'marketplaceArticles') mountArticleLinks(target,current,period);
    }
    const title = target.querySelector('.card-title');
    if (title) title.textContent = current.label;
    const addRecord = target.querySelector('#skos-dir-add');
    if (addRecord) addRecord.textContent = '+ Добавить запись';
    mountVariantMerges(target,current,store,period);
    mountPeriod(target,period);
  };
})();
