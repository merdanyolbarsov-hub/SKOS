(() => {
  'use strict';
  const esc = window.esc, num = window.num;
  const markets = {WB:'Wildberries',OZON:'Ozon',YM:'Яндекс Маркет'};
  const labels = new Intl.DateTimeFormat('ru-RU',{month:'long',timeZone:'UTC'});
  const quantity = new Intl.NumberFormat('ru-RU');
  const percentage = new Intl.NumberFormat('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:1});
  const reportQuantities = window.skosReportQuantities;
  const {returnReasons} = reportQuantities;
  const sizeKey = value => String(value || '').trim().toUpperCase().replace(/[ХМ]/g, char => char === 'Х' ? 'X' : 'M').replace('–','-');
  const historical = value => value && !['—','Базовый','0'].includes(value) ? String(value).trim() : '';
  const costRub = value => window.fmtR(value);
  const aggregate = rows => ({
    ...reportQuantities.combine(rows),
    ...rows.reduce((total,row)=>({rub:total.rub+row.rub,unknown:total.unknown+(row.priced ? 0 : 1)}),{rub:0,unknown:0})
  });
  const formatQuantity = (totals,key)=>Number.isSafeInteger(totals[key]) ?
    quantity.format(totals[key])+(totals[key+'Partial'] ? '*' : '') : '—';
  const formatCost = (rub, unknown) => (unknown && !rub ? '—' : costRub(rub)) + (unknown && rub ? ' (частично)' : '');
  const searchKey = value => String(value || '').toLocaleLowerCase('ru').replace(/ё/g,'е');
  const quantitySorts = {
    sold: ['Больше продаж', totals=>totals.sold ?? -Infinity],
    returned: ['Больше возвратов', totals=>totals.returned ?? -Infinity],
    net: ['Больше после возвратов', totals=>totals.net ?? -Infinity]
  };

  window.salesVariant = (row,meta) => {
    const reportedColor = historical(window.canonicalMarketVariant(row.color || row.col,'color'));
    const reportedSize = historical(window.canonicalMarketVariant(row.size || row.siz,'size'));
    if (row.variantReviewed) return {color:reportedColor,size:sizeKey(reportedSize)};
    const includeDerived = row.source !== 'sheets-2026';
    return {color:reportedColor || (includeDerived ? historical(window.canonicalMarketVariant(meta.col,'color')) : ''),
      size:sizeKey(reportedSize || (includeDerived ? historical(window.canonicalMarketVariant(meta.siz,'size')) : ''))};
  };

  window.renderSoldGoods = () => {
    const root = document.getElementById('tab-sold');
    if (!root) return;
    const index = window.buildSkuIndex();
    const modelLookup = window.directoryModelLookup();
    const matchesLot = window.marketplaceRowsWithLots();
    const sources = window.summarySoldGoodsReports?.() ?? (window.db.reports || []).map(report=>({report}));
    const reportKey = report=>String(report.id ?? '').trim();
    const reports = new Map(sources.filter(({report})=>reportKey(report)).map(({report})=>[reportKey(report),report]));
    const itemsByReport = new Map();
    const list = [];
    for (const row of window.db.itemSales || []) {
      const reportId = reportQuantities.reportId(row);
      const report = reports.get(reportId);
      if (reportId && !report) continue;
      if (report) {
        if (!itemsByReport.has(reportId)) itemsByReport.set(reportId,[]);
        itemsByReport.get(reportId).push(row);
      }
      const period = window.reportPeriod(report ?? row) || window.reportPeriod(row);
      const {sold,returned,net} = reportQuantities.readItem(row);
      if (!period || (!sold && !returned && !net)) continue;
      const meta = row.source === 'sheets-2026' ? window.resolveMetaFast(index,row.bc,row.art,row.name)
        : window.resolveImportedMarketplaceItem(index,row);
      const folder = row.omitFromProducts ? 'Без привязки к товару' : meta.art || 'Без артикула';
      const {color,size} = window.salesVariant(row,meta);
      const priced = row.source === 'sheets-2026' ? Number.isFinite(row.cogs) :
        Boolean(row.hasCost || meta.usd > 0 && net!=null);
      const rub = row.source === 'sheets-2026' || row.hasCost || row.lotCosts?.length ? num(row.cogs) :
        priced ? (meta.rub ?? meta.usd * window.getAccountingRate(period)) * net : 0;
      const linked = !row.omitFromProducts && (row.folderArt || meta.knownFolder || index.byArt.has(window.normKey(folder)));
      const lotQty = (row.lotCosts || []).reduce((sum,entry)=>sum+entry.qty,0);
      const issues = [
        !linked && 'Товар без привязки',
        !color && 'Цвет отсутствует',
        !size && 'Размер отсутствует',
        !priced && 'Себестоимость отсутствует',
        sold!=null && returned!=null && report?.source!=='sheets-2026' && matchesLot(row) && lotQty<sold+returned &&
          'Без привязки к партии: '+quantity.format(sold+returned-lotQty)+' шт.'
      ].filter(Boolean);
      const model = !row.omitFromProducts && modelLookup(meta.art,period);
      const name = row.omitFromProducts ? folder : model?.dirLabel || meta.modelTitle || row.name || folder;
      const articleCode = model ? model.articleCode : folder;
      const match = searchKey([folder,articleCode,name,row.art,row.name,row.bc].filter(Boolean).join(' '));
      list.push({period,org:report?.org || row.org || '',mp:report?.mp || row.mp || '',folder,name,articleCode,match,
        reportId,
        barcode:row.bc || '',color:row.omitFromProducts ? '' : color,size:row.omitFromProducts ? '' : size,
        sold,returned,net,rub,priced,issues,lotQty,reasons:returnReasons.forItem(row,returned),
        source:report?.sources?.map(source=>source.name).filter(Boolean) || []});
    }
    const rubles = value=>Number.isSafeInteger(value) ? value/100 : null;
    const reportsWithQuantities = sources.map(({report,sales})=>{
      const items = itemsByReport.get(reportKey(report));
      const counts = reportQuantities.readReport(report,items,{grossSales:rubles(sales?.gross),returns:rubles(sales?.returned)});
      return {period:window.reportPeriod(report),org:report.org || '',mp:report.mp || '',...counts,
        reasons:returnReasons.forReport(report,items,{returned:counts.returned})};
    }).filter(row=>row.period);
    const unique = values => [...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru',{numeric:true}));
    const saveKey = 'sold-good-filters';
    const fields = [
      ['year','Год',unique([window.today().slice(0,4),...[...list,...reportsWithQuantities].map(row=>row.period.slice(0,4))]).reverse()],
      ['month','Месяц',Array.from({length:12},(_,i)=>String(i+1).padStart(2,'0')),month=>labels.format(new Date('2026-'+month+'-01T00:00:00Z'))],
      ['org','Юрлицо',[]],
      ['mp','Маркетплейс',Object.keys(markets),key=>markets[key]],
      ['folder','Модель / папка',[]],
      ['color','Цвет',[]],
      ['size','Размер',[]]
    ];
    const oldReasonsOpen = root.querySelector('[data-sold-return-reasons]')?.open;
    root.innerHTML = `<div class="card"><div class="card-header"><div class="card-title">Проданные товары</div></div>
      <p class="section-hint">Журнал заполняется из отчётов маркетплейсов. Данные по моделям, цветам и размерам доступны там, где отчёт содержит товарные строки.</p>
      <div class="form-grid" data-view-filters></div>
      <div class="form-grid" data-view-filters style="margin-top:10px">
        <label>Поиск<input class="input" type="search" data-sold-search placeholder="Артикул, название или штрихкод"></label>
        <label>Сортировка<select class="select" data-sold-sort><option value="">По артикулу</option>
          ${Object.entries(quantitySorts).map(([key,[label]])=>`<option value="${key}">${label}</option>`).join('')}</select></label>
        <label><input type="checkbox" data-sold-review> На проверку <span data-sold-review-count></span></label>
      </div><div data-sold-totals></div><div data-sold-history></div></div>`;
    const filters = root.querySelector('[data-view-filters]');
    const previous = window.loadViewFilter(saveKey,{});
    const search = root.querySelector('[data-sold-search]');
    const sort = root.querySelector('[data-sold-sort]');
    const review = root.querySelector('[data-sold-review]');
    search.value = previous.query || '';
    sort.value = Object.hasOwn(quantitySorts,previous.sort) ? previous.sort : '';
    review.checked = previous.review === true;
    const controls = {};
    for (const [key,label,options,display = value=>value] of fields) {
      const field = document.createElement('label');
      field.textContent = label;
      const select = document.createElement('select');
      select.className = 'select';
      select.dataset.field = key;
      select.add(new Option('Все',''));
      for (const option of options) select.add(new Option(display(option),option));
      select.value = options.includes(previous[key]) ? previous[key] : '';
      controls[key] = select;
      field.append(select);
      filters.append(field);
    }
    const fillReferences = saved => {
      const period = controls.year.value + '-' + controls.month.value;
      const fill = (key, rows) => {
        const select = controls[key], selected = saved ? previous[key] : select.value;
        select.innerHTML = '<option value="">Все</option>' + window.getDictOptions(rows,selected);
      };
      fill('org',window.directoryRows('orgs',period));
      fill('folder',window.directoryModels(period).map(row=>({...row,name:row.art,dirLabel:window.directoryModelCaption(row)})));
      fill('color',window.directoryRows('dictColors',period));
      fill('size',window.directoryRows('dictSizes',period).map(row=>({...row,name:sizeKey(row.name)})));
    };
    fillReferences(true);
    filters.onchange = event => {
      if ([controls.year,controls.month].includes(event.target)) fillReferences(false);
      draw();
    };
    search.oninput = draw;
    sort.onchange = draw;
    review.onchange = draw;
    draw();

    function draw() {
      const values = Object.fromEntries([...filters.querySelectorAll('select')].map(select=>[select.dataset.field,select.value]));
      window.saveViewFilter(saveKey,{...values,query:search.value,sort:sort.value,review:review.checked});
      const terms = searchKey(search.value).trim().split(/\s+/).filter(Boolean);
      const scopeMatch = row=>(!values.year || row.period.startsWith(values.year)) &&
        (!values.month || row.period.endsWith(values.month)) && (!values.org || row.org===values.org) &&
        (!values.mp || row.mp===values.mp);
      const matched = list.filter(row => scopeMatch(row) && (!values.folder || row.folder===values.folder) &&
        (!values.color || window.normalizeMarketVariant(row.color,'color')===window.normalizeMarketVariant(values.color,'color')) &&
        (!values.size || row.size===values.size) && terms.every(term=>row.match.includes(term)));
      const flagged = matched.filter(row=>row.issues.length);
      root.querySelector('[data-sold-review-count]').textContent = '(' + quantity.format(flagged.length) + ')';
      const rows = review.checked ? flagged : matched;
      const metric = quantitySorts[sort.value]?.[1];
      const out = root.querySelector('[data-sold-history]');
      const total = aggregate(rows), qty = value => quantity.format(value);
      const productScope = Boolean(values.folder || values.color || values.size || terms.length || review.checked);
      const scopedReports = productScope ? [] : reportsWithQuantities.filter(scopeMatch);
      const quantityRows = scopedReports.length ? [...scopedReports,...rows.filter(row=>!row.reportId)] : rows;
      const counts = scopedReports.length ? reportQuantities.combine(quantityRows) : total;
      const reasons = returnReasons.combine(quantityRows.map(row=>row.reasons));
      const hasCounts = ['sold','returned','net'].some(key=>Number.isSafeInteger(counts[key]));
      const hasPartial = ['sold','returned','net'].some(key=>Number.isSafeInteger(counts[key]) && counts[key+'Partial']);
      const separate = scopedReports.length && ['sold','returned','net'].some(key=>counts[key]!==total[key]);
      const totalsHost = root.querySelector('[data-sold-totals]');
      const reasonsOpen = totalsHost.querySelector('[data-sold-return-reasons]')?.open ?? oldReasonsOpen;
      const reasonsTable = reasons.length ? `<details class="journal-details" data-sold-return-reasons ${reasonsOpen ? 'open' : ''}>
        <summary>Причины возвратов · ${formatQuantity(counts,'returned')} шт.</summary>
        <div class="bank-review-table"><table><thead><tr><th>Причина</th><th>Возвраты, шт.</th>
          <th>${counts.returnedPartial ? 'Доля доступного количества' : 'Доля возвратов'}</th></tr></thead>
          <tbody>${reasons.map(row=>`<tr><td>${esc(row.reason)}</td><td class="num">${qty(row.quantity)}</td>
            <td class="num">${percentage.format(row.share)} %</td></tr>`).join('')}</tbody></table></div>
        </details>` : '';
      totalsHost.innerHTML = rows.length || hasCounts ? `<div class="sold-totals">
        <span>Продано <strong>${formatQuantity(counts,'sold')}</strong></span>
        <span>Возвраты <strong>${formatQuantity(counts,'returned')}</strong></span>
        <span>После возвратов <strong>${formatQuantity(counts,'net')}</strong></span>
        <span>Себестоимость <strong>${rows.length ? formatCost(total.rub,total.unknown) : '—'}</strong></span></div>
        ${separate ? '<p class="section-hint">Итоги по количеству включают отчёты без полной разбивки по товарам.</p>' : ''}
        ${hasPartial ? '<p class="section-hint">* По доступным данным.</p>' : ''}${reasonsTable}` : '';
      out.replaceChildren();
      if (!rows.length) {
        out.textContent = review.checked ? 'По выбранным условиям позиций на проверку нет.' :
          hasCounts ? 'По этим отчётам нет разбивки по товарам.' : 'Товары по выбранным условиям не найдены.';
        return;
      }
      const group = (rows, key) => {
        const result = new Map();
        for (const row of rows) {
          const label = key(row);
          if (!result.has(label)) result.set(label,[]);
          result.get(label).push(row);
        }
        return [...result.entries()];
      };
      const folder = (title, items, render) => {
        const details = document.createElement('details');
        details.className = 'journal-details';
        const summary = document.createElement('summary');
        summary.textContent = title + ' · ' + formatQuantity(aggregate(items),'net') + ' шт. после возвратов';
        details.append(summary);
        details.ontoggle = () => {
          if (details.isConnected && details.open && details.children.length === 1) render(details,items);
        };
        return details;
      };
      for (const [year,yearItems] of group(rows,row=>row.period.slice(0,4)).sort(([a],[b])=>b.localeCompare(a))) {
        out.append(folder(year,yearItems,(yearBox,items)=>{
          for (const [period,periodItems] of group(items,row=>row.period).sort(([a],[b])=>b.localeCompare(a))) {
            yearBox.append(folder(labels.format(new Date(period+'-01T00:00:00Z')),periodItems,(monthBox,items)=>{
              const groups = group(items,row=>row.folder).map(([article,list])=>({article,list,totals:aggregate(list)}));
              groups.sort((a,b)=>(metric ? metric(b.totals)-metric(a.totals) : 0) || a.article.localeCompare(b.article,'ru'));
              for (const {article,list:productRows} of groups) {
                const {name,articleCode} = productRows[0];
                const title = window.directoryModelCaption({articleCode,dirLabel:name});
                monthBox.append(folder(title,productRows,table));
              }
            }));
          }
        }));
      }

      function table(target, items) {
        const variants = group(items,row=>JSON.stringify([row.org,row.mp,row.color,row.size,row.barcode]))
          .map(([,subset])=>({subset,total:aggregate(subset)}));
        variants.sort((a,b)=>(metric ? metric(b.total)-metric(a.total) : 0) ||
          a.subset[0].color.localeCompare(b.subset[0].color,'ru') || window.compareSkosSizes(a.subset[0].size,b.subset[0].size));
        const showIssueColumn = items.some(row=>row.issues.length);
        const showLotColumn = items.some(row=>row.lotQty);
        const rowHtml = ({subset,total})=>{
          const row = subset[0], net = total.net;
          const issues = [...new Set(subset.flatMap(item=>item.issues))];
          const sources = [...new Set(subset.flatMap(item=>item.source))];
          return `<tr><td>${esc(window.directoryName('orgs',row.org,row.period))}</td><td>${esc(markets[row.mp] || row.mp)}</td>
            <td>${esc(window.directoryName('dictColors',row.color,row.period) || '—')}</td>
            <td>${esc(window.directoryName('dictSizes',row.size,row.period) || '—')}</td><td>${esc(row.barcode || '—')}</td>
            <td class="num">${formatQuantity(total,'sold')}</td><td class="num">${formatQuantity(total,'returned')}</td>
            <td class="num">${formatQuantity(total,'net')}</td>
            <td class="num">${formatCost(total.rub,total.unknown)}</td>
            <td class="num">${!total.unknown && !total.netPartial && net > 0 ? costRub(total.rub / net) : '—'}</td>
            ${showLotColumn ? `<td class="num">${qty(subset.reduce((sum,item)=>sum+item.lotQty,0))}</td>` : ''}
            ${showIssueColumn ? `<td>${esc(issues.join(' · '))}${issues.length && sources.length ? `<details>
              <summary>Файлы отчёта (${sources.length})</summary>${sources.map(file=>`<div>${esc(file)}</div>`).join('')}</details>` : ''}</td>` : ''}</tr>`;
        };
        target.insertAdjacentHTML('beforeend',`<div class="bank-review-table"><table><thead><tr>
          <th>Аккаунт</th><th>Маркетплейс</th><th>Цвет</th><th>Размер</th><th>ШК</th>
          <th>Продано, шт.</th><th>Возврат, шт.</th><th>Итого, шт.</th><th>Себестоимость, ₽</th>
          <th>Себестоимость за шт.</th>${showLotColumn ? '<th>Продажи и возвраты по партиям, шт.</th>' : ''}${showIssueColumn ? '<th>Проверка</th>' : ''}
        </tr></thead><tbody></tbody></table></div><div data-sold-pages></div>`);
        const body = target.querySelector('tbody');
        window.paginateRows(target.querySelector('[data-sold-pages]'),variants,page=>{
          body.innerHTML = page.map(rowHtml).join('');
        });
      }
    }
  };
})();
