const labels = {WB:'Wildberries',OZON:'Ozon',YM:'Яндекс Маркет'};
const colors = {WB:'#aa8cff',OZON:'#68a1ff',YM:'#ffc867'};
const money = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2});
const percent = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
const escape = value=>String(value ?? '').replace(/[&<>"']/g,char=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[char]);
const packMoney = value=>escape(money.format(value));
const packPercent = value=>Number.isFinite(value) ? percent.format(value)+' %' : '—';
const marketId = row=>row.market ?? row.id;
const marketLabel = row=>escape(row.label || labels[marketId(row)]);
const marketColor = row=>colors[marketId(row)];
const knownMarkets = rows=>rows.filter(row=>Object.hasOwn(labels,marketId(row)));

function profitDonut(profit,entries) {
  const reasons = {negative:'Доли доступны, когда маржинальная прибыль всех площадок неотрицательная.',
    nonpositive:'Доли доступны при положительной общей маржинальной прибыли.',
    incomplete:'Для долей нужна подтверждённая маржинальная прибыль всех площадок.'};
  const empty = `<p class="summary-chart-empty">${reasons[profit?.reason] || reasons.incomplete}</p>`;
  if (!profit?.drawable || !(profit.total>0) || !Number.isFinite(profit.total)) {
    const [entry] = entries;
    if (entries.length===1 && Number.isFinite(entry.profitShare)) {
      return '<p class="summary-chart-empty">Для диаграммы долей выберите все площадки.</p>';
    }
    return empty;
  }
  const parts = knownMarkets(profit.parts || []);
  if (!parts.length || parts.some(part=>!Number.isFinite(part.value) || part.value<0)) return empty;
  let offset = 0;
  const slices = parts.filter(part=>part.value>0).map(part=>{
    const share = part.value / profit.total * 100;
    const caption = packPercent(share);
    const angle = (offset + share / 2) * Math.PI / 50 - Math.PI / 2;
    const x = 60 + 45 * Math.cos(angle);
    const y = 60 + 45 * Math.sin(angle);
    const mark = `<circle cx="60" cy="60" r="45" pathLength="100" fill="none" stroke="${marketColor(part)}"
      stroke-width="18" stroke-dasharray="${share} ${100-share}" stroke-dashoffset="${-offset}"><title>${marketLabel(part)} · ${packMoney(part.value)} · ${caption}</title></circle>`;
    offset += share;
    const label = share >= 12 ? `<text class="summary-market-slice-share" x="${x}" y="${y}"
      text-anchor="middle" dominant-baseline="central">${caption}</text>` : '';
    return {mark,label};
  });
  return `<div class="summary-market-share-layout">
    <svg viewBox="0 0 120 120" class="summary-market-donut" role="img" aria-label="Доли площадок в маржинальной прибыли">
      <circle class="summary-market-ring" cx="60" cy="60" r="45" fill="none" stroke-width="18"/>
      <g transform="rotate(-90 60 60)">${slices.map(slice=>slice.mark).join('')}</g>
      ${slices.map(slice=>slice.label).join('')}
      <text x="60" y="61" text-anchor="middle" dominant-baseline="middle">100 %</text>
    </svg>
    <ul class="summary-market-shares">${parts.map(part=>`<li>
      <span><i style="--summary-market-color:${marketColor(part)}" aria-hidden="true"></i>${marketLabel(part)}</span>
      <strong title="${packMoney(part.value)}">${percent.format(part.value/profit.total*100)} %</strong></li>`).join('')}</ul>
  </div>`;
}

export function renderMarketChart(container,rows,donuts = {}) {
  container.classList.add('summary-market-chart');
  const entries = knownMarkets(rows).map(row=>{
    const comparison = row.comparison?.marginalProfit;
    return {...row,profit:Object.hasOwn(row,'marginalProfit') ? row.marginalProfit : row.profit,
      previousProfit:comparison?.knownPrior ? comparison.previous : null,delta:comparison?.delta,ratio:comparison?.ratio};
  });
  const known = entries.flatMap(row=>[row.profit,row.previousProfit]).filter(Number.isFinite);
  const hasComparison = entries.some(row=>Number.isFinite(row.previousProfit));
  const low = Math.min(0,...known);
  const high = Math.max(0,...known);
  const spread = high-low || 1;
  const zero = (0-low)/spread*100;
  const bar = (value,title,prior = false)=>{
    if (!Number.isFinite(value) || !value) return '';
    const offset = (Math.min(0,value)-low)/spread*100;
    const size = Math.abs(value)/spread*100;
    return `<i class="${value<0 ? 'summary-market-negative' : ''}${prior ? ' summary-market-prior' : ''}" title="${title}" style="left:${offset}%;width:${size}%"></i>`;
  };
  const compareLegend = hasComparison ? '<p class="summary-market-comparison-legend">Полосы показывают выбранный период, штриховка — период сравнения.</p>' : '';
  const bars = entries.length ? `<ul class="summary-market-bars" style="--summary-market-zero:${zero}%">
    ${entries.map(row=>{
      const available = Number.isFinite(row.profit);
      const previous = Number.isFinite(row.previousProfit);
      const negative = available && row.profit<0;
      const delta = Number.isFinite(row.delta) ? (row.delta>0 ? '+' : '')+packMoney(row.delta) : '';
      const rate = Number.isFinite(row.ratio) ? ' · '+(row.ratio>0 ? '+' : '')+percent.format(row.ratio)+' %' : '';
      const share = packPercent(row.profitShare), margin = packPercent(row.margin);
      const title = available ? `${packMoney(row.profit)} · Доля в прибыли ${share} · Маржа ${margin}` : '';
      return `<li><span>${marketLabel(row)}</span><span class="summary-market-axis${previous ? ' summary-market-axis-paired' : ''}" aria-hidden="true">
        ${bar(row.profit,title)}${bar(row.previousProfit,previous ? 'Ранее '+packMoney(row.previousProfit) : '',true)}</span>
        <div class="summary-market-values"><strong class="${negative ? 'summary-market-negative' : ''}">${available ? packMoney(row.profit)+(row.partial ? ' *' : '') : '—'}</strong>
          <small class="summary-market-ratios"><span>Доля <b>${share}</b></span><span>Маржа <b>${margin}</b></span></small>
          ${previous ? `<small>Ранее ${packMoney(row.previousProfit)}</small>` : ''}${delta ? `<small>Изменение ${delta}${rate}</small>` : ''}</div></li>`;
    }).join('')}
    </ul>` : '<p class="summary-chart-empty">Нет подтверждённой маржинальной прибыли за выбранный период.</p>';
  container.innerHTML = `<div class="summary-chart-header"><h3>Маржинальная прибыль по площадкам</h3></div>
    <div class="summary-market-layout"><div>${compareLegend}${bars}
    ${entries.some(row=>Number.isFinite(row.profit) && row.partial) ? '<p class="summary-chart-readout">* По доступным отчётам.</p>' : ''}</div>
    <div class="summary-market-donut-panel"><p class="summary-market-share-title">Доли в маржинальной прибыли</p>
    ${profitDonut(donuts.marginalProfit,entries)}</div></div>`;
}
