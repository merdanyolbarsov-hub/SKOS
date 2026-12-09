(() => {
  const expanded = new Map();
  document.addEventListener('skos-section-change', () => expanded.clear());
  const cell = (row, index) => row.cells[index]?.textContent.trim();
  const month = value => value?.match(/^\d{4}-\d{1,2}/)?.[0] || 'Без периода';
  const byMonth = index => row => month(cell(row, index));
  const byName = index => row => cell(row, index) || 'Без категории';

  function groupTable(table, scope, keyForRow, newestFirst = false) {
    const body = table?.tBodies[0];
    const heading = table?.tHead?.rows[0];
    if (!body || !heading || body.dataset.journalGrouped) return;
    const groups = new Map();
    for (const row of body.rows) {
      if (row.cells.length < 2) continue;
      const label = keyForRow(row);
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(row);
    }
    if (!groups.size) return;
    body.dataset.journalGrouped = 'true';
    const folderRows = document.createDocumentFragment();
    const labels = [...groups.keys()];
    if (newestFirst) labels.sort((a, b) => b.localeCompare(a, 'ru', {numeric: true}));
    for (const label of labels) {
      const rows = groups.get(label);
      const key = JSON.stringify([scope, label]);
      const header = document.createElement('tr');
      header.className = 'journal-folder';
      header.hidden = rows.every(row => row.hidden);
      const title = header.insertCell();
      title.colSpan = heading.cells.length;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label + ' · ' + rows.length;
      title.append(button);
      const setOpen = open => {
        button.setAttribute('aria-expanded', String(open));
        for (const row of rows) row.classList.toggle('journal-collapsed', !open);
      };
      button.onclick = () => {
        const open = button.getAttribute('aria-expanded') !== 'true';
        expanded.set(key, open);
        setOpen(open);
      };
      setOpen(expanded.get(key) || false);
      folderRows.append(header);
      for (const row of rows) folderRows.append(row);
    }
    body.append(folderRows);
  }

  const stockRules = [
    ['Материал|Кат.', byName(1)], ['Материал|Категория', byName(1)]
  ];

  const calendarTables = new WeakMap();
  const periodLabel = new Intl.DateTimeFormat('ru-RU',{month:'long',timeZone:'UTC'});
  function calendarPeriod(value) {
    const raw = String(value || '').trim();
    const period = (window.ddsDateKey(raw) || raw).match(/^(\d{4})-(\d{1,2})(?:\D|$)/);
    if (period && +period[2]>=1 && +period[2]<=12) {
      const month = period[2].padStart(2,'0');
      return [period[1],month,periodLabel.format(new Date(period[1]+'-'+month+'-01T00:00:00Z'))];
    }
    const quarter = raw.match(/^(\d{4})\s*•\s*([1-4])\s*кв\./);
    if (quarter) return [quarter[1], 'Q'+quarter[2], 'Квартал '+quarter[2]];
    const year = raw.match(/^\d{4}$/)?.[0];
    return [year || 'Без даты','', 'Без месяца'];
  }

  function groupCalendarTable(table, scope, getPeriod) {
    const body = table?.tBodies[0], columns = table?.tHead?.rows[0]?.cells.length;
    if (!body || !columns || body.dataset.journalGrouped) return;
    const years = new Map();
    for (const row of body.rows) {
      if (row.cells.length<2) continue;
      const [year,key,label] = calendarPeriod(getPeriod(row));
      if (!years.has(year)) years.set(year,new Map());
      const months = years.get(year);
      if (!months.has(key)) months.set(key,{label,rows:[]});
      months.get(key).rows.push(row);
    }
    if (!years.size) return;
    body.dataset.journalGrouped = 'true';
    const tree = [], fragment = document.createDocumentFragment();
    const folder = (level,key,caption,count) => {
      const row = document.createElement('tr');
      row.className = 'journal-folder journal-calendar-'+level;
      const cell = row.insertCell();
      cell.colSpan = columns;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = caption+' · '+count;
      cell.append(button);
      fragment.append(row);
      const id = JSON.stringify([scope,key]);
      button.onclick = () => {expanded.set(id,!expanded.get(id));refresh();};
      return {row,button,id};
    };
    for (const [year,months] of [...years].sort(([a],[b])=>a==='Без даты' ? 1 : b==='Без даты' ? -1 : b.localeCompare(a))) {
      const entries = [...months].sort(([a],[b])=>b.localeCompare(a));
      const node = folder('year',year,year,entries.reduce((sum,[,m])=>sum+m.rows.length,0));
      node.months = entries.map(([key,{label,rows}])=>{
        const child = folder('month',year+'/'+key,label,rows.length);
        for (const row of rows) fragment.append(row);
        return {...child,rows};
      });
      tree.push(node);
    }
    function refresh() {
      for (const year of tree) {
        const open = expanded.get(year.id) || false;
        year.button.setAttribute('aria-expanded',String(open));
        for (const month of year.months) {
          const monthOpen = expanded.get(month.id) || false;
          month.button.setAttribute('aria-expanded',String(monthOpen));
          month.row.hidden = month.rows.every(row=>row.hidden);
          month.row.classList.toggle('journal-collapsed',!open);
          for (const row of month.rows) row.classList.toggle('journal-collapsed',!open || !monthOpen);
        }
        year.row.hidden = year.months.every(month=>month.row.hidden);
      }
    }
    calendarTables.set(table,refresh);
    body.append(fragment);
    refresh();
  }

  function wrap(name, after) {
    const render = window[name];
    if (typeof render !== 'function') return;
    window[name] = function () {
      const result = render.apply(this, arguments);
      after(...arguments);
      return result;
    };
  }

  window.paginateRows = (host,rows,render) => {
    const size = 200;
    host.replaceChildren();
    host.classList.add('abc-pagination');
    host.hidden = rows.length<=size;
    if (host.hidden) {
      render(rows);
      return;
    }
    const count = new Intl.NumberFormat('ru-RU');
    const range = document.createElement('span');
    range.setAttribute('aria-live','polite');
    const prev = document.createElement('button');
    const next = document.createElement('button');
    let start = 0;
    const draw = () => {
      const end = Math.min(start+size,rows.length);
      render(rows.slice(start,end));
      range.textContent = `${count.format(start+1)}–${count.format(end)} из ${count.format(rows.length)}`;
      prev.disabled = start===0;
      next.disabled = end===rows.length;
    };
    for (const [button,label,icon,direction] of [[prev,'Предыдущая страница','←',-1],[next,'Следующая страница','→',1]]) {
      button.type = 'button';
      button.className = 'btn';
      button.textContent = icon;
      button.setAttribute('aria-label',label);
      button.onclick = () => {start += direction*size;draw();};
    }
    host.append(range,prev,next);
    draw();
  };

  window.editJournalRecord = function (title, fields, save) {
    if (window.__skosReadOnly) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'card report-column-dialog';
    const form = document.createElement('form');
    const heading = document.createElement('h2');
    heading.textContent = title;
    const grid = document.createElement('div');
    grid.className = 'form-grid';
    const controls = [];
    const dynamicOptions = [];
    const setOptions = (input, entries, selected, original) => {
      const choices = new Map(entries.map(entry=>Array.isArray(entry) ? entry : [entry,entry]));
      if (original && !choices.has(original)) choices.set(original,original);
      input.replaceChildren(new Option('Выберите',''),
        ...[...choices].filter(([value])=>value).map(([value,label])=>new Option(label,value)));
      input.value = choices.has(selected) ? selected : '';
    };
    for (const [name, label, value, type, directory] of fields) {
      const field = document.createElement('label');
      field.textContent = label;
      const dynamic = typeof type === 'function';
      const options = dynamic || Array.isArray(type);
      const input = document.createElement(options ? 'select' : 'input');
      input.className = options ? 'select' : 'input';
      input.name = name;
      if (dynamic) dynamicOptions.push({input,getRows:type,original:value});
      else if (options) {
        for (const item of new Set([value, ...type])) input.add(new Option(item, item));
      } else {
        input.type = !type || type === 'optional' ? 'text' : type;
        if (type === 'number') input.step = 'any';
      }
      input.value = value ?? '';
      input.required = type !== 'optional' && !directory?.optional;
      field.append(input);
      if (directory?.key && options) {
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'btn';
        add.textContent = '+';
        add.setAttribute('aria-label','Добавить в справочник: '+label);
        input.id = 'skos-edit-select-'+crypto.randomUUID();
        add.onclick = () => window.openQuickDirectory(directory.key,directory.label || label,input.id,date?.value || directory.date);
        field.append(add);
      }
      grid.append(field);
      controls.push(input);
    }
    const date = controls.find(input=>input.type === 'date');
    const updateOptions = () => {
      for (const {input,getRows,original} of dynamicOptions) {
        const retain = date?.value === date?.defaultValue ? original : '';
        setOptions(input,getRows(date?.value),input.value || retain,retain);
      }
    };
    if (dynamicOptions.length) {
      if (date) {
        date.defaultValue = date.value;
        date.addEventListener('change',updateOptions);
      }
      updateOptions();
    }
    const status = document.createElement('p');
    status.setAttribute('role', 'alert');
    const actions = document.createElement('div');
    actions.className = 'row-actions';
    actions.innerHTML = '<button type="submit" class="btn btn-primary">Сохранить</button><button type="button" class="btn">Отмена</button>';
    actions.lastElementChild.onclick = () => dialog.close();
    form.onsubmit = event => {
      event.preventDefault();
      if (window.__skosReadOnly) return dialog.close();
      if (controls.some(input => input.required && !input.value.trim())) {
        status.textContent = 'Заполните обязательные поля.';
        return;
      }
      const values = Object.fromEntries(controls.map(input => [input.name, input.type === 'number' ? input.valueAsNumber : input.value.trim()]));
      const error = save(values);
      if (error) status.textContent = error;
      else dialog.close();
    };
    form.append(heading, grid, status, actions);
    dialog.append(form);
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  };

  window.groupSkosReportsPage = table => groupTable(table,'reports',byMonth(0),true);
  window.groupSkosUnitPage = (table,market,period) => groupTable(table,'unit:'+market+':'+period,byName(2));

  document.addEventListener('DOMContentLoaded', () => {
    wrap('renderStkTab', () => {
      for (const [index,table] of [...document.querySelectorAll('#tab-stk table')].entries()) {
        const columns = [...(table.tHead?.rows[0]?.cells || [])].map(th=>th.textContent.trim());
        const headings = columns.join('|');
        const date = columns.findIndex(label=>/^(?:Мес|Месяц|Период|Дата(?: заказа| выпуска)?)$/.test(label));
        if (date!==-1 || table.querySelector('[data-journal-period]')) {
          groupCalendarTable(table,'stock:'+window.db.erp?.stkSub+':'+index,row=>row.dataset.journalPeriod || cell(row,date));
          continue;
        }
        const rule = stockRules.find(([prefix]) => headings.startsWith(prefix));
        if (rule) groupTable(table, 'stock:' + headings, rule[1]);
      }
    });
    wrap('renderContractorReconciliation', target => {
      const tables = target?.querySelectorAll('table');
      groupTable(tables?.[0], 'contractor-balances', byName(0));
      groupCalendarTable(tables?.[1], 'contractor-history', row=>cell(row,0));
    });
    wrap('renderSupTab', () => {
      groupCalendarTable(document.querySelector('#fixed-assets-panel table'), 'assets',row=>row.dataset.journalPeriod);
    });
    wrap('p4FilterAssets', () => {
      calendarTables.get(document.querySelector('#fixed-assets-panel table'))?.();
    });
    wrap('renderExpTab', () => {
      for (const id of ['tb-exp', 'tb-tax']) {
        const body = document.getElementById(id);
        if (body) delete body.dataset.journalGrouped;
        groupCalendarTable(body?.closest('table'), id, row=>cell(row,0));
      }
    });
  });
})();
