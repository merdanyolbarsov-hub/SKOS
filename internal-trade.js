(() => {
  'use strict';
  const esc = window.esc;
  const format = new Intl.NumberFormat('ru-RU', {style:'currency',currency:'RUB'});
  const rub = amount => format.format(amount);
  const kinds = new Map([['opening','Входящий остаток'],['sale','Продажа'],['payment','Оплата']]);
  const defaultYear = () => window.today().slice(0,4);
  const historyKinds = new Map([['','Все операции'],['sale','Продажи'],['payment','Оплаты'],['opening','Входящие остатки']]);

  window.renderTradeTab = function () {
    const container = document.querySelector('#tab-trade [data-internal-trade]');
    if (!container) return;
    const store = window.ensureStore();
    const entries = store.internalTrade || [];
    const writable = !window.__skosReadOnly;
    const officialNames = [
      ...window.directoryRows('contractors').filter(row=>!row.arch).map(row=>row.name),
      ...(window.db.orgs || []).filter(row=>!row.archived).map(row=>row.name)
    ];
    const nameKey = name => String(name).toLocaleLowerCase('ru').replace(/[«»"\s]+/g,'');
    const knownNames = new Map(officialNames.filter(Boolean).map(name=>[nameKey(name),name]));
    for (const row of entries) if (row.party && !knownNames.has(nameKey(row.party))) knownNames.set(nameKey(row.party),row.party);
    const names = [...knownNames.values()].sort((a,b)=>a.localeCompare(b,'ru'));
    const years = [...new Set([defaultYear(),...Array.from({length:31},(_,i)=>String(i+2020)),...entries.map(row=>row.date.slice(0,4))])].sort().reverse();
    const selectOptions = values => values.map(value=>`<option>${esc(value)}</option>`).join('');
    container.innerHTML = `<div class="form-grid" data-view-filters>
      <label>Контрагент<select class="select" data-trade-party><option value="">Все контрагенты</option>${selectOptions(names)}</select></label>
      <label>Год<select class="select" data-trade-year><option value="">Вся история</option>${selectOptions(years)}</select></label>
      ${writable ? '<button type="button" class="btn btn-primary" data-trade-add>Добавить операцию</button>' : ''}
      </div><div data-trade-summary></div>
      <div class="row-actions" role="group" aria-label="Операции журнала" style="margin:14px 0">
        ${[...historyKinds].map(([kind,label])=>`<button type="button" class="btn" data-trade-kind="${kind}">${label}</button>`).join('')}
      </div><div data-trade-history></div>`;
    const party = container.querySelector('[data-trade-party]');
    const year = container.querySelector('[data-trade-year]');
    const filters = window.loadViewFilter('internalTrade',{party:'',year:defaultYear()});
    party.value = names.includes(filters.party) ? filters.party : '';
    year.value = years.includes(filters.year) ? filters.year : '';
    let historyKind = historyKinds.has(filters.kind) ? filters.kind : '';
    const refresh = () => {
      window.saveViewFilter('internalTrade',{party:party.value,year:year.value,kind:historyKind});
      draw();
    };
    party.onchange = year.onchange = refresh;
    const kindButtons = container.querySelectorAll('[data-trade-kind]');
    for (const button of kindButtons) button.onclick = () => {
      historyKind = button.dataset.tradeKind;
      refresh();
    };
    if (writable) container.querySelector('[data-trade-add]').onclick = () => edit();
    draw();

    function draw() {
      const groups = new Map();
      const history = [];
      for (const [index,row] of entries.entries()) {
        if (party.value && nameKey(row.party) !== nameKey(party.value)) continue;
        const rowYear = row.date.slice(0,4);
        if (year.value && rowYear > year.value) continue;
        const canonical = knownNames.get(nameKey(row.party)) || row.party;
        const totals = groups.get(canonical) || {opening:0,sales:0,paid:0};
        groups.set(canonical,totals);
        if ((year.value && rowYear < year.value) || row.kind === 'opening') {
          totals.opening += row.kind === 'payment' ? -row.amt : row.amt;
        } else if (row.kind === 'sale') totals.sales += row.amt;
        else totals.paid += row.amt;
        if ((!year.value || rowYear === year.value) && (!historyKind || row.kind === historyKind)) {
          history.push({row,index});
        }
      }
      container.querySelector('[data-trade-summary]').innerHTML = groups.size ? `<div style="overflow-x:auto;margin:12px 0"><table>
        <thead><tr><th>Контрагент</th><th class="num">Входящий остаток</th><th class="num">Долг</th>
          <th class="num">Оплачено</th><th class="num">Остаток</th><th>Статус</th></tr></thead>
        <tbody>${[...groups].sort(([a],[b])=>a.localeCompare(b,'ru')).map(([name,t]) => {
          const due = t.opening + t.sales;
          const balance = Math.round((due - t.paid)*100)/100;
          const status = balance<0 ? 'Переплата' : balance===0 ? 'Закрыто' : t.paid>0 ? 'Частично оплачено' : 'К оплате';
          const color = balance<0 ? 'blue' : balance===0 ? 'green' : 'amber';
          return `<tr><td>${esc(name)}</td><td class="num">${rub(t.opening)}</td><td class="num">${rub(due)}</td>
            <td class="num">${rub(t.paid)}</td><td class="num bold">${rub(balance)}</td>
            <td><span class="badge badge-${color}">${status}</span></td></tr>`;
        }).join('')}</tbody></table></div>` : '<p>Нет остатков за выбранный период.</p>';
      for (const button of kindButtons) {
        const selected = button.dataset.tradeKind === historyKind;
        button.classList.toggle('btn-primary',selected);
        button.setAttribute('aria-pressed',String(selected));
      }
      history.sort((a,b)=>b.row.date.localeCompare(a.row.date) || a.index-b.index);
      const historyBox = container.querySelector('[data-trade-history]');
      const periods = new Map();
      for (const entry of history) {
        const month = entry.row.date.slice(0,7);
        if (!periods.has(month)) periods.set(month,[]);
        periods.get(month).push(entry);
      }
      const byYear = new Map();
      for (const [month, rows] of periods) {
        const year = month.slice(0,4);
        if (!byYear.has(year)) byYear.set(year,[]);
        byYear.get(year).push(`<details class="journal-details"><summary>${esc(month)} · ${rows.length} операций</summary>
        <div style="overflow-x:auto"><table><thead><tr><th>Дата</th><th>Контрагент</th><th>Операция</th>
        <th class="num">Сумма</th><th>Комментарий</th>${writable ? '<th>Действия</th>' : ''}</tr></thead>
        <tbody>${rows.map(({row,index})=>`<tr><td>${esc(row.date)}</td><td>${esc(row.party)}</td>
          <td>${esc(kinds.get(row.kind))}</td><td class="num">${rub(row.amt)}</td><td>${esc(row.note || '')}</td>
          ${writable ? `<td><button type="button" class="btn" data-trade-edit="${index}">Редактировать</button>
          <button type="button" class="btn btn-danger" data-trade-remove="${index}">Удалить</button></td>` : ''}</tr>`).join('')}
        </tbody></table></div></details>`);
      }
      historyBox.innerHTML = [...byYear].map(([year,months])=>`<details class="journal-details"><summary>${esc(year)}</summary>${months.join('')}</details>`).join('') ||
        '<p>По выбранным фильтрам операций нет.</p>';
      historyBox.onclick = event => {
        const editable = event.target.closest('[data-trade-edit]');
        const removable = event.target.closest('[data-trade-remove]');
        if (window.__skosReadOnly || window.ensureStore()!==store || (!editable && !removable)) return;
        const row = entries[Number(editable?.dataset.tradeEdit ?? removable.dataset.tradeRemove)];
        if (editable && row) edit(row);
        else if (row && store.internalTrade?.includes(row) && confirm('Удалить запись внутреннего журнала?')) {
          store.internalTrade = store.internalTrade.filter(item=>item!==row);
          window.save(true);
          window.renderTradeTab();
        }
      };
    }

    function edit(row) {
      if (window.__skosReadOnly) return;
      if (!row && !names.length) return alert('Добавьте контрагента или юрлицо в «Справочниках».');
      window.editJournalRecord(row ? 'Редактировать внутреннюю операцию' : 'Добавить внутреннюю операцию', [
        ['party','Контрагент',row?.party || party.value || '',names],
        ['date','Дата',row?.date || window.today(),'date'],
        ['kind','Операция',kinds.get(row?.kind || historyKind || 'sale'),[...kinds.values()]],
        ['amt','Сумма, ₽',row?.amt ?? '', 'number'],
        ['note','Комментарий',row?.note || '', 'optional']
      ], values => {
        if (window.ensureStore() !== store || (row && !store.internalTrade?.includes(row))) return 'Данные обновились. Откройте форму снова.';
        const kind = [...kinds].find(([,label])=>label===values.kind)?.[0];
        if (!kind || !values.date || !Number.isFinite(values.amt) || values.amt === 0 || (kind !== 'opening' && values.amt < 0)) {
          return 'Введите сумму. Для входящей переплаты используйте отрицательную сумму.';
        }
        const existing = names.find(name=>name.toLocaleLowerCase('ru')===values.party.toLocaleLowerCase('ru'));
        const next = {...values,kind,party:existing || values.party};
        if (row) Object.assign(row,next);
        else (store.internalTrade ||= []).unshift({id:crypto.randomUUID(),...next});
        window.save(true);
        window.renderTradeTab();
      });
    }
  }
})();
