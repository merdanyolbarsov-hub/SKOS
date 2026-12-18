(() => {
  'use strict';
  const esc = window.esc;
  const moneyFormats = Object.fromEntries(['RUB','USD'].map(cur =>
    [cur, new Intl.NumberFormat('ru-RU', {style:'currency', currency:cur})]));
  const formatMoney = (amount, cur) => (moneyFormats[cur] || moneyFormats.RUB).format(amount);
  const dateOf = window.ddsOperationDate;
  const monthNames = new Intl.DateTimeFormat('ru-RU', {month:'long', timeZone:'UTC'});
  const rateLabel = new Intl.NumberFormat('ru-RU', {maximumFractionDigits:4});
  const monthLabel = period => monthNames.format(new Date(period + '-01T00:00:00Z'));
  const toOption = (value, text) => `<option value="${esc(value)}">${esc(text)}</option>`;
  const monthlyOpen = new Set(), yearlyOpen = new Set();
  document.addEventListener('skos-section-change', () => {
    monthlyOpen.clear();
    yearlyOpen.clear();
  });

  window.renderDdsJournal = () => {
    const root = document.getElementById('skos-dds-journal');
    if (!root) return;
    const readOnly = window.__skosReadOnly;
    const today = window.today();
    const wallets = window.ddsBalancesAt(today);
    const ledgerWallets = new Map(wallets.map(wallet=>[wallet.id,wallet]));
    const byMonth = new Map();
    function references(date) {
      const period = window.directoryMonth(date);
      if (!byMonth.has(period)) byMonth.set(period,{
        wallets:new Map(window.directoryWallets(period).map(wallet => [wallet.id,wallet])),
        categories:new Map(window.directoryRows('ddsCats',period).map(row=>[row.name,row.dirLabel])),
        parties:new Map(['orgs','contractors'].flatMap(key=>window.directoryRows(key,period)).map(row=>[row.name,row.dirLabel]))
      });
      return byMonth.get(period);
    }
    const ops = (window.db.dds || []).map((row,index) => {
      const date = dateOf(row);
      const refs = references(date);
      return {row,index,date,wallet:refs.wallets.get(row.wal) || ledgerWallets.get(row.wal) || {id:row.wal,name:row.wal,cur:'RUB'},
        category:refs.categories.get(row.cat) || row.cat,party:refs.parties.get(row.counterparty) || row.counterparty};
    });
    const operationIds = new Set(ops.map(({row})=>row.id).filter(Boolean));
    const bankParents = new Set(ops.map(({row})=>row.bankParentId).filter(Boolean));
    const corrections = window.ddsOpeningCorrections();
    const years = [...new Set([today.slice(0,4), ...(corrections.size ? ['2027'] : []),
      ...ops.map(entry => entry.date.slice(0,4))])].filter(Boolean).sort().reverse();
    const months = Array.from({length:12}, (_,index) => String(index+1).padStart(2,'0'));
    root.innerHTML = `<div class="card-header"><div class="card-title">Журнал ДДС</div>
      <button type="button" class="btn" data-open-reconciliation>Сверка месяца</button></div>
      <div class="form-grid" data-view-filters>
        <label>Год<select id="dds-f-yr" class="select">${toOption('ALL','Все годы')}${years.map(y=>toOption(y,y)).join('')}</select></label>
        <label>Месяц<select id="dds-f-mo" class="select">${toOption('ALL','Все месяцы')}${months.map(m=>toOption(m,monthLabel('2026-'+m))).join('')}</select></label>
        <label>Счёт / касса<select id="dds-f-wal" class="select"></select></label>
        <label>Валюта<select id="dds-f-cur" class="select">${[['ALL','Все валюты'],['RUB','RUB'],['USD','USD']].map(([v,t])=>toOption(v,t)).join('')}</select></label>
        <label>Статья<select id="dds-f-cat" class="select"></select></label>
      </div><div data-dds-summary></div><div id="skos-dds-tree-wrap"></div>`;
    const filters = [...root.querySelectorAll('select')];
    const openReconciliation = root.querySelector('[data-open-reconciliation]');
    if (openReconciliation) openReconciliation.onclick = () =>
      window.openMonthReconciliation(filters[0].value + '-' + filters[1].value);
    for (const select of [filters[0],filters[1],filters[3]]) {
      const selected = window.loadViewFilter(select.id,'ALL');
      select.value = [...select.options].some(option => option.value === selected) ? selected : 'ALL';
    }
    function fillReferences() {
      const period = window.directoryMonth(filters[0].value + '-' + filters[1].value);
      const active = window.directoryWallets(period).filter(row=>!row.arch);
      filters[2].innerHTML = toOption('ALL','Все счета и кассы') + active.map(row=>toOption(row.id,row.name)).join('');
      filters[4].innerHTML = toOption('ALL','Все статьи') + window.getDictOptions(window.directoryRows('ddsCats',period));
      for (const select of [filters[2],filters[4]]) {
        const selected = window.loadViewFilter(select.id,'ALL');
        select.value = [...select.options].some(option => option.value === selected) ? selected : 'ALL';
      }
    }
    fillReferences();
    for (const select of filters) select.onchange = () => {
      window.saveViewFilter(select.id,select.value);
      if (select === filters[0] || select === filters[1]) {
        fillReferences();
        window.renderDdsAccountCards(window.directorySelectMonth('dds-wal'));
      }
      draw();
    };
    draw();
    window.fillAllSelects();

    function draw() {
      const [year,month,wallet,currency,category] = filters.map(select => select.value);
      const walletMatches = w => (wallet === 'ALL' || wallet === w.id) && (currency === 'ALL' || currency === w.cur);
      const dateMatches = date => (year === 'ALL' || date.slice(0,4) === year) &&
        (month === 'ALL' || date.slice(5,7) === month);
      const continuous = year !== 'ALL' || month === 'ALL';
      const start = year === 'ALL' ? '' : year + '-' + (month === 'ALL' ? '01' : month);
      const summary = new Map();
      const balance = cur => {
        if (!summary.has(cur)) summary.set(cur,{opening:0,income:0,expense:0,correction:0});
        return summary.get(cur);
      };
      for (const w of wallets.filter(walletMatches)) {
        const amounts = balance(w.cur);
        amounts.opening += window.num(window.db.initBalances?.[w.id]);
        const correction = corrections.get(w.id) || 0;
        if (window.isReconciliationMonth(start)) amounts.opening += correction;
        else if (year === 'ALL' && month === 'ALL') amounts.correction += correction;
      }
      const buckets = new Map(), differentRates = new Map();
      for (const entry of ops) {
        const {row,wallet:w,date} = entry;
        if (!walletMatches(w)) continue;
        const amt = window.num(row.amt), amounts = balance(w.cur);
        const matches = dateMatches(date);
        const booked = date && date<=today;
        if (booked && start && date.slice(0,7) < start) amounts.opening += amt;
        if (!matches) continue;
        if (booked) {
          if (amt >= 0) amounts.income += amt;
          else amounts.expense -= amt;
        }
        if (category !== 'ALL' && category !== row.cat) continue;
        const period = date.slice(0,7);
        const recordedRate = window.num(row.rate);
        if (period && w.cur === 'USD' && recordedRate > 0 && Math.abs(recordedRate - window.getRate(period)) >= 0.005) {
          if (!differentRates.has(period)) differentRates.set(period, new Set());
          differentRates.get(period).add(recordedRate);
        }
        if (!buckets.has(period)) buckets.set(period, []);
        buckets.get(period).push(entry);
      }
      const showCorrection = [...summary.values()].some(amount => Math.abs(amount.correction) >= 0.005);
      root.querySelector('[data-dds-summary]').innerHTML = `<div style="overflow-x:auto;margin:12px 0"><table>
        <thead><tr><th>Валюта</th><th class="num">На начало</th><th class="num">Поступило</th><th class="num">Выплачено</th>
          ${showCorrection ? '<th class="num">Уточнение остатка на 01.01.2027</th>' : ''}<th class="num">На конец</th></tr></thead>
        <tbody>${[...summary].map(([cur,a]) => `<tr><td>${esc(cur)}</td>
          <td class="num">${continuous ? formatMoney(a.opening,cur) : '—'}</td>
          <td class="num">${formatMoney(a.income,cur)}</td><td class="num">${formatMoney(a.expense,cur)}</td>
          ${showCorrection ? `<td class="num">${formatMoney(a.correction,cur)}</td>` : ''}
          <td class="num bold">${continuous ? formatMoney(a.opening + a.income - a.expense + a.correction,cur) : '—'}</td></tr>`).join('')}</tbody>
        </table></div>${category !== 'ALL' ? '<p>Фильтр по статье применяется к журналу. Остатки и обороты выше относятся ко всем статьям выбранных кошельков.</p>' : ''}
        ${continuous ? '' : '<p>Для расчёта начального и конечного остатка за месяц выберите год.</p>'}
        ${[...differentRates].sort(([a],[b]) => b.localeCompare(a)).map(([period, rates]) =>
          `<p role="status" class="kpi-sub">${period}: курс месяца ${rateLabel.format(window.getRate(period))} ₽/$.
          Для проведённых операций в колонке «В рублях» используется записанный курс: ${[...rates].sort((a,b) => a-b).map(rate => rateLabel.format(rate)).join(', ')} ₽/$.</p>`).join('')}`;

      const wrap = root.querySelector('#skos-dds-tree-wrap');
      wrap.replaceChildren();
      const years = new Map();
      for (const [period, entries] of [...buckets].sort(([a],[b])=>b.localeCompare(a))) {
        entries.sort((a,b)=>b.date.localeCompare(a.date) || a.index-b.index);
        const folder = document.createElement('details');
        folder.className = 'card';
        folder.style.marginBottom = '8px';
        const heading = document.createElement('summary');
        heading.textContent = (period ? period.slice(0,4) + ' — ' + monthLabel(period) : 'Без даты') + ' · ' + entries.length + ' оп.';
        folder.append(heading);
        const renderRows = () => {
          if (folder.querySelector('table')) return;
          folder.insertAdjacentHTML('beforeend', `<div style="overflow-x:auto;margin-top:8px"><table><thead><tr>
            <th>Дата</th><th>Кошелёк</th><th>Статья</th><th>Контрагент</th><th>Назначение</th><th>Источник / Документ</th>
            <th class="num">Сумма</th><th class="num">В рублях</th>${readOnly ? '' : '<th>Действия</th>'}
            </tr></thead><tbody></tbody></table></div><div data-dds-pages></div>`);
          const body = folder.querySelector('tbody');
          window.paginateRows(folder.querySelector('[data-dds-pages]'),entries,page=>{
            body.innerHTML = page.map(({row,date,wallet:w,index,category,party}) => {
              const amt = window.num(row.amt);
              const rate = window.num(row.rate) || window.getRate(date.slice(0,7));
              const paired = row.transferId || bankParents.has(row.id) || operationIds.has(row.bankParentId);
              return `<tr><td>${esc(date || row.date || row.dt)}</td><td>${esc(w.name)}</td><td>${esc(category)}</td>
                <td>${esc(party || '')}</td><td>${esc(row.note || '')}</td>
                <td>${row.source === 'bank-csv' || (row.batchId && !row.transferId) ? (row.source === 'bank-cash' || String(row.id).endsWith('_c') ? 'Касса по выписке' : 'Банковская выписка') : row.source === 'sheets-2026' || String(row.id).startsWith('gs26-') ? 'Google Таблицы' : row.source === 'manual' || String(row.id).startsWith('d_') ? 'Вручную' : row.transferId ? 'Перевод' : '—'}
                ${row.documentNumber || row.bankOperationId ? '<small>№ ' + esc(row.documentNumber || row.bankOperationId) + '</small>' : ''}</td>
                <td class="num">${formatMoney(amt,w.cur)}</td><td class="num">${formatMoney(w.cur==='USD'?amt*rate:amt,'RUB')}</td>
                ${readOnly ? '' : `<td>${window.ddsClosingLock(date) ? 'Месяц закрыт' :
                  `${paired ? '' : `<button type="button" class="btn" data-edit-dds="${index}">Редактировать</button>`}
                <button type="button" class="btn btn-danger" data-delete-dds="${index}">${paired ? 'Отменить перевод' : 'Удалить'}</button>`}</td>`}</tr>`;
            }).join('');
          });
        };
        folder.ontoggle = () => {
          if (!folder.isConnected || window.db.tab !== 'dds') return;
          if (folder.open) {monthlyOpen.add(period);renderRows();}
          else monthlyOpen.delete(period);
        };
        if (monthlyOpen.has(period)) {folder.open=true;renderRows();}
        const year = period.slice(0,4) || 'Без даты';
        if (!years.has(year)) {
          const parent = document.createElement('details');
          parent.className = 'journal-details';
          parent.append(document.createElement('summary'));
          parent.open = yearlyOpen.has(year);
          parent.ontoggle = () => {
            if (!parent.isConnected || window.db.tab !== 'dds') return;
            if (parent.open) yearlyOpen.add(year);
            else yearlyOpen.delete(year);
          };
          years.set(year,{parent,count:0});
          wrap.append(parent);
        }
        const group = years.get(year);
        group.count += entries.length;
        group.parent.firstElementChild.textContent = year + ' · ' + group.count + ' оп.';
        group.parent.append(folder);
      }
      if (!buckets.size) wrap.textContent = 'Операций за выбранный период нет.';
      wrap.onclick = event => {
        const edit = event.target.closest('[data-edit-dds]');
        const remove = event.target.closest('[data-delete-dds]');
        if (window.__skosReadOnly || (!edit && !remove)) return;
        const index = Number(edit?.dataset.editDds ?? remove.dataset.deleteDds);
        const row = ops[index]?.row;
        const current = window.db.dds || [];
        if (!row || !current.includes(row)) return;
        const affected = window.ddsLinkedOperations(row,current);
        const lock = affected.map(entry=>window.ddsClosingLock(dateOf(entry))).find(Boolean);
        if (lock) return alert('Операция влияет на закрытый месяц ' + lock + '. Сначала откройте его для сверки.');
        if (edit) window.editDdsRow(row.id);
        else if (confirm(row.transferId || affected.length>1 ? 'Отменить перевод? Списание и зачисление будут удалены из ДДС вместе.' : 'Удалить операцию ДДС?')) {
          const removed = new Set(affected);
          window.db.dds = current.filter(entry=>!removed.has(entry));
          window.save(true);
          window.renderDdsTab();
        }
      };
    }
  };
})();
