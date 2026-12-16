const marketNames = {WB:'Wildberries',OZON:'Ozon',YM:'Яндекс Маркет'};
const marketColors = {WB:'#b187f5',OZON:'#78a8f7',YM:'#68c5ab',other:'#98a6b9'};
const expenseGroups = [
  {id:'commission',label:'Комиссия',color:'#a69aed'},
  {id:'logistics',label:'Логистика',color:'#67a7e7'},
  {id:'advertising',label:'Реклама и выкупы',color:'#aab7ca'},
  {id:'other',label:'Хранение и прочее',color:'#54c6a4'}
];
const marketMetrics = [
  {key:'netRevenue',label:'Чистая выручка',color:'var(--blue-ink)'},
  {key:'marketplaceExpenses',label:'Расходы',color:'var(--muted)'},
  {key:'displayProfit',label:'Чистая прибыль',color:'var(--profit)'}
];
const moneyFormat = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',minimumFractionDigits:0,maximumFractionDigits:2});
const percentFormat = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
const escape = value=>String(value ?? '').replace(/[&<>"']/g,char=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[char]);
const known = Number.isFinite;
const amount = value=>known(value) ? moneyFormat.format(value) : '—';
const percent = value=>known(value) ? percentFormat.format(value)+' %' : '—';
const share = (value,total)=>known(value) && total>0 ? value/total*100 : null;
const cents = value=>Math.round(value*100);
const marketId = row=>row.market ?? row.id;
const marketLabel = row=>row.label || marketNames[marketId(row)];
const comparisonLine = comparison=>{
  if (!known(comparison?.delta)) return '';
  const delta = comparison.delta;
  const ratio = comparison.ratio;
  const change = (delta>0 ? '+' : '')+amount(delta);
  const changePercent = known(ratio) ? ` · ${ratio>0 ? '+' : ''}${percent(ratio)}` : '';
  return `<small class="executive-breakdown-change">К периоду сравнения ${change}${changePercent}</small>`;
};

function ring(parts,total,title,legendMoney=false,rateBase=total) {
  let offset = 0;
  const arcs = parts.filter(part=>part.value>0).map(part=>{
    const width = share(part.value,total);
    const angle = (offset+width/2)*Math.PI/50-Math.PI/2;
    const x = 60+45*Math.cos(angle), y = 60+45*Math.sin(angle);
    const rate = share(part.value,rateBase);
    const text = width>=13 && known(rate) ? `<text class="executive-ring-slice" x="${x}" y="${y}" text-anchor="middle"
      dominant-baseline="central" stroke="${part.color}">${percentFormat.format(rate)}%</text>` : '';
    const circle = `<circle cx="60" cy="60" r="45" pathLength="100" fill="none" stroke="${part.color}"
      stroke-dasharray="${width} ${100-width}" stroke-dashoffset="${-offset}"><title>${escape(part.label)} · ${amount(part.value)} · ${percent(rate)}</title></circle>`;
    offset += width;
    return {circle,text};
  });
  return `<svg class="executive-ring" viewBox="0 0 120 120" role="img" aria-label="${escape(title)}">
    <circle cx="60" cy="60" r="45" class="executive-ring-track" fill="none"/>
    <g transform="rotate(-90 60 60)">${arcs.map(arc=>arc.circle).join('')}</g>
    ${arcs.map(arc=>arc.text).join('')}
    <text class="executive-ring-total" x="60" y="61" text-anchor="middle" dominant-baseline="central">${percent(share(total,rateBase))}</text>
  </svg>${legendMoney ? ringLegend(parts,total) : ''}`;
}

function ringLegend(parts,total,baseLabel='Доля от общей суммы') {
  return `<ul class="executive-ring-legend">${parts.map(part=>`<li>
    <span><i style="--executive-swatch:${part.color}" aria-hidden="true"></i>${escape(part.label)}</span>
    <strong title="${known(total) ? baseLabel : 'Сумма'}">${amount(part.value)}${known(total) ? ` · ${percent(share(part.value,total))}` : ''}</strong>
    </li>`).join('')}</ul>`;
}

function marketShare(data,entries) {
  const title = 'Доли в чистой прибыли';
  const donut = data.marketDonuts?.netProfit;
  const note = donut?.reason==='negative' ? 'В выбранном периоде есть площадки с убытком.' :
    donut?.reason==='nonpositive' ? 'Доли доступны при положительной общей прибыли.' : 'Недостаточно данных для расчёта долей.';
  const knownParts = entries.map(entry=>({
    label:marketLabel(entry),value:entry.displayProfit,color:marketColors[marketId(entry)]
  }));
  let parts = knownParts, total = null;
  if (donut?.drawable) {
    parts = donut.parts.map(part=>({...part,label:marketLabel(part),color:marketColors[marketId(part)]}));
    total = donut.total;
  } else if (entries.length===1 && known(entries[0].profitShare) && data.company?.netProfit>0) {
    const [part] = knownParts;
    if (known(part.value) && part.value>=0 && part.value<=data.company.netProfit) {
      total = data.company.netProfit;
      parts = [part,{label:'Другие площадки',value:(cents(total)-cents(part.value))/100,color:marketColors.other}];
    }
  }
  return `<div class="executive-market-share"><h4>${title}</h4>${total>0 ?
    ring(parts,total,title,true) : `<p class="executive-breakdown-note" title="${note}">—</p>`}</div>`;
}

function marketCard(data) {
  const entries = (data.marketplaces ?? []).filter(row=>Object.hasOwn(marketNames,marketId(row))).map(row=>({
    ...row,displayProfit:Object.hasOwn(row,'displayProfit') ? row.displayProfit : row.netProfit,
    displayMargin:Object.hasOwn(row,'displayMargin') ? row.displayMargin : row.netMargin
  }));
  const values = entries.flatMap(row=>marketMetrics.map(metric=>row[metric.key])).filter(known);
  const low = Math.min(0,...values), high = Math.max(0,...values), range = high-low || 1;
  const baseline = -low/range*100;
  const bars = entries.map(entry=>{
    const rate = entry.displayMargin;
    const marginClass = known(rate) ? rate<0 ? 'badge-red' : 'badge-green' : 'badge-blue';
    const facts = marketMetrics.map(metric=>{
      const value = entry[metric.key];
      const width = known(value) ? Math.abs(value)/range*100 : 0;
      const start = known(value) ? (Math.min(0,value)-low)/range*100 : 0;
      const color = value<0 ? 'var(--loss)' : metric.color;
      return `<div class="executive-market-metric"><dt>${metric.label}</dt><dd>
        <span class="executive-market-track" style="--executive-baseline:${baseline}%" aria-hidden="true">${width ?
          `<i style="--executive-bar-color:${color};--executive-bar-from:${start}%;--executive-bar-width:${width}%"></i>` : ''}</span>
        <strong>${amount(value)}</strong></dd></div>`;
    }).join('');
    return `<li class="executive-market-entry"><div class="executive-market-heading">
      <strong><i style="--executive-swatch:${marketColors[marketId(entry)]}" aria-hidden="true"></i>${escape(marketLabel(entry))}</strong>
      <span class="badge ${marginClass}">Маржа ${percent(rate)}</span></div><dl>${facts}</dl>
      ${known(entry.profitShare) ? `<small class="executive-breakdown-change">Доля в чистой прибыли ${percent(entry.profitShare)}</small>` : ''}
      ${comparisonLine(entry.comparison?.netProfit)}</li>`;
  }).join('');
  return `<section class="card executive-breakdown" aria-labelledby="executive-market-title">
    <h3 id="executive-market-title">Эффективность площадок</h3><div class="executive-market-split">
      ${bars ? `<ul class="executive-market-entries">${bars}</ul>` : '<p class="executive-breakdown-note">—</p>'}
      ${marketShare(data,entries)}
    </div>
  </section>`;
}

function expenseComposition(expenses) {
  const source = expenses.parts ?? [];
  const total = expenses.total;
  const seenOther = new Set(expenseGroups.slice(0,3).map(group=>group.id));
  const parts = expenseGroups.map(group=>{
    const included = source.filter(part=>group.id==='other' ? !seenOther.has(part.id) : part.id===group.id);
    const value = included.length && included.every(part=>known(part.value)) ?
      included.reduce((sum,part)=>sum+cents(part.value),0)/100 : null;
    const label = group.id==='commission' && included[0]?.label ? included[0].label : group.label;
    return {...group,label,value,partial:included.some(part=>part.sourcePartial ?? part.partial)};
  });
  const complete = known(total) && parts.every(part=>known(part.value) && !part.partial) &&
    cents(total)===parts.reduce((sum,part)=>sum+cents(part.value),0);
  const drawable = complete && total>0 && parts.every(part=>part.value>=0);
  let note = '';
  if (!complete) note = 'Для расчёта долей нужна полная разбивка расходов.';
  else if (total<=0) note = 'Доли доступны при положительной сумме расходов.';
  else if (!drawable) note = 'Статьи включают отрицательные корректировки.';
  return {parts,drawable,note};
}

function expenseTrend(periods,selectedMonth) {
  const values = periods.map(row=>row?.future ? null : row?.marketplaceExpenses);
  const knownValues = values.filter(known);
  const label = 'Расходы по месяцам';
  if (!knownValues.length) return '';
  const low = Math.min(...knownValues), high = Math.max(...knownValues);
  const x = index=>10+index*220/(values.length-1 || 1);
  const y = value=>low===high ? 29 : 46-(value-low)/(high-low)*35;
  let path = '', lastKnown = false;
  for (const [index,value] of values.entries()) {
    if (known(value)) path += `${lastKnown ? 'L' : 'M'}${x(index)},${y(value)} `;
    lastKnown = known(value);
  }
  const ticks = values.map((value,index)=>known(value) ?
    `<circle cx="${x(index)}" cy="${y(value)}" r="${selectedMonth===index ? 4 : 2.5}"${periods[index].partial ? ' class="is-partial"' : ''}>
      <title>${escape(periods[index].fullLabel || periods[index].label)} · ${amount(value)} · ${percent(periods[index].expenseRate)}</title></circle>` : '').join('');
  return `<figure class="executive-expense-trend"><figcaption>${label}</figcaption>
    <svg class="executive-expense-plot" viewBox="0 0 240 54" role="img" aria-label="${label}">
      <path class="executive-expense-path" d="${path}"/>${ticks}</svg></figure>`;
}

function expenseCard(data) {
  const expenses = data.expenses ?? {}, total = expenses.total;
  const {parts,drawable,note} = expenseComposition(expenses);
  const cleanRevenue = data.current?.netRevenue;
  const title = 'Структура расходов площадок, доли от чистой выручки';
  return `<section class="card executive-breakdown" aria-labelledby="executive-expense-title">
    <h3 id="executive-expense-title">Структура затрат и удержаний МП</h3>
    <div class="executive-expense-split"><div class="executive-expense-parts">
      ${drawable ? ring(parts,total,title,false,cleanRevenue ?? null) : `<span class="executive-breakdown-note" title="${note}">—</span>`}
      ${ringLegend(parts,cleanRevenue>0 ? cleanRevenue : null,'Доля от чистой выручки')}</div>
      <div class="executive-expense-total"><span>Расходы маркетплейсов</span><strong>${amount(total)}</strong>
        <span class="badge executive-expense-rate" title="Реклама и выкупы в доле чистой выручки">ДРР ${percent(data.current?.advertisingRate)}</span>
        ${comparisonLine(data.comparison?.marketplaceExpenses)}
        ${expenseTrend(data.periods ?? [],data.selectedMonth)}</div>
    </div>
  </section>`;
}

export function renderExecutiveBreakdowns(container,data) {
  if (!container) return;
  container.classList.add('executive-breakdowns');
  container.innerHTML = `${marketCard(data)}${expenseCard(data)}`;
}
