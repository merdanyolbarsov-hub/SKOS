(() => {
  const groups = ['A', 'B', 'C'];
  const demandGroups = ['X', 'Y', 'Z'];
  const contribution = {A:'Высокий вклад', B:'Средний вклад', C:'Малый вклад'};
  const demand = {X:'Стабильные выкупы', Y:'Выкупы колеблются', Z:'Выкупы нестабильны'};
  const colors = {A:'#087653', B:'#00888e', C:'#aab8c7'};
  const metrics = {
    revenue: {value:row => row.rev, caption:'Доля положительной выручки', file:'выручка'},
    profit: {value:row => row.pr, caption:'Доля положительной маржинальной прибыли', file:'прибыль'},
    quantity: {value:row => row.qty, caption:'Доля положительных чистых продаж в штуках', file:'продажи'}
  };
  const integer = new Intl.NumberFormat('ru-RU');
  const plural = new Intl.PluralRules('ru-RU');
  const countModels = count => integer.format(count)+' '+({one:'модель',few:'модели'}[plural.select(count)] || 'моделей');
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

  function variation(row, months) {
    if (months.length < 3) return null;
    const volumes = months.map(month => Math.max(0, row.monthlyBuyouts.get(month) || 0));
    const average = volumes.reduce((sum, volume) => sum + volume, 0) / volumes.length;
    if (average === 0) return null;
    const variance = volumes.reduce((sum, volume) => sum + (volume - average) ** 2, 0) / volumes.length;
    return Math.sqrt(variance) / average;
  }

  function assortmentTree(rows) {
    const models = new Map(), colors = [], sizes = [];
    let nextId = 0;
    const getNode = (parent,key,label,leaf,level) => {
      if (parent.has(key)) return parent.get(key);
      const node = {id:++nextId,label,title:leaf.title,article:leaf.article,level,
        qty:0,returns:0,rev:0,cost:0,pr:0,missingCost:false,inPeriod:false,
        monthlyBuyouts:new Map(),children:new Map(),leaves:[]};
      parent.set(key,node);
      return node;
    };
    const update = (node,leaf) => {
      for (const field of ['qty','returns','rev','cost','pr']) node[field] += leaf[field];
      for (const [month,qty] of leaf.monthlyBuyouts) node.monthlyBuyouts.set(month,(node.monthlyBuyouts.get(month) || 0)+qty);
      node.inPeriod ||= leaf.inPeriod;
      node.missingCost ||= leaf.missingCost;
      if (leaf.inPeriod) node.leaves.push(leaf);
    };
    for (const leaf of rows) {
      const model = getNode(models,leaf.model,leaf.title,leaf,'model');
      const color = getNode(model.children,leaf.colorKey,leaf.color,leaf,'color');
      const size = getNode(color.children,leaf.sizeKey,leaf.size,leaf,'size');
      for (const node of [model,color,size]) update(node,leaf);
    }
    const active = rows => [...rows.values()].filter(node=>node.inPeriod);
    const roots = active(models);
    for (const model of roots) {
      model.nodes = active(model.children).sort((a,b)=>collator.compare(a.label,b.label));
      colors.push(...model.nodes);
      for (const color of model.nodes) {
        color.nodes = active(color.children).sort((a,b)=>window.compareSkosSizes(a.label,b.label));
        sizes.push(...color.nodes);
      }
    }
    return {roots,colors,sizes};
  }

  function classify(rows, months, metric) {
    const sorted = [...rows].sort((a,b) => collator.compare(a.title,b.title) || collator.compare(a.label || a.sku,b.label || b.sku));
    return rankProducts(sorted, metric.value).map(entry => {
      const {row, abc} = entry;
      const cv = variation(row, months);
      const xyz = cv == null ? '' : cv <= 0.10 ? 'X' : cv <= 0.25 ? 'Y' : 'Z';
      const advice = !xyz ? 'Уточнить спрос' : xyz === 'Z' ? 'Под заказ' :
        xyz === 'Y' ? 'Страховой запас' : abc === 'C' ? 'Ограничить запас' : 'Пополнять регулярно';
      return {...entry, cv, xyz, advice};
    });
  }

  function renderCharts(view, ranked, metric) {
    const canShowShares = ranked.some(entry => entry.share != null);
    const shareOf = entries => canShowShares ? entries.reduce((sum, entry) => sum + entry.share, 0) : null;
    const renderCell = (abc, xyz) => {
      const group = abc + xyz;
      const entries = ranked.filter(entry => entry.abc === abc && entry.xyz === xyz);
      const share = formatPercent(shareOf(entries));
      const count = countModels(entries.length);
      const meaning = contribution[abc] + ' · ' + demand[xyz];
      return `<td><button class="abc-tile" type="button" data-abc-cell="${group}" aria-pressed="false"
        aria-label="${group}, ${meaning}, ${count}, ${metric.caption.toLowerCase()} ${share}" ${entries.length ? '' : 'disabled'}>
        <strong>${group}</strong><span>${contribution[abc]}<br>${demand[xyz]}</span><span>${count}</span><b>${share}</b>
      </button></td>`;
    };
    view.matrix.innerHTML = `<table class="abc-matrix-table" aria-label="Распределение моделей по группам ABC и XYZ">
      <thead><tr><td></td>${demandGroups.map(group => `<th scope="col" title="${demand[group]}">${group}</th>`).join('')}</tr></thead>
      <tbody>${groups.map(abc => `<tr><th scope="row" title="${contribution[abc]}">${abc}</th>${demandGroups.map(xyz => renderCell(abc, xyz)).join('')}</tr>`).join('')}</tbody>
    </table>`;
    const withoutXyz = ranked.filter(entry => !entry.xyz);
    view.noXyz.hidden = !withoutXyz.length;
    view.noXyz.textContent = `Без оценки XYZ · ${countModels(withoutXyz.length)} · ${formatPercent(shareOf(withoutXyz))}`;
    view.matrixCaption.textContent = 'Количество моделей · ' + metric.caption.toLowerCase();
    const distribution = groups.map(group => {
      const entries = ranked.filter(entry => entry.abc === group);
      return {group, count:entries.length, share:shareOf(entries)};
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
      <div class="abc-ring-total"><strong>${canShowShares ? '100%' : '—'}</strong><span>${countModels(ranked.length)}</span></div>
    </div>
    <table class="abc-legend" aria-label="Доли и количество моделей по группам ABC">
      <thead><tr><th scope="col">Группа</th><th scope="col" class="num">Доля</th><th scope="col" class="num">Модели</th></tr></thead>
      <tbody>${legend}</tbody>
    </table>`;
  }

  const isOpen = (view,node) => view.expanded.has(node.id);
  const toggle = (view,node) => `<button class="btn abc-tree-toggle" type="button" data-abc-node="${node.id}" aria-expanded="${isOpen(view,node)}">
    <span aria-hidden="true">${isOpen(view,node) ? '▾' : '▸'}</span> ${window.esc(node.label)}</button>`;

  function badge({abc,xyz}) {
    return `<span class="abc-pill abc-rank" data-abc-rank="${abc+xyz}" ${xyz ? '' : 'title="Недостаточно данных для XYZ"'}>${abc+(xyz || '–')}</span>`;
  }

  function totals(row) {
    return `<td class="num">${integer.format(row.qty)}</td><td class="num">${integer.format(row.returns)}</td>
      <td class="num">${money.format(row.rev)}</td><td class="num">${money.format(row.cost)}</td><td class="num">${money.format(row.pr)}</td>`;
  }

  function pageMarkup(view, entries) {
    const models = new Map();
    for (const {model,color,size} of entries) {
      if (!models.has(model)) models.set(model,new Map());
      if (!color) continue;
      const children = models.get(model);
      if (!children.has(color)) children.set(color,[]);
      if (size) children.get(color).push(size);
    }
    return [...models].map(([row,colors])=>{
      const entry = view.ranks.get(row);
      return `<tr data-abc-level="model"><th scope="row">${toggle(view,row)}<small>${window.esc(row.article)}</small>
          ${row.missingCost && view.criterion==='profit' ? '<small class="abc-cost-warning">Себестоимость неполная</small>' : ''}</th>
        ${totals(row)}<td class="num">${formatPercent(entry.share)}</td><td class="num">${formatPercent(entry.cumulative)}</td>
        <td class="num">${formatPercent(entry.cv)}</td><td>${badge(entry)}</td><td>${entry.advice}</td></tr>` +
        (colors.size ? `<tr class="abc-tree-details"><td colspan="11"><table aria-label="Цвета и размеры · ${window.esc(row.article || row.title)}">
          <thead><tr><th scope="col">Цвет</th><th scope="col">Размер</th><th scope="col" class="num">Чист. шт.</th>
          <th scope="col" class="num">Возвраты</th><th scope="col" class="num">Выручка</th><th scope="col" class="num">Себестоимость</th>
          <th scope="col" class="num">Прибыль</th><th scope="col">Группа ABC-XYZ</th></tr></thead>
          <tbody>${[...colors].map(([color,sizes])=>`<tr data-abc-level="color"><th scope="row">${toggle(view,color)}</th><td>—</td>
            ${totals(color)}<td>${badge(view.ranks.get(color))}</td></tr>` +
            sizes.map(size=>`<tr data-abc-level="size"><td></td><th scope="row">${window.esc(size.label)}</th>
              ${totals(size)}<td>${badge(view.ranks.get(size))}</td></tr>`).join('')).join('')}</tbody>
          </table></td></tr>` : '');
    }).join('');
  }

  function filterTable(view, resetPage = true, anchor) {
    const terms = findText(view.search.value).split(/\s+/).filter(Boolean);
    const visible = [], flat = [], leaves = new Set();
    const matches = row => {
      if (!terms.length) return true;
      row.searchText ??= findText([row.title,row.article,row.sku,...row.aliases].join(' '));
      return terms.every(term=>row.searchText.includes(term));
    };
    for (const {row:model,abc,xyz} of view.ranked) {
      if (view.group && view.group!==abc || view.cell && (view.cell==='none' ? xyz : view.cell!==abc+xyz)) continue;
      const selected = model.leaves.filter(matches);
      if (!selected.length) continue;
      const matching = new Set(selected);
      for (const leaf of selected) leaves.add(leaf);
      visible.push(model);
      flat.push({model});
      if (!isOpen(view,model)) continue;
      for (const color of model.nodes) {
        if (!color.leaves.some(leaf=>matching.has(leaf))) continue;
        flat.push({model,color});
        if (!isOpen(view,color)) continue;
        for (const size of color.nodes) if (size.leaves.some(leaf=>matching.has(leaf))) flat.push({model,color,size});
      }
    }
    const lastPage = Math.max(0, Math.ceil(flat.length/pageSize) - 1);
    if (resetPage) view.page = 0;
    if (anchor) {
      const index = flat.findIndex(({model,color,size})=>!size && (color || model).id===anchor);
      if (index>=0) view.page = Math.floor(index/pageSize);
    }
    view.page = Math.min(lastPage,Math.max(0,view.page));
    const start = view.page * pageSize;
    view.table.innerHTML = pageMarkup(view,flat.slice(start,start+pageSize)) ||
      `<tr><td colspan="11" class="abc-empty">${view.ranked.length ? 'Товары по выбранным условиям не найдены.' : 'За выбранный период нет товарных строк для анализа.'}</td></tr>`;
    if (anchor) view.table.querySelector(`[data-abc-node="${anchor}"]`)?.focus({preventScroll:true});

    view.visible = visible;
    view.visibleLeaves = leaves;
    view.pagination.hidden = !lastPage;
    view.pageRange.textContent = `${integer.format(start+1)}–${integer.format(Math.min(start+pageSize,flat.length))} из ${integer.format(flat.length)}`;
    view.prev.disabled = view.page===0;
    view.next.disabled = view.page===lastPage;
    const count = integer.format(view.ranked.length);
    view.status.textContent = view.group || view.cell || terms.length ?
      `Найдено ${integer.format(visible.length)} из ${count} моделей` : '';
    view.exportBtn.disabled = view.exporting || !visible.length;
    view.expand.disabled = !visible.length;
    view.collapse.disabled = !view.expanded.size;
    view.allButton.textContent = `Все (${count})`;
    for (const button of view.root.querySelectorAll('[data-abc-group]')) {
      button.setAttribute('aria-pressed', String(!view.cell && button.dataset.abcGroup===view.group));
    }
    for (const button of view.matrix.querySelectorAll('[data-abc-cell]')) {
      button.setAttribute('aria-pressed', String(button.dataset.abcCell===view.cell));
    }
    view.noXyz.setAttribute('aria-pressed', String(view.cell==='none'));
  }

  async function exportTable(view) {
    const models = view.visible.map(row=>view.ranks.get(row));
    const period = view.period || 'все периоды';
    const metric = metrics[view.criterion];
    if (!models.length || view.exporting) return;
    const rows = classify(view.leaves,view.months,metric).filter(entry=>view.visibleLeaves.has(entry.row));
    view.exporting = true;
    view.exportBtn.disabled = true;
    try {
      const {getExcelLibrary} = await import('./marketplace-excel.mjs?v=20261208-abc-xyz');
      const {utils, writeFile} = await getExcelLibrary();
      const data = [
        ['Товар', 'Артикул', 'Штрихкод / SKU', 'Продажи, шт.', 'Выручка, ₽', metric.caption,
          'Накопленная доля', 'CV спроса', 'Группа ABC-XYZ', 'Рекомендация по закупкам', 'Цвет', 'Размер'],
        ...rows.map(({row, abc, xyz, share, cumulative, cv, advice}) =>
          [row.title, row.article, row.sku, row.qty, row.rev, share, cumulative, cv, abc + (xyz || '–'), advice, row.color, row.size])
      ];
      const sheet = utils.aoa_to_sheet(data);
      sheet['!cols'] = [38, 24, 24, 16, 16, 24, 21, 16, 18, 28, 26, 12].map(wch => ({wch}));
      for (let r = 1; r < data.length; r++) {
        for (const c of [5, 6, 7]) {
          const cell = sheet[utils.encode_cell({r, c})];
          if (cell) cell.z = '0.00%';
        }
      }
      const book = utils.book_new();
      utils.book_append_sheet(book, sheet, 'Ассортимент');
      const summary = utils.aoa_to_sheet([
        ['Модель','Артикул','Чист. шт.','Возвраты','Выручка','Себестоимость','Прибыль','Группа ABC-XYZ'],
        ...models.map(({row,abc,xyz})=>[row.title,row.article,row.qty,row.returns,row.rev,row.cost,row.pr,abc+(xyz || '–')])
      ]);
      summary['!cols'] = [38,24,16,16,16,16,16,18].map(wch=>({wch}));
      utils.book_append_sheet(book,summary,'Модели');
      const {roots} = assortmentTree(rows.map(({row})=>row));
      const byColor = utils.aoa_to_sheet([
        ['Модель','Артикул','Цвет','Чист. шт.','Возвраты','Выручка','Себестоимость','Прибыль'],
        ...roots.flatMap(model=>model.nodes.map(color=>
          [model.title,model.article,color.label,color.qty,color.returns,color.rev,color.cost,color.pr]))
      ]);
      byColor['!cols'] = [38,24,26,16,16,16,16,16].map(wch=>({wch}));
      utils.book_append_sheet(book,byColor,'Цвета');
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
    const view = {root, matrix:get('matrix'), matrixCaption:get('matrix-caption'),
      donut:get('donut'), donutCaption:get('donut-caption'), noXyz:get('no-xyz'),
      title:get('assortment-title'), table:get('assortment-rows'), search:get('assortment-search'), status:get('assortment-status'),
      exportBtn:get('export'), expand:get('expand-all'), collapse:get('collapse-all'), allButton:root.querySelector('[data-abc-group=""]'), shareHeading:get('share-heading'), cvHeading:get('cv-heading'),
      pagination:get('pagination'), pageRange:get('page-range'), prev:get('page-prev'), next:get('page-next'),
      criterion:Object.hasOwn(metrics, saved) ? saved : 'revenue', cell:'', group:'', page:0, visible:[], expanded:new Set()};
    view.search.value = window.loadViewFilter('abc-xyz-search', '');
    view.search.addEventListener('input', () => {
      if (!view.demo) window.saveViewFilter('abc-xyz-search', view.search.value);
      filterTable(view);
    });
    view.exportBtn.addEventListener('click', () => exportTable(view));
    view.expand.onclick = () => {
      for (const model of view.visible) {
        view.expanded.add(model.id);
        for (const color of model.nodes) view.expanded.add(color.id);
      }
      filterTable(view);
    };
    view.collapse.onclick = () => {
      view.expanded.clear();
      filterTable(view);
    };
    for (const [button, direction] of [[view.prev, -1], [view.next, 1]]) {
      button.addEventListener('click', () => {
        view.page += direction;
        filterTable(view, false);
      });
    }
    root.addEventListener('click', event => {
      const button = event.target.closest('button') ||
        event.target.closest('tr[data-abc-level="model"],tr[data-abc-level="color"]')?.querySelector('[data-abc-node]');
      if (!button) return;
      const {abcCriterion, abcCell, abcGroup, abcNode} = button.dataset;
      if (abcNode) {
        const id = Number(abcNode);
        if (view.expanded.has(id)) view.expanded.delete(id);
        else view.expanded.add(id);
        filterTable(view,false,id);
      } else if (abcCriterion && view.criterion !== abcCriterion) {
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
    view.cvHeading.title = `Коэффициент вариации выкупов. Месяцев с продажами в выбранном году: ${view.months.length}`;
    view.ranked = classify(view.tree.roots,view.months,metric);
    view.ranks = new Map([...view.ranked,...classify(view.tree.colors,view.months,metric),...classify(view.tree.sizes,view.months,metric)]
      .map(entry=>[entry.row,entry]));
    for (const button of view.root.querySelectorAll('[data-abc-criterion]')) {
      button.setAttribute('aria-pressed', String(view.criterion === button.dataset.abcCriterion));
    }
    const matchingCell = view.cell === 'none' ? entry => !entry.xyz : entry => entry.abc + entry.xyz === view.cell;
    if (view.cell && !view.ranked.some(matchingCell)) view.cell = '';
    renderCharts(view, view.ranked, metric);
    filterTable(view);
  }

  window.renderAbcAssortment = (root, rows, months, period, demo = false) => {
    if (!state.has(root)) state.set(root, makeView(root));
    const view = state.get(root);
    if (demo !== Boolean(view.demo)) {
      if (demo) {
        view.liveSearch = view.search.value;
        view.search.value = '';
      } else view.search.value = view.liveSearch;
      view.group = '';
      view.cell = '';
      view.demo = demo;
    }
    view.tree = assortmentTree(rows);
    view.leaves = rows.filter(row=>row.inPeriod);
    view.months = months;
    view.expanded.clear();
    view.period = period;
    view.title.textContent = 'Ассортиментная матрица' + (period ? ' · ' + period : '');
    renderView(view);
  };
})();
