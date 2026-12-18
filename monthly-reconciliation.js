(() => {
  'use strict';

  const firstMonth = '2027-01';
  const firstDate = firstMonth + '-01';
  const markets = {WB:'Wildberries', OZON:'Ozon', YM:'Яндекс Маркет'};
  const receiptCategories = new Map([
    ['c_1','WB'],['поступление от вб','WB'],['c_2','OZON'],['поступление от озон','OZON'],['c_3','YM'],['поступление от ям','YM']
  ]);
  const categoryKey = value=>String(value ?? '').normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru');
  const fields = [
    ['revenue','Выручка в исходном отчёте МП, ₽'], ['fees','Расходы в исходном отчёте МП, ₽'],
    ['sold','Продажи, шт.'], ['returned','Возвраты, шт.']
  ];
  const esc = window.esc;
  const cents = amount => Math.sign(amount) * Math.round((Math.abs(amount) + Number.EPSILON * Math.abs(amount)) * 100);
  const money = Object.fromEntries(['RUB','USD'].map(code => [
    code, new Intl.NumberFormat('ru-RU', {style:'currency', currency:code})
  ]));
  const format = (amount, code) => (money[code] || money.RUB).format(amount);
  const savedChecks = () => window.db.erp?.monthReconciliation || {};
  const recordedOpening = () => savedChecks().opening || {};
  const lockedMonths = () => Object.keys(window.db.locked || {})
    .filter(month => window.isReconciliationMonth(month) && window.db.locked[month]).sort();

  window.isReconciliationMonth = month => /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month >= firstMonth;

  window.ddsClosingLock = date => {
    const month = window.ddsDateKey(date).slice(0,7);
    if (month && window.db.locked?.[month]) return month;
    return window.isReconciliationMonth(month) ? lockedMonths().find(closed => closed >= month) : undefined;
  };

  window.ddsOperationDate = row => {
    const day = window.marketplaceFinanceScope?.localDay || window.ddsDateKey;
    return day(row.date) || day(row.dt);
  };

  window.ddsLinkedOperations = (row, operations = window.db.dds || []) => {
    if (row.transferId) return operations.filter(entry=>entry.transferId===row.transferId);
    const parent = row.bankParentId || row.id;
    if (!parent) return [row];
    return operations.filter(entry=>entry===row || (row.bankParentId && entry.id===parent) || entry.bankParentId===parent);
  };

  function ledger(month, cutoff = month + '-31') {
    const totals = new Map(Object.entries(window.db.initBalances || {}).map(([id, value]) =>
      [id, {history:window.num(value), previous:0, movement:0, hasHistory:true, activity:false}]));
    for (const operation of window.db.dds || []) {
      const date = window.ddsOperationDate(operation);
      if (!date || !operation.wal || date > cutoff) continue;
      if (!totals.has(operation.wal)) {
        totals.set(operation.wal, {history:0, previous:0, movement:0, hasHistory:false, activity:false});
      }
      const account = totals.get(operation.wal);
      const currency = String(operation.cur || '').trim().toUpperCase();
      if (currency==='RUB' || currency==='USD') {
        if (account.currency && account.currency!==currency) account.currencyConflict = true;
        account.currency = currency;
      }
      const amount = window.num(operation.amt);
      if (date < firstDate) {
        account.history += amount;
        account.hasHistory = true;
      } else if (date.slice(0,7) < month) {
        account.previous += amount;
      } else {
        account.movement += amount;
        account.activity = true;
      }
    }
    return totals;
  }

  window.ddsOpeningCorrections = () => {
    const opening = Object.entries(recordedOpening()).filter(([,value]) => Number.isFinite(value));
    if (!opening.length) return new Map();
    const totals = ledger(firstMonth);
    return new Map(opening.map(([id,value]) => [id,value - (totals.get(id)?.history || 0)]));
  };

  function cashChecks(month, opening, cutoff) {
    const accounts = new Map(window.directoryWallets(month).map(account => [account.id,account]));
    const amounts = ledger(month, cutoff);
    for (const id of new Set([...amounts.keys(),...Object.keys(opening)])) {
      if (accounts.has(id)) continue;
      const recorded = amounts.get(id);
      const currency = !recorded?.currencyConflict && recorded?.currency;
      const cur = currency || (/^c[3-6]$|^payroll-usd$/.test(id) ? 'USD' : 'RUB');
      accounts.set(id,{id,name:id,cur,arch:true});
    }
    return [...accounts.values()].map(account => {
      const recorded = amounts.get(account.id);
      const historical = recorded?.history || 0;
      const entered = opening[account.id];
      const hasOpening = Number.isFinite(entered);
      const start = (hasOpening ? entered : historical) + (recorded?.previous || 0);
      const end = start + (recorded?.movement || 0);
      const inUse = !account.arch || Boolean(cents(start) || cents(end) || recorded?.activity);
      return {...account, historical, start, end, inUse, needsOpening:inUse && Boolean(recorded?.hasHistory), hasOpening,
        hasEntries:Boolean(recorded) || hasOpening};
    });
  }

  window.ddsBalancesAt = date => {
    const month = date.slice(0,7);
    const opening = window.isReconciliationMonth(month) ? recordedOpening() : {};
    return cashChecks(month, opening, date);
  };

  window.ddsMarketplaceReceipts = ({year='ALL',month='ALL',org='ALL',market='ALL',scheme='ALL'} = {}) => {
    const scope = window.marketplaceFinanceScope;
    const summary = window.skosSummaryMarketplace;
    const selectedMarket = summary?.normalizeMarketplace(market) || scope.marketplace(market);
    const selectedMonth = scope.month(month);
    if (scope.fulfillment(scheme)!=='ALL') return null;
    const today = window.today();
    const references = new Map();
    const scopedReferences = period => {
      if (references.has(period)) return references.get(period);
      const categories = new Map();
      for (const row of window.directoryRows('ddsCats',period)) {
        const market = receiptCategories.get(categoryKey(row.id)) || receiptCategories.get(categoryKey(row.name));
        if (!market) continue;
        for (const label of [row.name,row.dirLabel]) {
          const key = categoryKey(label);
          if (key) categories.set(key,categories.has(key) && categories.get(key)!==market ? '' : market);
        }
      }
      const wallets = new Map(window.directoryWallets(period).map(wallet=>[wallet.id,wallet]));
      const organizations = [...(window.db.orgs || []),...window.directoryRows('orgs',period)];
      const legalEntity = (summary?.legalEntities || scope.aggregateLegalEntities)(organizations);
      const result = {categories,wallets,legalEntity};
      references.set(period,result);
      return result;
    };
    const sum = window.skosSummaryPeriod?.parseSummaryMoney || (amount=>cents(window.num(amount)));
    let total = 0, count = 0;
    for (const row of window.db.dds || []) {
      if (row.transferId || row.bankParentId) continue;
      const date = window.ddsOperationDate(row);
      if (!date || date>today || (year!=='ALL' && date.slice(0,4)!==String(year)) ||
          (selectedMonth!=='ALL' && date.slice(5,7)!==selectedMonth)) continue;
      const {categories,wallets,legalEntity} = scopedReferences(date.slice(0,7));
      const wallet = wallets.get(row.wal);
      if (!wallet?.legalName || wallet.cur!=='RUB' || (row.cur && categoryKey(row.cur)!=='rub')) continue;
      const category = categoryKey(row.cat);
      const marketplace = receiptCategories.get(categoryKey(row.catId)) || receiptCategories.get(category) || categories.get(category);
      if (!marketplace || (selectedMarket!=='ALL' && selectedMarket!==marketplace) ||
          (org!=='ALL' && legalEntity(wallet.legalName,marketplace)!==legalEntity(org,marketplace))) continue;
      const amount = sum(row.amt);
      if (!Number.isSafeInteger(amount) || amount<=0) continue;
      total += amount;
      count++;
    }
    return count && Number.isSafeInteger(total) ? total/100 : null;
  };

  function marketChecks(month) {
    const reports = (window.db.reports || []).filter(report => window.reportPeriod(report) === month);
    const quantities = window.reportQuantities(reports);
    const groups = new Map();
    for (const report of reports) {
      const key = JSON.stringify([report.org,report.mp]);
      if (!groups.has(key)) groups.set(key,{
        key, title:(markets[report.mp] || report.mp) + ' · ' + window.directoryName('orgs',report.org,month),
        revenue:0, fees:0, sold:0, returned:0, hasQuantity:false, missing:false
      });
      const group = groups.get(key);
      const qty = quantities.get(report.id);
      group.revenue += window.num(report.rev);
      group.fees += window.num(report.log) + window.num(report.com) + window.num(report.ads);
      group.sold += qty.sold;
      group.returned += qty.returned;
      group.hasQuantity ||= Boolean(qty.sold || qty.returned);
      group.missing ||= qty.missing;
    }
    return [...groups.values()].sort((a,b) => a.title.localeCompare(b.title,'ru'));
  }

  function check(actual, reference, unit) {
    if (!Number.isFinite(reference)) return {kind:'missing', text:'Введите значение'};
    const difference = unit === 'шт.' ? actual - reference : cents(actual) - cents(reference);
    if (!difference) return {kind:'match', text:'Совпадает'};
    return {kind:'diff', text:unit === 'шт.' ? difference + ' шт.' : format(difference / 100, unit)};
  }

  window.openMonthReconciliation = requestedMonth => {
    if (document.getElementById('month-reconciliation')) return;
    const readOnly = window.__skosReadOnly;
    const db = window.db;
    const requested = typeof requestedMonth === 'string' ? requestedMonth.replace(/-ALL$/, '-01') : '';
    let month = window.isReconciliationMonth(requested) ? requested : window.today().slice(0,7);
    if (!window.isReconciliationMonth(month)) month = firstMonth;
    let opening = {...recordedOpening()};
    const drafts = new Map();
    const dialog = document.createElement('dialog');
    dialog.id = 'month-reconciliation';
    dialog.className = 'reconciliation-dialog';
    dialog.setAttribute('aria-labelledby','reconciliation-title');
    dialog.innerHTML = `
      <header class="card-header"><h2 id="reconciliation-title">${readOnly ? 'Сверка месяца' : 'Сверка и закрытие месяца'}</h2>
        <button type="button" data-dismiss class="btn" aria-label="Закрыть окно">✕</button></header>
      <label class="reconciliation-period">Месяц <input class="input" type="month" min="${firstMonth}" value="${esc(month)}" data-month></label>
      <div data-checks></div>
      <footer class="reconciliation-footer">
        <p data-status role="status" aria-live="polite"></p>
        <div class="row-actions">
          <button type="button" class="btn" data-owner-action data-save-checks>Сохранить сверку</button>
          <button type="button" class="btn btn-primary" data-owner-action data-month-action>Закрыть месяц</button>
        </div>
      </footer>`;
    const body = dialog.querySelector('[data-checks]');
    const picker = dialog.querySelector('[data-month]');
    const status = dialog.querySelector('[data-status]');
    const save = dialog.querySelector('[data-save-checks]');
    const action = dialog.querySelector('[data-month-action]');
    const currentDraft = () => drafts.get(month) || savedChecks().months?.[month] || {};
    const input = (value, attributes, title, integer = false) =>
      `<input class="input" type="number" step="${integer ? 1 : '0.01'}" ${integer ? 'min="0"' : ''}
        inputmode="${integer ? 'numeric' : 'decimal'}" value="${Number.isFinite(value) ? value : ''}"
        aria-label="${esc(title)}" ${attributes}>`;
    const number = field => field.validity.valid && field.value !== '' ? field.valueAsNumber : undefined;
    const canEditOpening = () => !lockedMonths().length;

    function render() {
      const locked = Boolean(window.db.locked?.[month]);
      const openingAllowed = canEditOpening();
      const draft = currentDraft();
      const cash = cashChecks(month, opening);
      const openingRows = cash.filter(row => row.needsOpening || row.hasOpening);
      const market = marketChecks(month);
      const inventory = window.stockMonthState(month);
      body.innerHTML = `
        <details class="reconciliation-block">
          <summary>Входящие остатки на 1 января 2027 <span data-opening-status></span></summary>
          <p>${readOnly ? 'Опубликованные остатки по выпискам и кассовому журналу.' : 'Введите остатки по выпискам и кассовому журналу. После сохранения они станут началом расчёта с 2027 года.'}</p>
          ${!readOnly && !openingAllowed ? '<p>Для уточнения входящих остатков сначала откройте закрытые месяцы начиная с 2027 года.</p>' : ''}
          <fieldset ${readOnly || locked || !openingAllowed ? 'disabled' : ''}>
          <div class="reconciliation-table"><table>
            <thead><tr><th>Счёт / касса</th><th class="num">По журналу 2026</th><th>Подтверждённый остаток</th></tr></thead>
            <tbody>${openingRows.map(row => `<tr><td>${esc(row.name)} · ${esc(row.cur)}</td><td class="num">${format(row.historical,row.cur)}</td>
              <td>${input(opening[row.id], `data-opening="${esc(row.id)}"`, 'Остаток на 01.01.2027 · ' + row.name)}</td></tr>`).join('') ||
              '<tr><td colspan="3">Нет входящих остатков из предыдущих лет.</td></tr>'}</tbody>
          </table></div></fieldset>
        </details>
        <div class="reconciliation-block">
          <h3>Запасы на конец месяца</h3>
          <p>Сырьё ${format(inventory.rawUsd,'USD')} · В производстве ${format(inventory.wipUsd,'USD')} ·
            Готовая продукция ${format(inventory.fgUsd,'USD')}.</p>
          <p>${inventory.closedAt ? 'Остатки зафиксированы.' :
            'Остатки будут зафиксированы при закрытии. Количество по местам можно сверить в разделе «Запасы → Закрытие месяца».'}</p>
        </div>
        <fieldset ${readOnly || locked ? 'disabled' : ''}>
          <div class="reconciliation-block">
            <h3>ДДС</h3><p>Сравните остаток на конец месяца с выпиской или кассовым журналом.</p>
            <div class="reconciliation-table"><table>
              <thead><tr><th>Счёт / касса</th><th class="num">На начало в SKOS</th><th class="num">На конец в SKOS</th><th>На конец по документам</th><th>Разница · SKOS минус документ</th></tr></thead>
              <tbody>${cash.filter(row => row.inUse).map(row => `<tr data-cash-row="${esc(row.id)}"><td>${esc(row.name)} · ${esc(row.cur)}</td>
                <td class="num" data-cash-start></td><td class="num" data-cash-end></td>
                <td>${input(draft.cash?.[row.id], 'data-cash', 'Остаток на конец месяца · ' + row.name)}</td><td data-result></td></tr>`).join('')}</tbody>
            </table></div>
          </div>
          <div class="reconciliation-block">
            <h3>Маркетплейсы</h3>
            <p>Сверьте выручку и расходы с исходным отчётом площадки. Расходы включают комиссию, логистику и продвижение.</p>
            <p>В «Сводке» чистая выручка учитывает доступные начисления к выплате и корректировки. Продажи и возвраты в штуках сверяйте по детализации.</p>
            ${market.map((row,index) => {
              const hasQuantity = row.hasQuantity && !row.missing;
              return `<details class="reconciliation-market" data-market="${index}" data-group-key="${esc(row.key)}"><summary>${esc(row.title)} <span data-market-status></span></summary>
                <div class="reconciliation-table"><table><thead><tr><th>Показатель</th><th class="num">В SKOS</th><th>По отчёту МП</th><th>Разница · SKOS минус отчёт</th></tr></thead>
                <tbody>${fields.filter(([name]) => hasQuantity || name === 'revenue' || name === 'fees')
                  .map(([name,label]) => {
                    const pieces = name === 'sold' || name === 'returned';
                    return `<tr data-field="${name}"><td>${label}</td><td class="num">${pieces ? row[name] : format(row[name],'RUB')}</td>
                      <td>${input(draft.market?.[row.key]?.[name], 'data-value', label + ' · ' + row.title, pieces)}</td><td data-result></td></tr>`;
                  }).join('')}</tbody></table></div>
                ${hasQuantity ? '' : `<label class="reconciliation-check"><input type="checkbox" data-no-quantity ${draft.market?.[row.key]?.noQuantity ? 'checked' : ''}> В исходном отчёте нет данных для полной сверки штук.</label>`}</details>`;
            }).join('') || '<p>Отчёты маркетплейсов за этот месяц ещё не загружены.</p>'}
            <label class="reconciliation-check"><input type="checkbox" data-complete ${draft.complete ? 'checked' : ''}>
              Проверены все аккаунты и площадки. Все отчёты за месяц учтены.</label>
          </div>
        </fieldset>`;
      if (locked || readOnly) {
        save.hidden = true;
        action.textContent = 'Открыть месяц';
      } else {
        save.hidden = false;
        action.textContent = 'Закрыть месяц';
      }
      refresh();
    }

    function collect() {
      for (const field of body.querySelectorAll('[data-opening]:enabled')) {
        const value = number(field);
        if (Number.isFinite(value)) opening[field.dataset.opening] = value;
        else if (field.value === '' && !field.validity.badInput) delete opening[field.dataset.opening];
      }
      const draft = {
        cash:Object.fromEntries([...body.querySelectorAll('[data-cash-row]')].map(row =>
          [row.dataset.cashRow,number(row.querySelector('[data-cash]'))])),
        market:Object.fromEntries([...body.querySelectorAll('[data-market]')].map(panel => {
          const values = Object.fromEntries([...panel.querySelectorAll('[data-field]')].map(row =>
            [row.dataset.field,number(row.querySelector('[data-value]'))]));
          return [panel.dataset.groupKey, {...values,noQuantity:Boolean(panel.querySelector('[data-no-quantity]')?.checked)}];
        })),
        complete:body.querySelector('[data-complete]').checked
      };
      drafts.set(month,draft);
      return draft;
    }

    function refresh() {
      const checks = cashChecks(month, opening);
      const market = marketChecks(month);
      const draft = currentDraft();
      let missing = checks.filter(row => row.inUse && row.needsOpening && !row.hasOpening).length;
      body.querySelector('[data-opening-status]').textContent = missing ? '· Требуется сверка' : '';
      let differences = 0;
      const cashRows = new Map([...body.querySelectorAll('[data-cash-row]')].map(row => [row.dataset.cashRow,row]));
      const display = (statusCell, result) => {
        statusCell.textContent = result.text;
        statusCell.dataset.kind = result.kind;
        if (result.kind === 'missing') missing++;
        if (result.kind === 'diff') differences++;
      };
      for (const account of checks.filter(row => row.inUse)) {
        const row = cashRows.get(account.id);
        if (!row) { missing++; continue; }
        row.querySelector('[data-cash-start]').textContent = format(account.start,account.cur);
        row.querySelector('[data-cash-end]').textContent = format(account.end,account.cur);
        display(row.querySelector('[data-result]'),check(account.end,draft.cash?.[account.id],account.cur));
      }
      for (const [index,group] of market.entries()) {
        const panel = body.querySelector(`[data-market="${index}"]`);
        if (!panel || panel.dataset.groupKey !== group.key) { missing++; continue; }
        const quantityExpected = group.hasQuantity && !group.missing;
        if (quantityExpected !== Boolean(panel.querySelector('[data-field="sold"]'))) { missing++; continue; }
        let matched = true;
        for (const row of panel.querySelectorAll('[data-field]')) {
          const field = row.dataset.field;
          const result = check(group[field],draft.market?.[group.key]?.[field],field === 'sold' || field === 'returned' ? 'шт.' : 'RUB');
          display(row.querySelector('[data-result]'),result);
          matched &&= result.kind === 'match';
        }
        if (!quantityExpected && !draft.market?.[group.key]?.noQuantity) {
          missing++;
          matched = false;
        }
        panel.querySelector('[data-market-status]').textContent = matched ? '· Сверено' : '· Требуется сверка';
      }
      const locked = Boolean(window.db.locked?.[month]);
      const invalid = [...body.querySelectorAll('input:enabled')].some(field => !field.validity.valid);
      const ready = !missing && !differences && draft.complete && !invalid;
      action.disabled = !locked && !ready;
      if (locked) status.textContent = 'Месяц закрыт.';
      else if (ready) status.textContent = readOnly ? 'Сверка пройдена. Месяц открыт.' : 'Сверка пройдена. Месяц можно закрыть.';
      else status.textContent = [
        missing ? 'Не сверено: '+missing : '', differences ? 'Расхождений: '+differences : '',
        invalid ? 'Проверьте формат значений.' : '',
        !draft.complete ? (readOnly ? 'Полнота отчётов МП не подтверждена.' : 'Подтвердите полноту отчётов МП.') : ''
      ].filter(Boolean).join('. ');
      return ready;
    }

    function store(close) {
      if (window.__skosReadOnly || window.db !== db || window.db.locked?.[month]) return;
      const invalid = [...body.querySelectorAll('input:enabled')].find(field => !field.validity.valid);
      if (invalid) return invalid.reportValidity();
      const draft = collect();
      const ready = refresh();
      if (close && !ready) return;
      const state = window.ensureStore().monthReconciliation ||= {};
      if (canEditOpening()) state.opening = {...opening};
      (state.months ||= {})[month] = draft;
      if (close) {
        state.opening ||= {};
        for (const account of cashChecks(month,opening)) {
          if (account.inUse && !account.hasOpening) state.opening[account.id] = account.historical;
        }
        opening = {...state.opening};
        window.closeAccountingMonth(month);
      }
      window.save(true);
      window.onPerChange();
      if (close) render();
      else status.textContent = 'Сверка сохранена. ' + status.textContent;
    }

    picker.onchange = () => {
      if (!window.isReconciliationMonth(picker.value)) { picker.value = month; return; }
      if (!readOnly) collect();
      month = picker.value;
      render();
    };
    if (!readOnly) body.oninput = () => { collect(); refresh(); };
    save.onclick = () => store(false);
    action.onclick = () => {
      if (window.__skosReadOnly || window.db !== db) return;
      if (!window.db.locked?.[month]) return store(true);
      window.reopenAccountingMonth(month);
      window.save(true);
      window.onPerChange();
      render();
    };
    dialog.querySelector('[data-dismiss]').onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    render();
    dialog.showModal();
  };
})();
