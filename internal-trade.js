(() => {
  'use strict';
  const esc = window.esc;
  const format = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
  const rub = cents => format.format(cents/100);
  const kinds = new Map([
    ['sale','Продажа (отгрузка товара)'],
    ['payment','Оплата по договору'],
    ['opening','Входящий остаток долга']
  ]);
  const historyKinds = new Map([['','Все операции'],['sale','Продажи'],['payment','Оплаты'],['opening','Входящие остатки']]);
  const nameKey = value => String(value ?? '').toLocaleLowerCase('ru').replace(/[«»"\s]+/g,'');
  const currentYear = () => window.today().slice(0,4);
  const organizations = date => [...new Map(window.directoryRows('orgs',date).filter(row=>!row.arch)
    .map(row=>[nameKey(row.name),row])).values()].sort((a,b)=>a.dirLabel.localeCompare(b.dirLabel,'ru'));

  function direction(group,labels) {
    const balance=group.opening+group.sales-group.paid;
    if (!group.seller || !group.buyer) return 'Уточните стороны у старой записи';
    if (!balance) return 'Расчёты закрыты';
    const [debtor,creditor]=balance>0 ? [labels.buyer,labels.seller] : [labels.seller,labels.buyer];
    return (balance<0 ? 'Переплата · ' : '') + debtor+' должен стороне «'+creditor+'» · '+rub(Math.abs(balance));
  }

  window.renderTradeTab = () => {
    const container=document.querySelector('#tab-trade [data-internal-trade]');
    if (!container) return;
    const store=window.ensureStore(), writable=!window.__skosReadOnly;
    const entries=Array.isArray(store.internalTrade) ? store.internalTrade.filter(Boolean) : [];
    const saved=window.loadViewFilter('internalTrade',{year:currentYear()}) || {};
    const opened=new Set([...container.querySelectorAll('details[open][data-trade-period]')].map(row=>row.dataset.tradePeriod));
    const dates=entries.map(row=>window.ddsDateKey(row.date));
    const years=[...new Set([currentYear(),...Array.from({length:31},(_,i)=>String(i+2020)),
      ...dates.map(date=>date.slice(0,4)).filter(Boolean)])].sort().reverse();
    const allNames=new Map(organizations().map(row=>[nameKey(row.name),row.dirLabel]));
    for (const row of entries) for (const field of ['seller','buyer','party']) if (row[field] && !allNames.has(nameKey(row[field]))) {
      allNames.set(nameKey(row[field]),row[field]);
    }
    const monthlyLabels=new Map();
    const label=(name,date) => {
      if (!name) return 'Сторона не указана';
      const month=window.directoryMonth(date);
      if (!monthlyLabels.has(month)) monthlyLabels.set(month,new Map(window.directoryRows('orgs',month)
        .map(row=>[nameKey(row.name),row.dirLabel])));
      return monthlyLabels.get(month).get(nameKey(name)) || name;
    };
    const option=(value,text=value) => `<option value="${esc(value)}">${esc(text)}</option>`;
    container.innerHTML=`<div class="form-grid" data-view-filters>
      <label>Организация<select class="select" data-trade-party>${option('','Все организации')}
        ${[...allNames].sort((a,b)=>a[1].localeCompare(b[1],'ru')).map(([id,name])=>option(id,name)).join('')}</select></label>
      <label>Год<select class="select" data-trade-year>${option('','Вся история')}${years.map(y=>option(y)).join('')}</select></label>
      ${writable ? '<button type="button" class="btn btn-primary" data-trade-add>Добавить операцию</button>' : ''}
      </div><dl class="trade-totals" data-trade-totals aria-label="Итоги внутренних договоров"></dl><div data-trade-summary></div>
      <div class="row-actions" role="group" aria-label="Операции журнала" style="margin:14px 0">
      ${[...historyKinds].map(([value,text])=>`<button type="button" class="btn" data-trade-kind="${value}">${text}</button>`).join('')}
      </div><div data-trade-history></div>`;
    const party=container.querySelector('[data-trade-party]'), year=container.querySelector('[data-trade-year]');
    const history=container.querySelector('[data-trade-history]');
    party.value=allNames.has(nameKey(saved.party)) ? nameKey(saved.party) : '';
    year.value=saved.year==='' || years.includes(saved.year) ? saved.year : currentYear();
    let kind=historyKinds.has(saved.kind) ? saved.kind : '';
    const remember=()=>window.saveViewFilter('internalTrade',{party:party.value,year:year.value,kind});
    const captureOpen=()=>{
      for (const row of history.querySelectorAll('[data-trade-period]')) {
        if (row.open) opened.add(row.dataset.tradePeriod);
        else opened.delete(row.dataset.tradePeriod);
      }
    };
    const refresh=()=>{captureOpen();remember();draw();};
    party.onchange=year.onchange=refresh;
    container.onclick=event=>{
      const button=event.target.closest('button');
      if (!button || !container.contains(button)) return;
      if (button.hasAttribute('data-trade-kind')) {kind=button.dataset.tradeKind;refresh();return;}
      if (!writable || window.__skosReadOnly || window.ensureStore()!==store) return;
      if (button.hasAttribute('data-trade-add')) return edit();
      const row=entries[Number(button.dataset.tradeEdit ?? button.dataset.tradeRemove)];
      if (!row || !store.internalTrade?.includes(row)) return;
      if (button.hasAttribute('data-trade-edit')) return edit(row);
      if (button.hasAttribute('data-trade-remove') && confirm('Удалить запись внутреннего журнала?')) {
        store.internalTrade=store.internalTrade.filter(item=>item!==row);
        window.save(true);
        window.renderTradeTab();
      }
    };
    draw();

    function draw() {
      const byPair=new Map(), byYear=new Map();
      for (const [index,row] of entries.entries()) {
        const date=dates[index], rowYear=date.slice(0,4);
        const seller=row.seller, buyer=row.buyer, legacy=!(seller && buyer);
        if (party.value && !(legacy ? [row.party,seller,buyer] : [seller,buyer]).some(name=>nameKey(name)===party.value)) continue;
        if (!kinds.has(row.kind) || year.value && rowYear>year.value) continue;
        const pair=legacy ? JSON.stringify(['legacy',nameKey(row.party || seller || buyer)]) :
          JSON.stringify([nameKey(seller),nameKey(buyer)]);
        const totals=byPair.get(pair) || {seller,buyer,party:row.party,opening:0,sales:0,paid:0};
        const amount=window.reportCents(window.num(row.amt));
        if (row.kind==='opening' || year.value && rowYear && rowYear<year.value) totals.opening+=row.kind==='payment' ? -amount : amount;
        else if (row.kind==='sale') totals.sales+=amount;
        else totals.paid+=amount;
        byPair.set(pair,totals);
        if (year.value && rowYear && rowYear!==year.value || kind && row.kind!==kind) continue;
        const yearKey=rowYear || 'Без даты', month=date.slice(0,7) || yearKey;
        if (!byYear.has(yearKey)) byYear.set(yearKey,new Map());
        const months=byYear.get(yearKey);
        if (!months.has(month)) months.set(month,[]);
        months.get(month).push({row,index,date,amount});
      }
      const totals=[...byPair.values()].reduce((sum,t)=>({
        sales:sum.sales+t.sales,paid:sum.paid+t.paid,balance:sum.balance+t.opening+t.sales-t.paid
      }),{sales:0,paid:0,balance:0});
      container.querySelector('[data-trade-totals]').innerHTML=[
        ['Всего начислено по договорам',totals.sales],['Всего оплачено',totals.paid],['Текущий остаток долга / переплаты',totals.balance]
      ].map(([text,value])=>`<div><dt>${text}</dt><dd>${rub(value)}</dd></div>`).join('');
      const at=year.value ? year.value+'-12' : undefined;
      const pairRows=[...byPair.values()].sort((a,b)=>(a.seller || a.party || '').localeCompare(b.seller || b.party || '','ru'));
      container.querySelector('[data-trade-summary]').innerHTML=pairRows.length ? `<div style="overflow-x:auto;margin:12px 0">
        <table class="trade-summary-table"><thead><tr><th>Продавец</th><th>Покупатель</th><th class="num">Входящий остаток</th>
        <th class="num">Начислено</th><th class="num">Оплачено</th><th class="num">Остаток</th><th>Статус / Кто кому должен</th></tr></thead>
        <tbody>${pairRows.map(t=>{
          const labels={seller:label(t.seller,at),buyer:label(t.buyer,at)};
          const balance=t.opening+t.sales-t.paid;
          return `<tr><td>${esc(t.seller ? labels.seller : t.party ? 'Контрагент · '+label(t.party,at) : labels.seller)}</td>
            <td>${esc(labels.buyer)}</td><td class="num">${rub(t.opening)}</td><td class="num">${rub(t.sales)}</td>
            <td class="num">${rub(t.paid)}</td><td class="num bold">${rub(balance)}</td><td>${esc(direction(t,labels))}</td></tr>`;
        }).join('')}</tbody></table></div>` : '<p>Нет остатков за выбранный период.</p>';
      for (const button of container.querySelectorAll('[data-trade-kind]')) {
        const selected=button.dataset.tradeKind===kind;
        button.classList.toggle('btn-primary',selected);
        button.setAttribute('aria-pressed',String(selected));
      }
      const details=(key,label,text)=>`<details class="journal-details" data-trade-period="${esc(key)}"${opened.has(key)?' open':''}>
        <summary>${esc(label)}</summary>${text}</details>`;
      const descending=([a],[b])=>b.localeCompare(a,'ru',{numeric:true});
      history.innerHTML=[...byYear].sort(descending).map(([rowYear,months])=>details('y:'+rowYear,rowYear,
        [...months].sort(descending).map(([month,rows])=>details('m:'+month,month+' · '+rows.length+' оп.',`
          <div class="bank-review-table"><table><thead><tr><th>Дата</th><th>Продавец → Покупатель</th><th>Операция</th>
          <th class="num">Сумма</th><th>Описание</th>${writable ? '<th>Действия</th>' : ''}</tr></thead><tbody>
          ${rows.sort((a,b)=>b.date.localeCompare(a.date) || a.index-b.index).map(({row,index,date,amount})=>`<tr>
            <td>${esc(date || '—')}</td><td>${esc(row.seller && row.buyer ? label(row.seller,date)+' → '+label(row.buyer,date) :
              (row.party ? 'Контрагент · '+label(row.party,date) : 'Старая запись')+' · стороны требуют уточнения')}</td>
            <td>${esc(kinds.get(row.kind))}</td><td class="num">${rub(amount)}</td><td>${esc(row.note || '—')}</td>
            ${writable ? '<td><button type="button" class="btn" data-trade-edit="'+index+'">Редактировать</button> '+
            '<button type="button" class="btn btn-danger" data-trade-remove="'+index+'">Удалить</button></td>' : ''}</tr>`).join('')}
          </tbody></table></div>`)).join(''))).join('') || '<p>По выбранным фильтрам операций нет.</p>';
    }

    function edit(row) {
      const options=date=>organizations(date).map(item=>[item.name,item.dirLabel]);
      window.editJournalRecord(row ? 'Редактировать внутреннюю операцию' : 'Добавить внутреннюю операцию',[
        ['date','Дата',window.ddsDateKey(row?.date) || window.today(),'date'],
        ['seller','Продавец (кто отгрузил / кому должны)',row?.seller || '',options],
        ['buyer','Покупатель (кто принял товар / кто платит)',row?.buyer || '',options],
        ['kind','Тип операции',row?.kind || kind || 'sale',()=>[...kinds]],
        ['amt','Сумма (₽)',row?.amt ?? '','number'],
        ['note','Описание',row?.note || '','optional']
      ],values=>{
        if (window.ensureStore()!==store || (row && !store.internalTrade?.includes(row))) return 'Данные обновились. Откройте форму снова.';
        const {seller,buyer,kind:operation,date,amt}=values;
        const active=organizations(date);
        const permitted=(name,field)=>active.some(item=>item.name===name) || row?.[field]===name && window.ddsDateKey(row.date)===date;
        if (!permitted(seller,'seller') || !permitted(buyer,'buyer') || nameKey(seller)===nameKey(buyer)) return 'Выберите две разные организации.';
        const cents=window.reportCents(amt);
        if (!date || !kinds.has(operation) || !Number.isSafeInteger(cents) || !cents || operation!=='opening' && cents<0)
          return 'Укажите дату и сумму. Для входящей переплаты можно указать сумму со знаком минус.';
        const next={...values,amt:cents/100};
        if (row) Object.assign(row,next);
        else (store.internalTrade ||= []).unshift({id:crypto.randomUUID(),...next});
        if (!party.value || [seller,buyer].some(name=>nameKey(name)===party.value)) {
          if (year.value) year.value=date.slice(0,4);
          if (kind) kind=operation;
        }
        remember();
        window.save(true);
        window.renderTradeTab();
        const article=document.querySelector(`#tab-trade [data-trade-period="y:${date.slice(0,4)}"]`);
        if (article) {
          article.open=true;
          const month=article.querySelector(`[data-trade-period="m:${date.slice(0,7)}"]`);
          if (month) month.open=true;
        }
      });
    }
  };
})();
