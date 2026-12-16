const marketNames = {WB:'Wildberries',OZON:'Ozon',YM:'Яндекс Маркет'};
const marketColors = {WB:'#b187f5',OZON:'#78a8f7',YM:'#68c5ab',other:'#98a6b9'};
const expenseGroups = [
  {id:'commission',label:'Комиссия',color:'#a69aed'},
  {id:'logistics',label:'Логистика',color:'#67a7e7'},
  {id:'advertising',label:'Реклама и выкупы',color:'#aab7ca'},
  {id:'other',label:'Хранение и прочее',color:'#54c6a4'}
];
const marketMetrics = [
  {key:'netRevenue',shareKey:'revenueShare',label:'Чистая выручка',color:'var(--blue-ink)'},
  {key:'marketplaceExpenses',shareKey:'costShare',label:'Расходы',color:'var(--muted)'},
  {key:'displayProfit',shareKey:'profitShare',label:'Чистая прибыль',color:'var(--profit)'}
];
const moneyFormat = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',minimumFractionDigits:0,maximumFractionDigits:2});
const compactMoneyFormat = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',notation:'compact',maximumFractionDigits:1});
const percentFormat = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
const escape = value=>String(value ?? '').replace(/[&<>"']/g,char=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[char]);
const known = Number.isFinite;
const amount = value=>known(value) ? moneyFormat.format(value) : 'Нет данных';
const compactAmount = value=>known(value) ? (Math.abs(value)>=1000 ? compactMoneyFormat.format(value) : amount(value)) : amount(value);
const metricAmount = value=>escape(amount(value)).replace(/[\u00a0\u202f](?=\d)/g,'&nbsp;<wbr>');
const percent = value=>known(value) ? percentFormat.format(value)+' %' : 'Н/Д';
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

function ring(parts,total,title,{center = percent(share(total,total)),exactCenter = '',caption = ''} = {}) {
  let offset = 0;
  const arcs = parts.filter(part=>part.value>0).map(part=>{
    const width = share(part.value,total);
    const angle = (offset+width/2)*Math.PI/50-Math.PI/2;
    const x = 60+45*Math.cos(angle), y = 60+45*Math.sin(angle);
    const text = width>=13 ? `<text class="executive-ring-slice" x="${x}" y="${y}" text-anchor="middle"
      dominant-baseline="central" stroke="${part.color}">${percentFormat.format(width)}%</text>` : '';
    const circle = `<circle cx="60" cy="60" r="45" pathLength="100" fill="none" stroke="${part.color}"
      stroke-dasharray="${width} ${100-width}" stroke-dashoffset="${-offset}"><title>${escape(part.label)} · ${amount(part.value)} · ${percent(width)}</title></circle>`;
    offset += width;
    return {circle,text};
  });
  return `<div class="executive-ring-figure" role="img" aria-label="${escape([title,exactCenter || center,caption].filter(Boolean).join(' · '))}">
  <svg class="executive-ring" viewBox="0 0 120 120" aria-hidden="true">
    <circle cx="60" cy="60" r="45" class="executive-ring-track" fill="none"/>
    <g transform="rotate(-90 60 60)">${arcs.map(arc=>arc.circle).join('')}</g>
    ${arcs.map(arc=>arc.text).join('')}
  </svg><div class="executive-ring-center" aria-hidden="true"><strong${exactCenter ? ` title="${escape(exactCenter)}"` : ''}>${escape(center)}</strong>${caption ? `<small>${escape(caption)}</small>` : ''}</div></div>`;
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
  const exactCompanyTotal = known(data.company?.netProfit) && cents(donut?.total)===cents(data.company.netProfit);
  const note = donut?.drawable && !exactCompanyTotal ? 'Часть начислений относится к юрлицу целиком.' :
    donut?.reason==='negative' ? 'В выбранном периоде есть площадки с убытком.' :
    donut?.reason==='nonpositive' ? 'Доли доступны при положительной общей прибыли.' : 'Недостаточно данных для расчёта долей.';
  const knownParts = entries.map(entry=>({
    label:marketLabel(entry),value:entry.displayProfit,color:marketColors[marketId(entry)]
  }));
  let parts = knownParts, total = null;
  if (donut?.drawable && exactCompanyTotal) {
    parts = donut.parts.map(part=>({...part,label:marketLabel(part),color:marketColors[marketId(part)]}));
    total = donut.total;
  } else if (data.current?.market==='ALL' && !data.company?.partial && data.company?.netProfit>0 &&
      entries.every(entry=>!entry.partial && !entry.allocationEstimated && (!entry.available || known(entry.displayProfit))) &&
      knownParts.every(part=>!known(part.value) || part.value>=0) &&
      knownParts.reduce((sum,part)=>sum+(known(part.value) ? cents(part.value) : 0),0)===cents(data.company.netProfit)) {
    parts = knownParts.filter(part=>known(part.value));
    total = data.company.netProfit;
  } else if (entries.length===1 && known(entries[0].profitShare) && data.company?.netProfit>0) {
    const [part] = knownParts;
    if (known(part.value) && part.value>=0 && part.value<=data.company.netProfit) {
      total = data.company.netProfit;
      parts = [part,{label:'Другие площадки',value:(cents(total)-cents(part.value))/100,color:marketColors.other}];
    }
  }
  return `<div class="executive-market-share"><h4>${title}</h4>${total>0 ?
    ring(parts,total,title)+ringLegend(parts,total,'Доля в чистой прибыли') : `<p class="executive-breakdown-note">${note}</p>
      ${parts.some(part=>known(part.value)) ? ringLegend(parts,null) : ''}`}</div>`;
}

function marketCard(data) {
  const donut = data.marketDonuts?.netProfit;
  const profitShares = new Map(donut?.drawable && known(data.company?.netProfit) && cents(donut.total)===cents(data.company.netProfit) ? donut.parts.map(part=>[marketId(part),share(part.value,donut.total)]) : []);
  const entries = (data.marketplaces ?? []).filter(row=>Object.hasOwn(marketNames,marketId(row))).map(row=>({
    ...row,displayProfit:Object.hasOwn(row,'displayProfit') ? row.displayProfit : row.netProfit,
    displayMargin:Object.hasOwn(row,'displayMargin') ? row.displayMargin : row.netMargin,
    profitShare:profitShares.get(marketId(row)) ?? row.profitShare,
    costShare:row.partial || data.company?.partial ? null : share(row.marketplaceExpenses,data.company?.marketplaceExpenses)
  }));
  const values = entries.flatMap(row=>marketMetrics.map(metric=>row[metric.key])).filter(known);
  const low = Math.min(0,...values), high = Math.max(0,...values), range = high-low || 1;
  const baseline = -low/range*100;
  const bars = entries.map(entry=>{
    const rate = entry.displayMargin;
    const marginClass = known(rate) ? rate<0 ? 'badge-red' : 'badge-green' : 'badge-blue';
    const facts = marketMetrics.map(metric=>{
      const value = entry[metric.key];
      const portion = entry[metric.shareKey];
      const rateOfRevenue = metric.key==='marketplaceExpenses' ? entry.expenseRate : null;
      const width = known(value) ? Math.abs(value)/range*100 : 0;
      const start = known(value) ? (Math.min(0,value)-low)/range*100 : 0;
      const color = value<0 ? 'var(--loss)' : metric.color;
      return `<div class="executive-market-metric"><dt>${metric.label}</dt><dd>
        <span class="executive-market-track" style="--executive-baseline:${baseline}%" aria-hidden="true">${width ?
          `<i style="--executive-bar-color:${color};--executive-bar-from:${start}%;--executive-bar-width:${width}%"></i>` : ''}</span>
        <strong${entry.allocationEstimated && metric.key==='displayProfit' ? ' title="По доступным отчётам и пропорциональному распределению"' : ''}>${metricAmount(value)}</strong>${known(portion) ?
          `<small class="executive-market-metric-share" title="Доля в общем показателе по выбранным году, месяцу, юрлицу и схеме">${percent(portion)} доля</small>` : ''}${known(rateOfRevenue) ?
          `<small class="executive-market-metric-share">${percent(rateOfRevenue)} выручки</small>` : ''}</dd></div>`;
    }).join('');
    return `<li class="executive-market-entry"><div class="executive-market-heading">
      <strong><i style="--executive-swatch:${marketColors[marketId(entry)]}" aria-hidden="true"></i>${escape(marketLabel(entry))}</strong>
      ${known(rate) ? `<span class="badge ${marginClass}">Маржа ${percent(rate)}</span>` : ''}</div><dl>${facts}</dl>
      ${comparisonLine(entry.comparison?.netProfit)}</li>`;
  }).join('');
  return `<section class="card executive-breakdown" aria-labelledby="executive-market-title">
    <h3 id="executive-market-title">Эффективность площадок (WB / Ozon / Яндекс Маркет)</h3><div class="executive-market-split">
      ${bars ? `<ul class="executive-market-entries">${bars}</ul>` : '<p class="executive-breakdown-note">Нет отчётов за период</p>'}
      ${marketShare(data,entries)}
    </div>
  </section>`;
}

function expenseComposition(expenses) {
  const source = expenses.parts ?? [];
  const total = expenses.total;
  const seenOther = new Set(expenseGroups.slice(0,3).map(group=>group.id));
  const commission = source.find(part=>part.id==='commission');
  const combinedServices = commission?.label==='Комиссия и услуги';
  const isUnassigned = part=>part.id==='adjustment' || part.label==='Прочие услуги и корректировки';
  const isObservedOther = part=>part.id!=='unallocated' && !seenOther.has(part.id) && !(combinedServices && part.value===0) &&
    !(commission?.value==null && isUnassigned(part));
  const parts = expenseGroups.map(group=>{
    const included = source.filter(part=>group.id==='other' ? isObservedOther(part) : part.id===group.id);
    const observed = included.filter(part=>known(part.value));
    const value = observed.length ? observed.reduce((sum,part)=>sum+cents(part.value),0)/100 : null;
    const label = group.id==='commission' && combinedServices ? commission.label : group.label;
    return {...group,label,value,partial:observed.some(part=>part.sourcePartial)};
  });
  const observed = parts.filter(part=>known(part.value));
  const remaining = known(total) ? (cents(total)-observed.reduce((sum,part)=>sum+cents(part.value),0))/100 : null;
  const drawable = total>0 && !observed.some(part=>part.value<0) && remaining>=0 &&
    !(source.some(part=>known(part.value) && part.value<0) && remaining>0);
  const undivided = {label:'Расходы без разбивки',value:remaining,color:marketColors.other};
  const slices = drawable ? [...observed,...(remaining>0 ? [undivided] : [])] : [];
  return {parts,slices,undivided:drawable && remaining>0 ? undivided : null};
}

function expenseTable(parts,total,revenue) {
  return `<table class="executive-expense-table">
    <thead><tr><th scope="col">Статья</th><th scope="col">Сумма</th><th scope="col" title="Доля от чистой выручки">% выручки</th>
    <th scope="col" title="Доля от общих расходов маркетплейсов">% расходов</th></tr></thead>
    <tbody>${parts.map(part=>`<tr><th scope="row"><i style="--executive-swatch:${part.color}" aria-hidden="true"></i>${escape(part.label)}</th>
      <td${part.partial ? ' title="Сумма по отчётам с разбивкой"' : ''}>${amount(part.value)}${part.partial ? ' *' : ''}</td>
      <td>${percent(share(part.partial ? null : part.value,revenue))}</td><td>${percent(share(part.partial ? null : part.value,total))}</td></tr>`).join('')}</tbody>
  </table>`;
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
  const {parts,slices,undivided} = expenseComposition(expenses);
  const cleanRevenue = data.current?.netRevenue;
  const title = 'Структура расходов маркетплейсов';
  const caption = `ДРР ${percent(data.current?.advertisingRate)}`;
  return `<section class="card executive-breakdown executive-expense-card" aria-labelledby="executive-expense-title">
    <h3 id="executive-expense-title">Структура затрат и удержаний МП</h3>
    <div class="executive-expense-split">
      ${ring(slices,total,title,{center:compactAmount(total),exactCenter:amount(total),caption})}
      <div class="executive-expense-parts">
        ${expenseTable(parts,total,cleanRevenue)}
        ${undivided ? `<p class="executive-breakdown-note">Без разбивки ${amount(undivided.value)} · ${percent(share(undivided.value,total))} расходов</p>` : ''}
        ${comparisonLine(data.comparison?.marketplaceExpenses)}
      </div>
    </div>${expenseTrend(data.periods ?? [],data.selectedMonth)}
  </section>`;
}

export function renderExecutiveMarketplaces(container,data) {
  if (!container) return;
  container.innerHTML = marketCard(data);
}

export function renderExecutiveExpenses(container,data) {
  if (!container) return;
  container.innerHTML = expenseCard(data);
}
