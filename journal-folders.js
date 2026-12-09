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
    ['Месяц|Дата|Норма|Цена USD|Итого USD|Материал / услуга', byMonth(0), true],
    ['Месяц|Дата|Количество|Цена USD|Итого USD', byMonth(0), true],
    ['Материал|Кат.', byName(1)],
    ['Материал|Категория', byName(1)],
    ['Дата|Сырьё', byMonth(0), true],
    ['Дата|Модель', byMonth(0), true],
    ['Мес|Модель', byMonth(0), true],
    ['Дата|Материал', byMonth(0), true],
    ['Дата выпуска|Модель', byMonth(0), true]
  ];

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
      for (const table of document.querySelectorAll('#tab-stk table')) {
        const headings = [...(table.tHead?.rows[0]?.cells || [])].map(th => th.textContent.trim()).join('|');
        const rule = stockRules.find(([prefix]) => headings.startsWith(prefix));
        if (rule) groupTable(table, 'stock:' + headings, rule[1], rule[2]);
      }
    });
    wrap('renderContractorReconciliation', target => {
      const tables = target?.querySelectorAll('table');
      groupTable(tables?.[0], 'contractor-balances', byName(0));
      groupTable(tables?.[1], 'contractor-history', byMonth(0), true);
    });
    wrap('renderSupTab', () => {
      groupTable(document.querySelector('#fixed-assets-panel table'), 'assets', byName(6));
    });
    wrap('p4FilterAssets', () => {
      let header;
      for (const row of document.querySelectorAll('#fixed-assets-panel tbody tr')) {
        if (row.classList.contains('journal-folder')) {
          header = row;
          header.hidden = true;
        } else if (header && row.dataset.assetStatus && !row.hidden) {
          header.hidden = false;
        }
      }
    });
    wrap('renderExpTab', () => {
      for (const id of ['tb-exp', 'tb-tax']) {
        const body = document.getElementById(id);
        if (body) delete body.dataset.journalGrouped;
        groupTable(body?.closest('table'), id, id === 'tb-tax' ? row => cell(row, 0)?.slice(0, 4) || 'Без года' : byMonth(0), true);
      }
    });
  });
})();
