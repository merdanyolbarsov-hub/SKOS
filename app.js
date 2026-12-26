/* === SKOS Finance — Чистое турбо-ядро (Часть 1/10) === */
(function () {
  'use strict';
  if (window.__SKOS_TURBO_CORE__) return;
  window.__SKOS_TURBO_CORE__ = true;

  window._CFG = {
    KEY: 'skos_v3_prod',
    FMAP: 'skos_v3_folder_names'
  };

  window.esc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  window.num = v => { if (typeof v === 'number') return Number.isFinite(v) ? v : 0; const n = parseFloat(String(v == null ? 0 : v).replace(/\u00A0/g, '').replace(/\s+/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
  window.normStr = v => String(v || '').replace(/^[\uFEFF\u200B]+/, '').trim();
  window.normKey = v => window.normStr(v).toLowerCase().replace(/[\s\-_]+/g, '');
  window.fmtR = n => Math.round(window.num(n)).toLocaleString('ru-RU') + ' ₽';
  window.fmtU = n => window.num(n).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' $';
  window.today = () => {
    const now = new Date();
    return String(now.getFullYear()).padStart(4,'0')+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
  };
  const storedFolderNames = () => { try { return JSON.parse(localStorage.getItem(window._CFG.FMAP) || '{}'); } catch (e) { return {}; } };
  window.getFolderNames = storedFolderNames;
  window.setFolderName = (a, t) => { const m = window.getFolderNames(); m[a] = t; try { localStorage.setItem(window._CFG.FMAP, JSON.stringify(m)); } catch (e) {} };

  window.db = {
    tab: 'dash', mode: 'FULL', rates: {}, locked: {}, initBalances: {},
    orgs: [
      { id: 'o1', name: 'ИП Каримов Артем', bank: 'ВТБ' }, { id: 'o2', name: 'ИП Джуманиязова Мавлюда', bank: 'Альфа-Банк' },
      { id: 'o3', name: 'ИП Джуманиязова Мавлюда', bank: 'Точка' }, { id: 'o4', name: 'ИП Джуманиязова Эльмира', bank: 'Альфа-Банк' },
      { id: 'o5', name: 'ИП Тыррыков Курбан', bank: 'ВТБ' }, { id: 'o6', name: 'ИП Керимов Сахет', bank: 'ВТБ' },
      { id: 'o7', name: 'ООО «Скос»', bank: 'Расчётный счёт ООО' }
    ],
    cashWallets: [
      { id: 'c1', name: 'Наличные RUB (Главный)', cur: 'RUB' }, { id: 'c2', name: 'Склад Москва RUB', cur: 'RUB' },
      { id: 'c3', name: 'Наличные USD Главный', cur: 'USD' }, { id: 'c4', name: 'Наличные USD Китай', cur: 'USD' },
      { id: 'c5', name: 'Наличные USD Туркменистан', cur: 'USD' }, { id: 'c6', name: 'Касым Туркменистан USD', cur: 'USD' }
    ],
    skus: [], reports: [], itemSales: [], dds: [], ddsHashes: {}, ddsCats: [], taxes: [], expenses: [],
    erp: {}
  };
  /* === Часть 2/10: Турбо-ускоритель файлов, Индекс-поиск товаров и Справочники === */
  const DEFAULT_CATS = [
    { id: 'c_1', grp: 'Поступления', name: 'Поступление от ВБ' }, { id: 'c_2', grp: 'Поступления', name: 'Поступление от Озон' },
    { id: 'c_3', grp: 'Поступления', name: 'Поступление от ЯМ' }, { id: 'c_4', grp: 'Поступления', name: 'Оптовые продажи / Безнал' },
    { id: 'c_5', grp: 'Поступления', name: 'Вклады от собственников RUB' }, { id: 'c_6', grp: 'Поступления', name: 'Прочие поступления' },
    { id: 'c_10', grp: 'Закуп и логистика', name: 'Закуп товара RUB' }, { id: 'c_11', grp: 'Закуп и логистика', name: 'Закуп товара USD' },
    { id: 'c_12', grp: 'Закуп и логистика', name: 'Сертификация товара' }, { id: 'c_13', grp: 'Закуп и логистика', name: 'Доставка по РФ до склада' },
    { id: 'c_14', grp: 'Закуп и логистика', name: 'Доставка из Китая' }, { id: 'c_15', grp: 'Закуп и логистика', name: 'Доставка из Турции' },
    { id: 'c_16', grp: 'Закуп и логистика', name: 'Федеральная таможенная служба' },
    { id: 'c_20', grp: 'Зарплата (ФОТ)', name: 'ФОТ склад' }, { id: 'c_21', grp: 'Зарплата (ФОТ)', name: 'ФОТ менеджеры' },
    { id: 'c_22', grp: 'Зарплата (ФОТ)', name: 'ФОТ офис' }, { id: 'c_23', grp: 'Зарплата (ФОТ)', name: 'ФОТ собственник' },
    { id: 'c_30', grp: 'Авто, командировки, офис', name: 'Авто расходы компании' }, { id: 'c_31', grp: 'Авто, командировки, офис', name: 'Командировки RUB' },
    { id: 'c_32', grp: 'Авто, командировки, офис', name: 'Аренда склада' }, { id: 'c_33', grp: 'Авто, командировки, офис', name: 'Содержание офиса' },
    { id: 'c_34', grp: 'Авто, командировки, офис', name: 'Программное обеспечение (1С / сервисы)' }, { id: 'c_35', grp: 'Авто, командировки, офис', name: 'Прочие расходы' },
    { id: 'c_40', grp: 'Налоги и банк', name: 'Комиссия РКО' }, { id: 'c_41', grp: 'Налоги и банк', name: 'АУСН' },
    { id: 'c_42', grp: 'Налоги и банк', name: 'УСН' }, { id: 'c_43', grp: 'Налоги и банк', name: 'НДС' }, { id: 'c_44', grp: 'Налоги и банк', name: 'ЕНП' },
    { id: 'c_50', grp: 'Переводы, валюта, ОС', name: 'Поступление — Перевод между счетами' }, { id: 'c_51', grp: 'Переводы, валюта, ОС', name: 'Выбытие — Перевод между счетами' }
  ];

  window.ensureStore = function () {
    if (!window.db || typeof window.db !== 'object') window.db = {};
    if (!window.db.erp || typeof window.db.erp !== 'object') window.db.erp = {};
    const e = window.db.erp;
    ['materials', 'matIn', 'orders', 'bom', 'fgStocks', 'defects', 'osList', 'contractors', 'contractorOps', 'staffList', 'payrollOps', 'taxDebts', 'customDictFolders'].forEach(k => { if (!Array.isArray(e[k])) e[k] = []; });
    if (!Array.isArray(e.dictMatCats)) e.dictMatCats = [{ name: 'Ткань', arch: false }, { name: 'Фурнитура', arch: false }, { name: 'Упаковка и бирки', arch: false }, { name: 'Услуги пошива', arch: false }];
    if (!Array.isArray(e.dictUnits)) e.dictUnits = [{ name: 'м2', arch: false }, { name: 'кг', arch: false }, { name: 'м', arch: false }, { name: 'шт', arch: false }, { name: 'усл', arch: false }];
    if (!Array.isArray(e.dictSuppliers)) e.dictSuppliers = [{ name: 'Турция', arch: false }, { name: 'Китай', arch: false }, { name: 'РФ', arch: false }, { name: 'Туркменистан', arch: false }];
    if (!Array.isArray(e.dictTaxTypes)) e.dictTaxTypes = [{ name: 'АУСН', arch: false }, { name: 'УСН', arch: false }, { name: 'НДС', arch: false }, { name: 'ЕНП', arch: false }, { name: 'Взносы ИП', arch: false }, { name: 'Патент', arch: false }];
    if (!Array.isArray(e.dictOpiuArticles)) e.dictOpiuArticles = [{ name: 'Аренда склада', arch: false }, { name: 'Программное обеспечение', arch: false }, { name: 'Административные и юридические услуги', arch: false }, { name: 'Федеральная таможенная служба', arch: false }, { name: 'Закуп товара / сырья USD', arch: false }, { name: 'Общепроизводственные расходы', arch: false }, { name: 'ФОТ и персонал', arch: false }];
    if (!Array.isArray(window.db.ddsCats) || !window.db.ddsCats.length) window.db.ddsCats = JSON.parse(JSON.stringify(DEFAULT_CATS));
    if (!e.dictSub) e.dictSub = 'opiu';
    if (!e.stkSub) e.stkSub = 'sum';
    return e;
  };

  // Индикатор прогресса для больших файлов (без заморозки браузера)
  window.showToastProgress = function (text, autoHideMs) {
    let el = document.getElementById('skos-turbo-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'skos-turbo-toast';
      el.style.cssText = 'position:fixed;bottom:18px;right:18px;z-index:99999;background:#0f172a;color:#fff;padding:11px 16px;border-radius:10px;font-size:13px;font-weight:600;box-shadow:0 10px 25px rgba(0,0,0,.3);border:1px solid #334155;';
      document.body.appendChild(el);
    }
    el.style.display = 'block';
    el.textContent = text;
    if (autoHideMs) setTimeout(() => { if (el) el.style.display = 'none'; }, autoHideMs);
  };

  const ymSkuKey = value => window.normStr(value).toLowerCase()
    .replace(/ё/g, 'е').replace(/[хм]/g, letter => letter === 'х' ? 'x' : 'm')
    .replace(/[\s_–—-]+/g, '');
  window.marketplaceModelKey = ymSkuKey;

  function addCatalogCandidate(index, key, item) {
    if (!key) return;
    if (!index.has(key)) index.set(key, { first: item, count: 0, costs: new Set() });
    const group = index.get(key);
    group.count++;
    const cost = window.num(item.usd);
    if (cost > 0) group.costs.add(cost);
  }

  // Мгновенный индекс 11 000+ ШК в памяти (Map)
  window.buildSkuIndex = function (period) {
    const byExact = new Map(), byClean = new Map(), byArt = new Map();
    const byYmVariant = new Map(), byYmModel = new Map();
    const reportFolders = window.db.erp?.reportProductFolders || {};
    const byReportFolder = new Map(Object.keys(reportFolders).map(art => [ymSkuKey(art),art]));
    const fNames = window.getFolderNames();
    (window.db.skus || []).forEach(s => {
      if (!s) return;
      const bc = window.normStr(s.bc), art = window.normStr(s.art);
      const kBc = window.normKey(bc).replace(/^0+/, '').replace(/^ozn/, '');
      const kArt = window.normKey(art);
      if (bc && (!byExact.has(bc) || window.num(s.usd) > 0)) byExact.set(bc, s);
      if (kBc && (!byClean.has(kBc) || window.num(s.usd) > 0)) byClean.set(kBc, s);
      if (kArt && (!byArt.has(kArt) || window.num(s.usd) > 0)) byArt.set(kArt, s);
      addCatalogCandidate(byYmModel, ymSkuKey(art), s);
      if (art && s.col && !['—', 'Базовый'].includes(s.col) && s.siz && s.siz !== '—') {
        addCatalogCandidate(byYmVariant, ymSkuKey(art + s.col + s.siz), s);
      }
      const explicitKeys = new Set([s.sku, s.offerId].map(ymSkuKey));
      for (const key of explicitKeys) {
        if (key !== ymSkuKey(art + (s.col || '') + (s.siz || ''))) addCatalogCandidate(byYmVariant, key, s);
      }
    });
    const byName = new Map();
    for (const item of window.db.skus || []) {
      const key = window.normStr(item.name).toLocaleLowerCase('ru');
      if (!key || !item.art) continue;
      if (!byName.has(key)) byName.set(key,new Set());
      byName.get(key).add(item.art);
    }
    for (const [art,title] of Object.entries(window.db.erp?.reportProductFolders || {})) {
      const key = window.normStr(title).toLocaleLowerCase('ru');
      if (!key) continue;
      if (!byName.has(key)) byName.set(key,new Set());
      byName.get(key).add(art);
    }
    return {byExact,byClean,byArt,fNames,byYmVariant,byYmModel,byName,period,
      ymLinks:window.db.erp?.ymArticleLinks || {}, marketLinks:window.db.erp?.marketArticleLinks || {},
      reportFolders, byReportFolder, articleLinks:period && window.directoryArticleLinks?.(period)};
  };
  /* === Часть 3/10: Сохранение, Облако Supabase, Кнопка «+» и Быстрый рендер === */
  window.cleanSkus = function () {
    if (!window.db || !Array.isArray(window.db.skus)) return false;
    const seen = new Set();
    window.db.skus = window.db.skus.filter(s => {
      if (!s) return false;
      const bc = window.normStr(s.bc || s.barcode);
      if (!bc || seen.has(bc)) return false;
      seen.add(bc); s.bc = bc;
      const v = window.num(s.usd !== undefined ? s.usd : s.costUsd);
      if (v < 0 || v > 5000) { s.usd = 0; s.isNew = true; } else { s.usd = v; }
      return true;
    });
    return true;
  };

  let saveT = null;
  window.flushLocalSave = () => {
    if (!window.db || window.__skosReadOnly) return;
    window.cleanSkus();
    try { localStorage.setItem(window._CFG.KEY, JSON.stringify(window.db)); } catch (e) {}
  };
  window.save = immediate => {
    if (window.__skosReadOnly) return;
    clearTimeout(saveT);
    if (immediate) window.flushLocalSave();
    else saveT = setTimeout(window.flushLocalSave, 400);
    queueAccountingRefresh();
  };
  window.addEventListener('beforeunload', window.flushLocalSave);

  window.curPer = () => (document.getElementById('f-yr')?.value || '2026') + '-' + (document.getElementById('f-mo')?.value || '11');
  const payrollCashWallets = [
    {id: 'payroll-rub', name: 'Касса зарплаты RUB', cur: 'RUB'},
    {id: 'payroll-usd', name: 'Касса зарплаты USD', cur: 'USD'}
  ];
  window.getBankWallets = () => (window.db.orgs || []).filter(org => !org.directoryOnly)
    .map(org => ({id: org.id, name: org.name + ' (' + org.bank + ')', cur: 'RUB', arch: org.walletArchived}));
  window.getCashWallets = () => {
    const wallets = window.db.cashWallets || [];
    const historicalIds = new Set(payrollCashWallets.map(wallet => wallet.id));
    const referenced = new Set([
      ...Object.keys(window.db.initBalances || {}).filter(id => window.num(window.db.initBalances[id])),
      ...(window.db.dds || []).map(entry=>entry.wal).filter(id=>historicalIds.has(id)),
      ...(window.db.erp?.payrollOps || []).map(entry=>entry.walletId || entry.cashId || entry.wallet).filter(id=>historicalIds.has(id)),
      ...(window.ddsOpeningCorrections ? [...window.ddsOpeningCorrections().keys()] : [])
    ]);
    const regular = wallets.filter(wallet=>!historicalIds.has(wallet.id));
    const historic = payrollCashWallets.filter(wallet=>referenced.has(wallet.id))
      .map(wallet=>({...wallet,...wallets.find(existing=>existing.id===wallet.id),arch:true,legacyPayroll:true}));
    return [...regular,...historic];
  };

  const isAccountingMonth = month => /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  const defaultRate = 80;
  const manualRateKey = 'skos_manual_default_rate';
  const parseManualRate = value => /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value)
    ? Number(value.replace(',', '.')) : NaN;
  const savedMonthRate = month => {
    const rate = window.num(window.db.rates?.[month]);
    return rate > 0 ? rate : 0;
  };
  const stockClosingRate = month => {
    const rate = window.num(window.db.erp?.stockClosures?.[month]?.rate);
    return rate > 0 ? rate : 0;
  };
  window.getRate = period => {
    const month = period || window.curPer();
    const rate = savedMonthRate(month);
    if (rate) return rate;
    if (window.db.locked?.[month]) return stockClosingRate(month) || defaultRate;
    return window.num(localStorage.getItem(manualRateKey)) || defaultRate;
  };
  window.getAccountingRate = period => {
    const month = period || window.curPer();
    return window.num(window.db.erp?.accountingRates?.[month]) ||
      savedMonthRate(month) || stockClosingRate(month) || defaultRate;
  };
  window.preserveAccountingRate = month => {
    const rates = window.ensureStore().accountingRates ||= {};
    rates[month] ||= window.getAccountingRate(month);
  };
  function displayedRate(month) {
    const text = window.db.rateText?.[month];
    const rate = window.getRate(month);
    const saved = savedMonthRate(month);
    if (saved && typeof text === 'string' && parseManualRate(text) === saved) return text;
    return String(Number(rate.toFixed(2)));
  }
  window.setRate = value => {
    if (window.__skosReadOnly) return;
    const month = window.curPer();
    if (!isAccountingMonth(month)) return window.onPerChange();
    if (window.db.locked?.[month]) {
      window.onPerChange();
      return alert('Курс зафиксирован. Для изменения откройте этот месяц.');
    }
    const text = String(value).trim();
    const rate = parseManualRate(text);
    if (Number.isFinite(rate) && rate > 0 &&
        (rate !== savedMonthRate(month) || text !== window.db.rateText?.[month])) {
      window.preserveAccountingRate(month);
      (window.db.rates ||= {})[month] = rate;
      (window.db.rateText ||= {})[month] = text;
      try { localStorage.setItem(manualRateKey, String(rate)); } catch {}
      window.saveRateDraft?.(month);
      window.save(true);
    }
    window.onPerChange();
  };
  window.closeAccountingMonth = month => {
    if (window.__skosReadOnly || !isAccountingMonth(month) || window.db.locked?.[month]) return;
    window.preserveAccountingRate(month);
    (window.db.rates ||= {})[month] = window.getRate(month);
    window.captureStockMonth(month);
    (window.db.locked ||= {})[month] = true;
  };
  window.reopenAccountingMonth = month => {
    if (window.__skosReadOnly || !isAccountingMonth(month) || !window.db.locked?.[month]) return;
    window.preserveAccountingRate(month);
    (window.db.rates ||= {})[month] = window.getRate(month);
    window.db.locked[month] = false;
    window.directoryReopen?.(month);
    window.reopenStockMonth(month,'finance');
  };
  window.onPerChange = () => {
    const period = window.curPer();
    const hasMonth = isAccountingMonth(period);
    const hasClosingCenter = Number(period.slice(0,4)) >= 2027;
    const locked = hasMonth && Boolean(window.db.locked?.[period]);
    const rate = document.getElementById('usd-rate');
    if (rate) {
      rate.value = hasMonth ? displayedRate(period) : '';
      rate.readOnly = window.__skosReadOnly || !hasMonth || locked;
      const state = !hasMonth ? 'Выберите месяц' : locked
        ? (savedMonthRate(period) || stockClosingRate(period) ? 'Зафиксирован' : 'Базовый курс') : period;
      document.getElementById('usd-rate-state').textContent = state;
      rate.title = state;
    }
    const button = document.getElementById('lock-btn');
    if (button) {
      button.querySelector('span').textContent = hasMonth ? (locked ? 'Месяц закрыт' : 'Месяц открыт') : 'Выберите месяц';
      const nextAction = locked ? (hasClosingCenter ? 'Сверка месяца' : 'Открыть период') : 'Проверить месяц';
      const detail = button.querySelector('.month-action-detail');
      detail.textContent = hasMonth ? nextAction : '';
      detail.hidden = !hasMonth;
      button.title = hasMonth ? nextAction + ' · ' + period : 'Выбрать год и месяц';
      if (!hasMonth || !locked || hasClosingCenter) button.setAttribute('aria-haspopup','dialog');
      else button.removeAttribute('aria-haspopup');
      button.setAttribute('aria-pressed',String(locked));
    }
    window.render();
  };
  window.toggleLock = () => {
    if (window.__skosReadOnly) return;
    const period = window.curPer();
    if (!isAccountingMonth(period)) return openMonthPicker();
    if (Number(period.slice(0,4)) >= 2027) return window.openMonthReconciliation(period);
    if (window.db.locked?.[period]) window.reopenAccountingMonth(period);
    else window.closeAccountingMonth(period);
    window.save(true);
    window.onPerChange();
  };
  function updateModeControls() {
    for (const [mode,id] of [['FULL','m-full'],['MP','m-mp']]) {
      const active = (window.db.mode || 'FULL') === mode;
      const button = document.getElementById(id);
      button.classList.toggle('btn-primary',active);
      button.setAttribute('aria-pressed',String(active));
    }
  }
  window.setMode = mode => {
    window.db.mode = mode;
    updateModeControls();
    document.getElementById('skos-management').open = false;
    window.render();
  };
  window.openMan = (fromUpload = false) => {
    if (window.__skosReadOnly) return;
    window.fillAllSelects('rep');
    if (fromUpload) for (const field of ['org','mp','yr','mo']) {
      const value = document.getElementById('up-'+field).value;
      const select = document.getElementById('mn-'+field);
      if ([...select.options].some(option => option.value === value)) select.value = value;
    }
    window.refreshMarketplaceShopSelectors?.();
    if (fromUpload && document.getElementById('mn-shop')) document.getElementById('mn-shop').value = document.getElementById('up-shop').value;
    document.getElementById('m-man')?.classList.remove('hidden');
  };
  window.openTransferModal = () => {
    const date = document.getElementById('tr-date');
    if (date && !date.value) date.value = window.today();
    window.fillAllSelects('dds');
    document.getElementById('m-trf')?.classList.remove('hidden');
    window.calcTrf?.();
  };
  window.closeModals = () => { document.getElementById('m-man')?.classList.add('hidden'); document.getElementById('m-trf')?.classList.add('hidden'); };

  window.refreshQuickSelect = (type, selectId, selected) => {
    const select = document.getElementById(selectId);
    if (!select) return;
    const prev = selected ?? select.value;
    const period = window.directorySelectMonth(selectId);
    if (selectId === 'd-party' && type==='contractors' || type==='cashWallets') {
      window.fillAllSelects();
      const value = type==='cashWallets' ? window.directoryWallets(period).find(row=>row.name===prev || row.id===prev)?.id : prev;
      if ([...select.options].some(option=>option.value===value)) select.value = value;
      return;
    }
    if (type === 'models') select.innerHTML = window.getModelsOptions(prev,period);
    else if (type === 'ddsCats') select.innerHTML = window.buildDdsCatOptions(prev,period);
    else if (type === 'orgs') {
      select.replaceChildren(...window.directoryRows('orgs',period).filter(row=>!row.arch).map(row=>new Option(row.dirLabel,row.name)));
    } else {
      const placeholder = [...select.options].find(option => option.value === '')?.cloneNode(true);
      select.innerHTML = window.getDictOptions(window.directoryRows(type,period), prev);
      if (placeholder) select.prepend(placeholder);
    }
    if ([...select.options].some(option => option.value === prev)) select.value = prev;
    select.dispatchEvent(new Event('change', {bubbles: true}));
  };

  window.quickAdd = (type, title, selectId) => {
    if (window.__skosReadOnly) return;
    if (!['orgs', 'models', 'materials'].includes(type)) {
      window.openQuickDirectory(type, title, selectId);
      return;
    }
    const period = window.directorySelectMonth(selectId);
    if (!window.directoryCanChange(period)) return;
    if (type === 'orgs') return window.addDirectoryOrganization?.(id=>{
      const name = window.db.orgs.find(row=>row.id===id)?.name;
      window.fillAllSelects();
      if (name) document.getElementById(selectId).value = name;
    },period);
    const fields = [['name', 'Название', '']];
    if (type === 'models') fields.push(['art', 'Артикул папки', '']);
    if (type === 'materials') {
      const opts = key => window.directoryRows(key,period).filter(row => !row.arch).map(row => row.name);
      fields.push(['cat', 'Категория', opts('dictMatCats')[0] || 'Ткань', opts('dictMatCats')],
        ['unit', 'Единица измерения', 'шт', opts('dictUnits')]);
    }
    window.editJournalRecord('Добавить · ' + title, fields, values => {
      if (!window.directoryCanChange(period)) return 'Выбранный месяц закрыт.';
      const {name, art, cat, unit} = values;
      const same = (a, b) => window.normStr(a).toLocaleLowerCase('ru') === window.normStr(b).toLocaleLowerCase('ru');
      if (type === 'models') {
        if (Object.keys(window.getFolderNames()).some(key => same(key, art)) ||
            (window.db.skus || []).some(row => same(row.art, art) || same(row.bc, art))) {
          return 'Этот артикул уже есть в каталоге.';
        }
        window.setFolderName(art, name);
        window.db.skus.unshift({id: 's_' + crypto.randomUUID(), name, art, col: '—', siz: '—',
          bc: art, usd: 0, src: 'Вручную', isNew: true});
      } else {
        const materials = window.ensureStore().materials;
        if (materials.some(row => same(row.name, name))) return 'Материал с таким названием уже существует.';
        const row = {name,cat,unit,initQty:0,initUsd:0};
        window.updateDirectoryRecord(row,period,{exists:true},true);
        materials.unshift(row);
      }
      window.save(true);
      window.refreshQuickSelect(type, selectId, name);
    });
  };

  window.withPlusBtn = (lbl, type, title, selId) => window.__skosReadOnly
    ? '<label>' + lbl + '</label>'
    : `<label style="display:flex;justify-content:space-between;align-items:center"><span>${lbl}</span><button type="button" class="btn" aria-label="Открыть справочник: ${window.esc(title)}" style="padding:0 6px;font-size:11px;line-height:1.3;background:#eff6ff;color:#1d4ed8;border-color:#93c5fd" onclick="quickAdd('${type}','${title}','${selId}')">+</button></label>`;

  window.exportJson = () => {
    if (window.__skosReadOnly) return;
    if (window.downloadSkosPortableBackup) return window.downloadSkosPortableBackup();
    window.showToastProgress('Дождитесь загрузки безопасной выгрузки.',3500);
  };


  window.tab = id => {
    if (id === 'set') id = 'dict';
    const previous = window.db.tab;
    window.db.tab = id;
    if (previous !== id) {
      const section = document.getElementById(previous === 'unit' ? 'page-unit' : 'tab-' + previous);
      for (const folder of section?.querySelectorAll('details[open]') || []) folder.open = false;
      document.dispatchEvent(new Event('skos-section-change'));
    }
    document.getElementById('skos-cloud-button').hidden = id !== 'dash';
    if (previous !== id) document.getElementById('skos-management').open = false;
    if (previous !== id && ['help','dot-reports'].some(view => previous === view || id === view)) document.querySelector('.content').scrollTop = 0;
    updateModeControls();
    ['dash', 'abc', 'unit', 'sold', 'rep', 'sku', 'stk', 'finished', 'fbo', 'dds', 'exp', 'sup', 'trade', 'dict', 'opiu', 'balance', 'help', 'dot-reports', 'sales-process','wb-finance'].forEach(t => {
      document.getElementById(t==='unit' ? 'page-unit' : 'tab-'+t)?.classList.toggle('hidden',t!==id);
      const button = document.getElementById('nav-' + t);
      const selected = t === (id === 'sku' ? 'dict' : id === 'rep' ? 'dot-reports' : id);
      button?.classList.toggle('active',selected);
      if (selected) button?.setAttribute('aria-current','page');
      else button?.removeAttribute('aria-current');
    });
    const view = document.getElementById(id==='unit' ? 'page-unit' : 'tab-'+id);
    window.render(previous!==id && Boolean(view?.firstElementChild));
  };

  const summaryFilterIds = ['f-yr', 'f-mo', 'f-cmp', 'f-org', 'f-mp'];
  const summaryFilterKey = 'skos_summary_filters';
  const summaryMarketplaceValue = value=>window.skosSummaryMarketplace.normalizeMarketplace(value) || 'ALL';
  function restoreSummaryFilters() {
    // Each new page opens on the current Moscow month and all stores/marketplaces.
    // Manual filters remain active for the lifetime of the page.
    const mskDate = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const saved = {'f-yr':mskDate.slice(0,4),'f-mo':mskDate.slice(5,7),'f-cmp':'MOM','f-org':'ALL','f-mp':'ALL'};
    for (const id of summaryFilterIds) {
      if (id === 'f-org') window.fillAllSelects('dash');
      const select = document.getElementById(id);
      const stored = saved[id] ?? select?.value;
      const value = id==='f-mp' ? summaryMarketplaceValue(stored) : stored;
      if (select && Array.from(select.options).some(option => option.value === value)) select.value = value;
      else if (id==='f-org' && Array.from(select?.options||[]).some(option=>option.value==='DOT:ALL')) select.value='DOT:ALL';
      select?.addEventListener('change', () => {
        if (id==='f-mp') select.value = summaryMarketplaceValue(select.value);
        try {
          const filters = Object.fromEntries(summaryFilterIds.map(field => [field, document.getElementById(field)?.value]));
          localStorage.setItem(summaryFilterKey, JSON.stringify(filters));
        } catch {}
        if (id==='f-mp') window.render();
      });
    }
  }

  function openMonthPicker() {
    if (document.getElementById('skos-month-picker')) return;
    const template = document.getElementById('skos-month-picker-template');
    const dialog = template.content.firstElementChild.cloneNode(true);
    const form = dialog.querySelector('form');
    const year = document.getElementById('f-yr');
    const month = document.getElementById('f-mo');
    const loadOptions = (target,source) => {
      target.replaceChildren(...[...source.options].filter(option=>option.value!=='ALL').map(option=>option.cloneNode(true)));
    };
    loadOptions(form.elements.year,year);
    loadOptions(form.elements.month,month);
    const [currentYear,currentMonth] = window.today().split('-');
    form.elements.year.value = year.value==='ALL' ? currentYear : year.value;
    form.elements.month.value = month.value==='ALL' ? (form.elements.year.value===currentYear ? currentMonth : '01') : month.value;
    dialog.querySelector('[data-month-cancel]').onclick = () => dialog.close();
    form.onsubmit = event => {
      event.preventDefault();
      if (window.__skosReadOnly) return dialog.close();
      year.value = form.elements.year.value;
      month.value = form.elements.month.value;
      month.dispatchEvent(new Event('change',{bubbles:true}));
      dialog.close();
      window.tab('dash');
    };
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }

  window.loadViewFilter = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem('skos_view_' + key)) ?? fallback; }
    catch { return fallback; }
  };
  window.saveViewFilter = (key,value) => {
    try { localStorage.setItem('skos_view_' + key,JSON.stringify(value)); } catch {}
  };
  const boundFilters = new WeakSet();
  function bindViewFilters(controls) {
    let restored = false;
    for (const select of controls) {
      if (!select || boundFilters.has(select)) continue;
      boundFilters.add(select);
      const value = window.loadViewFilter(select.id,select.value);
      if (value !== select.value && Array.from(select.options).some(option=>option.value===value)) {
        select.value = value;
        restored = true;
      }
      select.addEventListener('change',()=>{
        if (!window.marketplaceAbcDemo?.()) window.saveViewFilter(select.id,select.value);
      },true);
    }
    return restored;
  }

  const accountingViews = { dash: 'renderDashTab', abc: 'renderAbcTab', unit: 'renderUnitTab', sold: 'renderSoldGoods', rep: 'renderRepTab', sku: 'renderSkuTab', stk: 'renderStkTab', finished: 'renderFinishedStockReport', fbo: 'renderMarketplaceStock', dds: 'renderDdsTab', exp: 'renderExpTab', sup: 'renderSupTab', dict: 'renderDictTab', opiu: 'renderOpiuTab', balance: 'renderBalanceTab', 'sales-process':'renderSalesProcess','wb-finance':'renderWBFinance' };
  const viewRenderers = {...accountingViews,trade:'renderTradeTab',help:'renderSkosGuide','dot-reports':'renderDotReports'};
  let queuedRender, paintingAccounting = false;
  function scheduleRender(afterTabPaint,accountingState) {
    if (queuedRender) {
      queuedRender.accountingState = queuedRender.accountingState && accountingState;
      return;
    }
    const request = queuedRender = {accountingState};
    const draw = () => {
      queuedRender = null;
      const act = window.db.tab || 'dash';
      if (request.accountingState && (request.accountingState!==window.db || !Object.hasOwn(accountingViews,act))) return;
      paintingAccounting = Object.hasOwn(accountingViews,act);
      try {
        window.ensureStore();
        window.initializeProductionModelCosts?.();
        window.fillAllSelects?.(act);
        const renderer = viewRenderers[act];
        if (renderer && typeof window[renderer] === 'function') window[renderer]();
      } finally {
        paintingAccounting = false;
      }
    };
    requestAnimationFrame(afterTabPaint===true ? ()=>requestAnimationFrame(draw) : draw);
  }
  function queueAccountingRefresh() {
    if (!paintingAccounting && Object.hasOwn(accountingViews,window.db.tab || 'dash')) scheduleRender(false,window.db);
  }
  window.render = (afterTabPaint = false) => scheduleRender(afterTabPaint,null);
  /* === Часть 5/10: Сводка руководителя (KPI, ИП/ООО, МП и детализация) === */
  window.calcStockStats = function (cutoff = '', materialsOnly = false) {
    const e = window.ensureStore(), map = new Map();
    const included = date => !cutoff || !date || date <= cutoff;
    e.materials.forEach((m, idx) => {
      if (m?.name) map.set(m.name, {
        idx, name: m.name, unit: m.unit || 'шт', cat: m.cat || 'Ткань',
        initialQty: window.num(m.initQty), qty: window.num(m.initQty), usd: window.num(m.initUsd),
        receivedQty: 0, orderQty: 0, defectQty: 0, plannedQty: 0, queuedQty: 0, minQty: window.num(m.minQty)
      });
    });
    e.matIn.forEach(inc => {
      if (!included(inc.date)) return;
      const row = map.get(inc.matName);
      if (!row) return;
      const qty = window.num(inc.qty);
      row.receivedQty += qty;
      row.qty += qty;
      row.usd += window.num(inc.totalUsd) || qty * window.num(inc.priceUsd);
    });
    const deduct = (row, qty, price) => {
      const average = row.qty > 0 ? row.usd / row.qty : window.num(price);
      row.qty -= qty;
      row.usd -= qty * average;
    };
    for (const order of e.orders) {
      if (!included(order.date) || order.status==='NEW') continue;
      if (order.production && (!order.production.legacy || order.production.issues.length)) {
        const issued = window.productionTotals(order.production,cutoff).issued;
        for (const issue of order.production.issues) {
          if (!included(issue.date)) continue;
          for (const line of issue.materials) {
            const row = map.get(line.matName);
            if (!row) continue;
            row.orderQty += line.usedQty;
            row.qty -= line.usedQty;
            row.usd -= line.usedQty * line.priceUsd;
          }
        }
        if (order.production.autoAllocate) {
          for (const need of window.productionNeeds(order,cutoff)) {
            const row = map.get(need.name);
            if (row) row.queuedQty += need.shortage;
          }
          continue;
        }
        for (const line of order.production.recipe || order.lines || []) {
          if (line.service) continue;
          const row = map.get(line.matName);
          if (row) row.plannedQty += (line.norm ?? window.num(line.usedQty)/window.num(order.qty)) * (order.qty-issued);
        }
        continue;
      }
      for (const line of order?.lines || []) {
        const row = map.get(line.matName);
        if (!row) continue;
        const qty = window.num(line.usedQty);
        if (order.status === 'DONE' && included(order.doneDate)) {
          row.orderQty += qty;
          deduct(row, qty, line.priceUsd);
        } else row.plannedQty += qty;
      }
    }
    for (const defect of e.materialDefects || []) {
      if (!included(defect.date)) continue;
      const row = map.get(defect.material);
      if (!row) continue;
      const qty = window.num(defect.qty);
      row.defectQty += qty;
      if (Number.isFinite(defect.priceUsd)) {
        row.qty -= qty;
        row.usd -= qty * defect.priceUsd;
      } else deduct(row, qty);
    }
    let rawUsd = 0, wipUsd = 0;
    const matRows = Array.from(map.values()).map(m => { if (m.usd > 0) rawUsd += m.usd; m.avg = m.qty > 0 ? m.usd / m.qty : 0; return m; });
    if (materialsOnly) return {matRows,rawUsd};
    for (const order of e.orders) {
      if (!included(order.date) || order.status==='NEW') continue;
      if (order.production && (!order.production.legacy || order.production.issues.length)) {
        wipUsd += window.productionTotals(order.production,cutoff).wipUsd;
      } else if (order.status === 'WIP' || !included(order.doneDate)) wipUsd += window.num(order.totalUsd);
    }
    const finished = window.finishedGoodsByLocation(e,cutoff);
    const fgUsd = finished.reduce((sum,row)=>sum+row.usd,0);
    return { matRows, finished, rawUsd, wipUsd, fgUsd, totalUsd: rawUsd + wipUsd + fgUsd };
  };

  const reportItemId = row => {
    for (const value of [row?.repId,row?.rId,row?.reportId]) {
      if (typeof value==='string' && value.trim()) return value.trim();
      if (Number.isSafeInteger(value)) return value;
    }
  };
  window.reportItemId = reportItemId;

  window.reportQuantities = function (reports) {
    const quantities = new Map(reports.map(report => [report.id, {sold:0, returned:0}]));
    for (const row of window.db.itemSales || []) {
      const total = quantities.get(reportItemId(row));
      if (!total) continue;
      const returned = window.num(row.rQty ?? row.rq ?? row.retQty);
      total.sold += row.sQty == null ? window.num(row.sold ?? row.q ?? row.qty) + returned : window.num(row.sQty);
      total.returned += returned;
      if (row.missingQuantity) total.missing = true;
    }
    for (const report of reports) {
      const detail = quantities.get(report.id);
      if (!(detail.sold > 0 || detail.returned > 0)) {
        detail.sold = window.num(report.sQty);
        detail.returned = window.num(report.rQty);
      }
      const proof = report.mp === 'YM' ? report.ymPdfProof?.statistics : null;
      const compensationOnly = proof?.gross === 0 && proof.refunds === 0 && proof.sold === 0 && proof.returned === 0 &&
        !window.num(report.ret) && verificationCents(report.rev) === verificationCents(reportDocumentAmounts(report).compensation ?? 0);
      detail.missing = Boolean(detail.missing || report.partialDetails?.some(field=>field==='sQty' || field==='rQty') ||
        (!compensationOnly && !detail.sold && !detail.returned && (window.num(report.rev) || window.num(report.ret))));
    }
    return quantities;
  };

  function filterMarketplaceReports(reports, yr, mo, account, marketplace, scheme = 'ALL') {
    return reports.filter(report => {
      const [year, month] = window.reportPeriod(report).split('-');
      return (yr === 'ALL' || String(yr) === year) && (mo === 'ALL' || String(mo) === month) &&
        (account === 'ALL' || account === report.org) && (marketplace === 'ALL' || marketplace === report.mp) &&
        (scheme === 'ALL' || report.scheme === scheme || (scheme === 'FBO' && report.scheme === 'FBY'));
    });
  }

  const isHistoricalWb = report => report.mp === 'WB' && report.source === 'sheets-2026' &&
    window.reportPeriod(report).startsWith('2026-');
  // The remainder of a manually entered document total can contain several kinds of fees.
  const useWbOtherAsAdvertising = report => report.mp === 'WB' && reportDocumentAmounts(report).fees == null;
  const wbWithheldPoints = report => report.mp === 'WB' && report.otherExpenses != null && reportDocumentAmounts(report).fees == null
    ? verificationCents(window.num(report.marketplacePoints)) : 0;
  const otherExpensesWithoutPoints = report => report.otherExpenses == null ? null : window.num(report.otherExpenses) - wbWithheldPoints(report)/100;
  const wbAdvertisingTransfer = report => useWbOtherAsAdvertising(report) ? window.num(otherExpensesWithoutPoints(report)) : 0;
  const readOtherMarketplaceExpenses = report => useWbOtherAsAdvertising(report) ? 0 : otherExpensesWithoutPoints(report);

  const isManualMarketplaceReport = report=>report?.source==='manual' ||
    Boolean(report && !report.source && !report.sources?.length && /^r_\d+$/u.test(String(report.id)) &&
      Object.hasOwn(report,'bo') && Object.hasOwn(report,'expectedPayout'));
  window.isManualMarketplaceReport = isManualMarketplaceReport;

  // Compare source documents using their original totals. The financial views
  // derive a payout basis separately without changing the saved report.
  window.marketplaceReportFinance = function (report) {
    if (isManualMarketplaceReport(report)) {
      const sales = executiveReportMoney(report);
      const cogs = executiveAmount(report.cogs) ?? executiveAmount(report.cost);
      const profit = sales.net!=null && sales.fees!=null && cogs!=null && !sales.feesIncomplete ?
        sales.net-sales.fees-cogs : null;
      return {revenue:sales.net,sourceRevenue:sales.net,gross:sales.gross,returned:sales.returned,
        discounts:sales.discounts,reconciliation:sales.reconciliation,ads:sales.ads,log:sales.log,com:sales.com,
        cogs,fees:sales.fees,payout:sales.payout,profit,recorded:sales.payoutRecorded,
        manualBuyoutPercent:sales.manualBuyoutPercent,soldUnits:sales.soldUnits,returnUnits:sales.returnUnits};
    }
    const cents = field => verificationCents(window.num(report[field]));
    const sourceRevenue = cents('rev'), withheld = wbWithheldPoints(report);
    const transfer = verificationCents(wbAdvertisingTransfer(report));
    const ads = cents('ads') + transfer, log = cents('log'), com = cents('com') - withheld - transfer;
    const cogs = cents('cogs'), fees = ads + log + com;
    const recorded = hasReportPayout(report);
    const points = cents('marketplacePoints');
    const excludedOzonPoints = report.mp === 'OZON' && recorded && sourceRevenue-fees-cents('expectedPayout') === points;
    const discounts = withheld + (report.mp === 'YM' || excludedOzonPoints ? points : 0);
    const revenue = recorded ? cents('expectedPayout') + fees : sourceRevenue - discounts;
    const reconciliation = revenue - (sourceRevenue - discounts);
    return {revenue,sourceRevenue,discounts,reconciliation,ads,log,com,cogs,fees,payout:revenue-fees,profit:revenue-fees-cogs,recorded};
  };

  function marketplaceSalesAmounts(report, finance = window.marketplaceReportFinance(report)) {
    if (isManualMarketplaceReport(report)) {
      return {gross:finance.gross,returned:finance.returned,net:finance.revenue,compensation:0};
    }
    const returned = verificationCents(window.num(report.ret));
    const compensation = verificationCents(window.num(reportDocumentAmounts(report).compensation));
    return {gross:finance.sourceRevenue+returned-compensation,returned,net:finance.revenue,compensation};
  }

  function revenueRows({grossSales,ret,compensation,discounts,reconciliation}) {
    return [
      ['Продажи до возвратов',grossSales], ['Возвраты',ret],
      ...(compensation ? [['Компенсации',compensation]] : []),
      ...(discounts ? [['Баллы и скидки',-discounts]] : []),
      ...(reconciliation ? [['Сверка с начислениями',reconciliation]] : [])
    ];
  }

  const expenseMonth = expense => expense.yr+'-'+String(expense.mo).padStart(2,'0');
  const quarterMonths = {1:['01','02','03'],2:['04','05','06'],3:['07','08','09'],4:['10','11','12']};
  const taxPeriods = tax => tax.per ? [tax.per] : (quarterMonths[Number(tax.kv)] || []).map(month=>tax.yr + '-' + month);
  const lockedTaxMonth = tax => taxPeriods(tax).find(period=>window.db.locked?.[period]);
  const lockedMonthMessage = month => 'Месяц ' + month + ' закрыт. Откройте его для исправления.';
  const confirmQuarterTax = tax => !lockedTaxMonth(tax) ||
    confirm('Сохранить налог за '+tax.kv+' квартал '+tax.yr+' года? В ОПиУ обновится налог за месяцы этого квартала, включая закрытые.');

  function taxAccruals(tax,read = value=>verificationCents(window.num(value))) {
    const total = read(tax.per ? tax.mSum ?? tax.amt : tax.amt);
    if (total==null) return [];
    if (tax.per) return [[tax.per,total]];
    const portion = Math.trunc(total/3);
    return taxPeriods(tax).map((period,index)=>[period,index===2 ? total-2*portion : portion]);
  }

  window.taxAccrualThrough = (from,through,visible=()=>true) => (window.db.taxes || []).filter(tax=>visible(tax.org))
    .reduce((sum,tax)=>sum + taxAccruals(tax)
    .reduce((total,[period,cents])=>isAccountingMonth(period) && period>=from && period<=through ? total+cents : total,0),0)/100;

  const activeFinanceOwner = () => window.skosOrganizationArchive?.predicate(window.db)?.visible || (()=>true);
  function periodOrgCharges(yr, mo, org) {
    const visible = activeFinanceOwner();
    let taxCents = 0, expRub = 0;
    let hasTaxAccruals = false, hasOperatingExpenses = false;
    for (const tax of window.db.taxes || []) {
      if (!visible(tax.org) || (org !== 'ALL' && tax.org !== org)) continue;
      for (const [period,cents] of taxAccruals(tax)) {
        if ((yr !== 'ALL' && period.slice(0,4) !== String(yr)) || (mo !== 'ALL' && period.slice(-2) !== mo)) continue;
        hasTaxAccruals = true;
        taxCents += cents;
      }
    }
    for (const expense of window.db.expenses || []) {
      if (!visible(expense.org) || (yr !== 'ALL' && String(expense.yr) !== String(yr)) || (org !== 'ALL' && expense.org !== org)) continue;
      const period = expenseMonth(expense);
      if (mo !== 'ALL' && period.slice(-2) !== mo) continue;
      hasOperatingExpenses = true;
      expRub += window.num(expense.amt) * (expense.cur === 'USD' ? window.getAccountingRate(period) : 1);
    }
    if(org==='ALL'){
      for(const [period,value] of Object.entries(window.db.erp?.groupExpenseTotalsV1||{})){
        if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)||!Number.isFinite(value)||value<0||(yr!=='ALL'&&period.slice(0,4)!==String(yr))||(mo!=='ALL'&&period.slice(-2)!==mo))continue;
        expRub+=value;hasOperatingExpenses=true;
      }
    }
    return {taxMonth:taxCents/100,expRub,hasTaxAccruals,hasOperatingExpenses};
  }

  function fixedAssetStartMonth(asset) {
    const period = String(asset?.assetStart || '').slice(0,7);
    return isAccountingMonth(period) ? period : '';
  }

  const fixedAssetMonthIndex = period => Number(period.slice(0,4))*12 + Number(period.slice(5,7));

  function marketplacePeriodStats(reps) {
    let rev = 0, ret = 0, ads = 0, log = 0, com = 0, cogs = 0;
    let sourceRevenue = 0, grossSales = 0, compensation = 0, discounts = 0, reconciliation = 0;
    for (const report of reps) {
      const money = window.marketplaceReportFinance(report);
      const sales = marketplaceSalesAmounts(report,money);
      rev += sales.net;
      ret += sales.returned;
      grossSales += sales.gross;
      compensation += sales.compensation;
      ads += money.ads;
      log += money.log;
      com += money.com;
      cogs += money.cogs;
      sourceRevenue += money.sourceRevenue;
      discounts += money.discounts;
      reconciliation += money.reconciliation;
    }
    const mpFee = (ads + log + com)/100, afterMp = (rev - ads - log - com)/100, mpProf = (rev - ads - log - com - cogs)/100;
    rev /= 100; ret /= 100; ads /= 100; log /= 100; com /= 100; cogs /= 100;
    return {rev,ret,ads,log,com,mpFee,afterMp,cogs,mpProf,reportCount:reps.length,
      sourceRevenue:sourceRevenue/100,grossSales:grossSales/100,compensation:compensation/100,
      discounts:discounts/100,reconciliation:reconciliation/100};
  }

  window.calcPeriodStats = function (yr, mo, orgF, mp = 'ALL', scheme = 'ALL') {
    const visible = activeFinanceOwner();
    const financial = marketplacePeriodStats(filterMarketplaceReports((window.db.reports || []).filter(row=>visible(row?.org)), yr, mo, orgF, mp, scheme));
    let depMonth = 0, defectRub = 0;
    const includeOrgCosts = window.db.mode === 'FULL' && mp === 'ALL' && scheme === 'ALL';
    const charges = includeOrgCosts ? periodOrgCharges(yr,mo,orgF) :
      {taxMonth:0,expRub:0,hasTaxAccruals:false,hasOperatingExpenses:false};
    if (includeOrgCosts) {
      const e = window.ensureStore();
      const months = mo === 'ALL' ? Array.from({length:12}, (_, index) => String(index + 1).padStart(2, '0')) : [mo];
      const todayMonth = window.today().slice(0,7);
      const currentYear = Number(todayMonth.slice(0,4));
      const year = yr === 'ALL' ? currentYear : Number(yr);
      depMonth = e.osList.reduce((sum, asset) => {
        if (!visible(asset.org) || (orgF !== 'ALL' && asset.org !== orgF)) return sum;
        const archives = asset.archivePeriods || [];
        if (asset.arch && !archives.length) return sum;
        const start = fixedAssetStartMonth(asset);
        const amounts = window.fixedAssetAmounts(asset);
        if (!start && amounts.passed >= amounts.months) return sum;
        const startIndex = start ? fixedAssetMonthIndex(start) : 0;
        const allDatedYears = Boolean(start && yr==='ALL');
        const fromYear = allDatedYears ? Number(start.slice(0,4)) : year;
        const endYear = allDatedYears ? Math.min(currentYear,Math.floor((startIndex+Math.ceil(amounts.months)-2)/12)) : year;
        let depreciation = 0;
        for (let y=fromYear; y<=endYear; y++) {
          for (const month of months) {
            const period = String(y).padStart(4,'0') + '-' + month;
            if (archives.some(range=>period>=range.from && (!range.to || period<range.to))) continue;
            if (!start) {
              depreciation += amounts.monthly;
              continue;
            }
            if (period<start || period>todayMonth) continue;
            const index = fixedAssetMonthIndex(period)-startIndex;
            if (index>=amounts.months) continue;
            const before = verificationCents(amounts.monthly*index);
            const after = verificationCents(Math.min(amounts.full,amounts.monthly*(index+1)));
            depreciation += (after-before)/100;
          }
        }
        return sum + depreciation;
      }, 0);
      defectRub = e.defects.filter(d => visible(d.org) && (orgF === 'ALL' || d.org === orgF) &&
        (yr === 'ALL' || String(d.date).startsWith(yr)) && (mo === 'ALL' || String(d.date).slice(5, 7) === mo))
        .reduce((s, d) => s + window.num(d.qty) * window.num(d.unitUsd) * window.getAccountingRate(String(d.date).slice(0,7)), 0);
      if (orgF==='ALL') defectRub += (e.materialDefects || []).filter(row=>
        visible(row.org) && (yr==='ALL' || row.date?.startsWith(yr)) && (mo==='ALL' || row.date?.slice(5,7)===mo))
        .reduce((sum,row)=>sum + window.num(row.qty)*window.num(row.priceUsd)*window.getAccountingRate(row.date?.slice(0,7)),0);
    }
    const net = financial.mpProf - charges.taxMonth - charges.expRub - depMonth - defectRub;
    return {...financial,...charges,depMonth,defectRub,net};
  };

  const marketplaceNames = new Map([['WB', 'Wildberries'], ['OZON', 'Ozon'], ['YM', 'Яндекс Маркет']]);
  window.directoryMarketplaces = () => [...marketplaceNames];
  const marketplaceLogos = new Map([
    ['WB', 'wildberries'], ['OZON', 'ozon'], ['YM', 'yandex-market']
  ]);

  function marketplaceLogo(marketplace) {
    const icon = marketplaceLogos.get(marketplace);
    return icon ? `<img class="marketplace-logo" src="assets/marketplaces/${icon}.png" width="20" height="20" alt="">` : '';
  }

  function marketplaceLabel(marketplace, label = marketplaceNames.get(marketplace) || marketplace || '—') {
    return `<span class="marketplace-label">${marketplaceLogo(marketplace)}<span>${window.esc(label)}</span></span>`;
  }

  const marketplaceDetailFields = ['storage', 'penalties', 'advertising', 'commission', 'otherExpenses', 'expectedPayout'];
  const expenseBreakdownFields = ['commission', 'storage', 'penalties', 'otherExpenses'];
  const marketplacePointLabels = new Map([
    ['WB', 'Удержано баллов WB'],
    ['OZON', 'Баллы Ozon за скидки'],
    ['YM', 'Баллы Маркета и Плюса']
  ]);

  const payoutFormat = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
  const shareFormat = new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1});
  const formatShare = (amount, base, partial = false) => amount == null || !(base > 0)
    ? '—' : shareFormat.format(amount / base) + (partial ? ' *' : '');
  const financialShare = (amount,base,partial = false) =>
    `<small class="market-report-amount">${formatShare(amount,base,partial)}</small>`;
  const reportAmountFormat = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
  const formatReportAmount = amount => {
    const rounded = verificationCents(amount) / 100;
    return reportAmountFormat.format(rounded === 0 ? 0 : rounded) + ' ₽';
  };
  window.fmtReportRub = formatReportAmount;

  function summarizeReportAmount(reports, getValue, format = window.fmtR) {
    let total = 0, count = 0;
    for (const report of reports) {
      const value = getValue(report);
      if (value == null) continue;
      total += window.num(value);
      count++;
    }
    return {total: count ? total : null, text: count ? format(total) : '—', partial: count > 0 && count < reports.length};
  }

  function readAdvertising(report) {
    const numbers = reportDocumentAmounts(report);
    if (numbers.fees != null && numbers.ads == null) return null;
    if (report.mp !== 'WB') return report.ads;
    const other = useWbOtherAsAdvertising(report) ? otherExpensesWithoutPoints(report) : null;
    const ads = report.advertising ?? (window.num(report.ads) || isHistoricalWb(report) ||
      (!report.source && !report.sources?.length) ? report.ads : null);
    return ads == null && other == null ? null : window.num(ads) + window.num(other);
  }

  function summarizeAdvertising(reports) {
    const amount = summarizeReportAmount(reports, readAdvertising, formatReportAmount);
    if (amount.total != null) amount.partial ||= reports.some(report => report.partialDetails?.includes('advertising') ||
      (useWbOtherAsAdvertising(report) && (report.otherExpenses == null || report.partialDetails?.includes('otherExpenses'))));
    return amount;
  }

  function summarizeReportDetail(reports, field, read = report => report[field]) {
    const amount = summarizeReportAmount(reports, read, formatReportAmount);
    if (amount.text !== '—') amount.partial ||= reports.some(report => report.partialDetails?.includes(field));
    return amount;
  }

  const withPartialMarker = value => value.text + (value.partial ? ' *' : '');

  const verificationMetrics = [
    ['revenue', 'Выручка по исходному отчёту'], ['fees', 'Расходы по исходному отчёту'], ['payout', 'Сумма к выплате']
  ];
  const verificationCents = amount => Math.sign(amount) * Math.round((Math.abs(amount) + Number.EPSILON * Math.abs(amount)) * 100);
  window.reportCents = verificationCents;

  function marketplaceVerification(reports) {
    const totals = {revenue:0, fees:0, payout:0};
    for (const report of reports) {
      totals.revenue += window.num(report.rev);
      totals.fees += window.num(report.com) + window.num(report.log) + window.num(report.ads);
      totals.payout += window.num(report.expectedPayout);
    }
    const cents = Object.fromEntries(Object.entries(totals).map(([field,total]) => [field, verificationCents(total)]));
    const signature = JSON.stringify([cents,reports.map(report => String(report.id)).sort()]);
    return {cents,signature};
  }

  const hasReportPayout = report => report.expectedPayout != null && String(report.expectedPayout).trim() !== '' &&
    !report.partialDetails?.includes('expectedPayout');

  function automatedMarketplaceCheck(report, ymChecks) {
    if (report.mp === 'YM') {
      return report.sQty != null && report.rQty != null && ymChecks.length > 0 && ymChecks.every(row=>row.state === 'match');
    }
    if (!['WB','OZON'].includes(report.mp) || !hasReportPayout(report) || !report.sources?.length || report.source === 'sheets-2026') return false;
    const proofAmount = report.mp === 'WB' ? report.wbPayoutReference : report.marketplacePayoutReference;
    if (!Number.isFinite(proofAmount) && reportDocumentAmounts(report).expectedPayout != null) return false;
    const payout = verificationCents(window.num(report.expectedPayout));
    const net = window.num(report.rev) - window.num(report.com) - window.num(report.log) - window.num(report.ads);
    return Math.abs(verificationCents(net)-payout) <= 1 && (!Number.isFinite(proofAmount) || payout === verificationCents(proofAmount));
  }

  function editDirectorPayout(row, title) {
    const reports = row.missingPayouts;
    const fields = reports.map((report, index) => {
      const source = report.sources?.map(file => file.name).filter(Boolean).join(', ');
      const reportLabel = reports.length === 1 ? 'Отчёт площадки' :
        'Отчёт ' + (index + 1) + ' · выручка ' + payoutFormat.format(window.num(report.rev));
      return ['payout' + index, (source || reportLabel) + ' · начислено к выплате, ₽', '', 'optional'];
    });
    window.editJournalRecord('Сумма к выплате · ' + title, fields, values => {
      if (window.db.locked?.[row.period]) return 'Месяц закрыт.';
      const edits = [];
      for (const [index, report] of reports.entries()) {
        const raw = values['payout' + index].replace(/\s/g, '').replace(',', '.');
        if (!raw) continue;
        const amount = Number(raw);
        if (!/^[+-]?\d+(?:\.\d{1,2})?$/.test(raw) || !Number.isSafeInteger(verificationCents(amount))) {
          return 'Укажите сумму в рублях, до двух знаков после запятой.';
        }
        if (!(window.db.reports || []).includes(report) || hasReportPayout(report)) {
          return 'Отчёт изменился. Откройте редактор снова.';
        }
        edits.push([report, amount]);
      }
      if (!edits.length) return 'Введите сумму из отчёта площадки.';
      for (const [report, amount] of edits) {
        report.expectedPayout = amount;
        if (report.partialDetails?.includes('expectedPayout')) {
          report.partialDetails = report.partialDetails.filter(field => field !== 'expectedPayout');
        }
      }
      window.save(true);
      window.render();
      window.showToastProgress('Сумма к выплате сохранена', 2500);
    });
  }

  function openDirectorCostEditor(row, title) {
    if (!window.directoryCanChange(row.period)) return;
    const index = window.buildSkuIndex(row.period);
    const activeModels = new Map(window.directoryModels(row.period).filter(model => !model.arch)
      .map(model => [model.art, model]));
    const models = new Map();
    let unresolved = false;
    for (const item of row.missingCosts) {
      const {art} = window.resolveImportedMarketplaceItem(index, {...item, per:row.period}, row.mp);
      if (item.source === 'marketplace-csv' && !item.omitFromProducts && activeModels.has(art)) {
        models.set(art, activeModels.get(art));
      } else {
        unresolved = true;
      }
    }
    if (models.size === 1 && !unresolved) {
      return window.openDirectoryModelCard(models.keys().next().value, row.period, 'cost');
    }
    const [year, month] = row.period.split('-');
    const openGoods = () => {
      window.saveViewFilter('sold-good-filters', {year, month, org:row.name, mp:row.mp, review:true});
      window.tab('sold');
    };
    if (!models.size) return openGoods();

    const dialog = document.createElement('dialog');
    dialog.className = 'card report-column-dialog';
    dialog.setAttribute('aria-labelledby', 'director-cost-title');
    dialog.innerHTML = `<h2 id="director-cost-title">Себестоимость · ${window.esc(title)}</h2>
      <p class="section-hint">Выберите модель. Себестоимость действует для всех её цветов и размеров.</p>
      <div class="row-actions" data-models></div>
      ${unresolved ? '<p class="section-hint">Часть позиций требует проверки в списке проданных товаров.</p>' : ''}
      <div class="row-actions">${unresolved ? '<button type="button" class="btn" data-goods>К товарам на проверку</button>' : ''}
        <button type="button" class="btn" data-cancel>Отмена</button></div>`;
    for (const [art, model] of models) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn';
      button.textContent = window.directoryModelCaption(model);
      button.onclick = () => {
        dialog.close();
        window.openDirectoryModelCard(art, row.period, 'cost');
      };
      dialog.querySelector('[data-models]').append(button);
    }
    const goods = dialog.querySelector('[data-goods]');
    if (goods) goods.onclick = () => { dialog.close(); openGoods(); };
    dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }

  const directorReportKey = (period, name, mp) => JSON.stringify([period,name,mp]);
  window.marketplaceReportAvailability = (reports = window.db.reports || [],normalize) => {
    const today = window.today(), currentPeriod = today.slice(0,7);
    const connections = normalize?.connections ?? window.marketplaceFinanceConnections?.() ?? [];
    const owner = (name,period,market)=>normalize?.legalEntity(name,period,market) ?? name;
    const marketOf = market=>normalize?.marketplace(market) ?? market;
    const registrations = new Map();
    const registered = period=>{
      if (!registrations.has(period)) registrations.set(period,new Set(connections.map(source=>
        JSON.stringify([owner(source.org,period,marketOf(source.market)),marketOf(source.market)]))));
      return registrations.get(period);
    };
    const legacy = new Map();
    const directoryNames = new Map();
    for (const report of reports) {
      const first = window.reportPeriod(report);
      if (!report.org || !marketplaceNames.has(report.mp) || !isAccountingMonth(first)) continue;
      const id = JSON.stringify([report.org,report.mp]);
      if (registered(first).has(id)) continue;
      if (!legacy.has(id) || first<legacy.get(id).start) legacy.set(id,{org:report.org,market:report.mp,start:first});
    }

    return (yr,mo,org,marketplace,visible = filterMarketplaceReports(reports,yr,mo,org,marketplace)) => {
      const inScope = row=>(org==='ALL' || row.org===org) && (marketplace==='ALL' || row.market===marketplace);
      const expected = normalize ? connections.filter(row=>marketplace==='ALL' || marketOf(row.market)===marketplace) :
        connections.filter(inScope);
      const historical = [...legacy.values()].filter(inScope);
      const groups = new Map();
      const add = (period,name,mp) => {
        const key = directorReportKey(period,name,mp);
        if (!groups.has(key)) groups.set(key,{key,period,name,mp,reports:[],sources:[],legacy:false});
        return groups.get(key);
      };
      for (const report of visible) {
        const period = window.reportPeriod(report);
        if (isAccountingMonth(period) && report.org && marketplaceNames.has(report.mp)) add(period,report.org,report.mp).reports.push(report);
      }
      const firstYear = Math.min(Number(today.slice(0,4)), ...[...expected,...historical].map(row=>Number(row.start.slice(0,4))));
      const years = yr==='ALL' ? Array.from({length:Number(today.slice(0,4))-firstYear+1},(_,i)=>String(firstYear+i)) : [yr];
      const months = mo==='ALL' ? Array.from({length:12},(_,i)=>String(i+1).padStart(2,'0')) : [mo];
      for (const year of years) {
        for (const month of months) {
          const period = year+'-'+month;
          if (period>currentPeriod) continue;
          for (const source of expected) {
            if (period>=source.start && (!source.archived || source.end) && (!source.end || period<=source.end)) {
              const market = marketOf(source.market), name = owner(source.org,period,market);
              if (org==='ALL' || name===org) add(period,name,market).sources.push(source);
            }
          }
          if (historical.length) {
            if (!directoryNames.has(period)) {
              directoryNames.set(period,new Set(window.directoryRows('orgs',period).filter(row=>!row.arch).map(row=>owner(row.name,period))));
            }
            const names = directoryNames.get(period);
            for (const source of historical) {
              if (period>=source.start && (org!=='ALL' || names.has(source.org))) add(period,source.org,source.market).legacy = true;
            }
          }
        }
      }
      const rows = [...groups.values()].map(row=>{
        const cutoff = row.period===currentPeriod ? today : window.stockMonthEnd(row.period);
        const missing = row.sources.filter(source=>{
          const hasReport = row.reports.some(report=>report.marketplaceShop===source.key ||
            (row.sources.length===1 && !report.marketplaceShop));
          const check = source.checks[row.period];
          return !hasReport && !(check?.empty && check.checked>=cutoff);
        }).length || Number(row.legacy && !row.reports.length);
        return {...row,missing,empty:!row.reports.length && !missing && row.sources.length>0};
      });
      const missing = rows.reduce((total,row)=>total+row.missing,0);
      const empty = !visible.length && rows.length>0 && rows.every(row=>row.empty);
      return {rows,missing,empty,available:visible.length>0 || empty,
        payoutPartial:missing>0 || visible.some(report=>!hasReportPayout(report))};
    };
  };

  function directorReportChecks(reports, yr, mo, org, marketplace,
    coverage = window.marketplaceReportAvailability()(yr,mo,org,marketplace,reports), reportCostGap) {
    const withoutCost = new Map();
    for (const item of window.db.itemSales || []) {
      const id = String(reportItemId(item) || '');
      if (id && (window.num(item.sQty) || window.num(item.rQty)) && !item.hasCost &&
          !(item.source === 'sheets-2026' && Number.isFinite(item.cogs))) {
        if (!withoutCost.has(id)) withoutCost.set(id, []);
        withoutCost.get(id).push(item);
      }
    }
    const saved = window.db.erp?.marketplaceDirectorChecks || {};
    const quantities = window.reportQuantities(reports);
    return coverage.rows.map(group => {
      if (!group.reports.length) return group.empty ?
        {...group,status:'empty',notes:'API подтвердил отсутствие финансовых операций за период.'} :
        {...group,status:'missing',notes:group.schemeUnknown ? 'Финансовый отчёт без разбивки по схемам.' : 'Финансовый отчёт за период отсутствует.'};
      const problems = [];
      const missingPayouts = group.reports.filter(report => !hasReportPayout(report));
      const missingCosts = group.reports.flatMap(report => withoutCost.get(String(report.id)) || []);
      if (group.missing) problems.push('Кабинетов без финансового отчёта: '+group.missing);
      if (group.sources.some(source=>source.checks?.[group.period]?.state==='review')) {
        problems.push('Сумма к выплате в реестре расходится с результатом сверки API');
      }
      if (missingPayouts.length) problems.push('Не указана сумма к выплате');
      const quantityIncomplete = group.reports.some(report => quantities.get(report.id)?.missing);
      const costIncomplete = reportCostGap ? group.reports.some(reportCostGap) : missingCosts.length>0 || group.reports.some(report => {
        const count = quantities.get(report.id);
        return report.partialDetails?.includes('cogs') || count?.missing ||
          (count?.sold > count?.returned && window.num(report.rev) > 0 && window.num(report.cogs) <= 0);
      });
      if (quantityIncomplete) problems.push('Нет детализации продаж в штуках');
      if (costIncomplete && missingCosts.length) problems.push('Позиций без себестоимости: ' + missingCosts.length);
      else if (costIncomplete) problems.push('Себестоимость по продажам требует проверки');

      // The Ozon CSV records the sum of accruals independently of their breakdown by type.
      const ozonCsv = group.mp === 'OZON' ? group.reports.filter(report =>
        report.sources?.length && report.expectedPayout != null) : [];
      const payoutMismatch = ozonCsv.some(report => {
        const net = window.num(report.rev) - window.num(report.com) - window.num(report.log) - window.num(report.ads);
        return Math.abs(verificationCents(net) - verificationCents(report.expectedPayout)) > 1;
      });
      if (payoutMismatch) problems.push('Итог начислений Ozon расходится с выручкой за вычетом услуг');
      const check = marketplaceVerification(group.reports);
      const verified = saved[group.key] === check.signature;
      const wbMismatch = !verified && group.mp === 'WB' && group.reports.find(report =>
        Number.isFinite(report.wbPayoutReference) && (!hasReportPayout(report) ||
          verificationCents(report.expectedPayout) !== verificationCents(report.wbPayoutReference)));
      const ozonMismatch = group.mp === 'OZON' && group.reports.find(report =>
        Number.isFinite(report.marketplacePayoutReference) && (!hasReportPayout(report) ||
          verificationCents(report.expectedPayout) !== verificationCents(report.marketplacePayoutReference)));
      const checksByReport = group.reports.map(report=>group.mp === 'YM' ? ymReportProofChecks(report) : []);
      const ymChecks = checksByReport.flat();
      const pdfMismatch = ymChecks.some(row => row.state === 'diff');
      const unconfirmed = !verified && ymChecks.some(row => row.state === 'pending');
      const undated = !verified && group.reports.some(report => report.ymPeriodReview);
      if (wbMismatch) problems.unshift('Сумма к перечислению расходится с итогом WB ' + formatReportAmount(wbMismatch.wbPayoutReference));
      if (ozonMismatch) problems.unshift('Сумма к перечислению расходится с итогом документа Ozon ' + formatReportAmount(ozonMismatch.marketplacePayoutReference));
      if (pdfMismatch) problems.unshift('Есть расхождение с документами Яндекс Маркета');
      if (unconfirmed) problems.push('Сверка по документам Яндекс Маркета неполная');
      if (undated) problems.push('Сверьте операции без даты с финансовым отчётом Яндекс Маркета');
      if (problems.length) return {...group,check,status:'attention',pdfMismatch,unconfirmed,periodReview:pdfMismatch || undated || unconfirmed,
        notes:problems.join(' · '),missingPayouts,missingCosts,costIncomplete};
      const automatic = group.reports.every((report,index) => automatedMarketplaceCheck(report,checksByReport[index]));
      const notes = verified ? '' : automatic ? group.mp === 'YM' ? 'Продажи, возвраты, услуги и выплата совпали с загруженными документами.' :
        'Начисления сходятся по загруженным файлам.' : saved[group.key] ? 'Отчёты изменились после сверки с кабинетом' : '';
      return {...group,check,status:verified ? 'verified' : automatic ? 'automatic' : 'loaded',notes};
    }).sort((a,b) => b.period.localeCompare(a.period) || a.name.localeCompare(b.name,'ru') || a.mp.localeCompare(b.mp));
  }

  window.reviewAccountingMonth = function () {
    if (window.__skosReadOnly) return;
    const period = window.curPer();
    if (!isAccountingMonth(period) || window.db.locked?.[period]) return window.toggleLock();
    if (document.getElementById('skos-month-review')) return;
    const [yr,mo] = period.split('-');
    const reports = (window.db.reports || []).filter(report => window.reportPeriod(report) === period);
    const rows = directorReportChecks(reports,yr,mo,'ALL','ALL');
    const issues = rows.filter(row => row.status === 'missing' || row.status === 'attention');
    const loaded = rows.filter(row=>row.reports.length).length;
    const empty = rows.length>0 && rows.every(row=>row.status==='empty');
    const verified = rows.filter(row => row.status === 'verified').length;
    const automatic = rows.filter(row => row.status === 'automatic').length;
    const closingCenter = window.isReconciliationMonth(period);
    const esc = window.esc;
    const dialog = document.createElement('dialog');
    dialog.id = 'skos-month-review';
    dialog.className = 'card month-picker';
    dialog.setAttribute('aria-labelledby','skos-month-review-title');
    dialog.innerHTML = `<h2 id="skos-month-review-title">Проверка месяца · ${esc(monthName(period))} ${yr}</h2>
      <p>Загружено <strong>${loaded}</strong> · Сошлось по файлам <strong>${automatic}</strong> · Сверено с кабинетом <strong>${verified}</strong></p>
      ${issues.length ? `<p>Осталось проверить ${issues.length}:</p><ul class="month-review-issues">${issues.map((row,index) => `<li>
        <strong>${esc(window.directoryName('orgs',row.name,period))} · ${esc(marketplaceNames.get(row.mp))}</strong>
        <div>${esc(row.notes)}${row.mp === 'YM' && row.missingPayouts?.length ? ' · Возьмите сумму «Подлежит перечислению» из отчёта агента.' : ''}</div>
        <button class="btn" type="button" data-review-report="${index}">${canEditYmDocuments(row) ? 'Суммы по документам' : row.missingPayouts?.length ? 'Указать сумму к выплате' : row.missingCosts?.length ? 'Уточнить себестоимость' : 'К отчётам'}</button></li>`).join('')}</ul>` :
        `<p>${loaded ? 'Автопроверка отчётов прошла без замечаний.' : empty ?
          'API подтвердил отсутствие финансовых операций.' : 'За этот месяц отчёты ещё не загружены.'}</p>`}
      <p class="section-hint">Перед закрытием сверьте остатки ДДС с выписками и остатки запасов со складом.</p>
      <div class="row-actions"><button class="btn" type="button" data-cancel>Назад</button>
        <button class="btn btn-primary" type="button" data-continue>${closingCenter ? 'К сверке остатков' : (issues.length || (!loaded && !empty)) ? 'Закрыть с замечаниями' : 'Закрыть месяц'}</button></div>`;
    dialog.addEventListener('click',event => {
      const reportLink = event.target.closest('[data-review-report]');
      if (reportLink) {
        const row = issues[Number(reportLink.dataset.reviewReport)];
        dialog.close();
        if (canEditYmDocuments(row)) return openYmDocumentEditor(row.reports[0].id);
        const title = [row.period,window.directoryName('orgs',row.name,row.period),marketplaceNames.get(row.mp)].join(' · ');
        if (row.missingPayouts?.length) return editDirectorPayout(row,title);
        if (row.missingCosts?.length) return openDirectorCostEditor(row,title);
        window.saveViewFilter('report-view-period',period);
        window.saveViewFilter('report-view-org',row.name);
        window.saveViewFilter('report-view-market',row.mp);
        window.tab('rep');
      } else if (event.target.closest('[data-cancel]')) dialog.close();
      else if (event.target.closest('[data-continue]')) {
        dialog.close();
        if (window.curPer() === period && !window.db.locked?.[period]) window.toggleLock();
      }
    });
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  };

  function renderDirectorChecks(element, rows, yr, mo) {
    const labels = {attention:'Нужно проверить',missing:'Без отчёта',empty:'Без операций по API',
      loaded:'Загружено',automatic:'Сошлось по файлам',verified:'Сверено с кабинетом'};
    const colors = {attention:'badge-amber',missing:'badge-amber',empty:'badge-blue',loaded:'badge-blue',automatic:'badge-green',verified:'badge-green'};
    const counts = Object.fromEntries(Object.keys(labels).map(status => [status,rows.filter(row => row.status === status).length]));
    const esc = window.esc;
    const controls = {all:'Все',...labels};
    const period = yr + '-' + mo;
    const closed = Boolean(window.db.locked?.[period]);
    const canClose = !window.__skosReadOnly && isAccountingMonth(period) && !closed;
    const closeLabel = 'Проверить месяц';
    let selected = element.dataset.checkSelection || (counts.attention ? 'attention' : counts.loaded ? 'loaded' : 'all');
    element.innerHTML = `<summary>Проверка отчётов маркетплейсов
      <span class="director-counts"><span class="badge ${counts.attention ? 'badge-amber' : 'badge-green'}">${counts.attention ?
        'Нужно проверить · ' + counts.attention : counts.loaded || counts.automatic || counts.verified ?
          'Нет замечаний в загруженных' : counts.empty ? 'API проверен' : 'Отчёты не загружены'}</span>
        <span class="badge badge-blue">Без отчёта · ${counts.missing}</span></span>
      </summary>
      <p class="section-hint">SKOS сверяет итоги по загруженным файлам. Ручная проверка доступна для отчётов без подтверждённых итогов.</p>
      <div class="row-actions director-check-filters" role="group" aria-label="Действия по проверке отчётов">${Object.entries(controls).map(([filter,label]) =>
        `<button type="button" class="btn" data-check-filter="${filter}" aria-pressed="false">${label} · ${counts[filter] ?? rows.length}</button>`).join('')}
        ${canClose ? `<button type="button" class="btn" data-owner-action data-check-close title="${esc(period)}">${closeLabel}</button>` : ''}
        ${closed ? '<span class="badge badge-green">Месяц закрыт</span>' : ''}</div>
      <div class="director-table director-scroll"><table><thead><tr><th>Месяц</th><th>Аккаунт</th><th>Площадка</th><th>Статус</th><th>Действия</th></tr></thead>
      <tbody data-check-rows></tbody></table></div>`;
    const body = element.querySelector('[data-check-rows]');
    function rowActions(row) {
      if (row.status==='empty') return '—';
      const owner = !window.__skosReadOnly;
      const editable = owner && !window.db.locked?.[row.period];
      const key = esc(row.key);
      if (owner && (row.status === 'loaded' || (row.periodReview && !row.pdfMismatch && !row.missingPayouts?.length && !row.missingCosts?.length))) {
        return `<button class="btn" type="button" data-owner-action data-director-check="${key}">Сверить с кабинетом</button>`;
      }
      return `<div class="row-actions">
        ${owner && (row.pdfMismatch || row.unconfirmed) && canEditYmDocuments(row) ? `<button class="btn" type="button" data-owner-action data-check-pdf="${key}">Суммы по документам</button>` : ''}
        ${editable && row.missingCosts?.length ? `<button class="btn" type="button" data-owner-action data-check-cost="${key}">Уточнить себестоимость</button>` : ''}
        <button class="btn" type="button" data-view-action data-check-report="${key}">К отчётам</button></div>`;
    }
    function drawRows() {
      for (const control of element.querySelectorAll('[data-check-filter]')) {
        const active = control.dataset.checkFilter === selected;
        control.setAttribute('aria-pressed',active);
        control.classList.toggle('btn-primary',active);
      }
      const empty = selected === 'attention' ? 'У загруженных отчётов нет замечаний.' :
        rows.length ? 'В этой группе сейчас нет отчётов.' : 'По этим фильтрам отчётов пока нет.';
      body.innerHTML = rows.filter(row => selected === 'all' || row.status === selected).map(row => {
        const notes = (row.notes || '').split(' · ').filter(note=>
          !/^(?:Не указана сумма к выплате|Сумма к перечислению|Итог начислений Ozon)/.test(note)).join(' · ');
        return `<tr>
        <td>${esc(row.period)}</td><td>${esc(window.directoryName('orgs',row.name,row.period))}</td>
        <td>${marketplaceLabel(row.mp)}</td>
        <td><strong class="badge ${row.pdfMismatch ? 'badge-red' : colors[row.status]}">${row.pdfMismatch ? 'Расхождение' : labels[row.status]}</strong>${notes ? `<small class="director-status">${esc(notes)}</small>` : ''}</td>
        <td>${rowActions(row)}</td></tr>`;
      }).join('') ||
        `<tr><td colspan="5">${empty}</td></tr>`;
    }
    drawRows();

    const byKey = new Map(rows.map(row => [row.key,row]));
    element.onclick = event => {
      const filter = event.target.closest('button[data-check-filter]');
      if (filter) {
        selected = element.dataset.checkSelection = filter.dataset.checkFilter;
        drawRows();
        return;
      }
      const reportLink = event.target.closest('[data-check-report]');
      if (reportLink) {
        const {period,name,mp} = byKey.get(reportLink.dataset.checkReport);
        window.saveViewFilter('report-view-period',period);
        window.saveViewFilter('report-view-org',name);
        window.saveViewFilter('report-view-market',mp);
        window.tab('rep');
        return;
      }
      if (window.__skosReadOnly) return;
      if (event.target.closest('[data-check-close]')) {
        if (window.curPer() !== period || window.db.locked?.[period]) return;
        window.reviewAccountingMonth();
        return;
      }
      const pdfEditor = event.target.closest('[data-check-pdf]');
      if (pdfEditor) return openYmDocumentEditor(byKey.get(pdfEditor.dataset.checkPdf).reports[0].id);
      const editor = event.target.closest('[data-check-cost]');
      if (editor) {
        const row = byKey.get(editor.dataset.checkCost);
        if (window.db.locked?.[row.period]) return;
        const title = [row.period, window.directoryName('orgs',row.name,row.period), marketplaceNames.get(row.mp)].join(' · ');
        return openDirectorCostEditor(row, title);
      }
      const button = event.target.closest('[data-director-check]');
      if (!button) return;
      const row = byKey.get(button.dataset.directorCheck);
      const fields = verificationMetrics.map(([field,label]) => [
        field, label + ' по кабинету (SKOS ' + payoutFormat.format(row.check.cents[field]/100) + ')', '', 'number'
      ]);
      window.editJournalRecord('Сверка с кабинетом МП · ' + row.period + ' · ' + row.name + ' · ' + marketplaceNames.get(row.mp),
        fields, values => {
          const current = marketplaceVerification((window.db.reports || []).filter(report =>
            directorReportKey(window.reportPeriod(report),report.org,report.mp) === row.key));
          if (current.signature !== row.check.signature) return 'Отчёты изменились. Откройте сверку снова.';
          const differences = verificationMetrics.filter(([field,label]) => verificationCents(values[field]) !== current.cents[field]);
          if (differences.length) return differences.map(([field,label]) =>
            label + ' в SKOS ' + payoutFormat.format(current.cents[field]/100)).join('. ');
          const store = window.ensureStore();
          (store.marketplaceDirectorChecks ||= {})[row.key] = current.signature;
          window.save(true);
          window.render();
        });
    };
  }

  const executiveAmount = value=>{
    const parse = window.skosSummaryPeriod?.parseSummaryMoney;
    if (parse) return parse(value);
    return value==null || String(value).trim()==='' || !Number.isFinite(Number(value)) ?
      null : verificationCents(Number(value));
  };

  function closedReportSales(report,verifiedRealization) {
    const documents = reportDocumentAmounts(report);
    const returned = executiveAmount(report.realizationReturns ?? report.ret) ?? 0;
    const source = executiveAmount(report.rev);
    const net = executiveAmount(documents.revenue ?? report.realizationNet ?? verifiedRealization) ??
      (source==null ? null : source-(executiveAmount(documents.compensation) ?? 0));
    return {net,returned,gross:net==null ? null : net+returned};
  }

  function executiveReportMoney(report,verifiedRealization) {
    const document = reportDocumentAmounts(report);
    const partial = key=>Boolean(report.partialDetails?.includes(key));
    const raw = key=>executiveAmount(report[key]);
    const documentaryFees = executiveAmount(document.fees);
    const totalFees = documentaryFees ?? (partial('fees') || partial('mpFee') ? null : raw('mpFee') ?? raw('fees'));
    const points = raw('marketplacePoints') ?? 0;
    const other = raw('otherExpenses');
    const transferWbOther = report.mp==='WB' && documentaryFees==null && other!=null;
    const withheld = transferWbOther ? points : 0;
    const transfer = transferWbOther ? other-withheld : 0;
    const rawAds = raw('ads');
    const sourceAds = rawAds ?? raw('advertising');
    const sourceServices = raw('com');
    const ads = documentaryFees!=null ? executiveAmount(document.ads) :
      sourceAds==null && !transferWbOther ? null : (sourceAds ?? 0)+transfer;
    const log = documentaryFees!=null ? executiveAmount(document.log) : raw('log');
    const commission = executiveAmount(document.commission) ?? (partial('commission') ? null : raw('commission'));
    const serviceFields = ['commission','storage','penalties','otherExpenses'];
    const serviceAmounts = [commission,raw('storage'),raw('penalties'),transferWbOther ? 0 : other];
    const grouped = sourceServices!=null ? sourceServices-withheld-transfer :
      serviceAmounts.some(value=>value!=null) ? serviceAmounts.reduce((sum,value)=>sum+(value ?? 0),0) : null;
    const groupedIncomplete = sourceServices!=null ? partial('com') :
      serviceAmounts.some(value=>value==null) || serviceFields.some(partial);
    const commissionServices = totalFees!=null ? ads==null || log==null ? null : totalFees-ads-log : grouped;
    const feeParts = [grouped,log,ads];
    const fees = totalFees ?? (feeParts.some(value=>value!=null) ?
      feeParts.reduce((sum,value)=>sum+(value ?? 0),0) : null);
    const feesIncomplete = totalFees==null && (groupedIncomplete || sourceAds==null || log==null ||
      ['log','ads','fees','mpFee'].some(partial) || rawAds==null && partial('advertising'));

    const realization = closedReportSales(report,verifiedRealization);
    const documentaryNet = executiveAmount(document.revenue);
    const storedRealization = raw('realizationNet');
    const recordedPayout = executiveAmount(document.expectedPayout) ?? (partial('expectedPayout') ? null : raw('expectedPayout'));
    const compensation = executiveAmount(document.compensation) ?? 0;
    const recordedRevenue = raw('rev');
    const sourceNet = documentaryNet ?? storedRealization ??
      (recordedRevenue==null ? executiveAmount(verifiedRealization) : recordedRevenue-compensation);
    const documentaryReturns = executiveAmount(document.returns);
    const storedReturns = documentaryReturns ?? raw('realizationReturns') ?? raw('ret');
    const returned = storedReturns==null ? null : Math.abs(storedReturns);
    const documentaryGross = executiveAmount(document.grossSales);
    const explicitGross = documentaryGross ?? raw('realizationGross') ?? raw('grossSales');
    const gross = explicitGross ?? (sourceNet==null || returned==null ? null : sourceNet+returned);
    const net = explicitGross!=null && returned!=null ? explicitGross-returned : sourceNet;
    const returnsPartial = returned==null || documentaryReturns==null && (partial('ret') || partial('realizationReturns'));
    const sourceNetPartial = sourceNet==null || documentaryNet==null && (storedRealization!=null ? partial('realizationNet') : partial('rev'));
    const grossPartial = gross==null || (explicitGross==null ? sourceNetPartial || returnsPartial :
      documentaryGross==null && (partial('grossSales') || partial('realizationGross')));
    const netPartial = net==null || (explicitGross!=null && returned!=null ? grossPartial || returnsPartial : sourceNetPartial);
    const logisticsPartial = log==null || documentaryFees==null && partial('log');
    const advertisingPartial = ads==null || documentaryFees==null &&
      (sourceAds==null || partial('ads') || rawAds==null && partial('advertising'));
    const servicesPartial = commissionServices==null ||
      (totalFees==null ? groupedIncomplete : logisticsPartial || advertisingPartial);

    const payoutComputed = recordedPayout==null && net!=null && fees!=null && !netPartial && !feesIncomplete && !report.ymPeriodReview;
    const payout = recordedPayout ?? (payoutComputed ? net-fees : null);
    const adjustments = payout==null || net==null || fees==null || netPartial || feesIncomplete ? null : payout-(net-fees);
    const quantity = key=>{
      const value = report[key];
      if (value==null || partial(key)) return null;
      const number = String(value).replace(/[\s\u200e\u200f]/gu,'').replace(/^−/u,'-').replace(',', '.');
      if (!/^[+-]?\d+(?:\.0+)?$/u.test(number)) return null;
      const count = Number(number);
      return Number.isSafeInteger(count) && (key==='rQty' || count>=0) ? Math.abs(count) : null;
    };
    const sold = quantity('sQty'), returnedUnits = quantity('rQty');
    const manual = window.isManualMarketplaceReport?.(report);
    const buyout = manual && !partial('bo') ? raw('bo') : null;
    return {net,gross,returned,ads,log,com:commissionServices,commission,commissionServices,
      compensation,discounts:withheld+(report.mp==='YM' ? points : 0),reconciliation:0,fees,feesIncomplete,payout,adjustments,
      fieldPartial:{netRevenue:netPartial,grossSales:grossPartial,returns:returnsPartial,
        advertising:advertisingPartial,logistics:logisticsPartial,marketplaceServiceGroup:servicesPartial},
      payoutRecorded:recordedPayout!=null,payoutComputed,expenseSign:1,
      manualBuyoutPercent:buyout!=null && buyout>=0 && buyout<=10000 ? buyout/100 : null,
      soldUnits:sold===0 && gross>0 ? null : sold,returnUnits:returnedUnits===0 && returned ? null : returnedUnits,
      realization:realization.net==null ? null : realization.net/100};
  }

  const summaryCostText = (...values)=>{
    for (const value of values) {
      if (typeof value!=='string' && typeof value!=='number') continue;
      const result = String(value).trim();
      if (result && !/^[-—–]+$/.test(result)) return result;
    }
    return '';
  };

  const summaryCostKeys = values=>[...new Set(values.map(value=>summaryCostText(value).normalize('NFKC'))
    .filter(value=>value && !/^(?:0|без шк|без артикула|без распределения по товарам|не указан[оа]?)$/iu.test(value)))];
  const summaryCostBarcode = value=>summaryCostText(value).normalize('NFKC').replace(/[\s\u200b\ufeff]+/gu,'')
    .replace(/^0*OZN(?:[-_:])?(?=\d)/i,'').replace(/^0+(?=\d)/u,'');
  const summaryCostName = value=>summaryCostText(value).normalize('NFKC').replace(/\s+/gu,' ').toLocaleLowerCase('ru');
  const summaryCostArt = value=>window.marketplaceModelKey?.(value) ?? summaryCostName(value);
  const syntheticOzonBarcode = value=>/^0*OZN(?:[-_:])?\d+$/iu.test(value);
  const positiveCatalogAmount = (...values)=>{
    for (const value of values) {
      const written = summaryCostText(value).replace(/[\s\u200e\u200f]/gu,'').replace(',','.');
      if (!/^\+?(?:\d+(?:\.\d+)?|\.\d+)$/u.test(written)) continue;
      const amount = Number(written);
      if (Number.isFinite(amount) && amount>0) return amount;
    }
    return null;
  };

  window.createSummaryCatalogCostReader = () => {
    const indices = new Map(), prices = new Map(), ozonCatalogs = new Map(), modelsByPeriod = new Map();
    const marketplaceOf = value=>window.marketplaceFinanceScope?.marketplace(value) ?? summaryCostText(value).toUpperCase();
    const resolveOrg = window.marketplaceFinanceScope?.aggregateLegalEntities(window.db.orgs || []) ?? (value=>summaryCostText(value));

    function ozonCatalog(row) {
      const shop = summaryCostText(row.marketplaceShop);
      const shopParts = key=>{
        try { return JSON.parse(key); } catch { return null; }
      };
      const parts = shop ? shopParts(shop) : null;
      if (shop && (!Array.isArray(parts) || parts.length!==3 || marketplaceOf(parts[1])!=='OZON')) return null;
      const org = resolveOrg(summaryCostText(row.org,parts?.[0]));
      if (!org || org==='ALL' || parts && resolveOrg(parts[0])!==org) return null;
      const store = parts ? summaryCostText(parts[2]) : '';
      const group = JSON.stringify([org,store]);
      if (ozonCatalogs.has(group)) return ozonCatalogs.get(group);
      const bySku = new Map(), byPosting = new Map();
      function add(index,key,item) {
        const art = summaryCostText(item.art,item.offerId,item.sellerSku);
        if (!art || /^\d+$/.test(art) && summaryCostBarcode(art)===summaryCostBarcode(item.sku)) return;
        if (!index.has(key)) index.set(key,new Map());
        const articles = index.get(key);
        const code = summaryCostArt(art);
        if (!articles.has(code)) articles.set(code,{art,name:summaryCostText(item.title,item.name)});
      }
      for (const [key,account] of Object.entries(window.db.erp?.marketplaceApi?.accounts || {})) {
        const identity = shopParts(key);
        if (marketplaceOf(account.market ?? account.mp ?? identity?.[1])!=='OZON' ||
            resolveOrg(account.org ?? identity?.[0])!==org ||
            parts && summaryCostText(account.store,identity?.[2])!==store) continue;
        for (const item of account.orders || []) {
          const sku = summaryCostBarcode(item.sku);
          if (!/^\d+$/.test(sku)) continue;
          add(bySku,sku,item);
          const posting = summaryCostText(item.id,item.postingNumber,item.posting_number);
          if (posting) add(byPosting,JSON.stringify([posting,sku]),item);
        }
        for (const item of account.stock || []) {
          const sku = summaryCostBarcode(item.sku);
          if (/^\d+$/.test(sku)) add(bySku,sku,item);
        }
      }
      const catalog = {bySku,byPosting};
      ozonCatalogs.set(group,catalog);
      return catalog;
    }

    const ozonArticle = (row,barcodes)=>{
      const candidates = summaryCostKeys([row.ozonSku,row.productSku,row.sku,...barcodes.filter(syntheticOzonBarcode)]);
      if (!candidates.length) return null;
      const catalog = ozonCatalog(row);
      if (!catalog) return null;
      const posting = summaryCostText(row.operationRef,row.postingNumber,row.posting_number,row.orderKey,row.id);
      for (const candidate of candidates) {
        const sku = summaryCostBarcode(candidate);
        if (!/^\d+$/.test(sku)) continue;
        const exact = posting && catalog.byPosting.get(JSON.stringify([posting,sku]));
        const matches = exact || catalog.bySku.get(sku);
        if (matches?.size===1) return matches.values().next().value;
      }
      return null;
    };

    function knownModels(period) {
      if (modelsByPeriod.has(period)) return modelsByPeriod.get(period);
      const names = new Map();
      for (const [article,model] of Object.entries(window.db.erp?.directoryModels || {})) {
        const view = window.directoryRecordView?.(model,period) || model;
        if (view.dirExists===false) continue;
        const canonical = window.canonicalDirectoryModel?.(article) || article;
        for (const label of summaryCostKeys([article,model.name,view.dirLabel,view.articleCode])) {
          const key = summaryCostName(label);
          if (!names.has(key)) names.set(key,new Set());
          names.get(key).add(canonical);
        }
      }
      modelsByPeriod.set(period,names);
      return names;
    }

    return (row,period,market)=>{
      if (!row || !period) return null;
      const marketplace = marketplaceOf(market ?? row.mp);
      const barcodes = summaryCostKeys([row.bc,row.barcode,row.bar_code]);
      const explicitArticles = summaryCostKeys([row.art,row.article,row.sellerSku,row.vendorCode,row.offerId,row.offer_id]);
      const sku = summaryCostText(row.sku);
      const articles = marketplace==='OZON' && /^\d+$/u.test(sku)
        ? explicitArticles : summaryCostKeys([...explicitArticles,sku]);
      const modelCodes = summaryCostKeys([row.folderArt,row.modelArt,row.modelArticle]);
      const names = summaryCostKeys([row.productName,row.itemName,row.modelName,row.model,row.name,row.title]);
      const size = summaryCostText(row.size,row.siz);
      if (!indices.has(period)) indices.set(period,window.buildSkuIndex(period));
      const index = indices.get(period);
      const convert = (rub,usd)=>{
        if (rub!=null) return rub;
        if (usd==null) return null;
        const unit = usd*Number(window.getAccountingRate(period));
        return unit>0 && Number.isFinite(unit) ? unit : null;
      };
      const price = (bc='',art='',name='',folderArt='')=>{
        const key = JSON.stringify([period,marketplace,bc,art,name,folderArt,size]);
        if (prices.has(key)) return prices.get(key);
        const meta = window.resolveImportedMarketplaceItem(index,{bc,art,name,folderArt,size,per:period},marketplace);
        let cost = convert(positiveCatalogAmount(meta?.rub),positiveCatalogAmount(meta?.usd));
        if (cost==null) {
          const barcode = bc && (index.byExact?.get(bc) ||
            (!(marketplace==='OZON' && syntheticOzonBarcode(bc)) && index.byClean?.get(summaryCostBarcode(bc))));
          const variants = art && (index.byYmVariant?.get(summaryCostArt(art)) ?? index.byYmModel?.get(summaryCostArt(art)));
          const catalog = barcode || (variants?.count===1 ? variants.first : null);
          if (catalog) {
            cost = convert(positiveCatalogAmount(catalog.costRub,catalog.rub),positiveCatalogAmount(catalog.usd,catalog.costUsd));
          }
        }
        prices.set(key,cost);
        return cost;
      };
      const firstCost = (candidates,read)=>{
        for (const candidate of candidates) {
          const cost = read(candidate);
          if (cost!=null) return cost;
        }
        return null;
      };
      const physicalBarcodes = barcodes.flatMap(barcode=>{
        if (marketplace!=='OZON' || !syntheticOzonBarcode(barcode)) return [barcode,summaryCostBarcode(barcode)];
        return [barcode,'OZN'+summaryCostBarcode(barcode)].filter(value=>index.byExact?.has(value));
      });
      let cost = firstCost(summaryCostKeys(physicalBarcodes),barcode=>price(barcode));
      if (cost==null) cost = firstCost(articles,art=>price('',art));
      const native = cost==null && marketplace==='OZON' ? ozonArticle(row,barcodes) : null;
      if (cost==null && native) cost = price('',native.art);
      if (cost==null) cost = firstCost(modelCodes,model=>price('','','',model));
      if (cost==null) cost = firstCost(summaryCostKeys([...names,native?.name]),name=>{
        const models = knownModels(period).get(summaryCostName(name));
        if (models?.size>1) return null;
        const model = models?.values().next().value;
        return model ? price('','','',model) ?? price('','',name) : price('','',name);
      });
      return cost;
    };
  };

  function executiveReportCosts() {
    const items = new Map(), cache = new WeakMap(), dated = new WeakMap();
    const catalogueCost = window.createSummaryCatalogCostReader(), text = summaryCostText;
    for (const item of window.db.itemSales || []) {
      const id = reportItemId(item);
      if (id==null) continue;
      const key = String(id);
      if (!items.has(key)) items.set(key,[]);
      items.get(key).push(item);
    }

    const integer = value=>{
      const written = text(value).replace(/[\s\u200e\u200f]/gu,'').replace(/^−/u,'-');
      if (!/^[+-]?\d+(?:[.,]0+)?$/u.test(written)) return null;
      const count = Number(written.replace(',', '.'));
      return Number.isSafeInteger(count) ? count : null;
    };
    const units = (value,absolute=false)=>{
      const count = integer(value);
      return count!=null && (absolute || count>=0) ? Math.abs(count) : null;
    };
    const product = row=>({bc:text(row.bc,row.barcode),art:text(row.art,row.article,row.sellerSku,row.offerId,row.sku),
      name:text(row.productName,row.itemName,row.modelName,row.model,row.name,row.title),
      folderArt:text(row.folderArt,row.modelArt,row.modelArticle),size:text(row.size,row.siz)});
    const lineCost = row=>{
      const cogs = executiveAmount(row.cogs), cost = executiveAmount(row.cost);
      return cogs || cost || (cogs ?? cost);
    };
    const centsTotal = value=>Number.isSafeInteger(Number(value)) ? Number(value) : null;

    const lookupUnitCost = (row,report,period)=>catalogueCost({...row,org:report.org,marketplaceShop:report.marketplaceShop},period,report.mp);

    function recognizedLots(lots,sales,returns) {
      let sold = 0, returned = 0, amount = 0;
      for (const {qty,unitRub,kind} of lots) {
        const quantity = units(qty), cents = executiveAmount(unitRub);
        const unit = typeof unitRub==='number' ? unitRub : cents==null ? null : cents/100;
        if (!quantity || unit==null || !Number.isFinite(unit) || unit<0 || !['sale','return'].includes(kind)) return null;
        if (kind==='return') returned += quantity;
        else sold += quantity;
        amount += (kind==='return' ? -1 : 1)*quantity*unit;
      }
      return sold>sales || returned>returns ? null : {amount,sold,returned};
    }

    function bookedItem(line,report,period,sales,returns,net,explicit) {
      if (explicit) return {cost:explicit,resolved:true,known:true,explicit:true};
      if (sales==null || returns==null) {
        if (net==null || line.lotCosts?.length) return {cost:null,resolved:false,known:false};
        const unit = lookupUnitCost(line,report,period);
        const cost = unit==null ? null : executiveAmount(net*unit);
        return {cost,resolved:cost!=null,known:cost!=null,estimated:cost!=null};
      }
      if (!sales && !returns) return {cost:0,resolved:true,known:false};
      const lots = recognizedLots(line.lotCosts || [],sales,returns);
      const remainingSales = sales-(lots?.sold ?? 0), remainingReturns = returns-(lots?.returned ?? 0);
      const lotCost = lots?.amount ?? 0, lotKnown = Boolean(lots?.sold || lots?.returned);
      if (!remainingSales && !remainingReturns) {
        const cost = executiveAmount(lotCost);
        return {cost,resolved:cost!=null,known:cost!=null,estimated:true};
      }
      const unit = lookupUnitCost(line,report,period);
      if (unit!=null) {
        const cost = executiveAmount(lotCost+(remainingSales-remainingReturns)*unit);
        if (cost!=null) return {cost,resolved:true,known:true,estimated:true};
      }
      if (!lotKnown && explicit===0 && line.hasCost && line.source!=='sheets-2026') {
        return {cost:0,resolved:true,known:true};
      }
      return {cost:lotKnown ? executiveAmount(lotCost) : null,resolved:false,known:lotKnown,estimated:true};
    }

    function quantities(line,recorded) {
      const returnText = text(line.rQty,line.rq,line.retQty);
      const returns = returnText ? units(returnText,true) : 0;
      const soldText = text(line.sQty), legacyText = text(line.netQty,line.netQuantity,line.sold,line.q,line.qty);
      const legacy = integer(legacyText);
      const sales = soldText ? units(soldText) : legacyText ? (legacy==null || returns==null ? null : legacy+returns) : 0;
      const hasUnits = Boolean(soldText || legacyText || returnText);
      const revenue = executiveAmount(line.rev);
      const placeholder = sales===0 && returns===0 && !line.omitFromProducts && line.missingQuantity!==false && Boolean(revenue);
      const netOnly = !line.missingQuantity && legacy!=null &&
        (placeholder && legacy!==0 || !soldText && !returnText && legacy!==0);
      const unavailable = Boolean(line.missingQuantity || !Number.isSafeInteger(sales) || sales<0 || returns==null ||
        placeholder || !hasUnits && !line.omitFromProducts && (revenue || recorded));
      return {line,recorded,sales,returns,unavailable,net:netOnly ? legacy : unavailable ? null : sales-returns,netOnly};
    }

    function fillLastQuantity(lines,report,reportSold,reportReturns) {
      const missing = lines.filter(line=>line.unavailable);
      if (missing.length!==1 || lines.some(line=>line.netOnly)) return;
      const [row] = missing;
      const revenue = executiveAmount(row.line.rev);
      const identity = product(row.line);
      if (!revenue || row.sales || row.returns || row.line.omitFromProducts ||
          !(identity.bc || identity.art || identity.folderArt || identity.name)) return;
      const sale = revenue>0;
      const side = sale ? 'sales' : 'returns';
      const booked = sale ? reportSold : reportReturns;
      if (booked==null || report.partialDetails?.includes(sale ? 'sQty' : 'rQty')) return;
      const known = lines.filter(line=>line!==row).reduce((sum,line)=>sum+line[side],0);
      const remainder = booked-known;
      if (!Number.isSafeInteger(remainder) || remainder<=0) return;
      Object.assign(row,{sales:sale ? remainder : 0,returns:sale ? 0 : remainder,
        net:sale ? remainder : -remainder,unavailable:false});
    }

    function get(report) {
      const sourceCost = lineCost(report);
      const sourceIncomplete = Boolean(report.partialDetails?.includes('cogs') || report.partialDetails?.includes('cost'));
      const lines = (items.get(String(report.id ?? '').trim()) || []).map(line=>quantities(line,lineCost(line)));
      const reportSales = closedReportSales(report);
      const period = window.reportPeriod(report);
      const quantityPartial = report.partialDetails?.some(field=>field==='sQty' || field==='rQty');
      const qtyProof = window.skosReportQuantities?.readHeader(report,{
        grossSales:reportSales.gross==null ? undefined : reportSales.gross/100,
        returns:reportSales.returned==null ? undefined : reportSales.returned/100
      });
      const reportSold = qtyProof && !qtyProof.soldPartial ? qtyProof.sold :
        units(text(qtyProof ? null : report.sQty,report.soldQty,report.sold));
      const reportReturns = qtyProof && !qtyProof.returnedPartial ? qtyProof.returned :
        units(text(qtyProof ? null : report.rQty,report.returnedQty,report.retQty),true);
      fillLastQuantity(lines,report,reportSold,reportReturns);
      const amounts = new Map(), exact = new Map();
      let sold = 0, returned = 0, netItems = 0, original = 0n, booked = 0n;
      let unresolved = false, quantityGap = false, netOnly = false, repriced = false, known = false, representedProducts = false;
      for (const {line,recorded,sales,returns,net,netOnly:onlyNet,unavailable} of lines) {
        const operationDay = window.marketplaceFinanceScope?.localDay?.(line.operationDate);
        const costPeriod = operationDay ? operationDay.slice(0,7) : period;
        const item = bookedItem(line,report,costPeriod,unavailable || onlyNet ? null : sales,
          unavailable || onlyNet ? null : returns,net,recorded);
        original += BigInt(recorded ?? 0);
        quantityGap ||= unavailable && !onlyNet;
        netOnly ||= onlyNet;
        if (!unavailable && !onlyNet) {
          sold += sales;
          returned += returns;
        }
        netItems += net ?? 0;
        representedProducts ||= Boolean(unavailable || sales || returns || item.explicit);
        unresolved ||= !item.resolved;
        repriced ||= Boolean(item.estimated);
        known ||= item.known;
        if (item.cost!=null) {
          booked += BigInt(item.cost);
          amounts.set(line,item.cost);
          if (item.explicit) exact.set(line,item.cost);
        }
      }
      const noQuantityMismatch = netOnly ?
        (reportSold==null || sold<=reportSold) && (reportReturns==null || returned<=reportReturns) &&
          (reportSold==null || reportReturns==null || netItems===reportSold-reportReturns) :
        (reportSold==null || sold===reportSold) && (reportReturns==null || returned===reportReturns);
      const completeDetail = !quantityGap && !unresolved && Boolean(sold || returned || netOnly) && noQuantityMismatch && !quantityPartial;
      const originalTotal = centsTotal(original), bookedTotal = centsTotal(booked);
      const officialTotal = sourceCost && !sourceIncomplete && (report.source==='sheets-2026' ||
        sourceCost!==originalTotal || !quantityGap && !repriced);
      const finish = (value,incomplete)=>{
        const matches = value===bookedTotal;
        dated.set(report,matches ? amounts : exact);
        return {value,incomplete,...(incomplete && {known:known || Boolean(value)}),...(!matches && {datedIncomplete:true})};
      };
      if (window.isManualMarketplaceReport?.(report) && sourceCost!=null && !sourceIncomplete) return finish(sourceCost,false);
      if (officialTotal) return finish(sourceCost,false);
      // A zero or unavailable linked subtotal cannot erase a nonzero recorded amount.
      if (sourceCost && (!bookedTotal || !originalTotal)) return finish(sourceCost,sourceIncomplete);
      if (completeDetail && bookedTotal!=null) return finish(bookedTotal,false);
      const noSales = reportSales.gross===0 && reportSales.returned===0 && !reportSold && !reportReturns &&
        !sold && !returned && !netOnly && !quantityGap;
      if (noSales) return finish(sourceCost ?? 0,false);

      const identity = product(report);
      if (!representedProducts && !quantityPartial && (reportSold || reportReturns) &&
          (identity.bc || identity.art || identity.folderArt || text(report.productName,report.itemName,report.modelName,report.model))) {
        const sold = reportSold ?? (reportSales.gross===0 ? 0 : null);
        const returned = reportReturns ?? (executiveAmount(report.realizationReturns ?? report.ret)===0 ? 0 : null);
        if (sold!=null && returned!=null) {
          const unit = lookupUnitCost(report,report,period);
          const amount = unit==null ? null : executiveAmount((sold-returned)*unit);
          if (amount!=null) return finish(amount,false);
        }
      }
      // A booked report total and its priced rows can cover the same units.
      const value = sourceIncomplete && known && bookedTotal!=null ? bookedTotal :
        sourceCost && sourceCost!==originalTotal ? sourceCost : bookedTotal;
      return finish(value ?? 0,true);
    }

    const read = report=>{
      if (!cache.has(report)) cache.set(report,get(report));
      return cache.get(report);
    };
    read.dated = (report,item)=>{
      read(report);
      return dated.get(report)?.get(item) ?? null;
    };
    return read;
  }

  function executiveReportStats(reports,cost,readSales) {
    const fields = {rev:'net',grossSales:'gross',ret:'returned',ads:'ads',log:'log',com:'com',mpFee:'fees',
      expectedPayout:'payout',payoutAdjustments:'adjustments',compensation:'compensation',discounts:'discounts',
      reconciliation:'reconciliation'};
    const totals = Object.fromEntries(Object.keys(fields).map(field=>[field,null]));
    const fieldPartial = {netRevenue:false,grossSales:false,returns:false,advertising:false,logistics:false,marketplaceServiceGroup:false};
    let cogs = 0n, afterMarketplace = null, margin = null, costsComplete = true, costKnown = false, feesIncomplete = false;
    let payoutPartial = false, payoutComputed = false, payoutAdjustmentsPartial = false;
    for (const report of reports) {
      const sales = readSales(report);
      for (const [field,source] of Object.entries(fields)) {
        if (Number.isSafeInteger(sales[source])) totals[field] = (totals[field] ?? 0n)+BigInt(sales[source]);
      }
      for (const key of Object.keys(fieldPartial)) fieldPartial[key] ||= Boolean(sales.fieldPartial?.[key]);
      feesIncomplete ||= sales.feesIncomplete;
      payoutPartial ||= !Number.isSafeInteger(sales.payout);
      payoutComputed ||= sales.payoutComputed;
      payoutAdjustmentsPartial ||= !Number.isSafeInteger(sales.adjustments);
      const amounts = cost(report);
      costsComplete &&= !amounts.incomplete;
      const recognizedCost = !amounts.incomplete || amounts.value!==0 || amounts.known===true;
      costKnown ||= recognizedCost;
      if (Number.isSafeInteger(amounts.value)) {
        cogs += BigInt(amounts.value);
      }
      else costsComplete = false;
      if (Number.isSafeInteger(sales.net)) {
        const after = BigInt(sales.net)-BigInt(Number.isSafeInteger(sales.fees) ? sales.fees : 0);
        afterMarketplace = (afterMarketplace ?? 0n)+after;
        margin = (margin ?? 0n)+after-BigInt(recognizedCost && Number.isSafeInteger(amounts.value) ? amounts.value : 0);
      }
    }
    const rubles = cents=>cents!=null && Number.isSafeInteger(Number(cents)) ? Number(cents)/100 : null;
    const expenseBaseIncomplete = fieldPartial.netRevenue || feesIncomplete;
    const marginIncomplete = expenseBaseIncomplete || !costsComplete;
    return {reportCount:reports.length,...Object.fromEntries(Object.entries(totals).map(([field,value])=>[field,rubles(value)])),
      cogs:rubles(cogs),costKnown,costIncomplete:!costsComplete,feesIncomplete,payoutPartial,payoutComputed,payoutAdjustmentsPartial,
      fieldPartial:{...fieldPartial,marketplaceExpenses:feesIncomplete,cost:!costsComplete,
        afterMarketplace:expenseBaseIncomplete,marginalProfit:marginIncomplete},
      afterMp:expenseBaseIncomplete ? null : rubles(afterMarketplace),
      partialAfterMarketplace:expenseBaseIncomplete ? rubles(afterMarketplace) : null,
      mpProf:marginIncomplete ? null : rubles(margin),partialMarginalProfit:marginIncomplete ? rubles(margin) : null};
  }

  function priorSummaryPeriod(year,month,comparison) {
    if (month==='ALL' || comparison==='YOY') {
      return year==='ALL' ? null : [String(Number(year)-1),month];
    }
    if (month==='01') return [year==='ALL' ? year : String(Number(year)-1),'12'];
    return [year,String(Number(month)-1).padStart(2,'0')];
  }

  function executiveChargeRows(scope,scopedReports,coverageFor,readSales,legalEntity,visible=activeFinanceOwner()) {
    const charges = new Map(), memo = new Map();
    const today = window.today().slice(0,7);
    const marketOrder = [...marketplaceNames.keys()];
    const get = (period,org)=>{
      const key = JSON.stringify([period,org]);
      if (!charges.has(key)) charges.set(key,{period,org,taxRecorded:false,taxCents:0,expenseCents:0});
      return charges.get(key);
    };
    for (const tax of window.db.taxes || []) {
      for (const [writtenMonth,cents] of taxAccruals(tax,executiveAmount)) {
        const period = window.reportPeriod({per:writtenMonth});
        if (!isAccountingMonth(period) || !tax.org || !visible(tax.org)) continue;
        const entry = get(period,legalEntity(tax.org,period));
        entry.taxRecorded = true;
        entry.taxCents += cents;
      }
    }
    for (const expense of window.db.expenses || []) {
      const period = window.reportPeriod(expense);
      if (!isAccountingMonth(period) || !expense.org || !visible(expense.org)) continue;
      const amount = executiveAmount(expense.amt);
      if (amount==null) continue;
      const usd = String(expense.cur ?? '').trim().toUpperCase()==='USD';
      const converted = usd ? executiveAmount(amount/100*window.getAccountingRate(period)) : amount;
      if (converted!=null) get(period,legalEntity(expense.org,period)).expenseCents += converted;
    }

    const groupByAccountMonth = (reports,coverage)=>{
      const groups = new Map();
      const group = (period,org)=>{
        const key = JSON.stringify([period,org]);
        if (!groups.has(key)) groups.set(key,{period,org,revenue:0,byMarket:new Map(),byScheme:new Map(),incomplete:false,available:false});
        return groups.get(key);
      };
      for (const {period,name,missing,empty,reports:groupReports} of coverage.rows) {
        const row = group(period,name);
        row.incomplete ||= Boolean(missing);
        row.available ||= Boolean(empty || groupReports.length);
      }
      for (const report of reports) {
        const row = group(window.reportPeriod(report),report.org);
        const net = readSales(report).net;
        if (net==null) {
          row.incomplete = true;
          continue;
        }
        const scheme = report.scheme==='FBY' ? 'FBO' : report.scheme==='FBO' || report.scheme==='FBS' ? report.scheme : 'ALL';
        const key = JSON.stringify([report.mp,scheme]);
        row.revenue += net;
        row.byMarket.set(report.mp,(row.byMarket.get(report.mp) ?? 0)+net);
        row.byScheme.set(key,(row.byScheme.get(key) ?? 0)+net);
        row.available = true;
      }
      return groups;
    };
    const totals = (year,month,market,scheme)=>{
      const key = JSON.stringify([year,month,market,scheme]);
      if (!memo.has(key)) {
        const reports = scopedReports(year,month,market,scope.org,scheme);
        memo.set(key,groupByAccountMonth(reports,coverageFor(year,month,market,scope.org,scheme,reports)));
      }
      return memo.get(key);
    };
    const allocation = (market,scheme,whole,fbo,fbs)=>{
      let total = 0, selected = 0, inferred = false, exhaustive = true;
      const slices = [];
      for (const code of marketOrder) {
        const marketNet = whole?.byMarket.get(code);
        if (marketNet==null) continue;
        const fboNet = fbo?.byMarket.get(code), fbsNet = fbs?.byMarket.get(code);
        const canonicalFbo = whole.byScheme.get(JSON.stringify([code,'FBO']));
        const canonicalFbs = whole.byScheme.get(JSON.stringify([code,'FBS']));
        const hasUnsplit = whole.byScheme.has(JSON.stringify([code,'ALL']));
        const remainder = marketNet-(fboNet ?? 0)-(fbsNet ?? 0);
        // A named scheme hidden behind a mixed report changes the allocation estimate, not the recorded revenue.
        inferred ||= fboNet!==canonicalFbo || fbsNet!==canonicalFbs;
        for (const [kind,net] of [['FBO',fboNet],['FBS',fbsNet],['ALL',hasUnsplit || remainder ? remainder : undefined]]) {
          if (net==null) continue;
          const weight = Math.max(0,net);
          if ((market==='ALL' || market===code) && (scheme==='ALL' || scheme===kind)) {
            if (weight) slices.push({weight:weight/100,before:total/100});
            selected += weight;
          } else exhaustive = false;
          total += weight;
        }
      }
      return {total,selected,inferred,exhaustive,slices};
    };
    return row=>{
      if (!row?.period) return [];
      const [year,month] = row.period.split('-');
      const market = row.market || scope.market, scheme = scope.scheme;
      const fullScope = market==='ALL' && scheme==='ALL';
      const selected = totals(year,month,market,scheme);
      const all = fullScope ? selected : totals(year,month,'ALL','ALL');
      const fbo = !fullScope && totals(year,month,'ALL','FBO');
      const fbs = !fullScope && totals(year,month,'ALL','FBS');
      const selection = new Set([...selected].filter(([,group])=>group.available).map(([key])=>key));
      if (fullScope) {
        for (const [key,{period,org}] of charges) {
          if (period<=today &&
              (year==='ALL' || year===period.slice(0,4)) && (month==='ALL' || month===period.slice(5,7)) &&
              (scope.org==='ALL' || scope.org===org)) selection.add(key);
        }
      }
      return [...selection].map(key=>{
        const selectedMonth = selected.get(key), fullMonth = all.get(key);
        const entry = charges.get(key);
        const weight = fullScope ? null : allocation(market,scheme,fullMonth,fbo.get(key),fbs.get(key));
        const totalComplete = Boolean(fullMonth && !fullMonth.incomplete && !weight?.inferred);
        const direct = fullScope || totalComplete && weight.exhaustive && selectedMonth?.revenue===fullMonth.revenue;
        return {closed:Boolean(window.db.locked?.[selectedMonth?.period || entry?.period]),
          taxRecorded:Boolean(entry?.taxRecorded),tax:(entry?.taxCents ?? 0)/100,expenses:(entry?.expenseCents ?? 0)/100,
          scopedRevenue:(selectedMonth?.revenue ?? 0)/100,totalRevenue:(fullMonth?.revenue ?? 0)/100,
          fullScope:direct,revenueComplete:true,totalRevenueComplete:totalComplete,
          ...(weight && {allocationRevenue:weight.selected/100,allocationTotalRevenue:weight.total/100,
            allocationSlices:weight.slices,allowProvisionalAllocation:Boolean(selectedMonth?.available && weight.total>0)})};
      });
    };
  }

  function summaryRow(year,month,market,scopedReports,availability,readCost,readSales,label) {
    const reports = scopedReports(year,month,market);
    const stats = executiveReportStats(reports,readCost,readSales);
    const coverage = availability(year,month,market,reports);
    const detail = (report,field)=>{
      const document = reportDocumentAmounts(report);
      const value = executiveAmount(executiveAmount(document.fees)==null ? report[field] : document[field]);
      return value==null ? null : value/100;
    };
    const other = report=>{
      const document = reportDocumentAmounts(report);
      if (executiveAmount(document.fees)!=null &&
          marketExpenseFields.some(([field])=>executiveAmount(document[field])==null)) return null;
      const value = useWbOtherAsAdvertising(report) ? null : executiveAmount(report.otherExpenses);
      return value==null ? null : value/100;
    };
    const advertising = report=>{
      const amount = readSales(report).ads;
      return amount==null ? null : amount/100;
    };
    const logistics = report=>{
      const amount = readSales(report).log;
      return amount==null ? null : amount/100;
    };
    const expenseDetails = {
      advertising:summarizeReportDetail(reports,'advertising',advertising),
      logistics:summarizeReportDetail(reports,'log',logistics),
      commission:summarizeReportDetail(reports,'commission',report=>detail(report,'commission')),
      storage:summarizeReportDetail(reports,'storage',report=>detail(report,'storage')),
      penalties:summarizeReportDetail(reports,'penalties',report=>detail(report,'penalties')),
      other:summarizeReportDetail(reports,'otherExpenses',other)
    };
    return {id:market,market,period:year+'-'+month,label,stats,coverage,costIncomplete:stats.costIncomplete,expenseDetails};
  }

  function executiveReconciliationReports(reports,readSales) {
    return reports.map(report=>({period:window.reportPeriod(report),org:report.org,market:report.mp,
      scheme:report.scheme,shop:report.marketplaceShop,realization:readSales(report).realization}));
  }

  function dashboardReconciliationData(scope,reports,coverage,orders,readSales,payout) {
    const finance = executiveReconciliationReports(reports,readSales);
    return window.skosSummaryReconciliation?.buildSummaryReconciliation({orders,finance,coverage,scope,payout});
  }

  function summaryReportWindow(report) {
    const per = window.reportPeriod(report);
    const first = per+'-01', last = window.stockMonthEnd(per);
    const {localDay} = window.marketplaceFinanceScope;
    const start = localDay(report.financeFrom), end = localDay(report.financeThrough);
    const through = end>=first && end<=last ? end : last;
    return {from:start>=first && start<=through ? start : first,through};
  }

  function overlappingSummaryReports(left,right) {
    const first = summaryReportWindow(left), second = summaryReportWindow(right);
    return first.from<=second.through && second.from<=first.through;
  }

  function createExecutiveFinance({org='ALL',scheme='ALL',mode='FULL',registryHistoryFrom='',bookedTaxesOnly=false,summaryScope=false,includeArchived=false} = {}) {
    const scopeValues = window.marketplaceFinanceScope;
    const summary = summaryScope ? window.skosSummaryMarketplace : null;
    const priorityRegistry = scopeValues.priorityRegistry;
    const aliases = new Map(), normalized = new WeakMap();
    const marketOf = value=>summary?.normalizeMarketplace(value) || scopeValues.marketplace(value);
    const legalEntity = (value,period='',market='')=>{
      if (value==='ALL') return value;
      if (!aliases.has(period)) aliases.set(period,(summary?.legalEntities || scopeValues.aggregateLegalEntities)([
        ...(window.db.orgs || []),...window.directoryRows('orgs',period)
      ]));
      return aliases.get(period)(value,market);
    };
    const visible = includeArchived ? ()=>true : activeFinanceOwner();
    const connections = (window.marketplaceFinanceConnections?.() || []).filter(row=>visible(row.org));
    const byShop = new Map(connections.map(connection=>[connection.key,connection]));
    const resolveShop = (key,period)=>{
      if (!summary || !key || byShop.has(key)) return key;
      const parts = summary.shopParts(key);
      if (!parts) return key;
      const [owner,market,store] = parts;
      const entity = legalEntity(owner,period,market);
      const matches = connections.filter(connection=>marketOf(connection.market)===market &&
        summary.shopParts(connection.key)?.[2]===store && legalEntity(connection.org,period,market)===entity);
      return matches.length===1 ? matches[0].key : key;
    };
    const normalizeReport = report=>{
      if (!normalized.has(report)) {
        const period = window.reportPeriod(report);
        const market = summary?.recordMarketplace(report) || marketOf(report.mp);
        const owner = legalEntity(report.org,period,market), fulfillment = scopeValues.fulfillment(report.scheme);
        const marketplaceShop = resolveShop(report.marketplaceShop,period);
        const same = owner===report.org && market===report.mp && fulfillment===(report.scheme ?? '') &&
          marketplaceShop===report.marketplaceShop;
        normalized.set(report,same ? report : {...report,org:owner,mp:market,scheme:fulfillment,marketplaceShop});
      }
      return normalized.get(report);
    };
    const allReports = (window.db.reports || []).filter(report=>report && typeof report==='object' &&
      visible(report.org || summary?.shopParts(report.marketplaceShop)?.[0])).map(normalizeReport);
    const selections = ({year,month,market,org:entity=org})=>{
      const selectedMonth = scopeValues.month(month);
      const period = String(year)+'-'+selectedMonth;
      return {year:String(year),month:selectedMonth,market:marketOf(market),
        org:legalEntity(entity,isAccountingMonth(period) ? period : '')};
    };
    scheme = scopeValues.fulfillment(scheme);
    const windows = new Map(), rows = new Map(), today = window.today();
    const salesByReport = new WeakMap();
    const readSales = report=>{
      if (salesByReport.has(report)) return salesByReport.get(report);
      let realization;
      if (report.mp==='OZON' && report.realizationNet==null && hasReportPayout(report)) {
        const month = window.reportPeriod(report);
        const shops = report.marketplaceShop ? [byShop.get(report.marketplaceShop)].filter(Boolean) : connections.filter(shop=>
          marketOf(shop.market)==='OZON' && legalEntity(shop.org,month,'OZON')===report.org && month>=shop.start &&
          (!shop.end || month<=shop.end));
        const marker = shops.length===1 ? shops[0].checks?.[month] : null;
        if (marker?.state==='matched' && marker.reconciliation?.expectedCents===executiveAmount(report.expectedPayout) &&
            allReports.filter(other=>other.mp==='OZON' && other.org===report.org && window.reportPeriod(other)===month &&
              (!other.marketplaceShop || other.marketplaceShop===shops[0].key)).length===1) realization = marker.reconciliation.realization;
      }
      const sales = executiveReportMoney(report,realization);
      salesByReport.set(report,sales);
      return sales;
    };
    const readCost = executiveReportCosts();
    const reportAvailability = window.marketplaceReportAvailability(allReports,{legalEntity,marketplace:marketOf,connections});
    const accepted = allReports.filter(report=>{
      const month = window.reportPeriod(report);
      if (!isAccountingMonth(month) || month>today.slice(0,7) ||
          registryHistoryFrom && !priorityRegistry(report) && window.stockMonthEnd(month)<registryHistoryFrom) return false;
      const sales = readSales(report);
      return [sales.net,sales.fees,sales.payout,sales.returned,summary ? sales.gross : null].some(value=>value!=null) ||
        ['cogs','commission','storage','advertising','otherExpenses','penalties'].some(field=>executiveAmount(report[field])!=null) ||
        Boolean(window.isManualMarketplaceReport?.(report) &&
          [sales.soldUnits,sales.returnUnits,sales.manualBuyoutPercent].some(Number.isFinite));
    });
    const isClosedReport = report=>{
      const month = window.reportPeriod(report);
      if (report.partialDetails?.some(field=>['rev','ret','realizationNet'].includes(field)) || report.ymPeriodReview) return false;
      const end = window.stockMonthEnd(month);
      const connection = byShop.get(report.marketplaceShop);
      const checked = report.financeThrough || connection?.checks?.[month]?.checked;
      if (!priorityRegistry(report) && checked && checked<end) return false;
      return Boolean(window.db.locked?.[month]) || end<today;
    };
    const hasScheme = report=>['FBO','FBS'].includes(report.scheme);
    const groups = new Map();
    for (const report of accepted) {
      const key = directorReportKey(window.reportPeriod(report),report.org,report.mp);
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(report);
    }
    const shopByReport = new WeakMap(), ambiguousShops = new Set(), conflictingScopes = new Set();
    const preferred = [];
    for (const reports of groups.values()) {
      const [sample] = reports;
      const month = window.reportPeriod(sample);
      const possibleShops = new Set(reports.map(report=>report.marketplaceShop).filter(Boolean));
      for (const connection of connections) {
        if (marketOf(connection.market)===sample.mp && legalEntity(connection.org,month,sample.mp)===sample.org && month>=connection.start &&
            (!connection.end || month<=connection.end) && (!connection.archived || connection.end)) possibleShops.add(connection.key);
      }
      const onlyShop = possibleShops.size===1 ? possibleShops.values().next().value : '';
      for (const report of reports) shopByReport.set(report,report.marketplaceShop || onlyShop);
      const registry = reports.filter(priorityRegistry);
      const distinct = (left,right)=>hasScheme(left) && hasScheme(right) && left.scheme!==right.scheme;
      const compatibleShop = (left,right)=>!shopByReport.get(left) || !shopByReport.get(right) ||
        shopByReport.get(left)===shopByReport.get(right);
      const prioritized = reports.filter(report=>{
        if (priorityRegistry(report)) return true;
        const overlap = registry.filter(saved=>compatibleShop(saved,report) && !distinct(saved,report) &&
          (!summary || overlappingSummaryReports(saved,report)));
        if (!overlap.length) return true;
        const sameShop = overlap.filter(saved=>shopByReport.get(saved)===shopByReport.get(report));
        const covered = hasScheme(report) ? sameShop.length>0 :
          sameShop.some(saved=>!hasScheme(saved)) || new Set(sameShop.map(saved=>saved.scheme)).size===2;
        if (!covered) conflictingScopes.add(report);
        return false;
      });
      const hasAssigned = prioritized.some(report=>Boolean(report.marketplaceShop));
      const identities = new Set();
      for (const report of prioritized) {
        const id = String(report.id ?? '').trim();
        if (id && identities.has(id)) continue;
        if (id) identities.add(id);
        if (!shopByReport.get(report) && hasAssigned && possibleShops.size>1 &&
            prioritized.some(other=>other.marketplaceShop && !distinct(other,report))) ambiguousShops.add(report);
        else preferred.push(report);
      }
    }
    const scopeKey = report=>JSON.stringify([window.reportPeriod(report),report.org,report.mp,shopByReport.get(report)]);
    const aggregateReports = reports=>{
      const aggregates = new Map();
      for (const report of reports.filter(report=>!hasScheme(report))) {
        const key = scopeKey(report);
        if (!aggregates.has(key)) aggregates.set(key,[]);
        aggregates.get(key).push(report);
      }
      return reports.filter(report=>!hasScheme(report) || !aggregates.get(scopeKey(report))?.some(aggregate=>
        !summary || overlappingSummaryReports(aggregate,report)));
    };
    const scoped = preferred;
    const closed = scoped.filter(isClosedReport);
    const closedSet = new Set(closed);
    const aggregate = aggregateReports(scoped), closedAggregate = aggregateReports(closed);
    const scopedReports = (year,month,market,entity = org,selectedScheme = scheme,closedOnly = false) => {
      ({year,month,market,org:entity} = selections({year,month,market,org:entity}));
      selectedScheme = scopeValues.fulfillment(selectedScheme);
      const key = JSON.stringify([year,month,entity,market,selectedScheme,closedOnly]);
      if (!windows.has(key)) {
        const reports = closedOnly ? (selectedScheme==='ALL' ? closedAggregate : closed) :
          (selectedScheme==='ALL' ? aggregate : scoped);
        windows.set(key,filterMarketplaceReports(reports,year,month,entity,market,selectedScheme));
      }
      return windows.get(key);
    };
    let registryReviews;
    const readRegistryReviews = ()=>{
      if (!registryReviews) {
        const coverage = reportAvailability('ALL','ALL','ALL','ALL',aggregate);
        registryReviews = new Map(directorReportChecks(aggregate,'ALL','ALL','ALL','ALL',coverage,
          report=>readCost(report).incomplete).filter(row=>row.status==='attention').map(row=>[row.key,row.notes]));
      }
      return registryReviews;
    };
    const coverageFor = (year,month,market,entity,selectedScheme,reports = scopedReports(year,month,market,entity,selectedScheme)) => {
      const result = reportAvailability(year,month,entity,market,reports);
      const unassigned = selectedScheme==='ALL' ? new Set() : new Set(scopedReports(year,month,market,entity,'ALL')
        .filter(report=>!hasScheme(report)).map(report=>directorReportKey(window.reportPeriod(report),report.org,report.mp)));
      const ambiguousRows = filterMarketplaceReports([...ambiguousShops,...conflictingScopes],year,month,entity,market,selectedScheme);
      const ambiguousByGroup = new Map();
      for (const report of ambiguousRows) {
        const key = directorReportKey(window.reportPeriod(report),report.org,report.mp);
        ambiguousByGroup.set(key,(ambiguousByGroup.get(key) || 0)+1);
      }
      const sources = result.rows.map(row=>{
        const ambiguous = ambiguousByGroup.get(row.key) || 0;
        ambiguousByGroup.delete(row.key);
        if (ambiguous) row = {...row,missing:row.missing+ambiguous,empty:false};
        if (unassigned.has(row.key) && !row.reports.length) return {...row,schemeUnknown:true,missing:row.missing || 1,empty:false};
        if (row.empty && !window.db.locked?.[row.period] && window.stockMonthEnd(row.period)>=today) {
          return {...row,missing:row.missing || 1,empty:false};
        }
        return row;
      });
      const empty = !reports.length && sources.length>0 && sources.every(row=>row.empty);
      const ambiguous = ambiguousRows.length;
      const missing = [...ambiguousByGroup.values()].reduce((total,value)=>total+value,sources.reduce((total,row)=>total+row.missing,0));
      const reviewKeys = reports.length ? readRegistryReviews() : null;
      const reviews = sources.filter(row=>row.reports.length && reviewKeys?.has(row.key)).map(row=>({
        period:row.period,org:row.name,market:row.mp,note:reviewKeys.get(row.key)
      }));
      const registryReports = reports.filter(priorityRegistry).length;
      return {...result,rows:sources,empty,available:reports.length>0 || empty,missing,
        financeSubset:reports.length>0,schemeUnknown:Boolean(unassigned.size),ambiguous,registryReports,
        apiReports:reports.length-registryReports,reportReview:reviews.length,reviews,
        partial:reports.some(report=>readSales(report).net==null),
        financePending:reports.some(report=>!closedSet.has(report))};
    };
    const raw = (year,month,market,entity=org)=>{
      ({year,month,market,org:entity} = selections({year,month,market,org:entity}));
      const key = JSON.stringify([year,month,market,entity]);
      if (!rows.has(key)) rows.set(key,summaryRow(year,month,market,(y,m,p)=>scopedReports(y,m,p,entity,scheme),
        (y,m,p,reports)=>coverageFor(y,m,p,entity,scheme,reports),readCost,readSales,marketplaceNames.get(market)));
      return rows.get(key);
    };
    const readers = new Map();
    const chargeRows = (row,entity=org)=>{
      if (mode==='MP') return [{scopedRevenue:row.netRevenue,closed:true,taxRecorded:false,expenses:0,fullScope:true}];
      entity = legalEntity(entity,isAccountingMonth(row.period) ? row.period : '');
      if (!readers.has(entity)) readers.set(entity,executiveChargeRows({org:entity,scheme},scopedReports,coverageFor,readSales,legalEntity,visible));
      return readers.get(entity)(row);
    };
    const read = (scope,includeLegacy=false)=>{
      const charts = window.skosSummaryCharts;
      if (!charts) return null;
      const {year,month,market,org:entity} = selections(scope);
      const input = raw(year,month,market,entity);
      const data = charts.buildSummaryChartData({current:input});
      const {current} = charts.buildExecutiveSummary(data,row=>{
        const charges = chargeRows(row,entity);
        return bookedTaxesOnly ? charges.map(charge=>({...charge,bookedTaxesOnly})) : charges;
      });
      const metric = {...current,costKnown:input.coverage.empty || input.stats.costKnown};
      const legacy = includeLegacy ? window.calcPeriodStats(year,month,entity,market,scheme) : null;
      return {metric,legacy,coverage:input.coverage,stats:input.stats};
    };
    const coverage = scope=>{
      const {year,month,market,org:entity} = selections(scope);
      return coverageFor(year,month,market,entity,scheme);
    };
    const closedReports = (year,month,market)=>scopedReports(year,month,market,org,scheme,true);
    return {raw,read,coverage,readCost,readDatedCost:readCost.dated,readSales,scopedReports,chargeRows,closedReports,normalizeReport,legalEntity};
  }

  window.createExecutiveFinanceReader = scope=>{
    const finance = createExecutiveFinance(scope);
    return (selection,includeLegacy=false)=>finance.read(selection,includeLegacy);
  };
  const createSummaryFinance = (scope,rollingRange=window.skosSummaryPeriod?.summaryLast90Days(window.today()))=>
    createExecutiveFinance({...scope,mode:window.db.mode,registryHistoryFrom:rollingRange?.from,bookedTaxesOnly:true,summaryScope:true});
  const matchesSummaryMonth = (value,selected)=>(selected.year==='ALL' || selected.year===value.slice(0,4)) &&
    (selected.month==='ALL' || selected.month===value.slice(5));
  function summaryFinanceMonths(finance,selected) {
    const period = window.skosSummaryPeriod;
    if (selected.from) return period.summaryOverlappingMonths(selected).map(({year,month})=>year+'-'+month);
    if (selected.year!=='ALL' && selected.month!=='ALL') return [selected.year+'-'+selected.month];
    const today = window.today().slice(0,7);
    const coverage = finance.coverage(selected);
    const reports = finance.scopedReports(selected.year,selected.month,selected.market,selected.org,selected.scheme);
    const periods = new Set([...coverage.rows.map(row=>row.period),...reports.map(window.reportPeriod)]);
    if (window.db.mode!=='MP' && selected.market==='ALL' && selected.scheme==='ALL') {
      const visible = activeFinanceOwner();
      const consider = (per,owner)=>{
        if (!visible(owner) || per>today || !isAccountingMonth(per) || (selected.org!=='ALL' &&
            finance.legalEntity(selected.org,per)!==finance.legalEntity(owner,per))) return;
        periods.add(per);
      };
      for (const row of window.db.taxes || []) {
        for (const written of taxPeriods(row)) consider(window.reportPeriod({per:written}),row.org);
      }
      for (const row of window.db.expenses || []) consider(window.reportPeriod(row),row.org);
    }
    return [...periods].filter(per=>isAccountingMonth(per) && per<=today && matchesSummaryMonth(per,selected)).sort();
  }
  function summaryMonthFinancials({metric,coverage}) {
    const sourceZeros = Object.keys(metric).filter(key=>metric[key]===0 &&
      (key!=='cost' || metric.costKnown || !metric.costIncomplete));
    return window.skosSummaryPeriod.summaryFinancials({...metric,knownZeros:sourceZeros},coverage,
      {value:metric.expectedPayout,partial:metric.payoutPartial});
  }
  window.createSummaryFinanceReader = scope=>{
    const finance = createSummaryFinance(scope);
    const months = new Map();
    finance.read.combined = selection=>{
      const period = window.skosSummaryPeriod;
      if (!period) return null;
      const rows = summaryFinanceMonths(finance,selection).map(per=>{
        const [year,month] = per.split('-');
        const key = JSON.stringify([per,selection.org,selection.market,selection.scheme]);
        if (!months.has(key)) months.set(key,summaryMonthFinancials(finance.read({...selection,year,month})));
        return months.get(key);
      });
      return period.combineSummaryFinancials(rows);
    };
    return finance.read;
  };
  window.isPriorityFinanceRegistryReport = window.marketplaceFinanceScope.priorityRegistry;
  window.getExecutiveFinanceScope = scope=>window.createExecutiveFinanceReader(scope)(scope,true);
  window.summarySoldGoodsReports = ()=>{
    const finance = createExecutiveFinance({summaryScope:true});
    return finance.scopedReports('ALL','ALL','ALL','ALL','ALL').map(report=>({report,sales:finance.readSales(report)}));
  };

  window.renderDashTab = function () {
    const period = window.skosSummaryPeriod;
    if (!period) return;
    const keys = window.marketplaceFinanceScope;
    const filter = id=>document.getElementById(id).value || 'ALL';
    const year = filter('f-yr'), month = keys.month(filter('f-mo')), org = filter('f-org');
    const comparison = filter('f-cmp'), market = org.startsWith('DOT:') ? 'OZON' : summaryMarketplaceValue(filter('f-mp'));
    if (org.startsWith('DOT:')) document.getElementById('f-mp').value='OZON';
    const scheme = keys.fulfillment(filter('market-scheme')) || 'ALL';
    const scope = {year,month,org,market,scheme};
    const today = window.today(), rollingRange = period.summaryLast90Days(today);
    const mode = window.db.mode;
    const range = keys.range(period.view.range);
    const selection = range ? {...scope,...range,year:'ALL',month:'ALL'} : scope;
    const priorPeriod = !range && priorSummaryPeriod(year,month,comparison);
    const priorScope = priorPeriod && {...scope,year:priorPeriod[0],month:priorPeriod[1]};
    const dot = window.skosDotSummary;
    const dotSchema = window.skosDotMarketplaceSchema;
    const dotShop = org.startsWith('DOT:') ? org.slice(4) : '';
    const pilotOrg = window.db.orgs?.find(row=>row.id===dotSchema?.pilot?.orgId)?.name;
    const entities = dot && window.skosDotReportStore?.listRange && (dotShop || pilotOrg && market===dotSchema.pilot.mp && org!=='ALL') ?
      window.skosSummaryMarketplace.legalEntities(window.db.orgs) : null;
    let dotToday, dotStatus;
    if (entities && (dotShop || dotSchema.inPilot({mp:market,org:entities(org,market)},pilotOrg))) {
      const moscowDay = dot.today();
      const state = dot.source.read(window.skosDotReportStore,moscowDay);
      const reports = state.snapshots.filter(batch=>dotSchema.accountPayload(batch.payload));
      const dotSelection = dotShop ? {...selection,org:'ALL',market:'OZON',shop:dotShop,explicitShop:true} : {...selection,shop:'3382282'};
      const dotPrior = priorScope && (dotShop ? {...priorScope,org:'ALL',market:'OZON',shop:dotShop,explicitShop:true} : {...priorScope,shop:'3382282'});
      const options = {today:moscowDay,mode,resolveOrg:(value,_per,market)=>entities(value,market),
        reasons:window.skosReportQuantities.returnReasons};
      const snapshot = dot.build(reports,{...options,scope:dotSelection,priorScope:dotPrior});
      if (snapshot) {
        document.getElementById('summary-marketplace-icon').innerHTML = marketplaceLogo('OZON');
        const readDotDay = day=>dot.build(reports,{...options,
          scope:{...dotSelection,year:'ALL',month:'ALL',from:day,through:day}})?.finance;
        period.view.paint({...snapshot,scope:dotShop ? {...snapshot.scope,org} : snapshot.scope,readDotDay,todayDate:moscowDay,financeBasis:range && {...range,dated:true},
          financeNote:[snapshot.financeNote,state.status==='loading' ? 'Загружаются остальные отчёты DOT.' :
            state.stale ? 'Не удалось обновить данные DOT. Показаны последние полученные значения.' : '']
            .filter(Boolean).join(' ')});
        return;
      }
      const dayScope = {...dotSelection,year:'ALL',month:'ALL',from:moscowDay,through:moscowDay};
      const daily = dot.build(reports,{...options,scope:dayScope});
      if (daily) dotToday = {finance:daily.todayFinance,date:moscowDay};
      if (state.status==='error') dotStatus = 'DOT пока недоступен. Показаны данные из прежних источников.';
    }
    const finance = createSummaryFinance(scope,rollingRange);
    const todayMonth = today.slice(0,7);
    const todayScope = {...scope,year:'ALL',month:'ALL',from:today,through:today};
    const reportsFor = selected=>finance.scopedReports(selected.year,selected.month,selected.market,selected.org,selected.scheme);
    const reportQuantities = window.skosReportQuantities;
    const returnReasons = reportQuantities.returnReasons;
    const apiReturnReasons = (orders,returned)=>returnReasons?.forItem({returnReasons:orders.financeReturnReasons},returned) || [];
    const catalogCost = window.createSummaryCatalogCostReader?.();
    function sourceFor(reports) {
      const registry = reports.filter(keys.priorityRegistry).length;
      return registry ? registry===reports.length ? 'reports' : 'mixed' : reports.length ? 'api' : '';
    }
    function coherentFinance(values,source) {
      return {...values,coherentSources:true,summaryActivitySource:source};
    }
    const itemsByReport = new Map();
    for (const item of window.db.itemSales || []) {
      const id = reportQuantities.reportId(item);
      if (!id) continue;
      if (!itemsByReport.has(id)) itemsByReport.set(id,[]);
      itemsByReport.get(id).push(item);
    }
    const linkedItems = report=>itemsByReport.get(String(report.id ?? '').trim()) || [];
    const taxPayments = [], visible = activeFinanceOwner();
    for (const {date,wallet,cents} of window.recordedTaxCashMovements?.() || []) {
      const day = keys.localDay(date);
      if (!visible(wallet) || !day || day>today || !Number.isSafeInteger(cents) || cents>=0) continue;
      const per = day.slice(0,7);
      if (org!=='ALL' && (!wallet || finance.legalEntity(wallet,per)!==finance.legalEntity(org,per))) continue;
      taxPayments.push({day,per,amount:-cents});
    }
    const taxPaidFor = selected=>{
      const values = taxPayments.filter(({day,per})=>matchesSummaryMonth(per,selected) &&
        (!selected.from || (day>=selected.from && day<=selected.through))).map(row=>row.amount);
      return values.length ? period.summaryRubles(period.sumSummaryCents(values)) : null;
    };

    const monthCache = new Map();
    function readMonth(per) {
      if (monthCache.has(per)) return monthCache.get(per);
      const [year,month] = per.split('-');
      const calendar = {...scope,year,month};
      const snapshot = finance.read(calendar);
      const {coverage} = snapshot;
      const reports = reportsFor(calendar);
      const booked = reports.map(report=>{
        const sales = finance.readSales(report);
        const quantity = reportQuantities.readReport(report,linkedItems(report),
          {grossSales:period.summaryRubles(sales.gross),returns:period.summaryRubles(sales.returned)});
        return {report,sales,quantity,cost:finance.readCost(report)};
      });
      const normalized = summaryMonthFinancials(snapshot);
      const qty = reportQuantities.combine(booked.map(row=>row.quantity),
        Boolean(coverage.missing || coverage.financePending || coverage.schemeUnknown));
      const reportedNetRevenueMatched = booked.length>0 && booked.every(({sales,quantity})=>
        Number.isSafeInteger(quantity.net) && !quantity.netPartial &&
        Number.isSafeInteger(sales.net) && !sales.fieldPartial.netRevenue);
      const recordedOrders = period.combineRecordedSummaryOrders(booked.map(({report,sales,quantity})=>{
        const fact = period.recordedSummaryGrossOrders({...sales,soldUnits:quantity.sold,
          fieldPartial:{...sales.fieldPartial,soldUnits:quantity.soldPartial}});
        return {...period.recordedSummaryOrders(report),...fact,reportedGrossOrderRubMatched:fact.reportedGrossOrderRubMatched &&
          !quantity.soldPartial && !sales.fieldPartial.grossSales};
      }),normalized.provisional);
      let monthFinance = coherentFinance({...normalized,...recordedOrders,
        returnReasons:returnReasons?.combine(booked.map(({report,quantity})=>
          returnReasons.forReport(report,linkedItems(report),{returned:quantity.returned}))) || [],
        manualBuyoutPercent:reports.length===1 ? booked[0].sales.manualBuyoutPercent : null,
        reportedNetUnits:coverage.empty ? 0 : qty.net,
        reportedNetUnitsPartial:!coverage.empty && (qty.netPartial || normalized.provisional),
        reportedReturnUnits:coverage.empty ? 0 : qty.returned,
        reportedReturnUnitsPartial:!coverage.empty && (qty.returnedPartial || normalized.provisional),
        reportedNetRevenue:booked.length ? normalized.netRevenue : null,
        reportedNetRevenueMatched,reportedNetRevenuePartial:normalized.provisional || normalized.fieldPartial?.netRevenue
      },sourceFor(reports));
      if (reports.length && (monthFinance.feesIncomplete || monthFinance.costIncomplete || !Number.isFinite(monthFinance.netProfit))) {
        monthFinance = period.summaryOperatingFinance(monthFinance,{mode,source:monthFinance.summaryActivitySource});
      }
      monthFinance.accountingIssues = period.auditSummaryAccounting(monthFinance);
      const result = {year,month,calendar,coverage,booked,finance:monthFinance};
      monthCache.set(per,result);
      return result;
    }

    function datedFinancials(month,from,through) {
      const {finance:bookedMonth,booked,coverage} = month;
      const per = month.calendar.year+'-'+month.calendar.month;
      const daysInMonth = Number(window.stockMonthEnd(per).slice(-2));
      const firstDay = Number(from.slice(-2)), lastDay = Number(through.slice(-2));
      const wholeDaySchedule = firstDay===1 && lastDay===daysInMonth;
      const allocate = field=>period.allocateSummaryDays(period.parseSummaryMoney(bookedMonth[field]),firstDay,lastDay,daysInMonth);
      const charges = {tax:allocate('tax'),operatingExpenses:allocate('operatingExpenses'),taxReserve:allocate('taxReserve'),
        taxReserveMonths:bookedMonth.taxReserveMonths,expensesAllocated:bookedMonth.expensesAllocated || !wholeDaySchedule,
        allocationEstimated:bookedMonth.allocationEstimated,
        fieldPartial:{tax:bookedMonth.fieldPartial?.tax,operatingExpenses:bookedMonth.fieldPartial?.operatingExpenses}};
      const included = booked.filter(({report})=>{
        const bound = summaryReportWindow(report);
        return bound.from<=through && bound.through>=from;
      });
      const entries = included.map(({report,sales,cost,quantity})=>{
        const items = linkedItems(report).map(item=>({...item,
          bookedCostCents:finance.readDatedCost?.(report,item)}));
        const shown = period.summaryRubles;
        return {items,through:keys.localDay(report.financeThrough),partial:Boolean(coverage.reportReview || coverage.financePending),
          registry:keys.priorityRegistry(report),coherent:true,
          totals:{period:per,netRevenue:shown(sales.net),grossSales:shown(sales.gross),returns:shown(sales.returned),
            marketplaceExpenses:sales.feesIncomplete ? null : shown(sales.fees),logistics:shown(sales.log),
            advertising:shown(sales.ads),commission:shown(sales.commission),marketplaceServiceGroup:shown(sales.commissionServices),
            cost:cost.incomplete ? null : shown(cost.value),costIncomplete:cost.datedIncomplete ?? cost.incomplete,
            expectedPayout:shown(sales.payout),sold:quantity.sold,returned:quantity.returned,
            soldPartial:quantity.soldPartial,returnedPartial:quantity.returnedPartial,expenseSign:sales.expenseSign}};
      });
      let result = coherentFinance({...period.summaryDatedFinancials(entries,{from,through},{
        coverageMissing:Boolean(coverage.missing || coverage.schemeUnknown),companyCosts:mode!=='MP',
        schemeUnknown:Boolean(coverage.schemeUnknown),charges
      }),reportReview:coverage.reportReview || 0},sourceFor(included.map(({report})=>report)));
      if (included.length && (result.feesIncomplete || result.costIncomplete || !Number.isFinite(result.netProfit))) {
        result = period.summaryOperatingFinance(result,{mode,source:result.summaryActivitySource});
      }
      result.accountingIssues = period.auditSummaryAccounting(result);
      return result;
    }

    function calendarSlices(selected,ordersWindow) {
      const bookedMonths = new Set(summaryFinanceMonths(finance,selected));
      const orderMonths = period.summaryOverlappingMonths(ordersWindow)
        .map(({year,month})=>year+'-'+month).filter(per=>matchesSummaryMonth(per,selected));
      const archiveMonths = window.summaryMarketplaceArchive?.(selected)?.periods || [];
      return [...new Set([...bookedMonths,...orderMonths,...archiveMonths])].sort().map(per=>{
        const baseline = readMonth(per);
        const first = per+'-01', endOfMonth = window.stockMonthEnd(per);
        const last = endOfMonth<today ? endOfMonth : today;
        const from = selected.from && selected.from>first ? selected.from : first;
        const through = selected.through && selected.through<last ? selected.through : last;
        const exact = Boolean(selected.from && (from!==first || through!==last));
        return {key:per,year:baseline.year,month:baseline.month,from,through,exact,ordersOnly:!bookedMonths.has(per),
          finance:exact ? datedFinancials(baseline,from,through) : baseline.finance,
          taxPaid:taxPaidFor({...scope,year:baseline.year,month:baseline.month,from,through})};
      });
    }

    function operationalScope(selected) {
      const requested = window.summaryOrderHistoryScope?.(selected);
      if (!requested || requested.through<rollingRange.from) return null;
      const from = requested.from<rollingRange.from ? rollingRange.from : requested.from;
      return {...selected,from,through:requested.through};
    }
    function clipStatus(orders,selected,request) {
      const requested = window.summaryOrderHistoryScope?.(selected);
      if (!orders || !request || request.from===requested?.from) return orders;
      const boundary = new Date(rollingRange.from+'T00:00:00Z');
      boundary.setUTCDate(boundary.getUTCDate()-1);
      const prior = {from:requested.from,through:boundary.toISOString().slice(0,10)};
      if (!period.summaryOverlappingMonths(prior).some(({year,month})=>matchesSummaryMonth(year+'-'+month,selected))) return orders;
      const partial = fact=>fact && {...fact,partial:true};
      return {...orders,totals:Object.fromEntries(Object.entries(orders.totals).map(([key,fact])=>[key,partial(fact)])),
        honestBuyoutRate:partial(orders.honestBuyoutRate),observedBuyoutRate:partial(orders.observedBuyoutRate),
        coverage:{...orders.coverage,notes:[...(orders.coverage?.notes || []),'Данные заказов API в сводке охватывают последние 90 дней.']}};
    }
    function combineFinancialRows(rows) {
      const activity = rows.filter(row=>row.summaryActivitySource);
      const sources = [...new Set(activity.map(row=>row.summaryActivitySource))];
      const source = sources.length>1 ? 'mixed' : sources[0] || '';
      const returnSources = [...new Set(rows.filter(row=>Number.isFinite(row.reportedReturnUnits)).map(row=>
        row.returnUnitsSource || row.summaryActivitySource).filter(Boolean))];
      const archiveUnits = rows.map(row=>row.summaryArchiveGrossUnits?.value).filter(Number.isSafeInteger);
      return coherentFinance({...period.combineSummaryFinancials(rows),
        ...period.combineRecordedSummaryOrders(rows,rows.some(row=>row.coverageMissing)),
        actualOrders:period.combineSummaryActualOrders(rows.map(row=>row.actualOrders)),
        returnReasons:returnReasons?.combine(rows.map(row=>row.returnReasons || [])) || [],
        returnUnitsSource:returnSources.length>1 ? 'mixed' : returnSources[0],
        manualBuyoutPercent:activity.length===1 ? activity[0].manualBuyoutPercent : null,
        summaryArchiveGrossUnits:archiveUnits.length ? {value:period.sumSummaryCents(archiveUnits),
          partial:rows.some(row=>row.summaryArchiveGrossUnits?.partial)} : null},source);
    }
    function withArchive(booked,archive) {
      if (booked.summaryActivitySource) return booked;
      if (!archive) return booked;
      return coherentFinance({...booked,available:true,provisional:Boolean(booked.provisional || archive.orderedUnits.partial),
        summaryArchiveGrossUnits:archive.boughtUnits},'archive');
    }
    function withUncoveredOrders(booked,orders) {
      if (!Array.isArray(orders?.financeActivity)) return booked;
      const totals = orders.totals;
      const netMoney = Number.isFinite(totals.netBuyerRub.value) ? totals.netBuyerRub : totals.netSellerRub;
      const costs = orders.financeActivity.map(item=>{
        if (!Number.isSafeInteger(item.quantity) || item.partial && !item.quantity) return null;
        if (item.quantity===0) return 0;
        const unit = catalogCost?.(item,item.month,item.market);
        return unit!=null ? period.parseSummaryMoney(item.quantity*unit) : null;
      });
      const knownCosts = costs.filter(Number.isSafeInteger);
      const costReliable = !totals.netUnits.partial && knownCosts.length===costs.length;
      const costCents = knownCosts.length || costReliable ? period.sumSummaryCents(knownCosts) : null;
      const cost = period.summaryRubles(costCents);
      const api = coherentFinance({available:true,provisional:true,financePending:true,
        netRevenue:netMoney.value,grossSales:netMoney===totals.netBuyerRub ? totals.boughtBuyerRub.value : null,
        returns:totals.returnedAfterBuyoutBuyerRub.value,
        cost,costKnown:cost!=null,costIncomplete:!costReliable,feesIncomplete:true,chargeIncomplete:false,
        fieldPartial:{netRevenue:true,grossSales:true,returns:totals.returnedAfterBuyoutBuyerRub.partial,
          cost:!costReliable,marketplaceExpenses:true,expectedPayout:true},
        knownZeros:costReliable && cost===0 ? ['cost'] : [],
        reportedNetRevenue:netMoney.value,reportedNetRevenuePartial:true,reportedNetUnits:totals.netUnits.value,
        reportedNetUnitsPartial:totals.netUnits.partial,
        reportedNetRevenueMatched:Number.isFinite(netMoney.value) && Number.isFinite(totals.netUnits.value),
        reportedReturnUnits:totals.returnedAfterBuyout.value,reportedReturnUnitsPartial:totals.returnedAfterBuyout.partial,
        returnReasons:apiReturnReasons(orders,totals.returnedAfterBuyout.value)
      },'api');
      // Corporate accruals already belong to the month's booked slice.
      const estimated = period.summaryOperatingFinance(api,{mode,source:'api'});
      return booked.available ? combineFinancialRows([booked,estimated]) : estimated;
    }

    const primaryOrders = operationalScope(selection);
    const slices = calendarSlices(selection,primaryOrders);
    const priorOrders = priorScope && operationalScope(priorScope);
    const priorSlices = priorScope ? calendarSlices(priorScope,priorOrders) : [];
    const monthRequests = slices.map(slice=>operationalScope({...scope,year:slice.year,month:slice.month,
      from:slice.from,through:slice.through}));
    const partitions = [{...todayScope,key:'today'}];
    for (const [index,request] of monthRequests.entries()) if (request) partitions.push({...request,key:slices[index].key});
    if (priorOrders) {
      partitions.push({...priorOrders,key:'prior'});
      for (const row of priorSlices) {
        const request = operationalScope({...priorScope,year:row.year,month:row.month,from:row.from,through:row.through});
        if (request) partitions.push({...request,key:'prior-'+row.key});
      }
    }
    const coverageMonths = new Set([todayMonth,...slices.map(row=>row.key),...priorSlices.map(row=>row.key)]);
    const financeCoverage = [...coverageMonths].flatMap(per=>readMonth(per).booked.map(({report})=>{
      const store = window.skosSummaryMarketplace.shopParts(report.marketplaceShop)?.[2];
      return {...summaryReportWindow(report),org:report.org,market:report.mp,scheme:report.scheme,
        store:store==null || report.mp==='WB' ? store : store.replace(/^0+(?=\d+$)/,'')};
    }));
    const orderRequest = {...(primaryOrders || todayScope),includeRows:false,summaryHistory:true,summaryRead:true,partitions};
    const operational = window.marketplaceOrderReconciliation?.({...orderRequest,financeCoverage});
    // Financial coverage removes overlapping sales from the API projection, not placed orders.
    const placedOrders = financeCoverage.length ? window.marketplaceOrderReconciliation?.({...orderRequest,financeCoverage:[],
      expectedOrderScopes:financeCoverage}) : operational;
    const orders = primaryOrders ? clipStatus(placedOrders,selection,primaryOrders) : null;
    const todayOrders = placedOrders?.partitions?.today;
    function withPlacedEvidence(financials,placed,recorded,archive) {
      const result = {...financials,actualOrders:period.summaryActualOrders(placed,recorded,archive)};
      const known = (value,partial)=>Number.isFinite(value) && (value!==0 || !partial);
      if (!known(result.reportedNetUnits,result.reportedNetUnitsPartial) &&
          known(placed?.totals?.netUnits?.value,placed?.totals?.netUnits?.partial)) {
        result.reportedNetUnits = placed.totals.netUnits.value;
        result.reportedNetUnitsPartial = true;
        result.reportedNetRevenueMatched = false;
      }
      if (!known(result.reportedReturnUnits,result.reportedReturnUnitsPartial) &&
          known(placed?.totals?.returnedAfterBuyout?.value,placed?.totals?.returnedAfterBuyout?.partial)) {
        result.reportedReturnUnits = placed.totals.returnedAfterBuyout.value;
        result.reportedReturnUnitsPartial = true;
        result.returnUnitsSource = 'api';
        result.returnReasons = apiReturnReasons(placed,result.reportedReturnUnits);
      }
      return result;
    }
    const todayFinance = withPlacedEvidence(withUncoveredOrders(datedFinancials(readMonth(todayMonth),today,today),
      operational?.partitions?.today),todayOrders);
    function selectedFinance(slice,selected,request,key) {
      const archive = window.summaryMarketplaceArchive?.(selected);
      const placed = request ? clipStatus(placedOrders?.partitions?.[key],selected,request) : null;
      const uncovered = request ? clipStatus(operational?.partitions?.[key],selected,request) : null;
      return withPlacedEvidence(withArchive(withUncoveredOrders(slice.finance,uncovered),archive),placed,slice.finance,archive);
    }
    const monthly = slices.flatMap((slice,index)=>{
      const request = monthRequests[index];
      const selectedMonth = {...scope,year:slice.year,month:slice.month,from:slice.from,through:slice.through};
      const orders = request ? clipStatus(operational?.partitions?.[slice.key],selectedMonth,request) : null;
      const financials = selectedFinance(slice,selectedMonth,request,slice.key);
      const hasOrders = Boolean(financials.actualOrders.source);
      return !slice.ordersOnly || hasOrders || financials.summaryActivitySource ? [{...slice,orders,finance:financials}] : [];
    });
    const metrics = combineFinancialRows(monthly.map(row=>row.finance));
    metrics.accountingIssues = period.auditSummaryAccounting(metrics,monthly.map(row=>row.finance));
    // Populate an otherwise empty global summary from the already saved DOT
    // reports, without mixing potentially overlapping accounting sources.
    if (dot?.buildFallback && window.skosDotReportStore?.listRange && org==='ALL' &&
        ['ALL','OZON'].includes(market) && scheme==='ALL') {
      const moscowDay = dot.today();
      const state = dot.source.read(window.skosDotReportStore,moscowDay);
      const reports = state.snapshots.filter(batch=>dotSchema.accountPayload(batch.payload));
      const options = {today:moscowDay,mode,reasons:window.skosReportQuantities.returnReasons};
      const snapshot = dot.buildFallback(reports,{...options,scope:selection,priorScope,legacyFinance:metrics});
      if (snapshot) {
        document.getElementById('summary-marketplace-icon').innerHTML = marketplaceLogo('OZON');
        const readDotDay = day=>dot.build(reports,{...options,scope:{...snapshot.scope,year:'ALL',month:'ALL',from:day,through:day}})?.finance;
        period.view.paint({...snapshot,scope:selection,readDotDay,todayDate:moscowDay,financeBasis:range && {...range,dated:true},
          financeNote:[snapshot.financeNote,state.status==='loading' ? 'Загружаются остальные отчёты DOT.' :
            state.stale ? 'Не удалось обновить данные DOT. Показаны последние полученные значения.' : '']
            .filter(Boolean).join(' ')});
        return;
      }
    }
    const partialDates = monthly.some(row=>row.exact);
    const note = metrics.accountingIssues.length ? 'Итог требует сверки с составляющими. Откройте детализацию карточки.' : partialDates ?
      metrics.available ? 'За неполные месяцы учтены суммы сверенных операций и доля начислений за выбранные дни.' :
        'За выбранные даты нет сверенных финансовых строк. Итоги доступны за полные месяцы.' :
      metrics.available ? '' : 'Финансовые отчёты по выбранным фильтрам пока недоступны.';
    const requestedHistory = {...selection,includeToday:true};
    const historyText = window.refreshSummaryOrderHistory?.(requestedHistory);
    const historyStatus = window.summaryOrderHistoryStatus?.(requestedHistory);
    document.getElementById('summary-marketplace-icon').innerHTML = marketplaceLogo(market);
    period.view.paint({finance:metrics,orders,todayFinance:dotToday?.finance ?? todayFinance,todayDate:dotToday?.date,todayOrders,
      scope:selection,financeNote:[dotStatus,note].filter(Boolean).join(' '),readMonths:()=>monthly,taxPaid:taxPaidFor(selection),
      historyScope:{...selection,...rollingRange,year:'ALL',month:'ALL'},ordersLoading:Boolean(historyStatus?.loading),
      orderHistory:historyStatus?.canLoadSelection===false ?
        'Финансовая история за выбранный период берётся из реестра.' : historyText,
      fullMonth:range && monthly.length===1 && monthly[0].exact ? monthly[0].key : '',
      financeBasis:range && {...range,dated:partialDates,mixed:partialDates && monthly.some(row=>!row.exact)},
      prior:priorScope && {finance:combineFinancialRows(priorSlices.map(row=>{
        const selected = {...priorScope,year:row.year,month:row.month,from:row.from,through:row.through};
        return selectedFinance(row,selected,priorOrders && operationalScope(selected),'prior-'+row.key);
      })),orders:placedOrders?.partitions?.prior,
        scope:priorScope,taxPaid:taxPaidFor(priorScope)}});
  };

  /* === Часть 7А: Индексный поиск товаров (Map) и фильтры Двойного ABC === */
  window.resolveMetaFast = function (idx, bcRaw, artRaw, nameRaw, period) {
    const bc = window.normStr(bcRaw), art = window.normStr(artRaw), name = window.normStr(nameRaw);
    const kBc = window.normKey(bc).replace(/^0+/, '').replace(/^ozn/, ''), kArt = window.normKey(art);
    let found = (bc && idx.byExact.get(bc)) || (kBc && idx.byClean.get(kBc)) || (kArt && idx.byArt.get(kArt)) || null;
    if (!found) {
      const m = (art + ' ' + name + ' ' + bc).toUpperCase().match(/\b(SKOS-[A-ZА-Я0-9]+)\b/);
      if (m) found = idx.byArt.get(window.normKey(m[1]));
    }
    const src = (name + ' ' + art + ' ' + bc).trim();
    const cm = src.match(/(черн[а-я]*|бел[а-я]*|бежев[а-я]*|сер[а-я\-]*|молочн[а-я]*|син[а-я]*|голуб[а-я]*|зелен[а-я]*|хаки|коричнев[а-я]*|бордов[а-я]*|красн[а-я]*|графит[а-я]*|шоколад[а-я]*)/i);
    const sm = src.match(/(?:^|[\sа-яА-Я\-_])(XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL|5XL|28|29|30|31|32|33|34|35|36|38|40|42|44|46|48|50|52|54|56|58|60)$/i);
    const pCol = cm ? cm[1].charAt(0).toUpperCase() + cm[1].slice(1).toLowerCase() : '—';
    const pSiz = sm ? sm[1].toUpperCase() : '—';

    const month = period || idx.period;
    const modelRub = model => month ? window.directoryModelRubCost?.(model,month) : undefined;
    if (found) {
      const fCode = window.normStr(found.art) || 'Без артикула';
      const rub = modelRub(fCode);
      const canonical = window.canonicalDirectoryModel(fCode);
      return { bc: bc || found.bc, art: canonical, modelTitle: idx.fNames[canonical] || found.name || canonical, rub,
        usd: rub == null ? window.num(found.usd) : rub/window.getAccountingRate(month), col: (found.col && found.col !== '—' && found.col !== 'Базовый') ? found.col : pCol, siz: (found.siz && found.siz !== '—') ? found.siz : pSiz };
    }
    const rub = modelRub(art);
    return { bc: bc || art || 'Неизвестный ШК', art: window.canonicalDirectoryModel(art) || 'Без папки', modelTitle: name || art || bc || 'Товар', rub,
      usd: rub == null ? 0 : rub/window.getAccountingRate(month), col: pCol, siz: pSiz };
  };

  const marketProductKey = (mp,bc,art,name) => JSON.stringify([
    mp, mp === 'WB' && bc ? window.normStr(bc) : window.normStr(art || bc || name).toLocaleLowerCase('ru')
  ]);
  window.marketplaceProductKey = marketProductKey;

  window.reportPeriod = window.marketplaceFinanceReportPeriod;

  const reportMonthLabel = new Intl.DateTimeFormat('ru-RU', {month: 'long', timeZone: 'UTC'});
  const monthName = period => reportMonthLabel.format(new Date(period + '-01T00:00:00Z'));

  window.reportPeriodFolders = function (periods, selectedYear, selectedMonth, onSelect) {
    const loaded = new Set(periods.filter(Boolean));
    const years = new Set([...loaded].map(period => period.slice(0, 4)));
    years.add(String(new Date().getFullYear()));
    if (/^\d{4}$/.test(selectedYear)) years.add(selectedYear);
    const section = document.createElement('div');
    section.className = 'analysis-periods';
    const label = document.createElement('strong');
    label.textContent = 'Периоды';
    section.append(label);
    const button = (title, year, month) => {
      const el = document.createElement('button');
      el.type = 'button';
      const selected = year === selectedYear && month === selectedMonth;
      el.className = selected ? 'btn btn-primary' : 'btn';
      el.setAttribute('aria-pressed', String(selected));
      el.textContent = title;
      el.onclick = () => onSelect(year, month);
      return el;
    };
    section.append(button('Все периоды', 'ALL', 'ALL'));
    const sortedYears = [...years].sort().reverse();
    for (const year of sortedYears) {
      const folder = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = year;
      const months = document.createElement('div');
      months.className = 'row-actions';
      months.append(button('Весь год', year, 'ALL'));
      for (let index = 1; index <= 12; index++) {
        const month = String(index).padStart(2, '0');
        const period = year + '-' + month;
        const monthButton = button(monthName(period), year, month);
        if (!loaded.has(period)) monthButton.textContent += ' · нет данных';
        months.append(monthButton);
      }
      folder.append(summary, months);
      section.append(folder);
    }
    return section;
  };

  function marketVariantKey(value, field) {
    const normalized = window.normStr(value).toLocaleLowerCase('ru').replace(/ё/g, 'е')
      .replace(/[–—]/g, '-').replace(/\s+/g, ' ');
    return field === 'size' && /^[хмлxsml0-9 -]+$/.test(normalized)
      ? normalized.replace(/[хмл]/g, letter => ({х:'x', м:'m', л:'l'})[letter]) : normalized;
  }
  window.marketVariantKey = marketVariantKey;
  window.canonicalMarketVariant = (value,field,aliases = window.db.erp?.variantMerges?.[field]) => {
    if (value == null || value==='') return value;
    const label = field==='color' ? window.normalizeSkosColor : value=>value;
    if (!aliases) return label(value);
    let key = marketVariantKey(value,field);
    const seen = new Set();
    while (key) {
      if (!Object.hasOwn(aliases,key)) key = marketVariantKey(label(value),field);
      if (!Object.hasOwn(aliases,key) || seen.has(key)) break;
      seen.add(key);
      value = aliases[key];
      key = marketVariantKey(value,field);
    }
    return label(value);
  };
  const normalizeMarketVariant = (value,field) => marketVariantKey(window.canonicalMarketVariant(value,field),field);

  const marketVariantValue = value => {
    const text = window.normStr(value);
    return /^(?:[-—–]|0|базовый|не указан|нет размера)$/i.test(text) ? '' : text;
  };
  window.normalizeMarketVariant = normalizeMarketVariant;
  window.marketVariantValue = marketVariantValue;

  const sizeCollator = new Intl.Collator('ru',{numeric:true,sensitivity:'base'});
  function apparelSize(value) {
    const text = String(value ?? '').trim().toUpperCase();
    if (!text || /^(?:[-—–]|0|БАЗОВЫЙ|НЕ УКАЗАН|НЕТ РАЗМЕРА)$/.test(text)) return [3,0];
    if (/^\d+(?:[.,]\d+)?(?:\s*[-–/]\s*\d+)?$/.test(text)) return [0,Number.parseFloat(text.replace(',','.'))];
    const size = text.replace(/[ХСМЛ]/g, letter=>({Х:'X',С:'S',М:'M',Л:'L'})[letter])
      .match(/^(?:(X+|[1-9]\d*X)?([SL])|(M))$/);
    if (!size) return [2,0];
    if (size[3]) return [1,0];
    const prefix = size[1] || '';
    const extra = /^\d/.test(prefix) ? Number.parseInt(prefix,10) : prefix.length;
    return [1,(size[2]==='S' ? -1 : 1)*(extra+1)];
  }
  window.compareSkosSizes = (left,right) => {
    const a = apparelSize(left), b = apparelSize(right);
    return a[0]-b[0] || a[1]-b[1] || sizeCollator.compare(left ?? '',right ?? '');
  };

  window.resolveMarketplaceMeta = function (idx, bc, sellerSku, name, reportedSize = '', marketplace = '',
    period = idx.period, assignedFolder = '') {
    const sku = window.normStr(sellerSku);
    const barcode = window.normStr(bc);
    const cleanBarcode = window.normKey(barcode).replace(/^0+/, '').replace(/^ozn/, '');
    const exactBarcode = idx.byExact.get(barcode) || idx.byClean.get(cleanBarcode) || idx.byExact.get(sku);

    const knownFolders = idx.byYmModel;
    const knownArticle = key => knownFolders.get(ymSkuKey(key))?.first?.art ||
      idx.byReportFolder?.get(ymSkuKey(key));
    const linkedArticle = key => idx.articleLinks?.get(window.marketplaceArticleKey(key));
    const direct = knownArticle(sku);
    const spaced = sku.match(/^(\S+)\s+(.+)$/);
    const parts = direct ? null : sku.match(/^(SKOS-[A-ZА-Я0-9]+)(?:\s+|_)(.+)$/i) ||
      (spaced && linkedArticle(spaced[1]) ? spaced : null);
    const glued = !direct && !parts ? sku.match(/^(SKOS-[A-Z0-9]+)(?=[а-яё])/iu)?.[1] : '';
    const prefix = glued && (knownArticle(glued) || linkedArticle(glued)) ? glued : '';
    const inputModel = direct || parts?.[1] || prefix || sku;
    const explicitFolder = idx.marketLinks?.[marketProductKey(marketplace,barcode,sku,name)];
    const oldYmFolder = marketplace === 'YM' && Object.hasOwn(idx.ymLinks || {},ymSkuKey(sku)) ? idx.ymLinks[ymSkuKey(sku)]?.article : '';
    const nameMatches = idx.byName?.get(window.normStr(name).toLocaleLowerCase('ru'));
    const nameFolder = nameMatches?.size === 1 ? nameMatches.values().next().value : '';
    const savedFolder = assignedFolder || (!direct && (linkedArticle(sku) || linkedArticle(inputModel))) || explicitFolder || oldYmFolder;
    const model = savedFolder || knownArticle(inputModel) || (!sku ? nameFolder : '') || inputModel;
    const suffix = parts?.[2] || (prefix ? sku.slice(prefix.length) : '');
    const sizeMatch = suffix.match(/(XXXL|XXL|XXS|XL|XS|[2-5]XL|[SMLХМ]|\d{2}(?:[-–]\d{2})?)$/i);
    const size = marketVariantValue(reportedSize) || sizeMatch?.[1] || '';
    const rawColor = sizeMatch ? suffix.slice(0, sizeMatch.index).trim() : suffix;
    const color = rawColor.replace(/\s+(?:брюки|джинсы|костюм|футболка|шорты|толстовка|худи)$/i, '')
      .replace(/^ч[её]рные$/i, 'чёрный').replace(/^серые$/i, 'серый').replace(/^белые$/i, 'белый')
      .replace(/^синие$/i, 'синий').replace(/^бежевые$/i, 'бежевый');
    const candidates = idx.byYmVariant.get(ymSkuKey(sku)) ||
      ((parts || prefix) && color && size ? idx.byYmVariant.get(ymSkuKey(model + color + size)) : null);
    const candidate = exactBarcode || (candidates?.count === 1 ? candidates.first : null);
    const variant = !savedFolder || ymSkuKey(candidate?.art) === ymSkuKey(savedFolder) ? candidate : null;
    const modelCandidates = idx.byYmModel.get(ymSkuKey(variant?.art || model));
    const knownModel = modelCandidates?.first;
    const commonCost = group => group?.costs.size === 1 ? group.costs.values().next().value : 0;
    const rawArt = variant?.art || knownModel?.art || model || 'Без распределения по товарам';
    const art = window.canonicalDirectoryModel(rawArt);
    const variantColor = variant?.col && !['—', 'Базовый'].includes(variant.col) ? variant.col : '';
    const originalRub = window.directoryModelRubCost?.(rawArt,period);
    const originalUsd = window.directoryModelCost?.(rawArt,period);
    const useCanonicalPrice = art!==rawArt && !(originalRub>0 || originalUsd>0);
    const rub = useCanonicalPrice ? window.directoryModelRubCost?.(art,period) ?? originalRub : originalRub;
    const modelCost = useCanonicalPrice ? window.directoryModelCost?.(art,period) ?? originalUsd : originalUsd;
    return {
      bc: variant?.bc || sku || 'Без ШК',
      art,
      knownFolder: Boolean(variant || knownModel || art!==rawArt || Object.hasOwn(idx.reportFolders || {},art) || linkedArticle(sku) || linkedArticle(inputModel)),
      modelTitle: idx.fNames[art] || variant?.name || knownModel?.name || (Object.hasOwn(idx.reportFolders || {},art) ? idx.reportFolders[art] : '') || name || art,
      rub:rub>0 ? Number(rub) : undefined,
      usd:modelCost>0 ? Number(modelCost) : (variant ? window.num(variant.usd) || commonCost(modelCandidates)
        : commonCost(!savedFolder && candidates?.costs.size ? candidates : modelCandidates)),
      col: window.canonicalMarketVariant(color ? color[0].toUpperCase() + color.slice(1) : variantColor || '—','color'),
      siz: window.canonicalMarketVariant(size ? size.replace('–', '-') : marketVariantValue(variant?.siz) || '—','size')
    };
  };

  window.resolveImportedMarketplaceItem = (index, row, marketplace = row.mp) =>
    window.resolveMarketplaceMeta(index,row.bc,row.art,row.name,row.size,marketplace,window.reportPeriod(row),row.folderArt);

  let liveAbcSelection;
  window.renderAbcTab = window.renderAbc = function () {
    const sec = document.getElementById('tab-abc');
    if (!sec || !window.db) return;
    if (!document.getElementById('skos-abc-filters')) {
      const currentYear = window.today().slice(0, 4);
      const yearOptions = Array.from({length:Math.max(25, Number(currentYear) - 2025)}, (_, index) => 2026 + index)
        .map(year => `<option value="${year}" ${String(year) === currentYear ? 'selected' : ''}>${year}</option>`).join('');
      document.getElementById('abc-year-filter').innerHTML = `<select id="abc-f-yr" class="select" aria-label="Год анализа" onchange="renderAbcTab()"><option value="ALL">Все годы</option>${yearOptions}</select>`;
      const filters = document.createElement('div');
      filters.id = 'skos-abc-filters';
      filters.innerHTML = `<div class="form-grid abc-period-filters">
        <label>Месяц<select id="abc-f-mo" class="select" onchange="renderAbcTab()"><option value="ALL">Все месяцы</option>${['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'].map((month, index) => `<option value="${String(index + 1).padStart(2, '0')}">${month}</option>`).join('')}</select></label>
        <label>Юрлицо<select id="abc-f-org" class="select" onchange="renderAbcTab()"></select></label>
        <label>Маркетплейс<select id="abc-f-mp" class="select" onchange="renderAbcTab()"><option value="ALL">Все МП</option><option value="WB">Wildberries</option><option value="OZON">Ozon</option><option value="YM">Яндекс Маркет</option></select></label>
        <label>Артикул / Папка<select id="abc-f-art" class="select" onchange="renderAbcTab()"></select></label>
        <label>Цвет<select id="abc-f-col" class="select" onchange="renderAbcTab()"></select></label>
        <label>Размер<select id="abc-f-siz" class="select" onchange="renderAbcTab()"></select></label>
      </div><div id="skos-abc-summary"></div>`;
      document.getElementById('abc-heading').after(filters);
    }
    const select = id => document.getElementById('abc-f-' + id);
    const controls = ['yr','mo','org','mp','art','col','siz'].map(select);
    bindViewFilters(controls.slice(0, 2));
    const demo = window.marketplaceAbcDemo?.();
    const startDemo = Boolean(demo && !liveAbcSelection);
    if (startDemo) {
      liveAbcSelection = controls.map(field=>field.value || window.loadViewFilter(field.id,'ALL'));
      controls.forEach((field,index)=>{field.value = index===0 ? '2026' : 'ALL';});
    } else if (!demo && liveAbcSelection) {
      controls.forEach((field,index)=>{field.value = liveAbcSelection[index];});
      liveAbcSelection = null;
    }
    const year = select('yr').value, month = select('mo').value;
    const selectorPeriod = year + '-' + month;
    const setFilter = (id, label, rows) => {
      const field = select(id);
      field.innerHTML = `<option value="ALL">${label}</option>` + window.getDictOptions(rows,field.value || 'ALL');
    };
    const directoryOrgs = window.directoryRows('orgs',selectorPeriod);
    const orgOptions = new Map([...(window.db.orgs || []),...directoryOrgs].filter(row=>row?.name)
      .map(row=>[row.name,{...row,arch:false}]));
    setFilter('org','Все юрлица',[...orgOptions.values()]);
    setFilter('siz','Все размеры',window.directoryRows('dictSizes',selectorPeriod));
    setFilter('art','Все артикулы',window.directoryModels(selectorPeriod)
      .map(row=>({...row,name:row.art,dirLabel:window.directoryModelCaption(row)})));
    const colorFilter = select('col');
    bindViewFilters(controls.slice(2).filter(field=>field!==colorFilter));
    if (startDemo) controls.slice(2).forEach(field=>{field.value='ALL';});
    const [org,market,article,,size] = controls.slice(2).map(field=>field.value);
    const items = demo?.items || window.db.itemSales || [];
    const skuIndex = window.buildSkuIndex();
    const catalogueCost = window.createSummaryCatalogCostReader();
    const marketIdentity = window.skosSummaryMarketplace;
    const owners = new Map();
    const modelLookup = window.directoryModelLookup();
    const assortment = new Map(), months = new Set();
    const reports = new Map((window.db.reports || []).map(report=>[String(report.id),report]));
    const ownerAt = (value,period,market)=>{
      if (!owners.has(period)) owners.set(period,marketIdentity.legalEntities([
        ...(window.db.orgs || []),...window.directoryRows('orgs',period)
      ]));
      return owners.get(period)(value,market);
    };
    const abcColor = value=>window.skosAbcColor(window.canonicalMarketVariant(value,'color'));
    const color = startDemo ? 'ALL' : colorFilter.value || window.loadViewFilter(colorFilter.id,'ALL');
    const selectedColor = color === 'ALL' ? null : abcColor(color);
    const colorOptions = new Map();
    for (const row of window.directoryRows('dictColors',selectorPeriod)) {
      if (row.arch) continue;
      const {key,label} = abcColor(row.name);
      colorOptions.set(key,label);
    }
    const selectedSize = normalizeMarketVariant(size,'size');
    let sold = 0, returns = 0, revenue = 0, cogs = 0, profit = 0;
    for (const sourceItem of items) {
      const reportId = reportItemId(sourceItem);
      const report = reportId==null ? null : reports.get(String(reportId));
      if (reportId!=null && !report) continue;
      const period = report ? window.reportPeriod(report) || window.reportPeriod(sourceItem) : window.reportPeriod(sourceItem);
      if (!period || period < '2026-01' || year !== 'ALL' && !period.startsWith(year + '-')) continue;
      const marketplace = marketIdentity.recordMarketplace(report) || marketIdentity.recordMarketplace(sourceItem);
      const owner = ownerAt(report?.org || sourceItem.org,period,marketplace);
      if ((org!=='ALL' && owner!==ownerAt(org,period,marketplace)) || (market!=='ALL' && marketplace!==market)) continue;
      const item = {...sourceItem,org:owner,mp:marketplace,per:period,source:sourceItem.source || report?.source,
        marketplaceShop:report?.marketplaceShop || sourceItem.marketplaceShop,
        art:summaryCostText(sourceItem.art,sourceItem.article,sourceItem.sellerSku,sourceItem.offerId,sourceItem.offer_id,sourceItem.sku),
        bc:summaryCostText(sourceItem.bc,sourceItem.barcode,sourceItem.bar_code),
        name:summaryCostText(sourceItem.name,sourceItem.productName,sourceItem.itemName,sourceItem.modelName,sourceItem.title)};
      const isSelectedMonth = month === 'ALL' || period.slice(5) === month;
      const sq = window.num(item.sQty), rq = window.num(item.rQty);
      const unlinked = item.omitFromProducts || !(item.art || item.bc || item.name);
      if (sq > 0 && !unlinked) months.add(period);
      if (!isSelectedMonth && (unlinked || sq <= 0)) continue;

      const marketItem = item.source === 'marketplace-csv' || (item.mp === 'YM' && item.source !== 'sheets-2026');
      const meta = item.omitFromProducts ? {art:'',modelTitle:'',bc:'',col:'—',siz:'—',usd:0}
        : marketItem ? window.resolveImportedMarketplaceItem(skuIndex,item)
        : window.resolveMetaFast(skuIndex,item.bc,item.art,item.name,period);
      const variant = window.salesVariant(item,meta);
      const {label:col,key:colorKey} = window.skosAbcColor(variant.color);
      const siz = variant.size || '—', sizeKey = normalizeMarketVariant(siz,'size');
      if (article !== 'ALL' && meta.art !== article || size !== 'ALL' && sizeKey !== selectedSize) continue;
      if (isSelectedMonth && !unlinked && (sq || rq || item.rev || item.fee || item.cogs)) colorOptions.set(colorKey,col);
      if (selectedColor && colorKey !== selectedColor.key) continue;

      let rev = 0, fee = 0, cog = 0, margin = 0, missingCost = false;
      if (isSelectedMonth) {
        rev = window.num(item.rev);
        fee = window.num(item.fee);
        const sourceCost = executiveAmount(item.cogs), legacyCost = executiveAmount(item.cost);
        const writtenCost = sourceCost || legacyCost || (sourceCost ?? legacyCost);
        const booked = writtenCost && writtenCost/100;
        const knownZero = writtenCost===0 && (item.hasCost || item.source==='sheets-2026' || item.lotCosts?.length);
        const unitCost = !booked && !knownZero && (sq || rq) ? catalogueCost(item,period,marketplace) : null;
        cog = booked || (unitCost!=null ? unitCost*(sq-rq) : 0);
        missingCost = Boolean((sq || rq) && !booked && !knownZero && unitCost==null);
        margin = rev-fee-cog;
        sold += sq; returns += rq; revenue += rev; cogs += cog; profit += margin;
      }
      if (unlinked || !(sq || rq || rev || fee || cog)) continue;

      const model = modelLookup(meta.art,month==='ALL' ? undefined : selectorPeriod) || modelLookup(meta.art,period);
      const modelArticle = model?.articleCode || meta.art;
      const catalogBarcode = skuIndex.byExact.has(meta.bc) ? meta.bc : '';
      const sourceBarcode = window.normStr(item.mp==='WB' ? item.bc : '');
      const sourceCode = window.normStr(item.art || item.bc);
      const sku = catalogBarcode || sourceBarcode || sourceCode || [meta.art,col,siz].join(' · ');
      const skuKey = catalogBarcode ? ['catalogue',sku] : sourceBarcode ? ['WB',sourceBarcode] :
        [item.org,item.mp,sku.toLocaleLowerCase('ru')];
      const key = JSON.stringify([meta.art,colorKey,sizeKey,skuKey]);
      if (!assortment.has(key)) assortment.set(key,{
        model:meta.art,title:model?.dirLabel || meta.modelTitle,article:modelArticle,sku,color:col,size:siz,colorKey,sizeKey,
        rev:0,pr:0,qty:0,returns:0,cost:0,missingCost:false,inPeriod:false,monthlyBuyouts:new Map(),aliases:new Set()
      });
      const row = assortment.get(key);
      if (sq>0) {
        row.monthlyBuyouts.set(period,(row.monthlyBuyouts.get(period) || 0) + sq);
      }
      if (!isSelectedMonth) continue;
      row.inPeriod = true;
      row.rev += rev; row.pr += margin; row.qty += sq-rq; row.returns += rq; row.cost += cog;
      row.missingCost ||= missingCost;
      for (const alias of [item.art,item.name,item.bc,item.color,item.col,meta.art,meta.bc,col,siz]) if (alias) row.aliases.add(alias);
    }
    if (selectedColor && !colorOptions.has(selectedColor.key)) colorOptions.set(selectedColor.key,selectedColor.label);
    colorFilter.replaceChildren(new Option('Все цвета','ALL'),...[...colorOptions].sort((a,b)=>a[1].localeCompare(b[1],'ru'))
      .map(([key,label])=>new Option(label,key)));
    bindViewFilters([colorFilter]);
    colorFilter.value = selectedColor?.key || 'ALL';

    const periodLabel = [year==='ALL' ? '' : year, month==='ALL' ? '' : select('mo').selectedOptions[0].textContent]
      .filter(Boolean).join(' · ');
    window.renderAbcAssortment(sec,[...assortment.values()],[...months].sort(),periodLabel,Boolean(demo));
    document.getElementById('skos-abc-demo').hidden = !demo;
    document.getElementById('skos-abc-summary').innerHTML =
      `<div class="abc-totals">Выкуплено <b>${sold.toLocaleString('ru-RU')} шт.</b> · Возвраты <b class="text-red">${returns.toLocaleString('ru-RU')} шт.</b>
        · Выручка <b>${window.fmtR(revenue)}</b> · Себестоимость <b>${window.fmtR(cogs)}</b>
        · Маржинальная прибыль <b class="${profit >= 0 ? 'text-green' : 'text-red'}">${window.fmtR(profit)}</b></div>`;
  };
  /* === Часть 8А: Потоковый ускоритель отчётов WB / Ozon / Яндекс Маркет === */
  const manualCosts = report=>report.source==='manual' || window.isManualMarketplaceReport?.(report);
  window.recalculateMarketplaceModelCost = (article, since = '', index = window.buildSkuIndex(), only = '') => {
    const openReports = new Map((window.db.reports || []).filter(report => {
      const month = window.reportPeriod(report);
      return month && month >= since && (!only || month===only) && !window.db.locked?.[month] &&
        report.source !== 'sheets-2026' && !manualCosts(report);
    }).map(report=>[String(report.id),report]));
    const recalculated = new Set();
    for (const row of window.db.itemSales || []) {
      if (!['marketplace-csv','marketplace-api'].includes(row.source)) continue;
      const id = String(reportItemId(row) || ''), report = openReports.get(id);
      if (!report) continue;
      recalculated.add(id);
      if (row.omitFromProducts || row.missingQuantity || !row.sQty && !row.rQty) continue;
      const month = window.reportPeriod(report);
      const meta = window.resolveImportedMarketplaceItem(index,{...row,per:month},report.mp);
      const modelUnit = meta.rub ?? meta.usd * window.getAccountingRate(month);
      if ((article && meta.art !== article) || !Number.isFinite(modelUnit) || modelUnit<=0) continue;
      if (window.repriceProductionLotRow?.(row,report,modelUnit)) continue;
      const cost = (window.num(row.sQty) - window.num(row.rQty)) * modelUnit;
      report.cogs = window.num(report.cogs) + (cost - window.num(row.cogs));
      row.cogs = cost;
      row.hasCost = true;
    }
    return recalculated;
  };

  window.recalcReportsCogs = function () {
    const skuIdx = window.buildSkuIndex();
    const imported = window.recalculateMarketplaceModelCost('', '', skuIdx);
    const reports = window.db.reports || [];
    const scope = row=>JSON.stringify([window.reportPeriod(row),row.org,row.mp]);
    const uniqueScopes = new Map(), linkedItems = new Map(), legacyItems = new Map();
    for (const report of reports) {
      const key = scope(report);
      uniqueScopes.set(key,!uniqueScopes.has(key));
    }
    for (const item of window.db.itemSales || []) {
      const id = String(reportItemId(item) ?? '');
      const index = id ? linkedItems : legacyItems, key = id || scope(item);
      if (!index.has(key)) index.set(key,[]);
      index.get(key).push(item);
    }
    for (const report of reports) {
      const period = window.reportPeriod(report), id = String(report.id), key = scope(report);
      if (imported.has(id) || ['sheets-2026','marketplace-api'].includes(report.source) ||
          window.db.locked?.[period] || manualCosts(report)) continue;
      const items = (linkedItems.get(id) ?? (uniqueScopes.get(key) ? legacyItems.get(key) : [])) || [];
      const products = items.filter(item=>!item.omitFromProducts);
      if (!products.length || products.some(item=>item.missingQuantity || item.lotCosts?.length)) continue;
      const rate = window.getAccountingRate(period);
      const costs = products.map(item=>{
        const metadata = window.resolveMetaFast(skuIdx,item.bc,item.art,item.name,period);
        const unit = metadata.rub ?? metadata.usd * rate;
        const units = window.num(item.sQty) - window.num(item.rQty);
        return !units ? 0 : Number.isFinite(unit) && unit>0 ? units*unit : null;
      });
      if (costs.every(Number.isFinite)) report.cogs = Math.max(0,costs.reduce((sum,cost)=>sum+cost,0));
    }
  };

  function splitCsvLine(line, sep) {
    const out = []; let cur = '', inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line.charAt(i);
      if (ch === '"') { if (inQ && line.charAt(i + 1) === '"') { cur += '"'; i++; } else inQ = !inQ; }
      else if (ch === sep && !inQ) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    out.push(cur.trim()); return out;
  }

  function splitCsvRecords(text) {
    const records = [];
    let record = '', quoted = false;
    for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
      record += (record ? '\n' : '') + line;
      if ((line.match(/"/g) || []).length % 2) quoted = !quoted;
      if (!quoted) {
        records.push(record);
        record = '';
      }
    }
    if (quoted) throw new Error('В CSV не закрыты кавычки.');
    return records;
  }

  function planMarketplaceSheetDetails(text, data) {
    const labels = {
      mp: 'Маркетплейс', org: 'Аккаунт', start: 'Дата начала отчета', end: 'Дата окончания отчета', month: 'Месяц',
      rev: 'Выручка в ценах до СПП (для ОПиУ)', compensation: 'Компенсации и доплаты',
      ret: 'Сумма возвратов в ценах до СПП', log: 'Логистика маркетплейса',
      storage: 'Хранение (размещение)', penalties: 'Штрафы маркетплейсов', advertising: 'Продвижение на маркетплейсе',
      commission: 'Комиссия МП факт', otherExpenses: 'Прочие расходы', expectedPayout: 'Ожидаем к оплате'
    };
    const records = splitCsvRecords(text);
    const fields = Object.keys(labels);
    let header = -1, delimiter, indices;
    for (const [index, line] of records.slice(0, 8).entries()) {
      for (const sep of [',', ';', '\t']) {
        const cells = splitCsvLine(line, sep);
        const positions = Object.fromEntries(fields.map(field => [field, cells.indexOf(labels[field])]));
        if (fields.every(field => ['commission', 'otherExpenses', 'expectedPayout'].includes(field) || positions[field] >= 0)) {
          header = index;
          delimiter = sep;
          indices = positions;
          break;
        }
      }
      if (header >= 0) break;
    }
    if (header < 0) throw new Error('Загрузите CSV листа «Отчеты маркетплейсов» с заголовками столбцов.');

    const norm = value => String(value || '').normalize('NFKC').toLowerCase()
      .replace(/ё/g, 'е').replace(/[«»".]/g, '').trim().replace(/\s+/g, ' ');
    const aliases = new Map([
      ['ип каримов а', 'ип каримов артем'], ['ип джуманиязова м', 'ип джуманиязова мавлюда'],
      ['ип джуманиязова э', 'ип джуманиязова эльмира'], ['ип тыррыков к', 'ип тыррыков курбан'],
      ['ип триков курбан', 'ип тыррыков курбан'], ['ип керимов с', 'ип керимов сахет']
    ]);
    const key = (org, mp, period) => JSON.stringify([aliases.get(norm(org)) || norm(org), mp, period]);
    const markets = new Map([['wildberries', 'WB'], ['ozon', 'OZON'], ['яндекс маркет', 'YM']]);
    const rawNumber = value => {
      const normalized = String(value || '').replace(/\s/g, '').replace(',', '.');
      return /^[+-]?\d+(?:\.\d+)?$/.test(normalized) ? Number(normalized) : null;
    };
    const source = new Map();
    const seen = new Set();
    for (const record of records.slice(header + 1)) {
      const row = splitCsvLine(record, delimiter);
      const read = field => row[indices[field]] || '';
      const mp = markets.get(norm(read('mp')));
      const org = read('org');
      const month = Number(read('month'));
      const dates = ['start', 'end'].map(field => window.ddsDateKey(read(field)));
      if (!mp || !org || !Number.isInteger(month) || month < 1 || month > 12 ||
          !dates.some(date => date.startsWith('2026-'))) continue;
      const period = '2026-' + String(month).padStart(2, '0');
      const signature = JSON.stringify(row);
      if (seen.has(signature)) continue;
      seen.add(signature);
      const groupKey = key(org, mp, period);
      if (!source.has(groupKey)) source.set(groupKey, {rev: 0, ret: 0, log: 0, rows: 0, detail: new Map(), invalid: new Set()});
      const group = source.get(groupKey);
      const values = Object.fromEntries(['rev', 'compensation', 'ret', 'log', ...marketplaceDetailFields].map(field => {
        const raw = read(field);
        const value = rawNumber(raw);
        if (raw && !Number.isFinite(value)) group.invalid.add(field);
        return [field, Number.isFinite(value) ? value : null];
      }));
      for (const field of marketplaceDetailFields) {
        if (values[field] != null) group.detail.set(field, (group.detail.get(field) || 0) + values[field]);
      }
      group.rev += (values.rev || 0) + (values.compensation || 0);
      group.ret += Math.abs(values.ret || 0);
      group.log += values.log || 0;
      group.rows++;
    }
    if (!source.size) throw new Error('В CSV не найдено строк отчётов за 2026 год.');

    const existing = new Map();
    for (const report of data.reports || []) {
      const groupKey = key(report.org, report.mp, window.reportPeriod(report));
      if (!existing.has(groupKey)) existing.set(groupKey, []);
      existing.get(groupKey).push(report);
    }
    const totals = ['rev', 'ret', 'log'];
    const updates = new Map();
    let unmatched = 0, locked = 0, correctedZeros = 0;
    for (const [groupKey, group] of source) {
      const tolerance = 0.02 + group.rows * 0.011;
      const matches = (existing.get(groupKey) || []).filter(report =>
        totals.every(field => Math.abs(window.num(report[field]) - group[field]) <= tolerance));
      if (matches.length !== 1 || [...totals, 'compensation'].some(field => group.invalid.has(field))) {
        unmatched++;
        continue;
      }
      const report = matches[0];
      if (data.locked?.[window.reportPeriod(report)]) {
        locked++;
        continue;
      }
      const detail = {};
      for (const [field, value] of group.detail) {
        if (group.invalid.has(field)) continue;
        const amount = Math.round(value * 100) / 100;
        const correctZero = ['storage', 'penalties'].includes(field) && report[field] === 0 && amount !== 0;
        if (correctZero) correctedZeros++;
        if (report[field] == null || correctZero) detail[field] = amount;
      }
      if (Object.keys(detail).length) updates.set(report, {...report, ...detail});
    }
    return {updates, unmatched, locked, correctedZeros};
  }

  window.importMarketplaceSheetDetails = async event => {
    const input = event.target;
    const file = input.files[0];
    input.value = '';
    if (!file || window.__skosReadOnly) return;
    const status = document.getElementById('market-sheet-details-status');
    const button = document.getElementById('market-sheet-details-button');
    button.disabled = true;
    try {
      const text = await file.text();
      if (window.__skosReadOnly) return;
      const {updates, unmatched, locked, correctedZeros} = planMarketplaceSheetDetails(text, window.db);
      const skipped = [
        unmatched && ('Без совпадения с отчётом SKOS: ' + unmatched + '.'),
        locked && ('Закрытые периоды: ' + locked + '.')
      ].filter(Boolean).join(' ');
      status.textContent = updates.size ? '' : 'Нет сумм для обновления. ' + skipped;
      const corrections = correctedZeros ? ' Нулевых сумм хранения и штрафов к исправлению: ' + correctedZeros + '.' : '';
      if (!updates.size || !confirm('Дополнить данные в совпавших отчётах (' +
        updates.size + ')?' + corrections + '\n' + skipped)) return;
      const reports = window.db.reports.map(report => updates.get(report) || report);
      localStorage.setItem(window._CFG.KEY, JSON.stringify({...window.db, reports}));
      window.db.reports = reports;
      status.textContent = 'Детализация добавлена в черновик. Отчётов: ' + updates.size + '. ' + skipped;
      window.render();
    } catch (error) {
      status.textContent = error.name === 'QuotaExceededError' ? 'В браузере не хватило места. Детализация не сохранена.' : error.message;
    } finally {
      button.disabled = false;
    }
  };

  let mpBatch = null;
  let pendingReportDocuments = null;
  let readingMpFiles = false;
  window.hasMarketplaceDraft = () => Boolean(readingMpFiles || mpBatch?.files.length || mpBatch?.replacement || pendingReportDocuments?.files.length);
  async function streamParseMpFile(file, rate, skuIdx) {
    const buf = await file.arrayBuffer();
    let txt = new TextDecoder('utf-8').decode(buf);
    if (txt.includes('\uFFFD')) txt = new TextDecoder('windows-1251').decode(buf);
    const lines = txt.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim().length > 0);
    if (lines.length < 2) return null;

    const sample = lines.slice(0, 25).join('\n').toLowerCase();
    let det = document.getElementById('up-mp')?.value || 'WB', hIdx = 0;
    if (sample.includes('обоснование для оплаты') || sample.includes('вайлдберриз реализовал')) { det = 'WB'; hIdx = lines.findIndex(l => l.toLowerCase().includes('обоснование для оплаты')); }
    else if (sample.includes('группа услуг') && sample.includes('тип начисления')) { det = 'OZON'; hIdx = lines.findIndex(l => l.toLowerCase().includes('группа услуг')); }
    else if (sample.includes('ваш sku') && sample.includes('доставка покупателю')) { det = 'YM_ORDERS'; hIdx = lines.findIndex(l => l.toLowerCase().includes('ваш sku')); }
    else if (sample.includes('все услуги маркета за заказы') || sample.includes('id бизнес-аккаунта')) { det = 'YM_SERVICES'; hIdx = lines.findIndex(l => l.toLowerCase().includes('статус заказа')); }
    else { const foundIdx = lines.slice(0, 30).findIndex(l => l.toLowerCase().match(/баркод|штрих|sku|артикул|реализовал|доставлено|выручка|сумма/)); if (foundIdx >= 0) hIdx = foundIdx; }
    if (hIdx < 0) hIdx = 0;

    const hLine = lines[hIdx];
    const sep = hLine.includes('\t') ? '\t' : ((hLine.split(';').length >= hLine.split(',').length) ? ';' : ',');
    const hdr = splitCsvLine(hLine, sep);
    const col = rxs => { for (const rx of rxs) { const i = hdr.findIndex(h => rx.test(h.toLowerCase())); if (i >= 0) return i; } return -1; };

    let grossRev = 0, ret = 0, com = 0, log = 0, ads = 0, cogs = 0, sQty = 0, rQty = 0;
    const items = [];
    const addCost = (bc, art, name, q, isRet) => {
      const m = window.resolveMetaFast(skuIdx, bc, art, name);
      if (m.usd > 0) { const rub = (m.rub ?? m.usd * rate) * q; if (isRet) cogs -= rub; else cogs += rub; }
    };

    const iArt = col([/^артикул поставщика$/i, /^артикул$/i, /артикул/i]), iSiz = col([/^размер$/i]), iBc = col([/^баркод$/i, /^sku$/i, /^ваш sku$/i, /штрих|баркод|sku/i]);
    const iDoc = col([/^тип документа$/i]), iOb = col([/^обоснование для оплаты$/i]), iGrp = col([/^группа услуг$/i]), iTyp = col([/^тип начисления$/i, /^статус/i]);
    const iQty = col([/^кол-во$/i, /^количество/i, /доставлено/i]), iPr = col([/вайлдберриз реализовал товар/i, /^сумма итого/i, /цена продажи|выручка|сумма платежа/i]);
    const iPay = col([/к перечислению продавцу/i]), iLog = col([/услуги по доставке/i, /доставка покупателю/i, /логистик/i]), iCom = col([/^хранение$/i, /вознагражден|комисси|все услуги/i]), iAds = col([/штраф|удержан|буст|продвиж|реклам/i]);

    const total = lines.length, chunk = 2500;
    for (let start = hIdx + 1; start < total; start += chunk) {
      const end = Math.min(total, start + chunk);
      for (let r = start; r < end; r++) {
        const rw = splitCsvLine(lines[r], sep);
        if (rw.length < 3) continue;
        const bc = iBc >= 0 ? (rw[iBc] || '') : '', art = iArt >= 0 ? (rw[iArt] || '') : bc, siz = iSiz >= 0 ? (rw[iSiz] || '') : '';
        const artF = (art + (siz && siz !== '0' ? siz : '')).trim(), q = iQty >= 0 ? (Math.abs(window.num(rw[iQty])) || 1) : 1;

        if (det === 'WB') {
          const doc = (rw[iDoc] || '').toLowerCase(), ob = (rw[iOb] || '').toLowerCase();
          const vPr = window.num(rw[iPr]), vPay = window.num(rw[iPay]), vLog = Math.abs(window.num(rw[iLog])), vAds = Math.abs(window.num(rw[iAds])), vStor = Math.abs(window.num(rw[iCom]));
          log += vLog; ads += vAds; com += vStor;
          if (doc === 'продажа' && ob === 'продажа') { const vc = Math.max(0, vPr - vPay); grossRev += vPr; com += vc; sQty += q; addCost(bc, artF, art, q, false); items.push({ bc: bc || artF, art: artF, sQty: q, rQty: 0, rev: vPr, fee: vc + vLog + vAds }); }
          else if (doc === 'возврат' || ob === 'возврат') { const vc = Math.max(0, vPr - vPay); ret += vPr; com -= vc; rQty += q; addCost(bc, artF, art, q, true); items.push({ bc: bc || artF, art: artF, sQty: 0, rQty: q, rev: -vPr, fee: vLog - vc }); }
        } else if (det === 'OZON') {
          const grp = (rw[iGrp] || '').toLowerCase(), typ = (rw[iTyp] || '').toLowerCase(), tot = window.num(rw[iPr]), bcK = bc ? ('OZN' + bc) : art;
          if (grp === 'продажи' && typ === 'выручка') { grossRev += tot; sQty += q; addCost(bcK, art, art, q, false); items.push({ bc: bcK || art, art, sQty: q, rQty: 0, rev: tot, fee: 0 }); }
          else if (grp === 'возвраты' && typ === 'возврат выручки') { ret += Math.abs(tot); rQty += q; addCost(bcK, art, art, q, true); items.push({ bc: bcK || art, art, sQty: 0, rQty: q, rev: -Math.abs(tot), fee: 0 }); }
          else if (grp.includes('доставк') || grp.includes('агент')) log += (-tot);
          else if (grp.includes('продвиж') || grp.includes('реклам')) ads += (-tot);
          else com += (-tot);
        } else {
          const st = (rw[iTyp] || '').toLowerCase(), vRev = window.num(rw[iPr]), vLog = Math.abs(window.num(rw[iLog])), vCom = Math.abs(window.num(rw[iCom])), vAds = Math.abs(window.num(rw[iAds]));
          const isRet = st.includes('возврат') || vRev < 0;
          if (isRet) { ret += Math.abs(vRev); rQty += q; addCost(bc, art, art, q, true); } else if (vRev !== 0) { grossRev += Math.abs(vRev); sQty += q; addCost(bc, art, art, q, false); }
          log += vLog; ads += vAds; com += Math.max(0, vCom - (det === 'YM_SERVICES' ? (vLog + vAds) : 0));
          if (bc && vRev !== 0) items.push({ bc, art, sQty: isRet ? 0 : q, rQty: isRet ? q : 0, rev: isRet ? -Math.abs(vRev) : Math.abs(vRev), fee: vCom + vLog + vAds });
        }
      }
      window.showToastProgress(`⏳ ${file.name}: ${Math.round((end / total) * 100)}%`);
      await new Promise(res => setTimeout(res, 0));
    }
    return { fileName: file.name, mp: det.startsWith('YM') ? 'YM' : det, rev: Math.max(0, grossRev - ret), ret, com: Math.max(0, com), log: Math.max(0, log), ads: Math.max(0, ads), cogs: Math.max(0, cogs), sQty, rQty, items };
  }
  /* === Часть 8Б: Черновик отчётов, реестр (✏️/✕) и Каталог по 32 папкам === */
  function compactMarketplaceOperationKey(key) {
    const [digest, occurrence] = key.split(':');
    const bytes = digest.slice(0, 24).match(/../g).map(pair => parseInt(pair,16));
    const hash = btoa(String.fromCharCode(...bytes));
    return occurrence === '1' ? hash : hash + ':' + occurrence;
  }

  window.readSkosCsv = (text, delimiter) => splitCsvRecords(text).map(record=>splitCsvLine(record,delimiter));

  function aggregateMarketplaceItems(items) {
    const groups = new Map();
    const totals = ['sQty','rQty','rev','fee','log','com','ads','cogs','marketplacePoints','ymPoints','ymCash'];
    const keepLotDetails = window.marketplaceRowsWithLots();
    for (const {importKey, orderKey, operationDate, operationRef, ...item} of items) {
      if ((item.sQty || item.rQty) && keepLotDetails(item)) {
        if (operationDate) item.operationDate = operationDate;
        if (operationRef) item.operationRef = operationRef;
      }
      const key = JSON.stringify([item.folderArt,item.bc,item.art,item.name,item.color,item.size,
        item.hasCost,item.missingQuantity,item.omitFromProducts,item.variantReviewed,item.operationDate,item.operationRef]);
      const group = groups.get(key);
      if (!group) {
        groups.set(key,item);
        continue;
      }
      for (const field of totals) {
        if (item[field] != null) group[field] = (group[field] || 0) + item[field];
      }
      if (item.returnReasons?.length) {
        const reasons = new Map((group.returnReasons || []).map(fact=>[fact.reason,fact.qty]));
        for (const {reason,qty} of item.returnReasons) reasons.set(reason,(reasons.get(reason) || 0)+qty);
        group.returnReasons = Array.from(reasons,([reason,qty])=>({reason,qty}));
      }
      if (group.returnReasons?.length===1 && group.returnReasons[0].qty===group.rQty) {
        group.returnReason = group.returnReasons[0].reason;
      } else delete group.returnReason;
    }
    return groups.values();
  }

  function reportsForPeriod(org, mp, yr, mo) {
    const period = String(yr) + '-' + String(mo).padStart(2, '0');
    return (window.db.reports || []).filter(report => report.org === org && report.mp === mp &&
      window.reportPeriod(report) === period);
  }

  function ymSummaryForDraft() {
    const reports = reportsForPeriod(mpBatch.org, 'YM', mpBatch.yr, mpBatch.mo);
    const summary = reports.find(report => report.source === 'sheets-2026');
    if (!summary) return {summary:null, blocked:false};
    const alreadyDetailed = (window.db.itemSales || []).some(row => reportItemId(row) === summary.id);
    return {summary, blocked:reports.length !== 1 || alreadyDetailed};
  }

  function sameReportItem(item, report) {
    return String(reportItemId(item) ?? '') === String(report.id);
  }

  function ymReplacementError({report, original, period}) {
    if (window.db.locked?.[period]) return 'Месяц закрыт. Откройте его перед заменой отчёта.';
    if (!window.db.reports.includes(report) || JSON.stringify(report) !== original) {
      return 'Сохранённый отчёт изменился. Начните замену заново из реестра.';
    }
    if ((window.db.itemSales || []).some(item => sameReportItem(item,report) && item.lotCosts?.length)) {
      return 'У отчёта есть привязки к партиям. Перед заменой проверьте их в «Партии продаж» и снимите привязки.';
    }
    return '';
  }

  function startYmReplacement(id) {
    if (window.__skosReadOnly) return;
    if (window.hasMarketplaceDraft()) return alert('Сначала сохраните или очистите текущий черновик.');
    const report = window.db.reports.find(row => String(row.id) === id && row.mp === 'YM');
    if (!report) return;
    const period = window.reportPeriod(report);
    const replacement = {report, original:JSON.stringify(report), period};
    const error = ymReplacementError(replacement);
    if (error) return alert(error);
    const [yr,mo] = period.split('-');
    mpBatch = {org:report.org,shop:report.marketplaceShop || '',yr,mo,files:[],replacement};
    setReportManualImport(true);
    window.renderMpDraft();
    document.getElementById('report-replacement').scrollIntoView({block:'center'});
  }

  function setReportManualImport(open) {
    document.getElementById('report-manual-import').hidden = !open;
    document.getElementById('report-manual-toggle').setAttribute('aria-expanded',String(open));
  }
  document.getElementById('report-manual-toggle').addEventListener('click',event=>{
    if (!window.__skosReadOnly) setReportManualImport(event.currentTarget.getAttribute('aria-expanded')!=='true');
  });

  function clearMarketplaceDraft() {
    if (window.__skosReadOnly) return;
    if (readingMpFiles || mpBatch?.readingReferences || mpBatch?.replacement?.saving || document.querySelector('[data-ym-doc-draft][data-ym-reading]')) {
      return alert('Дождитесь завершения текущей операции.');
    }
    const replacement = mpBatch?.replacement;
    if (replacement && pendingReportDocuments?.period === replacement.period && pendingReportDocuments.org === mpBatch.org) {
      pendingReportDocuments = null;
      document.getElementById('report-pdf-pending').hidden = true;
    }
    document.getElementById('report-import-help').hidden = true;
    mpBatch = null;
    window.renderMpDraft();
    window.showToastProgress(replacement ? 'Замена отменена.' : 'Черновик очищен.',1800);
  }

  const ymReconciliationFields = [
    ['rev','Выручка'], ['ret','Возвраты'], ['log','Логистика'],
    ['com','Комиссия и услуги'], ['ads','Продвижение'], ['cogs','Себестоимость']
  ];

  const ymReplacementFields = [
    ['revenue','Чистая выручка','rev'], ['returns','Возвраты','ret'],
    ['fees','Услуги площадки'], ['expectedPayout','К перечислению','expectedPayout'],
    ['sold','Доставлено, шт.','sQty'], ['returned','Возвращено, шт.','rQty']
  ];

  const ymDocumentFields = [
    ['fees','Услуги по акту или УПД','Итого услуг с НДС из акта или УПД'],
    ['expectedPayout','Подлежит перечислению','Строка из отчёта агента'],
    ['compensation','Компенсации по претензиям','Строка из отчёта агента, если есть']
  ];
  const marketExpenseFields = [['log','Логистика'],['commission','Комиссия'],['ads','Продвижение'],
    ['storage','Хранение'],['penalties','Штрафы']];
  const manualSalesFields = [['revenue','Выручка после возвратов','Итог продаж за месяц до отдельной компенсации'],
    ['returns','Сумма возвратов','Укажите положительную сумму возвратов за тот же месяц']];
  const marketDocumentSources = {
    WB: ['Отчёт о реализации Wildberries', 'Возьмите итог к перечислению из финансового отчёта продавца.'],
    OZON: ['Финансовый отчёт Ozon', 'Возьмите итог начислений за выбранный месяц.']
  };

  function reportDocumentAmounts(report) {
    return report.mp === 'YM' ? (report.ymDocuments || {}) : (report.marketDocumentAmounts || {});
  }

  function documentFields(marketplace) {
    if (marketplace === 'YM') return ymDocumentFields;
    return [['fees','Расходы площадки за месяц','Итог услуг и удержаний без возвратов покупателей'],
      ['expectedPayout','Сумма к перечислению',marketDocumentSources[marketplace][1]],
      ['compensation','Дополнительная компенсация','Введите, если сумма есть в документе и её ещё нет в исходном файле']];
  }

  function readReportAmount(value) {
    const raw = String(value ?? '').replace(/\s/g,'').replace(/₽$/,'').replace(/^−/,'-').replace(',','.');
    if (!raw) return null;
    const amount = Number(raw);
    return /^[+-]?\d+(?:\.\d{1,2})?$/.test(raw) && Number.isSafeInteger(verificationCents(amount)) ? amount : NaN;
  }

  function readDocumentAmounts(marketplace, values) {
    const amounts = {};
    for (const [key,label] of [...documentFields(marketplace),...marketExpenseFields,...manualSalesFields]) {
      const amount = readReportAmount(values[key]);
      if (amount == null) continue;
      if (Number.isNaN(amount)) {
        return {error:`«${label}». Введите сумму в рублях, до двух знаков после запятой.`};
      }
      if (amount < 0 && !['expectedPayout','compensation','revenue'].includes(key)) {
        return {error:`«${label}». Введите сумму от нуля.`};
      }
      amounts[key] = amount;
    }
    const breakdown = marketExpenseFields.filter(([key]) => amounts[key] != null);
    if (breakdown.length && amounts.fees == null) return {error:'Для разбивки введите общий итог расходов.'};
    if (breakdown.reduce((total,[key]) => total + verificationCents(amounts[key]),0) > verificationCents(amounts.fees ?? 0)) {
      return {error:'Сумма по статьям превышает общий итог расходов.'};
    }
    return {amounts};
  }

  function canEditYmDocuments(row) {
    return row.mp === 'YM' && row.reports.length === 1 && (row.missingPayouts?.length || row.periodReview);
  }

  function marketplaceDocumentsForm(marketplace, values) {
    const field = ([key,label,hint]) => `<label>${label}, ₽<input class="input" inputmode="decimal" maxlength="28" data-document-amount="${key}"
      value="${window.esc(String(values[key] ?? ''))}" placeholder="0,00">${hint ? `<small>${hint}</small>` : ''}</label>`;
    const show = fields => fields.some(([key]) => values[key] != null && values[key] !== '');
    const source = marketplace === 'YM' ? `<p class="section-hint">Яндекс Маркет → Финансы → Закрывающие документы. Возьмите документы за этот аккаунт и месяц.</p>` :
      `<p class="section-hint">Добавьте «${marketDocumentSources[marketplace][0]}» за тот же аккаунт и период. Если итог не распознался, введите его ниже. Фактические поступления смотрите в ДДС.</p>`;
    return `${source}<div class="row-actions ym-pdf-actions"><button class="btn" type="button" data-ym-pdf-picker>Загрузить документы (PDF, Word, Excel, ZIP)</button>
      <input type="file" accept=".pdf,.zip,.xlsx,.xls,.docx,.doc" multiple data-ym-pdf-file hidden></div>
      <p role="status" class="section-hint ym-pdf-status" data-ym-pdf-status hidden></p>
      <div class="form-grid ym-doc-grid">${documentFields(marketplace).map(field).join('')}</div>
      <details class="journal-details"${show(marketExpenseFields) ? ' open' : ''}><summary>Разбивка расходов</summary>
        <p class="section-hint">Заполняйте по желанию. SKOS отнесёт остаток к прочим расходам площадки.</p>
        <div class="form-grid ym-doc-grid">${marketExpenseFields.map(field).join('')}</div></details>
      <details class="journal-details"${show(manualSalesFields) ? ' open' : ''}><summary>Исправить итоги продаж и возвратов</summary>
        <p class="section-hint">Суммы по товарам останутся по исходному файлу. Разница попадёт в общий итог по площадке.</p>
        <div class="form-grid ym-doc-grid">${manualSalesFields.map(field).join('')}</div></details>
      <p class="section-hint">Пустое поле оставляет сумму из загрузки или реестра. Если в документе ноль, укажите 0.</p>
      <p role="alert" class="text-red" data-ym-doc-error hidden></p>`;
  }

  function documentFormValues(form) {
    return Object.fromEntries([...form.querySelectorAll('[data-document-amount]')].map(field => [field.dataset.documentAmount,field.value]));
  }

  function marketplaceDraftDetails(files) {
    const partialDetails = [];
    const detail = Object.fromEntries([...marketplaceDetailFields,'marketplacePoints'].map(field => {
      const points = field === 'marketplacePoints';
      const relevant = files.filter(file => file.unitType !== (points ? 'services' : 'items'));
      const known = relevant.filter(file => file[field] != null);
      if (!known.length) return [field,null];
      if (known.length < relevant.length) {
        if (!points && !expenseBreakdownFields.includes(field)) return [field,null];
        partialDetails.push(field);
      }
      return [field,known.reduce((sum,file) => sum + file[field],0)];
    }));
    return {detail,partialDetails};
  }

  function amountCheck(key,label,current,reference,source = 'По документу') {
    const difference = verificationCents(current ?? 0) - verificationCents(reference);
    return !difference && current != null
      ? {key,label,state:'match',note:formatReportAmount(reference)}
      : {key,label,state:'diff',reference,note:current == null ? `${source} ${formatReportAmount(reference)}. Заполните поле.` :
        `В учёт ${formatReportAmount(current)}. ${source} ${formatReportAmount(reference)}. Разница ${formatReportAmount(Math.abs(difference)/100)}.`};
  }

  function ymProofChecks(values,proof,sold,returned) {
    const rows = ymDocumentFields.flatMap(([key,label]) => proof?.amounts?.[key] == null ? [] :
      [amountCheck(key,label,key === 'compensation' ? (values[key] ?? 0) : values[key],proof.amounts[key])]);
    const statistics = proof?.statistics;
    if (statistics?.refunds != null) rows.push({...amountCheck('returns','Сумма возвратов',values.returns,statistics.refunds,'По своду Маркета'),referenceLabel:'Взять из свода'});
    if (statistics?.gross != null && statistics.refunds != null) {
      const reference = (verificationCents(statistics.gross)-verificationCents(statistics.refunds))/100;
      const current = values.revenue == null ? null : (verificationCents(values.revenue)-verificationCents(values.compensation || 0))/100;
      rows.push({...amountCheck('revenue','Выручка после возвратов до компенсаций',current,reference,'По своду Маркета'),referenceLabel:'Взять из свода'});
    }
    if (statistics && sold != null && returned != null) {
      const matches = statistics.sold === sold && statistics.returned === returned;
      rows.push({label:'Доставки и возвраты',state:matches ? 'match' : 'diff',
        note:matches ? `${sold} доставлено, ${returned} возвращено.` :
          `В товарных строках ${sold} доставок и ${returned} возвратов. В своде Маркета ${statistics.sold} доставок и ${statistics.returned} возвратов. Сверьте товарные строки и себестоимость.`});
    }
    return rows;
  }

  function ymReportProofChecks(report, values = {}, proof = report.ymPdfProof) {
    const compensation = values.compensation ?? reportDocumentAmounts(report).compensation ?? 0;
    const revenue = values.revenue == null ? (window.num(report.rev) - window.num(reportDocumentAmounts(report).compensation) + compensation) : values.revenue + compensation;
    const checks = ymProofChecks({fees:values.fees ?? (window.num(report.com) + window.num(report.log) + window.num(report.ads)),
      expectedPayout:values.expectedPayout ?? report.expectedPayout,
      compensation,revenue,returns:values.returns ?? report.ret},proof,report.sQty,report.rQty);
    if (proof?.amounts?.fees == null) checks.push({state:'pending',key:'fees',label:'Услуги',note:'Добавьте акт или УПД за этот месяц.'});
    if (proof?.amounts?.expectedPayout == null) checks.push({state:'pending',key:'expectedPayout',label:'К перечислению',note:'Добавьте отчёт агента за этот месяц.'});
    if (proof?.statistics?.gross == null || proof.statistics.refunds == null) {
      checks.push({state:'pending',label:'Продажи и возвраты',note:'Добавьте свод из акта или Excel «По реализации».'});
    }
    if (proof?.hasIssue) checks.push({state:'pending',label:'Документы',note:'Проверьте сообщения рядом с загруженными документами.'});
    return checks;
  }

  const draftCheckLabels = {match:'Сходится',diff:'Расхождение',pending:'Нужно проверить'};

  function showMarketplaceDraftChecks(target, rows, editor) {
    const state = rows.some(row => row.state === 'diff') ? 'diff' : rows.some(row => row.state === 'pending') ? 'pending' :
      rows.length ? 'match' : '';
    const headline = {match:'По проверенным данным всё сходится',diff:'Есть расхождения',pending:'Ещё нужно проверить'};
    const esc = window.esc;
    target.hidden = !state;
    target.innerHTML = state ? `<strong class="draft-check-heading" data-check-state="${state}">${headline[state]}</strong><ul class="draft-check-list">${rows.map(row => {
      const editable = row.state !== 'match' && row.key && editor?.querySelector(`[data-document-amount="${row.key}"]`);
      return `<li data-check-state="${row.state}"><span class="draft-check-chip">${draftCheckLabels[row.state]}</span>
        <span><b>${esc(row.label)}</b> · ${esc(row.note)}</span>
        ${editable ? `<button class="btn" type="button" data-draft-edit="${row.key}">Исправить</button>` : ''}
        ${editable && row.reference != null ? `<button class="btn" type="button" data-draft-reference="${row.key}">${row.referenceLabel || 'Взять из PDF'}</button>` : ''}</li>`;
    }).join('')}</ul>` : '';
    if (!editor) return;
    for (const field of editor.querySelectorAll('[data-document-amount]')) {
      const row = rows.find(check => check.key === field.dataset.documentAmount);
      field.dataset.checkState = row?.state || '';
    }
    target.onclick = event => {
      const edit = event.target.closest('[data-draft-edit], [data-draft-reference]');
      if (!edit) return;
      const key = edit.dataset.draftEdit || edit.dataset.draftReference;
      const field = editor.querySelector(`[data-document-amount="${key}"]`);
      if (!field) return;
      if (edit.dataset.draftReference) {
        const reference = rows.find(row => row.key === key)?.reference;
        if (reference != null) {
          field.value = reference;
          field.dispatchEvent(new Event('input',{bubbles:true}));
        }
      }
      for (let section = field.closest('details'); section && editor.contains(section); section = section.parentElement?.closest('details')) {
        section.open = true;
      }
      field.focus();
    };
  }

  async function fillYmPdfAmounts(form, files, selection) {
    if (!files.length || form.dataset.ymReading) return;
    const status = form.querySelector('[data-ym-pdf-status]');
    const picker = form.querySelector('[data-ym-pdf-picker]');
    const notices = [];
    const proof = form.ymPdfProof ||= {amounts:{}};
    proof.hasIssue = false;
    delete proof.conflictingDocuments;
    picker.disabled = true;
    form.dataset.ymReading = 'true';
    form.dispatchEvent(new Event('ym-pdf-state'));
    status.hidden = false;
    status.textContent = 'Читаем документы…';
    try {
      const {readYmDocument} = await import('./ym-document-pdf.mjs?v=20261206-archives');
      const {expandMarketplaceFiles,isMarketplaceDocument} = await import('./marketplace-import-files.mjs?v=20261206-archives');
      const {files:entries,warnings} = await expandMarketplaceFiles(files);
      notices.push(...warnings);
      if (warnings.length) proof.hasIssue = true;
      const parsed = [], failures = [];
      for (const file of entries) {
        try {
          if (file.ymRealization) parsed.push({file,...file.ymRealization});
          else if (/\.xlsx?$/i.test(file.name)) {
            const {readMarketplaceWorkbook} = await import('./marketplace-excel.mjs?v=20261205-ozon');
            const sheets = await readMarketplaceWorkbook(await file.arrayBuffer(),file.name);
            const statistics = await ymRealizationDocument(sheets, selection.period);
            if (!statistics) throw new Error('Выберите Excel «По реализации» с листами доставок и возвратов.');
            parsed.push({file,...statistics});
          } else if (isMarketplaceDocument(file.name)) {
            try { parsed.push({file,...await readYmDocument(file,selection)}); }
            catch (error) { failures.push({file,error}); }
          } else throw new Error('Добавьте отчёт с операциями в основной загрузке.');
        }
        catch (error) { proof.hasIssue = true; notices.push(`${file.name} · ${error.message || 'Документ не прочитан.'}`); }
      }
      if (!form.isConnected) return;
      for (const {file,error} of failures) {
        if (file.archiveName && /_inv_/i.test(file.name) && parsed.some(document => document.type === 'fees' && document.label === 'Акт') &&
            error.message?.startsWith('Загрузите акт')) continue;
        proof.hasIssue = true;
        notices.push(`${file.name} · ${error.message || 'Документ не прочитан.'}`);
      }
      const contracts = new Set([proof.contract,...parsed.map(document => document.contract)].filter(Boolean));
      if (contracts.size > 1) {
        proof.hasIssue = true;
        proof.conflictingDocuments = true;
        notices.push('Документы относятся к разным договорам. Выберите документы одного договора.');
        return;
      }
      if (contracts.size) [proof.contract] = contracts;
      for (const type of ['fees','agent']) {
        const matches = parsed.filter(document => document.type === type);
        if (!matches.length) continue;
        const first = type === 'fees' ? matches.find(document => document.label === 'Акт') || matches[0] : matches[0];
        const comparedFields = type === 'fees' ? ['fees'] : ['expectedPayout','compensation'];
        if (matches.some(document => comparedFields.some(key => document.values[key] !== first.values[key]))) {
          proof.hasIssue = true;
          proof.conflictingDocuments = true;
          notices.push(`В нескольких документах разные итоги. Выберите один файл для поля «${type === 'fees' ? 'Услуги' : 'К перечислению'}».`);
          continue;
        }
        const fields = type === 'fees' ? [['fees'],...marketExpenseFields] : [['expectedPayout'],['compensation']];
        for (const [key] of fields) {
          form.querySelector(`[data-document-amount="${key}"]`).value = first.values[key] ?? '';
          if (first.values[key] == null) delete proof.amounts[key];
          else proof.amounts[key] = first.values[key];
        }
        const amount = first.values[type === 'fees' ? 'fees' : 'expectedPayout'];
        notices.push(`${first.label} · ${formatReportAmount(amount)} · ${first.file.name}`);
      }
      const summaries = parsed.filter(document => document.statistics);
      if (summaries.length) {
        const statistics = {...proof.statistics};
        let conflict = false;
        for (const summary of summaries) {
          for (const [key,value] of Object.entries(summary.statistics)) {
            if (statistics[key] != null && statistics[key] !== value) conflict = true;
            else statistics[key] = value;
          }
          notices.push(`${summary.label} · доставлено ${summary.statistics.sold}, возвращено ${summary.statistics.returned} шт. · ${summary.file.name}`);
        }
        if (conflict) {
          proof.hasIssue = true;
          proof.conflictingDocuments = true;
          notices.push('Свод и отчёт «По реализации» расходятся. Сверьте период, договор и итоги документов.');
        } else {
          proof.statistics = statistics;
          const realization = summaries.find(document => document.returns);
          if (realization && mpBatch && form.hasAttribute('data-ym-doc-draft')) {
            mpBatch.ymRealization = {statistics,shops:realization.shops,returns:realization.returns};
          }
          if (form.ymStoredGross != null && statistics.gross != null && statistics.refunds != null &&
              verificationCents(form.ymStoredGross) === verificationCents(statistics.gross) && !proof.hasIssue) {
            form.querySelector('[data-document-amount="returns"]').value = statistics.refunds;
            form.querySelector('[data-document-amount="revenue"]').value =
              (verificationCents(statistics.gross) - verificationCents(statistics.refunds))/100;
            notices.push('Итоги продаж и возвратов подставлены по документам. Сверьте количество и себестоимость.');
          }
        }
      }
      if (parsed.some(document => document.type === 'fees' || document.type === 'statistics') &&
          !form.querySelector('[data-document-amount="expectedPayout"]').value.trim()) {
        notices.push('Для суммы к перечислению добавьте PDF отчёта агента.');
      }
      form.dispatchEvent(new Event('input',{bubbles:true}));
    } catch {
      proof.hasIssue = true;
      notices.push('Не удалось прочитать PDF. Введите нужные суммы из документов вручную.');
    } finally {
      delete form.dataset.ymReading;
      picker.disabled = false;
      status.textContent = notices.join('\n');
      status.hidden = !notices.length;
      form.dispatchEvent(new Event('ym-pdf-state'));
      if (form.hasAttribute('data-ym-doc-draft') && mpBatch?.ymRealization) {
        mpBatch.ymReferenceNotice = status.textContent;
        mpBatch.openDocumentForms.YM = true;
        window.renderMpDraft();
      }
    }
  }

  function bindMarketplaceDocumentPicker(form, read) {
    const input = form.querySelector('[data-ym-pdf-file]');
    form.querySelector('[data-ym-pdf-picker]').onclick = () => input.click();
    input.onchange = () => {
      const files = Array.from(input.files || []);
      input.value = '';
      if (files.length) void read(files);
    };
  }

  async function fillMarketplaceReferences(batch,files,selection) {
    if (batch.readingReferences) return;
    batch.readingReferences = true;
    const {market} = selection;
    (batch.openDocumentForms ||= {})[market] = true;
    window.renderMpDraft();
    try {
      const {expandMarketplaceFiles,isMarketplaceDocument} = await import('./marketplace-import-files.mjs?v=20261206-archives');
      const {readMarketplaceReference,parseMarketplaceReference,parseWbSummary} = await import('./marketplace-reference.mjs?v=20261206-archives');
      const {files:entries,warnings} = await expandMarketplaceFiles(files);
      const current = batch.references?.[market]?.records || [];
      const records = new Map(current.map(record => [JSON.stringify(record),record]));
      for (const file of entries) {
        try {
          let found = file.marketReferences;
          if (!found && isMarketplaceDocument(file.name)) found = await readMarketplaceReference(file,selection);
          if (!found && /\.xlsx?$/i.test(file.name)) {
            const {readMarketplaceWorkbook} = await import('./marketplace-excel.mjs?v=20261205-ozon');
            const sheets = await readMarketplaceWorkbook(await file.arrayBuffer(),file.name);
            found = market === 'WB' ? parseWbSummary(sheets) : null;
            found ||= parseMarketplaceReference(sheets.flatMap(sheet=>sheet.rows.map(row=>row.join('  '))),selection);
          }
          if (!found?.length) throw new Error('Итог для сверки не распознан. Введите нужную сумму вручную.');
          for (const record of found) records.set(JSON.stringify(record),record);
        } catch (error) {
          warnings.push(`${file.name} — ${error.message || 'Документ не прочитан. Введите итог вручную.'}`);
        }
      }
      (batch.references ||= {})[market] = {records:[...records.values()],warnings};
    } catch {
      (batch.references ||= {})[market] = {records:batch.references?.[market]?.records || [],warnings:['Не удалось прочитать документы. Введите итог вручную.']};
    } finally {
      delete batch.readingReferences;
      if (mpBatch === batch) window.renderMpDraft();
    }
  }

  function marketplacePayoutFromDocuments(market,files,records = []) {
    const totals = records.filter(record => record.kind === 'payout').map(record => verificationCents(record.value));
    const weekly = records.filter(record => record.kind === 'wbWeek');
    if (market === 'WB' && weekly.length) {
      const reportIds = files.map(file => wbReportFileKey(file.source.name).split('_')[0]);
      if (reportIds.length && reportIds.every(Boolean)) {
        const groups = [...new Set(reportIds)].map(id=>new Set(weekly.filter(row=>row.id===id).map(row=>verificationCents(row.value))));
        if (groups.some(group=>group.size>1)) return {warning:'В документах WB разные суммы для одного номера отчёта.'};
        if (groups.every(group=>group.size===1)) totals.push(groups.reduce((sum,group)=>sum+[...group][0],0));
      }
    }
    const unique = [...new Set(totals)];
    if (unique.length > 1) return {warning:'Итоги в документах расходятся. Проверьте период и введите подтверждённую сумму.'};
    if (unique.length) return {amount:unique[0]/100};
    return weekly.length ? {warning:'Для общей сверки нужны итоги по всем номерам детализации WB в черновике.'} : {};
  }

  function applyMarketplaceDocuments(report, items, amounts) {
    const previous = reportDocumentAmounts(report);
    const documents = {...previous,...amounts};
    const row = {source:'marketplace-csv',omitFromProducts:true,sQty:0,rQty:0,rev:0,fee:0,log:0,com:0,ads:0,cogs:0};
    if (amounts.fees != null) {
      const cost = key => verificationCents(amounts[key] ?? 0);
      const total = cost('fees');
      const remaining = total - marketExpenseFields.reduce((sum,[key]) => sum + cost(key),0);
      Object.assign(report,{log:cost('log')/100,ads:cost('ads')/100,com:(total-cost('log')-cost('ads'))/100,
        commission:amounts.commission ?? null,advertising:amounts.ads ?? null,storage:amounts.storage ?? null,
        penalties:amounts.penalties ?? null,otherExpenses:remaining/100});
      for (const [key] of marketExpenseFields) if (amounts[key] == null) delete documents[key];
      if (report.partialDetails) report.partialDetails = report.partialDetails.filter(key => !['advertising',...expenseBreakdownFields].includes(key));
      if (report.ymUndatedItems === false) delete report.ymPeriodReview;
      items = items.flatMap(item => {
        if (item.ymDocumentKind === 'fees') return [];
        if (!(item.fee || item.com || item.comm || item.log || item.ads)) return [item];
        const keepsProductFacts = item.sQty || item.sold || item.q || item.qty || item.rQty || item.rq || item.retQty ||
          item.rev || item.cogs || item.cost || item.lotCosts?.length;
        return keepsProductFacts ? [{...item,fee:0,com:0,comm:0,log:0,ads:0}] : [];
      });
      if (total) items.push({...row,name:'Расходы площадки по документам',ymDocumentKind:'fees',fee:total/100,
        log:report.log,com:report.com,ads:report.ads});
    }
    if (amounts.expectedPayout != null) {
      report.expectedPayout = amounts.expectedPayout;
      if (report.partialDetails) report.partialDetails = report.partialDetails.filter(key => key !== 'expectedPayout');
    }
    if (amounts.revenue != null) {
      report.rev = (verificationCents(amounts.revenue) + verificationCents(previous.compensation ?? 0))/100;
      items = items.filter(item => item.ymDocumentKind !== 'revenue');
      const productRevenue = items.filter(item => item.ymDocumentKind !== 'compensation')
        .reduce((total,item) => total + window.num(item.rev),0);
      const difference = verificationCents(amounts.revenue) - verificationCents(productRevenue);
      if (difference) items.push({...row,name:'Уточнение выручки по отчёту',ymDocumentKind:'revenue',rev:difference/100});
    }
    if (amounts.returns != null) report.ret = amounts.returns;
    if (amounts.compensation != null) {
      report.rev = (verificationCents(window.num(report.rev)) - verificationCents(previous.compensation ?? 0) +
        verificationCents(amounts.compensation))/100;
      items = items.filter(item => item.ymDocumentKind !== 'compensation');
      if (amounts.compensation) items.push({...row,name:'Дополнительные компенсации',ymDocumentKind:'compensation',rev:amounts.compensation});
    }
    report[report.mp === 'YM' ? 'ymDocuments' : 'marketDocumentAmounts'] = documents;
    return items;
  }

  function openYmDocumentEditor(id) {
    if (window.__skosReadOnly || document.getElementById('ym-document-editor')) return;
    const report = (window.db.reports || []).find(row => row.id === id && row.mp === 'YM');
    if (!report) return;
    const period = window.reportPeriod(report);
    const single = () => reportsForPeriod(report.org,'YM',period.slice(0,4),period.slice(5)).length === 1;
    const locked = Boolean(window.db.locked?.[period]);
    if (!single()) return alert('За этот месяц есть несколько отчётов Яндекс Маркета. Сначала уточните, какой документ относится к каждому отчёту.');
    const dialog = document.createElement('dialog');
    dialog.id = 'ym-document-editor';
    dialog.className = 'card ym-document-editor';
    dialog.setAttribute('aria-labelledby','ym-document-editor-title');
    dialog.innerHTML = `<form><h2 id="ym-document-editor-title">Суммы по документам Яндекс Маркета</h2>
      <p>${window.esc(window.directoryName('orgs',report.org,period))} · ${window.esc(period)}</p>
      ${marketplaceDocumentsForm('YM',reportDocumentAmounts(report))}
      <div aria-live="polite" data-editor-checks></div>
      <p class="section-hint">${locked ? 'Месяц закрыт. Здесь можно проверить документы. Сохранение доступно в открытом месяце.' : 'Если компенсация уже включена в выручку вручную, оставьте это поле пустым.'}</p>
      <div class="row-actions"><button class="btn" type="button" data-cancel>Назад</button>
      ${locked ? '' : '<button class="btn btn-primary" type="submit">Сохранить</button>'}</div></form>`;
    const notice = dialog.querySelector('[data-ym-doc-error]');
    const errorMessage = text => { notice.textContent = text; notice.hidden = !text; };
    dialog.ymPdfProof = window.skosClone(report.ymPdfProof || {amounts:{}});
    const storedGross = window.num(report.rev) + window.num(report.ret) - window.num(reportDocumentAmounts(report).compensation);
    if (!locked) dialog.ymStoredGross = storedGross;
    const showProof = () => {
      const {amounts = {}} = readDocumentAmounts('YM',documentFormValues(dialog));
      const checks = ymReportProofChecks(report,locked ? {} : amounts,dialog.ymPdfProof);
      const documentGross = dialog.ymPdfProof.statistics?.gross;
      if (documentGross != null && verificationCents(storedGross) !== verificationCents(documentGross)) {
        checks.push({state:'diff',label:'Продажи до возвратов',note:'Сумма в реестре отличается от документа. Проверьте, что выбраны все нужные магазины и договор.'});
        for (const check of checks) {
          if (['revenue','returns'].includes(check.key)) delete check.reference;
        }
      }
      showMarketplaceDraftChecks(dialog.querySelector('[data-editor-checks]'),checks,locked ? null : dialog);
    };
    dialog.addEventListener('input',showProof);
    dialog.addEventListener('ym-pdf-state',showProof);
    bindMarketplaceDocumentPicker(dialog,files=>fillYmPdfAmounts(dialog,files,{period,org:report.org}));
    dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
    dialog.querySelector('form').onsubmit = event => {
      event.preventDefault();
      if (dialog.dataset.ymReading) return errorMessage('Дождитесь загрузки документов.');
      if (window.__skosReadOnly || !window.db.reports.includes(report) || window.db.locked?.[period] || !single()) {
        return errorMessage('Отчёт или статус месяца изменился. Откройте редактор снова.');
      }
      const {error,amounts} = readDocumentAmounts('YM',documentFormValues(dialog));
      if (error) return errorMessage(error);
      if (!Object.keys(amounts).length) return errorMessage('Введите хотя бы одну сумму из документов.');
      const linked = item => String(reportItemId(item)) === String(report.id);
      const rows = (window.db.itemSales || []).filter(linked);
      const updated = applyMarketplaceDocuments(report,rows,amounts);
      if (Object.keys(dialog.ymPdfProof.amounts).length || dialog.ymPdfProof.statistics) report.ymPdfProof = dialog.ymPdfProof;
      window.db.itemSales = [...(window.db.itemSales || []).filter(item => !linked(item)), ...updated.map(item =>
        ({...item,repId:report.id,org:report.org,mp:report.mp,yr:period.slice(0,4),mo:period.slice(5),per:period}))];
      window.save(true);
      dialog.close();
      window.render();
      window.showToastProgress('Суммы Яндекс Маркета сохранены', 2200);
    };
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    showProof();
    dialog.showModal();
  }

  function ymShopIds(rows) {
    return [...new Set(rows.map(row => row.orderKey.split('/')[0]).filter(Boolean))].sort();
  }

  function ymDraftFiles(batch, catalog, month) {
    const realization = batch.ymRealization;
    if (!realization || batch.ymPdfProof?.hasIssue) return batch.files;
    const itemFiles = batch.files.filter(file => file.unitType === 'items');
    const rows = itemFiles.flatMap(file => file.orderVariants || []);
    const shops = new Set(ymShopIds(rows));
    const {statistics,returns} = realization;
    if (!shops.size || shops.size !== realization.shops.length || realization.shops.some(shop => !shops.has(shop)) ||
        itemFiles.reduce((sum,file) => sum + file.sQty,0) !== statistics.sold ||
        verificationCents(itemFiles.reduce((sum,file) => sum + file.rev + file.ret,0)) !== verificationCents(statistics.gross) ||
        returns.some(row => !row.sku || !shops.has(row.store))) return batch.files;

    const rate = window.getAccountingRate(month);
    const paired = new Map(rows.map(item => [JSON.stringify([item.orderKey,window.marketplaceArticleKey(item.art)]),item]));
    const corrections = returns.map(({order,store,sku,name,date,qty,amount}) => {
      const orderKey = store + '/' + order;
      const original = paired.get(JSON.stringify([orderKey,window.marketplaceArticleKey(sku)]));
      const meta = window.resolveMarketplaceMeta(catalog,'',sku,name,original?.size,'YM',month);
      const day = marketOperationDate(date || '');
      return {art:sku,bc:'',name,color:original?.color || '',size:original?.size || '',source:'marketplace-csv',
        sQty:0,rQty:qty,rev:-amount,fee:0,log:0,com:0,ads:0,cogs:-qty * (meta?.rub ?? (meta?.usd || 0) * rate),hasCost:meta?.usd > 0,
        orderKey,operationRef:orderKey,...(day.startsWith(month + '-') ? {operationDate:day} : {})};
    });
    return batch.files.map(file => {
      if (file.unitType !== 'items') return file;
      const additions = file === itemFiles[0] ? corrections : [];
      const items = [...file.items.filter(item => !item.rQty),...additions];
      const ret = file === itemFiles[0] ? statistics.refunds : 0;
      return {...file,items,ret,rev:file.rev + file.ret - ret,rQty:additions.reduce((total,item) => total + item.rQty,0),
        cogs:items.reduce((total,item) => total + item.cogs,0)};
    });
  }

  window.renderMpDraft = function () {
    const box = document.getElementById('map-box'); if (!box) return;
    const replacement = mpBatch?.replacement;
    const replacementPanel = document.getElementById('report-replacement');
    replacementPanel.hidden = !replacement;
    for (const [field,value] of Object.entries({'up-org':mpBatch?.org,'up-mp':'YM','up-yr':mpBatch?.yr,'up-mo':mpBatch?.mo})) {
      const select = document.getElementById(field);
      select.disabled = Boolean(replacement);
      if (replacement && [...select.options].some(option => option.value === value)) select.value = value;
    }
    if (replacement) replacementPanel.querySelector('[data-replacement-target]').textContent =
      `Замена отчёта ЯМ · ${window.directoryName('orgs',mpBatch.org,replacement.period)} · ${replacement.period}`;
    if (!mpBatch || !mpBatch.files.length) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    const grp = {};
    const reportMonth = mpBatch.yr + '-' + mpBatch.mo;
    const catalog = window.buildSkuIndex(reportMonth);
    const activeFiles = ymDraftFiles(mpBatch,catalog,reportMonth);
    const orderItems = new Map();
    for (const file of activeFiles.filter(file => file.unitType === 'items')) {
      for (const item of file.orderVariants || file.items) {
        const items = orderItems.get(item.orderKey) || new Map();
        items.set(item.art, item);
        orderItems.set(item.orderKey, items);
      }
    }
    activeFiles.forEach(f => {
      if (!grp[f.mp]) grp[f.mp] = { mp: f.mp, cnt: 0, rev: 0, ret: 0, com: 0, log: 0, ads: 0, cogs: 0, sQty: 0, rQty: 0, items: [], sources: [] };
      const g = grp[f.mp];
      g.sources.push(f.source); g.cnt++; g.rev += f.rev; g.ret += f.ret; g.com += f.com; g.log += f.log; g.ads += f.ads; g.cogs += f.cogs; g.sQty += f.sQty; g.rQty += f.rQty; for (const item of f.items) {
        const matches = f.unitType === 'services' ? orderItems.get(item.orderKey) : null;
        const linked = matches?.size === 1 ? matches.values().next().value : null;
        const matchedModels = matches?.size > 1
          ? [...matches.values()].map(entry=>window.resolveMarketplaceMeta(catalog,'',entry.art,entry.name,'','YM')) : [];
        const shared = matchedModels.length && matchedModels.every(meta=>meta.knownFolder && meta.art===matchedModels[0].art)
          ? matchedModels[0] : null;
        g.items.push(linked ? {...item,art:linked.art,name:linked.name,color:linked.color,size:linked.size} :
          shared ? {...item,art:shared.art,name:shared.modelTitle} : {...item});
      }
    });
    const marketTypes = new Set(activeFiles.filter(f => f.mp === 'YM').map(f => f.unitType).filter(Boolean));
    const missingMarketFile = marketTypes.size === 1;
    const offeredModels = window.directoryModels(reportMonth,true).filter(model=>!model.arch);
    const modelLabels = new Map(offeredModels.map(model=>[model.art,window.directoryModelCaption(model)]));
    const activeModels = new Set(offeredModels.map(model=>model.art));
    const review = new Map();
    for (const group of Object.values(grp)) {
      for (const item of group.items) {
        if (!(item.bc || item.art || item.name)) continue;
        const key=marketProductKey(group.mp,item.bc,item.art,item.name);
        const meta=window.resolveMarketplaceMeta(catalog,item.bc,item.art,item.name,item.size,group.mp);
        const previous=review.get(key);
        if (previous && previous.meta.art!==meta.art) previous.ambiguous=true;
        else if (!previous) review.set(key,{key,item,meta,mp:group.mp});
      }
    }
    const unresolved=[...review.values()].filter(row=>row.ambiguous || !row.meta.knownFolder || !activeModels.has(row.meta.art));
    const folderOptions=[...activeModels].sort();
    const productReview=unresolved.length ? `<details class="journal-details"><summary>Товары из отчёта без папки
      <span aria-live="polite" data-product-progress></span></summary>
      <p>Выберите папку для каждого артикула. Если точная модель пока неизвестна, можно оставить товар отдельно. Выбор сохранится вместе с отчётом.</p>
      ${unresolved.map(({item,mp},index)=>`<div style="margin:7px 0"><label>${window.esc(mp+' · '+(item.art || item.name || item.bc))}
        <select class="select" data-product-review="${index}">
          <option value="">— Выберите действие —</option><option value="new">Создать папку</option>
          <option value="keep">Оставить отдельно</option><option value="hide">Убрать из списка товаров</option>
          ${folderOptions.map((folder,i)=>`<option value="folder:${i}">${window.esc(modelLabels.get(folder))}</option>`).join('')}
        </select></label><p class="section-hint draft-product-choice" aria-live="polite" data-product-choice="${index}" hidden></p>
        <label data-new-product="${index}" hidden>Артикул новой папки
        <input class="input" value="${window.esc(item.art || '')}"></label></div>`).join('')}</details>` : '';
    const variantFields = [['color','dictColors'],['size','dictSizes']];
    const variantKey = (mp,item,meta) => JSON.stringify([marketProductKey(mp,item.bc,item.art,item.name),
      window.normStr(item.color || meta.col).toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[хм]/g,c=>c==='х'?'x':'m').replace(/–/g,'-'),
      window.normStr(item.size || meta.siz).toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[хм]/g,c=>c==='х'?'x':'m').replace(/–/g,'-')]);
    const variantRules = window.db.erp?.marketVariantLinks || {};
    const variantCatalog = new Map(variantFields.map(([field,directory]) => [
      field, window.directoryRows(directory,reportMonth).filter(row => row.name)
    ]));
    const variantOptions = new Map([...variantCatalog].map(([field,rows]) => [
      field, rows.filter(row=>!row.arch).sort((a,b)=>a.dirLabel.localeCompare(b.dirLabel,'ru',{numeric:true}))
    ]));
    const canonicalVariants = new Map([...variantOptions].map(([field,rows]) => {
      const lookup = new Map();
      for (const row of rows) lookup.set(normalizeMarketVariant(row.name,field),row.name);
      for (const row of rows) {
        const label = normalizeMarketVariant(row.dirLabel,field);
        if (!lookup.has(label)) lookup.set(label,row.name);
      }
      return [field,lookup];
    }));
    const archivedVariants = new Map([...variantCatalog].map(([field,rows]) => [
      field,new Set(rows.filter(row=>row.arch).flatMap(row=>[row.name,row.dirLabel])
        .map(value=>normalizeMarketVariant(value,field)))
    ]));
    const variantAliases = window.db.erp?.marketVariantAliases || {};
    const pendingVariants = new Map();
    const variantFor = (mp, item, original, field) => {
      const prepared = variantRules[variantKey(mp,item,original)];
      const source = marketVariantValue(item[field]) || marketVariantValue(field === 'color' ? original.col : original.siz);
      const normalized = normalizeMarketVariant(source,field);
      const key = JSON.stringify([mp,field,normalized]);
      const canonical = canonicalVariants.get(field);
      const alias = variantAliases[key] && window.directoryRecordView(variantAliases[key],reportMonth);
      const target = prepared?.[field] || (alias?.dirExists && !alias.arch && alias.target);
      return {key,field,mp,source,known:canonical.get(normalized) || canonical.get(normalizeMarketVariant(target,field)),
        archived:archivedVariants.get(field).has(normalized)};
    };
    for (const group of Object.values(grp)) {
      for (const item of group.items) {
        if ((!item.sQty && !item.rQty) || !(item.bc || item.art || item.name)) continue;
        const original = window.resolveMarketplaceMeta(catalog,item.bc,item.art,item.name,item.size,group.mp);
        for (const [field] of variantFields) {
          const variant = variantFor(group.mp,item,original,field);
          if (variant.source && !variant.known && !pendingVariants.has(variant.key)) pendingVariants.set(variant.key,variant);
        }
      }
    }
    const variantReview = [...pendingVariants.values()];
    const variantReviewHtml = variantReview.length ? `<details class="journal-details">
      <summary>Цвета и размеры на проверку (${variantReview.length})</summary>
      <p>Сопоставление применяется при следующих загрузках этой площадки. Новые значения добавляются при сохранении привязанного товара.</p>
      ${variantReview.map(({mp,field,source,archived},index)=>`<div style="margin:7px 0">
        <label>${window.esc(mp+' · '+(field==='color'?'Цвет':'Размер')+' · '+source)}
        <select class="select" data-variant-review="${index}">
          ${archived ? '<option value="keep">Оставить значение в отчёте (в архиве)</option>' :
            '<option value="add">Добавить в справочник</option>'}
          ${variantOptions.get(field).map(row=>`<option value="${window.esc('existing:'+row.name)}">${window.esc(row.dirLabel)}</option>`).join('')}
        </select></label></div>`).join('')}</details>` : '';
    const ymItemFiles = activeFiles.filter(file => file.unitType === 'items');
    const ymShops = ymShopIds(ymItemFiles.flatMap(file => file.orderVariants || []));
    const ymServiceFiles = activeFiles.filter(file => file.unitType === 'services');
    const ymOutsideMonths = new Map();
    let ymOutside = 0;
    for (const file of [...ymItemFiles, ...ymServiceFiles]) {
      for (const [month, count] of file.periodRows.outside) {
        ymOutsideMonths.set(month, (ymOutsideMonths.get(month) || 0) + count);
        ymOutside += count;
      }
    }
    const ymUndatedItems = ymItemFiles.reduce((total,file) => total + file.periodRows.undated,0);
    const ymUndatedServices = ymServiceFiles.reduce((total,file) => total + file.periodRows.undated,0);
    const ymPeriodReview = ymOutside > 0 && (ymUndatedItems > 0 || ymUndatedServices > 0);
    const ymGross = ymItemFiles.reduce((sum, file) => sum + file.rev + file.ret, 0);
    const ymPoints = summarizeReportAmount(ymItemFiles, file => file.marketplacePoints, formatReportAmount);
    const ymCash = summarizeReportAmount(ymItemFiles, file => file.ymCash, formatReportAmount);
    const ymAmountsComparable = ymItemFiles.every(file => file.marketplacePoints != null && file.ymCash != null);
    const ymDifference = ymItemFiles.reduce((sum, file) => sum + window.num(file.marketplacePoints) + window.num(file.ymCash), 0) - ymGross;
    const ymHistory = grp.YM && !replacement ? ymSummaryForDraft() : {summary:null, blocked:false};
    const overlaps = () => Object.keys(grp).filter(mp => !(mp === 'YM' && (replacement || ymSummaryForDraft().summary)) &&
      reportsForPeriod(mpBatch.org, mp, mpBatch.yr, mpBatch.mo).length);
    const overlappingMarkets = overlaps();
    const groupFiles = Object.fromEntries(Object.keys(grp).map(marketplace =>
      [marketplace,activeFiles.filter(file => file.mp === marketplace)]));
    const tradeReferences = Object.fromEntries(Object.entries(mpBatch.references || {}).map(([market,source]) =>
      [market,marketplacePayoutFromDocuments(market,groupFiles[market] || [],source.records)]));
    const draftAmounts = Object.fromEntries(Object.entries(groupFiles).map(([marketplace,files]) =>
      [marketplace,marketplaceDraftDetails(files)]));
    const ymDocumentsAllowed = marketTypes.has('items') && !ymHistory.summary && !overlappingMarkets.includes('YM');
    const documentInputs = mpBatch.documentInputs ||= {};
    const openDocumentForms = mpBatch.openDocumentForms ||= {};
    const editorMarkets = Object.keys(grp).filter(marketplace => marketplace === 'YM' ? ymDocumentsAllowed :
      marketDocumentSources[marketplace] && !overlappingMarkets.includes(marketplace));
    const documentEditors = editorMarkets.map(marketplace => `<details class="journal-details" data-document-draft="${marketplace}"
      ${marketplace === 'YM' ? 'data-ym-doc-draft' : ''}${openDocumentForms[marketplace] ? ' open' : ''}>
      <summary>${marketplace === 'YM' ? 'Суммы по документам Яндекс Маркета' : `Ручной ввод по отчёту · ${marketplaceNames.get(marketplace)}`}</summary>
      ${marketplaceDocumentsForm(marketplace,documentInputs[marketplace] || {})}<p role="status" data-ym-doc-preview></p></details>`).join('');
    const summaryComparison = ymHistory.blocked
      ? '<p role="status">У этого свода ЯМ уже есть детализация или за месяц сохранено несколько отчётов. Сначала сверяйте сохранённые отчёты в реестре.</p>'
      : ymHistory.summary && `<details class="journal-details"><summary>Сверка со сводом Яндекс Маркета</summary>
        <p>Загруженный файл добавит детализацию к своду за этот аккаунт и месяц. Суммы в ОПиУ останутся по сохранённому своду. Разница будет видна в ЮЭ.</p>
        <div style="overflow-x:auto"><table><thead><tr><th>Показатель</th><th class="num">Свод</th><th class="num">Файл до привязки товаров</th><th class="num">Разница</th></tr></thead>
        <tbody>${ymReconciliationFields.map(([key,label]) => `<tr><td>${label}</td><td class="num">${window.fmtR(ymHistory.summary[key])}</td><td class="num">${window.fmtR(grp.YM[key])}</td><td class="num">${window.fmtR(grp.YM[key] - window.num(ymHistory.summary[key]))}</td></tr>`).join('')}</tbody></table></div></details>`;
    const draftMoney = new Intl.NumberFormat('ru-RU', {style:'currency',currency:'RUB',minimumFractionDigits:2});
    const draftDetails = Object.values(grp).map(group => {
      const files = groupFiles[group.mp];
      const fields = [['advertising','Реклама'],['log','Логистика'],['storage','Хранение'],['penalties','Штрафы'],
        ['commission','Комиссия'],['otherExpenses','Прочие начисления и удержания'],
        ['marketplacePoints',group.mp === 'YM' ? 'Баллы по доставленным товарам' : marketplacePointLabels.get(group.mp)],
        ['expectedPayout','Расчёт к перечислению по файлу']];
      const values = fields.map(([field,label]) => {
        const relevant = files.filter(file => field === 'marketplacePoints' ? file.unitType !== 'services' : file.unitType !== 'items');
        const known = relevant.filter(file => file[field] != null);
        const total = known.reduce((sum,file) => sum + window.num(file[field]),0);
        return [label, known.length ? draftMoney.format(total) + (known.length < relevant.length ? ' *' : '') : '—'];
      });
      const reference = files.every(file => file.sourceTotal != null)
        ? files.reduce((sum,file) => sum + file.sourceTotal,0) : null;
      const net = group.rev - group.log - group.com - group.ads;
      return `<details class="journal-details"><summary>Сверка начислений · ${window.esc(group.mp)}</summary>
        <dl class="kpi-breakdown kpi-sub">${values.map(([label, amount]) =>
          `<div><dt>${label}</dt><dd>${amount}</dd></div>`).join('')}
          <div><dt>После расходов площадки, до себестоимости</dt><dd>${draftMoney.format(net)}</dd></div>
          ${reference == null ? '' : `<div><dt>Итог начислений по файлу</dt><dd>${draftMoney.format(reference)}</dd></div>`}
        </dl></details>`;
    }).join('');
    const unknownCosts = Object.values(grp).flatMap(group => [...new Set(group.items
      .filter(item => item.source === 'marketplace-csv' && (item.sQty || item.rQty) && !item.hasCost)
      .map(item => item.art || item.bc))].map(sku => group.mp + ': ' + sku));
    const uploadedFileCount = new Set(mpBatch.files.map(file => file.source.hash)).size;
    box.classList.remove('hidden');
    box.innerHTML = `<div class="row-actions" style="justify-content:space-between;margin-bottom:8px">
      <strong>📝 Черновик (${uploadedFileCount} ф.) • ${window.esc(window.directoryName('orgs',mpBatch.org,reportMonth))} • ${mpBatch.mo}.${mpBatch.yr}</strong>
      <button type="button" class="btn" data-clear-csv-draft>Очистить черновик</button></div>` +
      Object.values(grp).map(g => `<section class="draft-market-summary" aria-label="Проверка перед сохранением · ${marketplaceNames.get(g.mp)}">
        <b>В учёт · ${marketplaceNames.get(g.mp)}</b>
        <div class="draft-market-totals" data-draft-market="${g.mp}">
          <span>Выручка <b data-draft-total="revenue"></b></span>
          <span>Возвраты <b data-draft-total="returns"></b></span>
          <span>Услуги МП <b data-draft-total="fees"></b></span>
          <span>К перечислению <b data-draft-total="expectedPayout"></b></span>
          <span>Себест. <b>${window.fmtR(g.cogs)}</b></span>
        </div>${g.mp === 'WB' ? `<div class="draft-wb-reference">
          <label for="draft-wb-payout">Итого к оплате в кабинете WB, ₽</label>
          <input id="draft-wb-payout" class="input" inputmode="decimal" maxlength="28" aria-describedby="draft-wb-payout-hint"
            value="${window.esc(mpBatch.wbPayoutInput || '')}" placeholder="Введите для сверки">
          <small id="draft-wb-payout-hint">WB Partners → Финансовые отчёты → Отчёты реализации. Сложите «Итого к оплате» по тем же отчётам, чью детализацию загрузили.</small>
        </div>` : ''}<div aria-live="polite" data-draft-checks="${g.mp}"></div></section>`).join('') +
      (ymItemFiles.length ? `<p data-ym-raw-comparison>Цена доставленных товаров — ${formatReportAmount(ymGross)}. Денежные платежи — ${withPartialMarker(ymCash)}.
        Баллы Маркета и Плюса — ${withPartialMarker(ymPoints)}.
        ${!ymAmountsComparable ? 'Для сверки нужны суммы платежей и баллов из всех файлов с товарами.' :
          Math.abs(ymDifference)<0.01 ? 'Цена совпадает с суммой платежей и баллов.' :
          'Цена, деньги и баллы расходятся. Сверьте компенсации и статусы со сводом Маркета.'}</p>` : '') +
      (ymOutside ? `<p role="status">Яндекс Маркет · Операции других месяцев пропущены: ${ymOutside}.
        ${[...ymOutsideMonths].sort().map(([month,count]) => `${month} · ${count}${window.db.locked?.[month] ? ' (месяц закрыт)' : ''}`).join(', ')}.</p>` : '') +
      (ymUndatedItems ? `<p role="status">Яндекс Маркет · Операции с товарами без даты: ${ymUndatedItems}. Сверьте их период с исходным отчётом.</p>` : '') +
      (ymUndatedServices ? `<p role="status" data-ym-undated-fees>Яндекс Маркет · Строки услуг без даты начисления: ${ymUndatedServices}. ${ymDocumentsAllowed ? 'Загрузите акт или УПД в «Суммах по документам Яндекс Маркета».' : 'Сверьте услуги с актом за выбранный месяц.'}</p>` : '') +
      (mpBatch.ymRealization ? `<p role="status">${activeFiles === mpBatch.files ? 'Товарные строки требуют сверки. Проверьте магазины, доставки и итог продаж в отчёте «По реализации».' :
        'Возвраты по товарам и их себестоимость пересчитаны по отчёту «По реализации».'}</p>` : '') +
      documentEditors +
      draftDetails + productReview + variantReviewHtml +
      (summaryComparison || '') +
      (replacement ? `<section class="journal-details"><b>Сравнение с текущим отчётом</b>
        <div style="overflow-x:auto"><table><thead><tr><th>Показатель</th><th class="num">В реестре</th><th class="num">После замены</th></tr></thead>
        <tbody>${ymReplacementFields.map(([key,label,field]) => {
          const old = field ? replacement.report[field] : ['com','log','ads'].reduce((sum,name) => sum + window.num(replacement.report[name]),0);
          return `<tr><td>${label}</td><td class="num">${old == null ? '—' : key === 'sold' || key === 'returned' ? window.esc(old) : formatReportAmount(old)}</td>
            <td class="num" data-replacement-value="${key}"></td></tr>`;
        }).join('')}</tbody></table></div></section>` : '') +
      (overlappingMarkets.length ? `<p role="status">В этом месяце уже есть записи для ${overlappingMarkets.join(', ')}. Проверьте периоды и ручные итоги перед сохранением.</p>` : '') +
      (unknownCosts.length ? `<p role="status">Себестоимость не определена для товаров (${unknownCosts.length}): ${window.esc(unknownCosts.slice(0, 8).join(', '))}. Проверьте справочник перед сохранением.</p>` : '') +
      (missingMarketFile ? `<p role="status" data-ym-missing-file>Добавьте файл «${marketTypes.has('items') ? 'Услуги и маржа по заказам' : 'Транзакции по заказам и товарам'}» за тот же месяц${ymDocumentsAllowed ? ' или введите итог услуг по акту в «Суммах по документам»' : ''}.</p>` : '') +
      (window.hasProductionLots() ? '<p class="section-hint">При сохранении продажи с датой будут сопоставлены с доступными партиями, для которых включено автосписание. Возвраты подтверждаются отдельно, после приёмки.</p>' : '') +
      `<div style="margin-top:8px"><button type="button" class="btn btn-primary" id="btn-ok-mp"${missingMarketFile || ymHistory.blocked ? " disabled" : ""}>${replacement ? 'Заменить отчёт' : ymHistory.summary ? 'Сохранить детализацию' : '✅ Сохранить в учёт'}</button></div>`;
    box.querySelector('[data-clear-csv-draft]').onclick = clearMarketplaceDraft;
    const saveButton = box.querySelector('#btn-ok-mp');
    const ymForm = box.querySelector('[data-ym-doc-draft]');
    const wbPayoutField = box.querySelector('#draft-wb-payout');
    const forms = [...box.querySelectorAll('[data-document-draft]')];
    const checkForms = () => new Map(forms.map(form => [form.dataset.documentDraft,
      readDocumentAmounts(form.dataset.documentDraft,documentFormValues(form))]));
    const replacementIssue = amounts => {
      if (!replacement) return '';
      const proof = ymForm?.ymPdfProof;
      const stateError = ymReplacementError(replacement);
      if (stateError) return stateError;
      if (!ymItemFiles.length) return 'Добавьте отчёт «По заказам» с товарами.';
      if (proof?.conflictingDocuments) return 'Загруженные документы расходятся. Проверьте договор и данные в файлах.';
      const oldContract = replacement.report.ymPdfProof?.contract;
      if (oldContract && proof?.contract && oldContract !== proof.contract) return 'Договор отличается от договора сохранённого отчёта.';
      const oldShops = replacement.report.ymShops;
      if (oldShops?.length && (oldShops.length !== ymShops.length || oldShops.some(shop => !ymShops.includes(shop)))) {
        return 'Список магазинов отличается от сохранённого отчёта. Загрузите заказы по тем же магазинам.';
      }
      if (mpBatch.ymRealization && activeFiles === mpBatch.files) return 'Сверьте магазины, количество доставок и сумму продаж в заказах и реализации.';
      const values = {revenue:(amounts.revenue ?? grp.YM.rev) + (amounts.compensation ?? 0), returns:amounts.returns ?? grp.YM.ret,
        fees:amounts.fees ?? grp.YM.com + grp.YM.log + grp.YM.ads, expectedPayout:amounts.expectedPayout ?? draftAmounts.YM.detail.expectedPayout,
        compensation:amounts.compensation ?? 0};
      if (ymProofChecks(values,proof,grp.YM.sQty,grp.YM.rQty).some(check => check.state === 'diff')) {
        return 'Исправьте расхождения с загруженными документами перед заменой.';
      }
      if (amounts.fees == null) return 'Добавьте акт или УПД либо введите из него итог услуг.';
      if (amounts.expectedPayout == null) return 'Добавьте отчёт агента или введите из него сумму к перечислению.';
      return '';
    };
    const updateDocuments = () => {
      const byMarketplace = checkForms();
      const ymAmounts = byMarketplace.get('YM')?.amounts;
      const ymIssue = replacementIssue(ymAmounts || {});
      const wbReference = readReportAmount(wbPayoutField?.value) ?? tradeReferences.WB?.amount;
      const invalidWbReference = Number.isNaN(wbReference);
      wbPayoutField?.setAttribute('aria-invalid',String(invalidWbReference));
      for (const group of Object.values(grp)) {
        const {mp} = group;
        const {error,amounts = {}} = byMarketplace.get(mp) || {};
        const {detail} = draftAmounts[mp];
        const isYm = mp === 'YM';
        const history = isYm ? ymHistory.summary : null;
        const editor = forms.find(form => form.dataset.documentDraft === mp);
        const proof = isYm ? ymForm?.ymPdfProof : null;
        const values = {revenue:history?.rev ?? ((amounts.revenue ?? group.rev) + (amounts.compensation ?? 0)),
          returns:history?.ret ?? amounts.returns ?? group.ret,
          fees:history ? (history.com || 0) + (history.log || 0) + (history.ads || 0) : amounts.fees ?? (group.com + group.log + group.ads),
          expectedPayout:history ? history.expectedPayout : amounts.expectedPayout ?? detail.expectedPayout,
          compensation:amounts.compensation ?? 0};
        const totals = box.querySelector(`[data-draft-market="${mp}"]`);
        for (const total of totals.querySelectorAll('[data-draft-total]')) {
          const key = total.dataset.draftTotal;
          const value = values[key];
          total.textContent = value != null ? (key === 'revenue' || key === 'returns' ? window.fmtR(value) : formatReportAmount(value)) : '—';
        }
        const rows = error ? [{state:'diff',label:'Ручной ввод',note:error}] : ymProofChecks(values,proof,group.sQty,group.rQty);
        if (tradeReferences[mp]?.warning) rows.push({state:'pending',label:'Документы',note:tradeReferences[mp].warning});
        if (mpBatch.references?.[mp]?.warnings.length) rows.push({state:'pending',label:'Документы',note:'Посмотрите сообщения рядом с загруженными файлами.'});
        if (!error && mp === 'OZON' && tradeReferences.OZON?.amount != null) {
          rows.push({...amountCheck('expectedPayout','К перечислению · Ozon',values.expectedPayout,tradeReferences.OZON.amount),referenceLabel:'Взять из документа'});
        }
        if (replacement && isYm) {
          for (const cell of box.querySelectorAll('[data-replacement-value]')) {
            const key = cell.dataset.replacementValue;
            const value = key === 'sold' ? group.sQty : key === 'returned' ? group.rQty : values[key];
            cell.textContent = value == null ? '—' : key === 'sold' || key === 'returned' ? value : formatReportAmount(value);
          }
          if (ymIssue) rows.push({state:'pending',label:'Для замены отчёта',note:ymIssue});
        }
        if (!error && isYm && editor) {
          if (proof?.amounts?.fees == null) rows.push({state:'pending',key:'fees',label:'Услуги',note:amounts.fees == null
            ? 'Добавьте акт или УПД за этот месяц.' : 'Сверьте введённую сумму с актом или УПД.'});
          if (proof?.amounts?.expectedPayout == null) rows.push({state:'pending',key:'expectedPayout',label:'К перечислению',note:amounts.expectedPayout == null
            ? 'Добавьте отчёт агента за этот месяц.' : 'Сверьте введённую сумму с отчётом агента.'});
          if (proof?.statistics?.gross == null || proof.statistics.refunds == null) rows.push({state:'pending',label:'Продажи и возвраты',note:'Добавьте свод из акта или Excel «По реализации».'});
          if (mpBatch.ymRealization && activeFiles === mpBatch.files && !proof?.hasIssue) rows.push({state:'diff',label:'Товарные строки',
            note:'Сверьте магазины, количество доставок и сумму продаж в заказах и реализации.'});
          if (ymForm.dataset.ymReading) rows.push({state:'pending',label:'Документы',note:'Читаем документы…'});
          else if (proof?.hasIssue) rows.push({state:'pending',label:'Документы',note:'Откройте сообщения рядом с загруженными документами.'});
        } else if (!error && mp === 'OZON' && groupFiles[mp].every(file => file.sourceTotal != null)) {
          const reference = groupFiles[mp].reduce((sum,file) => sum + file.sourceTotal,0);
          const calculated = values.revenue - values.fees;
          const difference = Math.abs(verificationCents(calculated) - verificationCents(reference));
          rows.push({key:'fees',label:'Начисления Ozon',state:difference <= 1 ? 'match' : 'diff',note:difference <= 1 ? `Итог по файлу ${formatReportAmount(reference)}.` :
            `По выручке и услугам ${formatReportAmount(calculated)}, в файле ${formatReportAmount(reference)}. Разница ${formatReportAmount(difference/100)}.`});
        }
        if (mp === 'WB') {
          const label = 'К перечислению · Wildberries';
          if (invalidWbReference) rows.push({state:'pending',label,note:'Введите сумму в рублях, до двух знаков после запятой.'});
          else if (wbReference == null) rows.push({state:'pending',label,note:'Добавьте отчёт WB для сверки или введите итог из кабинета в поле выше.'});
          else if (!error) rows.push({...amountCheck('expectedPayout',label,values.expectedPayout,wbReference,tradeReferences.WB?.amount === wbReference ? 'По документам WB' : 'В кабинете WB'),referenceLabel:'Взять итог WB'});
        }
        if (!error && values.expectedPayout == null && mp !== 'WB' && !(isYm && editor)) {
          rows.push({state:'pending',key:'expectedPayout',label:'К перечислению',note:'Возьмите сумму из финансового отчёта.'});
        }
        if (isYm && ymUndatedItems) rows.push({state:'pending',label:'Даты товаров',note:'В исходном файле есть операции без даты.'});
        if (unknownCosts.some(item => item.startsWith(mp + ':'))) rows.push({state:'pending',label:'Себестоимость',note:'Проверьте товары из списка ниже.'});
        if (overlappingMarkets.includes(mp) || (isYm && ymHistory.blocked)) {
          rows.push({state:'pending',label:'Реестр',note:'Проверьте ранее сохранённые отчёты за этот месяц.'});
        }
        const checks = box.querySelector(`[data-draft-checks="${mp}"]`);
        showMarketplaceDraftChecks(checks,rows,editor);
      }
      for (const form of forms) {
        const {error,amounts} = byMarketplace.get(form.dataset.documentDraft);
        const notice = form.querySelector('[data-ym-doc-error]');
        notice.textContent = error || '';
        notice.hidden = !error;
        form.querySelector('[data-ym-doc-preview]').textContent = amounts?.fees != null
          ? `В учёт пойдёт ${formatReportAmount(amounts.fees)} расходов по документам.` : '';
      }
      const replacesServices = ymAmounts?.fees != null;
      const missingFile = box.querySelector('[data-ym-missing-file]');
      if (missingFile) missingFile.hidden = replacesServices;
      const undatedFees = box.querySelector('[data-ym-undated-fees]');
      if (undatedFees) undatedFees.hidden = replacesServices;
      const comparison = box.querySelector('[data-ym-raw-comparison]');
      if (comparison) comparison.hidden = replacesServices && ymAmounts.expectedPayout != null;
      saveButton.disabled = ymHistory.blocked || !!ymForm?.dataset.ymReading || Boolean(mpBatch.readingReferences || replacement?.saving || ymIssue) ||
        (missingMarketFile && !replacesServices) || invalidWbReference || [...byMarketplace.values()].some(result => result.error);
    };
    if (wbPayoutField) wbPayoutField.oninput = () => {
      mpBatch.wbPayoutInput = wbPayoutField.value;
      updateDocuments();
    };
    for (const form of forms) {
      const marketplace = form.dataset.documentDraft;
      form.ontoggle = () => { if (form.isConnected) openDocumentForms[marketplace] = form.open; };
      form.oninput = () => {
        documentInputs[marketplace] = documentFormValues(form);
        if (marketplace === 'YM') mpBatch.ymPdfContracts = {ymFeesContract:form.dataset.ymFeesContract,ymAgentContract:form.dataset.ymAgentContract};
        updateDocuments();
      };
      if (marketplace !== 'YM') {
        const source = mpBatch.references?.[marketplace];
        const status = form.querySelector('[data-ym-pdf-status]');
        const picker = form.querySelector('[data-ym-pdf-picker]');
        picker.disabled = Boolean(mpBatch.readingReferences);
        const listed = source?.records.map(record => `${record.label} · ${formatReportAmount(record.value)}`) || [];
        const warnings = source?.warnings || [];
        status.textContent = (mpBatch.readingReferences ? ['Читаем документы…'] : [...listed,...warnings]).join('\n');
        status.hidden = !status.textContent;
        bindMarketplaceDocumentPicker(form,files=>fillMarketplaceReferences(mpBatch,files,{market:marketplace,period:reportMonth,org:mpBatch.org}));
      }
    }
    if (ymForm) {
      ymForm.ymPdfProof = mpBatch.ymPdfProof ||= {amounts:{}};
      if (mpBatch.ymReferenceNotice) {
        const status = ymForm.querySelector('[data-ym-pdf-status]');
        status.textContent = mpBatch.ymReferenceNotice;
        status.hidden = false;
      }
      ymForm.dataset.ymSold = grp.YM.sQty;
      ymForm.dataset.ymReturned = grp.YM.rQty;
      for (const [key,value] of Object.entries(mpBatch.ymPdfContracts || {})) {
        if (value) ymForm.dataset[key] = value;
      }
      ymForm.addEventListener('ym-pdf-state',updateDocuments);
      bindMarketplaceDocumentPicker(ymForm,files=>fillYmPdfAmounts(ymForm,files,{period:reportMonth,org:mpBatch.org}));
    }
    updateDocuments();
    const selections = mpBatch.productSelections ||= new Map();
    const variantSelections = mpBatch.variantSelections ||= new Map();
    for (const [index,select] of [...box.querySelectorAll('[data-variant-review]')].entries()) {
      const {key} = variantReview[index];
      const choice = variantSelections.get(key);
      if ([...select.options].some(option=>option.value===choice)) select.value = choice;
      select.onchange = () => variantSelections.set(key,select.value);
    }
    const selectors=[...box.querySelectorAll('[data-product-review]')];
    const newFolderFields=[...box.querySelectorAll('[data-new-product]')];
    const progress = box.querySelector('[data-product-progress]');
    const productChoices = [...box.querySelectorAll('[data-product-choice]')];
    const updateProductChoices = () => {
      let ready = 0;
      for (const [index, select] of selectors.entries()) {
        const choice = select.value;
        const article = newFolderFields[index].querySelector('input').value.trim();
        const note = productChoices[index];
        const statements = {new:article ? 'Новая папка: ' + article : '',keep:'Товар останется отдельно.',hide:'Сумма останется в общих итогах.'};
        const text = choice.startsWith('folder:') ? 'Папка выбрана: ' + select.selectedOptions[0].textContent : (statements[choice] || '');
        note.hidden = !text;
        note.textContent = text;
        if (text) ready++;
      }
      if (progress) {
        progress.className = 'badge ' + (ready === selectors.length ? 'badge-green' : 'badge-amber');
        progress.textContent = `Выбрано ${ready} из ${selectors.length}`;
      }
    };
    selectors.forEach((select, index) => {
      const key = unresolved[index].key;
      const field = newFolderFields[index];
      const input = field.querySelector('input');
      const saved = selections.get(key);
      if (saved) {
        const value = saved.folder ? 'folder:' + folderOptions.indexOf(saved.folder) : saved.choice;
        if ([...select.options].some(option => option.value === value)) select.value = value;
        input.value = saved.article;
      }
      const remember = () => {
        field.hidden = select.value !== 'new';
        const folder = select.value.startsWith('folder:') ? folderOptions[Number(select.value.slice(7))] : '';
        selections.set(key, {choice: select.value, folder, article: input.value});
        updateProductChoices();
      };
      select.onchange = remember;
      input.oninput = remember;
      field.hidden = select.value !== 'new';
    });
    if (progress) updateProductChoices();
    saveButton.onclick = async () => {
      if (readingMpFiles || !mpBatch || mpBatch.readingReferences || window.__skosReadOnly || ymForm?.dataset.ymReading || replacement?.saving) return;
      const byMarketplace = checkForms();
      const invalid = [...byMarketplace.values()].find(result => result.error);
      if (invalid) return alert(invalid.error);
      const wbReference = readReportAmount(wbPayoutField?.value) ?? tradeReferences.WB?.amount;
      if (Number.isNaN(wbReference)) return;
      if (missingMarketFile && byMarketplace.get('YM')?.amounts.fees == null) return;
      if (window.db.locked?.[mpBatch.yr + '-' + mpBatch.mo]) return alert('Месяц закрыт!');
      const issue = replacementIssue(byMarketplace.get('YM')?.amounts || {});
      if (issue) return alert(issue);
      const saved = savedReportSources(mpBatch.org,replacement?.report);
      if (mpBatch.files.some(f => saved.has(f.source.hash))) {
        return alert('Один из файлов уже сохранён. Очистите черновик и добавьте только новые файлы.');
      }
      const currentHistory = grp.YM && !replacement ? ymSummaryForDraft() : {summary:null, blocked:false};
      if (currentHistory.blocked || currentHistory.summary !== ymHistory.summary) {
        window.renderMpDraft();
        return alert('Сохранённые отчёты изменились. Проверьте сверку ещё раз.');
      }
      const currentOverlaps = overlaps();
      if (currentOverlaps.some(marketplace => Object.keys(byMarketplace.get(marketplace)?.amounts || {}).length)) {
        window.renderMpDraft();
        return alert('За этот месяц уже есть сохранённый отчёт. Проверьте его в реестре, чтобы итог не задвоился.');
      }
      if (currentOverlaps.length && !confirm('За этот месяц уже есть данные по ' + currentOverlaps.join(', ') +
          '. Подтвердите, что новые файлы не дублируют сохранённые операции и ручные итоги.')) return;
      if (window.__skosReadOnly) return;
      const assignments=new Map(), additions=new Map(), hidden=new Set();
      for (const row of review.values()) {
        if (row.meta.knownFolder && !row.ambiguous && activeModels.has(row.meta.art)) assignments.set(row.key,row.meta.art);
      }
      const names=new Map(folderOptions.map(folder=>[window.normKey(folder),folder]));
      for (const [index,row] of unresolved.entries()) {
        const choice=selectors[index].value;
        if (!choice) {
          selectors[index].closest('details').open = true;
          selectors[index].focus();
          return alert('Выберите папку или действие для указанного товара.');
        }
        if (choice==='hide') hidden.add(row.key);
        if (choice.startsWith('folder:')) assignments.set(row.key,folderOptions[Number(choice.slice(7))]);
        if (choice==='new') {
          const art=window.normStr(newFolderFields[index].querySelector('input').value);
          if (!art) return alert('Укажите артикул новой папки.');
          const key=window.normKey(art);
          if (!names.has(key) && (Object.keys(catalog.reportFolders).some(name=>window.normKey(name)===key) ||
            catalog.byArt.has(key) || catalog.articleLinks.has(window.marketplaceArticleKey(art)))) {
            return alert('Артикул уже есть в справочнике. Выберите модель из списка.');
          }
          const folder=names.get(key) || art;
          if (!names.has(key)) additions.set(folder,row.item.name || folder);
          names.set(key,folder);
          assignments.set(row.key,folder);
        }
      }
      const assignedModels = new Set(assignments.values());
      const currentModels = window.directoryModels(reportMonth,true).filter(model=>!model.arch);
      const usableModels = new Set(currentModels.map(model=>model.art));
      if ([...assignedModels].some(art=>!usableModels.has(art) && !additions.has(art))) {
        window.renderMpDraft();
        return alert('Справочник моделей изменился. Проверьте папки товаров перед сохранением.');
      }
      const variantChoices = new Map([...box.querySelectorAll('[data-variant-review]')].map((select,index)=>[
        variantReview[index].key,select.value
      ]));
      for (const [field,directory] of variantFields) {
        const chosen = variantReview.filter(row=>row.field===field)
          .map(row=>variantChoices.get(row.key)).filter(choice=>choice?.startsWith('existing:'));
        const active = new Set(window.directoryRows(directory,reportMonth).filter(row=>!row.arch).map(row=>row.name));
        if (chosen.some(choice=>!active.has(choice.slice(9)))) {
          window.renderMpDraft();
          return alert('Цвета или размеры в справочнике изменились. Проверьте сопоставления.');
        }
      }
      if (replacement) {
        const oldSold = replacement.report.sQty;
        const coverage = oldSold != null && Number(oldSold) !== grp.YM.sQty
          ? `\nДоставок в реестре ${oldSold}, после замены ${grp.YM.sQty}. Проверьте, что в файлах все магазины этого отчёта.` : '';
        if (!confirm(`Заменить выбранный отчёт Яндекс Маркета за ${reportMonth} и его товарные строки?${coverage}`)) return;
      }
      if (!replacement && mpBatch.shop &&
        !Object.keys(grp).every(market=>window.marketplaceShopsFor?.(mpBatch.org,market).some(row=>row.id===mpBatch.shop))) {
        return alert('Магазин закрыт или относится к другой площадке.');
      }
      const writeDraft = () => {
        const store = window.ensureStore();
        if (replacement) {
          window.db.itemSales = (window.db.itemSales || []).filter(item => !sameReportItem(item,replacement.report));
          delete store.marketplaceDirectorChecks?.[JSON.stringify([reportMonth,mpBatch.org,'YM'])];
        }
        for (const model of currentModels) {
          if (!model.dirExists && assignedModels.has(model.art)) {
            window.updateDirectoryRecord(store.directoryModels[model.art],reportMonth,{exists:true});
          }
        }
        if (additions.size) {
          store.reportProductFolders = Object.fromEntries([...Object.entries(store.reportProductFolders || {}),...additions]);
          for (const [art,name] of additions) {
            const row = {name};
            window.updateDirectoryRecord(row,reportMonth,{exists:true},true);
            store.directoryModels = {...store.directoryModels,[art]:row};
          }
        }
        const explicitAssignments = unresolved.flatMap(({key})=>assignments.has(key) ? [[key,assignments.get(key)]] : []);
        if (explicitAssignments.length) {
          store.marketArticleLinks = Object.fromEntries([...Object.entries(store.marketArticleLinks || {}),...explicitAssignments]);
        }
        const index=window.buildSkuIndex(reportMonth);
        const reviewedKeys=new Set(unresolved.map(row=>row.key));
        const barcodes=new Map((window.db.skus || []).map(row=>[window.normStr(row.bc),row]));
        const rate=window.getAccountingRate(reportMonth);
        const writtenAliases = new Set();
        const registeredVariants = new Map(variantFields.map(([field,directory]) => {
          const sources = store.customDictFolders.filter(folder=>window.directoryPurpose(folder,reportMonth) === directory)
            .flatMap(folder=>store[folder.key] || []);
          return [field,new Set([...store[directory],...sources].map(row=>normalizeMarketVariant(row.name,field)))];
        }));
        for (const group of Object.values(grp)) {
          for (const item of group.items) {
            const key=marketProductKey(group.mp,item.bc,item.art,item.name);
            if (hidden.has(key)) item.omitFromProducts=true;
            const art=assignments.get(key);
            const original=window.resolveMarketplaceMeta(catalog,item.bc,item.art,item.name,item.size,group.mp);
            const meta=window.resolveMarketplaceMeta(index,item.bc,item.art,item.name,item.size,group.mp,reportMonth,art);
            if (item.sQty || item.rQty) {
              const variants = variantFields.map(([field,directory])=>({...variantFor(group.mp,item,original,field),directory}));
              for (const {field,directory,known,source,key,archived} of variants) {
                const choice = variantChoices.get(key);
                const target = choice?.startsWith('existing:') ? choice.slice(9) : '';
                item[field] = known || target || source;
                if (art && target && !writtenAliases.has(key)) {
                  const aliases = store.marketVariantAliases ||= {};
                  const previous = aliases[key];
                  const rule = previous || {name:source};
                  window.updateDirectoryRecord(rule,reportMonth,{exists:true,details:{target}},!previous);
                  aliases[key] = rule;
                  writtenAliases.add(key);
                }
                const code = normalizeMarketVariant(item[field],field);
                if (art && code && !archived && !registeredVariants.get(field).has(code)) {
                  const row = {name:item[field]};
                  window.updateDirectoryRecord(row,reportMonth,{exists:true},true);
                  store[directory].push(row);
                  registeredVariants.get(field).add(code);
                }
              }
              item.variantReviewed = true;
            }
            if (!art) continue;
            item.folderArt = art;
            const bc=window.normStr(item.bc);
            if (group.mp==='WB' && (item.sQty || item.rQty) && /^\d{8,14}$/.test(bc)) {
              const sku = barcodes.get(bc);
              if (!sku) {
                const usd = window.directoryModelCost(art,reportMonth) ? 0 : meta.usd;
                const variant = {id:'sku-mp-'+bc,bc,art,name:meta.modelTitle,col:item.color || '—',siz:item.size || '—',
                  usd,isNew:!meta.usd,variantReviewed:true,marketplaceSince:reportMonth};
                window.db.skus.push(variant);
                barcodes.set(bc,variant);
              } else if (sku.art===art && sku.marketplaceSince && sku.marketplaceSince>reportMonth) {
                sku.marketplaceSince = reportMonth;
              }
            }
            if ((item.sQty || item.rQty) && (meta.usd>0 || reviewedKeys.has(key))) {
              const cost=(item.sQty-item.rQty)*(meta.rub ?? meta.usd*rate);
              group.cogs+=cost-window.num(item.cogs);
              item.cogs=cost;
              item.hasCost=meta.usd>0;
            }
          }
        }
        let productionSales = 0;
        Object.values(grp).forEach(g => {
          const summary = g.mp === 'YM' ? currentHistory.summary : null;
          const reportId = replacement?.report.id || summary?.id || 'r_' + Date.now() + '_' + g.mp;
          const {detail,partialDetails} = draftAmounts[g.mp];
          const bo = g.sQty > 0 ? Math.max(0, 100 * (g.sQty - g.rQty) / g.sQty) : null;
          let items = g.items;
          let savedReport = summary;
          if (summary) {
            summary.sources = [...(summary.sources || []), ...g.sources];
            const matchingExpenses = ['com', 'log', 'ads'].every(field => Math.abs(window.num(summary[field]) - g[field]) < 0.005);
            for (const field of ['marketplacePoints', ...(matchingExpenses ? expenseBreakdownFields : [])]) {
              if (summary[field] != null || detail[field] == null) continue;
              summary[field] = detail[field];
              if (partialDetails.includes(field)) (summary.partialDetails ||= []).push(field);
            }
          } else {
            const ozonDetails = g.mp==='OZON' ? Object.fromEntries(['realizationNet','reverseLogistics'].flatMap(field=>{
              const filed = activeFiles.filter(file=>file.mp==='OZON');
              return filed.every(file=>Number.isFinite(file[field])) ?
                [[field,filed.reduce((sum,file)=>sum+verificationCents(file[field]),0)/100]] : [];
            })) : {};
            const report = { id: reportId, per: mpBatch.yr + '-' + mpBatch.mo, org: mpBatch.org, mp: g.mp, ...(mpBatch.shop && {marketplaceShop:mpBatch.shop}), yr: mpBatch.yr, mo: mpBatch.mo, rev: g.rev, ret: g.ret, ads: g.ads, log: g.log, com: g.com, cogs: g.cogs, sQty:g.sQty, rQty:g.rQty, bo, sources: g.sources, ...detail,...ozonDetails,
              ...(partialDetails.length ? {partialDetails} : {}), ...(g.mp === 'YM' && ymPeriodReview ? {ymPeriodReview:true,ymUndatedItems:ymUndatedItems > 0} : {}) };
            const amounts = byMarketplace.get(g.mp)?.amounts;
            if (amounts && Object.keys(amounts).length) items = applyMarketplaceDocuments(report,items,amounts);
            if (g.mp === 'WB' && wbReference != null) report.wbPayoutReference = wbReference;
            if (g.mp === 'OZON' && tradeReferences.OZON?.amount != null) report.marketplacePayoutReference = tradeReferences.OZON.amount;
            const proof = g.mp === 'YM' ? ymForm?.ymPdfProof : null;
            if (proof && (Object.keys(proof.amounts).length || proof.statistics)) report.ymPdfProof = proof;
            if (g.mp === 'YM' && ymShops.length) report.ymShops = ymShops;
            if (replacement) window.db.reports = window.db.reports.map(row => String(row.id) === String(reportId) ? report : row);
            else window.db.reports.unshift(report);
            savedReport = report;
          }
          const stored = [...aggregateMarketplaceItems(items)].map(item=>({
            ...item,repId:reportId,org:mpBatch.org,mp:g.mp,yr:mpBatch.yr,mo:mpBatch.mo,per:mpBatch.yr+'-'+mpBatch.mo
          }));
          for (const item of stored) window.db.itemSales.push(item);
          if (!summary) productionSales += window.allocateMarketplaceProductionLots(savedReport,stored);
        });
        return productionSales;
      };
      let productionSales;
      if (!replacement) productionSales = writeDraft();
      else {
        const original = window.db;
        replacement.saving = true;
        updateDocuments();
        try {
          const next = window.skosClone(original);
          try {
            window.db = next;
            productionSales = writeDraft();
            window.cleanSkus();
          } finally {
            window.db = original;
          }
          try {
            localStorage.setItem(window._CFG.KEY,JSON.stringify(next));
          } catch (error) {
            if (error.name !== 'QuotaExceededError' || !window.archiveSkosImportDraft) throw error;
            const revision = JSON.stringify(original);
            if (!await window.archiveSkosImportDraft(next)) throw error;
            if (window.__skosReadOnly || window.db !== original || JSON.stringify(original) !== revision) {
              throw new Error('База изменилась во время сохранения. Проверьте реестр и повторите замену.');
            }
          }
          Object.assign(original,next);
        } catch (error) {
          replacement.saving = false;
          window.renderMpDraft();
          return alert(error.name === 'QuotaExceededError' ? 'В браузере не хватило места. Отчёт в реестре сохранён в прежнем виде.' :
            'Замена не сохранена. ' + (error.message || 'Повторите попытку.'));
        }
      }
      mpBatch = null; window.renderMpDraft(); window.save(true); window.render();
      alert((replacement ? 'Отчёт Яндекс Маркета заменён.' : '✅ Отчёты сохранены!') + (productionSales ? '\nСебестоимость по партиям: ' + productionSales + ' шт.' : ''));
    };
  };

  const marketplaceRebuildStart = '2026-01';

  window.planMarketplaceReportReset = (data, publishedLocks = {}, legacyOnly = false, manualOnly = false) => {
    const inScope = row => {
      const period = window.reportPeriod(row);
      return Boolean(period) && (legacyOnly ? period < marketplaceRebuildStart : period >= marketplaceRebuildStart) &&
        marketplaceNames.has(String(row.mp).toUpperCase()) &&
        (!manualOnly || !/(?:^|[-_])api(?:$|[-_])|^sync/i.test(String(row.source || '')));
    };
    const locked = row => {
      const period = window.reportPeriod(row);
      return Boolean(data.locked?.[period] ?? publishedLocks?.[period]);
    };
    const allReports = data.reports || [];
    const allItems = data.itemSales || [];
    const linked = new Set(manualOnly ? allItems.filter(row=>row.lotCosts?.length).map(row=>String(reportItemId(row) || '')) : []);
    const existingIds = new Set(allReports.map(row => row.id).filter(Boolean).map(String));
    const removableReports = allReports.filter(row => inScope(row) && !locked(row) && !linked.has(String(row.id)));
    const removed = new Set(removableReports);
    const removableIds = new Set(removableReports.map(row => row.id).filter(Boolean).map(String));
    const removeItem = row => {
      const reportId = String(reportItemId(row) || '');
      return !locked(row) && !(manualOnly && row.lotCosts?.length) &&
        (removableIds.has(reportId) || (!existingIds.has(reportId) && inScope(row)));
    };
    const remainingItems = allItems.filter(row => !removeItem(row));
    const remainingReports = allReports.filter(row => !removed.has(row));
    const lockedPeriods = [...new Set(allReports.filter(row => inScope(row) && locked(row)).map(window.reportPeriod))].sort();
    const linkedReports = allReports.filter(row=>inScope(row) && linked.has(String(row.id))).length;
    return {remainingReports, remainingItems, lockedPeriods, linkedReports, removedReports:removableReports.length,
      removedItems:allItems.length - remainingItems.length};
  };

  window.clearMarketplaceReportsSinceJanuary = async (legacyOnly = false, purgeOldDrafts = false) => {
    if (window.__skosReadOnly || (purgeOldDrafts && window.isSkosCloudOwner?.()!==true)) return;
    const scope = legacyOnly ? 'до 01.01.2026' : 'с января 2026 года';
    const busy = readingMpFiles || mpBatch?.readingReferences || mpBatch?.replacement?.saving || document.querySelector('[data-ym-doc-draft][data-ym-reading]');
    if (busy || (!purgeOldDrafts && window.hasMarketplaceDraft())) {
      return alert('Сначала завершите или отмените текущую загрузку.');
    }
    const currentBatch = mpBatch, currentDocuments = pendingReportDocuments;
    const old = period => /^\d{4}-\d{2}$/.test(period || '') && period < marketplaceRebuildStart;
    const dropBatch = Boolean(purgeOldDrafts && currentBatch && old(currentBatch.yr+'-'+currentBatch.mo));
    const dropDocuments = Boolean(purgeOldDrafts && old(currentDocuments?.period));
    const db = window.db, reports = db.reports, items = db.itemSales;
    const {remainingReports,remainingItems,lockedPeriods,linkedReports,removedReports,removedItems} = window.planMarketplaceReportReset(db, {}, legacyOnly, purgeOldDrafts);
    const kept = new Set(remainingItems);
    if ((window.db.itemSales || []).some(row=>row.lotCosts?.length && !kept.has(row))) {
      return alert('В отчётах есть складские списания. Снимите привязки партий перед очисткой.');
    }
    const closedNotice = (lockedPeriods.length ? '\nЗакрытые периоды будут пропущены: ' + lockedPeriods.join(', ') + '.' : '') +
      (linkedReports ? '\nОтчёты с привязками к партиям будут пропущены: '+linkedReports+'.' : '');
    if (!removedReports && !removedItems && !dropBatch && !dropDocuments) {
      return alert('В открытых периодах ' + scope + ' нет отчётов МП для очистки.' + closedNotice);
    }
    if (!confirm('Удалить '+(purgeOldDrafts ? 'ручные ' : '')+'отчёты МП из рабочей базы ' + scope + '?\n' +
      'Отчёты WB, Ozon и Яндекс Маркета: ' + removedReports + '. Товарные строки: ' + removedItems + '.' +
      (dropBatch || dropDocuments ? '\nСтарые незавершённые загрузки будут очищены.' : '') + closedNotice +
      (removedReports || removedItems ? '\nSKOS скачает резервную копию. Кнопка «Облако» опубликует текущую базу и сохранит предыдущую версию в архиве.' : ''))) return;
    if (removedReports || removedItems) try {
      // Use the normal backup format so the owner can recover with the existing backup importer.
      const {cloud,tab,...data} = window.db;
      const backup = new Blob([JSON.stringify(window.skosCloudVersions.portable({schema:1,data,folderNames:window.getFolderNames()}))], {type:'application/json;charset=utf-8'});
      window.skosDownload(backup, 'SKOS-до-перезагрузки-МП-' + window.today() + '.json');
      const next = {...db,reports:remainingReports,itemSales:remainingItems};
      try {
        localStorage.setItem(window._CFG.KEY, JSON.stringify(next));
      } catch (error) {
        if (!purgeOldDrafts || error.name!=='QuotaExceededError' || !await window.archiveSkosImportDraft?.(next)) throw error;
      }
      if (window.db!==db || db.reports!==reports || db.itemSales!==items || window.__skosReadOnly) {
        return alert('База обновилась. Повторите очистку.');
      }
      db.reports = remainingReports;
      db.itemSales = remainingItems;
      if (purgeOldDrafts) window.saveMarketplaceResetDraft?.();
      else window.save(true);
    } catch (error) {
      return alert('Не удалось подготовить копию или сохранить черновик. Отчёты не удалены.');
    }
    if (dropBatch && mpBatch===currentBatch) {
      mpBatch = null;
      document.getElementById('report-import-help').hidden = true;
      window.renderMpDraft();
    }
    if (dropDocuments && pendingReportDocuments===currentDocuments) {
      pendingReportDocuments = null;
      document.getElementById('report-pdf-pending').hidden = true;
    }
    window.render();
    alert('Очистка завершена. Для публикации рабочей базы нажмите «Облако» на Сводке.' + closedNotice);
  };

  window.deleteReport = id => {
    if (window.__skosReadOnly) return;
    const report = (window.db.reports || []).find(row=>row.id===id);
    if (!report) return;
    if (window.db.locked?.[window.reportPeriod(report)]) return alert('Месяц закрыт!');
    if (window.productionReportLinks().get(String(id))) return alert('Снимите привязки партий перед удалением отчёта.');
    if (!confirm('Удалить отчёт и связанные товарные строки?')) return;
    window.db.reports=window.db.reports.filter(row=>row.id!==id);
    window.db.itemSales=(window.db.itemSales || []).filter(row=>(row.repId || row.rId || row.reportId)!==id);
    window.save(true);
    window.renderRepTab();
  };
  const manualReportFields = [
    ['rev','Выручка после возвратов (₽)'],['ret','Возвраты (₽)'],
    ['ads','Реклама и выкупы (₽)'],['log','Логистика (₽)'],
    ['com','Комиссия и услуги (₽)'],['cogs','Себестоимость (₽)','cog'],
    ['expectedPayout','Начислено к перечислению (₽)','payout'],
    ['bo','Выкуп (%)'],['sQty','Продано до возвратов (шт.)','sold'],['rQty','Возвращено (шт.)','returned']
  ];
  const manualReportDetails = [
    ['storage','Хранение отдельно (₽)'],['penalties','Штрафы отдельно (₽)'],
    ['advertising','Реклама отдельно (₽)'],['commission','Комиссия отдельно (₽)'],['otherExpenses','Прочие расходы отдельно (₽)']
  ];
  function readManualReportFields(values) {
    const amounts = {};
    for (const [key,label] of [...manualReportFields,...manualReportDetails,
      ['wbPayoutReference','Итого к оплате в кабинете WB (₽)']]) {
      if (!Object.hasOwn(values,key)) continue;
      const count = key==='sQty' || key==='rQty';
      const raw = String(values[key] ?? '').trim();
      const cleanCount = raw.replace(/\s/gu,'');
      const amount = count && raw ? (/^\d+$/u.test(cleanCount) ? Number(cleanCount) : NaN) : readReportAmount(raw);
      if (amount!=null && (count ? !Number.isSafeInteger(amount) : !Number.isFinite(amount))) {
        return {field:key,error:'«'+label+'». '+(count ? 'Введите целое неотрицательное количество.' :
          'Введите число с точностью до двух знаков после запятой.')};
      }
      if (key==='bo' && (amount<0 || amount>100)) return {field:key,error:'Выкуп должен быть от 0 до 100%.'};
      amounts[key] = amount;
    }
    return {amounts};
  }

  function syncEditedManualDocuments(report,amounts) {
    const key = report.mp==='YM' ? 'ymDocuments' : 'marketDocumentAmounts';
    if (!report[key]) return;
    const document = {...report[key]};
    const apply = (name,value)=>{
      if (value==null) delete document[name];
      else document[name] = value;
    };
    for (const [field,name] of [['rev','revenue'],['ret','returns'],['expectedPayout','expectedPayout'],
      ['log','log'],['ads','ads'],['storage','storage'],['penalties','penalties'],['commission','commission']]) {
      if (Object.hasOwn(amounts,field) && amounts[field]!==report[field] && (field==='rev' || Object.hasOwn(document,name))) {
        apply(name,amounts[field]);
      }
    }
    if (document.fees!=null && ['com','log','ads'].some(field=>Object.hasOwn(amounts,field) && amounts[field]!==report[field])) {
      const expenses = ['com','log','ads'].map(field=>executiveAmount(Object.hasOwn(amounts,field) ? amounts[field] : report[field]));
      apply('fees',expenses.every(Number.isSafeInteger) ? expenses.reduce((total,amount)=>total+amount,0)/100 : null);
    }
    report[key] = document;
  }

  window.editReportRow = id => {
    if (window.__skosReadOnly) return;
    const report = (window.db.reports || []).find(row => row.id === id);
    if (!report) return;
    if (window.db.locked?.[window.reportPeriod(report)]) return alert('Месяц закрыт!');
    const fields = [['rev','Выручка'],['ret','Возвраты'],['ads','Реклама'],
      ['log','Логистика'],['com','Комиссия и услуги'],['cogs','Себестоимость']]
      .filter(([key])=>key!=='cogs' || !window.productionReportLinks().get(String(id)));
    const detailLabels = ['Хранение отдельно', 'Штрафы отдельно', 'Реклама отдельно', 'Комиссия отдельно', 'Прочие расходы отдельно', 'Ожидаем к оплате'];
    const wbReference = report.mp === 'WB' ? [['wbPayoutReference','Итого к оплате в кабинете WB (для сверки), ₽',report.wbPayoutReference ?? '','optional']] : [];
    const warehouseScheme = report.mp==='YM' ? 'FBY' : 'FBO';
    const reportScheme = report.source==='marketplace-api' ? [] : [['scheme','Схема, если весь отчёт относится к ней',
      report.scheme || 'ALL',()=>[['ALL','Общий отчёт'],[warehouseScheme,warehouseScheme],['FBS','FBS']]]];
    if (isManualMarketplaceReport(report)) {
      const linkedCost = window.productionReportLinks().get(String(id));
      const entry = [...manualReportFields,...manualReportDetails].filter(([key])=>key!=='cogs' || !linkedCost);
      window.editJournalRecord('Редактировать итоги отчёта', [...entry.map(([key,label])=>[key,label,report[key] ?? '','optional']),
        ...wbReference,...reportScheme],values=>{
        if (!window.db.reports.includes(report)) return 'Отчёт обновился. Откройте его снова.';
        if (window.db.locked?.[window.reportPeriod(report)]) return 'Месяц закрыт.';
        const {amounts,error} = readManualReportFields(values);
        if (error) return error;
        if (Object.hasOwn(amounts,'cogs') && amounts.cogs!==report.cogs && window.productionReportLinks().get(String(id))) {
          return 'Себестоимость связана с партиями.';
        }
        if (!entry.some(([key])=>(Object.hasOwn(amounts,key) ? amounts[key] : report[key])!=null) &&
            !(linkedCost && report.cogs!=null)) return 'Внесите хотя бы один показатель из отчёта.';
        syncEditedManualDocuments(report,amounts);
        if (Object.hasOwn(amounts,'rev') && amounts.rev!==report.rev && Object.hasOwn(report,'realizationNet')) {
          report.realizationNet = amounts.rev;
        }
        if (Object.hasOwn(amounts,'ret') && amounts.ret!==report.ret && Object.hasOwn(report,'realizationReturns')) {
          report.realizationReturns = amounts.ret;
        }
        if (report.partialDetails) report.partialDetails = report.partialDetails.filter(field=>amounts[field]==null);
        Object.assign(report,amounts,{source:'manual'});
        if (values.scheme==='ALL') delete report.scheme;
        else if (values.scheme) report.scheme = values.scheme;
        window.save(true);
        window.renderRepTab();
      });
      return;
    }
    window.editJournalRecord('Редактировать итоги отчёта', [...fields.map(([name, label]) =>
      [name, label + ', ₽', report[name] ?? 0, 'number']), ...marketplaceDetailFields.map((name, index) =>
      [name, detailLabels[index] + ' (пусто, если нет данных), ₽', report[name] ?? '', 'optional']), ...wbReference,...reportScheme], values => {
      if (!window.db.reports.includes(report)) return 'Отчёт обновился. Откройте его снова.';
      if (window.db.locked?.[window.reportPeriod(report)]) return 'Месяц закрыт.';
      if (report.mp === 'WB') {
        values.wbPayoutReference = readReportAmount(values.wbPayoutReference);
        if (Number.isNaN(values.wbPayoutReference)) return 'Итог WB: введите сумму в рублях, до двух знаков после запятой.';
      }
      for (const field of marketplaceDetailFields) {
        const raw = values[field].trim().replace(/\s/g, '').replace(',', '.');
        if (raw && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) return 'Укажите сумму в рублях или оставьте поле пустым.';
        values[field] = raw ? Number(raw) : null;
      }
      if (values.cogs!=null && window.productionReportLinks().get(String(id))) return 'Себестоимость связана с партиями.';
      if (report.partialDetails) {
        report.partialDetails = report.partialDetails.filter(field => !(field in values) || values[field] === report[field]);
      }
      Object.assign(report, values);
      if (report.scheme==='ALL') delete report.scheme;
      if (report.source==='marketplace-api') report.apiEdited = true;
      window.save(true);
      window.renderRepTab();
    });
  };
  window.saveMan = e => {
    e.preventDefault();
    if (window.__skosReadOnly) return;
    const get = id => document.getElementById('mn-' + id).value;
    const [org, mp, yr, mo] = ['org', 'mp', 'yr', 'mo'].map(get);
    const shop = get('shop'), per = yr+'-'+mo;
    const entered = Object.fromEntries(manualReportFields.map(([key,_label,field])=>[key,get(field ?? key)]));
    const {amounts,error,field:invalid} = readManualReportFields(entered);
    if (error) {
      const field = manualReportFields.find(row=>row[0]===invalid)?.[2] ?? invalid;
      alert(error);
      document.getElementById('mn-'+field).focus();
      return;
    }
    if (!org || !marketplaceNames.has(mp) || !isAccountingMonth(per)) return alert('Выберите юрлицо, площадку и месяц.');
    if (Object.values(amounts).every(amount=>amount==null)) return alert('Внесите хотя бы один показатель из отчёта.');
    if (shop && !window.marketplaceShopsFor?.(org,mp).some(row=>row.id===shop)) return alert('Магазин закрыт или недоступен.');
    if (window.db.locked?.[per]) return alert('Месяц закрыт!');
    const scope = window.marketplaceFinanceScope;
    const legalEntity = scope.aggregateLegalEntities([...(window.db.orgs || []),...window.directoryRows('orgs',per)]);
    if ((window.db.reports || []).some(report=>window.reportPeriod(report)===per &&
        legalEntity(report.org)===legalEntity(org) && scope.marketplace(report.mp)===mp) &&
        !confirm('За этот аккаунт, площадку и месяц уже есть отчёт. Добавить отдельный ручной итог?')) return;
    window.db.reports.unshift({id:'r_'+crypto.randomUUID(),source:'manual',org,mp,yr,mo,per,
      ...(shop && {marketplaceShop:shop}),...amounts});
    window.save(true);
    window.closeModals();
    window.render();
  };
  function mountReportUpload() {
    const draft = document.getElementById('map-box');
    if (!draft || document.getElementById('skos-report-upload')) return;
    const panel = document.createElement('div');
    panel.id = 'skos-report-upload';
    panel.setAttribute('data-owner-action','');
    panel.style.cssText = 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;padding:14px;margin:10px 0;border:2px dashed #93c5fd;border-radius:10px;background:#f8faff';
    panel.innerHTML = '<div><strong>Перетащите файлы отчёта сюда</strong><div style="font-size:12px;margin-top:4px">ZIP, Excel, CSV, PDF и Word можно загрузить вместе за один аккаунт и месяц.</div></div><button type="button" class="btn btn-primary">Выбрать файлы</button><input type="file" accept=".xlsx,.xls,.csv,.pdf,.zip,.docx,.doc" multiple hidden>';
    const input = panel.querySelector('input');
    panel.querySelector('button').onclick = () => input.click();
    document.querySelector('[data-report-map-next]').onclick = () => {
      document.getElementById('up-review-columns').checked = true;
      input.click();
    };
    document.querySelector('[data-clear-pending-pdfs]').onclick = () => {
      pendingReportDocuments = null;
      document.getElementById('report-pdf-pending').hidden = true;
    };
    document.querySelector('[data-cancel-replacement]').onclick = clearMarketplaceDraft;
    input.onchange = event => window.onRepFile(event);
    panel.ondragover = event => {
      if (!Array.from(event.dataTransfer.types).includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      panel.style.borderColor = '#2563eb';
    };
    panel.ondragleave = event => {
      if (!panel.contains(event.relatedTarget)) panel.style.borderColor = '#93c5fd';
    };
    panel.ondrop = event => {
      event.preventDefault();
      panel.style.borderColor = '#93c5fd';
      const files = Array.from(event.dataTransfer.files);
      if (files.length) window.onRepFile({target: {files, value: ''}});
    };
    draft.before(panel);
  }

  window.renderRepTab = () => {
    if (!window.__skosReadOnly) mountReportUpload();
    const reports = window.db.reports || [];
    const states = [
      ['period','Все периоды',reports.map(report=>window.reportPeriod(report)),value=>value],
      ['org','Все аккаунты',reports.map(report=>report.org),value=>window.directoryName('orgs',value)],
      ['market','Все площадки',reports.map(report=>report.mp),value=>({WB:'Wildberries',OZON:'Ozon',YM:'Яндекс Маркет'})[value] || value]
    ];
    const filters = {};
    for (const [key,label,values,title] of states) {
      const select = document.getElementById('report-view-'+key);
      const previous = window.loadViewFilter(select.id,'');
      const options = [...new Set(values.filter(Boolean))].sort((a,b)=>key==='period' ? b.localeCompare(a) : title(a).localeCompare(title(b),'ru'));
      select.replaceChildren(new Option(label,''),...options.map(value=>new Option(title(value),value)));
      if (options.includes(previous)) select.value = previous;
      filters[key] = select.value;
      select.onchange = () => {
        window.saveViewFilter(select.id,select.value);
        window.renderRepTab();
      };
    }
    document.getElementById('report-month-review').onclick = () =>
      window.openMonthReconciliation(filters.period || document.getElementById('up-yr').value+'-'+document.getElementById('up-mo').value);
    const reps = reports.filter(report=>(!filters.period || filters.period===window.reportPeriod(report)) &&
      (!filters.org || filters.org===report.org) && (!filters.market || filters.market===report.mp));
    const [year='ALL',month='ALL'] = filters.period ? filters.period.split('-') : [];
    const overview = document.getElementById('director-checks');
    if (overview) {
      const scope = {year,month,org:filters.org || 'ALL',market:filters.market || 'ALL',scheme:'ALL'};
      const finance = createExecutiveFinance(scope);
      const eligible = finance.scopedReports(year,month,scope.market);
      const calculated = finance.read(scope);
      renderDirectorChecks(overview,directorReportChecks(reps,year,month,scope.org,scope.market,undefined,
        report=>finance.readCost(finance.normalizeReport(report)).incomplete),year,month);
      const omitted = reps.filter(report=>!eligible.includes(finance.normalizeReport(report)));
      const notes = [];
      const unresolved = omitted.filter(report=>!window.reportPeriod(report)).length;
      if (unresolved) notes.push('Отчётов без однозначного периода: '+unresolved+'.');
      if (omitted.length>unresolved) notes.push('Отчётов вне расчёта «Сводки» и ОПиУ: '+(omitted.length-unresolved)+
        '. Проверьте суммы реализации и пересекающиеся отчёты.');
      if (calculated?.coverage.ambiguous) notes.push('Отчётов без однозначного кабинета рядом с отчётами магазинов: '+
        calculated.coverage.ambiguous+'. Уточните кабинет и состав операций в реестре.');
      if (calculated?.coverage.financePending) notes.push('В расчёт вошли доступные суммы по незакрытым отчётам.');
      if (calculated?.metric?.taxReserveMonths) notes.push('Резерв налога 6%: '+formatReportAmount(calculated.metric.taxReserve)+'.');
      if (calculated?.metric?.chargeIncomplete && calculated.metric.available) notes.push('Для расчёта чистой прибыли не хватает данных о налогах или расходах юрлица.');
      const diagnostic = document.createElement('div');
      diagnostic.className = 'section-hint';
      diagnostic.textContent = notes.join(' ');
      if (notes.length) overview.querySelector('summary').after(diagnostic);
      const history = document.getElementById('report-order-history');
      const renderHistory = ()=>{
        if (!history.open) return;
        window.renderMarketplaceFunnel?.(scope,calculated?.stats,Boolean(calculated?.coverage.missing),Boolean(calculated?.coverage.available));
        const orders = window.marketplaceOrderReconciliation?.({...scope,includeRows:false});
        const payout = window.marketplacePayoutReconciliation?.(scope);
        const coverage = calculated?.coverage || {};
        const data = dashboardReconciliationData(scope,finance.closedReports(year,month,scope.market),
          {...coverage,missing:coverage.missing || coverage.financePending},orders,finance.readSales,payout);
        if (!data) return;
        const reconciliation = document.getElementById('report-reconciliation-details');
        window.skosSummaryReconciliation.renderSummaryReconciliation(reconciliation,{
          sections:data.sections.filter(section=>section.id!=='orders')
        });
        const difference = data.sections.find(section=>section.id==='revenue')?.rows[0];
        if (Math.abs(difference?.deltaPercent ?? 0)>1) {
          const warning = document.createElement('p');
          warning.className = 'section-hint';
          warning.textContent = (difference.deltaPartial ? 'Разница по доступным данным: ' : 'Расхождение с финансовым отчётом: ')+
            formatReportAmount(Math.abs(difference.delta))+' · проверьте загрузку отчётов FBO/FBS.';
          reconciliation.prepend(warning);
        }
      };
      history.ontoggle = renderHistory;
      renderHistory();
    }
    const cnt = document.getElementById('rep-cnt'), tb = document.getElementById('tb-reps');
    if (cnt) cnt.textContent = reps.length+(reps.length===reports.length?' отчётов':' из '+reports.length);
    const lotReports = window.hasProductionLots() ? window.productionReportLinks() : new Map();
    const {esc} = window;
    const rowHtml = report => {
      const period = window.reportPeriod(report);
      const money = window.marketplaceReportFinance(report);
      const sales = marketplaceSalesAmounts(report,money);
      const revenue = money.revenue==null ? null : money.revenue/100;
      const profit = money.profit==null ? null : money.profit/100;
      const shown = cents=>cents==null ? '—' : formatReportAmount(cents/100);
      const cell = cents=>cents==null ? shown(cents) : shown(cents)+financialShare(cents/100,revenue);
      const buyout = money.manualBuyoutPercent==null ? '' :
        `<small class="market-report-amount">Выкуп вручную ${reportAmountFormat.format(money.manualBuyoutPercent)} %</small>`;
      const correction = [sales.net,sales.gross,sales.returned].every(Number.isSafeInteger) ?
        sales.net-sales.gross+sales.returned : null;
      const title = money.discounts || money.reconciliation
        ? ` title="${esc('Исходная выручка '+formatReportAmount(money.sourceRevenue/100)+' · Баллы и скидки '+formatReportAmount(money.discounts/100)+' · Сверка с начислениями '+formatReportAmount(money.reconciliation/100))}"` : '';
      const lotAction = report.source!=='sheets-2026' && lotReports.has(String(report.id))
        ? `<button class="btn" type="button" data-view-action data-production-report="${esc(report.id)}">Партии продаж</button>` : '';
      return `<tr><td>${esc(period)}</td><td class="bold">${esc(window.directoryName('orgs',report.org,period))}</td>
        <td><span class="badge badge-blue">${esc(report.mp)}</span></td>
        <td class="num">${shown(sales.gross)}</td><td class="num text-red">${shown(sales.returned)}${sales.returned==null ? '' : financialShare(sales.returned,sales.gross)}</td>
        <td class="num"${title}>${shown(correction)}</td>
        <td class="num bold">${shown(money.revenue)}${buyout}</td><td class="num">${cell(money.ads)}</td><td class="num">${cell(money.log)}</td>
        <td class="num">${cell(money.com)}</td><td class="num">${cell(money.cogs)}</td>
        <td class="num">${money.recorded ? payoutFormat.format(money.payout/100)+financialShare(money.payout/100,revenue) : '—'}</td>
        <td class="num bold ${profit==null ? '' : profit>=0 ? 'text-green' : 'text-red'}">${cell(money.profit)}</td><td style="white-space:nowrap">
        <button class="btn" type="button" data-owner-action data-edit-report="${esc(report.id)}">Редактировать</button>
        ${report.mp === 'YM' ? `<button class="btn" type="button" data-owner-action data-ym-edit="${esc(report.id)}">По документам</button>
          ${window.db.locked?.[period] ? '' : `<button class="btn" type="button" data-owner-action data-ym-replace="${esc(report.id)}">Заменить отчёт ЯМ</button>`}` : ''}
        ${lotAction}<button class="btn btn-danger" type="button" data-owner-action data-delete-report="${esc(report.id)}">Удалить</button></td></tr>`;
    };
    if (!tb) return;
    const sorted = reps.length>200 ? [...reps].sort((a,b)=>window.reportPeriod(b).localeCompare(window.reportPeriod(a))) : reps;
    window.paginateRows(document.getElementById('reports-pagination'),sorted,page=>{
      tb.innerHTML = page.length ? page.map(rowHtml).join('') :
        '<tr><td colspan="14" style="text-align:center;padding:16px">Нет отчётов по выбранным фильтрам</td></tr>';
      delete tb.dataset.journalGrouped;
      window.groupSkosReportsPage?.(tb.closest('table'));
    });
    const actions = [
      ['production-report',window.openProductionReportLink],['edit-report',window.editReportRow],['ym-edit',openYmDocumentEditor],
      ['ym-replace',startYmReplacement],['delete-report',window.deleteReport]
    ];
    tb.onclick = event=>{
      const button = event.target.closest('button');
      if (!button) return;
      for (const [attribute,action] of actions) {
        const id = button.getAttribute('data-'+attribute);
        if (id===null) continue;
        action(id);
        break;
      }
    };
  };
  /* === Часть 9А: Каталог товаров по 32 папкам и поиск === */
  window.renderSkuTab = function (filterQ) {
    const tabSku = document.getElementById('tab-sku'); if (!tabSku || !window.db) return;
    Array.from(tabSku.children).forEach(ch => { if (ch !== tabSku.firstElementChild && ch.id !== 'skos-folders-wrap') ch.classList.add('hidden'); });
    let wrap = document.getElementById('skos-folders-wrap');
    if (!wrap) { wrap = document.createElement('div'); wrap.id = 'skos-folders-wrap'; wrap.className = 'card'; tabSku.appendChild(wrap); }

    const q = (filterQ !== undefined ? filterQ : (document.getElementById('sku-q')?.value || '')).trim().toLowerCase();
    const period = window.directoryEditingMonth();
    const rate = window.getAccountingRate(period), fNames = window.getFolderNames(), folders = Object.create(null);
    const models = new Map(window.directoryModels(period).map(row=>[row.art,row]));
    const modelName = (art,title) => models.has(art) ? window.directoryModelCaption(models.get(art)) : title;
    const matchesModel = (art,title) => [art,modelName(art,title)].some(value=>value?.toLocaleLowerCase('ru').includes(q));
    const skuCost = sku => window.directoryModelRubCost(window.canonicalDirectoryModel(sku.art),period) ??
      (window.directoryModelCost(window.canonicalDirectoryModel(sku.art),period) ?? window.num(sku.usd)) * rate;
    const modelButton = art => models.has(art)
      ? `<button type="button" class="btn" data-sku-model-card="${window.esc(art)}">Карточка модели</button>` : '';
    const ymAliases = new Map();
    for (const link of Object.values(window.db.erp?.ymArticleLinks || {})) {
      if (!link?.article || !link.sku) continue;
      if (!ymAliases.has(link.article)) ymAliases.set(link.article,[]);
      ymAliases.get(link.article).push(link.sku);
    }
    (window.db.skus || []).forEach(s => {
      if (s.marketplaceSince && s.marketplaceSince>period) return;
      const fKey = window.canonicalDirectoryModel(window.normStr(s.art)) || 'Без артикула';
      if (!folders[fKey]) folders[fKey] = { key: fKey, title: fNames[fKey] || s.name || fKey, items: [] };
      if (!q || s.bc.toLowerCase().includes(q) || matchesModel(fKey,s.name) || ymAliases.get(fKey)?.some(sku=>sku.toLowerCase().includes(q))) folders[fKey].items.push(s);
    });

    for (const [art,title] of Object.entries(window.db.erp?.reportProductFolders || {})) {
      if (window.canonicalDirectoryModel(art)!==art) continue;
      if (!folders[art] && (!q || matchesModel(art,title))) {
        folders[art]={key:art,title,items:[],reportFolder:true};
      }
    }
    const variantsByFolder = new Map();
    for (const item of window.db.itemSales || []) {
      const art = window.canonicalDirectoryModel(item.folderArt);
      if (!art || !folders[art] || item.omitFromProducts ||
          window.reportPeriod(item)>period || !(item.sQty || item.rQty)) continue;
      const color = marketVariantValue(item.color), size = marketVariantValue(item.size);
      if (!color && !size) continue;
      const variants = variantsByFolder.get(art) || new Map();
      const key = JSON.stringify([normalizeMarketVariant(color,'color'),normalizeMarketVariant(size,'size')]);
      if (!variants.has(key)) variants.set(key, {color,size});
      variantsByFolder.set(art,variants);
    }
    const renderReportVariants = article => {
      const variants = [...(variantsByFolder.get(article)?.values() || [])].sort((a,b)=>
        sizeCollator.compare(a.color,b.color) || window.compareSkosSizes(a.size,b.size));
      return variants.length ? `<details class="journal-details"><summary>Цвета и размеры из отчётов (${variants.length})</summary>
        <table><thead><tr><th>Цвет</th><th>Размер</th></tr></thead><tbody>${variants.map(({color,size}) =>
          `<tr><td>${window.esc(color || '—')}</td><td>${window.esc(size || '—')}</td></tr>`).join('')}</tbody></table></details>` : '';
    };
    const keys = Object.keys(folders).filter(k=>folders[k].items.length || folders[k].reportFolder).sort();
    const totalShown = keys.reduce((a, k) => a + folders[k].items.length, 0);
    const newCnt = (window.db.skus || []).filter(s => !(skuCost(s) > 0) &&
      (!s.marketplaceSince || s.marketplaceSince<=period)).length;
    const al = document.getElementById('new-sku-alert');
    if (al) { al.classList.toggle('hidden', newCnt === 0); al.textContent = '⚠️ Новых ШК без себестоимости: ' + newCnt; }

    const expandedFolders = new Set([...wrap.querySelectorAll('details[open][data-sku-folder]')].map(folder=>folder.dataset.skuFolder));
    wrap.innerHTML = `<div class="card-header"><div class="card-title">📂 Каталог по папкам (${keys.length} папок • ${totalShown} ШК)</div>${window.__skosReadOnly ? '' : '<div class="row-actions"><button type="button" class="btn" onclick="migrateSkosModelCosts()">Зафиксировать цены в ₽</button><button type="button" class="btn btn-primary" onclick="openAddSingleSkuModal()">+ Добавить ШК</button></div>'}</div>` +
      (keys.length ? keys.map(k => {
        const f = folders[k], title = modelName(k,f.key === f.title ? f.title : f.key + ' — ' + f.title);
        const priced = f.items.find(item=>skuCost(item)>0);
        const pBadge = priced ? window.fmtReportRub(skuCost(priced)) : '—';
        if (f.reportFolder) return `<details data-sku-folder="${window.esc(f.key)}" ${expandedFolders.has(f.key) ? 'open' : ''}><summary>${window.esc(title)}</summary></details>`;

        return `<details data-sku-folder="${window.esc(f.key)}" ${expandedFolders.has(f.key) ? 'open' : ''} style="border:1px solid #cbd5e1;border-radius:10px;margin-bottom:8px;background:#fff"><summary style="cursor:pointer;padding:9px 12px;background:#f8fafc;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px"><div style="display:flex;align-items:center;gap:8px"><span class="sku-folder-arrow" aria-hidden="true"></span><b>${window.esc(title)}</b><span class="badge badge-blue">${f.items.length} ШК</span></div><div style="display:flex;align-items:center;gap:6px"><span class="badge badge-green">${pBadge}</span>${window.__skosReadOnly ? '' : `${models.has(f.key) ? '' : `<button class="btn" style="padding:3px 8px;font-size:11.5px" data-edit-sku-folder="${window.esc(f.key)}">Редактировать папку</button>`}<button class="btn btn-danger" data-delete-sku-folder="${window.esc(f.key)}">Удалить</button>`}</div></summary></details>`;
      }).join('') : '<div style="padding:16px;text-align:center;color:#64748b">Ничего не найдено</div>');
    for (const folder of wrap.querySelectorAll('[data-sku-folder]')) {
      const mount = () => {
        if (folder.children.length>1) return;
        const k = folder.dataset.skuFolder;
        const f = folders[k];
        if (f.reportFolder) {
          folder.insertAdjacentHTML('beforeend',modelButton(k)+'<p>Папка из отчёта. Добавьте реальный ШК через «Добавить ШК», если он есть.</p>'+renderReportVariants(k));
          return;
        }
        folder.insertAdjacentHTML('beforeend',`<div style="padding:8px 12px;overflow-x:auto">${modelButton(k)}
          <table><thead><tr><th>ШК</th><th>Название</th><th class="num">Себест. ₽</th><th style="text-align:right">Действия</th></tr></thead><tbody></tbody></table>
          <div data-catalog-pages></div>${renderReportVariants(k)}
          ${ymAliases.has(k) ? `<details style="margin-top:8px"><summary>SKU Яндекс Маркета (${ymAliases.get(k).length})</summary><p>${window.esc(ymAliases.get(k).join(', '))}</p></details>` : ''}</div>`);
        const body = folder.querySelector('tbody');
        window.paginateRows(folder.querySelector('[data-catalog-pages]'),f.items,page=>{
          body.innerHTML = page.map(s => `<tr class="${!(skuCost(s) > 0) ? 'row-new-sku' : ''}"><td style="font-family:monospace;font-weight:700">${window.esc(s.bc)}</td><td>${window.esc(models.get(k)?.dirLabel || s.name || '—')}${s.arch ? ' <span class="badge badge-amber">В архиве</span>' : ''}</td><td class="num">${skuCost(s)>0 ? window.fmtReportRub(skuCost(s)) : '—'}</td><td style="text-align:right;white-space:nowrap">${window.__skosReadOnly ? '' : `<button class="btn" style="padding:3px 7px" data-edit-sku="${window.esc(s.id)}">Редактировать</button> <button type="button" class="btn" data-archive-sku="${window.esc(s.bc)}">${s.arch ? 'Восстановить' : 'В архив'}</button> <button class="btn btn-danger" data-delete-sku="${window.esc(s.id)}">Удалить</button>`}</td></tr>`).join('');
        });
      };
      if (folder.open) mount();
      folder.ontoggle = () => {if (folder.open && folder.isConnected && window.db.tab==='sku') mount();};
    }
    const actions = {
      'sku-model-card':key=>window.openDirectoryModelCard(key,period),
      'edit-sku':window.openEditSkuModal,
      'delete-sku':window.deleteSingleSku,
      'edit-sku-folder':name=>window.openEditFolderModal(encodeURIComponent(name)),
      'delete-sku-folder':name=>window.deleteWholeFolder(encodeURIComponent(name)),
      'archive-sku':barcode=>{
        if (window.__skosReadOnly) return;
        const sku = window.db.skus.find(item=>item.bc===barcode);
        if (!sku) return;
        sku.arch = !sku.arch;
        window.save(true);
        window.renderSkuTab();
      }
    };
    wrap.onclick = event => {
      const button = event.target.closest('button');
      if (!button) return;
      for (const [attribute,action] of Object.entries(actions)) {
        const value = button.getAttribute('data-'+attribute);
        if (value!==null) {
          event.preventDefault();
          action(value);
          break;
        }
      }
    };
  };

  let skuSearchT = null;
  window.searchSku = q => { clearTimeout(skuSearchT); skuSearchT = setTimeout(() => { if (window.db.tab!=='sku') return; const v = (q || '').trim().toLowerCase(), box = document.getElementById('sku-q-res'); if (box) { if (!v) box.innerHTML = ''; else { const models = new Map(window.directoryModels(window.directoryEditingMonth()).map(row=>[row.art,window.directoryModelCaption(row)])); const c = (window.db.skus || []).filter(s => [s.bc,s.art,s.name,models.get(s.art)].some(value=>value?.toLowerCase().includes(v))).length; box.innerHTML = c > 0 ? `<span class="badge badge-green">Найдено: ${c}</span>` : '<span class="badge badge-red">Не найдено</span>'; } } window.renderSkuTab(q); }, 200); };
  /* === Часть 9Б: Редактирование папок и ШК, потоковый импорт CSV и дубли === */
  window.openEditFolderModal = enc => {
    if (window.__skosReadOnly) return;
    const fKey = decodeURIComponent(enc), items = (window.db.skus || []).filter(s => (window.canonicalDirectoryModel(window.normStr(s.art)) || 'Без артикула') === fKey); if (!items.length) return;
    const fNames = window.getFolderNames(), curTit = fNames[fKey] || items[0].name || fKey;
    const m = document.createElement('div'); m.className = 'modal-bg';
    m.innerHTML = `<div class="modal-box"><h3 style="font-size:16px;font-weight:800">✏️ Папка (${items.length} ШК)</h3><div style="display:grid;gap:8px;margin-top:10px"><div><label>Код папки</label><input id="p-fa" class="input" value="${window.esc(fKey)}"></div><div><label>Название модели</label><input id="p-fn" class="input" value="${window.esc(curTit)}"></div></div><div style="margin-top:12px;display:flex;justify-content:flex-end;gap:8px"><button class="btn" onclick="this.closest('.modal-bg').remove()">Отмена</button><button class="btn btn-primary" id="p-fs">💾 Сохранить</button></div></div>`;
    document.body.appendChild(m);
    document.getElementById('p-fs').onclick = () => { const na = window.normStr(document.getElementById('p-fa').value) || fKey, nn = window.normStr(document.getElementById('p-fn').value) || curTit; window.setFolderName(na, nn); for (const link of Object.values(window.db.erp?.ymArticleLinks || {})) { if (link?.article === fKey) link.article = na; } items.forEach(s => { s.art = na; s.name = nn; }); window.recalcReportsCogs(); m.remove(); window.save(true); window.renderSkuTab(); };
  };
  window.deleteWholeFolder = enc => { if (window.__skosReadOnly) return; const fKey = decodeURIComponent(enc), cnt = (window.db.skus || []).filter(s => (window.canonicalDirectoryModel(window.normStr(s.art)) || 'Без артикула') === fKey).length; if (cnt && confirm('Удалить папку «' + fKey + '» (' + cnt + ' ШК)?')) { window.db.skus = window.db.skus.filter(s => (window.canonicalDirectoryModel(window.normStr(s.art)) || 'Без артикула') !== fKey); window.save(true); window.renderSkuTab(); } };
  const skuModelKey = (code,links) => links.get(window.marketplaceArticleKey(code)) || code;
  window.openEditSkuModal = id => { const s = (window.db.skus || []).find(x => String(x.id) === String(id)); if (window.__skosReadOnly || !s) return;
    const period = window.directoryEditingMonth();
    const model = window.directoryModelLookup()(s.art,period);
    const displayedArticle = model?.articleCode || s.art;
    const m = document.createElement('div'); m.className = 'modal-bg'; m.innerHTML = `<div class="modal-box"><h3 style="font-size:16px;font-weight:800">✏️ Редактировать ШК</h3><div style="display:grid;gap:8px;margin-top:10px"><div><label>ШК</label><input id="e-bc" class="input" value="${window.esc(s.bc)}"></div><div><label>Артикул модели</label><input id="e-ar" class="input" value="${window.esc(displayedArticle)}"></div><div><label>Название</label><input id="e-nm" class="input" value="${window.esc(s.name)}"></div></div><div style="margin-top:12px;display:flex;justify-content:flex-end;gap:8px"><button class="btn" onclick="this.closest('.modal-bg').remove()">Отмена</button><button class="btn btn-primary" id="e-sv">💾 Сохранить</button></div></div>`; document.body.appendChild(m); document.getElementById('e-sv').onclick = () => { const nb = window.normStr(document.getElementById('e-bc').value); if (window.__skosReadOnly || !window.db.skus.includes(s)) return;
      if (!nb || window.db.skus.some(item=>item!==s && window.normStr(item.bc)===nb)) return alert('Введите уникальный штрихкод.');
      s.bc = nb; const entered = window.normStr(document.getElementById('e-ar').value); if (entered !== displayedArticle) s.art = skuModelKey(entered,window.directoryArticleLinks(period)) || 'Без артикула'; s.name = window.normStr(document.getElementById('e-nm').value) || s.art; window.recalcReportsCogs(); m.remove(); window.save(true); window.renderSkuTab(); }; };
  window.deleteSingleSku = id => { if (!window.__skosReadOnly && confirm('Удалить ШК?')) { window.db.skus = window.db.skus.filter(x => String(x.id) !== String(id)); window.save(true); window.renderSkuTab(); } };
  window.openAddSingleSkuModal = () => { if (window.__skosReadOnly) return; const m = document.createElement('div'); m.className = 'modal-bg'; m.innerHTML = `<div class="modal-box"><h3 style="font-size:16px;font-weight:800">+ Новый ШК</h3><div style="display:grid;gap:8px;margin-top:10px"><div><label>ШК *</label><input id="a-bc" class="input"></div><div><label>Артикул модели *</label><input id="a-ar" class="input"></div><div><label>Название</label><input id="a-nm" class="input"></div><div><label>Цвет</label><select id="a-col" class="select"><option value="—">Не указан</option>${window.getDictOptions(window.directoryRows('dictColors'))}</select></div><div><label>Размер</label><select id="a-size" class="select"><option value="—">Не указан</option>${window.getDictOptions(window.directoryRows('dictSizes'))}</select></div></div><div style="margin-top:12px;display:flex;justify-content:flex-end;gap:8px"><button class="btn" onclick="this.closest('.modal-bg').remove()">Отмена</button><button class="btn btn-primary" id="a-sv">✅ Добавить</button></div></div>`; document.body.appendChild(m); document.getElementById('a-sv').onclick = () => { if (window.__skosReadOnly) return; const bc = window.normStr(document.getElementById('a-bc').value); if (!bc || window.db.skus.some(x => window.normStr(x.bc) === bc)) return alert('Пустой или дублирующий ШК!'); const art = skuModelKey(window.normStr(document.getElementById('a-ar').value),window.directoryArticleLinks(window.directoryEditingMonth())) || 'Без артикула', name = window.normStr(document.getElementById('a-nm').value) || art, usd = 0; window.db.skus.unshift({ id: 's_' + Date.now(), bc, art, name, col: document.getElementById('a-col').value, siz: document.getElementById('a-size').value, usd, src: 'Вручную', isNew: usd === 0 }); m.remove(); window.save(true); window.renderSkuTab(); }; };

  window.importCostCsv = async function (ev) {
    if (window.__skosReadOnly) return;
    const f = ev?.target?.files?.[0]; if (!f) return; ev.target.value = '';
    window.showToastProgress('⏳ Импорт себестоимости...');
    let buf;
    try { buf = await f.arrayBuffer(); }
    catch { return window.showToastProgress('Не удалось прочитать CSV себестоимости.',3500); }
    if (window.__skosReadOnly) return;
    let txt = new TextDecoder('utf-8').decode(buf); if (txt.includes('\uFFFD')) txt = new TextDecoder('windows-1251').decode(buf);
    const lines = txt.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
    if (lines.length < 2) return window.showToastProgress('В CSV себестоимости нет строк с товарами.',3500);
    const sep = (lines[0].split(';').length >= lines[0].split(',').length) ? ';' : ',';
    const links = window.directoryArticleLinks(window.directoryEditingMonth());
    const skuMap = new Map(); (window.db.skus || []).forEach(s => skuMap.set(window.normStr(s.bc), s));
    let added = 0, upd = 0;
    for (let i = 1; i < lines.length; i++) {
      const c = splitCsvLine(lines[i], sep); if (c.length < 2) continue;
      const art = window.normStr(c[0]), bc = window.normStr(c.length >= 4 ? c[1] : c[0]), name = window.normStr(c.length >= 4 ? c[2] : c[1]), usd = window.num(c[c.length - 1]);
      if (!bc || /e\+/i.test(bc)) continue;
      const ex = skuMap.get(bc);
      if (ex) { if (usd > 0) ex.usd = usd; if (name) ex.name = name; upd++; }
      else { const ns = { id: 's_' + Date.now() + '_' + i, art: skuModelKey(art,links) || 'Без артикула', bc, name: name || art || 'Товар', col: '—', siz: '—', usd, src: 'CSV', isNew: usd === 0 }; window.db.skus.push(ns); skuMap.set(bc, ns); added++; }
    }
    window.save(true); window.renderSkuTab(); window.showToastProgress('✅ Импорт готов!', 2000);
    alert('✅ Импорт завершён! Новых: ' + added + ', обновлено: ' + upd);
  };
  window.dedupSkus = () => { const b = window.db.skus.length; window.cleanSkus(); window.save(true); window.renderSkuTab(); alert('Удалено дублей: ' + (b - window.db.skus.length)); };
  /* === Часть 10А: Склад и производство (операции с +, ✏️, ✕) === */
  window.getModelsOptions = (selected,period) =>
    '<option value="">— Модель —</option>' + window.directoryModelOptions(period,selected);
  window.directoryRows = key => key === 'ddsCats' ? (window.db.ddsCats || []) : (window.ensureStore()[key] || []);
  window.directoryPurpose = folder => folder.usage || '';

  window.getDictOptions = (arr, sel) => (arr || []).filter(x => x && !x.arch).map(x => `<option value="${window.esc(x.name)}"${x.name === sel ? ' selected' : ''}>${window.esc(x.dirLabel ?? x.name)}</option>`).join('');

  window.p4StkSub = s => { window.ensureStore().stkSub = s; window.save(); window.renderStkTab(); };
  window.p4DelRow = (key, idx) => { const e = window.ensureStore(); if (key === 'orders' && (e.orders[idx]?.production?.issues.length || e.orders[idx]?.production?.releases.length)) return alert('Заказ содержит складские движения.');
    const entry = e[key]?.[idx];
    const date = entry?.date || entry?.month;
    const payrollMonth = key === 'payrollOps' && window.ddsDateKey(date).slice(0,7);
    if (payrollMonth && window.db.locked?.[payrollMonth]) return alert(lockedMonthMessage(payrollMonth));
    if (['matIn','orders','fgStocks','defects'].includes(key) && date) {
      const locked = window.stockClosingLock(date);
      if (locked) return alert('Склад закрыт по ' + locked + '.');
    }
    if (key==='matIn' && entry && window.stockReceiptUsed(entry)) return alert('Из этого складского остатка уже выданы материалы в пошив.');
    if (key === 'materials' && e.materials[idx] && (e.matIn.some(r => r.matName === e.materials[idx].name) ||
      e.orders.some(r => r.lines?.some(line => line.matName === e.materials[idx].name)) ||
      e.bom.some(r => r.items?.some(line => line.matName === e.materials[idx].name)) ||
      (e.inventoryCosts || []).some(row => row.material === e.materials[idx].name) ||
      (e.materialDefects || []).some(r => r.material === e.materials[idx].name))) return alert('Материал используется в складских записях.');
    if (!window.__skosReadOnly && e[key]?.[idx] && confirm('Удалить запись?')) { e[key].splice(idx, 1); window.save(true); window.render(); } };

  window.p4EditMat = idx => {
    const store = window.ensureStore(), material = store.materials[idx];
    if (window.__skosReadOnly || !material) return;
    const categories = window.directoryRows('dictMatCats').filter(row => !row.arch).map(row => row.name);
    const units = window.directoryRows('dictUnits').filter(row => !row.arch).map(row => row.name);
    window.editJournalRecord('Редактировать материал', [
      ['name', 'Название', material.name],
      ['cat', 'Категория', material.cat || 'Ткань', categories],
      ['unit', 'Единица измерения', material.unit || 'шт', units],
      ['initQty', 'Начальный остаток', material.initQty ?? 0, 'number'],
      ['initUsd', 'Начальная сумма, USD', material.initUsd ?? 0, 'number'],
      ['minQty', 'Минимальный остаток', material.minQty ?? 0, 'number']
    ], values => {
      if (store.materials[idx] !== material || window.ensureStore() !== store) return 'Запись обновилась. Откройте её снова.';
      if (![values.initQty,values.initUsd,values.minQty].every(validStockNumber)) return 'Укажите неотрицательные количества и суммы.';
      if (values.initQty!==window.num(material.initQty) || values.initUsd!==window.num(material.initUsd)) {
        if (window.stockClosingLock('0000-01')) return 'Входящий остаток относится к закрытому периоду.';
        if (window.stockReceiptUsed({matName:material.name,date:''})) return 'Из входящего остатка уже выдавались материалы в пошив.';
      }
      if (store.materials.some(row => row !== material && row.name.toLocaleLowerCase('ru') === values.name.toLocaleLowerCase('ru'))) {
        return 'Материал с таким названием уже существует.';
      }
      const rename = row => { if (row.matName === material.name) row.matName = values.name; };
      store.matIn.forEach(rename);
      store.orders.forEach(order => {
        order.lines?.forEach(rename);
        order.production?.recipe?.forEach(rename);
        order.production?.issues?.forEach(issue => issue.materials.forEach(rename));
      });
      store.bom.forEach(card => card.items?.forEach(rename));
      for (const row of store.inventoryCosts || []) {
        if (row.material === material.name) row.material = values.name;
      }
      for (const row of store.materialDefects || []) {
        if (row.material === material.name) row.material = values.name;
      }
      Object.assign(material, values);
      window.save(true);
      window.renderStkTab();
    });
  };
  window.p4EditMatIn = idx => {
    const store = window.ensureStore(), entry = store.matIn[idx];
    if (window.__skosReadOnly || !entry) return;
    window.editJournalRecord('Редактировать приход материала', [
      ['date', 'Дата', entry.date, 'date'],
      ['qty', 'Количество', entry.qty, 'number'],
      ['priceUsd', 'Цена за единицу, USD', entry.priceUsd, 'number'],
      ['comment', 'Комментарий', entry.comment || '', 'optional']
    ], values => {
      if (window.ensureStore() !== store || store.matIn[idx] !== entry) return 'Запись обновилась. Откройте её снова.';
      if (!(values.qty>0) || !Number.isFinite(values.qty) || !validStockNumber(values.priceUsd)) {
        return 'Укажите положительное количество и неотрицательную цену.';
      }
      const changed = values.date!==entry.date || values.qty!==window.num(entry.qty) || values.priceUsd!==window.num(entry.priceUsd);
      if (changed) {
        const locked = window.stockClosingLock(entry.date) || window.stockClosingLock(values.date);
        if (locked) return 'Склад закрыт по ' + locked + '.';
        const onlyIncrease = values.date===entry.date && values.priceUsd===window.num(entry.priceUsd) && values.qty>window.num(entry.qty);
        if (!onlyIncrease && window.stockReceiptUsed(entry)) return 'Из этого складского остатка уже выданы материалы в пошив.';
      }
      Object.assign(entry, values, {totalUsd: values.qty * values.priceUsd});
      if (changed) window.allocateProductionMaterials(store,entry.date,entry.matName);
      window.save(true);
      window.renderStkTab();
    });
  };
  window.p4EditOrder = index => {
    const order = window.ensureStore().orders[index];
    if (window.__skosReadOnly || !order || order.production?.issues.length || order.production?.releases.length) return;
    const locked = window.stockClosingLock(order.date);
    if (locked) return alert('Склад закрыт по ' + locked + '.');
    const q = prompt('Количество шт:',order.qty);
    if (q === null) return;
    const qty = window.num(q);
    if (!Number.isSafeInteger(qty) || qty<=0) return alert('Укажите целое положительное количество.');
    if (order.production && !order.production.legacy) {
      for (const line of order.lines || []) line.usedQty = line.usedQty/window.num(order.qty)*qty;
      order.totalUsd = (order.lines || []).reduce((sum,line)=>sum+line.usedQty*line.priceUsd,0);
    } else {
      const total = prompt('Сумма $:',order.totalUsd);
      if (total !== null) order.totalUsd=window.num(total);
    }
    order.qty=qty;
    if (order.production?.autoAllocate) {
      order.production.targetQty = qty;
      if (order.status==='WIP') window.allocateProductionMaterials(window.ensureStore(),window.today());
    }
    window.save(true);
    window.renderStkTab();
  };
  const stockModelNames = product => {
    const select = document.createElement('select');
    select.innerHTML = window.getModelsOptions(product);
    return [...select.options].map(option => option.value).filter(Boolean);
  };
  const validStockNumber = value => Number.isFinite(value) && value >= 0;
  window.p4EditFg = index => {
    if (window.__skosReadOnly) return;
    const store = window.ensureStore();
    const row = store.fgStocks[index];
    if (!row) return;
    window.editJournalRecord('Редактировать остаток готовых изделий', [
      ['month','Месяц',row.month,'month'],
      ['product','Модель',row.product,stockModelNames(row.product)],
      ['ruQty','Склад РФ, шт.',row.ruQty ?? 0,'number'],
      ['tmQty','Склад ТМ, шт.',row.tmQty ?? 0,'number'],
      ['wayQty','В пути в РФ, шт.',row.wayQty ?? 0,'number'],
      ['unitUsd','Цена за изделие, USD',row.unitUsd ?? 0,'number']
    ], values => {
      if (window.ensureStore() !== store || store.fgStocks[index] !== row) return 'Запись обновилась. Откройте её снова.';
      const locked = window.stockClosingLock(row.month) || window.stockClosingLock(values.month);
      if (locked) return 'Склад закрыт по ' + locked + '.';
      const conflict = window.productionCountConflict(store,values.product,values.month,values);
      if (conflict) return 'Сверьте перемещения партий. ' + conflict;
      if (![values.ruQty,values.tmQty,values.wayQty].every(value => Number.isSafeInteger(value) && value >= 0) ||
          !validStockNumber(values.unitUsd)) return 'Количество должно быть целым и неотрицательным. Цена не может быть отрицательной.';
      if (store.fgStocks.some(item => item !== row && item.month === values.month && item.product === values.product) &&
          (row.month !== values.month || row.product !== values.product)) return 'У этой модели уже есть остаток за выбранный месяц.';
      Object.assign(row, values, {lockedUsd:(values.ruQty + values.tmQty + values.wayQty) * values.unitUsd,
        stockGeneration:window.finishedStockResetAt(store,window.stockMonthEnd(values.month))?.id});
      window.save(true);
      window.renderStkTab();
    });
  };
  window.p4EditDef = index => {
    if (window.__skosReadOnly) return;
    const store = window.ensureStore();
    const row = store.defects[index];
    if (!row) return;
    window.editJournalRecord('Редактировать брак готовых изделий', [
      ['date','Дата',row.date,'date'],
      ['product','Модель',row.product,stockModelNames(row.product)],
      ['qty','Количество, шт.',row.qty,'number'],
      ['unitUsd','Цена за изделие, USD',row.unitUsd ?? 0,'number'],
      ['reason','Причина',row.reason || 'Брак']
    ], values => {
      if (window.ensureStore() !== store || store.defects[index] !== row) return 'Запись обновилась. Откройте её снова.';
      const locked = window.stockClosingLock(row.date) || window.stockClosingLock(values.date);
      if (locked) return 'Склад закрыт по ' + locked + '.';
      if (!Number.isSafeInteger(values.qty) || values.qty <= 0 || !validStockNumber(values.unitUsd)) {
        return 'Укажите целое положительное количество и неотрицательную цену.';
      }
      Object.assign(row, values);
      window.save(true);
      window.renderStkTab();
    });
  };

  window.p4MatAdd = () => { if (window.__skosReadOnly) return; const e = window.ensureStore(), nm = document.getElementById('sm-nm').value.trim(); if (!nm) return alert('Введите название!'); if (e.materials.some(item => window.normStr(item.name).toLocaleLowerCase('ru') === nm.toLocaleLowerCase('ru'))) return alert('Материал с таким названием уже существует. Добавьте приход или измените его карточку.'); e.materials.unshift({ name: nm, cat: document.getElementById('sm-cat').value, unit: document.getElementById('sm-un').value, initQty: window.num(document.getElementById('sm-q').value), initUsd: window.num(document.getElementById('sm-u').value) }); window.save(true); window.renderStkTab(); };
  window.p4MatInAdd = () => {
    if (window.__skosReadOnly) return;
    const store = window.ensureStore();
    const field = id => document.getElementById(id).value;
    const date = field('si-d') || window.today();
    const matName = field('si-m'), qty = Number(field('si-q')), priceUsd = Number(field('si-p'));
    if (!matName || !(qty>0) || !Number.isFinite(qty) || !validStockNumber(priceUsd)) {
      return alert('Выберите материал и укажите количество и цену.');
    }
    const locked = window.stockClosingLock(date);
    if (locked) return alert('Склад закрыт по ' + locked + '.');
    store.matIn.unshift({date,matName,qty,priceUsd,totalUsd:qty*priceUsd,
      supplier:field('si-s'),comment:field('si-note').trim()});
    const dates = [...new Set([date,...store.orders.filter(order=>order.status==='WIP' && order.production?.autoAllocate &&
      order.date>date && order.date<=window.today()).map(order=>order.date)])].sort();
    const allocated = dates.reduce((sum,at)=>sum + (window.allocateProductionMaterials(store,at,matName).get(matName) || 0),0);
    window.save(true);
    window.renderStkTab();
    if (allocated) window.showToastProgress('Из прихода передано в пошив: ' + window.num(allocated.toFixed(6)),4000);
  };
  window.p4OrderAdd = () => {
    if (window.__skosReadOnly) return;
    const store = window.ensureStore();
    const product = document.getElementById('so-p').value;
    const qty = window.num(document.getElementById('so-q').value);
    const date = document.getElementById('so-d').value || window.today();
    if (!product || !Number.isSafeInteger(qty) || qty <= 0) return alert('Выберите модель и целое количество!');
    const locked = window.stockClosingLock(date);
    if (locked) return alert('Склад закрыт по ' + locked + '.');
    const recipe = window.inventoryCostRecipe(store, product, date);
    if (!recipe.length) return alert('Добавьте состав модели во вкладке «Себестоимость» на дату заказа.');
    const lines = recipe.map(item => ({
      matName: item.matName, usedQty: item.norm * qty, priceUsd: item.priceUsd
    }));
    const totalUsd = lines.reduce((sum, line) => sum + line.usedQty * line.priceUsd, 0);
    store.orders.unshift({
      date, doneDate: '', status: 'NEW', product, qty, totalUsd,
      comment: document.getElementById('so-c').value.trim(), lines,
      production: {recipe, issues: [], releases: [], autoAllocate:true, targetQty:qty}
    });
    window.save(true);
    window.renderStkTab();
  };
  window.p4OrderDone = index => {
    if (window.__skosReadOnly) return;
    const order = window.ensureStore().orders[index];
    if (order?.status !== 'WIP' || (order.production && (!order.production.legacy || order.production.issues.length || order.production.paused))) return;
    const lines = order.lines?.length ? order.lines : (window.ensureStore().bom.find(card => card.product === order.product)?.items || [])
      .map(item => ({matName:item.matName,usedQty:window.num(item.norm)*window.num(order.qty),priceUsd:window.num(item.priceUsd)}));
    const doneDate = document.getElementById('stock-done-date-' + index)?.value || window.today();
    const locked = window.stockClosingLock(doneDate);
    if (locked) return alert('Склад закрыт по ' + locked + '.');
    const available = new Map(window.calcStockStats(doneDate).matRows.map(row => [row.name, row.qty]));
    for (const line of lines) {
      const left = (available.get(line.matName) ?? 0) - window.num(line.usedQty);
      if (left < -1e-8 || !available.has(line.matName)) return alert('Недостаточно материала на складе: ' + line.matName);
      available.set(line.matName, left);
    }
    if (order.date && doneDate < order.date) return alert('Дата завершения должна быть не раньше даты заказа.');
    const question = lines.length ? 'Завершить пошив и списать сырьё по техкарте?' : 'Техкарты нет. Завершить пошив без списания сырья?';
    if (!confirm(question)) return;
    order.lines = lines;
    order.status = 'DONE';
    order.doneDate = doneDate;
    window.save(true);
    window.renderStkTab();
  };
  window.p4FgAdd = (returnToClosing = false) => {
    if (window.__skosReadOnly) return;
    const store = window.ensureStore();
    const value = id => document.getElementById(id).value;
    const month = value('sf-m'), product = value('sf-p');
    const ruQty = Number(value('sf-ru')), tmQty = Number(value('sf-tm')), wayQty = Number(value('sf-way'));
    const unitUsd = Number(value('sf-u'));
    if (!month || !product || ![ruQty,tmQty,wayQty].every(qty=>Number.isSafeInteger(qty) && qty >= 0) || !validStockNumber(unitUsd)) {
      return alert('Выберите месяц и модель. Количество введите целыми числами, цену — от нуля.');
    }
    const locked = window.stockClosingLock(month);
    if (locked) return alert('Склад закрыт по ' + locked + '.');
    const conflict = window.productionCountConflict(store,product,month,{ruQty,tmQty,wayQty});
    if (conflict) return alert('Сверьте перемещения партий. ' + conflict);
    const matching = store.fgStocks.filter(row=>row.month === month && row.product === product);
    if (matching.length > 1) return alert('У модели несколько старых строк за этот месяц. Уточните их в истории.');
    if (matching.length && !confirm('Обновить сохранённый остаток этой модели за ' + month + '?')) return;
    const next = {month,product,ruQty,tmQty,wayQty,unitUsd,lockedUsd:(ruQty+tmQty+wayQty)*unitUsd,
      stockGeneration:window.finishedStockResetAt(store,window.stockMonthEnd(month))?.id};
    if (matching.length) Object.assign(matching[0],next);
    else store.fgStocks.unshift(next);
    if (returnToClosing) store.stkSub = 'close';
    window.save(true);
    window.renderStkTab();
  };
  window.p4DefAdd = () => {
    if (window.__skosReadOnly) return;
    const date = document.getElementById('sd-d').value || window.today();
    const locked = window.stockClosingLock(date);
    if (locked) return alert('Склад закрыт по ' + locked + '.');
    const product = document.getElementById('sd-p').value;
    const qty = Number(document.getElementById('sd-q').value), unitUsd = Number(document.getElementById('sd-u').value);
    if (!product || !Number.isSafeInteger(qty) || qty<=0 || !validStockNumber(unitUsd)) {
      return alert('Выберите модель и укажите количество и стоимость брака.');
    }
    window.ensureStore().defects.unshift({date,product,qty,unitUsd,reason:document.getElementById('sd-r').value.trim() || 'Брак'});
    window.save(true);
    window.renderStkTab();
  };
  /* === Часть 10Б-1: Рендер склада (Свод, Материалы, Приход) === */
  window.renderStkTab = function () {
    const sec = document.getElementById('tab-stk'); if (!sec) return;
    const e = window.ensureStore(), st = window.calcStockStats(), rate = window.getRate(), sub = e.stkSub || 'sum';
    const formMonth = window.today();
    const matOpts = '<option value="">— Материал —</option>' +
      window.getDictOptions(window.directoryRows('materials',formMonth));
    const nav = [['sum', '📊 Свод'], ['mat', '🧵 Материалы'], ['inc', '📥 Приход'], ['ord', '✂️ Пошив/Техкарты'], ['fg', '📦 ГП и Брак']]
      .map(([k, t]) => `<button type="button" class="btn ${k === sub ? 'btn-primary' : ''}" onclick="p4StkSub('${k}')">${t}</button>`).join('');

    let body = '';
    if (sub === 'sum') {
      body = `<div class="kpi-grid"><div class="kpi-card"><div>Сырьё</div><div class="kpi-val">${window.fmtU(st.rawUsd)}</div></div><div class="kpi-card"><div>НЗП</div><div class="kpi-val">${window.fmtU(st.wipUsd)}</div></div><div class="kpi-card"><div>ГП</div><div class="kpi-val">${window.fmtU(st.fgUsd)}</div></div><div class="kpi-card highlight"><div>ИТОГО</div><div class="kpi-val text-green">${window.fmtR(st.totalUsd * rate)}</div></div></div>`;
    } else if (sub === 'mat') {
      body = `<div class="form-grid" style="margin-bottom:10px"><div><label>Название</label><input id="sm-nm" class="input"></div><div>${window.withPlusBtn('Категория', 'dictMatCats', 'Категория сырья', 'sm-cat')}<select id="sm-cat" class="select">${window.getDictOptions(window.directoryRows('dictMatCats'))}</select></div><div>${window.withPlusBtn('Ед. изм.', 'dictUnits', 'Ед. измерения', 'sm-un')}<select id="sm-un" class="select">${window.getDictOptions(window.directoryRows('dictUnits'))}</select></div><div><label>Нач. ост.</label><input id="sm-q" type="number" class="input" value="0"></div><div><label>Сумма $</label><input id="sm-u" type="number" step="0.01" class="input" value="0"></div><div><button class="btn btn-primary" style="width:100%" onclick="p4MatAdd()">+ Сырьё</button></div></div>`;
    } else if (sub === 'inc') {
      const rows = e.matIn.map((x, i) => `<tr><td>${window.esc(x.date)}</td><td class="bold">${window.esc(window.directoryName('materials',x.matName,x.date))}</td><td>${window.esc(window.directoryName('dictSuppliers',x.supplier,x.date))}</td><td class="num">${x.qty}</td><td class="num bold">${window.fmtU(x.totalUsd)}</td><td>${window.esc(x.comment || '')}</td><td class="num" style="white-space:nowrap"><button class="btn" onclick="p4EditMatIn(${i})">Редактировать</button> <button class="btn btn-danger" onclick="p4DelRow('matIn',${i})">Удалить</button></td></tr>`).join('');
      body = `<div class="form-grid" style="margin-bottom:10px"><div><label>Дата</label><input id="si-d" type="date" class="input" value="${window.today()}"></div><div>${window.withPlusBtn('Сырьё', 'materials', 'Материал', 'si-m')}<select id="si-m" class="select">${matOpts}</select></div><div>${window.withPlusBtn('Поставщик', 'dictSuppliers', 'Поставщик сырья', 'si-s')}<select id="si-s" class="select">${window.getDictOptions(window.directoryRows('dictSuppliers',formMonth))}</select></div><div><label>Количество</label><input id="si-q" type="number" step="any" min="0" class="input"></div><div><label>Цена $</label><input id="si-p" type="number" step="0.01" class="input"></div><div><label>Комментарий</label><input id="si-note" class="input"></div><div><button class="btn btn-primary" style="width:100%" onclick="p4MatInAdd()">+ Приход</button></div></div>
        <table><thead><tr><th>Дата</th><th>Сырьё</th><th>Поставщик</th><th class="num">Кол-во</th><th class="num">Итого $</th><th>Комментарий</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
    }
    /* === Часть 10Б-2: Пошив/Техкарты, ГП и Брак === */
    else if (sub === 'ord') {
      const orderModels = new Map(window.directoryModels().flatMap(model=>[[model.art,model],[model.name,model]]));
      const orderRows = e.orders.map((o,i) => {
        const editable = !window.__skosReadOnly && !window.stockClosingLock(o.date) &&
          o.status!=='DONE' && !(o.production?.issues?.length || o.production?.releases?.length);
        const model = orderModels.get(window.canonicalDirectoryModel(o.product));
        const name = model ? window.directoryModelCaption(model) : o.product;
        return {date:o.date,ready:o.status==='DONE',html:`<tr><td>${window.esc(o.date)}</td><td class="bold">${window.esc(name)}
          ${o.comment?'<div class="section-hint">'+window.esc(o.comment)+'</div>':''}</td>
          <td class="num">${o.qty}</td><td class="num">${window.fmtU(o.totalUsd)}</td><td>${window.productionActions(o,i,editable)}</td></tr>`};
      });
      const active=orderRows.filter(row=>!row.ready).sort((a,b)=>b.date.localeCompare(a.date));
      const complete=orderRows.filter(row=>row.ready);
      const orderTable = (rows,heading) => `<div style="overflow:auto"><table><thead><tr><th>${heading}</th><th>Модель</th><th class="num">Заказано, шт.</th><th class="num">План, $</th><th>Ход заказа</th></tr></thead>
        <tbody>${rows.map(row=>row.html).join('') || '<tr><td colspan="5">Нет заказов.</td></tr>'}</tbody></table></div>`;
      body = `<h3>Калькулятор материалов и новый заказ</h3>
        <div class="form-grid" style="margin:10px 0"><div><label>Дата заказа</label><input id="so-d" type="date" class="input" value="${window.today()}"></div><div>${window.withPlusBtn('Модель', 'models', 'Модель', 'so-p')}<select id="so-p" class="select">${window.getModelsOptions('',formMonth)}</select></div><div><label>Количество, шт.</label><input id="so-q" type="number" min="1" step="1" class="input"></div><div><label>Фабрика или комментарий</label><input id="so-c" class="input"></div><div><button type="button" class="btn btn-primary" style="width:100%" onclick="p4OrderAdd()">Создать заказ</button></div></div>
        <h3 style="margin:14px 0 8px">В работе · ${active.length}</h3>${orderTable(active,'Дата заказа')}
        <details class="journal-details"><summary>Завершённые заказы · ${complete.length}</summary>${orderTable(complete,'Дата')}</details>
        <button type="button" class="btn" onclick="p4StkSub('cost')">Открыть себестоимость модели</button>`;
    } else {
      const fRows = e.fgStocks.map((f, i) => `<tr><td>${window.esc(f.month)}</td><td class="bold">${window.esc(f.product)}</td><td class="num">${f.ruQty}/${f.tmQty}/${f.wayQty}</td><td class="num bold">${window.fmtU(f.lockedUsd)}</td><td class="num" style="white-space:nowrap"><button class="btn" onclick="p4EditFg(${i})">Редактировать</button> <button class="btn btn-danger" onclick="p4DelRow('fgStocks',${i})">Удалить</button></td></tr>`).join('');
      const dRows = e.defects.map((d, i) => `<tr><td>${window.esc(d.date)}</td><td class="bold">${window.esc(d.product)}</td><td class="num">${d.qty}</td><td class="num text-red">${window.fmtU(window.num(d.qty) * window.num(d.unitUsd))}</td><td>${window.esc(d.reason)}</td><td class="num" style="white-space:nowrap"><button class="btn" onclick="p4EditDef(${i})">Редактировать</button> <button class="btn btn-danger" onclick="p4DelRow('defects',${i})">Удалить</button></td></tr>`).join('');
      body = `<div class="form-grid" style="margin-bottom:10px"><div><label>Месяц остатка</label><input id="sf-m" type="month" class="input" value="${window.today().slice(0, 7)}"></div><div>${window.withPlusBtn('Модель', 'models', 'Модель', 'sf-p')}<select id="sf-p" class="select">${window.getModelsOptions('',formMonth)}</select></div><div><label>На складе РФ, шт.</label><input id="sf-ru" type="number" class="input" value="0"></div><div><label>На складе ТМ, шт.</label><input id="sf-tm" type="number" class="input" value="0"></div><div><label>В пути в РФ, шт.</label><input id="sf-way" type="number" class="input" value="0"></div><div><label>Цена $</label><input id="sf-u" type="number" step="0.01" class="input" value="0"></div><div><button class="btn btn-primary" style="width:100%" onclick="p4FgAdd()">Сохранить остаток</button></div></div>
        <table style="margin-bottom:12px"><thead><tr><th>Мес</th><th>Модель</th><th class="num">РФ / ТМ / в пути, шт.</th><th class="num">Сумма $</th><th></th></tr></thead><tbody>${fRows}</tbody></table>
        <div class="form-grid" style="margin-bottom:10px"><div><label>Дата</label><input id="sd-d" type="date" class="input" value="${window.today()}"></div><div>${window.withPlusBtn('Модель', 'models', 'Модель', 'sd-p')}<select id="sd-p" class="select">${window.getModelsOptions('',formMonth)}</select></div><div><label>Брак</label><input id="sd-q" type="number" class="input"></div><div><label>Цена $</label><input id="sd-u" type="number" step="0.01" class="input"></div><div><label>Причина</label><input id="sd-r" class="input"></div><div><button class="btn btn-danger" style="width:100%;padding:7px" onclick="p4DefAdd()">+ Брак</button></div></div>
        <table><thead><tr><th>Дата</th><th>Модель</th><th class="num">Шт</th><th class="num">Убыток $</th><th>Причина</th><th></th></tr></thead><tbody>${dRows}</tbody></table>`;
    }
    sec.innerHTML = `<div class="card"><div class="card-header"><div class="card-title">🏭 Запасы, Брак и Фурнитура</div></div><div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px">${nav}</div>${body}</div>`;
  };
  /* === Часть 10В-1: ДДС, входящие остатки 01.01 и конвертация === */
  window.buildDdsCatOptions = (selected, period, includeHistory = false) => {
    const groups = new Map();
    const cats = window.directoryRows('ddsCats',period).filter(row=>!row.arch || includeHistory && row.name === selected);
    for (const row of cats) {
      const group = row.grp || 'Прочее';
      if (!groups.has(group)) groups.set(group,[]);
      groups.get(group).push({...row,arch:false});
    }
    if (includeHistory && selected && !cats.some(row=>row.name === selected)) {
      groups.set('История',[...(groups.get('История') || []),{name:selected}]);
    }
    return [...groups].map(([group,rows]) =>
      `<optgroup label="${window.esc(group)}">${window.getDictOptions(rows,selected)}</optgroup>`).join('');
  };

  window.saveInitBalances = () => {
    if (!window.db.initBalances) window.db.initBalances = {};
    document.querySelectorAll('.skos-init-inp').forEach(inp => { window.db.initBalances[inp.dataset.wal] = window.num(inp.value); });
    window.save(true); window.render(); alert('✅ Начальные остатки на 01.01 сохранены!');
  };

  function counterpartyOptions(date) {
    return [...new Map(['orgs','contractors'].flatMap(key=>window.directoryRows(key,date))
      .filter(row=>!row.arch).map(row=>[row.name,row.dirLabel]))];
  }
  window.addManualDds = e => {
    e.preventDefault(); if (window.__skosReadOnly) return;
    const field = id => document.getElementById(id).value;
    const date = field('d-date'), wallet = window.directoryWallet(field('d-wal'),date);
    const amount = readReportAmount(field('d-amt')), category = field('d-cat'), party = field('d-party');
    if (!date || !wallet || wallet.arch || !window.directoryRows('ddsCats',date).some(row=>!row.arch && row.name===category) ||
      (party && !counterpartyOptions(date).some(([name])=>name===party)) || !(amount > 0)) {
      return alert('Выберите дату, действующий кошелёк и статью. Введите положительную сумму.');
    }
    const lock = window.ddsClosingLock(date);
    if (lock) return alert('Операция влияет на закрытый месяц ' + lock + '. Сначала откройте его для сверки.');
    window.db.dds.unshift({id:'d_' + crypto.randomUUID(), date, wal:wallet.id,
      cat:category, source:'manual', amt:field('d-type') === 'IN' ? amount : -amount,
      counterparty:party, note:field('d-note').trim()});
    e.target.reset(); window.save(true); window.renderDdsTab();
  };

  window.editDdsRow = id => {
    if (window.__skosReadOnly) return;
    const d = (window.db.dds || []).find(x => x.id === id); if (!d) return;
    if (d.transferId || window.ddsLinkedOperations(d).length>1) return alert('Чтобы исправить перевод, отмените его в журнале и проведите заново.');
    const date = window.ddsOperationDate(d);
    const lock = window.ddsClosingLock(date);
    if (lock) return alert('Операция влияет на закрытый месяц ' + lock + '. Сначала откройте его для сверки.');
    window.editJournalRecord('Редактировать операцию ДДС', [
      ['date', 'Дата', date, 'date'],
      ['cat', 'Статья', d.cat, at=>window.directoryRows('ddsCats',at).filter(row=>!row.arch).map(row=>[row.name,row.dirLabel]),{key:'ddsCats'}],
      ['counterparty', 'Контрагент', d.counterparty || '', counterpartyOptions,{key:'contractors',optional:true}],
      ['amt', 'Сумма (расход со знаком минус)', d.amt, 'number'],
      ['note', 'Комментарий', d.note || '', 'optional']
    ], values => {
      if (!(window.db.dds || []).includes(d)) return 'Запись обновилась. Откройте её снова.';
      const lock = window.ddsClosingLock(window.ddsOperationDate(d)) || window.ddsClosingLock(values.date);
      if (lock) return 'Операция влияет на закрытый месяц ' + lock + '. Сначала откройте его для сверки.';
      if (!Number.isFinite(values.amt) || values.amt === 0) return 'Укажите ненулевую сумму.';
      if (values.date.slice(0,7) !== date.slice(0,7)) delete d.rate;
      Object.assign(d, values);
      window.save(true);
      window.renderDdsTab();
    });
  };

  function transferAmounts() {
    const field = key => document.getElementById('tr-' + key).value;
    const date = field('date');
    const from = window.directoryWallet(field('from'),date), to = window.directoryWallet(field('to'),date);
    if (!date || !from || !to || from.arch || to.arch || from.id === to.id) {
      return {error:'Выберите дату и два разных действующих счёта.'};
    }
    const amount = readReportAmount(field('amt')), fee = readReportAmount(field('fee')) ?? 0;
    if (!(amount > 0) || !(fee >= 0 && fee < amount)) return {error:'Введите сумму списания и комиссию меньше суммы.'};
    const conversion = from.cur !== to.cur;
    const rate = Number(field('rate'));
    if (conversion && (!Number.isFinite(rate) || rate <= 0)) return {error:'Введите положительный курс обмена.'};
    const net = (verificationCents(amount) - verificationCents(fee))/100;
    const result = !conversion ? net : from.cur === 'USD' ? net * rate : net / rate;
    const cents = Math.round((result + Number.EPSILON * result)*100);
    if (!Number.isSafeInteger(cents) || cents <= 0) return {error:'Проверьте сумму к зачислению и курс.'};
    return {date,from,to,amount,fee,rate:conversion ? rate : null,result:cents/100};
  }

  window.calcTrf = () => {
    const {result,to,from,amount,fee,rate,error} = transferAmounts();
    const money = (value,cur) => value.toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2}) + (cur==='USD' ? ' $' : ' ₽');
    const resultField = document.getElementById('tr-res');
    resultField.value = result == null ? '—' : result.toFixed(2) + (to.cur === 'USD' ? ' $' : ' ₽');
    const formula = document.getElementById('tr-formula');
    if (!formula) return;
    if (error) { formula.textContent=error; return; }
    const input = fee ? '('+money(amount,from.cur)+' − '+money(fee,from.cur)+')' : money(amount,from.cur);
    const conversion = rate ? (from.cur==='USD' ? ' × ' : ' ÷ ') + rate.toLocaleString('ru-RU',{maximumFractionDigits:8})+' ₽/$' : '';
    formula.textContent = input + conversion + ' = ' + money(result,to.cur);
  };

  window.saveTransfer = e => {
    e.preventDefault(); if (window.__skosReadOnly) return;
    const {date,from,to,amount,fee,rate,result,error} = transferAmounts();
    if (error) return alert(error);
    const lock = window.ddsClosingLock(date);
    if (lock) return alert('Перевод влияет на закрытый месяц ' + lock + '. Сначала откройте его для сверки.');
    const transferId = 'tr_' + crypto.randomUUID();
    const common = {date,transferId,source:'transfer',...(rate ? {rate} : {})};
    window.db.dds.unshift(
      {...common,id:transferId + '_in',wal:to.id,cat:'Поступление — Перевод между счетами',amt:result,note:'Из «' + from.name + '»'},
      {...common,id:transferId + '_out',wal:from.id,cat:'Выбытие — Перевод между счетами',amt:-amount,
        note:'В «' + to.name + '»' + (fee ? ' · комиссия ' + fee.toFixed(2) + ' ' + from.cur : '')});
    document.getElementById('tr-amt').value = '';
    document.getElementById('tr-fee').value = '0';
    document.getElementById('tr-rate').value = '';
    window.save(true); window.closeModals(); window.render();
  };
  /* === Часть 10В-2: Импорт банковских выписок CSV и рендер ДДС === */
  window.importBankCsv = async function (ev) {
    if (window.__skosReadOnly) return;
    const f = ev?.target?.files?.item(0); if (!f) return; ev.target.value = '';
    const walId = document.getElementById('dds-wal').value, batchId = 'b_' + Date.now();
    window.showToastProgress('⏳ Загрузка банковской выписки...');
    const buf = await f.arrayBuffer();
    let txt = new TextDecoder('utf-8').decode(buf); if (txt.includes('\uFFFD')) txt = new TextDecoder('windows-1251').decode(buf);
    const lines = txt.split(/\r?\n/).filter(l => l.trim());
    const sep = (lines[0].split(';').length >= lines[0].split(',').length) ? ';' : ',';
    let added = 0, skip = 0;
    for (let idx = 1; idx < lines.length; idx++) {
      const c = splitCsvLine(lines[idx], sep); if (c.length < 3) continue;
      const rawDt = c.find(x => /^(\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2})$/.test(x));
      if (!rawDt) continue;
      const dt = /^\d{4}-\d{2}-\d{2}$/.test(rawDt) ? rawDt.split('-').reverse().join('.') : rawDt;
      const low = c.join(' ').toLowerCase();
      if (low.includes('входящий остаток') || low.includes('исходящий остаток')) continue;
      let amt = 0;
      for (let i = 1; i < c.length; i++) { const n = window.num(c[i]); if (n !== 0 && !/^\d{2}\.\d{2}\.\d{4}$/.test(c[i])) { amt = n; break; } }
      if (!amt) continue;
      const hash = walId + '_' + dt + '_' + amt + '_' + low.slice(0, 30) + '_' + idx;
      if (window.db.ddsHashes[hash]) { skip++; continue; }
      window.db.ddsHashes[hash] = true;
      let cat = amt >= 0 ? 'Прочие поступления' : 'Прочие расходы';
      if (low.match(/вайлдберриз|wildberries|рвб/)) cat = 'Поступление от ВБ';
      else if (low.match(/озон|интернет решения/) && amt > 0) cat = 'Поступление от Озон';
      else if (low.match(/яндекс|спичкин/) && amt > 0) cat = 'Поступление от ЯМ';
      else if (low.match(/комисс|рко|обслуживан/)) cat = 'Комиссия РКО';
      else if (low.match(/уфнс|енс|енп|налог|взнос/)) cat = 'ЕНП';
      else if (low.match(/снятие налич|выдача налич|перевод собствен/)) {
        cat = amt >= 0 ? 'Поступление — Перевод между счетами' : 'Выбытие — Перевод между счетами';
        if (amt < 0) window.db.dds.unshift({ id: 'd_' + Date.now() + Math.random(), date: dt, wal: 'c1', cat: 'Поступление — Перевод между счетами', amt: Math.abs(amt), batchId });
      }
      window.db.dds.unshift({ id: 'd_' + Date.now() + Math.random(), date: dt, wal: walId, cat, amt, note: c.join(' ').slice(0, 120), batchId });
      added++;
    }
    window.save(true); window.renderDdsTab(); window.showToastProgress('✅ Выписка загружена!', 2000);
    alert('✅ Загружено: ' + added + ' (дублей пропущено: ' + skip + ')');
  };

  window.renderDdsAccountCards = function (period) {
    const balances = new Map(window.ddsBalancesAt(window.today()).map(account=>[account.id,account.end]));
    const allWals = window.directoryWallets(period);
    const cashIds = new Set(window.getCashWallets(period).map(wallet=>wallet.id));
    const kpiEl = document.getElementById('dds-kpis');
    if (kpiEl) kpiEl.innerHTML = allWals.filter(wallet=>!wallet.legacyPayroll && !wallet.arch).map(w => {
      const bal = balances.get(w.id) ?? 0;
      const [mark,badge] = window.cashAccountMark(w,cashIds.has(w.id));
      return `<div class="kpi-card cash-account-card" data-account-mark="${mark}">
        <div class="cash-account-heading"><span>${window.esc(w.name)}</span><span class="cash-account-badge">${window.esc(badge)}</span></div>
        <div class="kpi-val">${w.cur === 'USD' ? window.fmtU(bal) : window.fmtR(bal)}</div></div>`;
    }).join('');

  };

  window.renderDdsTab = function () {
    const initB = window.db.initBalances || {};
    const allWals = window.directoryWallets(window.directorySelectMonth('dds-wal')).filter(wallet=>!wallet.arch);
    const kpiEl = document.getElementById('dds-kpis');
    if (window.__skosReadOnly) document.getElementById('skos-init-bal-box')?.remove();
    if (kpiEl && !window.__skosReadOnly && !document.getElementById('skos-init-bal-box')) {
      const box = document.createElement('div'); box.id = 'skos-init-bal-box';
      box.className = 'card dds-opening-balances';
      box.innerHTML = `<details><summary>Входящее сальдо исходной базы</summary>
        <div class="dds-opening-grid">${allWals.map(w => `<label class="dds-opening-wallet"><span>${window.esc(w.name)} [${window.esc(w.cur)}]</span><input type="number" step="0.01" class="input skos-init-inp" data-wal="${window.esc(w.id)}" value="${window.esc(initB[w.id] || '')}"></label>`).join('')}</div>
        <div style="margin-top:8px;text-align:right"><button type="button" class="btn btn-primary" onclick="saveInitBalances()">💾 Сохранить остатки</button></div></details>`;
      kpiEl.insertAdjacentElement('afterend', box);
    }

    const catEl = document.getElementById('d-cat');
    if (catEl) {
      if (catEl.tagName === 'INPUT') { const s = document.createElement('select'); s.id = 'd-cat'; s.className = 'select'; catEl.replaceWith(s); }
      const sel = document.getElementById('d-cat'), lbl = sel.parentElement?.querySelector('label');
      if (lbl && !lbl.querySelector('button')) lbl.outerHTML = window.withPlusBtn('Статья ДДС', 'ddsCats', 'Статья ДДС', 'd-cat');
      const cur = sel.value; sel.innerHTML = window.buildDdsCatOptions(cur,window.directorySelectMonth('d-cat'));
    }

    window.renderDdsJournal?.();
    window.renderDdsAccountCards(window.directorySelectMonth('dds-wal'));
  };
  /* === Часть 10Г: Расходы, Налоги, Долги 01.01 и ЗПВ === */
  window.addTax = event => {
    event.preventDefault();
    if (window.__skosReadOnly) return;
    const field = name => document.getElementById('tx-' + name).value;
    const tax = {org:field('org'),type:field('type'),yr:field('yr'),kv:Number(field('kv')),amt:readReportAmount(field('amt'))};
    const periods = taxPeriods(tax);
    if (!tax.org || !tax.type || !periods.length || !periods.every(isAccountingMonth) || !Number.isFinite(tax.amt)) {
      return alert('Выберите юрлицо, налог и квартал. Введите сумму.');
    }
    const matching = window.db.taxes.filter(row=>row.org===tax.org && row.type===tax.type);
    const quarterly = matching.filter(row=>!row.per && String(row.yr)===tax.yr && Number(row.kv)===tax.kv);
    if (quarterly.length>1) return alert('Найдено несколько квартальных начислений по этому налогу. Проверьте записи в журнале.');
    const existing = quarterly[0];
    if (!existing && !tax.amt) return alert('Введите сумму начисления за квартал.');
    if (!confirmQuarterTax(tax)) return;
    if (!existing && matching.some(row=>periods.includes(row.per)) &&
      !confirm('За этот квартал уже есть отдельные помесячные начисления по этому налогу. Добавить квартальную сумму отдельно? Суммы будут сложены.')) return;
    if (existing) existing.amt = tax.amt;
    else window.db.taxes.unshift({id:'t_' + crypto.randomUUID(),...tax});
    event.target.reset(); window.save(true); window.renderExpTab();
  };
  window.p4TaxFullMonth = () => {
    if (window.__skosReadOnly) return;
    const field = name => document.getElementById('tx-' + name).value;
    const sum = readReportAmount(field('amt'));
    const org = field('org'), type = field('type'), yr = field('yr');
    if (!(sum > 0) || !org || !type) return alert('Выберите юрлицо и налог, затем введите сумму.');
    const picked = prompt('Месяц (1–12), куда записать налог целиком:', '11');
    if (picked == null) return;
    const mo = picked.trim().padStart(2,'0'), per = yr + '-' + mo;
    if (!isAccountingMonth(per)) return alert('Укажите число от 1 до 12.');
    if (window.db.locked?.[per]) return alert(lockedMonthMessage(per));
    window.db.taxes.unshift({id:'tx_' + crypto.randomUUID(),per,yr,q:'Мес.' + mo,org,type,amt:sum,mSum:sum});
    document.getElementById('tx-amt').value='';
    window.save(true); window.renderExpTab();
  };
  window.editTaxRow = id => {
    const tax = (window.db.taxes || []).find(row=>String(row.id)===String(id));
    if (window.__skosReadOnly || !tax) return;
    const locked = lockedTaxMonth(tax);
    if (locked && tax.per) return alert(lockedMonthMessage(locked));
    const raw = prompt('Сумма налога (₽):',tax.per ? tax.mSum ?? tax.amt : tax.amt);
    if (raw == null) return;
    const amount = readReportAmount(raw);
    if (!Number.isFinite(amount)) return alert('Введите сумму в рублях.');
    if (!tax.per && !confirmQuarterTax(tax)) return;
    tax.amt = amount;
    if (tax.per) tax.mSum = amount;
    window.save(true); window.renderExpTab();
  };

  window.addExp = event => {
    event.preventDefault();
    if (window.__skosReadOnly) return;
    const field = name => document.getElementById('ex-' + name).value;
    const expense = {id:'e_' + crypto.randomUUID(),org:field('org'),cat:field('cat'),tit:field('tit'),
      amt:readReportAmount(field('amt')),cur:field('cur'),yr:field('yr'),mo:field('mo')};
    const month = expenseMonth(expense);
    if (!expense.org || !expense.cat || !Number.isFinite(expense.amt) || !isAccountingMonth(month)) {
      return alert('Выберите юрлицо, статью и месяц. Введите сумму.');
    }
    if (window.db.locked?.[month]) return alert(lockedMonthMessage(month));
    window.db.expenses.unshift(expense);
    event.target.reset(); window.save(true); window.renderExpTab();
  };
  window.editExpRow = id => {
    const expense = (window.db.expenses || []).find(row => String(row.id) === String(id));
    if (window.__skosReadOnly || !expense) return;
    const month = expenseMonth(expense);
    if (window.db.locked?.[month]) return alert(lockedMonthMessage(month));
    const categoryOptions = () => window.directoryRows('dictOpiuArticles',month)
      .filter(row=>!row.arch).map(row=>[row.name,row.dirLabel]);
    window.editJournalRecord('Редактировать расход', [
      ['cat','Статья ОПиУ',expense.cat,categoryOptions,{key:'dictOpiuArticles',date:month}],
      ['tit','Комментарий',expense.tit || '', 'optional'],
      ['amt','Сумма',expense.amt,'number']
    ], values => {
      if (!window.db.expenses.includes(expense)) return 'Запись обновилась. Откройте её снова.';
      if (window.db.locked?.[month]) return lockedMonthMessage(month);
      Object.assign(expense, values);
      window.save(true);
      window.renderExpTab();
    });
  };

  function deleteAccrual(key, id) {
    if (window.__skosReadOnly) return;
    const row = window.db[key].find(item=>String(item.id)===id);
    if (!row) return;
    const month = key === 'taxes' ? lockedTaxMonth(row) : expenseMonth(row);
    if (month && window.db.locked?.[month]) return alert(lockedMonthMessage(month));
    if (!confirm('Удалить начисление?')) return;
    window.db[key] = window.db[key].filter(item=>item!==row);
    window.save(true);
    window.renderExpTab();
  }

  window.p4TdAdd = () => { if (window.__skosReadOnly) return; window.ensureStore().taxDebts.unshift({ org: document.getElementById('td-o').value, tax: document.getElementById('td-t').value, debt: window.num(document.getElementById('td-a').value) }); window.save(true); window.renderExpTab(); };
  window.p4TdEdit = i => { if (window.__skosReadOnly) return; const t = window.ensureStore().taxDebts[i]; if (!t) return; const v = prompt('Новое сальдо 01.01 (₽):', t.debt); if (v !== null) { t.debt = window.num(v); window.save(true); window.renderExpTab(); } };

  const payrollCurrency = value => value === 'USD' ? 'USD' : 'RUB';
  const payrollRate = date => window.getAccountingRate(String(date || '').slice(0, 7));
  const payrollConvert = (amount, from, to, rate) => from === to ? amount : from === 'USD' ? amount * rate : amount / rate;
  const payrollMoney = (amount, currency) => new Intl.NumberFormat('ru-RU', {
    style: 'currency', currency, maximumFractionDigits: 2
  }).format(amount);
  const payrollPair = (amount, currency, rate) => {
    const other = currency === 'USD' ? 'RUB' : 'USD';
    return payrollMoney(amount, currency) + ' ≈ ' + payrollMoney(payrollConvert(amount, currency, other, rate), other);
  };

  window.p4ZpAdd = () => {
    if (window.__skosReadOnly) return;
    const field = id => document.getElementById(id);
    const emp = field('zp-e').value;
    const date = field('zp-d').value;
    const employee = window.directoryRows('staffList',date).find(row => row.name === emp && !row.arch);
    const amt = field('zp-a').valueAsNumber;
    const rate = payrollRate(date);
    if (!employee || !date || !Number.isFinite(amt) || amt <= 0 || !Number.isFinite(rate) || rate <= 0) {
      return alert('Выберите сотрудника и дату. Введите положительную сумму.');
    }
    const month = date.slice(0,7);
    if (window.db.locked?.[month]) return alert(lockedMonthMessage(month));
    const cur = payrollCurrency(field('zp-cur').value);
    const kind = field('zp-k').value;
    const wallet = window.getCashWallets(date).find(cash => cash.id === field('zp-wallet').value && cash.cur === cur && !cash.arch);
    window.ensureStore().payrollOps.unshift({date, emp, kind, amt, cur, rate, convertForBalance: true,
      ...(kind === 'Выплачено' && wallet ? {walletId: wallet.id, walletName: wallet.name} : {})});
    window.save(true);
    window.renderExpTab();
  };

  window.p4ZpEdit = index => {
    const op = window.ensureStore().payrollOps[index];
    if (window.__skosReadOnly || !op) return;
    const month = window.ddsDateKey(op.date).slice(0,7);
    if (window.db.locked?.[month]) return alert(lockedMonthMessage(month));
    window.editJournalRecord('Редактировать зарплатную операцию', [
      ['amt', 'Сумма, ' + payrollCurrency(op.cur), op.amt, 'number'],
      ...(op.kind === 'Выплачено' ? [['wallet', 'Касса выплаты', op.walletName || 'Без кассы / оплата с банка',
        ['Без кассы / оплата с банка', ...window.getCashWallets().filter(cash => cash.cur === payrollCurrency(op.cur) && !cash.arch).map(cash => cash.name)]]] : [])
    ], values => {
      if (window.ensureStore().payrollOps[index] !== op) return 'Запись обновилась. Откройте её снова.';
      if (window.db.locked?.[month]) return lockedMonthMessage(month);
      if (!Number.isFinite(values.amt) || values.amt <= 0) {
        return 'Введите положительную сумму.';
      }
      const {wallet, ...amounts} = values;
      const cash = window.getCashWallets().find(item => item.name === wallet && item.cur === payrollCurrency(op.cur));
      Object.assign(op, amounts);
      if (op.kind === 'Выплачено') {
        if (cash) { op.walletId = cash.id; op.walletName = cash.name; }
        else if (wallet === 'Без кассы / оплата с банка') { delete op.walletId; delete op.walletName; }
      }
      window.save(true);
      window.renderExpTab();
    });
  };

  let payrollFilter = {employee: '', month: ''};
  const openPayrollFolders = new Set();
  document.addEventListener('skos-section-change', () => openPayrollFolders.clear());
  window.renderExpTab = function () {
    const sec = document.getElementById('tab-exp'); if (!sec) return;
    const e = window.ensureStore(), rate = window.getAccountingRate();
    const orgOpts = window.getDictOptions(window.directoryRows('orgs',window.directorySelectMonth('td-o')));

    const txType = document.getElementById('tx-type');
    if (txType) { const c = txType.value; txType.innerHTML = window.getDictOptions(window.directoryRows('dictTaxTypes',window.directorySelectMonth('tx-type')), c); const lbl = txType.parentElement?.querySelector('label'); if (lbl && !lbl.querySelector('button')) lbl.outerHTML = window.withPlusBtn('Вид налога', 'dictTaxTypes', 'Вид налога', 'tx-type'); }
    const txAmt = document.getElementById('tx-amt');
    if (txAmt && !document.getElementById('p4-tx-btn')) { const b = document.createElement('button'); b.id = 'p4-tx-btn'; b.type = 'button'; b.className = 'btn btn-success'; b.style.marginTop = '5px'; b.textContent = '✅ Целиком за месяц'; b.onclick = window.p4TaxFullMonth; txAmt.parentNode.appendChild(b); }

    const exCat = document.getElementById('ex-cat');
    if (exCat) { const c = exCat.value; exCat.innerHTML = window.getDictOptions(window.directoryRows('dictOpiuArticles',window.directorySelectMonth('ex-cat')), c); const lbl = exCat.parentElement?.querySelector('label'); if (lbl && !lbl.querySelector('button')) lbl.outerHTML = window.withPlusBtn('Статья ОПиУ', 'dictOpiuArticles', 'Статья ОПиУ', 'ex-cat'); }

    const accrualActions = (row, locked, quarterly = false) => window.__skosReadOnly ? '' : locked && !quarterly ? `Закрыт ${window.esc(locked)}` :
      `<button type="button" class="btn" data-accrual-edit="${window.esc(row.id)}">Редактировать</button>
      ${locked ? '' : `<button type="button" class="btn btn-danger" data-accrual-delete="${window.esc(row.id)}">Удалить</button>`}`;
    const taxTable = document.getElementById('tb-tax'), expenseTable = document.getElementById('tb-exp');
    taxTable.innerHTML = (window.db.taxes || []).map(tax => {
      const period = taxPeriods(tax)[0];
      const amounts = taxAccruals(tax).map(([,cents])=>window.fmtReportRub(cents/100));
      const monthly = amounts[0]===amounts.at(-1) ? amounts[0] ?? '—' : amounts.join(' · ');
      return `<tr><td>${window.esc(tax.per || (tax.yr + ' • ' + tax.kv + ' кв.'))}</td>
        <td class="bold">${window.esc(window.directoryName('orgs',tax.org,period))}</td>
        <td>${window.esc(window.directoryName('dictTaxTypes',tax.type,period))}</td>
        <td class="num">${window.fmtReportRub(tax.amt)}</td><td class="num bold text-red">${monthly}</td>
        <td>${accrualActions(tax,lockedTaxMonth(tax),!tax.per)}</td></tr>`;
    }).join('');
    expenseTable.innerHTML = (window.db.expenses || []).map(expense => {
      const month = expenseMonth(expense);
      const foreign = expense.cur === 'USD';
      return `<tr><td>${window.esc(month)}</td><td class="bold">${window.esc(window.directoryName('orgs',expense.org,month))}</td>
        <td>${window.esc(window.directoryName('dictOpiuArticles',expense.cat,month))}</td><td>${window.esc(expense.tit)}</td>
        <td class="num">${foreign ? window.fmtU(expense.amt) : window.fmtR(expense.amt)}</td>
        <td class="num bold text-red">${window.fmtR(foreign ? expense.amt * window.getAccountingRate(month) : expense.amt)}</td>
        <td>${accrualActions(expense,window.db.locked?.[month] && month)}</td></tr>`;
    }).join('');
    for (const [body,key,edit] of [[taxTable,'taxes',window.editTaxRow],[expenseTable,'expenses',window.editExpRow]]) {
      body.onclick = event => {
        const button = event.target.closest('[data-accrual-edit],[data-accrual-delete]');
        if (!button) return;
        if (button.hasAttribute('data-accrual-edit')) edit(button.dataset.accrualEdit);
        else deleteAccrual(key,button.dataset.accrualDelete);
      };
    }

    let box = document.getElementById('p4-exp-box');
    if (!box) { box = document.createElement('div'); box.id = 'p4-exp-box'; sec.appendChild(box); }
    const stAct = window.directoryRows('staffList',window.today()).filter(s => !s.arch);
    const tdRows = e.taxDebts.map((t, i) => `<tr><td>${window.esc(t.org)}</td><td>${window.esc(t.tax)}</td><td class="num bold">${window.fmtR(t.debt)}</td><td class="num" style="white-space:nowrap"><button class="btn" onclick="p4TdEdit(${i})">Редактировать</button> <button class="btn btn-danger" onclick="p4DelRow('taxDebts',${i})">Удалить</button></td></tr>`).join('');
    const baseCurrencies = new Map(stAct.map(employee => [employee.name, payrollCurrency(employee.cur)]));
    const payrollBalances = new Map();
    for (const op of e.payrollOps) {
      const base = baseCurrencies.get(op.emp);
      const amount = window.num(op.amt);
      const converted = base && op.convertForBalance && Number(op.rate) > 0 ? payrollConvert(amount, payrollCurrency(op.cur), base, op.rate) : amount;
      const delta = (op.kind === 'Начислено' ? 1 : -1) * converted;
      payrollBalances.set(op.emp, (payrollBalances.get(op.emp) || 0) + delta);
    }
    const zpRows = stAct.map(employee => {
      const balance = Math.round((window.num(employee.initDebt) + (payrollBalances.get(employee.name) || 0)) * 100) / 100;
      const status = balance > 0 ? 'Мы должны' : balance < 0 ? 'Аванс / переплата' : 'Расчёты закрыты';
      return `<tr><td class="bold">${window.esc(employee.dirLabel)}</td><td>${window.esc(employee.role)}</td>
        <td class="num">${window.num(employee.initDebt)} ${window.esc(employee.cur)}</td>
        <td class="num bold">${payrollPair(balance, payrollCurrency(employee.cur), rate)}</td><td>${status}</td></tr>`;
    }).join('');



    box.innerHTML = `<div class="card"><div class="card-header"><div class="card-title">🏛️ Входящие налоговые долги / переплаты на 01.01</div></div><div class="form-grid" style="margin-bottom:10px"><div>${window.withPlusBtn('Юрлицо', 'orgs', 'Юрлицо', 'td-o')}<select id="td-o" class="select">${orgOpts}</select></div><div>${window.withPlusBtn('Налог', 'dictTaxTypes', 'Вид налога', 'td-t')}<select id="td-t" class="select">${window.getDictOptions(window.directoryRows('dictTaxTypes'))}</select></div><div><label>Сальдо ₽</label><input id="td-a" type="number" class="input"></div><div><button class="btn btn-primary" style="width:100%" onclick="p4TdAdd()">+ Записать</button></div></div><table><thead><tr><th>Юрлицо</th><th>Налог</th><th class="num">Сальдо 01.01</th><th></th></tr></thead><tbody>${tdRows}</tbody></table></div>
      <div class="card"><div class="card-header"><div class="card-title">👥 Зарплатная ведомость SKOS (ЗПВ)</div></div>
      <details style="margin-bottom:12px"><summary>Как провести зарплату</summary>
        <ol><li>В ведомости выберите «Начислено», чтобы увеличить долг сотруднику.</li>
        <li>Начисленный ФОТ отразите в операционных расходах за месяц работы.</li>
        <li>После выдачи денег проведите «Выплачено». Выберите валюту фактической выплаты. Наличную выплату запишите один раз в ДДС по кассе «Касса зарплаты RUB» или «Касса зарплаты USD». Банковскую выплату отражайте по фактическому счёту. При выплате из нескольких касс проведите отдельную строку на каждую часть. Выбор кассы в ведомости записывает её в историю. Движение денег внесите в ДДС по той же кассе.</li></ol>
        <a href="https://drive.google.com/file/d/1LANYDZswqMSc8buOKKpTIRc841wtmbqq/view" target="_blank" rel="noopener">Полная инструкция Word</a>
      </details><div class="form-grid" style="margin-bottom:10px"><div><label>Дата</label><input id="zp-d" type="date" class="input" value="${window.today()}"></div><div>${window.withPlusBtn('Сотрудник', 'staffList', 'Сотрудник', 'zp-e')}<select id="zp-e" class="select"><option value="">— Сотрудник —</option>${window.getDictOptions(stAct)}</select></div><div><label>Операция</label><select id="zp-k" class="select"><option>Начислено</option><option>Выплачено</option></select></div><div><label>Сумма</label><input id="zp-a" type="number" step="0.01" min="0.01" class="input"></div>
      <label>Валюта<select id="zp-cur" class="select"><option value="RUB">RUB</option><option value="USD">USD</option></select></label>
      <div id="zp-wallet-field" hidden><label for="zp-wallet">Касса выплаты</label>
        <select id="zp-wallet" class="select"></select>
        <button id="zp-wallet-manage" type="button" class="btn">Управлять кассами</button></div><div><button class="btn btn-primary" style="width:100%" onclick="p4ZpAdd()">+ Провести</button></div></div><p id="zp-preview" aria-live="polite"></p>
      <p>Остаток ведётся в валюте сотрудника. Эквивалент показан по учётному курсу: ${window.esc(rate)} ₽ за 1 USD.</p>
      <table style="margin-bottom:10px"><thead><tr><th>Сотрудник</th><th>Должность</th><th class="num">Долг 01.01</th><th class="num">Остаток</th><th>Кто должен</th></tr></thead><tbody>${zpRows}</tbody></table>
      <h3>История зарплаты</h3>
      <div class="form-grid" data-view-filters style="margin:8px 0"><label>Сотрудник<select class="select" data-payroll-employee>
        <option value="">Все сотрудники</option>${window.getDictOptions(stAct)}
      </select></label><label>Месяц<input type="month" class="input" data-payroll-month></label></div>
      <div data-payroll-history></div></div>`;

    const payEmployee = box.querySelector('#zp-e');
    const payAmount = box.querySelector('#zp-a');
    const payCurrency = box.querySelector('#zp-cur');
    const preview = box.querySelector('#zp-preview');
    const payKind = box.querySelector('#zp-k');
    const walletField = box.querySelector('#zp-wallet-field');
    const walletSelect = box.querySelector('#zp-wallet');
    const updateWallets = () => {
      walletField.hidden = payKind.value !== 'Выплачено';
      const previous = walletSelect.value;
      const options = window.getCashWallets(document.getElementById('zp-d').value)
        .filter(wallet => wallet.cur === payCurrency.value && !wallet.arch);
      walletSelect.replaceChildren(new Option('Без кассы / оплата с банка', ''),
        ...options.map(wallet => new Option(wallet.name, wallet.id)));
      if (options.some(wallet => wallet.id === previous)) walletSelect.value = previous;
    };
    const manageWallets = box.querySelector('#zp-wallet-manage');
    manageWallets.hidden = Boolean(window.__skosReadOnly);
    manageWallets.onclick = () => window.openDirectoryFolder('cash',document.getElementById('zp-d')?.value);
    const payDate = document.getElementById('zp-d');
    payDate.onchange = () => {
      window.refreshQuickSelect('staffList','zp-e');
      updateWallets();
      showPreview();
    };
    payKind.onchange = updateWallets;
    updateWallets();
    const showPreview = () => {
      const amount = payAmount.valueAsNumber, actualRate = payrollRate(payDate.value);
      preview.textContent = amount > 0 && actualRate > 0 ? payrollPair(amount, payCurrency.value, actualRate) : '';
    };
    payEmployee.onchange = () => {
      const employee = window.directoryRows('staffList',document.getElementById('zp-d').value)
        .find(row=>row.name === payEmployee.value);
      payCurrency.value = employee?.cur || 'RUB';
      updateWallets();
      showPreview();
    };
    payAmount.oninput = showPreview;
    payCurrency.onchange = () => { updateWallets(); showPreview(); };

    const employeeField = box.querySelector('[data-payroll-employee]');
    const monthField = box.querySelector('[data-payroll-month]');
    const history = box.querySelector('[data-payroll-history]');
    const fillStaffFilter = () => {
      employeeField.innerHTML = '<option value="">Все сотрудники</option>' +
        window.getDictOptions(window.directoryRows('staffList',monthField.value),payrollFilter.employee);
      payrollFilter.employee = employeeField.value;
    };
    monthField.value = payrollFilter.month;
    fillStaffFilter();
    function renderPayrollHistory() {
      const {employee, month} = payrollFilter;
      const byMonth = new Map();
      e.payrollOps.forEach((op, index) => {
        if (employee && op.emp !== employee) return;
        const date = window.ddsDateKey(op.date) || String(op.date || '');
        const candidate = date.slice(0,7);
        const period = isAccountingMonth(candidate) ? candidate : '';
        if (month && month !== period) return;
        if (!byMonth.has(period)) byMonth.set(period, []);
        byMonth.get(period).push({op, index, date});
      });

      function makeFolder(key, label, fill) {
        const folder = document.createElement('details');
        folder.className = 'journal-details';
        const summary = document.createElement('summary');
        summary.textContent = label;
        folder.append(summary);
        folder.open = openPayrollFolders.has(key);
        if (folder.open) fill?.(folder);
        folder.ontoggle = () => {
          if (!folder.isConnected || window.db.tab !== 'exp') return;
          if (folder.open) {
            openPayrollFolders.add(key);
            if (folder.children.length === 1) fill?.(folder);
          } else openPayrollFolders.delete(key);
        };
        return folder;
      }

      const renderRows = (folder, entries) => {
        entries.sort((a,b) => b.date.localeCompare(a.date) || a.index - b.index);
        const rows = entries.map(({op, index}) => `<tr>
        <td>${window.esc(op.date)}</td><td class="bold">${window.esc(window.directoryName('staffList',op.emp,op.date))}</td><td>${window.esc(op.kind)}${op.walletName ? `<div>${window.esc(window.directoryWallet(op.walletId,op.date)?.name || op.walletName)}</div>` : ''}</td>
        <td class="num bold">${payrollPair(window.num(op.amt), payrollCurrency(op.cur), Number(op.rate) || payrollRate(op.date))}
        <div>${op.rate ? 'Курс ' + window.esc(op.rate) : 'Оценка по месячному курсу'}</div></td><td class="num">
        ${window.__skosReadOnly ? '' : window.db.locked?.[window.ddsDateKey(op.date).slice(0,7)] ? 'Месяц закрыт' : `<button class="btn" onclick="p4ZpEdit(${index})">Редактировать</button>
        <button class="btn btn-danger" onclick="p4DelRow('payrollOps',${index})">Удалить</button>`}</td></tr>`).join('');
        folder.insertAdjacentHTML('beforeend', `<div style="overflow-x:auto"><table><thead><tr>
          <th>Дата</th><th>Сотрудник</th><th>Операция</th><th class="num">Сумма</th><th></th>
          </tr></thead><tbody>${rows}</tbody></table></div>`);
      };

      history.replaceChildren();
      const years = new Map();
      const withCount = (label, count) => label + ' · ' + count + ' оп.';
      for (const [period, entries] of [...byMonth].sort(([a],[b]) => b.localeCompare(a))) {
        const folder = makeFolder(period, withCount(period ? monthName(period) : 'Без даты', entries.length),
          target => renderRows(target, entries));
        if (!period) {
          history.append(folder);
          continue;
        }
        const year = period.slice(0,4);
        if (!years.has(year)) {
          const parent = makeFolder(year, year);
          years.set(year, {parent, count:0});
          history.append(parent);
        }
        const group = years.get(year);
        group.count += entries.length;
        group.parent.firstElementChild.textContent = withCount(year, group.count);
        group.parent.append(folder);
      }
      if (!byMonth.size) history.textContent = 'За выбранный период записей нет.';
    }
    employeeField.onchange = monthField.onchange = () => {
      payrollFilter = {employee: employeeField.value, month: monthField.value};
      fillStaffFilter();
      renderPayrollHistory();
    };
    renderPayrollHistory();
  };
  /* === Часть 10Д-1: Контрагенты и Основные средства (ОС) === */
  window.fixedAssetAmounts = asset => {
    const full = window.num(asset.qty || 1) * window.num(asset.price);
    const months = Math.max(1, window.num(asset.months) || 24);
    const passed = Math.max(0, Math.min(months, window.num(asset.passed)));
    const monthly = full / months;
    return {full, months, passed, monthly, remaining: Math.max(0, full - monthly * passed)};
  };
  let editedAsset = null;
  let assetSearch = window.loadViewFilter('assetSearch',''), assetStatus = window.loadViewFilter('assetStatus','all');
  window.p4FilterAssets = () => {
    const panel = document.getElementById('fixed-assets-panel');
    if (!panel) return;
    assetSearch = panel.querySelector('[name=assetSearch]').value;
    assetStatus = panel.querySelector('[name=assetStatus]').value;
    window.saveViewFilter('assetSearch',assetSearch);
    window.saveViewFilter('assetStatus',assetStatus);
    const term = assetSearch.trim().toLocaleLowerCase('ru');
    let shown = 0;
    for (const row of panel.querySelectorAll('[data-asset-status]')) {
      row.hidden = (assetStatus !== 'all' && row.dataset.assetStatus !== assetStatus) ||
        !row.dataset.assetSearch.toLocaleLowerCase('ru').includes(term);
      if (!row.hidden) shown++;
    }
    panel.querySelector('[data-asset-empty]').hidden = shown > 0;
  };
  window.p4OsAdd = event => {
    event.preventDefault();
    if (window.__skosReadOnly) return;
    const form = event.currentTarget;
    const {name, qty, price, months, passed, room, assetStart} = Object.fromEntries(new FormData(form));
    if (!name.trim() || Number(passed) > Number(months)) return alert('Укажите название и проверьте срок амортизации.');
    if (assetStart && !isAccountingMonth(assetStart)) return alert('Укажите месяц ввода в эксплуатацию.');
    const values = {name:name.trim(), qty:Number(qty), price:Number(price), months:Number(months), passed:Number(passed), room:room.trim()};
    const list = window.ensureStore().osList;
    const active = list.includes(editedAsset) ? editedAsset : null;
    if (assetStart && assetStart!==fixedAssetStartMonth(active)) values.assetStart = assetStart;
    if (!assetStart && fixedAssetStartMonth(active)) values.assetStart = '';
    if (active) Object.assign(active, values);
    else list.unshift(values);
    window.p4OsCancel();
    window.save(true);
  };
  window.p4OsEdit = index => {
    if (window.__skosReadOnly) return;
    editedAsset = window.ensureStore().osList[index];
    window.renderSupTab();
    document.querySelector('#p4-sup-box [name=name]')?.focus();
  };
  window.p4OsCancel = () => { editedAsset = null; window.renderSupTab(); };
  window.p4OsArchive = index => {
    if (window.__skosReadOnly) return;
    const asset = window.ensureStore().osList[index];
    if (!asset) return;
    const month = window.today().slice(0, 7);
    asset.archivePeriods ||= [];
    if (asset.arch) {
      const latest = asset.archivePeriods.at(-1);
      if (latest && !latest.to) latest.to = month;
    } else asset.archivePeriods.push({from:month});
    asset.arch = !asset.arch;
    window.save(true);
    window.renderSupTab();
  };

  window.renderSupTab = function () {
    const sec = document.getElementById('tab-sup'); if (!sec) return;
    Array.from(sec.children).forEach(ch => { if (ch.id !== 'p4-sup-box') ch.classList.add('hidden'); });
    const e = window.ensureStore();
    let box = document.getElementById('p4-sup-box');
    if (!box) { box = document.createElement('div'); box.id = 'p4-sup-box'; sec.insertBefore(box, sec.firstChild); }

    const activeEdit = e.osList.includes(editedAsset) ? editedAsset : null;
    const osField = (key, label, value, attrs='') => `<label>${label}<input class="input" name="${key}" value="${window.esc(activeEdit?.[key] ?? value)}" ${attrs}></label>`;
    const oRows = e.osList.map((asset,index) => {
      const {full, months, passed, monthly, remaining} = window.fixedAssetAmounts(asset);
      const start = fixedAssetStartMonth(asset);
      const formattedStart = start ? start.slice(5)+'.'+start.slice(0,4) : '—';
      return `<tr data-journal-period="${window.esc(start)}" data-asset-status="${asset.arch ? 'archived' : 'active'}" data-asset-search="${window.esc(asset.name + ' ' + (asset.room || 'Цех'))}"><td class="bold">${window.esc(asset.name)}</td><td>${window.esc(asset.room || 'Цех')}</td><td>${formattedStart}</td>
        <td class="num">${window.fmtR(full)}</td><td class="num">${passed} / ${months}</td>
        <td class="num">${window.fmtR(monthly)}</td><td class="num">${window.fmtR(remaining)}</td><td>${asset.arch?'В архиве':'Активно'}</td>
        ${window.__skosReadOnly?'':`<td><button class="btn" onclick="p4OsEdit(${index})">Редактировать</button>
        <button class="btn" onclick="p4OsArchive(${index})">${asset.arch?'Восстановить':'В архив'}</button>
        <button class="btn btn-danger" onclick="p4DelRow('osList',${index})">Удалить</button></td>`}</tr>`;
    }).join('');


    box.innerHTML = `<div class="card" id="contractor-reconciliation"></div>
      <div class="card" id="fixed-assets-panel"><div class="card-header"><div class="card-title">🖥️ Основные средства (ОС) и Амортизация</div></div>
        <p>Месяц ввода в эксплуатацию определяет, с какого периода начисляется амортизация в ОПиУ. Текущая остаточная стоимость рассчитывается по введённым месяцам износа.</p>
        ${window.__skosReadOnly?'':`<form class="form-grid" onsubmit="p4OsAdd(event)" style="margin:10px 0">
          ${osField('name','Название','','required')}${osField('qty','Количество',1,'type="number" min="1" step="1" required')}
          ${osField('price','Цена за единицу, ₽','','type="number" min="0.01" step="0.01" required')}
          ${osField('months','Срок, мес.',36,'type="number" min="1" step="1" required')}
          <label>Месяц ввода в эксплуатацию<input class="input" name="assetStart" type="month" value="${window.esc(fixedAssetStartMonth(activeEdit))}"></label>
          ${osField('passed','Прошло, мес.',0,'type="number" min="0" step="1" required')}
          ${osField('room','Местоположение','Цех')}
          <button type="submit" class="btn btn-primary">${activeEdit?'Сохранить изменения':'+ Добавить ОС'}</button>
          ${activeEdit?'<button type="button" class="btn" onclick="p4OsCancel()">Отмена</button>':''}
        </form>`}
        <div class="form-grid" data-view-filters style="margin:10px 0">
          <label>Поиск по ОС<input type="search" class="input" name="assetSearch" value="${window.esc(assetSearch)}" oninput="p4FilterAssets()"></label>
          <label>Статус<select class="select" name="assetStatus" onchange="p4FilterAssets()">
            <option value="all">Все</option><option value="active">Активные</option><option value="archived">Архив</option>
          </select></label></div>
        <div style="overflow-x:auto"><table><thead><tr><th>Объект</th><th>Где</th><th>Месяц ввода</th><th class="num">Стоимость, ₽</th>
        <th class="num">Прошло / срок</th><th class="num">Норма в месяц, ₽</th><th class="num">Остаточная стоимость, ₽</th><th>Статус</th>
        ${window.__skosReadOnly?'':'<th>Действия</th>'}</tr></thead><tbody>${oRows}<tr data-asset-empty hidden><td colspan="${window.__skosReadOnly ? 8 : 9}">Нет записей по выбранному фильтру.</td></tr></tbody></table></div></div>`;
    window.renderContractorReconciliation(box.querySelector('#contractor-reconciliation'));
    box.querySelector('[name=assetStatus]').value = assetStatus;
    window.p4FilterAssets();
  };
  /* === Часть 10Д-2: Справочники, Настройки юрлиц, Вход и Запуск === */
  window.p4DictSub = sub => { window.ensureStore().dictSub = sub; window.save(); window.renderDictTab(); };
  window.p4DictAdd = key => {
    const e = window.ensureStore(), nm = (document.getElementById('d-nm')?.value || '').trim(); if (!nm) return alert('Введите название!');
    if (key === 'staffList') e.staffList.unshift({ name: nm, role: (document.getElementById('d-role')?.value || '').trim(), art: document.getElementById('d-art')?.value || 'ФОТ офис', cur: document.getElementById('d-cur')?.value || 'RUB', initDebt: window.num(document.getElementById('d-debt')?.value), arch: false });
    else if (key === 'contractors') e.contractors.unshift({ name: nm, art: document.getElementById('d-art')?.value || 'Аренда склада', cur: document.getElementById('d-cur')?.value || 'RUB', initDebt: window.num(document.getElementById('d-debt')?.value), arch: false });
    else e[key].unshift({ name: nm, arch: false });
    window.save(true); window.renderDictTab();
  };
  window.p4DictEdit = (key, i) => { const it = window.ensureStore()[key]?.[i]; if (!it) return; const nw = prompt('Название:', it.name); if (nw) it.name = nw.trim(); if (key === 'staffList' || key === 'contractors') { const nd = prompt('Сальдо 01.01:', it.initDebt || 0); if (nd !== null) it.initDebt = window.num(nd); } window.save(true); window.renderDictTab(); };
  window.p4DictArch = (key, i) => { const it = window.ensureStore()[key]?.[i]; if (it) { it.arch = !it.arch; window.save(true); window.renderDictTab(); } };
  window.p4DictDel = (key, i) => { const e = window.ensureStore(); if (e[key]?.[i] && confirm('Удалить?')) { e[key].splice(i, 1); window.save(true); window.renderDictTab(); } };
  window.p4AddCustomDictFolder = () => { const t = prompt('Название новой папки:'); if (!t || !t.trim()) return; const e = window.ensureStore(), id = 'cust_' + Date.now(); e[id] = []; e.customDictFolders.push({ id, key: id, title: '📁 ' + t.trim() }); e.dictSub = id; window.save(true); window.renderDictTab(); };

  window.renderDictTab = function () {
    const sec = document.getElementById('tab-dict'); if (!sec) return;
    const e = window.ensureStore();
    const baseFolders = [
      { id: 'opiu', key: 'dictOpiuArticles', title: '📊 Статьи ОПиУ' }, { id: 'ctrs', key: 'contractors', title: '🤝 Контрагенты' },
      { id: 'staff', key: 'staffList', title: '👥 Сотрудники' }, { id: 'taxes', key: 'dictTaxTypes', title: '🏛️ Виды налогов' },
      { id: 'cats', key: 'dictMatCats', title: '🧵 Категории сырья' }, { id: 'units', key: 'dictUnits', title: '📏 Ед. измерения' }, { id: 'sups', key: 'dictSuppliers', title: '🌍 Поставщики' }
    ].concat(e.customDictFolders || []);
    const cur = baseFolders.find(f => f.id === e.dictSub) || baseFolders;
    const list = e[cur.key] || [];
    let extra = '';
    if (cur.key === 'staffList') extra = '<div><label>Должность</label><input id="d-role" class="input"></div><div><label>Валюта</label><select id="d-cur" class="select"><option>RUB</option><option>USD</option></select></div><div><label>Долг 01.01</label><input id="d-debt" type="number" class="input" value="0"></div>';
    else if (cur.key === 'contractors') extra = `<div><label>Статья ОПиУ</label><select id="d-art" class="select">${window.getDictOptions(window.directoryRows('dictOpiuArticles'))}</select></div><div><label>Валюта</label><select id="d-cur" class="select"><option>RUB</option><option>USD</option></select></div><div><label>Сальдо 01.01</label><input id="d-debt" type="number" class="input" value="0"></div>`;
    const rows = list.map((it, i) => `<tr style="${it.arch ? 'opacity:0.5' : ''}"><td class="bold">${window.esc(it.name)}</td><td>${it.initDebt ? '01.01: ' + it.initDebt + ' ' + (it.cur || 'RUB') : 'Активен'}</td><td class="num" style="white-space:nowrap"><button class="btn" onclick="p4DictEdit('${cur.key}',${i})">Редактировать</button> <button class="btn" onclick="p4DictArch('${cur.key}',${i})">📦</button> <button class="btn btn-danger" onclick="p4DictDel('${cur.key}',${i})">Удалить</button></td></tr>`).join('');
    sec.innerHTML = `<div class="card"><div class="card-header"><div class="card-title">📚 Единые справочники SKOS</div><button class="btn btn-success" onclick="p4AddCustomDictFolder()">+ Новая папка</button></div><div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${baseFolders.map(f => `<button class="btn ${f.id === cur.id ? 'btn-primary' : ''}" onclick="p4DictSub('${f.id}')">${f.title} (${(e[f.key] || []).length})</button>`).join('')}</div><div class="form-grid" style="margin-bottom:10px"><div><label>Название</label><input id="d-nm" class="input"></div>${extra}<div><button class="btn btn-primary" style="width:100%" onclick="p4DictAdd('${cur.key}')">+ Добавить</button></div></div><table><thead><tr><th>Название</th><th>Параметры</th><th class="num">Действия</th></tr></thead><tbody>${rows || '<tr><td colspan="3">Пусто</td></tr>'}</tbody></table></div>`;
  };


  window.fillAllSelects = section => {
    const needs = (...tabs) => !section || tabs.includes(section);
    const value = id => document.getElementById(id)?.value;
    const fill = (id, html, fallback = '') => {
      const select = document.getElementById(id);
      if (!select || select.tagName !== 'SELECT') return;
      if (select.innerHTML === html) return;
      const old = select.value;
      select.innerHTML = html;
      if ([...select.options].some(option=>option.value===old)) select.value = old;
      else if (fallback) select.value = fallback;
    };
    for (const [id,tabs] of [
      ['f-org',['dash','opiu']],['up-org',['rep']],['tx-org',['exp']],['ex-org',['exp']],['mn-org',['rep']]
    ]) {
      if (!needs(...tabs)) continue;
      const summary = id==='f-org' && (section || window.db.tab)==='dash';
      const date = (summary && window.skosSummaryPeriod?.view.range?.through) || window.directorySelectMonth(id);
      let rows = window.directoryRows('orgs',date);
      if (id==='f-org') {
        const visible = activeFinanceOwner();
        const byName = new Map([...(window.db.orgs || []),...rows].filter(row=>row?.name && visible(row.id || row.name))
          .map(row=>[row.name,{...row,arch:false}]));
        const selected = document.getElementById(id).selectedOptions[0];
        if (selected?.value && selected.value!=='ALL' && visible(selected.value) && !selected.value.startsWith('DOT:') && !byName.has(selected.value)) {
          byName.set(selected.value,{name:selected.value,dirLabel:selected.textContent});
        }
        rows = [...byName.values()];
      }
      const dotOptions = summary && window.skosDotMarketplaceSchema?.shops ? '<optgroup label="Ozon · магазины DOT"><option value="DOT:ALL">Ozon · все 3 магазина (DOT)</option>'+Object.entries(window.skosDotMarketplaceSchema.shops).map(([id,name])=>'<option value="DOT:'+id+'">'+window.esc(name)+' · '+id+'</option>').join('')+'</optgroup>' : '';
      fill(id,(id === 'f-org' ? '<option value="ALL">Все аккаунты</option>' : '') + window.getDictOptions(rows.filter(row=>!String(row.name).startsWith('DOT:')), value(id))+dotOptions);
    }
    if (needs('dds')) {
      for (const id of ['dds-wal','d-wal','tr-from','tr-to']) {
        const wallets = window.directoryWallets(window.directorySelectMonth(id)).filter(row=>!row.arch);
        fill(id,wallets.map(row=>`<option value="${window.esc(row.id)}">${window.esc(row.name)} [${row.cur}]</option>`).join(''));
      }
      const paymentMonth = window.directorySelectMonth('d-wal');
      fill('d-party','<option value="">Не указан</option>'+counterpartyOptions(paymentMonth)
        .map(([name,label])=>`<option value="${window.esc(name)}">${window.esc(label)}</option>`).join(''));
      fill('d-cat',window.buildDdsCatOptions(value('d-cat'),paymentMonth));
    }
    if (needs('exp')) {
      fill('tx-type',window.getDictOptions(window.directoryRows('dictTaxTypes',window.directorySelectMonth('tx-type')),value('tx-type')));
      fill('ex-cat',window.getDictOptions(window.directoryRows('dictOpiuArticles',window.directorySelectMonth('ex-cat')),value('ex-cat')));
    }
    if (needs('rep')) {
      for (const id of ['up-mp','mn-mp']) fill(id,window.directoryMarketplaces().map(([code,name])=>`<option value="${code}">${window.esc(name)}</option>`).join(''));
      window.refreshMarketplaceShopSelectors?.();
    }
  };


  window.applyGuestRestrictions = () => {
    window.__skosReadOnly = true;
    document.getElementById('usd-rate').readOnly = true;
    document.body.classList.add('skos-viewer');
  };

  window.addEventListener('DOMContentLoaded', () => {
    window.ensureStore();
    const rate = document.getElementById('usd-rate');
    rate.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing || rate.readOnly) return;
      event.preventDefault();
      rate.blur();
    });
    window.addEventListener('pagehide', () => {
      if (document.activeElement === rate && !rate.readOnly && rate.value !== displayedRate(window.curPer())) {
        window.setRate(rate.value);
      }
    });
    const [currentYear, currentMonth] = window.today().split('-');
    for (const id of ['f-yr', 'up-yr', 'tx-yr', 'ex-yr', 'mn-yr']) {
      const select = document.getElementById(id);
      if (!select) continue;
      let options = id === 'f-yr' ? '<option value="ALL">Все года (2020–2050)</option>' : '';
      for (let year = 2020; year <= 2050; year++) {
        options += `<option value="${year}"${String(year) === currentYear ? ' selected' : ''}>${year}</option>`;
      }
      select.innerHTML = options;
    }
    for (const id of ['up-mo', 'ex-mo', 'mn-mo']) {
      const select = document.getElementById(id);
      if (select) select.value = currentMonth;
    }
    window.fillAllSelects();
    restoreSummaryFilters();
    const requestedView = new URLSearchParams(location.search).get('view');
    window.tab(['help','dot-reports'].includes(requestedView) ? requestedView : 'dash');
    window.onPerChange();
  });
    /* === Финал (Часть 1/2): Google Облако, Бэкап и Шаблон ШК === */
  function getPickedFile(ev) {
    const fl = ev && ev.target && ev.target.files;
    return (fl && fl.length) ? Array.from(fl).shift() : null;
  }

  function readSkosBackup(text) {
    return JSON.parse(text,(key,value)=>{
      if (key === '__proto__') throw new Error('В резервной копии есть недопустимое поле.');
      return value;
    });
  }

  window.importJson = function (ev) {
    if (window.__skosReadOnly) return;
    const f = getPickedFile(ev); if (!f) return; ev.target.value = '';
    const r = new FileReader();
    r.onload = async function (e) {
      if (window.__skosReadOnly) return;
      try {
        const payload = readSkosBackup(e.target.result);
        if (payload?.format === 'skos-transfer-2026-v1') {
          window.applySheetsTransfer2026(payload);
          return;
        }
        if (!window.restoreSkosPortableBackup) throw new Error('Безопасное восстановление пока не загружено.');
        await window.restoreSkosPortableBackup(payload);
      } catch (err) {
        alert('Бэкап не загружен. ' + (err.name === 'QuotaExceededError' ? 'В браузере не хватило места для черновика.' : err.message));
      }
    };
    r.readAsText(f, 'UTF-8');
  };

  window.downloadFullSkuTemplate = function () {
    const skus = window.db.skus || [], fNames = window.getFolderNames();
    let csv = '\uFEFFAртикул продавца;ШК;Название;Себестоимость USD\r\n';
    if (skus.length) {
      skus.forEach(s => { const art = window.normStr(s.art) || 'Без артикула', bc = window.normStr(s.bc), nm = window.normStr(fNames[art] || s.name || art); csv += '"' + art.replace(/"/g, '""') + '";"' + bc.replace(/"/g, '""') + '";"' + nm.replace(/"/g, '""') + '";' + String(window.num(s.usd)).replace('.', ',') + '\r\n'; });
    } else csv += 'SKOS-B;2043192743629;Брюки мужские зауженные;6,60\r\n';
    window.skosDownload(new Blob([csv], {type:'text/csv;charset=utf-8'}), 'shablon_sebestoimost_SKOS_' + window.today() + '.csv');
  };

  const _origSkuRenderEnd = window.renderSkuTab;
  window.renderSkuTab = function () {
    if (typeof _origSkuRenderEnd === 'function') _origSkuRenderEnd.apply(this, arguments);
    const hdr = document.querySelector('#tab-sku .card:first-child .card-header');
    if (hdr && !document.getElementById('skos-tpl-dl-btn')) {
      const wrap = hdr.querySelector('div:last-child') || hdr, btn = document.createElement('button');
      btn.id = 'skos-tpl-dl-btn'; btn.type = 'button'; btn.className = 'btn btn-primary'; btn.style.marginRight = '6px'; btn.textContent = '📄 Шаблон'; btn.onclick = window.downloadFullSkuTemplate;
      wrap.insertBefore(btn, wrap.firstChild);
    }
  };
  /* === Финал (Часть 2/2): Выписки всех банков ДДС, Остатки 01.01 и Защита курса === */
  window.importBankCsv = async function (ev) {
    if (window.__skosReadOnly) return;
    const f = getPickedFile(ev); if (!f) return; ev.target.value = '';
    const walId = document.getElementById('dds-wal').value, batchId = 'b_' + Date.now();
    window.showToastProgress('⏳ Чтение выписки...');
    try {
      const buf = await f.arrayBuffer();
      let txt = new TextDecoder('utf-8').decode(buf);
      if (txt.includes('\uFFFD')) txt = new TextDecoder('windows-1251').decode(buf);
      txt = txt.replace(/^\uFEFF/, '');

      const rows = []; let row = [], cell = '', inQ = false;
      for (let i = 0; i < txt.length; i++) {
        const ch = txt.charAt(i), nx = txt.charAt(i + 1);
        if (ch === '"') { if (inQ && nx === '"') { cell += '"'; i++; } else inQ = !inQ; }
        else if ((ch === ';' || ch === '\t') && !inQ) { row.push(cell.split('\r').join('').split('\n').join(' ').trim()); cell = ''; }
        else if ((ch === '\n' || ch === '\r') && !inQ) {
          if (ch === '\r' && nx === '\n') i++;
          row.push(cell.split('\r').join('').split('\n').join(' ').trim());
          if (row.some(x => x !== '')) rows.push(row);
          row = []; cell = '';
        } else cell += ch;
      }
      if (cell || row.length) { row.push(cell.trim()); rows.push(row); }

      const hdrIdx = rows.findIndex(c => c.join(' ').toLowerCase().includes('дата') || c.join(' ').toLowerCase().includes('сумма') || c.join(' ').toLowerCase().includes('списание'));
      const hdr = hdrIdx >= 0 ? rows.at(hdrIdx).map(x => x.toLowerCase()) : [];
      const iDc = hdr.indexOf('d_c');
      const iDt = hdr.indexOf('дата операции') >= 0 ? hdr.indexOf('дата операции') : (hdr.indexOf('date_oper') >= 0 ? hdr.indexOf('date_oper') : hdr.findIndex(h => h.includes('дата')));
      const iIn = hdr.findIndex(h => (h.includes('зачислен') || h.includes('приход') || h.includes('поступлен') || h.includes('кредит')) && !h.includes('ост') && !h.includes('обор'));
      const iOut = hdr.findIndex(h => (h.includes('списан') || h.includes('расход') || h.includes('дебет')) && !h.includes('ост') && !h.includes('обор'));
      const iSum = hdr.indexOf('sum_rur') >= 0 ? hdr.indexOf('sum_rur') : hdr.findIndex(h => h === 'сумма' || h.includes('сумма операц'));
      const iCtr = hdr.findIndex(h => h.includes('контрагент') && !h.includes('инн') && !h.includes('бик') && !h.includes('счёт') && !h.includes('банк'));
      const iText = hdr.findIndex(h => h.includes('назначен') || h === 'text70');

      let added = 0, skip = 0, sumIn = 0, sumOut = 0, toCash = 0;
      const newOps = [];
      for (let idx = (hdrIdx >= 0 ? hdrIdx + 1 : 0); idx < rows.length; idx++) {
        const c = rows.at(idx); if (!c || c.length < 3) continue;
        const lowFull = c.join(' ').toLowerCase();
        if (lowFull.includes('входящий остаток') || lowFull.includes('исходящий остаток') || lowFull.includes('итого')) continue;
        let rawDt = (iDt >= 0 && c.at(iDt)) ? c.at(iDt).trim() : '';
        if (!rawDt || rawDt.length < 8 || rawDt.length > 10) rawDt = c.find(x => { const s = String(x || '').trim(); return s.length >= 8 && s.length <= 10 && (s.includes('.') || s.includes('-')); }) || '';
        if (!rawDt) continue;
        const dt = rawDt.indexOf('-') === 4 ? rawDt.split('-').reverse().join('.') : rawDt;

        let amt = 0;
        if (iDc >= 0 && iSum >= 0) { const v = Math.abs(window.num(c.at(iSum))), dc = String(c.at(iDc) || '').toUpperCase(); amt = dc === 'D' ? -v : (dc === 'C' ? v : 0); }
        else if (iIn >= 0 || iOut >= 0) { const vIn = iIn >= 0 ? Math.abs(window.num(c.at(iIn))) : 0, vOut = iOut >= 0 ? Math.abs(window.num(c.at(iOut))) : 0; amt = vIn > 0 ? vIn : (vOut > 0 ? -vOut : 0); }
        else if (iSum >= 0) amt = window.num(c.at(iSum));
        if (!amt || Math.abs(amt) > 500000000) continue;

        const desc = ((iCtr >= 0 && c.at(iCtr)) ? c.at(iCtr) + ' — ' : '') + ((iText >= 0 && c.at(iText)) ? c.at(iText) : '');
        const lowDesc = desc.toLowerCase(), hash = walId + '_' + dt + '_' + amt + '_' + lowDesc.slice(0, 40) + '_' + idx;
        if (window.db.ddsHashes[hash]) { skip++; continue; }
        window.db.ddsHashes[hash] = true;
        if (amt > 0) sumIn += amt; else sumOut += Math.abs(amt);

        let cat = amt >= 0 ? 'Прочие поступления' : 'Прочие расходы';
        if (lowFull.includes('вайлдберриз') || lowFull.includes('wildberries') || lowFull.includes('рвб')) cat = 'Поступление от ВБ';
        else if (lowFull.includes('озон') || lowFull.includes('интернет решения')) { if (amt > 0) cat = 'Поступление от Озон'; }
        else if (lowFull.includes('яндекс') || lowFull.includes('спичкин')) { if (amt > 0) cat = 'Поступление от ЯМ'; }
        else if (lowDesc.includes('комисс') || lowDesc.includes('рко') || lowDesc.includes('обслуживан') || lowDesc.includes('лицензионн') || lowDesc.includes('маркзнак')) cat = 'Комиссия РКО';
        else if (lowDesc.includes('налог') || lowDesc.includes('уфнс') || lowDesc.includes('енс') || lowDesc.includes('енп')) cat = 'ЕНП';
        else if (lowDesc.includes('выдача наличных') || lowDesc.includes('снятие') || lowDesc.includes('перевод собственных')) {
          cat = amt >= 0 ? 'Поступление — Перевод между счетами' : 'Выбытие — Перевод между счетами';
          if (amt < 0) { newOps.push({ id: 'd_' + Date.now() + '_' + idx + '_c', date: dt, wal: 'c1', cat: 'Поступление — Перевод между счетами', amt: Math.abs(amt), note: 'Из банка: ' + desc.slice(0, 90), batchId }); toCash += Math.abs(amt); }
        }
        newOps.push({ id: 'd_' + Date.now() + '_' + idx, date: dt, wal: walId, cat, amt, note: desc.slice(0, 140), batchId });
        added++;
      }
      if (newOps.length) window.db.dds.unshift(...newOps);
      window.save(true);
      window.renderDdsTab();
      window.showToastProgress('✅ Выписка загружена!', 2000);
      alert('✅ Выписка загружена! Операций: ' + added + ' (дублей: ' + skip + ')\nПриход: +' + window.fmtR(sumIn) + ' | Расход: −' + window.fmtR(sumOut));
    } catch (err) { alert('❌ Ошибка чтения выписки: ' + err.message); }
  };

  window.saveInitBalances = function () {
    if (window.__skosReadOnly) return;
    const initial = window.db.initBalances || {};
    const updates = [...document.querySelectorAll('.skos-init-inp')].filter(input=>
      (input.value === '' ? 0 : input.valueAsNumber) !== window.num(initial[input.dataset.wal]))
      .map(input=>[input.dataset.wal,readReportAmount(input.value) ?? 0]);
    if (updates.some(([,amount])=>Number.isNaN(amount))) return alert('Проверьте суммы начальных остатков.');
    if (!updates.length) return;
    if (Object.entries(window.db.locked || {}).some(([month,locked])=>locked && isAccountingMonth(month)) &&
      !confirm('Изменение исходных остатков повлияет на ДДС закрытых месяцев. Сохранить новые остатки?')) return;
    window.db.initBalances = {...initial,...Object.fromEntries(updates)};
    window.save(true); window.renderDdsTab();
    alert('Начальные остатки сохранены в этом браузере. Для публикации откройте «Сводка → Облако».');
  };

    /* === Папка «📏 Размерный ряд» в Справочниках + Фильтр размеров в ABC + Очиститель === */
  const _origEnsureSizes = window.ensureStore;
  window.ensureStore = function () {
    const e = _origEnsureSizes.apply(this, arguments);
    if (!Array.isArray(e.dictSizes)) {
      e.dictSizes = [
        { name: 'XS', arch: false }, { name: 'S', arch: false }, { name: 'M', arch: false },
        { name: 'L', arch: false }, { name: 'XL', arch: false }, { name: '2XL', arch: false },
        { name: '3XL', arch: false }, { name: '4XL', arch: false },
        { name: '44', arch: false }, { name: '46', arch: false }, { name: '48', arch: false },
        { name: '50', arch: false }, { name: '52', arch: false }, { name: '54', arch: false }, { name: '56', arch: false }
      ];
    }
    return e;
  };

  // Добавляем папку «📏 Размерный ряд» в раздел «📚 Справочники»
  const _origRenderDictSizes = window.renderDictTab;
  window.renderDictTab = function () {
    const e = window.ensureStore();
    if (e.dictSub === 'sizes') {
      const sec = document.getElementById('tab-dict');
      if (!sec) return;
      const baseFolders = [
        { id: 'opiu', key: 'dictOpiuArticles', title: '📊 Статьи ОПиУ' }, { id: 'ctrs', key: 'contractors', title: '🤝 Контрагенты' },
        { id: 'staff', key: 'staffList', title: '👥 Сотрудники' }, { id: 'taxes', key: 'dictTaxTypes', title: '🏛️ Виды налогов' },
        { id: 'cats', key: 'dictMatCats', title: '🧵 Категории сырья' }, { id: 'units', key: 'dictUnits', title: '📏 Ед. измерения' },
        { id: 'sups', key: 'dictSuppliers', title: '🌍 Поставщики' }, { id: 'sizes', key: 'dictSizes', title: '📏 Размерный ряд' }
      ].concat(e.customDictFolders || []);
      const rows = (e.dictSizes || []).map((it, i) => '<tr style="' + (it.arch ? 'opacity:0.5' : '') + '"><td class="bold">' + window.esc(it.name) + '</td><td>Активен</td><td class="num" style="white-space:nowrap"><button class="btn" onclick="p4DictEdit(\'dictSizes\',' + i + ')">Редактировать</button> <button class="btn btn-danger" onclick="p4DictDel(\'dictSizes\',' + i + ')">Удалить</button></td></tr>').join('');
      sec.innerHTML = '<div class="card"><div class="card-header"><div class="card-title">📚 Единые справочники SKOS</div><button class="btn btn-success" onclick="p4AddCustomDictFolder()">+ Новая папка</button></div><div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">' + baseFolders.map(f => '<button class="btn ' + (f.id === 'sizes' ? 'btn-primary' : '') + '" onclick="p4DictSub(\'' + f.id + '\')">' + f.title + ' (' + (e[f.key] || []).length + ')</button>').join('') + '</div><div class="form-grid" style="margin-bottom:10px"><div><label>Размер (например 48 или XL)</label><input id="d-nm" class="input"></div><div><button class="btn btn-primary" style="width:100%" onclick="p4DictAdd(\'dictSizes\')">+ Добавить размер</button></div></div><table><thead><tr><th>Размер</th><th>Статус</th><th class="num">Действия</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
      return;
    }
    _origRenderDictSizes.apply(this, arguments);
    const navBar = document.querySelector('#tab-dict .card > div:nth-child(2)');
    if (navBar && !navBar.querySelector('[data-sz-btn]')) {
      const b = document.createElement('button');
      b.className = 'btn'; b.dataset.szBtn = '1';
      b.textContent = '📏 Размерный ряд (' + (e.dictSizes || []).length + ')';
      b.onclick = () => window.p4DictSub('sizes');
      navBar.appendChild(b);
    }
  };

  // Определение размера по справочнику и артикулу + наполнение списка «Размер» в ABC
  const _origResolveSize = window.resolveMetaFast;
  window.resolveMetaFast = function (idx, bcRaw, artRaw, nameRaw) {
    const res = _origResolveSize.apply(this, arguments);
    if (!res.siz || res.siz === '—') {
      const src = (' ' + String(artRaw || '') + ' ' + String(nameRaw || '') + ' ' + String(bcRaw || '') + ' ').toUpperCase().replace(/Х/g, 'X');
      const dictList = idx.fallbackSizes ||= window.directoryRows('dictSizes').filter(row=>!row.arch)
        .map(row=>String(row.name || '').toUpperCase().replace(/Х/g,'X')).filter(Boolean).sort((a,b)=>b.length-a.length);
      for (let i = 0; i < dictList.length; i++) {
        const sz = dictList.at(i);
        if (src.includes(' ' + sz + ' ') || src.includes('-' + sz + ' ') || src.includes('-' + sz + '-') || src.endsWith(sz + ' ')) {
          res.siz = sz; break;
        }
      }
      if (!res.siz || res.siz === '—') {
        const m = src.match(/(?:[^A-Z0-9])(XXS|XS|S|M|L|XL|2XL|XXL|3XL|XXXL|4XL|5XL|\d{2}-\d{2}|\d{2})(?:[^A-Z0-9])/);
        if (m && m.at(1)) res.siz = m.at(1);
      }
    }
    return res;
  };

  // Очистка операций текущего черновика
  window.resetAllTestData = function () {
    if (window.__skosReadOnly) return;
    if (!confirm('Удалить все операции из указанных журналов текущего черновика, включая рабочие записи?\n\nКаталог товаров, юрлица и справочники сохранятся.')) return;
    window.db.reports = []; window.db.itemSales = []; window.db.dds = []; window.db.ddsHashes = {};
    window.db.initBalances = {}; window.db.taxes = []; window.db.expenses = [];
    if (window.db.erp) ['matIn', 'orders', 'fgStocks', 'defects', 'materialDefects', 'contractorOps', 'payrollOps', 'taxDebts'].forEach(k => { window.db.erp[k] = []; });
    window.save(true); window.render();
    alert('Операции в черновике очищены. Каталог товаров и справочники сохранены.');
  };

    /* === Финальное улучшение: Папки ДДС по месяцам/годам + Кнопка Очистить + Быстрое Google Облако === */
  // 1. Кнопка «🗑️ Очистить» в черновике отчётов
  window.resetMpDraft = function () {
    mpBatch = null;
    const box = document.getElementById('map-box');
    if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
  };
  const _origRenderMpDraftFix = window.renderMpDraft;
  window.renderMpDraft = function () {
    if (typeof _origRenderMpDraftFix === 'function') _origRenderMpDraftFix.apply(this, arguments);
    const box = document.getElementById('map-box');
    if (box) {
      const clr = box.querySelector('.btn-danger');
      if (clr) { clr.removeAttribute('onclick'); clr.onclick = window.resetMpDraft; }
    }
  };

  window.ddsDateKey = value => {
    const date = String(value || '').trim();
    const local = date.match(/^(\d{1,2})[.-](\d{1,2})[.-](\d{4})$/);
    if (local) return local[3] + '-' + local[2].padStart(2,'0') + '-' + local[1].padStart(2,'0');
    return /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0,10) : '';
  };

  /* === Блок 3/3: Оба отчёта Яндекс Маркета + Тихое Облако без всплывающих окон === */

  const productVariantColumns = {
    'цвет': ['цвет товара', 'цвет продавца', 'расцветка', 'color'],
    'размер': ['размер товара', 'размер производителя', 'размер продавца', 'размер wb', 'российский размер', 'size']
  };
  const penaltyColumnAliases = ['штраф', 'сумма штрафов', 'штрафы и неустойки', 'штрафы за нарушения', 'неустойки', 'сумма неустойки'];

  const reportColumns = {
    WB: {
      required: {
        'обоснование для оплаты': ['вид операции', 'основание для оплаты'],
        'кол-во': ['количество', 'количество товара'],
        'вайлдберриз реализовал': ['выручка от продажи', 'сумма реализации'],
        'к перечислению продавцу': ['сумма к перечислению продавцу', 'к выплате продавцу']
      },
      optional: {
        ...productVariantColumns,
        'артикул поставщика': ['артикул продавца', 'ваш артикул'],
        'баркод': ['штрихкод', 'штрих-код', 'штрих код'],
        'название': ['наименование товара'],
        'услуги по доставке товара': ['логистика', 'стоимость логистики'],
        'возмещение издержек по перемещению': [],
        'общая сумма штрафов': ['штрафы', ...penaltyColumnAliases],
        'удержания': ['прочие удержания'],
        'описание операции': ['виды доставок, штрафов и корректировок вв', 'виды логистики, штрафов и доплат'],
        'компенсация скидки по программе лояльности': [],
        'стоимость участия в программе лояльности': [],
        'сумма баллов удержанных по программе лояльности': ['сумма удержанная за начисленные баллы программы лояльности'],
        'разовое изменение срока перечисления денежных средств': [],
        'вознаграждение вайлдберриз вв без ндс': [],
        'ндс с вознаграждения вайлдберриз': [],
        'реклама': ['расходы на рекламу', 'продвижение'], 'прочие расходы': ['прочие расходы маркетплейса'], 'хранение': ['стоимость хранения'],
        'услуга по обработке товара': [], 'srid': ['s rid'],
        'дата продажи': ['дата продажи товара'], 'дата возврата': ['дата возврата товара']
      }
    },
    OZON: {
      required: {
        'группа услуг': ['категория услуг'],
        'тип начисления': ['вид начисления'],
        'сумма итого': ['итоговая сумма', 'итого к начислению'],
        'количество': ['кол-во', 'количество товара']
      },
      optional: {
        ...productVariantColumns,
        'артикул': ['артикул продавца', 'ваш артикул', 'offer id', 'offerid'],
        'sku': ['ozon sku', 'sku ozon'],
        'название товара': ['наименование товара'], 'id начисления': ['идентификатор начисления'],
        'дата начисления': ['дата операции'], 'номер отправления': ['номер отправки', 'id отправления']
      }
    },
    YM_ITEMS: {
      required: {
        'ваш sku': ['sku продавца', 'артикул продавца'],
        'статус товара': ['статус позиции'],
        'доставлено или возвращено': ['количество доставлено или возвращено'],
        'цена продажи (за шт.)': ['цена продажи за штуку', 'цена за единицу'],
        'номер заказа': ['id заказа']
      },
      optional: {
        ...productVariantColumns,
        'название товара': ['наименование товара'],
        'id магазинов': ['id магазина'], 'id бизнес-аккаунта': ['id кабинета'], 'названия магазинов': ['название магазина'],
        'сумма баллов': ['баллы за скидки', 'баллы маркета и плюса', 'сумма баллов за скидки'],
        'дата оформления заказа': ['дата оформления', 'дата создания заказа'],
        'дата доставки заказа': ['дата доставки'], 'статус изменен': ['дата изменения статуса'],
        'дата возврата': ['дата возврата товара', 'дата приёмки возврата']
      }
    },
    YM_SERVICES: {
      required: {
        'статус заказа': [],
        'все услуги маркета за заказы': ['итого за услуги маркета'],
        'номер заказа': ['id заказа']
      },
      optional: {
        'цена продажи (за шт.)': [],
        'id магазинов': ['id магазина'], 'id бизнес-аккаунта': ['id кабинета'], 'названия магазинов': ['название магазина'],
        'дата оформления заказа': ['дата оформления', 'дата создания заказа'],
        'дата акта': ['дата акта об оказанных услугах'],
        'дата услуги': ['дата оказания услуги', 'дата начисления', 'дата операции', 'дата транзакции'], 'доставка покупателю': [],
        'доставка (средняя миля)': [], 'экспресс-доставка': [],
        'доставка из-за рубежа': [], 'буст продаж': [],
        'хранение': ['стоимость хранения', 'хранение товаров', 'хранение невыкупов и возвратов'],
        'ожидаем к оплате': ['сумма к перечислению продавцу', 'к перечислению продавцу', 'сумма к выплате продавцу'],
        'размещение товаров на витрине': ['комиссия за размещение'],
        'вознаграждение за продажу товара': [],
        'штрафы': penaltyColumnAliases
      }
    }
  };

  const normalizeReportHeading = value => value.toLowerCase().replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  const returnReasonHeadings = new Set(['причина возврата','причина возврата товара','причина возврата покупателем',
    'причина возврата покупателя','причина возврата или отмены','return reason','return reason name']);
  const generalReasonHeadings = new Set(['причина','статус причина','reason','status reason']);
  function importedReturnReason(row,columns,quantity) {
    if (!Number.isSafeInteger(quantity) || quantity<=0) return {};
    const read = indices=>new Set(indices.map(index=>String(row[index] ?? '').trim().replace(/\s+/gu,' '))
      .filter(reason=>/\p{L}/u.test(reason) && !/^(?:n\/?a|нет данных|не указано|не указана|неизвестно|unknown|возврат|returned)$/iu.test(reason) &&
        !/^(?:отмен[а-яё]*|cancel\w*)(?:[^\p{L}\p{N}]|$)/iu.test(reason)));
    const explicit = read(columns.explicit);
    const reasons = explicit.size ? explicit : read(columns.general);
    if (reasons.size!==1) return {};
    const [reason] = reasons;
    return {returnReason:reason,returnReasons:[{reason,qty:quantity}]};
  }

  function detectReportColumns(lines, selectedMP, selectedOnly = false, automatic = false) {
    let best;
    const saved = automatic ? {} : window.loadViewFilter('mp_report_columns', {});
    const options = Object.entries(reportColumns).filter(([type]) => !selectedOnly || type.startsWith(selectedMP));
    for (const [lineIndex, line] of lines.slice(0, 80).entries()) {
      for (const sep of Array.isArray(line) ? [null] : [';', '\t', ',']) {
        const raw = sep == null ? line : splitCsvLine(line, sep);
        if (raw.length < 3) continue;
        const headers = raw.map(normalizeReportHeading);
        for (const [type, schema] of options) {
          const labelsInTable = type.startsWith('YM') ? headers.map(header=>
            header.replace(/^(?:информация о бизнесе|информация о заказах|информация о товарах|информация по денежным средствам|информация по услугам) /, '')) : headers;
          const columns = new Map(), used = new Set();
          const fields = {...schema.required, ...schema.optional};
          for (const [field, aliases] of Object.entries(fields)) {
            const labels = [field, ...aliases].map(normalizeReportHeading);
            const remembered = saved[type]?.[field];
            const byMemory = remembered ? headers.flatMap((header,i) => header === remembered ? [i] : []) : [];
            const exact = labelsInTable.flatMap((header, i) => labels.includes(header) ? [i] : []);
            const matches = byMemory.length === 1 ? byMemory : exact.length ? exact : labelsInTable.flatMap((header, i) =>
              labels.some(label => label.length >= 8 && header.startsWith(label + ' ')) ? [i] : []);
            if (matches.length === 1 && !used.has(matches[0])) {
              columns.set(field, matches[0]);
              used.add(matches[0]);
            }
          }
          const missing = Object.keys(schema.required).filter(field => !columns.has(field));
          const found = Object.keys(schema.required).length - missing.length;
          const score = found * 100 + columns.size + (type.startsWith(selectedMP) ? 2 : 0);
          if (!best || score > best.score) best = {lineIndex, sep, raw, type, schema, columns, missing, score, found};
        }
      }
    }
    return best;
  }

  async function ymRealizationDocument(sheets, month) {
    const {parseYmRealization} = await import('./ym-realization.mjs?v=20261206');
    return parseYmRealization(sheets, month);
  }

  async function excelReportTables(file, buffer, market, month, org, automatic = false, store, resolveStore) {
    const {readMarketplaceWorkbook} = await import('./marketplace-excel.mjs?v=20261205-ozon');
    const sheets = await readMarketplaceWorkbook(buffer, file.name);
    if (market === 'YM') {
      const realization = await ymRealizationDocument(sheets, month);
      if (realization) return {realization};
    }
    const wbSummarySheets = new Set(sheets.filter(sheet => sheet.rows.slice(0, 80).some(row => {
      const headers = row.map(normalizeReportHeading);
      return ['тип отчета','дата начала','дата конца','итого к оплате'].every(label => headers.includes(label));
    })));
    const candidates = sheets.flatMap(sheet => {
      if (wbSummarySheets.has(sheet)) return [];
      const layout = detectReportColumns(sheet.rows, market, true, automatic);
      return layout?.found >= 2 ? [{...sheet, layout}] : [];
    });
    let tables = [];
    const preferredSheets = {YM_ITEMS:'Транзакции по заказам и товарам', YM_SERVICES:'Услуги и маржа по заказам'};
    for (const type of new Set(candidates.map(table => table.layout.type))) {
      const matches = candidates.filter(table => table.layout.type === type && !table.layout.missing.length);
      const preferred = matches.find(table => table.name === preferredSheets[type]);
      if (matches.length > 1 && !preferred) {
        throw new Error('В Excel несколько листов с одинаковой детализацией. Оставьте нужный лист в копии файла и загрузите её.');
      }
      if (preferred || matches.length === 1) tables.push(preferred || matches[0]);
    }
    if (tables.length) {
      if (market === 'YM') {
        if (automatic) {
          tables = tables.map(table=>({
            ...table,rows:[...table.rows.slice(0,table.layout.lineIndex+1),
              ...table.rows.slice(table.layout.lineIndex+1).filter(row=>yandexFinanceRowInPeriod(table.layout,row,month))]
          }));
          const needsServices = resolveStore?.services && tables.some(({layout,rows})=>layout.type==='YM_SERVICES' &&
            rows.slice(layout.lineIndex+1).some(row=>!yandexServiceDate(field=>(row[layout.columns.get(field)] || '').trim())));
          if (needsServices) tables = tables.filter(({layout})=>layout.type!=='YM_SERVICES');
          const {scopeYandexFinanceTables} = await import('./marketplace-finance-reports.mjs?v=20261220-summary-kernel');
          try {
            tables = scopeYandexFinanceTables(tables,store,undefined,{business:resolveStore?.business});
          } catch (error) {
            if (!resolveStore || !error.orderNumbers?.length) throw error;
            const identity = await resolveStore.identity();
            try {
              tables = scopeYandexFinanceTables(tables,store,undefined,identity);
            } catch (unresolved) {
              if (!unresolved.orderNumbers?.length) throw unresolved;
              const orders = await resolveStore.orders(unresolved.orderNumbers,unresolved.orderDates);
              tables = scopeYandexFinanceTables(tables,store,orders,{business:resolveStore.business});
            }
          }
          if (needsServices) {
            const rows = await resolveStore.services();
            tables.push({rows,layout:detectReportColumns(rows,'YM',true,true),standaloneServices:true});
          }
        }
        const accounts = new Set(tables.flatMap(({layout, rows}) => {
          const index = layout.raw.map(normalizeReportHeading).findIndex(label=>label==='инн' || label==='информация о бизнесе инн');
          if (index < 0) return [];
          return rows.slice(layout.lineIndex + 1).map(row => row[index]).filter(value => /^(\d{10}|\d{12})$/.test(value));
        }));
        if (accounts.size > 1) throw new Error(automatic ?
          'В отчёте по заказам одного магазина есть несколько ИНН. Проверьте «Сверить магазины и ИНН».' :
          'В отчёте Яндекс Маркета несколько ИНН. Скачайте отчёт отдельно по нужному юрлицу или загрузите детализацию по каждому договору отдельно.');
        const periodLabel = sheets.flatMap(sheet => sheet.rows.slice(0, 8).flat())
          .find(cell => /за период\s*:\s*\d{2}\.\d{2}\.\d{4}\s*[-–—]\s*\d{2}\.\d{2}\.\d{4}/i.test(cell || ''));
        const months = periodLabel?.match(/\d{2}\.\d{2}\.\d{4}/g)?.map(day => marketOperationDate(day).slice(0, 7));
        if (months?.length === 2 && months.every(Boolean)) {
          if (months[0] === months[1] && months[0] !== month) {
            throw new Error(`Отчёт Яндекс Маркета за ${months[0]}. Выберите этот месяц и загрузите файл снова.`);
          }
          if (months[0] !== months[1] && tables.some(({layout}) => layout.type === 'YM_SERVICES' &&
            !layout.columns.has('дата акта') && !layout.columns.has('дата услуги'))) {
            throw new Error('В Excel услуги за несколько месяцев без дат по строкам. Скачайте отчёт Яндекс Маркета за один месяц.');
          }
        }
      }
      return {tables};
    }

    if (wbSummarySheets.size) {
      const {parseWbSummary} = await import('./marketplace-reference.mjs?v=20261206-archives');
      const references = market === 'WB' ? parseWbSummary([...wbSummarySheets]) : null;
      if (references?.length) return {references};
      throw new Error('Это сводка Wildberries по неделям. Откройте нужный номер отчёта в WB и нажмите «Скачать Excel» в блоке «Детализированный отчёт».');
    }
    if (market === 'OZON') {
      const {parseMarketplaceReference} = await import('./marketplace-reference.mjs?v=20261206-archives');
      const references = parseMarketplaceReference(sheets.flatMap(sheet=>sheet.rows.map(row=>row.join('  '))),
        {market,period:month,org});
      if (references?.length) return {references};
    }
    if (candidates.length === 1) return {tables:candidates};
    if (candidates.length) throw new Error('Не удалось определить лист с детализацией. Оставьте нужный лист в копии Excel, включите «Проверить столбцы» и загрузите её.');
    throw new Error('В Excel не найдена детализация для выбранной площадки. Проверьте площадку и скачайте отчёт с операциями.');
  }

  function confirmReportColumns(file, layout) {
    return new Promise(resolve => {
      const dialog = document.createElement('dialog');
      dialog.className = 'card report-column-dialog';
      const {schema, columns, raw, type} = layout;
      const fields = Object.keys({...schema.required, ...schema.optional});
      dialog.innerHTML = `<form method="dialog"><h2>Уточните столбцы отчёта</h2>
        <p>${window.esc(file.name)} · ${type.replace('_ITEMS', ' / Товары').replace('_SERVICES', ' / Услуги')}</p>
        <p class="section-hint">Выберите столбцы из вашего файла для обязательных полей. Если нужной графы нет, пропустите файл и внесите итоги из финансового отчёта.</p>
        <div class="form-grid">${fields.map((field, i) => `<label>${window.esc(field)}
          <select class="select" data-field="${i}" ${field in schema.required ? 'required' : ''}>
          <option value="">${field in schema.required ? 'Выберите столбец' : 'Нет в отчёте'}</option>
          ${raw.map((heading, index) => `<option value="${index}" ${columns.get(field) === index ? 'selected' : ''}>${index + 1}. ${window.esc(heading)}</option>`).join('')}
          </select></label>`).join('')}</div>
        <p role="status"></p><div class="row-actions">
        <button class="btn btn-primary" value="apply">Применить</button>
        <button class="btn" value="cancel" formnovalidate>Пропустить файл</button></div></form>`;
      let mapping;
      dialog.querySelector('form').onsubmit = event => {
        if (event.submitter?.value !== 'apply') return;
        mapping = new Map([...dialog.querySelectorAll('select')].filter(select => select.value !== '')
          .map(select => [fields[Number(select.dataset.field)], Number(select.value)]));
        if (new Set(mapping.values()).size !== mapping.size) {
          event.preventDefault();
          dialog.querySelector('[role=status]').textContent = 'Выберите отдельный столбец для каждого поля.';
        }
      };
      dialog.onclose = () => {
        dialog.remove();
        if (dialog.returnValue === 'apply' && mapping) {
          const saved = window.loadViewFilter('mp_report_columns', {});
          // Keep the accepted spelling for the next export, independent of column order.
          const overrides = [...mapping].filter(([field,index]) => columns.get(field) !== index);
          if (overrides.length) window.saveViewFilter('mp_report_columns', {...saved,[type]:{
            ...saved[type], ...Object.fromEntries(overrides.map(([field,index]) => [field,normalizeReportHeading(raw[index])]))
          }});
        }
        resolve(dialog.returnValue === 'apply' ? mapping : null);
      };
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  function marketOperationDate(value) {
    const day = window.ddsDateKey(value.trim().split(/[\s,T]/)[0]);
    const date = new Date(day);
    return Number.isFinite(+date) && date.toISOString().slice(0,10) === day ? day : '';
  }

  function stableReportCell(heading, cell) {
    if (heading.startsWith('дата ')) {
      const date = cell.match(/^(\d{1,2}[.-]\d{1,2}[.-]\d{4}|\d{4}-\d{2}-\d{2})(?:[ T]00:00(?::00)?)?$/);
      if (date) return marketOperationDate(date[1]) || cell;
    }
    if (!/сумма|цена|количество|кол во|балл|стоимость|хранение|вознаграждение|реализовал|штраф|удержан|скидк|доставк|перечислению|расход|ндс|реклама/.test(heading)) return cell;
    const decimal = cell.replace(/[\s₽]/g, '').replace(/(?:руб\.?|RUB)$/i, '').replace(',', '.').replace(/^−/, '-');
    return /^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(decimal) && Number.isFinite(Number(decimal)) ? String(Number(decimal)) : cell;
  }

  function ymItemMovements(value, amount, payment) {
    const status = value('статус товара').toLowerCase();
    const isReturn = status.includes('возврат') && !status.includes('невыкуп');
    const isDelivery = status.startsWith('доставлен');
    const qty = Math.abs(amount('доставлено или возвращено'));
    if (!qty || !(isDelivery || isReturn)) return [];
    const delivery = marketOperationDate(value('дата доставки заказа'));
    const changed = marketOperationDate(value('статус изменен'));
    const price = amount('цена продажи (за шт.)');
    const movements = [];
    if (isDelivery || (isReturn && delivery)) {
      movements.push({kind:'sale',operationDate:delivery || changed,sold:qty,returned:0,rev:qty*price,refunds:0,
        points:amount('сумма баллов'),payment});
    }
    if (isReturn) {
      movements.push({kind:'return',operationDate:marketOperationDate(value('дата возврата')) || changed,
        sold:0,returned:qty,rev:-qty*price,refunds:qty*price,points:0,payment:0});
    }
    return movements;
  }

  const marketplaceReportCellAmount = raw => {
    const value = raw.replace(/[\s₽]/g, '').replace(/(?:руб\.?|RUB)$/i, '');
    if (!value || /^[-—–]$/.test(value)) return 0;
    const numeric = value.replace(',', '.').replace(/^−/, '-');
    return /^[+-]?\d+(?:\.\d+)?$/.test(numeric) && Number.isFinite(Number(numeric)) ? Number(numeric) : NaN;
  };

  const ymDeliveryFields = ['доставка покупателю','доставка (средняя миля)','экспресс-доставка','доставка из-за рубежа'];
  const yandexServiceDate = value=>marketOperationDate(value('дата акта')) || marketOperationDate(value('дата услуги'));
  function yandexFinanceRowInPeriod(layout,row,month) {
    const value = field => (row[layout.columns.get(field)] || '').trim();
    const amount = field => marketplaceReportCellAmount(value(field));
    const inPeriod = date=>!date || date.startsWith(month+'-');
    if (!value('номер заказа')) return false;
    if (layout.type==='YM_ITEMS') {
      if (!value('ваш sku')) return false;
      // Invalid amounts still go through the main parser so they cannot be accepted as zero.
      if (Number.isNaN(amount('доставлено или возвращено'))) return true;
      return ymItemMovements(value,amount,0).some(({operationDate})=>inPeriod(operationDate));
    }
    if (layout.type==='YM_SERVICES' && value('статус заказа')) {
      const serviceDate = yandexServiceDate(value);
      const fields = [...ymDeliveryFields,'буст продаж','хранение','штрафы','все услуги маркета за заказы','ожидаем к оплате',
        'размещение товаров на витрине','вознаграждение за продажу товара'];
      return inPeriod(serviceDate) && fields.some(field=>amount(field)!==0);
    }
    return false;
  }

  async function parseUnitReport(file, rate, skuIdx, previouslySaved, buffer, table, automatic = false) {
    let lines = table?.rows;
    if (!lines) {
      let text = new TextDecoder('utf-8').decode(buffer);
      if (text.includes('\uFFFD')) text = new TextDecoder('windows-1251').decode(buffer);
      lines = splitCsvRecords(text);
    }
    const layout = table?.layout || detectReportColumns(lines, document.getElementById('up-mp')?.value || 'WB');
    if (!layout) throw new Error('Не найдена строка с заголовками отчёта.');
    const reviewColumns = !automatic && document.getElementById('up-review-columns')?.checked;
    if (!layout.found && !reviewColumns) throw new Error('Формат столбцов не распознан. Выберите площадку и включите «Проверить столбцы».');
    const {lineIndex, sep, raw, type} = layout;
    const headers = raw.map(value => value.trim().toLowerCase());
    const wb = type === 'WB', ozon = type === 'OZON';
    const ozonCabinetArticle = ozon && automatic ? headers.indexOf('артикул из кабинета') : -1;
    const ozonCabinetName = ozon && automatic ? headers.indexOf('название из кабинета') : -1;
    const ymItems = type === 'YM_ITEMS', ym = type === 'YM_SERVICES';
    if (automatic && layout.missing.length) throw new Error('В отчёте API отсутствуют обязательные колонки.');
    const columns = (reviewColumns || layout.missing.length) ? await confirmReportColumns(file, layout) : layout.columns;
    if (!columns) throw new Error('Столбцы не подтверждены');
    const mp = wb ? 'WB' : ozon ? 'OZON' : 'YM';
    const out = {fileName: file.name, mp, rev: 0, ret: 0, com: 0, log: 0, ads: 0, cogs: 0, sQty: 0, rQty: 0, items: []};
    const ozonMonths = new Set();
    let ozonUndated = false;
    out.unitType = ymItems ? 'items' : ym ? 'services' : '';
    if (ym || ymItems) out.periodRows = {outside:new Map(),undated:0};
    const inReportPeriod = date => {
      if (!date) { out.periodRows.undated++; return true; }
      const month = date.slice(0,7);
      if (month === skuIdx.period) return true;
      const outside = out.periodRows.outside;
      outside.set(month, (outside.get(month) || 0) + 1);
      return false;
    };
    if (columns.has('хранение') || wb && columns.has('услуга по обработке товара') || ozon) out.storage = 0;
    if (columns.has(wb ? 'общая сумма штрафов' : 'штрафы') || ozon) out.penalties = 0;
    if (columns.has(wb ? 'реклама' : 'буст продаж') || ozon) out.advertising = 0;
    if (ozon || ym || (wb && ['прочие расходы','удержания','компенсация скидки по программе лояльности',
      'стоимость участия в программе лояльности','сумма баллов удержанных по программе лояльности',
      'разовое изменение срока перечисления денежных средств'].some(field => columns.has(field)))) out.otherExpenses = 0;
    if (ozon || (wb && columns.has('вознаграждение вайлдберриз вв без ндс') && columns.has('ндс с вознаграждения вайлдберриз')) ||
      (ym && (columns.has('размещение товаров на витрине') || columns.has('вознаграждение за продажу товара')))) out.commission = 0;
    if (ozon || (wb && columns.has('сумма баллов удержанных по программе лояльности')) ||
      (ymItems && columns.has('сумма баллов'))) out.marketplacePoints = 0;
    if (ozon) Object.assign(out,{sourceTotal:0,realizationNet:0,reverseLogistics:0});
    if (ozon || (wb && columns.has('услуги по доставке товара')) ||
      (ym && columns.has('ожидаем к оплате'))) out.expectedPayout = 0;
    if (ymItems) out.orderVariants = [];
    const ymCashColumns = ymItems ? headers.flatMap((label, i) => /^сумма платежа(?: руб)?$/.test(normalizeReportHeading(label)) ? [i] : []) : [];
    if (ymCashColumns.length) out.ymCash = 0;
    const rowOccurrences = new Map();
    const detailColumns = new Set(['цвет','описание операции','компенсация скидки по программе лояльности',
      'стоимость участия в программе лояльности','сумма баллов удержанных по программе лояльности',
      'разовое изменение срока перечисления денежных средств','вознаграждение вайлдберриз вв без ндс','ндс с вознаграждения вайлдберриз',
      'реклама','прочие расходы','ожидаем к оплате','размещение товаров на витрине','вознаграждение за продажу товара']);
    for (const field of ['дата продажи','дата возврата','дата начисления','номер отправления',
      'дата доставки заказа','статус изменен','дата услуги','дата акта']) detailColumns.add(field);
    if (!wb) detailColumns.add('размер');
    if (ym) for (const field of ['хранение','штрафы']) detailColumns.add(field);
    const mappedFields = new Map([...columns].filter(([field]) => !detailColumns.has(field))
      .map(([field, index]) => [index, field]));
    const canonicalColumns = headers.map((header, index) => ({
      field: mappedFields.get(index) || normalizeReportHeading(header), index
    })).filter(column => column.field && !/^(номер строки|порядковый номер)$/.test(column.field));
    const reasonColumns = headings=>headers.flatMap((header,index)=>
      headings.has(normalizeReportHeading(header).replace(/^информация о товарах /u,'')) ? [index] : []);
    const returnReasonColumns = {explicit:reasonColumns(returnReasonHeadings),general:reasonColumns(generalReasonHeadings)};
    const hashSignature = async signature => {
      const occurrence = (rowOccurrences.get(signature) || 0) + 1;
      rowOccurrences.set(signature, occurrence);
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(signature));
      return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') + ':' + occurrence;
    };
    const alreadyImported = key => previouslySaved.has(key) || previouslySaved.has(compactMarketplaceOperationKey(key));
    let duplicates = 0;
    for (const [offset,line] of lines.slice(lineIndex + 1).entries()) {
      if (automatic && offset>0 && offset%250===0) await new Promise(resolve=>setTimeout(resolve,0));
      if (sep && !line.trim()) continue;
      const row = sep ? splitCsvLine(line, sep) : line;
      const value = field => (row[columns.get(field)] || '').trim();
      const amount = field => {
        const result = marketplaceReportCellAmount(value(field));
        if (Number.isNaN(result)) {
          throw new Error('Проверьте сумму в столбце «' + field + '», строка ' + (lineIndex + 2 + offset) + '.');
        }
        return result;
      };
      let ymMovements, missingQuantity;
      let color = marketVariantValue(value('цвет'));
      let size = marketVariantValue(value('размер'));
      let art = '', bc = '', name = '', sold = 0, returned = 0, rev = 0, refunds = 0, log = 0, com = 0, ads = 0;
      let storage = 0, penalties = 0, advertising = 0, otherExpenses = 0, commission = 0, marketplacePoints = 0, sourceTotal = 0, payout = 0;
      let realization = 0, reverseLogistics = 0;
      if (wb) {
        const reason = value('обоснование для оплаты').toLowerCase();
        if (!reason) continue;
        art = value('артикул поставщика');
        bc = marketVariantValue(value('баркод'));
        name = value('название');
        const qty = Math.abs(amount('кол-во'));
        const sign = reason === 'продажа' ? 1 : reason === 'возврат' ? -1 : 0;
        sold = sign > 0 ? qty : 0;
        returned = sign < 0 ? qty : 0;
        rev = sign * Math.abs(amount('вайлдберриз реализовал'));
        refunds = sign < 0 ? -rev : 0;
        // WB deducts partner services already reflected in the product payout separately from the delivery column.
        log = amount('услуги по доставке товара');
        storage = amount('хранение') + amount('услуга по обработке товара');
        penalties = amount('общая сумма штрафов');
        marketplacePoints = amount('сумма баллов удержанных по программе лояльности');
        const withheld = amount('удержания');
        const isAdvertising = /продвижен|реклам|(?:wb|вб)\s*промо/i.test(reason + ' ' + value('описание операции'));
        advertising = amount('реклама') || (isAdvertising ? withheld : 0);
        if (isAdvertising && withheld && out.advertising == null) out.advertising = 0;
        ads = advertising;
        otherExpenses = (isAdvertising ? 0 : withheld) + amount('прочие расходы') +
          amount('стоимость участия в программе лояльности') + marketplacePoints +
          amount('разовое изменение срока перечисления денежных средств') - amount('компенсация скидки по программе лояльности');
        const productPayout = sign * Math.abs(amount('к перечислению продавцу'));
        const serviceCosts = storage + penalties + otherExpenses;
        commission = sign * (amount('вознаграждение вайлдберриз вв без ндс') + amount('ндс с вознаграждения вайлдберриз'));
        com = rev - productPayout + serviceCosts;
        payout = productPayout - serviceCosts - log - ads;
      } else if (ozon) {
        const group = value('группа услуг').toLowerCase();
        const kind = value('тип начисления').toLowerCase();
        if (!group || group === 'группа услуг') continue;
        const articleDescription = value('артикул');
        const productDescription = value('название товара');
        art = articleDescription || (row[ozonCabinetArticle] || '').trim();
        const sku = value('sku');
        bc = sku ? 'OZN' + sku : '';
        name = productDescription || (row[ozonCabinetName] || '').trim();
        missingQuantity = false;
        const qty = Math.abs(amount('количество'));
        const total = amount('сумма итого');
        const articleCode = marketVariantValue(art);
        const hasProductCode = articleCode || marketVariantValue(sku);
        const banner = /баннерн[а-яё]*\s+реклам/i;
        const campaign = /рекламн[а-яё]*\s+услуг[а-яё]*\s+в\s+интернете.*для\s+кампании/is;
        const pinnedReview = /закрепл(?:[её]нн|ени)[а-яё]*\s+отзыв/i;
        const reviewDescription = pinnedReview.test(articleDescription) || (!articleDescription && pinnedReview.test(productDescription));
        const reviewPromotion = reviewDescription || [kind,group,productDescription].some(text => pinnedReview.test(text));
        const accountAdvertising = reviewDescription || banner.test(kind) || [articleDescription,productDescription].some(text => campaign.test(text)) ||
          (!hasProductCode && banner.test(productDescription));
        const salesOrReturns = group === 'продажи' || group === 'возвраты';
        const knownProductName = skuIdx.byName.get(window.normStr(name).toLocaleLowerCase('ru'))?.size === 1;
        const promotion = accountAdvertising || reviewPromotion || /продвиж|реклам/.test(group) ||
          /продвиж|реклам|оплата за (?:клик|показ|заказ)|трафарет/.test(kind);
        payout = sourceTotal = total;
        if (salesOrReturns) {
          rev = total;
          const sale = group === 'продажи' && /^(?:выручка|сумма реализации)$/.test(kind);
          const refund = group === 'возвраты' && /^(?:возврат выручки|возврат суммы реализации)$/.test(kind);
          if (sale || refund) realization = total;
          const statedQuantity = Number.isSafeInteger(qty) && qty>0;
          sold = sale && statedQuantity ? qty : 0;
          returned = refund && statedQuantity ? qty : 0;
          if (total && (sale || refund) && !statedQuantity) {
            missingQuantity = true;
            out.partialDetails = [...new Set([...(out.partialDetails || []),sale ? 'sQty' : 'rQty','cogs'])];
          }
          refunds = group === 'возвраты' ? -total : 0;
          if (/баллы за скидки/.test(kind)) marketplacePoints = total;
        } else if (promotion) {
          ads = advertising = -total;
        } else if (/хранени|размещени.*(?:товар|склад)|при[её]мк[а-яё]*\s+(?:товар|поставк)|обработк[а-яё]*\s+поставк/.test(kind)) {
          com = storage = -total;
        } else if (/штраф|неустойк|превышение индекса ошибок/.test(kind)) {
          com = penalties = -total;
        } else if (/доставк/.test(group) || /доставк|логистик|обработка возвратов|drop-off/.test(kind)) {
          log = -total;
          if (/обратн\S*\s+(?:логистик|доставк)|логистик\S*\s+возврат|доставк\S*\s+возврат/.test(kind)) reverseLogistics = -total;
        } else if (/вознаграждени/.test(kind)) {
          com = commission = -total;
        } else {
          com = otherExpenses = -total;
        }
        if (!salesOrReturns && (accountAdvertising || (!hasProductCode && (promotion || !knownProductName)))) {
          art = '';
          bc = '';
          name = '';
          color = '';
          size = '';
        }
      } else if (ymItems) {
        art = value('ваш sku');
        name = value('название товара');
        if (!art || !value('номер заказа')) continue;
        const payment = ymCashColumns.reduce((sum,i)=>sum + window.num((row[i] || '').replace(/\s/g,'')),0);
        ymMovements = ymItemMovements(value,amount,payment);
      } else {
        const status = value('статус заказа').toLowerCase();
        if (!status || (!value('номер заказа') && !table?.standaloneServices)) continue;
        for (const field of ymDeliveryFields) log += amount(field);
        ads = amount('буст продаж');
        advertising = ads;
        storage = amount('хранение');
        penalties = amount('штрафы');
        com = amount('все услуги маркета за заказы') - log - ads;
        commission = amount('размещение товаров на витрине') + amount('вознаграждение за продажу товара');
        otherExpenses = com - commission - storage - penalties;
        payout = amount('ожидаем к оплате');
      }
      const orderKey = (ym || ymItems) && value('номер заказа') ? value('id магазинов') + '/' + value('номер заказа') : '';
      if (ymItems) {
        out.orderVariants.push({orderKey, art, name, color, size});
        if (!ymMovements.length) continue;
      } else if (!(sold || returned || rev || log || com || ads || storage || penalties || advertising || otherExpenses || payout)) continue;
      const dated = wb ? (returned ? value('дата возврата') || value('дата продажи') : value('дата продажи')) :
        ozon ? value('дата начисления') : '';
      const operationDate = ym ? yandexServiceDate(value) : marketOperationDate(dated);
      if (ozon) {
        if (operationDate) ozonMonths.add(operationDate.slice(0,7));
        else ozonUndated = true;
      }
      const operationRef = wb ? value('srid') : ozon ? value('номер отправления') : ymItems ? orderKey : '';
      let importKey;
      if (!automatic) {
        const operationId = wb ? value('srid') : ozon ? value('id начисления') : orderKey;
        const operation = operationId && operationId !== '/' ? operationId : 'без номера';
        const canonicalRow = canonicalColumns.map(({field, index}) => [field, row[index] || '']);
        const stableRow = canonicalRow.map(([field, cell]) => JSON.stringify([field, stableReportCell(field, cell)])).sort();
        importKey = await hashSignature(JSON.stringify(['columns-v3', mp, out.unitType, operation, stableRow]));
        if (previouslySaved.size) {
          const normalizedRow = row.map(cell => cell.trim());
          if (wb && headers[0] === '№') normalizedRow.shift();
          const oldRow = canonicalRow.map(pair => JSON.stringify(pair)).sort();
          const oldKey = await hashSignature(JSON.stringify(['columns-v2', mp, out.unitType, operation, oldRow]));
          const legacyKey = await hashSignature(JSON.stringify([mp, out.unitType, operation, normalizedRow]));
          if (alreadyImported(importKey) || alreadyImported(oldKey) || previouslySaved.has(legacyKey)) { duplicates++; continue; }
        }
      }
      const meta = (art || bc) ? window.resolveMarketplaceMeta(skuIdx, bc, art, name, size, mp) : null;
      if (ymItems) {
        for (const movement of ymMovements) {
          const {kind,operationDate,sold,returned,rev,refunds,points,payment} = movement;
          if (!inReportPeriod(operationDate)) continue;
          const key = automatic ? undefined : await hashSignature(JSON.stringify(['ym-item-event-v1',orderKey,window.marketplaceArticleKey(art),kind,operationDate]));
          if (key && alreadyImported(key)) { duplicates++; continue; }
          const cogs = meta && meta.usd > 0 ? (sold - returned) * (meta.rub ?? meta.usd * rate) : 0;
          out.rev += rev; out.ret += refunds; out.sQty += sold; out.rQty += returned; out.cogs += cogs;
          if (out.marketplacePoints != null) out.marketplacePoints += points;
          if (out.ymCash != null) out.ymCash += payment;
          out.items.push({bc,art,name,size,color,source:'marketplace-csv',sQty:sold,rQty:returned,rev,
            fee:0,log:0,com:0,ads:0,cogs,hasCost:!!(meta && meta.usd > 0),orderKey,importKey:key,operationRef,operationDate,
            ymPoints:points,ymCash:payment,...importedReturnReason(row,returnReasonColumns,returned)});
        }
        continue;
      }
      if (ym && !inReportPeriod(operationDate)) continue;
      if (automatic && ym && out.expectedPayout!=null && (!value('ожидаем к оплате') || /^[-—–]$/.test(value('ожидаем к оплате')))) {
        out.partialDetails = ['expectedPayout'];
      }
      const cogs = meta && meta.usd > 0 ? (sold - returned) * (meta.rub ?? meta.usd * rate) : 0;
      out.rev += rev; out.ret += refunds; out.sQty += sold; out.rQty += returned;
      out.log += log; out.com += com; out.ads += ads; out.cogs += cogs;
      if (out.storage != null) out.storage += storage;
      if (out.penalties != null) out.penalties += penalties;
      if (out.advertising != null) out.advertising += advertising;
      if (out.otherExpenses != null) out.otherExpenses += otherExpenses;
      if (out.commission != null) out.commission += commission;
      if (out.marketplacePoints != null) out.marketplacePoints += marketplacePoints;
      if (out.sourceTotal != null) out.sourceTotal += sourceTotal;
      if (ozon) {
        out.realizationNet += realization;
        out.reverseLogistics += reverseLogistics;
      }
      if (out.expectedPayout != null) out.expectedPayout += payout;
      out.items.push({bc, art, name, size, color, source: 'marketplace-csv', sQty: sold, rQty: returned, rev, fee: log + com + ads, log, com, ads, cogs, hasCost: !!(meta && meta.usd > 0 && !missingQuantity), orderKey, importKey,
        ...(missingQuantity!=null && {missingQuantity}),
        ...importedReturnReason(row,returnReasonColumns,returned),
        operationDate,operationRef, ...((ozon || (wb && marketplacePoints)) ? {marketplacePoints} : {})});
    }
    if (ozonMonths.size === 1 && !ozonUndated && !ozonMonths.has(skuIdx.period)) {
      const [month] = ozonMonths;
      throw new Error('Все начисления Ozon в файле относятся к ' + month + '. Выберите этот месяц и загрузите файл снова.');
    }
    out.duplicates = duplicates;
    return out;
  }

  window.parseMarketplaceFinanceReport = async (account, month, input, resolveStore) => {
    const org = window.db.orgs.find(row=>row.id===account.org)?.name;
    if (!org) throw new Error('Юрлицо кабинета отсутствует в справочнике.');
    const {makeFinanceReport} = await import('./marketplace-finance-reports.mjs?v=20261220-summary-kernel');
    const file = {name:'API '+account.market+' '+month+'.xlsx'};
    const tables = Array.isArray(input) ? input.map(rows=>({rows,layout:detectReportColumns(rows,account.market,true,true)})) :
      (await excelReportTables(file,input,account.market,month,org,true,account.store,resolveStore)).tables;
    if (!tables?.length || tables.some(table=>!table.layout) || (account.market==='YM' &&
        !['YM_ITEMS','YM_SERVICES'].every(type=>tables.some(table=>table.layout.type===type)))) {
      throw new Error('В отчёте API отсутствуют обязательные листы финансовой детализации.');
    }
    const index = window.buildSkuIndex(month);
    const rate = window.getAccountingRate(month);
    const parsed = [];
    for (const table of tables) {
      const item = await parseUnitReport(file,rate,index,new Set(),null,table,true);
      if (item.mp!==account.market || item.periodRows?.undated) {
        throw new Error('В отчёте API есть строки с неподтверждённым периодом'+(table.name ? ' на листе «'+table.name+'».' : '.'));
      }
      parsed.push(item);
    }
    if (!parsed.some(file=>file.items.length)) return null;
    const report = makeFinanceReport(account,org,month,parsed);
    const items = [...aggregateMarketplaceItems(parsed.flatMap(file=>file.items))].map(item=>({...item,
      source:'marketplace-api',repId:report.id,org,mp:report.mp,yr:report.yr,mo:report.mo,per:month}));
    return {report,items};
  };

  function reportPeriodFromFilename(name) {
    const match = name.match(/(?:^|[ _])(\d{2})([.-])(\d{2})\2(\d{4})[_– -]+(\d{2})\2(\d{2})\2(\d{4})\.(?:csv|xlsx?)$/i);
    if (!match) {
      const month = name.match(/(?:^|[ _])(\d{4})[-_.](0[1-9]|1[0-2])\.(?:csv|xlsx?)$/i);
      return month ? month[1] + '-' + month[2] : null;
    }
    const [, startDay,, startMonth,startYear,endDay,endMonth,endYear] = match;
    const start = new Date(`${startYear}-${startMonth}-${startDay}T00:00:00Z`);
    const end = new Date(`${endYear}-${endMonth}-${endDay}T00:00:00Z`);
    if (!Number.isFinite(+start) || !Number.isFinite(+end) || end < start ||
        start.getUTCDate() !== Number(startDay) || end.getUTCDate() !== Number(endDay)) return null;
    if (startMonth === endMonth && startYear === endYear) return `${startYear}-${startMonth}`;
    const firstOfNextMonth = new Date(Date.UTC(Number(startYear), Number(startMonth), 1));
    if (/^united_/i.test(name) && startDay === '01' && +end === +firstOfNextMonth) return `${startYear}-${startMonth}`;
    return null;
  }

  function savedReportSources(org, except) {
    const sources = new Set();
    for (const report of window.db.reports || []) {
      if (report === except || report.org !== org) continue;
      for (const source of report.sources || []) {
        if (source.hash) sources.add(source.hash);
      }
    }
    return sources;
  }

  function wbReportFileKey(name) {
    const match = name?.match(/№\s*(\d+)_(\d+)(?:\s*-\s*(\d+))?\.(?:csv|xlsx?)$/i);
    return match ? `${match[1]}_${match[2]}_${match[3] || '1'}` : '';
  }

  window.onRepFile = async function (ev) {
    if (window.__skosReadOnly) return;
    const selectedFiles = Array.from(ev?.target?.files || []);
    if (!selectedFiles.length) return;
    ev.target.value = '';
    const replacement = mpBatch?.replacement;
    if (readingMpFiles || mpBatch?.readingReferences || replacement?.saving || document.querySelector('[data-ym-doc-draft][data-ym-reading]')) return alert('Дождитесь завершения текущей операции.');
    if (replacement) {
      const error = ymReplacementError(replacement);
      if (error) return alert(error);
    }
    const importHelp = document.getElementById('report-import-help');
    importHelp.hidden = true;
    const market = replacement ? 'YM' : document.getElementById('up-mp').value;
    const showImportFailures = failed => {
      if (!failed.length) return;
      importHelp.querySelector('[data-report-failures]').textContent = failed.join('\n');
      importHelp.querySelector('[data-report-manual-next]').hidden = Boolean(mpBatch);
      importHelp.querySelector('[data-report-draft-next]').hidden = !mpBatch?.files.length;
      importHelp.hidden = false;
    };
    readingMpFiles = true;
    let unpacked, isMarketplaceDocument;
    try {
      const importer = await import('./marketplace-import-files.mjs?v=20261206-archives');
      isMarketplaceDocument = importer.isMarketplaceDocument;
      unpacked = await importer.expandMarketplaceFiles(selectedFiles);
    } catch (error) {
      return alert('Не удалось открыть файлы отчёта. Обновите страницу и попробуйте снова.');
    } finally {
      readingMpFiles = false;
    }
    if (window.__skosReadOnly) return;
    const {files:available,warnings} = unpacked;
    if (!available.length) {
      showImportFailures(warnings);
      if (warnings.length) alert(warnings.join('\n'));
      return;
    }
    const pickedDocuments = available.filter(file => isMarketplaceDocument(file.name) ||
      (market === 'YM' && /^united_statistics_report_.*\.xlsx?$/i.test(file.name)));
    const files = available.filter(file => !pickedDocuments.includes(file));
    const readDocuments = async documents => {
      if (market !== 'YM') {
        if (!mpBatch?.files.some(file=>file.mp === market)) return false;
        await fillMarketplaceReferences(mpBatch,documents,{market,org:mpBatch.org,period:mpBatch.yr+'-'+mpBatch.mo});
        return true;
      }
      const form = document.querySelector('[data-ym-doc-draft]');
      if (!form || !mpBatch) return false;
      form.open = true;
      await fillYmPdfAmounts(form,documents,{org:mpBatch.org,period:mpBatch.yr + '-' + mpBatch.mo});
      return true;
    };
    const org = replacement ? mpBatch.org : document.getElementById('up-org').value;
    const shop = replacement ? mpBatch.shop : document.getElementById('up-shop').value;
    if (!replacement && shop && !window.marketplaceShopsFor?.(org,market).some(row=>row.id===shop)) return alert('Магазин закрыт или недоступен.');
    const yearField = document.getElementById('up-yr');
    const monthField = document.getElementById('up-mo');
    const detected = files.map(file => reportPeriodFromFilename(file.name));
    const knownPeriods = new Set(detected.filter(Boolean));
    if (knownPeriods.size > 1) return alert('В выбранных файлах разные месяцы. Загрузите каждый месяц отдельно.');
    const [autoPeriod] = knownPeriods;
    const canAutoSelect = autoPeriod && detected.every(Boolean) && !mpBatch?.files.length && !replacement;
    if (canAutoSelect) {
      const [autoYear, autoMonth] = autoPeriod.split('-');
      if ([...yearField.options].some(option => option.value === autoYear) &&
          [...monthField.options].some(option => option.value === autoMonth)) {
        yearField.value = autoYear;
        monthField.value = autoMonth;
      }
    }
    const yr = replacement ? mpBatch.yr : yearField.value;
    const mo = replacement ? mpBatch.mo : monthField.value;
    if (autoPeriod && autoPeriod !== yr + '-' + mo) {
      return alert('Период в имени файла не совпадает с выбранным месяцем: ' + autoPeriod);
    }
    if (!org || !yr || !mo) return alert('Выберите аккаунт, год и месяц.');
    if (!replacement && !window.directoryRows('orgs',yr+'-'+mo).some(row=>row.name===org && !row.arch)) {
      window.fillAllSelects();
      return alert('Аккаунт недоступен в справочнике за выбранный месяц.');
    }
    if (window.db.locked?.[yr + '-' + mo]) return alert('Месяц закрыт!');
    const period = yr + '-' + mo;
    const pending = document.getElementById('report-pdf-pending');
    const sameDocuments = pendingReportDocuments?.org === org && pendingReportDocuments?.shop === shop && pendingReportDocuments?.period === period && pendingReportDocuments?.market === market;
    const documents = [...(sameDocuments ? pendingReportDocuments.files : []),...pickedDocuments];
    const stageDocuments = () => {
      pendingReportDocuments = {org,shop,period,market,files:documents};
      pending.querySelector('[data-pdf-pending-text]').textContent =
        `Документы для сверки · ${marketplaceNames.get(market)} · ${window.directoryName('orgs',org,period)} · ${period}. ${market === 'YM' ?
          'Добавьте отчёт о заказах Яндекс Маркета.' : 'Добавьте детализацию операций Excel или CSV за тот же период.'}`;
      pending.hidden = false;
    };
    const consumeDocuments = () => {
      if (sameDocuments) pendingReportDocuments = null;
      pending.hidden = !pendingReportDocuments;
    };
    const samePeriod = mpBatch?.org === org && (mpBatch.shop || '') === (shop || '') && mpBatch.yr === yr && mpBatch.mo === mo;
    if (!files.length) {
      showImportFailures(warnings);
      if (samePeriod && await readDocuments(documents)) { consumeDocuments(); return; }
      if (market !== 'YM') return stageDocuments();
      if (replacement) return stageDocuments();
      const reports = reportsForPeriod(org,'YM',yr,mo);
      if (reports.length === 1) {
        openYmDocumentEditor(reports[0].id);
        const editor = document.getElementById('ym-document-editor');
        if (editor) { await fillYmPdfAmounts(editor,documents,{org,period}); consumeDocuments(); }
      } else if (reports.length > 1) alert('За месяц есть несколько отчётов Яндекс Маркета. Уточните, к какому из них относятся документы.');
      else stageDocuments();
      return;
    }
    const rate = window.getAccountingRate(yr + '-' + mo);
    const skuIdx = window.buildSkuIndex(yr+'-'+mo);
    if (mpBatch?.files.length && !samePeriod) return alert('Сохраните или очистите текущий черновик перед сменой аккаунта или периода.');
    const batch = samePeriod ? mpBatch : {org, shop, yr, mo, files: []};
    const initialFileCount = batch.files.length;
    const seen = savedReportSources(org,replacement?.report);
    const wbSourceFiles = new Set(window.db.reports.filter(report => report.org === org && report.mp === 'WB')
      .flatMap(report => (report.sources || []).map(source => wbReportFileKey(source.name))).filter(Boolean));
    const previousOperations = new Set((window.db.itemSales || []).filter(item => item.importKey &&
      !(replacement && sameReportItem(item,replacement.report)) &&
      item.org === org && String(item.yr) === yr && String(item.mo).padStart(2, '0') === mo).map(item => item.importKey));
    const skipped = [], failed = [...warnings];
    let skippedOperations = 0;
    let wbComparisonReset = false;
    for (const report of window.db.reports || []) {
      if (report === replacement?.report || report.org !== org || window.reportPeriod(report) !== yr + '-' + mo) continue;
      for (const source of report.sources || []) {
        if (typeof source.operationKeys !== 'string' || !source.operationKeys) continue;
        for (const key of source.operationKeys.split(',')) previousOperations.add(key);
      }
    }
    for (const file of batch.files) for (const item of file.items) if (item.importKey) previousOperations.add(item.importKey);
    for (const file of batch.files) {
      seen.add(file.source.hash);
      const wbKey = file.mp === 'WB' && wbReportFileKey(file.source.name);
      if (wbKey) wbSourceFiles.add(wbKey);
    }
    readingMpFiles = true;
    try {
      for (const file of files) {
        try {
          const excel = /\.xlsx?$/i.test(file.name);
          if (!excel && !/\.csv$/i.test(file.name)) {
            failed.push(file.name + ' — выберите Excel, CSV, PDF, Word или ZIP с отчётами');
            continue;
          }
          const bytes = await file.arrayBuffer();
          const digest = await crypto.subtle.digest('SHA-256', bytes);
          const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
          const wbKey = wbReportFileKey(file.name);
          if (seen.has(hash) || (wbKey && wbSourceFiles.has(wbKey))) { skipped.push(file.name); continue; }
          const {tables,realization,references} = excel ? await excelReportTables(file,bytes,market,period,org) : {tables:[null]};
          if (realization) {
            documents.push({name:file.name,ymRealization:realization});
            continue;
          }
          if (references) {
            documents.push({name:file.name,marketReferences:references});
            continue;
          }
          const reports = [];
          let duplicates = 0;
          for (const table of tables) {
            const label = table && tables.length > 1 ? {name:`${file.name} · ${table.name}`} : file;
            const parsed = await parseUnitReport(label, rate, skuIdx, previousOperations, bytes, table) ||
              (!replacement && !excel && await streamParseMpFile(file, rate, skuIdx));
            if (replacement && parsed?.mp !== 'YM') throw new Error('Выберите отчёт «По заказам» Яндекс Маркета.');
            duplicates += parsed?.duplicates || 0;
            if (parsed && (parsed.items.length || parsed.orderVariants?.length || parsed.rev || parsed.ret || parsed.log || parsed.com || parsed.ads)) {
              reports.push(parsed);
            }
          }
          skippedOperations += duplicates;
          if (!reports.length) {
            if (duplicates) skipped.push(file.name);
            else failed.push(file.name + ' — нет распознанных операций');
            continue;
          }
          for (const parsed of reports) {
            parsed.source = {name:file.name,hash,operationKeys:parsed.items.filter(item => item.importKey)
              .map(item => compactMarketplaceOperationKey(item.importKey)).join(',')};
            batch.files.push(parsed);
            for (const item of parsed.items) if (item.importKey) previousOperations.add(item.importKey);
            if (wbKey && parsed.mp === 'WB') wbSourceFiles.add(wbKey);
          }
          seen.add(hash);
        } catch (error) {
          failed.push(file.name + ' — ' + (error.message || 'ошибка чтения'));
        }
      }
      if (batch.wbPayoutInput && batch.files.slice(initialFileCount).some(file => file.mp === 'WB')) {
        const wbInputs = batch.documentInputs?.WB;
        const reference = readReportAmount(batch.wbPayoutInput);
        if (wbInputs && reference != null && readReportAmount(wbInputs.expectedPayout) === reference) delete wbInputs.expectedPayout;
        delete batch.wbPayoutInput;
        wbComparisonReset = true;
      }
      mpBatch = batch.files.length || replacement ? batch : null;
    } finally {
      readingMpFiles = false;
      window.renderMpDraft();
    }
    const messages = [];
    if (skippedOperations) messages.push('Повторные операции пропущены: ' + skippedOperations);
    if (skipped.length) messages.push('Повторы пропущены:\n' + skipped.join('\n'));
    if (failed.length) {
      messages.push('Файлы не добавлены:\n' + failed.join('\n'));
      showImportFailures(failed);
    }
    if (documents.length) {
      if (await readDocuments(documents)) consumeDocuments();
      else if (market !== 'YM' || !mpBatch?.files.length) stageDocuments();
      else messages.push('Для сверки добавьте отчёт о заказах Яндекс Маркета.');
    }
    if (messages.length) alert(messages.join('\n\n'));
    if (wbComparisonReset) window.showToastProgress('Добавлены файлы WB. Укажите итог по всем файлам в черновике заново.', 3500);
    else if (!messages.length) window.showToastProgress('Файлы добавлены в черновик', 1500);
  };

    /* === Точечное разделение Комиссии и Логистики для Ozon === */
  const _origStreamMp = streamParseMpFile;
  streamParseMpFile = async function (file, rate, skuIdx) {
    const res = await _origStreamMp.apply(this, arguments);
    if (res && res.mp === 'OZON' && res.log > 0 && res.com === 0) {
      // Пересчитываем точно: если в файле Ozon агентское вознаграждение попало в логистику
      const buf = await file.arrayBuffer();
      let txt = new TextDecoder('utf-8').decode(buf);
      if (txt.includes('\uFFFD')) txt = new TextDecoder('windows-1251').decode(buf);
      const lines = txt.replace(/^\uFEFF/, '').split('\n').map(l => l.split('\r').join('')).filter(l => l.trim());
      const hIdx = lines.findIndex(l => l.toLowerCase().includes('группа услуг'));
      if (hIdx >= 0) {
        const sep = lines.at(hIdx).includes('\t') ? '\t' : ((lines.at(hIdx).split(';').length >= lines.at(hIdx).split(',').length) ? ';' : ',');
        const hdr = splitCsvLine(lines.at(hIdx), sep).map(h => h.toLowerCase().trim());
        const iGrp = hdr.indexOf('группа услуг'), iTyp = hdr.indexOf('тип начисления');
        const iTot = hdr.findIndex(h => h.startsWith('сумма итого') || h.includes('итого'));
        let nLog = 0, nCom = 0, nAds = 0;
        for (let r = hIdx + 1; r < lines.length; r++) {
          const rw = splitCsvLine(lines.at(r), sep); if (rw.length <= iTot) continue;
          const grp = String(rw.at(iGrp) || '').toLowerCase(), typ = String(rw.at(iTyp) || '').toLowerCase(), tot = window.num(rw.at(iTot));
          if (grp === 'продажи' || grp === 'возвраты') continue;
          if (grp.includes('доставк') || typ.includes('логистик') || typ.includes('доставк')) nLog += (-tot);
          else if (grp.includes('продвиж') || grp.includes('реклам')) nAds += (-tot);
          else nCom += (-tot);
        }
        if (nCom > 0 || nLog > 0) { res.log = Math.max(0, nLog); res.com = Math.max(0, nCom); res.ads = Math.max(0, nAds); }
      }
    }
    return res;
  };

})();

;(function () {
  function installUnitReportView() {
    const render = window.renderUnitTab;
    if (!render) return;

    const scopeValues = window.marketplaceFinanceScope;
    const unitNumber = raw=>{
      if (typeof raw!=='number' && (typeof raw!=='string' || !raw.trim())) return null;
      const text = String(raw).replace(/[\s\u200e\u200f]/gu,'').replace(/^−/u,'-').replace(',','.');
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(text)) return null;
      const value = Number(text);
      return Number.isFinite(value) ? value : null;
    };
    const unitCount = value=>Number.isSafeInteger(value) && value>=0;
    const missingReportQuantity = report=>report?.partialDetails?.some(field=>field==='sQty' || field==='rQty');
    const unitOrganizations = ()=>{
      const aliases = new Map();
      return (name,per)=>{
        if (!aliases.has(per)) aliases.set(per,(scopeValues.aggregateLegalEntities || scopeValues.legalEntities)([
          ...(window.db.orgs || []),...window.directoryRows('orgs',per)
        ]));
        return aliases.get(per)(name);
      };
    };

    window.buildUnitRows = function (mp) {
      mp = scopeValues.marketplace(mp);
      const {org, yr:year, mo:month, model:selectedModel, groupBy} = window.unitState;
      const yr = String(year), mo = scopeValues.month(month);
      const byVariant = groupBy === 'VARIANT';
      const period = window.reportPeriod;
      const cents = window.reportCents;
      const financialSources = window.summarySoldGoodsReports?.() || (window.db.reports || []).map(report=>({report}));
      const reports = new Map(financialSources.map(({report})=>[String(report.id ?? '').trim(),report]));
      const salesEvidence = new Map(financialSources.map(({report,sales})=>[report,sales]));
      const reportPeriods = new Map(), itemMetadata = new Map(), rates = new Map();
      const catalog = window.buildSkuIndex(), datedCatalogs = new Map();
      const catalogFor = per=>{
        if (!datedCatalogs.has(per)) datedCatalogs.set(per,{
          ...catalog,period:per,articleLinks:window.directoryArticleLinks?.(per)
        });
        return datedCatalogs.get(per);
      };
      const organization = unitOrganizations();
      const modelLookup = window.directoryModelLookup();
      const rows = new Map(), balances = new Map(), models = new Map();
      const financialReports = new Map(), detailCostsWithoutReportTotal = new Map();
      const reportItems = new Map(), allocations = new Map(), unlinkedQuantities = [];
      const calculatedCosts = new Set();
      const selectedReports = [], reportsWithQuantities = new Map();
      const detailGroups = new Map();
      const unassigned = 'Общие суммы без привязки к товару';
      const blank = (name, per, title) => ({org:name, per, title, qS:0, qR:0, netQty:0, netRev:0, cNet:0, log:0, comm:0, ads:0, missingCost:false});
      const moneyFields = ['netRev','cNet','log','comm','ads'];
      const expenseFields = ['log','comm','ads'];
      const matches = (name, per) => /^\d{4}-\d{2}$/.test(per) && (org === 'ALL' || organization(org,per) === name) &&
        (yr === 'ALL' || per.slice(0,4) === yr) && (mo === 'ALL' || per.slice(5) === mo);
      const add = (row, values, sign = 1) => {
        for (const field of moneyFields) row[field] += sign * values[field];
      };
      const addUnitDetail = (target, amounts, sold, returned, missingCost = false, net = sold-returned) => {
        add(target,amounts);
        target.qS += sold;
        target.qR += returned;
        target.netQty += net;
        target.missingCost ||= missingCost;
      };
      const hasAmounts = row => moneyFields.some(field => row[field] !== 0);
      const itemValues = (s,cost,r) => {
        const points = financialReports.get(r)?.discounts ? window.num(s.marketplacePoints) : 0;
        const withheld = mp === 'WB' ? points : 0;
        const discounts = mp === 'YM' ? window.num(s.ymPoints) : points;
        return {netRev:cents(window.num(s.rev)-discounts),cNet:cents(cost),log:cents(window.num(s.log)),
          comm:cents(window.num(s.com ?? s.comm)-withheld),ads:cents(window.num(s.ads))};
      };
      const getRow = (name, per, title, kind = 'unallocated', article = '', color = '', size = '', articleCode = '') => {
        const key = JSON.stringify([name,per,kind,article,color,size]);
        if (!rows.has(key)) rows.set(key, {...blank(name,per,title),kind,article,articleCode,color,size});
        if (kind==='model') models.set(article,title);
        return rows.get(key);
      };
      const readItemQuantities = item=>{
        const shared = window.skosReportQuantities?.readItem(item);
        if (shared) return shared;
        if (item.missingQuantity) return {sold:null,returned:null,net:null};
        const returned = unitNumber(item.rQty) ?? unitNumber(item.rq) ?? unitNumber(item.retQty);
        const sold = unitNumber(item.sQty), legacyNet = unitNumber(item.sold) ?? unitNumber(item.q) ?? unitNumber(item.qty);
        const refunds = returned==null ? null : Math.abs(returned);
        const sales = sold ?? (legacyNet==null || refunds==null ? null : legacyNet+refunds);
        return {sold:unitCount(sales) ? sales : null,returned:unitCount(refunds) ? refunds : null,
          net:unitCount(sales) && unitCount(refunds) ? sales-refunds : null};
      };
      for (const r of reports.values()) {
        const per = period(r);
        reportPeriods.set(r,per);
        if (scopeValues.marketplace(r.mp)!==mp) continue;
        const name = organization(r.org,per);
        if (!matches(name,per)) continue;
        selectedReports.push(r);
        const key = JSON.stringify([name,per]);
        if (!balances.has(key)) balances.set(key,blank(name,per,unassigned));
        const money = window.marketplaceReportFinance(r.mp===mp ? r : {...r,mp});
        financialReports.set(r,money);
        allocations.set(r,{balance:balances.get(key),products:new Map(),linked:blank(name,per,unassigned)});
        add(balances.get(key), {netRev:money.revenue,cNet:money.cogs,log:money.log,comm:money.com,ads:money.ads});
      }
      for (const s of window.db.itemSales || []) {
        const id = window.reportItemId(s);
        const r = id==null ? null : reports.get(String(id));
        if (id!=null && !r) continue;
        if (scopeValues.marketplace(r?.mp || s.mp)!==mp) continue;
        const per = reportPeriods.get(r) || period(s);
        const name = organization(r?.org || s.org || 'Без аккаунта',per);
        if (!matches(name, per)) continue;
        const fact = readItemQuantities(s);
        const sold = fact.sold ?? 0, returned = fact.returned ?? 0;
        const hasMovement = sold>0 || returned>0 || Boolean(fact.net);
        const quantityKnown = unitCount(fact.sold) && unitCount(fact.returned);
        const hasQuantityEvidence = hasMovement || !s.omitFromProducts &&
          (s.missingQuantity || unitNumber(s.rev) || s.missingQuantity===false);
        if (r) {
          if (!reportItems.has(r)) reportItems.set(r,[]);
          reportItems.get(r).push(s);
        } else if (hasQuantityEvidence) {
          unlinkedQuantities.push(fact);
        }
        if (r && quantityKnown && hasMovement) {
          if (!reportsWithQuantities.has(r)) reportsWithQuantities.set(r,{sold:0,returned:0});
          const quantities = reportsWithQuantities.get(r);
          quantities.sold += sold;
          quantities.returned += returned;
        }
        const net = fact.net ?? 0;
        const product = {...s,bc:s.bc || s.barcode,art:s.art || s.article || s.sellerSku || s.offerId || s.offer_id || s.sku,
          name:s.name || s.title || s.modelName};
        const identified = !s.omitFromProducts && (product.art || product.bc || product.name || product.folderArt);
        const marketItem = ['marketplace-csv','marketplace-api'].includes(s.source) || (mp === 'YM' && s.source !== 'sheets-2026');
        let identity, meta = null, model;
        if (identified) {
          const key = JSON.stringify([per,product.bc,product.art,product.name,marketItem,
            marketItem ? s.size : null,marketItem ? s.folderArt : null]);
          identity = itemMetadata.get(key);
          if (!identity) {
            const dated = catalogFor(per);
            const itemMeta = marketItem ? window.resolveImportedMarketplaceItem(dated,{...product,per},mp) :
              window.resolveMetaFast(dated,product.bc,product.art,product.name,per);
            identity = {meta:itemMeta,model:itemMeta && modelLookup(itemMeta.art,per)};
            itemMetadata.set(key,identity);
          }
          ({meta,model} = identity);
        }
        const knownModel = meta && !['Без папки','Без артикула','Без распределения по товарам'].includes(meta.art) &&
          (model || meta.knownFolder || catalog.byArt.has(window.normKey(meta.art)));
        const kind = knownModel ? 'model' : identified ? 'unmatched' : 'unallocated';
        const title = knownModel ? model?.dirLabel || meta.modelTitle : identified ? 'Товары без сопоставления' : unassigned;
        const remaining = balances.get(JSON.stringify([name, per]));
        const usd = window.num(meta?.usd || s.usd);
        const explicitCost = unitNumber(s.cogs), legacyCost = unitNumber(s.cost);
        const recordedCost = explicitCost || legacyCost || (explicitCost ?? legacyCost);
        const historical = recordedCost ?? 0;
        const traceableZero = recordedCost===0 && s.hasCost && s.source!=='sheets-2026';
        const hasBookedCost = Boolean(historical || traceableZero || (recordedCost!=null && s.lotCosts?.length));
        const rub = Math.max(0,window.num(meta?.rub));
        const canCalculateCost = !hasBookedCost && net!==0 && (rub>0 || usd>0) &&
          (!remaining || (r && financialReports.get(r)?.cogs===0));
        if (canCalculateCost && !rub && !rates.has(per)) rates.set(per,window.getAccountingRate(per));
        const cost = canCalculateCost ? net * (rub || usd * rates.get(per)) : historical;
        let variant;
        if (byVariant && knownModel) {
          const variantKey = JSON.stringify([s.color || s.col,s.size || s.siz,Boolean(s.variantReviewed),s.source==='sheets-2026']);
          const variants = identity.variants ||= new Map();
          if (!variants.has(variantKey)) variants.set(variantKey,window.salesVariant(s,meta));
          variant = variants.get(variantKey);
        }
        const article = knownModel ? meta.art : '';
        const row = getRow(name,per,title,kind,article,variant?.color,variant?.size,model?.articleCode ?? article);
        if (canCalculateCost) calculatedCosts.add(row);
        const amounts = itemValues(s,cost,r);
        if (hasQuantityEvidence) {
          row.qS += sold;
          row.qR += returned;
          row.netQty += net;
          row.soldKnown ||= fact.sold!=null;
          row.returnsKnown ||= fact.returned!=null;
          row.netKnown ||= fact.net!=null;
          row.soldPartial ||= fact.sold==null;
          row.returnedPartial ||= fact.returned==null;
          row.netPartial ||= fact.net==null;
        }
        const missingQuantity = Boolean(hasQuantityEvidence && !quantityKnown);
        const missingCost = (hasMovement && (!(hasBookedCost || canCalculateCost) || !s.hasCost && s.lotCosts?.length)) ||
          (missingQuantity && (amounts.cNet===0 || r?.partialDetails?.includes('cogs')));
        row.missingQuantity ||= missingQuantity;
        row.missingCost ||= missingCost;
        add(row, amounts);
        const distribution = allocations.get(r);
        if (distribution && kind!=='unallocated') {
          if (!distribution.products.has(row)) distribution.products.set(row,{netRev:0,netQty:0,quantityKnown:true,detail:null});
          const product = distribution.products.get(row);
          product.netRev += amounts.netRev;
          product.netQty += net;
          product.quantityKnown &&= !hasQuantityEvidence || fact.net!=null;
          add(distribution.linked,amounts);
        }
        if (remaining) {
          add(remaining, amounts, -1);
          if (financialReports.get(r)?.cogs===0 && amounts.cNet) {
            remaining.cNet += amounts.cNet;
            detailCostsWithoutReportTotal.set(r,(detailCostsWithoutReportTotal.get(r) || 0)+amounts.cNet);
          }
        }
        const detailArticle = selectedModel==='ALL' ? '' : article;
        const detailKey = JSON.stringify([name,per,r?.id ?? null,detailArticle]);
        if (!detailGroups.has(detailKey)) detailGroups.set(detailKey,{
          ...blank(name,per,title),article:detailArticle,report:r,adjustments:blank(name,per,title)
        });
        const detail = detailGroups.get(detailKey);
        if (distribution?.products.has(row)) distribution.products.get(row).detail = detail;
        if (fact.net!=null && hasQuantityEvidence) {
          addUnitDetail(detail,amounts,sold,returned,missingCost,net);
          detail.hasQuantity = true;
          detail.unpaired ||= !quantityKnown;
        } else if (!missingQuantity && !hasMovement) {
          add(detail.adjustments,amounts);
        } else {
          detail.withoutQuantity = true;
        }
      }
      const factualQuantities = report=>{
        const facts = window.skosReportQuantities;
        const normalized = report.mp===mp ? report : {...report,mp};
        const sales = salesEvidence.get(report);
        if (facts) return facts.readReport(normalized,reportItems.get(report) || [],{
          grossSales:sales?.gross==null ? undefined : sales.gross/100,
          returns:sales?.returned==null ? undefined : sales.returned/100
        });
        const header = reportQuantities(report);
        const sums = header || reportsWithQuantities.get(report);
        return {sold:sums?.sold ?? null,returned:sums?.returned ?? null,net:sums ? sums.sold-sums.returned : null,
          soldPartial:!header,returnedPartial:!header,netPartial:!header};
      };
      const quantityByReport = new Map(selectedReports.map(report=>[report,factualQuantities(report)]));
      // Prefix rounding splits a signed report balance without losing a kopeck.
      const shareCents = (amount,weight,total)=>{
        const value = BigInt(Math.abs(amount)), divisor = BigInt(total);
        return Math.sign(amount)*Number((2n*value*BigInt(weight)+divisor)/(2n*divisor));
      };
      for (const [report,{balance,products,linked}] of allocations) {
        if (!products.size) continue;
        const money = financialReports.get(report);
        const counts = quantityByReport.get(report);
        let weights = [...products].filter(([,product])=>product.netRev>0);
        let field = 'netRev';
        let unassignedWeight = Math.max(0,money.revenue-linked.netRev);
        if (!weights.length && Number.isSafeInteger(counts.net) && !counts.netPartial &&
          [...products.values()].every(product=>product.quantityKnown)) {
          field = 'netQty';
          weights = [...products].filter(([,product])=>product.netQty>0);
          const linkedNet = [...products.values()].reduce((total,product)=>total+product.netQty,0);
          unassignedWeight = Math.max(0,counts.net-linkedNet);
        }
        const total = weights.reduce((sum,[,product])=>sum+product[field],unassignedWeight);
        const documents = mp==='YM' ? report.ymDocuments : report.marketDocumentAmounts;
        const evidence = {log:documents?.log ?? report.log,comm:report.com ?? report.comm,ads:documents?.ads ?? report.ads};
        for (const expense of expenseFields) {
          const key = expense==='comm' ? 'com' : expense;
          const residual = money[key]-linked[expense];
          const markPartial = ()=>{
            for (const [row,product] of products) {
              row.feesPartial = true;
              if (product.detail) product.detail.feesPartial = true;
            }
          };
          if (unitNumber(evidence[expense])==null || report.partialDetails?.some(flag=>[key,'fees','mpFee'].includes(flag))) {
            markPartial();
            continue;
          }
          if (!residual) continue;
          if (!weights.length || !Number.isSafeInteger(total) || total<=0 || !Number.isSafeInteger(residual)) {
            markPartial();
            continue;
          }
          let cumulative = 0, prior = 0;
          for (const [row,product] of weights) {
            cumulative += product[field];
            const assigned = shareCents(residual,cumulative,total);
            const amount = assigned-prior;
            prior = assigned;
            row[expense] += amount;
            row.feesAllocated ||= Boolean(amount);
            balance[expense] -= amount;
            if (selectedModel!=='ALL' && product.quantityKnown && product.detail) {
              product.detail[expense] += amount;
            }
          }
        }
      }
      const hasExplicitManualCost = report=>window.isManualMarketplaceReport(report) && financialReports.get(report)?.cogs!=null;
      const costsWithoutQuantities = new Set(selectedReports.filter(report=>!hasExplicitManualCost(report) && !reportsWithQuantities.has(report) &&
        !(window.num(report.sQty)>0 || window.num(report.rQty)>0) && window.num(report.rev)>0 && !window.num(report.cogs))
        .map(report=>JSON.stringify([organization(report.org,reportPeriods.get(report)),reportPeriods.get(report)])));
      for (const [key,row] of balances) {
        if (hasAmounts(row)) {
          const unallocated = getRow(row.org,row.per,unassigned);
          add(unallocated,row);
          unallocated.missingQuantity ||= Boolean(row.netRev);
          if (row.netRev) unallocated.soldPartial = unallocated.returnedPartial = unallocated.netPartial = true;
          unallocated.missingCost ||= row.netRev>0 && row.cNet===0 && costsWithoutQuantities.has(key);
        }
      }
      const divide = (a,b) => b > 0 ? a / b : 0;
      const legacyMatches = models.has(selectedModel) || selectedModel === 'ALL' ? [] :
        [...models].filter(([,title])=>title===selectedModel).map(([article])=>article);
      const activeModel = models.has(selectedModel) ? selectedModel : legacyMatches.length === 1 ? legacyMatches[0] : 'ALL';
      if (activeModel !== selectedModel) window.unitState.model=activeModel;
      const activeRows = [...rows.values()].filter(row=>(activeModel==='ALL' || activeModel===row.article) &&
        (row.kind!=='unallocated' || hasAmounts(row) || row.qS || row.qR));
      const result = activeRows.map(row=>{
        const margin = (row.netRev-row.cNet-row.log-row.comm-row.ads)/100;
        const r = {...row,...Object.fromEntries(moneyFields.map(field=>[field,row[field]/100]))};
        return {...r, margin, retPct:100*divide(r.qR,r.qS), adsPct:100*divide(r.ads,r.netRev), avgCheck:divide(r.netRev,r.netQty),
          costPct:100*divide(r.cNet,r.netRev), costUnit:divide(r.cNet,r.netQty),
          logPct:100*divide(r.log,r.netRev), logUnit:divide(r.log,r.netQty),
          commPct:100*divide(r.comm,r.netRev), commUnit:divide(r.comm,r.netQty), adsUnit:divide(r.ads,r.netQty),
          margUnit:divide(margin,r.netQty), rentPct:100*divide(margin,r.netRev)};
      }).sort((a,b) => b.netRev - a.netRev);
      function reportQuantities(report) {
        const sold = unitNumber(report.sQty), returned = unitNumber(report.rQty);
        if (missingReportQuantity(report) || !unitCount(sold) || !unitCount(returned)) return null;
        const returnAmount = Math.abs(window.num(report.realizationReturns ?? report.ret));
        const grossSales = window.num(report.realizationNet ?? report.rev)+returnAmount;
        const proof = mp==='YM' ? report.ymPdfProof?.statistics : null;
        const compensationOnly = proof?.gross===0 && proof.refunds===0 && proof.sold===0 && proof.returned===0;
        if ((!returned && returnAmount) || (!sold && grossSales>0 && !compensationOnly)) return null;
        return {sold,returned};
      }
      const unreconciledSummary = mp==='YM' && activeModel==='ALL' && selectedReports.some(r=>
        r.source==='sheets-2026' && reportsWithQuantities.has(r) &&
        hasAmounts(balances.get(JSON.stringify([organization(r.org,reportPeriods.get(r)),reportPeriods.get(r)]))));
      const subtotal = blank('','','');
      const reportFallbacks = new Set();
      const details = [...detailGroups.values()].filter(detail=>activeModel==='ALL' || activeModel===detail.article);
      let hasQuantity = false;
      if (activeModel==='ALL') {
        for (const report of selectedReports) {
          const quantities = quantityByReport.get(report);
          const money = financialReports.get(report);
          if (!quantities.soldPartial && !quantities.returnedPartial) {
            const {sold,returned} = quantities;
            const cost = money.cogs || detailCostsWithoutReportTotal.get(report) || 0;
            addUnitDetail(subtotal,{netRev:money.revenue,cNet:cost,log:money.log,comm:money.com,ads:money.ads},sold,returned,
              report.partialDetails?.includes('cogs') || (sold!==returned && !cost && !hasExplicitManualCost(report)));
            reportFallbacks.add(report);
            hasQuantity = true;
          }
        }
      }
      const quantityFacts = activeModel==='ALL' ? [
        ...selectedReports.map(report=>quantityByReport.get(report)),...unlinkedQuantities
      ] : activeRows.map(row=>({
        sold:row.soldKnown ? row.qS : null,returned:row.returnsKnown ? row.qR : null,net:row.netKnown ? row.netQty : null,
        soldPartial:row.soldPartial,returnedPartial:row.returnedPartial,netPartial:row.netPartial
      }));
      const quantities = window.skosReportQuantities?.combine(quantityFacts) ||
        Object.fromEntries(['sold','returned','net'].flatMap(field=>{
          const known = quantityFacts.filter(entry=>Number.isSafeInteger(entry[field]));
          return [[field,known.length ? known.reduce((sum,entry)=>sum+entry[field],0) : null],
            [field+'Partial',!known.length || known.length!==quantityFacts.length || known.some(entry=>entry[field+'Partial'])]];
        }));
      let feesPartial = false;
      let unpaired = false;
      for (const detail of details) {
        if (reportFallbacks.has(detail.report) || !detail.hasQuantity) continue;
        const complete = !detail.withoutQuantity && !(activeModel==='ALL' && detail.report &&
          (quantityByReport.get(detail.report)?.netPartial));
        addUnitDetail(subtotal,detail,detail.qS,detail.qR,detail.missingCost,detail.netQty);
        if (complete) add(subtotal,detail.adjustments);
        // Some Ozon imports combine sale and refund commission before saving item rows.
        feesPartial ||= Boolean(detail.feesPartial || mp==='OZON' && detail.report && !complete);
        unpaired ||= Boolean(detail.unpaired);
        hasQuantity = true;
      }
      const quantityPartial = quantities.soldPartial || quantities.returnedPartial || quantities.netPartial;
      const summaryOnly = !hasQuantity && selectedReports.length>0;
      const periodAmounts = blank('','','');
      activeRows.forEach(row=>add(periodAmounts,row));
      const detailOverview = {qS:subtotal.qS,qR:subtotal.qR,qN:subtotal.netQty,rN:subtotal.netRev/100,cN:subtotal.cNet/100,l:subtotal.log/100,
        cm:subtotal.comm/100,ad:subtotal.ads/100,m:(subtotal.netRev-subtotal.cNet-subtotal.log-subtotal.comm-subtotal.ads)/100,
        quantities,hasQuantity,quantityPartial,partial:!hasQuantity || quantities.netPartial ||
          subtotal.netQty!==quantities.net || moneyFields.some(field=>subtotal[field]!==periodAmounts[field]),
        missingCost:subtotal.missingCost,feesPartial,unpaired};
      const costsFromItems = activeModel==='ALL' && [...detailCostsWithoutReportTotal.values()].some(Boolean);
      const costsFromDirectory = [...calculatedCosts].some(row=>activeModel==='ALL' || row.article===activeModel);
      const partialReportCost = activeModel==='ALL' && selectedReports.some(report=>report.partialDetails?.includes('cogs'));
      const manualTotals = activeModel==='ALL' ? selectedReports.filter(window.isManualMarketplaceReport)
        .map(report=>({report,...financialReports.get(report)})) : [];
      return {rows:result, articles:[...models.keys()], reportCount:selectedReports.length, summaryOnly, unreconciledSummary,
        detailOverview,costsFromItems,costsFromDirectory,partialReportCost,manualTotals};
    };

    const openUnitFolders = new Set();
    document.addEventListener('skos-section-change', () => openUnitFolders.clear());
    window.renderUnitTab = function () {
      const data = render.apply(this, arguments);
      if (!data) return;
      const table = document.querySelector('#page-unit table');
      if (!table) return;
      const st=window.unitState;
      const organization = unitOrganizations();
      const available=[...new Set((window.db.reports || []).flatMap(report=>{
        const per = window.reportPeriod(report);
        return per && scopeValues.marketplace(report.mp)===st.sub &&
          (st.org==='ALL' || organization(report.org,per)===organization(st.org,per)) ? [per] : [];
      }))].sort();
      const navigation = window.reportPeriodFolders(available, st.yr, st.mo, (year, month) => {
        st.yr = year;
        st.mo = month;
        st.model = 'ALL';
        window.saveViewFilter('unit', st);
        window.renderUnitTab();
      });
      table.parentElement.before(navigation);
      const periods = new Map();
      for (const row of data.rows) {
        if (!row.per) continue;
        if (!periods.has(row.per)) periods.set(row.per,[]);
        periods.get(row.per).push(row);
      }
      const years = new Map();
      const folders = document.createElement('div');
      folders.style.marginTop = '12px';
      const createFolder = (title, id) => {
        const box = document.createElement('details');
        const heading = document.createElement('summary');
        heading.textContent = title;
        const key = st.sub + ':' + id;
        box.open = openUnitFolders.has(key);
        box.addEventListener('toggle', () => {
          if (!box.isConnected || window.db.tab !== 'unit') return;
          if (box.open) openUnitFolders.add(key);
          else openUnitFolders.delete(key);
        });
        box.style.margin = '6px 0';
        box.append(heading);
        return box;
      };
      const monthLabel = new Intl.DateTimeFormat('ru-RU', {month: 'long', timeZone: 'UTC'});
      const sortedPeriods = [...periods].sort(([a], [b]) => b.localeCompare(a));
      for (const [per, lines] of sortedPeriods) {
        const year = per.slice(0,4);
        if (!years.has(year)) {
          years.set(year,createFolder(year, 'year:' + year));
          years.get(year).className = 'unit-results-year';
          folders.append(years.get(year));
        }
        const month = createFolder(`${monthLabel.format(new Date(per + '-01T00:00:00Z'))} · ${lines.length}`, per);
        month.className = 'unit-results-month';
        month.dataset.period = per;
        const yearFolder = years.get(year);
        const mount = () => {
          if (month.querySelector('table')) return;
          const wrapper = document.createElement('div');
          wrapper.className = 'unit-table-scroll';
          wrapper.tabIndex = 0;
          wrapper.setAttribute('role','region');
          wrapper.setAttribute('aria-label','Юнит-экономика за '+per);
          const monthTable = table.cloneNode(false);
          const pages = document.createElement('div');
          monthTable.createTHead().append(table.tHead.rows[0].cloneNode(true));
          const body = monthTable.createTBody();
          wrapper.append(monthTable);
          month.append(wrapper,pages);
          window.paginateRows(pages,lines,page=>{
            body.innerHTML = page.map(data.rowHtml).join('');
            delete body.dataset.journalGrouped;
            window.groupSkosUnitPage?.(monthTable,st.sub,per);
          });
        };
        const mountWhenVisible = () => {
          if (month.isConnected && yearFolder.open && month.open && window.db.tab==='unit') mount();
        };
        month.addEventListener('toggle',mountWhenVisible);
        yearFolder.addEventListener('toggle',mountWhenVisible);
        if (yearFolder.open && month.open) mount();
        yearFolder.append(month);
      }
      if (periods.size) table.parentElement.after(folders);
    };
  }

  document.addEventListener('DOMContentLoaded', installUnitReportView);
})();

;(function installInitialSheetsImport() {
  const render = window.renderRepTab;
  const renderCatalog = window.renderSkuTab;
  const renderDirectories = window.renderDictTab;
  const format = 'skos-sheets-initial-2026-v1';
  const metricNames = ['rev','ret','ads','log','com','cogs'];
  const optionalAmounts = ['storage','penalties','advertising','commission','otherExpenses','expectedPayout'];
  const quantityNames = ['sQty','rQty'];
  const periodOf = row => row.per || (row.yr && row.mo ? `${row.yr}-${String(row.mo).padStart(2,'0')}` : '');
  const keyOf = row => JSON.stringify([row.org, row.mp, periodOf(row)]);
  const clean = value => typeof value === 'string' ? value.trim() : '';
  const norm = value => clean(value).toLocaleLowerCase('ru');

  function plan(data, payload, catalogOnly = false) {
    if (payload?.format !== format || !Array.isArray(payload.groups) || !Array.isArray(payload.skus)) {
      throw new Error('Выберите стартовый пакет SKOS из Google Таблиц.');
    }
    const reports = data.reports || [], itemSales = data.itemSales || [], skus = data.skus || [];
    const organizations = new Set((data.orgs || []).map(org => org.name));
    const occupied = new Set([...reports, ...itemSales].map(keyOf));
    const existingSku = new Map(skus.map(s => [clean(s.bc), s]));
    const knownArticles = new Map(skus.filter(s => clean(s.name) && clean(s.art)).map(s => [norm(s.name), clean(s.art)]));
    const addedReports = [], addedSales = [], addedSkus = [], enrichedSkus = new Map();
    let skipped = 0, unknownOrg = 0;
    for (const group of catalogOnly ? [] : payload.groups) {
      if (!group || !['WB','OZON','YM'].includes(group.mp) || !/^2026-(0[1-9]|1[0-2])$/.test(group.per) ||
          !metricNames.every(name => Number.isFinite(group[name])) || !Array.isArray(group.items) ||
          optionalAmounts.some(name => group[name] != null && !Number.isFinite(group[name])) ||
          (group.sQty == null) !== (group.rQty == null) ||
          quantityNames.some(name => group[name] != null && (!Number.isSafeInteger(group[name]) || group[name] < 0))) {
        throw new Error('Пакет содержит некорректный отчёт.');
      }
      const key = keyOf(group);
      if (!organizations.has(group.org)) { unknownOrg++; continue; }
      if (occupied.has(key) || data.locked?.[group.per]) { skipped++; continue; }
      occupied.add(key);
      const id = 'sheets-2026-' + encodeURIComponent(key);
      const [yr, mo] = group.per.split('-');
      const tags = {org:group.org,mp:group.mp,yr,mo,per:group.per,source:'sheets-2026'};
      const amounts = Object.fromEntries([...metricNames, ...optionalAmounts, ...quantityNames]
        .filter(name => group[name] != null).map(name=>[name,group[name]]));
      addedReports.push({id,...tags,...amounts});
      for (const item of group.items) {
        if (!clean(item?.name) || !['sQty','rQty','rev','cogs','log','com'].every(name => Number.isFinite(item[name]))) {
          throw new Error('Пакет содержит некорректную строку по модели.');
        }
        const art = knownArticles.get(norm(item.name)) || item.name;
        addedSales.push({...item,...tags,repId:id,art,bc:'',fee:item.log+item.com,hasCost:true});
      }
    }
    for (const item of payload.skus) {
      if (!clean(item?.bc) || !clean(item?.name) || !Number.isFinite(item.usd) || (catalogOnly ? item.usd < 0 : item.usd <= 0)) {
        throw new Error('Пакет содержит некорректный товар.');
      }
      const bc = clean(item.bc);
      const previous = existingSku.get(bc);
      const metadata = Object.fromEntries(['art', 'col', 'siz', 'sku'].map(key => [key, clean(item[key])])
        .filter(([, value]) => value && value !== '—' && value !== 'Базовый'));
      if (previous) {
        const stored = enrichedSkus.get(bc) || previous;
        const missing = Object.fromEntries(Object.entries(metadata).filter(([key]) =>
          !clean(stored[key]) || ['—', 'Базовый'].includes(stored[key]) ||
          (key === 'art' && stored.art === stored.name)));
        if (Object.keys(missing).length) enrichedSkus.set(bc, {...stored, ...missing});
        continue;
      }
      const added = {bc,name:item.name,art:knownArticles.get(norm(item.name)) || item.name,usd:item.usd,isNew:item.usd === 0,...metadata};
      existingSku.set(bc,added);
      addedSkus.push(added);
    }
    return {next:{...data,reports:[...reports,...addedReports],itemSales:[...itemSales,...addedSales],skus:[...skus,...addedSkus].map(item => enrichedSkus.get(clean(item.bc)) || item)},
      reports:addedReports.length,items:addedSales.length,skus:addedSkus.length,enriched:enrichedSkus.size,skipped,unknownOrg};
  }

  function parseCatalogCsv(text) {
    const cells=[];
    let row=[],field='',quoted=false;
    text=text.replace(/^\uFEFF/,'');
    const headerLine=text.split(/\r?\n/).find(line=>line.trim())||'';
    const delimiter=headerLine.includes(';')?';':headerLine.includes('\t')?'\t':',';
    for(let i=0;i<text.length;i++){
      const character=text[i];
      if(character==='"'){
        if(quoted&&text[i+1]==='"'){field+='"';i++;}
        else quoted=!quoted;
      }else if(!quoted&&(character===delimiter||character==='\n'||character==='\r')){
        row.push(field);field='';
        if(character===delimiter)continue;
        if(character==='\r'&&text[i+1]==='\n')i++;
        if(row.some(x=>x.trim()))cells.push(row);
        row=[];
      }else field+=character;
    }
    if(quoted)throw new Error('В CSV не закрыты кавычки.');
    row.push(field);
    if(row.some(x=>x.trim()))cells.push(row);
    const header=(cells.shift()||[]).map(x=>x.trim().toLowerCase());
    const col=(...labels)=>header.findIndex(x=>labels.includes(x));
    const barcode=col('баркод','шк','barcode','bc'), name=col('название','наименование товара','name'), usd=col('себестоимость usd','себестоимость в usd','usd');
    if(Math.min(barcode,name,usd)<0)throw new Error('Нужны колонки «Баркод», «Название» и «Себестоимость USD».');
    const art = col('артикул папки', 'артикул', 'артикул продавца', 'артикул товара', 'артикул поставщика', 'art');
    const color = col('цвет', 'color', 'col');
    const size = col('размер', 'size', 'siz');
    const sku = col('ваш sku', 'sku');
    const skus=cells.map((values,index)=>{
      const bc=(values[barcode]||'').trim(), title=(values[name]||'').trim();
      const cost=Number((values[usd]||'').replace(/\s/g,'').replace(',','.'));
      if(!bc||!title||!Number.isFinite(cost)||cost<0)throw new Error('Проверьте штрихкод, название и себестоимость в строке '+(index+2)+'.');
      return {bc,name:title,usd:cost,art:values[art],col:values[color],siz:values[size],sku:values[sku]};
    });
    if(!skus.length)throw new Error('В исходном файле нет товаров.');
    return {format:'skos-sheets-initial-2026-v1',groups:[],skus};
  }

  function mountImport(anchor, catalogOnly = false) {
    const id = catalogOnly ? 'skos-catalog-sheets-import' : 'skos-sheets-import';
    if (!anchor || document.getElementById(id) || window.__skosReadOnly) return;
    const area = document.createElement('div');
    area.id = id;
    area.style.marginBottom = '10px';
    area.innerHTML = '<button class="btn" type="button">Загрузить стартовые данные Google Таблиц</button><input type="file" accept=".json,application/json" hidden><p role="status"></p>';
    const input = area.querySelector('input');
    const button = area.querySelector('button');
    const status = area.querySelector('p');
    if (catalogOnly) {
      button.textContent = 'Загрузить баркоды и себестоимость';
      input.accept = '.csv,.json,text/csv,application/json';
      const templateButton = document.createElement('button');
      templateButton.type = 'button';
      templateButton.className = 'btn';
      templateButton.style.marginInlineStart = '8px';
      templateButton.textContent = 'Скачать шаблон CSV с примером';
      templateButton.onclick = () => {
        const csv = [
          'Артикул папки;Баркод;Название;Цвет;Размер;Себестоимость USD;Ваш SKU',
          'SKOS-EXAMPLE;2000000000015;Футболка пример;Белый;M;4,50;SKOS-EXAMPLE белый M',
          'SKOS-EXAMPLE;2000000000022;Футболка пример;Чёрный;L;4,80;SKOS-EXAMPLE чёрный L'
        ].join('\r\n');
        const blob = new Blob(['\uFEFF', csv, '\r\n'], {type:'text/csv;charset=utf-8'});
        window.skosDownload(blob, 'SKOS-шаблон-баркодов.csv');
      };
      button.after(templateButton);
    }
    button.onclick = () => input.click();
    input.onchange = async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      button.disabled = true;
      try {
        let payload;
        if (catalogOnly && /\.csv$/i.test(file.name)) {
          const bytes = await file.arrayBuffer();
          let text = new TextDecoder('utf-8').decode(bytes);
          if (text.includes('\uFFFD')) text = new TextDecoder('windows-1251').decode(bytes);
          payload = parseCatalogCsv(text);
        } else {
          payload = JSON.parse(await file.text());
        }
        const result = plan(window.db, payload, catalogOnly);
        const message = `Новые отчёты: ${result.reports}. Строки по моделям: ${result.items}. Новые баркоды: ${result.skus}. Пропущено групп с данными или закрытым месяцем: ${result.skipped}. Не найдено юрлиц для групп: ${result.unknownOrg}.`;
        const preview = (catalogOnly ? 'Новые баркоды: ' + result.skus + '.' : message) +
          ' Заполнены недостающие поля справочника: ' + result.enriched + '.';
        status.textContent = preview;
        if (!(result.reports || result.skus || result.enriched) || !confirm(preview + '\n\nДобавить эти данные в локальную базу SKOS?')) return;
        let archived = false;
        try {
          localStorage.setItem(window._CFG.KEY, JSON.stringify(result.next));
        } catch (error) {
          if (error.name !== 'QuotaExceededError' || !window.archiveSkosImportDraft) throw error;
          const before = JSON.stringify(window.db);
          archived = await window.archiveSkosImportDraft(result.next);
          if (!archived) throw error;
          if (JSON.stringify(window.db) !== before) {
            throw new Error('Открытая база изменилась во время импорта. Проверьте её и повторите загрузку.');
          }
        }
        Object.assign(window.db,result.next);
        status.textContent = 'Стартовые данные сохранены. ' + preview +
          (archived ? ' Копия в архиве черновиков. Для публикации откройте «Сводка → Облако».' : '');
        window.render();
      } catch (error) {
        status.textContent = error.name === 'QuotaExceededError'
          ? 'В браузере не хватило места. Импорт не сохранён.'
          : 'Импорт не сохранён. ' + (error instanceof SyntaxError ? 'Файл не удалось прочитать как JSON.' : error.message);
      } finally {
        button.disabled = false;
      }
    };
    anchor.after(area);
  }

  function navigationButton(id, title, target) {
    const button = document.createElement('button');
    button.id = id;
    button.type = 'button';
    button.className = 'btn';
    button.style.marginBottom = '10px';
    button.textContent = title;
    button.onclick = () => window.tab(target);
    return button;
  }

  window.renderRepTab = function () {
    render.apply(this, arguments);
    mountImport(document.getElementById('market-sheet-details-status'));
  };

  window.renderDictTab = function () {
    renderDirectories.apply(this, arguments);
    const section = document.getElementById('tab-dict');
    if (section && !document.getElementById('skos-open-product-directory')) {
      section.prepend(navigationButton('skos-open-product-directory', '🏷️ Товары, ШК и себестоимость', 'sku'));
    }
  };

  window.renderSkuTab = function () {
    renderCatalog.apply(this, arguments);
    const card = document.querySelector('#tab-sku .card:first-child');
    if (!card) return;
    let back = document.getElementById('skos-back-to-directories');
    if (!back) {
      back = navigationButton('skos-back-to-directories', '← Все справочники', 'dict');
      card.prepend(back);
    }
    mountImport(back, true);
  };

  document.addEventListener('DOMContentLoaded', () => {
    const old = document.getElementById('nav-sku');
    if (old) old.style.display = 'none';
  });
})();

;(function installDirectories(sourceRows) {
  const originalStore = window.ensureStore;
  const originalOptions = window.buildDdsCatOptions;
  const prepared = new WeakSet();
  const variantSource = new WeakMap();
  const norm = s => String(s || '').trim().toLocaleLowerCase('ru');
  const commonColors = ['Белый','Чёрный','Серый','Бежевый','Молочный','Синий','Голубой','Зелёный','Коричневый','Красный','Розовый','Бордовый','Хаки'];
  window.registerMarketplaceColors = (data,api) => {
    const store = data.erp;
    const aliases = store.variantMerges?.color || {};
    const label = value => window.canonicalMarketVariant(value,'color',aliases);
    const names = new Map(), checked = new Set();
    for (const account of Object.values(api?.accounts || {})) {
      for (const rows of [account.orders || [],account.stock || []]) for (const row of rows) {
        if (checked.has(row.color)) continue;
        checked.add(row.color);
        const name = window.marketVariantValue(label(row.color));
        if (name) names.set(norm(name),name);
      }
    }
    if (!names.size) return;
    const colors = store.dictColors ||= commonColors.map(name=>({name,arch:false}));
    const additional = window.marketplaceColorFolderRows(store,window.today().slice(0,7),data.locked || {});
    for (const row of [...colors,...additional]) names.delete(norm(label(row.name)));
    for (const name of names.values()) colors.push({name});
  };
  const groups = [
    ['dds','ddsCats','Статьи ДДС'], ['opiu','dictOpiuArticles','Статьи ОПиУ'],
    ['ctrs','contractors','Контрагенты'], ['staff','staffList','Сотрудники'],
    ['taxes','dictTaxTypes','Виды налогов'], ['cats','dictMatCats','Категории сырья'],
    ['units','dictUnits','Единицы измерения'], ['sups','dictSuppliers','Поставщики'],
    ['sizes','dictSizes','Размерный ряд'], ['colors','dictColors','Цвета'],
    ['cash','cashWallets','Кассы ДДС'], ['materials','materials','Материалы и услуги'],
    ['tradeParties','tradeParties','Контрагенты купли-продажи']
  ];

  function seedDds(db) {
    if (!Array.isArray(db.ddsCats)) db.ddsCats = [];
    if (prepared.has(db.ddsCats)) return;
    const hidden = new Set(db.ddsSeedRemoved || []);
    const index = new Map(db.ddsCats.map(c => [norm(c.name),c]));
    for (const [name, direction, activity, cur] of sourceRows) {
      const key = norm(name);
      const current = index.get(key);
      if (current && !current.sourceMetadata && !hidden.has(key)) {
        Object.assign(current,{direction:current.direction || direction,activity:current.activity || activity,cur:current.cur || cur,sourceMetadata:true});
      } else if (!current && !hidden.has(key)) {
        const item = {id:'sheets-dds-' + encodeURIComponent(key),name,grp:direction,direction,activity,cur,sourceMetadata:true};
        db.ddsCats.push(item);
        index.set(key,item);
      }
    }
    prepared.add(db.ddsCats);
  }
  window.ensureStore = function () {
    const store = originalStore.apply(this,arguments);
    seedDds(window.db);
    if (!Array.isArray(store.dictColors)) {
      const values = new Map(commonColors.map(c => [norm(c),c]));
      for (const item of window.db.skus || []) {
        const name = window.marketVariantValue(window.canonicalMarketVariant(item.col,'color'));
        if (name) values.set(norm(name),name);
      }
      store.dictColors = [...values.values()].map(name=>({name,arch:false}));
    }
    const skus = window.db.skus || [], sales = window.db.itemSales || [];
    const previous = variantSource.get(store);
    if (previous?.skus !== skus || previous?.sales !== sales ||
      previous.skuCount !== skus.length || previous.saleCount !== sales.length) {
      for (const [key,field,alias] of [['dictColors','col','color'],['dictSizes','siz','size']]) {
        const normalize = value => window.normalizeMarketVariant(value,alias);
        const list = store[key];
        const additional = store.customDictFolders.filter(folder=>window.directoryPurpose(folder)===key)
          .flatMap(folder=>store[folder.key] || []);
        const found = new Set([...list,...additional].map(row=>normalize(row.name)));
        for (const source of [skus,sales]) for (const row of source) {
          if (row.variantReviewed && (row.source==='marketplace-csv' || row.id?.startsWith('sku-mp-'))) continue;
          const value = row[alias] || row[field];
          const name = window.marketVariantValue(alias==='color' ? window.canonicalMarketVariant(value,alias) : value);
          const code = normalize(name);
          if (code && !found.has(code)) {
            list.push({name});
            found.add(code);
          }
        }
      }
      variantSource.set(store,{skus,sales,skuCount:skus.length,saleCount:sales.length});
    }
    return store;
  };
  window.buildDdsCatOptions = function (selected, period, includeHistory) {
    window.ensureStore();
    return originalOptions(selected, period, includeHistory);
  };
  function sections(store) {
    return [
      {id:'sku', label:'Товары, ШК и себестоимость',count:(window.db.skus || []).length},
      ...groups.map(([id,key,label])=>({id,key,label})),
      ...(store.customDictFolders || []).map(x=>({id:x.id,key:x.key,label:x.title,usage:window.directoryPurpose(x,window.directoryEditingMonth())}))
    ];
  }
  function records(store, section) {
    return ['ddsCats','cashWallets'].includes(section.key) ? window.db[section.key] : store[section.key] ||= [];
  }
  function change(section, row, onSave, period = window.directoryEditingMonth()) {
    if (!window.directoryCanChange(period)) return;
    const store = window.ensureStore();
    const list = records(store,section);
    const type = section.usage || section.key;
    const isDds = type==='ddsCats', isStaff = type==='staffList', isParty = type==='contractors', isCash = type==='cashWallets';
    const current = row && window.directoryRecordView(row,period);
    const esc=window.esc;
    const extra=isDds? '<label>Папка<input name="grp" class="input"></label><label>Движение<select name="direction" class="select"><option value="">Не выбрано</option><option>Поступление</option><option>Выбытие</option></select></label><label>Вид деятельности<input name="activity" class="input"></label>':
      isStaff?'<label>Должность<input name="role" class="input"></label>':
      isParty?'<label>Статья ОПиУ<select name="art" class="select">'+window.getDictOptions(window.directoryRows('dictOpiuArticles',period))+'</select></label>':'';
    const currency=isDds||isStaff||isParty||isCash?'<label>Валюта<select name="cur" class="select"><option value="">Без ограничения</option><option>RUB</option><option>USD</option></select></label>':'';
    const balance=isStaff||isParty?'<label>Сальдо на начало года<input name="initDebt" class="input" type="number" step="0.01"></label>':'';
    const box=document.createElement('dialog');
    box.style.cssText='max-width:min(520px,92vw);width:100%;border:1px solid #cbd5e1;border-radius:14px;padding:20px;margin:auto;max-height:90vh;overflow:auto;color:#0f172a';
    box.innerHTML=`<form method="dialog"><h3 style="margin-top:0">${row?'Редактировать':'Добавить'} · ${esc(section.label)}</h3><div style="display:grid;gap:10px"><label>Название<input name="name" class="input" required></label>${extra}${currency}${balance}</div><p role="status" style="color:#b91c1c"></p><div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn">Отмена</button><button class="btn btn-primary">Сохранить</button></div></form>`;
    document.body.appendChild(box);
    const form=box.querySelector('form');
    for (const field of form.querySelectorAll('[name]')) {
      const fallback=field.name==='cur'&&!isDds?'RUB':'';
      field.value=(field.name === 'name' ? current?.dirLabel : current?.[field.name]) ?? fallback;
    }
    form.querySelector('button[type=button]').onclick=()=>box.close();
    box.onclose=()=>box.remove();
    form.onsubmit=event=>{
      event.preventDefault();
      if (!window.directoryCanChange(period) || !box.open || store !== window.ensureStore() ||
        list !== records(store,section) || (row && !list.includes(row))) return;
      const values = Object.fromEntries([...new FormData(form)].map(([key,value])=>[key,String(value).trim()]));
      const {name:rawName, ...details} = values;
      const name = type==='dictColors' ? window.normalizeSkosColor(rawName) : rawName;
      if (!name || list.some(item => item !== row &&
        [item.name,window.directoryRecordView(item,period).dirLabel].some(label=>
          norm(type==='dictColors' ? window.normalizeSkosColor(label) : label) === norm(name)))) {
        form.querySelector('[role=status]').textContent = 'Укажите уникальное название.';
        return;
      }
      if (isDds) {
        details.grp = details.grp || details.direction || 'Прочее';
        details.sourceMetadata = true;
      }
      if (isStaff || isParty) details.initDebt = window.num(details.initDebt);
      if (isCash) details.cur ||= 'RUB';
      const used = isStaff ? store.payrollOps.some(operation => operation.emp === row?.name)
        : isCash && row && (window.num(window.db.initBalances?.[row.id]) ||
          window.db.dds.some(operation=>operation.wal===row.id) ||
          store.payrollOps.some(operation=>operation.walletId===row.id));
      if (used && (details.cur || 'RUB') !== (current.cur || 'RUB')) {
        form.querySelector('[role=status]').textContent = 'Валюта используется в проведённых операциях.';
        return;
      }
      if (row) window.updateDirectoryRecord(row,period,{label:name,details});
      else {
        const item = {id:'dict-' + crypto.randomUUID(),name,arch:false,...details};
        window.updateDirectoryRecord(item,period,{exists:true},true);
        list.push(item);
      }
      box.close();
      window.save(true);
      if (onSave) onSave(row?.name || name);
      else { window.fillAllSelects(); window.renderDictTab(); }
    };
    box.showModal();
  }
  window.openQuickDirectory = (key, title, selectId, date) => {
    const period = date ? window.directoryMonth(date) : window.directorySelectMonth(selectId);
    if (!window.directoryCanChange(period)) return;
    const store = window.ensureStore();
    const section = {key, label: title};
    const dialog = document.createElement('dialog');
    dialog.className = 'card report-column-dialog';
    dialog.innerHTML = `<h2>${window.esc(title)}</h2>
      <div class="row-actions"><button type="button" class="btn btn-primary" data-add>Добавить</button>
        <button type="button" class="btn" data-close>Закрыть</button></div>
      <p><label>Поиск<input type="search" class="input" data-search></label></p>
      <div style="overflow-x:auto"><table><thead><tr><th>Название</th><th>Статус</th><th>Действия</th></tr></thead>
      <tbody></tbody></table></div>`;
    const body = dialog.querySelector('tbody');
    const search = dialog.querySelector('[data-search]');
    const sync = selected => {
      if (date) {
        const field = document.getElementById(selectId);
        if (field && selected && ![...field.options].some(option=>option.value===selected)) field.add(new Option(selected,selected));
        if (field && selected) field.value = selected;
      } else window.refreshQuickSelect(key, selectId, selected);
      renderList();
    };
    function renderList() {
      body.replaceChildren();
      const sections = [section, ...store.customDictFolders.filter(folder =>
        window.directoryFolderActive(folder,period) && window.directoryPurpose(folder,period) === key)
        .map(folder => ({key:folder.key, label:folder.title, usage:key}))];
      const rows = sections.flatMap(source => records(store, source).map(row => ({row, source})))
        .map(entry => ({...entry, view:window.directoryRecordView(entry.row,period)}))
        .filter(({view}) => view.dirExists && norm(view.dirLabel).includes(norm(search.value)))
        .sort((a,b) => Number(a.view.arch) - Number(b.view.arch) || (key==='dictSizes' ?
          window.compareSkosSizes(a.view.dirLabel,b.view.dirLabel) : a.view.dirLabel.localeCompare(b.view.dirLabel, 'ru', {numeric:true})));
      for (const {row, source, view} of rows) {
        const line = body.insertRow();
        line.insertCell().textContent = view.dirLabel;
        line.insertCell().textContent = view.arch ? 'В архиве' : 'Активно';
        const actions = line.insertCell();
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'btn';
        edit.textContent = 'Редактировать';
        edit.onclick = () => change(source, row, sync, period);
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'btn';
        toggle.textContent = view.arch ? 'Восстановить' : 'В архив';
        toggle.onclick = () => {
          if (!records(window.ensureStore(), source).includes(row) || !window.updateDirectoryRecord(row,period,{arch:!view.arch})) return;
          window.save(true);
          sync();
        };
        actions.append(edit, ' ', toggle);
      }
      if (!rows.length) {
        const empty = body.insertRow().insertCell();
        empty.colSpan = 3;
        empty.textContent = 'Записей нет.';
      }
    }
    dialog.querySelector('[data-add]').onclick = () => change(section, undefined, sync, period);
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    search.oninput = renderList;
    dialog.onclose = () => dialog.remove();
    renderList();
    document.body.appendChild(dialog);
    dialog.showModal();
  };

  window.renderDictTab = function () {
    const target=document.getElementById('tab-dict'); if(!target)return;
    const store=window.ensureStore(), all=sections(store);
    const current=all.find(s=>s.key&&s.id===store.dictSub)||all[1];
    const period = window.directoryEditingMonth();
    const list = records(store,current), readOnly = !window.directoryCanChange(period);
    const rows = list.map((row,index) => ({row:window.directoryRecordView(row,period),index})).filter(({row})=>row.dirExists);
    if (current.key==='dictSizes' || current.usage==='dictSizes') {
      rows.sort((a,b)=>window.compareSkosSizes(a.row.dirLabel,b.row.dirLabel));
    }
    const esc=window.esc, dds=current.key==='ddsCats' || current.usage==='ddsCats';
    const action=readOnly?'':'<button type="button" id="skos-dir-add" class="btn btn-primary">Добавить</button>';
    target.innerHTML=`<section class="card"><div class="card-header"><div class="card-title">Справочники SKOS</div></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:8px">${all.map(s=>`<button type="button" class="btn ${s.id===current.id?'btn-primary':''}" data-directory="${esc(s.id)}" style="text-align:left;white-space:normal;min-height:46px">${esc(s.label)} (${s.count ?? records(store,s).filter(x=>!x.arch).length})</button>`).join('')}</div></section>
    <section class="card"><div class="card-header"><div class="card-title">${esc(current.label)}</div>${action}</div><div style="overflow:auto"><table><thead><tr><th>Название</th>${dds?'<th>Папка</th><th>Движение</th><th>Вид деятельности</th><th>Валюта</th>':'<th>Состояние</th>'}${readOnly?'':'<th>Действия</th>'}</tr></thead><tbody>${rows.map(({row,index:i})=>`<tr><td>${esc(row.dirLabel)}${row.arch?' (в архиве)':''}</td>${dds?`<td>${esc(row.grp)}</td><td>${esc(row.direction||'—')}</td><td>${esc(row.activity||'—')}</td><td>${esc(row.cur||'—')}</td>`:`<td>${row.arch?'В архиве':'Активен'}</td>`}${readOnly?'':`<td style="white-space:nowrap"><button type="button" class="btn" data-edit-directory="${i}">Редактировать</button> <button type="button" class="btn" data-archive-directory="${i}">${row.arch?'Восстановить':'В архив'}</button></td>`}</tr>`).join('')||'<tr><td colspan="6">Пока нет записей.</td></tr>'}</tbody></table></div></section>`;
    for(const button of target.querySelectorAll('[data-directory]'))button.onclick=()=>{
      if(button.dataset.directory==='sku')window.tab('sku');
      else {store.dictSub=button.dataset.directory;window.renderDictTab();}
    };
    if(readOnly)return;
    document.getElementById('skos-dir-add').onclick=()=>change(current);
    for(const button of target.querySelectorAll('[data-edit-directory]'))button.onclick=()=>change(current,list[Number(button.dataset.editDirectory)]);
    for(const button of target.querySelectorAll('[data-archive-directory]'))button.onclick=()=>{
      const row=list[Number(button.dataset.archiveDirectory)];
      const arch = window.directoryRecordView(row,period).arch;
      if (!window.updateDirectoryRecord(row,period,{arch:!arch})) return;
      window.save(true); window.fillAllSelects(); window.renderDictTab();
    };
  };
})([["Поступление — Перевод между счетами","Поступление","Техническая операция",""],["Выбытие — Перевод между счетами","Выбытие","Техническая операция",""],["Поступление от ВБ","Поступление","Операционная","RUB"],["Поступление от Озон","Поступление","Операционная","RUB"],["Поступление от ЯМ","Поступление","Операционная","RUB"],["Поступление от соц. сетей","Поступление","Операционная","RUB"],["Прочие поступления","Поступление","Операционная","RUB"],["Возвраты от поставщиков","Поступление","Операционная","RUB"],["Возвраты клиентам","Выбытие","Операционная","RUB"],["Закуп товара RUB","Выбытие","Операционная","RUB"],["Закуп товара USD","Выбытие","Операционная","USD"],["Поставщик товара USD","Выбытие","Операционная","USD"],["Сертификация товара","Выбытие","Операционная","RUB"],["Упаковочные материалы RUB","Выбытие","Операционная","RUB"],["Упаковочные материалы USD","Выбытие","Операционная","USD"],["Доставка по РФ до склада","Выбытие","Операционная","RUB"],["Доставка из Китая","Выбытие","Операционная","USD"],["Доставка из Турции","Выбытие","Операционная","USD"],["Транспортные и курьерские услуги","Выбытие","Операционная","RUB"],["Организация таможенного оформления RUB","Выбытие","Операционная","RUB"],["Организация таможенного оформления USD","Выбытие","Операционная","USD"],["Авто расходы компании","Выбытие","Операционная","RUB"],["Комиссия РКО","Выбытие","Операционная","RUB"],["УСН","Выбытие","Операционная","RUB"],["АУСН","Выбытие","Операционная","RUB"],["НДС","Выбытие","Операционная","RUB"],["ЕНП","Выбытие","Операционная","RUB"],["ФОТ склад","Выбытие","Операционная","RUB"],["ФОТ менеджеры","Выбытие","Операционная","USD"],["ФОТ офис","Выбытие","Операционная","USD"],["ФОТ собственик","Выбытие","Операционная","RUB"],["Взносы ИП фикс. + 1%","Выбытие","Операционная","RUB"],["Обучение","Выбытие","Операционная","RUB"],["Мебато","Выбытие","Операционная","USD"],["Расходы на персонал","Выбытие","Операционная","RUB"],["Командировки RUB","Выбытие","Операционная","RUB"],["Командировки USD","Выбытие","Операционная","USD"],["Представительские расходы RUB","Выбытие","Операционная","RUB"],["Представительские расходы USD","Выбытие","Операционная","USD"],["Поиск и найм персонала","Выбытие","Операционная","RUB"],["Оплата рекламных систем","Выбытие","Операционная","RUB"],["Маркетинговые подрядчики","Выбытие","Операционная","RUB"],["Программное обеспечение","Выбытие","Операционная","RUB"],["Административные и юридические услуги","Выбытие","Операционная","RUB"],["Содержание офиса","Выбытие","Операционная","RUB"],["Аренда склада","Выбытие","Операционная","RUB"],["Прочие расходы","Выбытие","Операционная","RUB"],["Федеральное таможенная служба","Выбытие","Операционная","RUB"],["Вклады от собственников RUB","Поступление","Финансовая","RUB"],["Вклады от собственников USD","Поступление","Финансовая","USD"],["Дивиденды","Выбытие","Финансовая","RUB"],["Поступление - Конвертация валют USD","Поступление","Конвертация валют","USD"],["Выбытие - Конвертация валют RUB","Выбытие","Конвертация валют","RUB"],["Комиссия за конвертацию валют RUB","Выбытие","Операционная","RUB"],["Комиссия за конвертацию валют USD","Выбытие","Операционная","USD"],["Продажа ОС","Поступление","Инвестиционная","RUB"],["Покупка ОС","Выбытие","Инвестиционная","RUB"],["Ремонт ОС","Выбытие","Инвестиционная","RUB"]]);
