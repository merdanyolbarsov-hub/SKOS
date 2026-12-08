(() => {
  const groups = ['A', 'B', 'C'];
  const demandGroups = ['X', 'Y', 'Z'];
  const colors = {A:'#087653', B:'#00888e', C:'#aab8c7'};
  const metrics = {
    revenue: {value:row => row.rev, caption:'Доля положительной выручки', file:'выручка'},
    profit: {value:row => row.pr, caption:'Доля положительной маржинальной прибыли', file:'прибыль'},
    quantity: {value:row => row.qty, caption:'Доля положительных чистых продаж в штуках', file:'продажи'}
  };
  const integer = new Intl.NumberFormat('ru-RU');
  const money = new Intl.NumberFormat('ru-RU', {style:'currency', currency:'RUB', minimumFractionDigits:0, maximumFractionDigits:2});
  const percent = new Intl.NumberFormat('ru-RU', {style:'percent', maximumFractionDigits:2});
  const pageSize = 100;
  const formatPercent = value => value == null ? '—' : percent.format(value);
  const findText = value => value.toLocaleLowerCase('ru').replace(/ё/g, 'е').trim();
  const collator = new Intl.Collator('ru', {numeric:true});
  const state = new WeakMap();

  function rankProducts(rows, value) {
    const sorted = rows.map(row => ({row, amount:Math.max(0, value(row))})).sort((a,b) => b.amount - a.amount);
    const total = sorted.reduce((sum, entry) => sum + entry.amount, 0);
    let cumulative = 0;
    return sorted.map(({row, amount}) => {
      const before = total ? cumulative / total : 1;
      const abc = amount === 0 ? 'C' : before < 0.8 ? 'A' : before < 0.95 ? 'B' : 'C';
      cumulative += amount;
      return {row, abc, share:total ? amount / total : null, cumulative:total ? cumulative / total : null};
    });
  }

  window.rankAbcProducts = rankProducts;

  function variation(row, coverage) {
    const scopes = [...row.channels].map(channel => coverage.get(channel) || new Set());
    const [first] = scopes;
    if (!first) return null;
    const months = [...first].filter(month => scopes.every(scope => scope.has(month)));
    if (months.length < 3) return null;
    const volumes = months.map(month => Math.max(0, row.monthlyBuyouts.get(month) || 0));
    const average = volumes.reduce((sum, volume) => sum + volume, 0) / volumes.length;
    if (average === 0) return null;
    const variance = volumes.reduce((sum, volume) => sum + (volume - average) ** 2, 0) / volumes.length;
    return Math.sqrt(variance) / average;
  }

  function classify(rows, coverage, metric) {
    const sorted = [...rows].sort((a,b) => collator.compare(a.title,b.title) || collator.compare(a.sku,b.sku));
    const positiveRevenue = rows.reduce((sum, row) => sum + Math.max(0,row.rev), 0);
    return rankProducts(sorted, metric.value).map(entry => {
      const {row, abc} = entry;
      const cv = variation(row, coverage);
      const xyz = cv == null ? '' : cv <= 0.10 ? 'X' : cv <= 0.25 ? 'Y' : 'Z';
      const advice = !xyz ? 'Уточнить спрос' : xyz === 'Z' ? 'Под заказ' :
        xyz === 'Y' ? 'Страховой запас' : abc === 'C' ? 'Ограничить запас' : 'Пополнять регулярно';
      return {...entry, cv, xyz, advice, revenueShare:positiveRevenue ? Math.max(0,row.rev) / positiveRevenue : null};
    });
  }

  function renderCharts(view, ranked, metric) {
    const canShowRevenue = ranked.some(entry => entry.revenueShare != null);
    const renderCell = (abc, xyz) => {
      const group = abc + xyz;
      const entries = ranked.filter(entry => entry.abc === abc && entry.xyz === xyz);
      const revenueShare = canShowRevenue ? entries.reduce((sum, entry) => sum + entry.revenueShare, 0) : null;
      const count = integer.format(entries.length);
      return `<td><button class="abc-tile" type="button" data-abc-cell="${group}" aria-pressed="false"
        aria-label="${group}, ${count} SKU, доля выручки ${formatPercent(revenueShare)}" ${entries.length ? '' : 'disabled'}>
        <strong>${group}</strong><span>${count} SKU</span><b>${formatPercent(revenueShare)}</b>
      </button></td>`;
    };
    view.matrix.innerHTML = `<table class="abc-matrix-table" aria-label="Распределение SKU по группам ABC и XYZ">
      <thead><tr><td></td>${demandGroups.map(group => `<th scope="col">${group}</th>`).join('')}</tr></thead>
      <tbody>${groups.map(abc => `<tr><th scope="row">${abc}</th>${demandGroups.map(xyz => renderCell(abc, xyz)).join('')}</tr>`).join('')}</tbody>
    </table>`;
    const withoutXyz = ranked.filter(entry => !entry.xyz);
    const unratedShare = canShowRevenue ? withoutXyz.reduce((sum, entry) => sum + entry.revenueShare, 0) : null;
    view.noXyz.hidden = !withoutXyz.length;
    view.noXyz.textContent = `Без оценки XYZ · ${integer.format(withoutXyz.length)} SKU · ${formatPercent(unratedShare)}`;
    const canShowShares = ranked.some(entry => entry.share != null);
    const distribution = groups.map(group => {
      const entries = ranked.filter(entry => entry.abc === group);
      return {group, count:entries.length, share:canShowShares ? entries.reduce((sum, entry) => sum + entry.share, 0) : null};
    });
    const visible = distribution.filter(entry => entry.share > 0);
    const circumference = 2 * Math.PI * 71;
    let offset = 0;
    const arcs = visible.map(({group, share}) => {
      const length = share * circumference;
      const arc = visible.length === 1 ? '<circle cx="90" cy="90" r="71" stroke="' + colors[group] + '" />' :
        `<circle cx="90" cy="90" r="71" stroke="${colors[group]}" stroke-linecap="round"
          stroke-width="${Math.min(17, length * 0.65)}" stroke-dasharray="${length - Math.min(22, length * 0.85)} ${circumference}"
          stroke-dashoffset="${-offset - Math.min(11, length * 0.425)}" />`;
      offset += length;
      return arc;
    }).join('');
    const legend = distribution.map(({group, count, share}) => `<tr><th scope="row"><i style="--abc-swatch:${colors[group]}"></i>Группа ${group}</th>
      <td class="num">${formatPercent(share)}</td><td class="num">${integer.format(count)}</td></tr>`).join('');
    view.donutCaption.textContent = metric.caption;
    view.donut.innerHTML = `<div class="abc-ring">
      <svg viewBox="0 0 180 180" aria-hidden="true" fill="none" stroke-width="17">
        <circle cx="90" cy="90" r="71" stroke="#e9eff1"/><g transform="rotate(-90 90 90)">${arcs}</g>
      </svg>
      <div class="abc-ring-total"><strong>${canShowShares ? '100%' : '—'}</strong><span>${integer.format(ranked.length)} SKU</span></div>
    </div>
    <table class="abc-legend" aria-label="Доли и количество SKU по группам ABC">
      <thead><tr><th scope="col">Группа</th><th scope="col" class="num">Доля</th><th scope="col" class="num">SKU</th></tr></thead>
      <tbody>${legend}</tbody>
    </table>`;
  }

  function filterTable(view, resetPage = true) {
    const terms = findText(view.search.value).split(/\s+/).filter(Boolean);
    const rows = view.ranked.filter(({row, abc, xyz}) => {
      if (view.group && view.group !== abc) return false;
      if (view.cell && (view.cell === 'none' ? xyz : view.cell !== abc + xyz)) return false;
      if (!terms.length) return true;
      row.searchText ??= findText([row.title, row.article, row.sku, ...row.aliases].join(' '));
      return terms.every(term => row.searchText.includes(term));
    });
    const lastPage = Math.max(0, Math.ceil(rows.length / pageSize) - 1);
    view.page = resetPage ? 0 : Math.min(lastPage, Math.max(0, view.page));
    const start = view.page * pageSize;
    const esc = window.esc;
    view.table.innerHTML = rows.slice(start, start + pageSize).map(({row, abc, xyz, share, cumulative, cv, advice}) => {
      const code = abc + (xyz || '–');
      const identifiers = [...new Set([row.article, row.sku].filter(Boolean))].join(' · ');
      return `<tr>
        <th scope="row"><span>${esc(row.title)}</span><small>${esc(identifiers)}</small>
          ${row.missingCost && view.criterion === 'profit' ? '<small class="abc-cost-warning">Себестоимость неполная</small>' : ''}</th>
        <td class="num">${integer.format(row.qty)}</td><td class="num">${money.format(row.rev)}</td>
        <td class="num">${formatPercent(share)}</td><td class="num">${formatPercent(cumulative)}</td><td class="num">${formatPercent(cv)}</td>
        <td><span class="abc-pill abc-rank" data-abc-rank="${abc + xyz}" ${xyz ? '' : 'title="Недостаточно данных для XYZ"'}>${code}</span></td>
        <td>${advice}</td>
      </tr>`;
    }).join('') || `<tr><td colspan="8" class="abc-empty">${view.ranked.length ? 'Товары по выбранным условиям не найдены.' : 'За выбранный период нет товарных строк для анализа.'}</td></tr>`;
    view.visible = rows;
    view.pagination.hidden = !lastPage;
    view.pageRange.textContent = `${integer.format(start + 1)}–${integer.format(Math.min(start + pageSize, rows.length))} из ${integer.format(rows.length)}`;
    view.prev.disabled = view.page === 0;
    view.next.disabled = view.page === lastPage;
    const count = integer.format(view.ranked.length);
    view.status.textContent = view.group || view.cell || terms.length ?
      `Найдено ${integer.format(rows.length)} из ${count} SKU` : '';
    view.exportBtn.disabled = view.exporting || !rows.length;
    view.allButton.textContent = `Все (${count} SKU)`;
    for (const button of view.root.querySelectorAll('[data-abc-group]')) {
      button.setAttribute('aria-pressed', String(!view.cell && button.dataset.abcGroup === view.group));
    }
    for (const button of view.matrix.querySelectorAll('[data-abc-cell]')) {
      button.setAttribute('aria-pressed', String(button.dataset.abcCell === view.cell));
    }
    view.noXyz.setAttribute('aria-pressed', String(view.cell === 'none'));
  }

  async function exportTable(view) {
    const rows = view.visible;
    const period = view.period || 'все периоды';
    const metric = metrics[view.criterion];
    if (!rows.length || view.exporting) return;
    view.exporting = true;
    view.exportBtn.disabled = true;
    try {
      const {getExcelLibrary} = await import('./marketplace-excel.mjs?v=20261208-abc-xyz');
      const {utils, writeFile} = await getExcelLibrary();
      const data = [
        ['Товар', 'Артикул', 'Штрихкод / SKU', 'Продажи, шт.', 'Выручка, ₽', metric.caption,
          'Накопленная доля', 'CV спроса', 'Группа ABC-XYZ', 'Рекомендация по закупкам'],
        ...rows.map(({row, abc, xyz, share, cumulative, cv, advice}) =>
          [row.title, row.article, row.sku, row.qty, row.rev, share, cumulative, cv, abc + (xyz || '–'), advice])
      ];
      const sheet = utils.aoa_to_sheet(data);
      sheet['!cols'] = [38, 24, 24, 16, 16, 24, 21, 16, 18, 28].map(wch => ({wch}));
      for (let r = 1; r < data.length; r++) {
        for (const c of [5, 6, 7]) {
          const cell = sheet[utils.encode_cell({r, c})];
          if (cell) cell.z = '0.00%';
        }
      }
      const book = utils.book_new();
      utils.book_append_sheet(book, sheet, 'Ассортимент');
      writeFile(book, `SKOS ABC-XYZ · ${period} · ${metric.file}.xlsx`);
    } catch {
      view.status.textContent = 'Не удалось выгрузить Excel. Нажмите «Экспорт в Excel» ещё раз.';
    } finally {
      view.exporting = false;
      view.exportBtn.disabled = !view.visible.length;
    }
  }

  function makeView(root) {
    const get = id => root.querySelector('#abc-' + id);
    const saved = window.loadViewFilter('abc-xyz-criterion', 'revenue');
    const view = {root, matrix:get('matrix'), donut:get('donut'), donutCaption:get('donut-caption'), noXyz:get('no-xyz'),
      title:get('assortment-title'), table:get('assortment-rows'), search:get('assortment-search'), status:get('assortment-status'),
      exportBtn:get('export'), allButton:root.querySelector('[data-abc-group=""]'), shareHeading:get('share-heading'),
      pagination:get('pagination'), pageRange:get('page-range'), prev:get('page-prev'), next:get('page-next'),
      criterion:Object.hasOwn(metrics, saved) ? saved : 'revenue', cell:'', group:'', page:0, visible:[]};
    view.search.value = window.loadViewFilter('abc-xyz-search', '');
    view.search.addEventListener('input', () => {
      window.saveViewFilter('abc-xyz-search', view.search.value);
      filterTable(view);
    });
    view.exportBtn.addEventListener('click', () => exportTable(view));
    for (const [button, direction] of [[view.prev, -1], [view.next, 1]]) {
      button.addEventListener('click', () => {
        view.page += direction;
        filterTable(view, false);
      });
    }
    root.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      const {abcCriterion, abcCell, abcGroup} = button.dataset;
      if (abcCriterion && view.criterion !== abcCriterion) {
        view.criterion = abcCriterion;
        view.cell = '';
        view.group = '';
        window.saveViewFilter('abc-xyz-criterion', view.criterion);
        renderView(view);
      } else if (abcGroup !== undefined) {
        view.group = abcGroup;
        view.cell = '';
        filterTable(view);
      } else if (abcCell || button === view.noXyz) {
        const cell = abcCell || 'none';
        view.cell = view.cell === cell ? '' : cell;
        view.group = '';
        filterTable(view);
      }
    });
    return view;
  }

  function renderView(view) {
    const metric = metrics[view.criterion];
    view.shareHeading.title = metric.caption;
    view.ranked = classify(view.rows, view.coverage, metric);
    for (const button of view.root.querySelectorAll('[data-abc-criterion]')) {
      button.setAttribute('aria-pressed', String(view.criterion === button.dataset.abcCriterion));
    }
    const matchingCell = view.cell === 'none' ? entry => !entry.xyz : entry => entry.abc + entry.xyz === view.cell;
    if (view.cell && !view.ranked.some(matchingCell)) view.cell = '';
    renderCharts(view, view.ranked, metric);
    filterTable(view);
  }

  window.renderAbcAssortment = (root, rows, coverage, period) => {
    if (!state.has(root)) state.set(root, makeView(root));
    const view = state.get(root);
    view.rows = rows;
    view.coverage = coverage;
    view.period = period;
    view.title.textContent = 'Ассортиментная матрица' + (period ? ' · ' + period : '');
    renderView(view);
  };
})();
