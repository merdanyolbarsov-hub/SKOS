(() => {
  'use strict';
  const esc = window.esc;
  const format = new Intl.NumberFormat('ru-RU', {style:'currency',currency:'RUB'});
  const rub = amount => format.format(amount);
  const kinds = new Map([['opening','Входящий остаток'],['sale','Продажа'],['payment','Оплата']]);
  const baseSup = window.renderSupTab;
  const defaultYear = () => window.today().slice(0,4);
  let open = false;

  window.renderSupTab = function () {
    baseSup.apply(this, arguments);
    const box = document.getElementById('p4-sup-box');
    if (!box) return;
    const card = document.createElement('details');
    card.className = 'card';
    card.open = open;
    card.innerHTML = `<summary style="cursor:pointer;font-weight:700">Купля-продажа между юрлицами</summary>
      <p style="margin:10px 0">Внутренний журнал сверки. Движение денег и расходы отражаются в своих разделах.</p>
      <div data-internal-trade></div>`;
    box.querySelector('#contractor-reconciliation')?.after(card);
    card.ontoggle = () => {open = card.open; if (open) renderTrade(card);};
    if (open) renderTrade(card);
  };

  function renderTrade(card) {
    const container = card.querySelector('[data-internal-trade]');
    const store = window.ensureStore();
    const entries = store.internalTrade || [];
    const writable = !window.__skosReadOnly;
    const names = [...new Set([...(window.db.orgs || []).map(row=>row.name),...entries.map(row=>row.party)])]
      .filter(Boolean).sort((a,b)=>a.localeCompare(b,'ru'));
    const years = [...new Set([defaultYear(),...entries.map(row=>row.date.slice(0,4))])].sort().reverse();
    const selectOptions = values => values.map(value=>`<option>${esc(value)}</option>`).join('');
    container.innerHTML = `<div class="form-grid" data-view-filters>
      <label>Контрагент<select class="select" data-trade-party><option value="">Все юрлица</option>${selectOptions(names)}</select></label>
      <label>Год<select class="select" data-trade-year><option value="">Вся история</option>${selectOptions(years)}</select></label>
      ${writable ? '<button type="button" class="btn btn-primary" data-trade-add>Добавить операцию</button>' : ''}
      </div><div data-trade-summary></div><div data-trade-history></div>`;
    const party = container.querySelector('[data-trade-party]');
    const year = container.querySelector('[data-trade-year]');
    const filters = window.loadViewFilter('internalTrade',{party:'',year:defaultYear()});
    party.value = names.includes(filters.party) ? filters.party : '';
    year.value = years.includes(filters.year) ? filters.year : '';
    party.onchange = year.onchange = () => {
      window.saveViewFilter('internalTrade',{party:party.value,year:year.value});
      draw();
    };
    if (writable) container.querySelector('[data-trade-add]').onclick = () => edit();
    draw();

    function draw() {
      const groups = new Map();
      const history = [];
      for (const [index,row] of entries.entries()) {
        if (party.value && row.party !== party.value) continue;
        const rowYear = row.date.slice(0,4);
        if (year.value && rowYear > year.value) continue;
        const totals = groups.get(row.party) || {opening:0,sales:0,paid:0};
        groups.set(row.party,totals);
        if ((year.value && rowYear < year.value) || row.kind === 'opening') {
          totals.opening += row.kind === 'payment' ? -row.amt : row.amt;
        } else if (row.kind === 'sale') totals.sales += row.amt;
        else totals.paid += row.amt;
        if (!year.value || rowYear === year.value) history.push({row,index});
      }
      container.querySelector('[data-trade-summary]').innerHTML = groups.size ? `<div style="overflow-x:auto;margin:12px 0"><table>
        <thead><tr><th>Контрагент</th><th class="num">На начало</th><th class="num">Продажи</th><th class="num">Оплачено</th><th class="num">Остаток</th></tr></thead>
        <tbody>${[...groups].sort(([a],[b])=>a.localeCompare(b,'ru')).map(([name,t]) => {
          const balance = Math.round((t.opening + t.sales - t.paid)*100)/100;
          const status = balance>0 ? 'Долг контрагента' : balance<0 ? 'Переплата' : 'Закрыто';
          return `<tr><td>${esc(name)}</td><td class="num">${rub(t.opening)}</td><td class="num">${rub(t.sales)}</td>
            <td class="num">${rub(t.paid)}</td><td class="num bold">${rub(balance)} · ${status}</td></tr>`;
        }).join('')}</tbody></table></div>` : '';
      history.sort((a,b)=>b.row.date.localeCompare(a.row.date) || a.index-b.index);
      const historyBox = container.querySelector('[data-trade-history]');
      historyBox.innerHTML = history.length ? `<details open><summary>Операции · ${history.length}</summary>
        <div style="overflow-x:auto"><table><thead><tr><th>Дата</th><th>Контрагент</th><th>Операция</th>
        <th class="num">Сумма</th><th>Комментарий</th>${writable ? '<th>Действия</th>' : ''}</tr></thead>
        <tbody>${history.map(({row,index})=>`<tr><td>${esc(row.date)}</td><td>${esc(row.party)}</td>
          <td>${esc(kinds.get(row.kind))}</td><td class="num">${rub(row.amt)}</td><td>${esc(row.note || '')}</td>
          ${writable ? `<td><button type="button" class="btn" data-trade-edit="${index}">Редактировать</button>
          <button type="button" class="btn btn-danger" data-trade-remove="${index}">Удалить</button></td>` : ''}</tr>`).join('')}
        </tbody></table></div></details>` : '<p>Операций за выбранный год нет.</p>';
      historyBox.onclick = event => {
        const editable = event.target.closest('[data-trade-edit]');
        const removable = event.target.closest('[data-trade-remove]');
        if (window.__skosReadOnly || window.ensureStore()!==store || (!editable && !removable)) return;
        const row = entries[Number(editable?.dataset.tradeEdit ?? removable.dataset.tradeRemove)];
        if (editable && row) edit(row);
        else if (row && store.internalTrade?.includes(row) && confirm('Удалить запись внутреннего журнала?')) {
          store.internalTrade = store.internalTrade.filter(item=>item!==row);
          window.save(true);
          renderTrade(card);
        }
      };
    }

    function edit(row) {
      if (window.__skosReadOnly) return;
      if (!names.length) return alert('Добавьте юрлицо в справочнике.');
      window.editJournalRecord(row ? 'Редактировать внутреннюю операцию' : 'Добавить внутреннюю операцию', [
        ['party','Контрагент',row?.party || party.value || names[0],names],
        ['date','Дата',row?.date || window.today(),'date'],
        ['kind','Операция',kinds.get(row?.kind || 'sale'),[...kinds.values()]],
        ['amt','Сумма, ₽',row?.amt ?? '', 'number'],
        ['note','Комментарий',row?.note || '', 'optional']
      ], values => {
        if (window.ensureStore() !== store || (row && !store.internalTrade?.includes(row))) return 'Данные обновились. Откройте форму снова.';
        const kind = [...kinds].find(([,label])=>label===values.kind)?.[0];
        if (!kind || !values.date || !Number.isFinite(values.amt) || values.amt === 0 || (kind !== 'opening' && values.amt < 0)) {
          return 'Введите сумму. Для входящей переплаты используйте отрицательную сумму.';
        }
        const next = {...values,kind};
        if (row) Object.assign(row,next);
        else (store.internalTrade ||= []).unshift({id:crypto.randomUUID(),...next});
        window.save(true);
        renderTrade(card);
      });
    }
  }
})();
