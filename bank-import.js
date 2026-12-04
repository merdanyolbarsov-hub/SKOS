(() => {
  'use strict';
  const esc = window.esc, num = window.num;
  const text = value => String(value || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  const date = window.ddsDateKey;
  const cents = value => Math.round(num(value) * 100);
  function statementCents(value) {
    const raw = String(value ?? '').trim().replace(/\s/g,'').replace(/(?:₽|\$|руб\.?|RUB|USD)$/i,'').replace(/^−/,'-');
    if (!raw || /^[-–—]$/.test(raw)) return 0;
    if (!/^[+-]?(?:\d+(?:[.,]\d{1,2})?|[.,]\d{1,2})$/.test(raw)) return NaN;
    const amount = Math.round(Number(raw.replace(',','.')) * 100);
    return Number.isSafeInteger(amount) ? amount : NaN;
  }
  const amountKey = row => JSON.stringify([date(row.date),cents(row.amt)]);
  const incoming = 'Поступление — Перевод между счетами';
  const outgoing = 'Выбытие — Перевод между счетами';
  const oldDescription = row => row.bankDescription ?? (row.counterparty ? row.counterparty + ' — ' + (row.note || '') : row.note || '');
  const doc = row => row.bankOperationId || row.documentNumber || '';
  const fingerprintOf = row => JSON.stringify([amountKey(row),doc(row),text(row.bankDescription)]);
  const isBankRow = row => row.source === 'bank-csv' || Boolean(row.batchId && !row.transferId && !String(row.id).endsWith('_c'));
  const formats = new Map();
  const money = (amount, currency) => {
    if (!formats.has(currency)) formats.set(currency, new Intl.NumberFormat('ru-RU',{style:'currency',currency}));
    return formats.get(currency).format(amount);
  };

  function parseRows(source, delimiter) {
    const rows = [];
    let row = [], cell = '', quoted = false;
    const endCell = () => { row.push(cell.replace(/[\r\n]+/g,' ').trim()); cell = ''; };
    for (let i = 0; i < source.length; i++) {
      const char = source[i];
      if (char === '"') {
        if (quoted && source[i + 1] === '"') { cell += '"'; i++; }
        else quoted = !quoted;
      } else if (!quoted && char === delimiter) endCell();
      else if (!quoted && (char === '\n' || char === '\r')) {
        if (char === '\r' && source[i + 1] === '\n') i++;
        endCell();
        rows.push(row);
        row = [];
      } else cell += char;
    }
    if (quoted) throw new Error('В файле осталась незакрытая кавычка.');
    if (row.length || cell) { endCell(); rows.push(row); }
    return rows;
  }

  function parseBankStatement(source, wallet, fileName) {
    const hasHeader = row => row.some(h => /^(дата|дата операции|date_oper|дата проводки|дата проведения|дата документа)$/.test(text(h))) &&
      row.some(h => /дебет|списан|sum_rur|сумма|кредит|зачислен/.test(text(h)));
    const headerLine = source.split(/\r?\n/).find(line => /дата|date_oper/i.test(line) &&
      /дебет|списан|sum_rur|сумма|кредит|зачислен/i.test(line));
    if (!headerLine) throw new Error('Не найдена строка с датой и суммой операции.');
    const delimiter = [';',',','\t'].sort((a,b) => headerLine.split(b).length - headerLine.split(a).length)[0];
    const rows = parseRows(source.replace(/^\uFEFF/,''), delimiter);
    const headerIndex = rows.findIndex(hasHeader);
    if (headerIndex < 0) throw new Error('Не удалось распознать столбцы банковской выписки.');
    const header = rows[headerIndex].map(text);
    const find = pattern => header.findIndex(h => pattern.test(h));
    const iDate = [find(/^(дата операции|date_oper|дата проводки|дата проведения)$/),find(/^дата$/),find(/^дата документа$/)].find(i => i >= 0);
    const moneyColumn = pattern => header.findIndex(h=>pattern.test(h) && !/остаток|оборот/.test(h));
    const iOut = moneyColumn(/^(дебет|списан|расход)/);
    const iIn = moneyColumn(/^(кредит|зачислен|приход|поступлен)/);
    const iSum = find(/^(sum_rur|сумма|сумма операции)$/);
    const iDirection = header.indexOf('d_c');
    const iParty = find(/^(контрагент|наименование контрагента|плательщик\/получатель)$/);
    const iNote = find(/назначен|^text70$/);
    const iOperation = find(/^(id операции|идентификатор операции|operation_id|transaction_id)$/);
    const iDoc = find(/^(номер документа|№ документа|номер операции|номер платежа|номер платежного поручения|doc_no|document_number)$/);
    const iAccount = find(/^(сч[её]т|расч[её]тный сч[её]т|номер сч[её]та|account_number)$/);
    const iInn = find(/^инн контрагента$/);
    const iCurrency = find(/^(валюта|валюта операции|код валюты|код валюты операции|currency|currency_code)$/);
    const records = [], accountNumbers = new Set();
    for (const [index,values] of rows.entries()) {
      if (index <= headerIndex || !values.some(Boolean) || /^(итого|входящий остаток|исходящий остаток|начальный остаток|конечный остаток)/i.test(values.find(Boolean))) continue;
      const day = date(values[iDate] || '');
      if (!day || Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0,10) !== day) {
        if (!values[iDoc] && !values[iSum] && !values[iOut] && !values[iIn]) continue;
        throw new Error('Проверьте дату в записи ' + (index - headerIndex) + '.');
      }
      const rawCurrency = values[iCurrency]?.trim().toUpperCase();
      const currency = ({643:'RUB',810:'RUB',RUR:'RUB','РУБ':'RUB',840:'USD'})[rawCurrency] || rawCurrency;
      if (currency && currency !== wallet.cur) throw new Error('Валюта выписки ' + currency + ', валюта счёта ' + wallet.cur + '.');
      const credit = Math.abs(statementCents(values[iIn])), debit = Math.abs(statementCents(values[iOut]));
      const amount = iDirection >= 0 && iSum >= 0
        ? ({D:-1,C:1})[String(values[iDirection]).toUpperCase()] * Math.abs(statementCents(values[iSum]))
        : iIn >= 0 || iOut >= 0 ? credit - debit : statementCents(values[iSum]);
      if (!Number.isSafeInteger(amount) || !amount || (credit && debit)) throw new Error('Проверьте сумму в записи ' + (index - headerIndex) + '.');
      const ownAccount = String(values[iAccount] || '').replace(/\s/g,'');
      if (/^\d{20}$/.test(ownAccount)) accountNumbers.add(ownAccount);
      const party = values[iParty] || '', note = values[iNote] || '';
      const operation = values[iOperation] || '', document = values[iDoc] || '';
      const record = {date:day,wal:wallet.id,amt:amount/100,counterparty:party,note,
        bankDescription:party ? party + ' — ' + note : note};
      if (operation) record.bankOperationId = operation;
      if (document) record.documentNumber = document;
      if (values[iInn]) record.counterpartyInn = values[iInn];
      records.push(record);
    }
    if (!records.length) throw new Error('В выписке нет операций.');
    if (accountNumbers.size > 1) throw new Error('В файле несколько банковских счетов. Загрузите выписку отдельно по каждому счёту.');
    const period = fileName.match(/\((\d{2}\.\d{2}\.\d{4})\s*[-–—]\s*(\d{2}\.\d{2}\.\d{4})\)/);
    const range = period && [date(period[1]),date(period[2])];
    const validRange = range && range.every(day=>Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10)===day) &&
      records.every(row=>row.date>=range[0] && row.date<=range[1]);
    return {records, account:[...accountNumbers][0] || '', range:validRange ? range : null};
  }

  function compare(records, history) {
    const buckets = new Map(), used = new Set(), seen = new Set();
    for (const entry of history) {
      const key = amountKey(entry);
      if (!buckets.has(key)) buckets.set(key,[]);
      buckets.get(key).push(entry);
    }
    const result = records.map(row => {
      const key = amountKey(row), number = doc(row);
      const fingerprint = fingerprintOf(row);
      if (number && seen.has(fingerprint)) return {row,repeated:true};
      if (number) seen.add(fingerprint);
      const exact = (buckets.get(key) || []).find(item => !used.has(item) && (
        (doc(item) && number && doc(item) === number) || (
          (isBankRow(item) || item.bankVerified) && !doc(item) && row.bankDescription && text(oldDescription(item)) === text(row.bankDescription)
        )
      ));
      if (exact) used.add(exact);
      return {row,exact,key};
    });
    for (const item of result) {
      if (item.repeated) continue;
      item.ambiguous = (buckets.get(item.key) || []).find(entry => !used.has(entry) && !doc(entry) &&
        !entry.bankSeparateFrom?.includes(fingerprintOf(item.row)) && (!item.exact || !isBankRow(entry)));
      if (item.ambiguous) used.add(item.ambiguous);
    }
    return result;
  }

  const matchPurpose = value => text(value).replace(/\d+(?:[.,:/-]\d+)*/g,'#').replace(/\s+/g,' ');

  function suggest(row, categories) {
    const party = text(row.counterparty), note = text(row.note);
    const match = window.db.erp?.bankCategoryRules?.find(rule => rule.wallet === row.wal && rule.party === party &&
      (rule.purpose === note || rule.purpose === matchPurpose(note)) && rule.sign === Math.sign(row.amt));
    if (match && categories.has(match.article)) return match.article;
    let category = '';
    if (row.amt > 0) {
      if (/вайлдберриз|wildberries|(?:^|[^а-я])рвб(?:[^а-я]|$)/.test(party)) category = 'Поступление от ВБ';
      else if (/интернет решения|ozon|озон/.test(party)) category = 'Поступление от Озон';
      else if (/яндекс (?:маркет|маркетплейс)/.test(party)) category = 'Поступление от ЯМ';
    } else {
      if (/банк|(?:^|[^а-я])точка(?:[^а-я]|$)/.test(party) && /комисси[яию]|лицензионн.*сервис точка|пакета услуг|расч[её]тно-кассов|банковское обслуживание/.test(note)) category = 'Комиссия РКО';
      else if (/уфнс|казначейств|федеральная налоговая/.test(party) && /единый налогов|(?:^|\W)енп(?:\W|$)/.test(note)) category = 'ЕНП';
    }
    return categories.has(category) ? category : '';
  }

  function review(statement, wallet) {
    const {records,account,range} = statement;
    const original = window.db.dds;
    const initial = JSON.stringify(original);
    const history = original.filter(row => row.wal === wallet.id);
    const org = window.db.orgs.find(row => row.id === wallet.id);
    const linked = org?.bankAccount || window.db.erp?.bankStatementAccounts?.[wallet.id];
    if (account && linked && account !== linked) throw new Error('Номер счёта в выписке отличается от ранее выбранного для этого банка.');
    const other = account && Object.entries(window.db.erp?.bankStatementAccounts || {}).find(([id,value]) => id !== wallet.id && value === account);
    if (other) throw new Error('Этот банковский счёт уже привязан к другому кошельку.');
    const inspected = compare(records, history);
    const definite = inspected.filter(item => item.repeated || (item.exact && !item.ambiguous));
    const uncertain = inspected.filter(item => item.ambiguous);
    const fresh = inspected.filter(item => !item.exact && !item.ambiguous && !item.repeated);
    const activeRows = [...uncertain,...fresh].sort((a,b) => a.row.date.localeCompare(b.row.date));
    const uniqueRows = inspected.filter(item=>!item.repeated).map(item=>item.row);
    const lockedRows = activeRows.filter(({row})=>window.ddsClosingLock(row.date)).length;
    const grossIn = uniqueRows.reduce((sum,row)=>sum+Math.max(0,cents(row.amt)),0) / 100;
    const grossOut = uniqueRows.reduce((sum,row)=>sum+Math.max(0,-cents(row.amt)),0) / 100;
    const firstDate = range ? range[0] : records.reduce((earliest,row)=>row.date < earliest ? row.date : earliest, records[0].date);
    const lastDate = range ? range[1] : records.reduce((last,row)=>row.date > last ? row.date : last,firstDate);
    const movements = history.filter(row=>date(row.date)>=firstDate && date(row.date)<=lastDate);
    const available = new Set(inspected.flatMap(row=>[row.exact,row.ambiguous]).filter(Boolean));
    const unmatched = movements.filter(row=>!available.has(row));
    const correction = window.ddsOpeningCorrections().get(wallet.id) || 0;
    const opening = cents(window.db.initBalances?.[wallet.id]) +
      history.filter(row=>date(row.date)<firstDate).reduce((sum,row)=>sum+cents(row.amt),0) +
      (firstDate >= '2027-01-01' ? cents(correction) : 0);
    const statementEnd = (opening + cents(grossIn) - cents(grossOut))/100;
    const recordedEnd = opening + movements.reduce((sum,row)=>sum+cents(row.amt),0);
    const dialog = document.createElement('dialog');
    dialog.className = 'card report-column-dialog bank-statement-review';
    dialog.innerHTML = `<form><h2>Проверка банковской выписки</h2>
      <p>${esc(wallet.name)}${account ? ' · счёт …' + esc(account.slice(-4)) : ''} · ${firstDate} — ${lastDate}</p>
      <p>${uniqueRows.length} операций · Поступило ${money(grossIn,wallet.cur)} · Списано ${money(grossOut,wallet.cur)}</p>
      ${uniqueRows.length < records.length ? `<p>Повторы внутри файла пропущены: ${records.length - uniqueRows.length}.</p>` : ''}
      ${lockedRows ? `<p>Строки закрытых месяцев пропущены: ${lockedRows}. Откройте соответствующий месяц, чтобы исправить эти записи.</p>` : ''}
      <p>Расчётный остаток по выписке при начальном остатке SKOS ${money(opening/100,wallet.cur)} — <strong>${money(statementEnd,wallet.cur)}</strong>.</p>
      <p><strong>${definite.length}</strong> уже учтено · <strong>${uncertain.length}</strong> требует сверки · <strong>${fresh.length}</strong> новых строк</p>
      ${account && !linked ? '<label class="bank-account-approval"><input type="checkbox" required> Подтверждаю, что выписка относится к выбранному счёту.</label>' : ''}
      <div class="row-actions">${uncertain.length ? '<button class="btn" type="button" data-use-history>Подставить старые записи для всех совпадений</button>' : ''}
        <button class="btn" type="button" data-bank-categories>Справочник статей ДДС</button></div>
      <div class="bank-review-table"><table><thead><tr><th>Дата / № документа</th><th>Контрагент и назначение</th><th>Сумма</th><th>Решение и статья</th></tr></thead><tbody></tbody></table></div>
      ${definite.length ? `<details><summary>Уже учтённые строки · ${definite.length}</summary><ul>${definite.map(({row})=>`<li>${esc(row.date)} · ${esc(doc(row) || 'без номера')} · ${money(row.amt,wallet.cur)} · ${esc(row.counterparty)}</li>`).join('')}</ul></details>` : ''}
      ${unmatched.length ? `<details><summary>В журнале за этот период, без совпадения в выписке · ${unmatched.length}</summary><ul>${unmatched.map(row=>
        `<li>${esc(date(row.date))} · ${esc(doc(row) || 'без номера')} · ${money(row.amt,wallet.cur)} · ${esc(row.cat || '')}</li>`).join('')}</ul></details>` : ''}
      <p data-bank-result aria-live="polite"></p><p role="alert"></p><div class="row-actions"><button class="btn btn-primary" type="submit">Сохранить проверенные операции</button><button class="btn" type="button" data-close>Закрыть</button></div></form>`;
    const body = dialog.querySelector('tbody');
    const controls = [], matchedCash = new Set();
    for (const item of activeRows) {
      const {row,ambiguous,exact} = item;
      const categories = new Set(window.directoryRows('ddsCats',row.date).filter(entry=>!entry.arch).map(entry=>entry.name));
      const cash = window.getCashWallets(row.date).find(entry => entry.id === 'c1' && entry.cur === 'RUB' && !entry.arch);
      const withdrawal = wallet.cur === 'RUB' && row.amt < 0 && /выдача наличных|снятие наличных|получение наличных.*банкомат/.test(text(row.note));
      const suggestion = suggest(row,categories);
      const hasCashEntry = withdrawal && cash && original.find(item => !matchedCash.has(item) && item.wal === cash.id && date(item.date) === row.date &&
        cents(item.amt) === -cents(row.amt) && item.cat === incoming &&
        (!exact || (item.bankParentId !== exact.id && item.id !== exact.id + '_c')));
      if (hasCashEntry) matchedCash.add(hasCashEntry);
      const line = body.insertRow();
      line.innerHTML = `<td>${esc(row.date)}<br>№ ${esc(doc(row) || '—')}</td><td><b>${esc(row.counterparty || 'Контрагент не указан')}</b><br>${esc(row.note)}
        ${ambiguous ? '<small>В журнале есть операция на эту дату и сумму · ' + esc(ambiguous.cat || 'без статьи') + (exact ? '. Есть и запись из выписки.' : '') + '</small>' : ''}
        </td><td class="num">${money(row.amt,wallet.cur)}</td><td>
        <label>Действие<select class="select" data-action required>
        ${ambiguous ? '<option value="">Сверить совпадение</option><option value="match">' + (exact ? 'Оставить старую, убрать повтор выписки' : 'Связать со старой записью') + '</option>' : ''}
        <option value="add">${exact ? 'Сохранить обе существующие' : 'Добавить операцию'}</option>
        ${withdrawal && cash && !exact && !hasCashEntry ? '<option value="cash">Подтвердить снятие → ' + esc(cash.name) + '</option>' : ''}
        ${withdrawal && cash && ambiguous && !hasCashEntry ? '<option value="match-cash">Связать со старой записью и оприходовать наличные</option>' : ''}
        <option value="skip">Отложить строку</option>
        </select></label>
        ${hasCashEntry ? '<small>Поступление с этой датой и суммой уже есть в главной кассе.</small>' : ''}
        <label data-category>Статья ДДС<select class="select" data-article><option value="">Выберите статью</option>${window.buildDdsCatOptions(suggestion,row.date)}</select></label>
        <label data-remember><input type="checkbox" ${row.counterparty && row.note ? '' : 'disabled'}> Запомнить статью для похожих платежей</label>
        </td>`;
      const action = line.querySelector('[data-action]'), article = line.querySelector('[data-article]');
      const remember = line.querySelector('[data-remember]');
      if (window.ddsClosingLock(row.date)) {
        action.value = 'skip';
        action.disabled = true;
      }
      let priorAction;
      const refresh = () => {
        const matching = action.value === 'match' || action.value === 'match-cash';
        const classify = action.value === 'add' && !exact;
        if (action.value !== priorAction) {
          const target = matching && ambiguous ? ambiguous.cat : suggestion;
          article.innerHTML = '<option value="">Выберите статью</option>' + window.buildDdsCatOptions(target,row.date,matching);
          priorAction = action.value;
        }
        line.querySelector('[data-category]').hidden = !classify && !matching;
        remember.hidden = !classify;
        article.required = classify;
        showBalance();
      };
      action.onchange = refresh;
      refresh();
      controls.push({...item,action,article,cash,remember:remember.querySelector('input')});
    }
    showBalance();
    function showBalance() {
      const projected = controls.reduce((sum,{action,row,exact}) => {
        if ((action.value === 'match' || action.value === 'match-cash') && exact) return sum-cents(exact.amt);
        if ((action.value === 'add' || action.value === 'cash') && !exact) return sum+cents(row.amt);
        return sum;
      }, recordedEnd);
      const gap = Math.round((projected/100-statementEnd)*100)/100;
      dialog.querySelector('[data-bank-result]').textContent = 'Прогноз остатка после выбранных действий ' + money(projected/100,wallet.cur) +
        (gap ? ' · Расхождение ' + money(gap,wallet.cur) : ' · Оборот сходится');
    }
    const bulk = dialog.querySelector('[data-use-history]');
    if (bulk) bulk.onclick = () => {
      for (const {ambiguous,action} of controls) if (ambiguous && !action.value) {
        action.value = 'match';
        action.onchange();
      }
    };
    dialog.querySelector('[data-bank-categories]').onclick = () => {
      const previous = new Set(document.querySelectorAll('dialog'));
      window.openQuickDirectory('ddsCats','Статьи ДДС');
      const nested = [...document.querySelectorAll('dialog')].find(element=>!previous.has(element));
      nested?.addEventListener('close',() => {
        for (const {article,row,action} of controls) {
          const saved = article.value;
          article.innerHTML = '<option value="">Выберите статью</option>' + window.buildDdsCatOptions(saved,row.date,action.value.startsWith('match'));
          if ([...article.options].some(option=>option.value === saved)) article.value = saved;
        }
      },{once:true});
    };
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    const message = dialog.querySelector('[role=alert]');
    dialog.querySelector('form').onsubmit = event => {
      event.preventDefault();
      if (window.__skosReadOnly || window.db.dds !== original || JSON.stringify(original) !== initial) {
        message.textContent = 'ДДС изменился. Закройте окно и загрузите выписку заново.';
        return;
      }
      const additions = [], patches = new Map(), removed = new Set(), rules = [];
      const matched = new Set();
      const augment = (existing,row) => ({
        bankDescription:row.bankDescription,
        ...(row.documentNumber ? {documentNumber:row.documentNumber} : {}),
        ...(row.bankOperationId ? {bankOperationId:row.bankOperationId} : {}),
        ...(row.counterpartyInn ? {counterpartyInn:row.counterpartyInn} : {}),
        counterparty:existing.counterparty || row.counterparty,
        note:existing.note || row.note,
        bankVerified:true
      });
      for (const {row,exact} of definite) {
        if (exact && doc(row) && !doc(exact) && !window.ddsClosingLock(row.date)) patches.set(exact,augment(exact,row));
      }
      const batch = 'b_' + crypto.randomUUID();
      const clear = [];
      function addCash(row,id,parent,cash) {
        additions.push({id:id+'_c',wal:cash.id,date:row.date,amt:-row.amt,cat:incoming,note:'Снятие со счёта ' + wallet.name,
          source:'bank-cash',batchId:batch,bankParentId:parent});
      }
      for (const [index,item] of controls.entries()) {
        const {row,action,article,cash,ambiguous,exact,remember} = item;
        if (action.value === 'skip') continue;
        const lock = window.ddsClosingLock(row.date);
        if (lock) { message.textContent = 'Запись относится к закрытому месяцу ' + lock + '.'; return; }
        const id = batch + '_' + index;
        if (ambiguous && (action.value === 'add' || action.value === 'cash')) {
          patches.set(ambiguous,{bankSeparateFrom:[...new Set([...(ambiguous.bankSeparateFrom || []),fingerprintOf(row)])]});
          if (exact) {
            if (doc(row) && !doc(exact)) patches.set(exact,augment(exact,row));
            continue;
          }
        }
        if (action.value === 'match' || action.value === 'match-cash') {
          if (ambiguous.documentNumber && row.documentNumber && ambiguous.documentNumber !== row.documentNumber) {
            message.textContent = 'У выбранной записи другой номер документа.'; return;
          }
          matched.add(ambiguous);
          const source = ambiguous.source || (String(ambiguous.id).startsWith('gs26-') ? 'sheets-2026' : isBankRow(ambiguous) ? 'bank-csv' : 'manual');
          patches.set(ambiguous,{...augment(ambiguous,row),cat:action.value === 'match-cash' ? outgoing : (article.value || ambiguous.cat),source});
          if (exact) {
            removed.add(exact);
            for (const old of original) if (old.bankParentId === exact.id || old.id === exact.id + '_c') removed.add(old);
            clear.push(doc(row) || row.date);
          }
          if (action.value === 'match-cash') addCash(row,id,ambiguous.id,cash);
          continue;
        }
        const cat = action.value === 'cash' ? outgoing : article.value;
        if (!cat) { message.textContent = 'Выберите статью для документа ' + (doc(row) || row.date) + '.'; return; }
        if (window.directoryWallet(wallet.id,row.date)?.arch) {
          message.textContent = 'Счёт в архиве на дату ' + row.date + '.'; return;
        }
        additions.push({...row,id,cat,batchId:batch,source:'bank-csv'});
        if (action.value === 'cash') addCash(row,id,id,cash);
        else if (remember.checked) rules.push({wallet:row.wal,party:text(row.counterparty),purpose:matchPurpose(row.note),sign:Math.sign(row.amt),article:cat});
      }
      if (clear.length && !confirm('Убрать ' + clear.length + ' повторных записей выписки и связанные с ними кассовые строки этого импорта?')) return;
      const selected = additions.length || patches.size || removed.size;
      if (selected) {
        for (const [old,details] of patches) Object.assign(old,details);
        window.db.dds = [...additions,...original.filter(row=>!removed.has(row))];
        const store = window.ensureStore();
        if (account && !linked) (store.bankStatementAccounts ||= {})[wallet.id] = account;
        if (rules.length) {
          const keys = new Map((store.bankCategoryRules || []).map(rule=>[JSON.stringify([rule.wallet,rule.party,rule.purpose,rule.sign]),rule]));
          for (const rule of rules) keys.set(JSON.stringify([rule.wallet,rule.party,rule.purpose,rule.sign]),rule);
          store.bankCategoryRules = [...keys.values()];
        }
        window.save(true);
        window.renderDdsTab();
      }
      const snapshotEnd = (opening + [...additions,...original.filter(row=>!removed.has(row))].filter(row=>row.wal===wallet.id &&
        date(row.date)>=firstDate && date(row.date)<=lastDate).reduce((sum,row)=>sum+cents(row.amt),0))/100;
      const difference = Math.round((snapshotEnd-statementEnd)*100)/100;
      dialog.close();
      window.showToastProgress('Новые банковские строки: ' + additions.filter(row=>row.wal===wallet.id).length +
        ' · Связано с журналом: ' + matched.size + ' · Убрано повторов: ' + clear.length +
        (difference ? ' · Разница за период ' + money(difference,wallet.cur) : ' · Оборот за период сходится'),6500);
    };
    document.body.append(dialog);
    dialog.showModal();
  }

  window.importBankCsv = async event => {
    if (window.__skosReadOnly) return;
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';
    const walletId = document.getElementById('dds-wal').value;
    const wallet = window.directoryWallet(walletId,window.directorySelectMonth('dds-wal'));
    if (!wallet || wallet.arch) return alert('Выберите действующий счёт для выписки.');
    try {
      const source = await file.arrayBuffer();
      if (window.__skosReadOnly) return;
      let value;
      try { value = new TextDecoder('utf-8',{fatal:true}).decode(source); }
      catch { value = new TextDecoder('windows-1251').decode(source); }
      review(parseBankStatement(value,wallet,file.name),wallet);
    } catch (error) { alert(error.message); }
  };
})();
