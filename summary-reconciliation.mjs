const rubles = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2});
const numbers = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const compactUnits = new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1});
const percentages = new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:2});
const plurals = new Intl.PluralRules('ru-RU');
const statuses = {ok:'В пределах допуска',warning:'Расхождение',missing:'Нет данных',partial:'Частично',error:'Ошибка источника'};
const titles = ['Воронка заказов по API','Цена продавца и цена реализации','Выручка по заказам и финансовым отчётам',
  'Выплаты по отчётам и балансу Ozon'];
const present = Number.isFinite;
const has = (value,key)=>Object.hasOwn(value,key);
const escape = value=>String(value ?? '').replace(/[&<>"']/g,key=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[key]));

function format(value,unit) {
  if (!present(value)) return '—';
  if (unit==='rub') return rubles.format(value);
  if (unit==='percent') return percentages.format(value/100);
  const suffix = unit==='orders' ? ' '+({one:'заказ',few:'заказа'}[plurals.select(Math.abs(value))] || 'заказов') :
    unit==='qty' ? ' шт.' : unit==='points' ? ' п. п.' : '';
  return numbers.format(value)+suffix;
}

const signed = (value,unit)=>(value>0 ? '+' : '')+format(value,unit);

function badge(status,label) {
  if (!Object.hasOwn(statuses,status)) return '';
  return `<span class="summary-reconcile-badge" data-status="${status}">${escape(label || statuses[status])}</span>`;
}

function rowStatus(row,threshold) {
  if (['missing','partial','error'].includes(row.status)) return row.status;
  if (has(row,'reference') && (!present(row.actual) || !present(row.reference))) return 'missing';
  if (present(row.deltaPercent) && Math.abs(row.deltaPercent)>threshold) return 'warning';
  return row.status || (present(row.deltaPercent) ? 'ok' : '');
}

function comparisonTracks(actual,reference) {
  if (!present(actual) || !present(reference)) return '';
  const low = Math.min(0,actual,reference), high = Math.max(0,actual,reference);
  const span = high-low || 1;
  const mark = (value,type)=>`<i class="summary-reconcile-${type}" style="--reconcile-left:${(Math.min(0,value)-low)/span*100}%;--reconcile-width:${Math.abs(value)/span*100}%"></i>`;
  return `<div class="summary-reconcile-tracks" aria-hidden="true" style="--reconcile-zero:${-low/span*100}%">
    <span>${mark(actual,'actual')}</span><span>${mark(reference,'reference')}</span></div>`;
}

function singleTrack(share) {
  return present(share) ? `<div class="summary-reconcile-share" aria-hidden="true"><i style="--reconcile-width:${Math.min(100,Math.max(0,share))}%"></i></div>` : '';
}

function secondaryValue(secondary) {
  if (secondary && typeof secondary==='object' && !present(secondary.value)) return '';
  const context = typeof secondary==='string' ? secondary : secondary &&
    [secondary.label,format(secondary.value,secondary.unit)].filter(Boolean).join(' ');
  return context ? `<small class="summary-reconcile-context">${escape(context)}</small>` : '';
}

function partialMark(value,partial) {
  return present(value) && partial ?
    '<sup class="summary-reconcile-partial" title="По доступным данным"><span aria-hidden="true">*</span><span class="summary-reconcile-sr"> по доступным данным</span></sup>' : '';
}

function stairsTable(rows) {
  const stages = rows.filter(row=>row.unit!=='percent');
  const rates = rows.filter(row=>row.unit==='percent');
  return `<table class="summary-reconcile-stairs" aria-label="Воронка заказов">
    <colgroup><col><col class="summary-stairs-qty"><col class="summary-stairs-rub"><col class="summary-stairs-rate"></colgroup>
    <thead><tr><th scope="col">Этап</th><th scope="col">Шт.</th><th scope="col">Сумма, ₽</th><th scope="col">Доля</th></tr></thead>
    <tbody>${stages.map(row=>{
      const track = present(row.share) ? `<span class="summary-reconcile-stair-track" aria-hidden="true" style="--reconcile-width:${Math.min(100,Math.max(0,row.share))}%"></span>` : '';
      return `<tr${row.detail ? ' class="summary-reconcile-detail"' : ''}>
        <th scope="row"><span>${escape(row.label)}</span>${secondaryValue(row.secondary)}${track}</th>
        <td>${format(row.actual,'number')}${partialMark(row.actual,row.status==='partial')}</td>
        <td${row.amountLabel ? ` title="${escape(row.amountLabel)}"` : ''}>${format(row.amount,'number')}${partialMark(row.amount,row.amountPartial)}</td>
        <td>${format(row.share,'percent')}</td></tr>`;
    }).join('')}</tbody>
    ${rates.length ? `<tfoot>${rates.map(row=>`<tr><th scope="row" colspan="3">${escape(row.label)}
      ${row.note ? `<small class="summary-reconcile-context">${escape(row.note)}</small>` : ''}</th>
      <td>${format(row.actual,'percent')}${partialMark(row.actual,row.status==='partial')}</td></tr>`).join('')}</tfoot>` : ''}
    </table>`;
}

function comparisonList(rows,section) {
  return `<ul class="summary-reconcile-rows summary-reconcile-comparisons">${rows.map(row=>{
    const unit = row.unit || 'rub';
    if (!has(row,'reference')) {
      return `<li class="summary-reconcile-extra"><span>${escape(row.label)}</span><strong>
        ${format(row.actual,unit)}${partialMark(row.actual,row.status==='partial')}</strong></li>`;
    }
    const actualLabel = row.actualLabel || section.actualLabel || 'По API';
    const referenceLabel = row.referenceLabel || section.referenceLabel || 'По отчётам';
    const deltaLabel = row.deltaLabel || 'Разница';
    return `<li><dl class="summary-reconcile-compare-grid">
      <div><dt>${escape(actualLabel)}</dt><dd>${format(row.actual,unit)}${partialMark(row.actual,row.actualPartial)}</dd></div>
      <div><dt>${escape(referenceLabel)}</dt><dd>${format(row.reference,unit)}${partialMark(row.reference,row.referencePartial)}</dd></div>
      <div><dt>${escape(deltaLabel)}, ₽</dt><dd>${present(row.delta) ? signed(row.delta,row.deltaUnit || unit) : '—'}${partialMark(row.delta,row.deltaPartial)}</dd></div>
      <div><dt>${escape(deltaLabel)}, %</dt><dd>${present(row.deltaPercent) ? signed(row.deltaPercent,'percent') : '—'}${partialMark(row.deltaPercent,row.deltaPartial)}</dd></div>
    </dl></li>`;
  }).join('')}</ul>`;
}

function reconciliationRow(row,section,threshold) {
  const unit = row.unit || 'rub';
  const paired = has(row,'reference');
  const status = rowStatus(row,threshold);
  const actualLabel = row.actualLabel || section.actualLabel || 'В SKOS';
  const referenceLabel = row.referenceLabel || section.referenceLabel || 'Источник для сверки';
  const share = present(row.share) ? ` <small class="summary-reconcile-rate">${format(row.share,'percent')}</small>` : '';
  const monetary = has(row,'amount') ?
    `<span class="summary-reconcile-associated"${row.amountLabel ? ` title="${escape(row.amountLabel)}"` : ''}>${format(row.amount,'rub')}</span>` : '';
  const deltaKnown = present(row.delta) || present(row.deltaPercent);
  const delta = [present(row.delta) ? signed(row.delta,row.deltaUnit || (unit==='percent' ? 'points' : unit)) : '',
    present(row.deltaPercent) ? signed(row.deltaPercent,'percent') : ''].filter(Boolean).join(' · ');
  const pairedValues = `<dl class="summary-reconcile-values">
    <div><dt><i class="summary-reconcile-key actual" aria-hidden="true"></i>${escape(actualLabel)}</dt><dd>${format(row.actual,unit)}${share}</dd></div>
    <div><dt><i class="summary-reconcile-key reference" aria-hidden="true"></i>${escape(referenceLabel)}</dt><dd>${format(row.reference,unit)}</dd></div></dl>`;
  return `<li class="summary-reconcile-row${row.detail ? ' summary-reconcile-detail' : ''}"${status ? ` data-status="${escape(status)}"` : ''}>
    <div class="summary-reconcile-row-heading"><span class="summary-reconcile-row-title">${escape(row.label)}</span>
      ${paired ? badge(status,row.statusLabel) : `<strong class="summary-reconcile-single">${format(row.actual,unit)}${share}</strong>`}</div>
    ${paired ? pairedValues+comparisonTracks(row.actual,row.reference) : singleTrack(row.share)}
    ${(!paired && status) || monetary || row.secondary ? `<div class="summary-reconcile-row-aside">
      ${secondaryValue(row.secondary)}${monetary}${!paired ? badge(status,row.statusLabel) : ''}</div>` : ''}
    ${deltaKnown ? `<p class="summary-reconcile-delta"><span>${escape(row.deltaLabel || 'Разница')}</span> <strong>${delta}</strong></p>` : ''}
    ${row.note ? `<p class="summary-reconcile-note">${escape(row.note)}</p>` : ''}</li>`;
}

function executiveOrderDonut(donut,{value:total,partial} = {}) {
  const count = present(total) ? compactUnits.format(total) : 'Н/Д';
  const residual = donut?.unresolved;
  const residualShare = residual>0 ? residual/donut.total*100 : null;
  const parts = donut ? [...donut.parts,...(residual>0 ?
    [{id:'unresolved',label:'Статус не подтверждён',value:residual,share:residualShare,partial:donut.partial}] : [])] : [];
  const shades = {redeemed:'--order-bought',open:'--order-open',cancelled:'--order-lost',unresolved:'--order-unresolved'};
  let start = 0;
  const stops = parts.map((part,index)=>{
    const end = index===parts.length-1 ? 100 : start+part.share;
    const color = `var(${shades[part.id]}) ${start}% ${end}%`;
    start = end;
    return color;
  });
  const fill = stops.length>1 ? `conic-gradient(${stops.join(',')})` : parts.length ? `var(${shades[parts[0].id]})` : '';
  const style = fill ? ` style="--order-pie:${fill}"` : '';
  const label = parts.length ? `Заказано ${format(total,'qty')}${partial ? ' по доступным данным' : ''}. ${parts.map(part=>
    `${part.label} ${format(part.value,'qty')}, ${format(part.share,'percent')}${part.partial ? ' по доступным данным' : ''}`).join('. ')}` :
    present(total) ? `Заказано ${format(total,'qty')}${partial ? ' по доступным данным' : ''}` : 'Количество заказанных единиц неизвестно';
  return `<figure class="executive-order-donut">
    <div class="executive-order-donut-ring" role="img" aria-label="${escape(label)}"${style}>
      <span class="executive-order-donut-center" aria-hidden="true">
        <strong>${count}${partialMark(total,partial)}</strong>
        <small>${donut ? `Заказано · 100%${partialMark(100,partial)}` : 'Заказано, шт.'}</small>
      </span>
    </div>
    ${residualShare!=null ? `<figcaption>Статус не подтверждён <strong>${format(residualShare,'percent')}
      ${partialMark(residualShare,donut.partial)}</strong></figcaption>` : ''}
  </figure>`;
}

export function renderExecutiveOrderFunnel(container,section) {
  if (!container || !section) return;
  const {title,rate,rows,report,api,donut} = section;
  const value = (fact,unit)=>present(fact.value) ? format(fact.value,unit)+partialMark(fact.value,fact.partial) : 'Н/Д';
  const source = (label,fact,note)=>`<div><dt title="${note}">${label}</dt><dd>${value(fact,'rub')}</dd></div>`;
  container.classList.add('executive-order-funnel');
  container.innerHTML = `<header class="executive-order-funnel-heading">
    <h2>${escape(title)}</h2>
    <span class="executive-order-funnel-badge" title="Чистый выкуп делится на число заказанных единиц за вычетом открытых и отменённых до отгрузки">
      Честный выкуп <strong>${value(rate,'percent')}</strong></span>
    </header>
    <div class="executive-order-funnel-body">
    <table class="executive-order-funnel-table" aria-label="Воронка заказов по API">
      <colgroup><col><col class="executive-order-funnel-qty"><col class="executive-order-funnel-rub"><col class="executive-order-funnel-share"></colgroup>
      <thead><tr><th scope="col">Этап</th><th scope="col">Шт.</th><th scope="col">Сумма, ₽</th>
        <th scope="col" title="Доля от заказанных единиц">Доля, %</th></tr></thead>
      <tbody>${rows.map(row=>`<tr data-stage="${escape(row.id)}">
        <th scope="row"${row.note ? ` title="${escape(row.note)}"` : ''}>
          ${row.id!=='ordered' ? '<i aria-hidden="true"></i>' : ''}<span>${escape(row.label)}</span></th>
        <td>${value(row.qty,'number')}</td><td>${value(row.money,'number')}</td>
        <td>${present(row.share) ? format(row.share,'percent')+partialMark(row.share,row.sharePartial) : 'Н/Д'}</td></tr>`).join('')}</tbody>
    </table>
    ${executiveOrderDonut(donut,rows[0]?.qty)}
    </div>
    <dl class="executive-order-funnel-sources" aria-label="Сверка выкупа">
      ${source('Реализация по закрытым финотчётам',report,'По дате продажи или возврата')}
      ${source('Чистый выкуп по API',api,'По дате заказа или отправления')}
    </dl>`;
}

export function renderSummaryReconciliation(container,{sections=[],coverageNote,threshold=1}={}) {
  if (!container) return;
  const tolerance = present(threshold) && threshold>=0 ? threshold : 1;
  container.classList.add('summary-reconciliation');
  const title = sections.some(section=>section.id==='orders') ? 'Воронка заказов (API) и сверка с отчётами' : 'Сверка источников';
  container.innerHTML = `<header class="summary-reconciliation-heading"><h2>${title}</h2></header>
    <div class="summary-reconciliation-grid">${sections.map((section,index)=>{
      const rows = section.rows || [];
      const action = typeof section.action?.onClick==='function' && section.action.label ? section.action : null;
      const compact = section.layout==='stairs' || section.layout==='comparison';
      const content = section.layout==='stairs' ? stairsTable(rows) : section.layout==='comparison' ? comparisonList(rows,section) :
        `<ul class="summary-reconcile-rows">${rows.map(row=>reconciliationRow(row,section,tolerance)).join('')}</ul>`;
      return `<article class="card summary-reconcile-card" data-section="${escape(section.id || index+1)}"${compact ? ` data-layout="${section.layout}"` : ''}>
        <div class="summary-reconcile-heading"><h3>${escape(section.title || titles[index] || 'Сверка')}</h3>
          <div class="summary-reconcile-meta">${compact ? '' : badge(section.status,section.statusLabel)}${action ?
            `<button class="btn summary-reconcile-action" type="button" data-reconcile-action="${index}"${action.disabled ? ' disabled' : ''}>${escape(action.label)}</button>` : ''}</div></div>
        ${section.description ? `<p class="summary-reconcile-note">${escape(section.description)}</p>` : ''}
        ${rows.length ? content :
          '<p class="summary-reconcile-note">Нет данных для выбранных фильтров.</p>'}
        ${section.note && !compact ? `<p class="summary-reconcile-note summary-reconcile-card-note">${escape(section.note)}</p>` : ''}
      </article>`;
    }).join('')}</div>
    ${coverageNote ? `<p class="summary-reconcile-note summary-reconcile-coverage">${escape(coverageNote)}</p>` : ''}`;
  for (const button of container.querySelectorAll('[data-reconcile-action]')) {
    button.addEventListener('click',sections[Number(button.dataset.reconcileAction)].action.onClick);
  }
}
