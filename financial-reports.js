(() => {
  'use strict';
  const num = window.num, rub = window.fmtReportRub, esc = window.esc;
  let stockPeriod = window.loadViewFilter('balanceStockMonth','');

  const usd = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'USD',minimumFractionDigits:0,maximumFractionDigits:2});
  window.renderSummaryCash = date => {
    const target = document.getElementById('summary-cash');
    target.querySelector('[data-cash-date]').textContent = 'На ' + date.split('-').reverse().join('.') + ' · по данным ДДС';
    const bankIds = new Set(window.getBankWallets(date).map(wallet=>wallet.id));
    const cashIds = new Set(window.getCashWallets(date).map(wallet=>wallet.id));
    const groups = {bank:[],cash:[],other:[]};
    for (const account of window.ddsBalancesAt(date)) {
      if (account.arch && Math.abs(account.end) < 0.005) continue;
      const key = bankIds.has(account.id) ? 'bank' : cashIds.has(account.id) ? 'cash' : 'other';
      groups[key].push(account);
    }
    target.querySelector('[data-cash-groups]').innerHTML = [
      ['bank','Банковские счета'], ['cash','Кассы'], ['other','Счета без карточки']
    ].filter(([key])=>key !== 'other' || groups[key].length).map(([key,title]) => {
      const rows = groups[key].map(account => {
        const balance = account.hasEntries ? (account.cur === 'USD' ? usd.format(account.end) : rub(account.end)) : '—';
        return `<div><dt>${esc(account.name)}${account.arch ? ' <small>Архив</small>' : ''}</dt><dd>${esc(balance)}</dd></div>`;
      }).join('');
      return `<div data-cash-group="${key}"><h3>${title}</h3>${rows ? `<dl class="kpi-breakdown">${rows}</dl>` : '<p class="kpi-sub">Нет счетов.</p>'}</div>`;
    }).join('');
  };

  window.renderOpiuTab = function () {
    const target = document.getElementById('tab-opiu');
    const fields = [['f-yr','Год'], ['f-mo','Месяц'], ['f-org','Юрлицо']];
    const selections = fields.map(([id])=>document.getElementById(id));
    const [year,month,org] = selections.map(select=>select.value || 'ALL');
    const totals = window.calcPeriodStats(year, month, org);
    target.innerHTML = `<div class="card"><div class="card-header"><div class="card-title">Отчёт о прибылях и убытках</div>
      <button type="button" class="btn" onclick="tab('exp')">Расходы и налоги</button></div>
      <div class="form-grid" data-opiu-filters style="margin-bottom:12px"></div>
      <p style="margin-bottom:12px">${window.db.mode==='FULL'?'Вся компания':'Только маркетплейсы'}. Итог рассчитан по учтённым начислениям за период.
      Связанные продажи учитываются по себестоимости партии, остальные — по себестоимости модели. Фактические поступления и оплаты смотрите в ДДС.</p>
      ${window.getOpiuRows(totals)}</div>${opiuChart(year,month,org)}`;
    const filters = target.querySelector('[data-opiu-filters]');
    selections.forEach((select,i)=>{
      const label = document.createElement('label');
      label.append(fields[i][1]);
      const dropdown = document.createElement('select');
      dropdown.className = 'select';
      dropdown.replaceChildren(...Array.from(select.options, option=>option.cloneNode(true)));
      dropdown.value = select.value;
      dropdown.onchange = () => {
        select.value = dropdown.value;
        select.dispatchEvent(new Event('change'));
        window.render();
      };
      label.append(dropdown);
      filters.append(label);
    });
  };

  window.renderBalanceTab = function () {
    const target = document.getElementById('tab-balance');
    const store = window.ensureStore(), currency = new Map(window.getCashWallets().map(wallet=>[wallet.id,wallet.cur]));
    const rate = window.getRate();
    const toRub = (id,amount) => num(amount) * (currency.get(id)==='USD' || (!currency.has(id) && /^c[3-6]$/.test(id)) ? rate : 1);
    const cash = Object.entries(window.db.initBalances || {}).reduce((sum,[id,amount])=>sum+toRub(id,amount),0) +
      (window.db.dds || []).reduce((sum,entry)=>sum+toRub(entry.wal,entry.amt),0) +
      [...window.ddsOpeningCorrections()].reduce((sum,[id,amount])=>sum+toRub(id,amount),0);
    const inventory = window.calcStockStats();
    const fbo = window.marketplaceStockAsset?.(window.today()) || 0;
    const stock = inventory.totalUsd * rate + fbo;
    const fixed = store.osList.reduce((sum,item)=>sum+(item.arch ? 0 : window.fixedAssetAmounts(item).remaining),0);
    const tax = store.taxDebts.reduce((sum,item)=>sum+num(item.debt),0);
    const assets = cash + stock + fixed;
    const rows = [
      ['Деньги по учтённым счетам и кассам',cash],
      ['Запасы, НЗП и готовая продукция',stock],
      ['Основные средства, остаточная стоимость',fixed],
      ['Итого учтённые активы',assets],
      ['Внесённые налоговые обязательства',tax],
      ['Чистые активы по учтённым статьям',assets-tax]
    ];
    target.innerHTML = `<div class="card"><div class="card-header"><div class="card-title">Управленческий баланс</div></div>
      <p style="margin-bottom:12px">Текущие учтённые остатки. Курс ${esc(rate)} ₽ за USD. В баланс входят только перечисленные статьи.</p>
      <table><thead><tr><th>Статья</th><th class="num">Сумма</th></tr></thead><tbody>
      ${rows.map(([label,value],index)=>`<tr><td>${esc(label)}</td><td class="num">${rub(value)}</td></tr>` +
        (index===1 ? [['Сырьё',inventory.rawUsd*rate],['Незавершённое производство',inventory.wipUsd*rate],['Готовая продукция',inventory.fgUsd*rate],
          ...(fbo ? [['Остатки на МП (FBO)',fbo]] : [])]
          .map(([name,value])=>`<tr><td style="padding-left:24px">${esc(name)}</td><td class="num">${rub(value)}</td></tr>`).join('') : '')).join('')}
      </tbody></table></div>
      <section class="card"><div class="card-header"><h3>Запасы на конец месяца</h3>
        <label>Месяц <input type="month" class="input" data-balance-stock-month value="${esc(stockPeriod || window.today().slice(0,7))}"></label></div>
        <div data-balance-stock-results></div></section>${chart('Состав активов', [
        {label:'Деньги',values:[cash]}, {label:'Запасы',values:[stock]}, {label:'Основные средства',values:[fixed]}
      ],['Стоимость'])}`;
    const input = target.querySelector('[data-balance-stock-month]');
    const renderStockMonth = () => {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.value)) return;
      const state = window.stockMonthState(input.value);
      target.querySelector('[data-balance-stock-results]').innerHTML = `
        <p>${state.source==='stock-sheet' ? 'Сверено по складской таблице.' : state.closedAt ? 'Остатки зафиксированы.' : 'Расчёт по внесённым операциям.'} Курс ${esc(state.rate)} ₽ за USD.</p>
        <table><thead><tr><th>Статья</th><th class="num">USD</th><th class="num">Рубли</th></tr></thead><tbody>
        ${[['Сырьё',state.rawUsd],['Незавершённое производство',state.wipUsd],['Готовая продукция',state.fgUsd],['Итого запасы',state.totalUsd]]
          .map(([label,usd])=>`<tr><td>${label}</td><td class="num">${window.fmtU(usd)}</td><td class="num">${rub(usd*state.rate)}</td></tr>`).join('')}
        </tbody></table>`;
    };
    input.onchange = () => {
      stockPeriod = input.value;
      window.saveViewFilter('balanceStockMonth',stockPeriod);
      renderStockMonth();
    };
    renderStockMonth();
  };
  function opiuChart(year, month, org) {
    const months = new Intl.DateTimeFormat('ru-RU',{month:'short',timeZone:'UTC'});
    const periods = year === 'ALL' ? [...new Set((window.db.reports || []).map(row=>window.reportPeriod(row).slice(0,4))
      .concat((window.db.expenses || []).map(row=>String(row.yr)),(window.db.taxes || []).map(row=>String(row.yr))))]
      .filter(year=>/^\d{4}$/.test(year)).sort().map(year=>[year,month,year]) :
      Array.from({length:12},(_,i)=>{
        const key = String(i+1).padStart(2,'0');
        return [year,key,months.format(new Date(year+'-'+key+'-01T00:00:00Z'))];
      });
    const data = periods.map(([year,month,label]) => {
      const stat = window.calcPeriodStats(year,month,org);
      return {label,values:[stat.rev,stat.net]};
    });
    return chart('Динамика выручки и чистой прибыли',data,['Чистая выручка','Чистая прибыль'],
      year !== 'ALL' && month !== 'ALL' ? Number(month)-1 : -1);
  }

  function chart(title, data, series, highlight = -1) {
    const maximum = Math.max(0,...data.flatMap(row=>row.values));
    const minimum = Math.min(0,...data.flatMap(row=>row.values));
    const extent = maximum - minimum;
    const chartWidth = value => (100 * Math.abs(value) / extent).toFixed(4) + '%';
    const zero = extent ? (-100 * minimum / extent).toFixed(4) + '%' : '0%';
    if (!extent) return `<div class="card finance-chart"><h3>${title}</h3><p class="section-hint">Нет ненулевых значений для графика.</p></div>`;
    return `<figure class="card finance-chart">
      <figcaption><h3>${title}</h3></figcaption>
      <div class="finance-legend">${series.map((name,index)=>`<span class="finance-key series-${index}">${name}</span>`).join('')}</div>
      <div class="finance-chart-rows">${data.map(({label,values},index)=>`<div class="finance-chart-row${index===highlight?' chosen':''}">
        <strong>${esc(label)}</strong><div class="finance-chart-bars" style="--zero:${zero}">
        ${values.map((value,seriesIndex)=>`<span class="finance-track" role="img" aria-label="${series[seriesIndex]} · ${esc(rub(value))}"
          title="${series[seriesIndex]} · ${esc(rub(value))}">
          <i class="series-${seriesIndex}${value<0?' negative':''}" style="width:${chartWidth(value)}"></i></span>`).join('')}</div>
        <span class="finance-chart-amount">${values.map(value=>`<span>${rub(value)}</span>`).join('')}</span></div>`).join('')}</div></figure>`;
  }
})();
