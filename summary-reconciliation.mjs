const rubles = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2});
const numbers = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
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
  const context = typeof secondary==='string' ? secondary : secondary &&
    [secondary.label,format(secondary.value,secondary.unit)].filter(Boolean).join(' ');
  return context ? `<small class="summary-reconcile-context">${escape(context)}</small>` : '';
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

export function renderSummaryReconciliation(container,{sections=[],coverageNote,threshold=1}={}) {
  if (!container) return;
  const tolerance = present(threshold) && threshold>=0 ? threshold : 1;
  container.classList.add('summary-reconciliation');
  container.innerHTML = `<header class="summary-reconciliation-heading">
    <h2>Честная сверка API и отчётов</h2><p>Аналитика заказов, реализация и выплаты</p></header>
    <div class="summary-reconciliation-grid">${sections.map((section,index)=>{
      const rows = section.rows || [];
      const action = typeof section.action?.onClick==='function' && section.action.label ? section.action : null;
      return `<article class="card summary-reconcile-card" data-section="${escape(section.id || index+1)}">
        <div class="summary-reconcile-heading"><h3>${escape(section.title || titles[index] || 'Сверка')}</h3>
          <div class="summary-reconcile-meta">${badge(section.status,section.statusLabel)}${action ?
            `<button class="btn summary-reconcile-action" type="button" data-reconcile-action="${index}"${action.disabled ? ' disabled' : ''}>${escape(action.label)}</button>` : ''}</div></div>
        ${section.description ? `<p class="summary-reconcile-note">${escape(section.description)}</p>` : ''}
        ${rows.length ? `<ul class="summary-reconcile-rows">${rows.map(row=>reconciliationRow(row,section,tolerance)).join('')}</ul>` :
          '<p class="summary-reconcile-note">Нет данных для выбранных фильтров.</p>'}
        ${section.note ? `<p class="summary-reconcile-note summary-reconcile-card-note">${escape(section.note)}</p>` : ''}
      </article>`;
    }).join('')}</div>
    ${coverageNote ? `<p class="summary-reconcile-note summary-reconcile-coverage">${escape(coverageNote)}</p>` : ''}`;
  for (const button of container.querySelectorAll('[data-reconcile-action]')) {
    button.addEventListener('click',sections[Number(button.dataset.reconcileAction)].action.onClick);
  }
}
