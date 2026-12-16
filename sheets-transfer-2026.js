(() => {
  'use strict';
  const norm = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
  const organizationKey = value => norm(value).replace(/[«»"']/g,'');
  const dateKey = value => {
    const raw = String(value || '');
    const localized = raw.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    if (localized) return localized[3] + '-' + localized[2].padStart(2,'0') + '-' + localized[1].padStart(2,'0');
    return raw.slice(0,10);
  };
  const cents = n => Math.round(Number(n || 0) * 100);
  const period = row => row.per || (row.yr && row.mo ? String(row.yr) + '-' + String(row.mo).padStart(2,'0') : '');
  const operationSets = {
    dds: row => [dateKey(row.date),row.wal,cents(row.amt),norm(row.cat),norm(row.note)],
    expenses: row => [row.yr,row.mo,norm(row.org),norm(row.cat),row.cur,cents(row.amt),norm(row.tit)],
    taxes: row => [period(row),norm(row.org),norm(row.type),cents(row.mSum ?? row.amt)]
  };
  const erpSets = {
    payrollOps: row => [row.date,norm(row.emp),row.kind,row.cur,cents(row.amt)],
    contractorOps: row => [row.date,norm(row.ctr),row.kind,row.cur,cents(row.amt)],
    internalTrade: row => [row.date,norm(row.party),row.kind,cents(row.amt)],
    inventoryCosts: row => [row.date,norm(row.product),norm(row.material),row.qty,row.price],
    matIn: row => [row.date,norm(row.matName),row.qty,row.priceUsd,norm(row.supplier),norm(row.comment)],
    orders: row => [row.date,norm(row.product),row.qty,norm(row.comment)],
    fgStocks: row => [row.month,norm(row.product)],
    osList: row => [norm(row.name),norm(row.room),row.qty,cents(row.price)]
  };
  const dictionaries = ['materials','staffList','contractors','dictSuppliers','dictMatCats','dictUnits','dictOpiuArticles','dictTaxTypes','stockInputs'];

  function mergeOps(base, incoming, signature, counts, key) {
    const idSet = new Set(base.map(row=>row.id).filter(Boolean));
    const matches = new Map();
    for (const row of base) {
      const sig = JSON.stringify(signature(row));
      matches.set(sig,(matches.get(sig) || 0)+1);
    }
    const add = [];
    for (const row of incoming || []) {
      const k = JSON.stringify(signature(row));
      const existing = matches.get(k) || 0;
      if (existing) matches.set(k,existing-1);
      if (existing || (row.id && idSet.has(row.id))) continue;
      if (row.id) idSet.add(row.id);
      add.push(row);
    }
    counts[key] = add.length;
    return [...add,...base];
  }

  function mergeNames(base, incoming) {
    const existing = new Set(base.map(row=>norm(row.name)));
    const add = [];
    for (const row of incoming || []) {
      const name = norm(row.name);
      if (!name || existing.has(name)) continue;
      existing.add(name);
      add.push(row);
    }
    return [...base,...add];
  }

  function plan(current, pack) {
    if (!pack.data || Object.getPrototypeOf(pack.data) !== Object.prototype) throw new Error('Неверный формат переноса 2026.');
    const data = pack.data;
    const next = window.skosClone(current);
    const counts = {};
    const issues = [];
    next.erp ||= {};
    next.initBalances ||= {};
    next.rates ||= {};
    next.cashWallets ||= [];
    const idMap = new Map();
    const existingWallets = next.cashWallets;
    const organizations = new Map();
    for (const entry of next.orgs) organizations.set(organizationKey(entry.name),entry.name);
    const mappedOrg = name => organizations.get(organizationKey(name)) || name;
    for (const source of data.wallets || []) {
      const matches = source.org
        ? next.orgs.filter(org=>!org.directoryOnly && organizationKey(org.name)===organizationKey(source.org) && norm(org.bank)===norm(source.bank))
        : existingWallets.filter(wallet=>norm(wallet.name)===norm(source.name) && wallet.cur===source.cur);
      const known = (source.org ? next.orgs : existingWallets).find(wallet=>wallet.id===source.id);
      if (!matches.length && known && source.id==='o7' && !known.directoryOnly &&
          organizationKey(known.name)===organizationKey(source.org)) matches.push(known);
      if (matches.length > 1 || (!matches.length && known)) throw new Error('Проверьте сопоставление кошелька «' + source.name + '».');
      const id = matches[0]?.id || source.id;
      if (!matches.length) {
        if (source.org) {
          const name = mappedOrg(source.org);
          next.orgs.push({id,name,bank:source.bank});
          organizations.set(organizationKey(name),name);
        } else existingWallets.push({id,name:source.name,cur:source.cur});
      }
      idMap.set(source.id,id);
      if (!(id in next.initBalances) || (!next.initBalances[id] && !next.dds.some(row=>row.wal===id))) {
        next.initBalances[id] = source.opening;
      } else if (cents(next.initBalances[id])!==cents(source.opening)) issues.push('Начальный остаток оставлен из SKOS: ' + source.name);
    }
    for (const [month,rate] of Object.entries(data.rates || {})) {
      if (/^2026-(0[1-9]|1[0-2])$/.test(month) && !next.locked?.[month] && Number.isFinite(rate) && rate>0 && !(month in next.rates)) next.rates[month]=rate;
    }
    for (const [key,signature] of Object.entries(operationSets)) {
      const source = (data[key] || []).flatMap(row=>{
        if (key!=='dds') return [{...row,org:mappedOrg(row.org)}];
        const wallet = idMap.get(row.wal);
        if (!wallet) throw new Error('Кошелёк отсутствует в пакете.');
        return [{...row,wal:wallet}];
      }).filter(row=> {
        const per = key === 'dds' ? String(row.date).slice(0,7) : period(row);
        if (!/^2026-(0[1-9]|1[0-2])$/.test(per)) throw new Error('Пакет содержит операции за пределами 2026 года.');
        if (next.locked?.[per]) {
          issues.push('Закрытый месяц: '+per);
          return false;
        }
        return true;
      });
      next[key] = mergeOps(next[key] || [],source,signature,counts,key);
    }
    const oldPayroll = next.erp.payrollOps || [];
    const oldContracts = next.erp.contractorOps || [];
    const oldStock = next.erp.matIn || [];
    for (const key of dictionaries) {
      const base = next.erp[key] || [];
      const source = data.erp?.[key] || [];
      if (['staffList','contractors','materials'].includes(key)) {
        const byName = new Map(source.map(row=>[norm(row.name),row]));
        for (const existing of base) {
          const reference = byName.get(norm(existing.name));
          if (!reference) continue;
          if (key === 'staffList' && !existing.initDebt && !oldPayroll.some(row=>norm(row.emp)===norm(existing.name))) {
            existing.initDebt = reference.initDebt;
            existing.cur = reference.cur;
          }
          if (key === 'contractors' && !existing.initDebt && !oldContracts.some(row=>norm(row.ctr)===norm(existing.name))) {
            existing.initDebt = reference.initDebt;
            existing.cur = reference.cur;
          }
          if (key === 'materials' && !existing.initQty && !existing.initUsd && !oldStock.some(row=>norm(row.matName)===norm(existing.name))) {
            existing.initQty = reference.initQty;
            existing.initUsd = reference.initUsd;
          }
        }
      }
      next.erp[key] = mergeNames(base,source);
    }
    const removedArticles = new Set((next.ddsSeedRemoved || []).map(norm));
    next.ddsCats = mergeNames(next.ddsCats || [],(data.ddsCats || []).filter(row=>!removedArticles.has(norm(row.name))));
    const staff = new Map(next.erp.staffList.map(row=>[norm(row.name),row.name]));
    const counterparties = new Map(next.erp.contractors.map(row=>[norm(row.name),row.name]));
    const mats = new Map(next.erp.materials.map(row=>[norm(row.name),row.name]));
    const existingStock = new Set((next.erp.fgStocks || []).map(row=>norm(row.product)));
    for (const [key,signature] of Object.entries(erpSets)) {
      const source = (data.erp?.[key] || []).filter(row=>{
        if (key!=='fgStocks' || !existingStock.has(norm(row.product))) return true;
        issues.push('Остаток готовой продукции уже есть в SKOS: ' + row.product);
        return false;
      }).map(row=>{
        if (key==='payrollOps') return {...row,emp:staff.get(norm(row.emp)) || row.emp};
        if (key==='contractorOps') return {...row,ctr:counterparties.get(norm(row.ctr)) || row.ctr};
        if (key==='matIn') return {...row,matName:mats.get(norm(row.matName)) || row.matName};
        if (key==='inventoryCosts') return {...row,material:mats.get(norm(row.material)) || row.material};
        if (key==='orders') return {...row,lines:row.lines.map(line=>({...line,matName:mats.get(norm(line.matName)) || line.matName}))};
        return row;
      });
      next.erp[key]=mergeOps(next.erp[key] || [],source,signature,counts,key);
    }
    const taxDebts = (data.erp?.taxDebts || []).map(row=>({...row,org:mappedOrg(row.org)}));
    next.erp.taxDebts = mergeOps(next.erp.taxDebts || [],taxDebts,row=>[norm(row.org),norm(row.tax)],counts,'taxDebts');
    const existingSku = new Set(next.skus.map(row=>String(row.bc).trim()));
    const knownArticle = new Map(next.skus.map(row=>[norm(row.name),row.art]));
    for (const row of data.skus || []) {
      if (existingSku.has(row.bc)) continue;
      next.skus.push({...row,art:knownArticle.get(norm(row.name)) || row.name});
      existingSku.add(row.bc);
      counts.skus=(counts.skus || 0)+1;
    }
    const reportMonth = globalThis.marketplaceFinanceReportPeriod;
    const reportKey = row => JSON.stringify([organizationKey(row.org),row.mp,reportMonth(row)]);
    const occupied = new Set([...next.reports,...next.itemSales].map(reportKey));
    const usedIds = new Set();
    for (const row of data.reports || []) {
      const key = reportKey(row);
      if (occupied.has(key) || next.locked?.[reportMonth(row)]) {
        issues.push('Отчёт уже есть или период закрыт: '+row.per+' '+row.mp+' '+row.org);
        continue;
      }
      occupied.add(key);
      usedIds.add(row.id);
      next.reports.push({...row,org:mappedOrg(row.org)});
      counts.reports=(counts.reports || 0)+1;
    }
    for (const row of data.itemSales || []) {
      if (!usedIds.has(row.repId)) continue;
      next.itemSales.push({...row,org:mappedOrg(row.org),art:knownArticle.get(norm(row.name)) || row.name});
      counts.itemSales=(counts.itemSales || 0)+1;
    }
    next.erp.sheetsTransfer2026 = {source:pack.source,appliedAt:new Date().toISOString()};
    return {next,counts,issues:[...new Set(issues)]};
  }

  window.applySheetsTransfer2026 = packet => {
    if (window.__skosReadOnly) return;
    if (window.db.erp?.sheetsTransfer2026) return alert('Перенос 2026 уже выполнен в этой базе.');
    const {next,counts,issues} = plan(window.db,packet);
    const labels={dds:'Операции ДДС',expenses:'Строки ОПиУ',taxes:'Начисления налогов',payrollOps:'Операции ЗПВ',
      contractorOps:'Расчёты с контрагентами',internalTrade:'Внутренние сделки и оплаты',inventoryCosts:'Нормы себестоимости',
      matIn:'Приходы материалов',orders:'Заказы в пошив',fgStocks:'Остатки готовых изделий',osList:'Основные средства',
      taxDebts:'Начальные налоговые сальдо',reports:'Отчёты МП',itemSales:'Строки ЮЭ',skus:'Новые штрихкоды'};
    const lines = Object.entries(counts).filter(([,total])=>total).map(([key,total])=>labels[key]+': '+total);
    if (!confirm('Разовый перенос из Google Таблиц за 2026 год.\n\n' + lines.join('\n') +
        (issues.length ? '\n\nОсобенности при сверке ('+issues.length+'):\n'+issues.slice(0,8).join('\n') : '') +
        '\n\nДобавить данные в локальный черновик SKOS?')) return;
    try {
      localStorage.setItem(window._CFG.KEY,JSON.stringify(next));
    } catch (err) {
      throw new Error('В браузере не удалось сохранить черновик. Освободите место и повторите загрузку.');
    }
    Object.assign(window.db,next);
    window.ensureStore();
    window.flushLocalSave();
    window.fillAllSelects();
    document.getElementById('skos-init-bal-box')?.remove();
    window.onPerChange();
    alert('Перенос выполнен. Проверьте черновик. Для публикации откройте «Сводка → Облако».');
  };
})();
