(() => {
  'use strict';
  const num = window.num, rub = window.fmtReportRub, esc = window.esc;
  let stockPeriod = window.loadViewFilter('balanceStockMonth','');

  window.cashAccountMark = (wallet,isCash = false) => {
    const bank = String(wallet.bank || wallet.name || '').toLocaleLowerCase('ru');
    if (isCash) return wallet.cur==='USD' ? ['usd','USD'] : ['rub','RUB'];
    if (wallet.id==='o7' || /расч[её]тн.*ооо/.test(bank) || /ооо.*скос/i.test(wallet.legalName || '')) return ['company','ООО'];
    if (/втб/.test(bank)) return ['vtb','ВТБ'];
    if (/альфа/.test(bank)) return ['alfa','Альфа'];
    if (/точк[аи]/.test(bank)) return ['tochka','Точка'];
    return ['other',wallet.cur || 'RUB'];
  };

  const monthLabel = new Intl.DateTimeFormat('ru-RU',{month:'short',timeZone:'UTC'});
  const shortRub = new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1});
  const percent = new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1});
  const asPercent = value => value == null ? '—' : percent.format(value);
  const asRub = value => value == null ? '—' : rub(value);
  const share = (value, total) => value != null && total > 0 ? value / total : null;
  const signed = (value, format) => value == null ? '—' : (value > 0 ? '+' : '') + format(value);
  const valueClass = value => value > 0 ? 'is-positive' : value < 0 ? 'is-negative' : '';
  const monthNumbers = Array.from({length:12},(_,i)=>String(i+1).padStart(2,'0'));
  const labelForMonth = period => monthLabel.format(new Date(period+'-01T00:00:00Z')).replace(/\.$/,'');
  const shiftedMonth = (period, offset) => {
    const [year,month] = period.split('-').map(Number);
    return new Date(Date.UTC(year,month-1+offset,1)).toISOString().slice(0,7);
  };

  const activeFinanceOwner = () => window.skosOrganizationArchive?.predicate(window.db)?.visible || (()=>true);
  function manualMarketplaceReference({year,month,org='ALL',market='ALL',scheme='ALL'}) {
    const visible = activeFinanceOwner();
    const scope = window.marketplaceFinanceScope;
    const aliases = new Map();
    const owner = (value,period)=>{
      if (!aliases.has(period)) aliases.set(period,scope.aggregateLegalEntities([
        ...(window.db.orgs || []),...window.directoryRows('orgs',period)
      ]));
      return aliases.get(period)(value);
    };
    const reports = (window.db.reports || []).filter(report=>visible(report?.org) && window.isManualMarketplaceReport?.(report)).map(report=>{
      const period = window.reportPeriod(report);
      return {report,period,mp:scope.marketplace(report.mp),scheme:scope.fulfillment(report.scheme)};
    }).filter(({report,period,mp,scheme:reportScheme})=>
      period && period<=window.today().slice(0,7) && (year==='ALL' || year===period.slice(0,4)) &&
      (month==='ALL' || month===period.slice(5)) && (org==='ALL' || owner(org,period)===owner(report.org,period)) &&
      (market==='ALL' || scope.marketplace(market)===mp) && (scheme==='ALL' || scope.fulfillment(scheme)===reportScheme))
      .sort((first,second)=>second.period.localeCompare(first.period));
    if (!reports.length) return '';
    const rate = new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:2});
    const markets = new Map(window.directoryMarketplaces());
    const columns = [['revenue','Выручка'],['returned','Возвраты'],['com','Комиссия и услуги'],
      ['log','Логистика'],['ads','Реклама'],['cogs','Себестоимость'],['payout','Начислено к перечислению']];
    return `<section class="card finance-panel">
      <div class="card-header"><h2 class="card-title">Ручные итоги отчётов площадок</h2></div>
      <div class="finance-scroll"><table class="finance-table" aria-label="Ручные итоги отчётов площадок">
        <thead><tr><th>Месяц</th><th>Юрлицо</th><th>Площадка</th>
          ${columns.map(([,label])=>`<th class="num">${label}</th>`).join('')}<th class="num">Выкуп вручную (%)</th></tr></thead>
        <tbody>${reports.map(({report,period,mp})=>{
          const money = window.marketplaceReportFinance(mp===report.mp ? report : {...report,mp});
          return `<tr><td>${esc(period)}</td><td>${esc(window.directoryName('orgs',report.org,period))}</td>
            <td>${esc(markets.get(mp) || mp)}</td>${columns.map(([field])=>{
              const cents = field==='payout' && !money.recorded ? null : money[field];
              return `<td class="num">${asRub(cents==null ? null : cents/100)}</td>`;
            }).join('')}
            <td class="num">${money.manualBuyoutPercent==null ? '—' : rate.format(money.manualBuyoutPercent/100)}</td></tr>`;
        }).join('')}</tbody>
      </table></div>
    </section>`;
  }
  window.manualMarketplaceReference = manualMarketplaceReference;

  function opiuCalculation(metric) {
    const less = amount=>amount==null ? null : -amount;
    const allFees = metric.marketplaceExpenses;
    const remainder = (total,part)=>total==null || part==null ? null :
      (window.reportCents(total)-window.reportCents(part))/100;
    const costs = metric.costIncomplete && !metric.costKnown ? null : metric.cost;
    const taxLabel = 'Налоги'+(metric.taxReserveMonths>0 ? ' (включая резерв 6%)' : '');
    const partial = metric.fieldPartial || {};
    const result = metric.netProfit ?? metric.profitBeforeUnallocatedCharges;
    const hasResult = Number.isFinite(metric.netProfit);
    const lines = [
      ['Продажи до возвратов',metric.grossSales,'',partial.grossSales],
      ['− Возвраты',less(metric.returns),'',partial.returns],
      ['Чистая выручка',metric.netRevenue,'wf-sub',partial.netRevenue],
      ...(!partial.advertising && metric.advertising!=null ? [
        ['− Комиссия, логистика и услуги',less(remainder(allFees,metric.advertising)),'',metric.feesIncomplete],
        ['− Реклама и выкупы',less(metric.advertising)]
      ] : [['− Расходы площадок',less(allFees),'',metric.feesIncomplete]]),
      ['После расходов площадок',metric.afterMarketplace ?? metric.partialAfterMarketplace,'wf-sub',partial.afterMarketplace],
      ['− Себестоимость чистых продаж',less(costs),'',metric.costIncomplete],
      ['Маржинальная прибыль площадок',metric.marginalProfit ?? metric.partialMarginalProfit,'wf-sub',partial.marginalProfit],
      ['− '+taxLabel,less(metric.tax)],
      ['− Расходы юрлица',less(metric.operatingExpenses)],
      [hasResult || result==null ? 'Чистая прибыль' : 'Остаток после учтённых расходов',result,'wf-tot',!hasResult || partial.netProfit]
    ];
    return lines.map(([label,value,css,incomplete],index)=>{
      const ratio = incomplete ? null : share(value,index<2 ? metric.grossSales : metric.netRevenue);
      const marker = incomplete && Number.isFinite(value) ? ' *' : '';
      return `<div class="wf-row${css ? ' '+css : ''}${css==='wf-tot' && value<0 ? ' neg' : ''}"><span>${esc(label)}</span>
        <span>${asRub(value)}${marker}${ratio==null ? '' : ' · '+asPercent(ratio)}</span></div>`;
    }).join('');
  }

  window.renderOpiuTab = () => {
    const target = document.getElementById('tab-opiu');
    const fields = [['f-yr','Год'], ['f-mo','Месяц'], ['f-org','Юрлицо / Аккаунт'], ['f-mp','Площадка МП'], ['market-scheme','Схема FBO / FBS']];
    const selections = fields.map(([id])=>document.getElementById(id));
    const [year,month,org,market,scheme] = selections.map(select=>select.value || 'ALL');
    const getFinance = window.createSummaryFinanceReader?.({org,scheme}) ||
      window.createExecutiveFinanceReader?.({org,scheme,mode:window.db.mode,bookedTaxesOnly:true}) || window.getExecutiveFinanceScope;
    const read = (yr,mo,includeLegacy=false) => {
      const selection = {year:yr,month:mo,org,market,scheme};
      const {metric:raw,legacy} = getFinance?.(selection,includeLegacy) || {};
      const combined = getFinance?.combined?.(selection);
      let metric = raw;
      if (combined) {
        const normalized = combined.fieldPartial || {};
        const profitPartial = normalized.netProfit || combined.profitProvisional || combined.coverageMissing;
        const value = key=>Object.hasOwn(combined,key) ? combined[key] : raw?.[key];
        const netProfit = profitPartial ? null : value('netProfit');
        const margin = share(netProfit,value('netRevenue'));
        metric = {...raw,...combined,
          fieldPartial:{...raw?.fieldPartial,...normalized},partial:combined.provisional,
          afterMarketplace:normalized.afterMarketplace ? null : value('afterMarketplace'),
          partialAfterMarketplace:normalized.afterMarketplace ? value('afterMarketplace') : null,
          marginalProfit:normalized.marginalProfit ? null : value('marginalProfit'),
          partialMarginalProfit:normalized.marginalProfit ? value('marginalProfit') : null,
          netProfit,profitBeforeUnallocatedCharges:profitPartial ? value('netProfit') : null,
          netMargin:margin==null ? null : margin*100,
          costKnown:Number.isFinite(combined.cost)
        };
      }
      const provisional = Boolean(metric?.taxReserveMonths || metric?.allocationEstimated || metric?.costIncomplete ||
        metric?.feesIncomplete || metric?.chargeIncomplete || metric?.fieldPartial?.netProfit);
      return {metric,legacy,stats:metric && {rev:metric.netRevenue,net:metric.netProfit ?? metric.profitBeforeUnallocatedCharges,
        margin:metric.netMargin},provisional,
        available:Boolean(metric?.available),partial:Boolean(metric?.partial),empty:Boolean(metric?.empty)};
    };
    const selected = read(year,month,true);
    const currentPeriod = window.today().slice(0,7);
    const profitLabel = 'Чистая прибыль / убыток';
    const periods = year === 'ALL' ? [...new Set((window.db.reports || []).map(row=>window.reportPeriod(row).slice(0,4))
      .concat((window.db.expenses || []).map(row=>String(row.yr)),(window.db.taxes || []).map(row=>String(row.yr))))]
      .filter(value=>/^\d{4}$/.test(value)).sort().map(value=>[value,month,value]) :
      monthNumbers.map(value=>[year,value,labelForMonth(year+'-'+value)]);
    const data = periods.map(([yr,mo,label])=>{
      const {stats,available,partial,provisional,empty} = read(yr,mo);
      const inPastOrCurrent = (mo === 'ALL' ? yr+'-01' : yr+'-'+mo) <= currentPeriod;
      return {label,stats:available ? stats : null,missing:!available && inPastOrCurrent,partial,provisional,empty,
        chosen:year !== 'ALL' && mo === month};
    });
    const annual = year === 'ALL' || month === 'ALL' ? selected : read(year,'ALL');
    const overview = annual.available ? annual.stats : null;
    const totalLabel = year === 'ALL' ? (month === 'ALL' ? 'Итого за все годы' : 'Итого за выбранный месяц по годам') : 'Итого за '+year+' год';
    const noSchemeData = scheme !== 'ALL' && !overview;
    const partial = Boolean(overview && (annual.partial || data.some(row=>row.missing)));
    const missingReport = 'Нет финансового отчёта';
    const bookedCosts = [['Амортизация',selected.legacy?.depMonth],['Списанный брак',selected.legacy?.defectRub]]
      .filter(([,value])=>Number.isFinite(value) && value!==0);
    const accrued = selected.metric?.expectedPayout;
    const accruedPartial = Boolean(selected.metric?.payoutPartial || selected.metric?.payoutComputed ||
      selected.metric?.fieldPartial?.expectedPayout || selected.metric?.coverageMissing);
    const bankReceipts = window.ddsMarketplaceReceipts({year,month,org,market,scheme});
    const rowValues = (stats,incomplete,provisional) => {
      const marker = incomplete ? ' *' : '';
      const profitMarker = incomplete || provisional ? ' *' : '';
      const margin = Number.isFinite(stats?.margin) ? stats.margin/100 : null;
      return `<td class="num">${asRub(stats?.rev)}${stats?.rev==null ? '' : marker}</td>
        <td class="num ${stats?.net < 0 ? 'is-negative' : ''}">${asRub(stats?.net)}${stats?.net==null ? '' : profitMarker}</td>
        <td class="num">${asPercent(margin)}${margin==null ? '' : profitMarker}</td>`;
    };
    target.innerHTML = `<section class="card finance-panel">
      <div class="card-header"><h2 class="card-title">Отчёт о прибылях и убытках</h2>
      <button type="button" class="btn" onclick="tab('exp')">Расходы и налоги</button></div>
      <div class="form-grid finance-filters" data-opiu-filters></div>
      </section>
      <section class="card finance-panel" aria-labelledby="opiu-dynamics">
        <div class="card-header"><h2 class="card-title" id="opiu-dynamics">Динамика чистой выручки и чистой прибыли</h2></div>
        ${noSchemeData ? '<p class="section-hint">За период нет финансовых отчётов с выбранной схемой.</p>' : `
        <div class="finance-opiu-grid">
          <figure aria-label="График динамики">
            <figcaption class="finance-legend"><span class="finance-key finance-revenue">Чистая выручка</span>
            <span class="finance-key finance-profit">${profitLabel}</span>
            <span class="finance-key finance-margin">Рентабельность</span></figcaption>
            <div class="finance-scroll">${opiuPlot(data,profitLabel)}</div>
          </figure>
          <div class="finance-scroll"><table class="finance-table" aria-label="Итоги ОПиУ по периодам">
            <thead><tr><th>${year === 'ALL' ? 'Год' : 'Месяц'}</th><th class="num">Чистая выручка (₽)</th><th class="num">Прибыль (₽)</th><th class="num">Рентаб. %</th></tr></thead>
            <tbody>${data.map(({label,stats,chosen,missing,partial,provisional,empty})=>`<tr${chosen ? ' class="finance-selected"' : ''}><th scope="row">${esc(label)}${empty ? ' · без операций по API' : ''}</th>
              ${missing ? `<td colspan="3" class="num muted">${missingReport}</td>` : rowValues(stats,partial,provisional)}</tr>`).join('')}</tbody>
            <tfoot><tr><th scope="row">${esc(totalLabel)}${partial ? ' · по доступным отчётам' : ''}</th>${rowValues(overview,partial,annual.provisional)}</tr></tfoot></table></div>
        </div>${data.some(row=>row.partial || row.provisional) || annual.partial || annual.provisional ?
          '<p class="section-hint">* Учтены доступные суммы по отчётам, себестоимости, налогам и расходам юрлица.</p>' : ''}`}</section>
      <section class="card finance-panel"><div class="card-header"><h2 class="card-title">Структура прибыли за выбранный период</h2></div>
        ${scheme==='ALL' ? window.ozonBalanceNotice?.(year,month,org,market) || '' : ''}
        ${selected.available ? `${selected.metric.partial ? '<p class="section-hint">Итог по подтверждённым финансовым отчётам.</p>' : ''}
          ${selected.metric.taxReserveMonths ? '<p class="section-hint">Резерв 6% от чистой выручки по открытым месяцам без начисленного налога.</p>' : ''}
          ${selected.metric.allocationEstimated ? '<p class="section-hint">Налоги и расходы юрлица распределены пропорционально выручке по доступным закрытым отчётам.</p>' : ''}
          ${selected.metric.costIncomplete || selected.metric.feesIncomplete ?
            '<p class="section-hint">Часть расходов или себестоимости отсутствует в отчётах. Доступный остаток отмечен звёздочкой.</p>' : ''}
          ${selected.metric.netRevenue>0 ? '<p class="section-hint">Доли продаж и возвратов от продаж до возвратов. Доли расходов и прибыли от чистой выручки.</p>' : ''}
          ${opiuCalculation(selected.metric)}` : '<p class="section-hint">За выбранный период нет подтверждённых финансовых отчётов МП.</p>'}
        ${bookedCosts.length ? `<p class="section-hint">Справочно по учёту</p>${bookedCosts.map(([label,value])=>
          `<div class="wf-row"><span>${label}</span><span>${asRub(value)}</span></div>`).join('')}` : ''}</section>
      <section class="card finance-panel"><div class="card-header"><h2 class="card-title">Выплаты маркетплейсов</h2>
        <button type="button" class="btn" onclick="tab('dds')">Открыть ДДС</button></div>
        <div class="wf-row"><span>Начислено к перечислению по финотчётам</span><span>${asRub(accrued)}${accruedPartial && Number.isFinite(accrued) ? ' *' : ''}</span></div>
        <div class="wf-row"><span>Поступило на банковские счета по ДДС</span><span>${asRub(bankReceipts)}</span></div>
        <p class="section-hint">Начисления учтены по месяцу отчёта, поступления — по дате платежа.${scheme!=='ALL' ?
          ' Схема FBO / FBS в банковских платежах не указана.' : bankReceipts==null ? ' За этот период в ДДС нет отмеченных банковских поступлений от выбранных площадок.' : ''}${
          accruedPartial && Number.isFinite(accrued) ? ' * Начисление рассчитано по доступным данным.' : ''}</p></section>`;
    target.insertAdjacentHTML('beforeend',manualMarketplaceReference({year,month,org,market,scheme}));
    const overviewHost=document.createElement('div');overviewHost.id='opiu-360';overviewHost.setAttribute('aria-live','polite');
    const legacyWrap=document.createElement('details');legacyWrap.className='card op360-legacy';
    const summary=document.createElement('summary');summary.textContent='Подробные отчёты, динамика, выплаты и прежняя сверка';legacyWrap.append(summary);
    const originalSections=[...target.children];for(const section of originalSections)legacyWrap.append(section);
    target.append(overviewHost,legacyWrap);
    const orgLabel=selections[2]?.selectedOptions?.[0]?.textContent||org;
    window.mountOpiu360?.(overviewHost,{year,month,org,orgLabel,market,scheme});

    const filters = target.querySelector('[data-opiu-filters]');
    const addFilter = (title, options, value, onChange) => {
      const label = document.createElement('label');
      label.append(title);
      const dropdown = document.createElement('select');
      dropdown.className = 'select';
      dropdown.replaceChildren(...options);
      dropdown.value = value;
      dropdown.onchange = () => onChange(dropdown.value);
      label.append(dropdown);
      filters.append(label);
    };
    selections.forEach((select,i)=>addFilter(fields[i][1],Array.from(select.options,option=>option.cloneNode(true)),select.value,value=>{
      select.value = value;
      select.dispatchEvent(new Event('change'));
    }));
  };

  function linePlot(values, x, y, css) {
    let next = 'M';
    const points = values.map((value,index)=>{
      if (value == null) { next = 'M'; return ''; }
      const point = next+x(index).toFixed(2)+' '+y(value).toFixed(2);
      next = 'L';
      return point;
    }).join(' ');
    return `<path class="${css}" d="${points}"/>`;
  }

  function opiuPlot(data, profitLabel) {
    if (!data.length) return '<p class="section-hint">Нет данных для графика.</p>';
    const values = data.flatMap(({stats})=>stats ? [stats.rev,stats.net] : []).filter(Number.isFinite);
    const margins = data.map(({stats})=>Number.isFinite(stats?.margin) ? stats.margin/100 : null);
    const upper = Math.max(0,...values), lower = Math.min(0,...values);
    const marginTop = Math.max(0.01,...margins), marginBottom = Math.min(0,...margins);
    const width = Math.max(630,data.length*52+112), left = 55, right = width-62, top = 19, bottom = 235;
    const step = (right-left)/data.length;
    const x = index => left+(index+.5)*step;
    const y = value => bottom-(bottom-top)*(value-lower)/(upper-lower || 1);
    const marginY = value => bottom-(bottom-top)*(value-marginBottom)/(marginTop-marginBottom);
    const bar = Math.min(step*.28,20);
    return `<svg class="finance-svg finance-opiu-chart" viewBox="0 0 ${width} 266" role="img" aria-label="Чистая выручка, прибыль и рентабельность по периодам">
      ${data.map(({chosen},i)=>chosen ? `<rect class="finance-mark" x="${x(i)-step/2}" y="${top}" width="${step}" height="${bottom-top}"/>` : '').join('')}
      ${[0,.25,.5,.75,1].map(f=>{
        const yy = bottom-(bottom-top)*f, value = lower+(upper-lower)*f;
        return `<line class="finance-gridline" x1="${left}" x2="${right}" y1="${yy}" y2="${yy}"/>
          <text x="${left-6}" y="${yy+4}" text-anchor="end">${esc(shortRub.format(value))}</text>
          ${margins.some(Number.isFinite) ? `<text x="${right+6}" y="${yy+4}">${esc(asPercent(marginBottom+(marginTop-marginBottom)*f))}</text>` : ''}`;
      }).join('')}
      <line class="finance-baseline" x1="${left}" x2="${right}" y1="${y(0)}" y2="${y(0)}"/>
      ${data.map(({label,stats,missing},index)=>{
        const center = x(index);
        const bars = stats ? [[stats.rev,center-bar-1,'finance-revenue'],[stats.net,center+1,stats.net < 0 ? 'finance-loss' : 'finance-profit']]
          .filter(([value])=>Number.isFinite(value))
          .map(([value,xx,css])=>`<rect class="${css}" x="${xx}" y="${Math.min(y(0),y(value))}" width="${bar}" height="${Math.abs(y(0)-y(value))}" rx="2"/>`).join('') : '';
        const title = missing ? 'Нет финансового отчёта' :
          `Чистая выручка ${asRub(stats?.rev)} · ${profitLabel} ${asRub(stats?.net)} · Рентабельность ${asPercent(margins[index])}`;
        return `<g><title>${esc(label)} · ${esc(title)}</title>
          ${bars}<text x="${center}" y="${bottom+18}" text-anchor="middle">${esc(label)}</text></g>`;
      }).join('')}
      ${linePlot(margins,x,marginY,'finance-margin')}
      ${margins.map((value,i)=>value == null ? '' : `<circle class="finance-margin finance-dot" cx="${x(i)}" cy="${marginY(value)}" r="3"><title>${esc(data[i].label)} · ${asPercent(value)}</title></circle>`).join('')}
    </svg>`;
  }

  const taxBalanceStart = '2026-01';
  const taxCategory = value => {
    const name = String(value || '').trim().toLocaleLowerCase('ru');
    return name==='взносы ип фикс. + 1%' ? 'взносы ип' : name;
  };

  window.recordedTaxCashMovements = () => {
    const store = window.ensureStore();
    const currency = new Map(window.getCashWallets().map(wallet=>[wallet.id,wallet.cur]));
    const categories = new Set([...store.dictTaxTypes.map(row=>row.name),...store.taxDebts.map(row=>row.tax),
      ...(window.db.taxes || []).map(row=>row.type)].map(taxCategory).filter(Boolean));
    const movements = [];
    const parseCents = window.skosSummaryPeriod?.parseSummaryMoney || (amount=>window.reportCents(num(amount)));
    for (const row of window.db.dds || []) {
      if (!categories.has(taxCategory(row.cat))) continue;
      const date = window.ddsOperationDate(row);
      if (!date) continue;
      const usd = row.cur==='USD' || currency.get(row.wal)==='USD';
      const amount = parseCents(row.amt);
      if (amount==null) continue;
      const cents = usd ? parseCents(amount/100*window.getAccountingRate(date.slice(0,7))) : amount;
      if (cents!=null) movements.push({date,wallet:row.wal,cents});
    }
    return movements;
  };

  function balanceValues(day,today,{store,taxPayments,taxOpening,visible}) {
    const current = day === today;
    const month = day.slice(0,7);
    const rate = window.getRate(month);
    const cash = window.ddsBalancesAt(day).filter(({id})=>visible(id)).reduce((sum,{end,cur})=>sum+end*(cur==='USD' ? rate : 1),0);
    const savedStock = !current && (store.stockMonthFacts?.[month] || store.stockClosures?.[month]);
    const inventory = savedStock || window.calcStockStats(current ? undefined : day);
    const stockRate = savedStock?.rate ?? rate;
    const fbo = window.marketplaceStockAsset ? window.marketplaceStockAsset(day) : 0;
    const activeAssets = store.osList.filter(item=>visible(item.org));
    const fixed = current ? activeAssets.reduce((sum,item)=>sum+(item.arch ? 0 : window.fixedAssetAmounts(item).remaining),0) :
      historicalFixedAssets(activeAssets,month);
    const tax = taxOpening + window.taxAccrualThrough(taxBalanceStart,month,visible) +
      taxPayments.reduce((sum,{date,cents})=>date<=day ? sum+cents : sum,0)/100;
    const stock = inventory.totalUsd*stockRate + (fbo ?? 0);
    const assets = cash + stock + (fixed ?? 0);
    const missing = [...(fbo == null ? ['остатки на МП (FBO)'] : []),
      ...(fixed == null ? ['основные средства'] : [])];
    return {cash,stock,raw:inventory.rawUsd*stockRate,wip:inventory.wipUsd*stockRate,
      fg:inventory.fgUsd*stockRate, fbo, fixed, tax, assets, net:assets-tax, missing, inventory, stockRate};
  }

  function balanceStockBreakdown(values,date,fboIncluded) {
    const stock = window.skosSummaryCharts?.buildSummaryStockData({
      date,stock:{...values.inventory,rate:values.stockRate},fboRub:values.fbo,fboIncluded
    });
    if (!stock) return '';
    const shareText = value=>value==null ? 'Нет данных' : asPercent(value/100);
    const quantity = new Intl.NumberFormat('ru-RU');
    const transit = stock.transitFboShare==null ? [
      stock.transitQty==null ? '' : `В пути ${quantity.format(stock.transitQty)} шт.`,
      stock.fboUnavailable ? 'FBO нет данных' : stock.fboExcluded ? 'FBO вне учёта' : ''
    ].filter(Boolean).join(' · ') || 'Нет данных' : shareText(stock.transitFboShare)+(stock.transitFboPartial ? ' *' : '');
    return `<ul class="finance-stock-shares" title="${esc(stock.scopeNote)}">${[
      ['Готовая продукция',shareText(stock.finishedShare)],['Сырьё',shareText(stock.rawShare)],['Товары в пути / FBO',transit]
    ].map(([label,value])=>`<li>${label} <b>${esc(value)}</b></li>`).join('')}</ul>`;
  }

  function historicalFixedAssets(items,month) {
    let total = 0;
    for (const item of items) {
      const amounts = window.fixedAssetAmounts(item);
      if (!amounts.full) continue;
      const start = String(item.assetStart || '').slice(0,7);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(start)) return null;
      if (month < start) continue;
      if (item.arch && !item.archivePeriods?.length) return null;
      if (item.archivePeriods?.some(range=>month >= range.from && (!range.to || month < range.to))) continue;
      const [year,mo] = month.split('-').map(Number), [y,m] = start.split('-').map(Number);
      const passed = Math.min(amounts.passed,(year-y)*12+mo-m+1);
      total += Math.max(0,amounts.full-amounts.monthly*passed);
    }
    return total;
  }

  window.renderBalanceTab = () => {
    const target = document.getElementById('tab-balance');
    const today = window.today(), now = today.slice(0,7);
    const first = taxBalanceStart;
    const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(stockPeriod) && stockPeriod >= first && stockPeriod <= now ? stockPeriod : now;
    const cutoff = month => month === now ? today : window.stockMonthEnd(month);
    const store = window.ensureStore(), visible = activeFinanceOwner();
    const taxPayments = window.recordedTaxCashMovements().filter(({date,wallet})=>visible(wallet) && date.slice(0,7)>=first);
    const context = {
      store,taxPayments,visible,
      taxOpening:store.taxDebts.filter(item=>visible(item.org)).reduce((sum,item)=>sum+window.reportCents(num(item.debt)),0)/100
    };
    const states = new Map();
    const get = month => {
      if (month < first || month > now) return null;
      if (!states.has(month)) states.set(month,balanceValues(cutoff(month),today,context));
      return states.get(month);
    };
    const values = get(period) || balanceValues(cutoff(period),today,context);
    const prev = get(shiftedMonth(period,-1));
    const comparable = key => key === 'stock' ? (values.fbo == null) === (prev?.fbo == null) :
      !['assets','net'].includes(key) || values.missing.join('/') === prev?.missing.join('/');
    const delta = key => values[key] == null || prev?.[key] == null || !comparable(key) ? null : values[key]-prev[key];
    const partial = key => key === 'stock' ? values.fbo == null : ['assets','net'].includes(key) && values.missing.length>0;
    const displayedSum = key => asRub(values[key])+(partial(key) ? ' *' : '');
    const displayedShare = key => asPercent(share(values[key],values.assets))+
      (values[key]!=null && values.assets>0 && values.missing.length ? ' *' : '');
    const assetChange = delta('assets');
    const cards = [
      ['assets','Активы (Итого)', assetChange!=null && prev?.assets>0 ? signed(assetChange/prev.assets,asPercent) : signed(assetChange,rub)],
      ['cash','Деньги на счетах и в кассах',displayedShare('cash')],
      ['stock','Запасы склада и МП',displayedShare('stock')],
      ['net','Чистые активы (Капитал)',displayedShare('net')]
    ];
    const rows = [
      ['cash','Деньги на счетах и в кассах'],['stock','Запасы и производство'],
      ['raw','Сырьё',true],['wip','Незавершённое производство',true],['fg','Готовая продукция',true],
      ...(values.fbo || prev?.fbo || values.fbo == null ? [['fbo','Остатки на МП (FBO)',true]] : []),
      ['fixed','Основные средства'],['assets','Итого активы'],['tax','Учтённое налоговое сальдо'],['net','Чистые активы (Капитал)']
    ];
    const series = monthNumbers.map(m=>period.slice(0,4)+'-'+m).filter(m=>m<=now).map(month=>{
      const value = get(month);
      return {label:labelForMonth(month),value:value?.net ?? null,missing:value?.missing || []};
    });
    target.innerHTML = `<section class="card finance-panel">
      <div class="card-header"><div><h2 class="card-title">Управленческий баланс</h2>
        <p class="section-hint">На ${cutoff(period).split('-').reverse().join('.')}</p></div>
        <label>Месяц <input type="month" class="input" data-balance-stock-month min="${first}" max="${now}" value="${period}"></label>
      </div>
      <div class="finance-balance-kpis">${cards.map(([key,title,badge])=>`<article class="finance-balance-kpi">
        <div class="finance-kpi-heading"><h3>${title}</h3><span class="finance-chip ${key === 'assets' ? valueClass(delta(key)) : ''}">${badge}</span></div>
        <strong>${displayedSum(key)}</strong>
        <small>${key === 'assets' ? 'К прошлому месяцу' : key === 'net' ? 'После учтённого налогового сальдо' : 'Доля в активах'}
        ${key !== 'assets' && delta(key) != null ? ` · <span class="${valueClass(delta(key))}">${signed(delta(key),rub)}</span>` : ''}</small>
        ${key==='stock' ? balanceStockBreakdown(values,cutoff(period),Boolean(store.marketplaceStockInAssets)) : ''}
      </article>`).join('')}</div>
      </section>
      <div class="finance-balance-grid"><section class="card finance-panel">
        <div class="card-header"><h2 class="card-title">Структура баланса</h2></div>
        <div class="finance-scroll"><table class="finance-table finance-balance-table"><thead><tr><th>Статья</th><th class="num">Сумма (₽)</th><th class="num">Доля (%)</th><th class="num">Изменение</th></tr></thead>
        <tbody>${rows.map(([key,label,child])=>`<tr class="${child ? 'finance-child' : ['assets','net'].includes(key) ? 'finance-total' : ''}">
          <th scope="row">${label}</th><td class="num">${displayedSum(key)}</td>
          <td class="num">${displayedShare(key)}</td>
          <td class="num ${valueClass(delta(key))}">${signed(delta(key),rub)}</td></tr>`).join('')}
        </tbody></table></div>
        ${values.missing.length ? '<p class="section-hint">* По известным данным. За этот месяц отсутствуют '+esc(values.missing.join(', '))+'.</p>' : ''}
        ${prev && !comparable('assets') ? '<p class="section-hint">Состав известных активов изменился. Сопоставимы изменения по отдельным статьям.</p>' : ''}
      </section><div class="finance-balance-aside">
        <section class="card finance-panel"><div class="card-header"><h2 class="card-title">Структура активов</h2></div>${assetDonut(values)}</section>
        <section class="card finance-panel"><div class="card-header"><h2 class="card-title">Динамика чистых активов · ${period.slice(0,4)}</h2></div>${balancePlot(series)}</section>
      </div></div>`;
    target.insertAdjacentHTML('beforeend',manualMarketplaceReference({year:period.slice(0,4),month:period.slice(5)}));
    const input = target.querySelector('[data-balance-stock-month]');
    input.onchange = () => {
      if (!input.value || !input.validity.valid) return;
      stockPeriod = input.value;
      window.saveViewFilter('balanceStockMonth',stockPeriod);
      window.render();
    };
  };

  function assetDonut(values) {
    const parts = [['Деньги',values.cash],[values.fbo == null ? 'Готовая продукция' : 'Готовая продукция и FBO',values.fg+(values.fbo ?? 0)],
      ['Сырьё',values.raw],['НЗП',values.wip],['Основные средства',values.fixed]];
    const positive = parts.reduce((sum,[,value])=>sum+Math.max(0,value),0);
    let offset = 0;
    const segments = parts.map(([label,value],i)=>{
      const size = positive ? Math.max(0,value)/positive*100 : 0;
      const gap = size === 100 ? 0 : Math.min(size*.25,1.15);
      const dash = size ? `<circle class="finance-asset-${i}" pathLength="100" cx="68" cy="68" r="51" stroke-dasharray="${size-gap} ${100-size+gap}" stroke-dashoffset="${-offset-gap/2}"><title>${label} · ${asRub(value)}</title></circle>` : '';
      offset += size;
      return dash;
    }).join('');
    return `<div class="finance-donut-layout">
      <svg class="finance-donut" viewBox="7 7 122 122" role="img" aria-label="Кольцевая диаграмма активов">
        <circle class="finance-donut-track" cx="68" cy="68" r="51"/><g transform="rotate(-90 68 68)">${segments}</g>
        <text x="68" y="67" text-anchor="middle">${esc(shortRub.format(values.assets))} ₽</text>
        <text class="finance-donut-caption" x="68" y="83" text-anchor="middle">${values.missing.length ? 'Известные активы' : 'Итого активы'}</text>
      </svg>
      <dl class="finance-donut-legend">${parts.map(([label,value],i)=>value==null ? '' : `<div><dt class="finance-key finance-asset-${i}">${label}</dt>
        <dd>${asRub(value)} <small>${asPercent(share(value,values.assets))}</small></dd></div>`).join('')}</dl></div>
      ${parts.some(([,value])=>value<0) ? '<p class="section-hint">На кольце показаны положительные остатки.</p>' : ''}`;
  }

  function balancePlot(series) {
    const amounts = series.map(row=>row.value).filter(Number.isFinite);
    if (!amounts.length) return '<p class="section-hint">Нет данных для графика.</p>';
    const min = Math.min(...amounts), max = Math.max(...amounts), range = max-min;
    const x = i => 53+i*(385/Math.max(1,series.length-1));
    const y = value => range ? 119-98*(value-min)/range : 68;
    return `<div class="finance-scroll"><svg class="finance-svg finance-balance-chart" viewBox="0 0 457 153" role="img" aria-label="Чистые активы по месяцам, в рублях">
      ${[min, ...(range ? [max] : [])].map(v=>`<line class="finance-gridline" x1="53" x2="438" y1="${y(v)}" y2="${y(v)}"/>
        <text x="48" y="${y(v)+4}" text-anchor="end">${esc(shortRub.format(v))}</text>`).join('')}
      ${series.map((row,i)=>{
        const next = series[i+1];
        return !next || row.value==null || next.value==null || row.missing.join('/')!==next.missing.join('/') ? '' :
          `<path class="finance-profit" d="M${x(i)} ${y(row.value)} L${x(i+1)} ${y(next.value)}"/>`;
      }).join('')}
      ${series.map(({label,value,missing},i)=>`<text x="${x(i)}" y="141" text-anchor="middle">${esc(label)}${missing.length ? '*' : ''}</text>
        ${value == null ? '' : `<circle class="finance-profit finance-dot" cx="${x(i)}" cy="${y(value)}" r="3"><title>${esc(label)} · ${asRub(value)}${missing.length ? ' · по известным данным' : ''}</title></circle>`}`).join('')}
    </svg></div>
    ${series.some(row=>row.missing.length) ? '<p class="section-hint">* По известным данным. Линия соединяет месяцы с одинаковым набором данных.</p>' : ''}`;
  }
})();
