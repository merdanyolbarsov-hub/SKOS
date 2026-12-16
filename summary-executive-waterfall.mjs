import {cents,percent,rubles} from './summary-chart-data.mjs?v=20261218-summary-data';

const money = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2});
const compact = new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1});
const percentage = new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1});
const count = new Intl.NumberFormat('ru-RU');
const dateFormat = new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const known = Number.isFinite;
const escape = value=>String(value ?? '').replace(/[&<>"']/g,key=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[key]));
const moneyValue = value=>known(value) ? money.format(value).replace(/^-/,'−') : 'Нет данных';
const rateValue = value=>percentage.format(value/100).replace(/^-/,'−');
const signed = (value,format)=>(value>0 ? '+' : '')+format(value);

function compactWaterfall(current) {
  if (!current) return [];
  const source = new Map((current.waterfall || []).map(row=>[row.id,row]));
  const expenses = cents(current.marketplaceExpenses);
  source.set('marketplaceExpenses',{value:expenses==null ? null : rubles(-expenses || 0),partial:Boolean(current.partial)});
  const rows = [
    ['grossSales','Продажи до возвратов','total'], ['returns','Возвраты','delta'],
    ['netRevenue','Чистая выручка','total'], ['marketplaceExpenses','Расходы МП','delta'],
    ['cost','Себестоимость','delta'], ['taxAndExpenses','Налоги и расходы юрлица','delta'],
    ['netProfit','Чистая прибыль','total']
  ];
  const correction = source.get('revenueAdjustments')?.value;
  const allocationNote = 'Распределено по доступным отчётам';
  const unpricedNote = 'Себестоимость позиций без цены учтена по 0 ₽.';
  let previous = null;
  return rows.map(([id,label,kind])=>{
    const row = source.get(id);
    const value = cents(row?.value);
    const ofGrossSales = id==='grossSales' || id==='returns';
    const base = ofGrossSales ? current.grossSales : current.netRevenue;
    const from = kind==='total' ? 0 : previous;
    const to = value==null || from==null ? null : from+value;
    previous = to;
    const title = [id==='netRevenue' && known(correction) && correction!==0 ? `Корректировки выручки ${signed(correction,moneyValue)}` : '',
      current.allocationEstimated && ['taxAndExpenses','netProfit'].includes(id) ? allocationNote : '',
      current.costIncomplete && ['cost','netProfit'].includes(id) && value!=null ? unpricedNote : ''].filter(Boolean).join(' ');
    const note = id==='taxAndExpenses' ? row?.note?.split(' · ').filter(part=>part!==allocationNote).join(' · ') : '';
    return {...row,id,label,kind,value:rubles(value),share:percent(row?.value,base),
      shareBasis:ofGrossSales ? 'От продаж до возвратов' : 'От чистой выручки',from:rubles(from),to:rubles(to),title,note};
  });
}

function waterfallMarkup(rows) {
  const moves = rows.map(row=>{
    const {from,to,value} = row;
    return {row,from,to,final:row.id==='netProfit',available:known(value) && known(from) && known(to)};
  });
  const points = moves.flatMap(move=>move.available ? [move.from,move.to] : []);
  const min = Math.min(0,...points), max = Math.max(0,...points);
  const span = max-min || 1;
  const scale = value=>(value-min)/span*100;
  const axis = min<max ? `<div class="executive-waterfall-axis" aria-hidden="true"><div>
    <span>${compact.format(min)} ₽</span><span>${compact.format(max)} ₽</span></div></div>` : '';
  const connector = (move,index) => {
    const next = moves[index+1];
    return move.available && next?.available && Math.abs(move.to-(next.row.kind==='total' ? next.to : next.from))<.005 ?
      `<b style="left:${scale(move.to)}%"></b>` : '';
  };
  return `${axis}<ol class="executive-waterfall-rows" style="--executive-waterfall-zero:${scale(0)}%">
    ${moves.map((move,index)=>{
      const {row,from,to,available,final} = move;
      const type = final ? (!known(row.value) ? 'unknown' : row.value<0 ? 'loss' : 'profit') : row.kind==='total' ? 'total' : row.value<0 ? 'deduction' : 'addition';
      const value = row.kind==='delta' && known(row.value) ? signed(row.value,moneyValue) : moneyValue(row.value);
      const rate = known(row.share) ? (row.kind==='delta' ? signed(row.share,rateValue) : rateValue(row.share)) : '';
      const position = available ? scale(Math.min(from,to)) : 0;
      const width = available ? Math.abs(scale(to)-scale(from)) : 0;
      const marker = available ? `<i${width===0 ? ' class="is-zero"' : ''} style="left:${position}%;width:${width}%"></i>` : '';
      return `<li class="executive-waterfall-row${row.partial ? ' is-partial' : ''}" data-waterfall-kind="${type}" data-waterfall-step="${row.id}">
        <span class="executive-waterfall-label"${row.title ? ` title="${escape(row.title)}"` : ''}>${escape(row.label)}</span>
        <span class="executive-waterfall-track" aria-hidden="true">${marker}${connector(move,index)}</span>
        <span class="executive-waterfall-value"><strong${known(row.value) ? '' : ' class="is-unknown"'}>${value}</strong>
          ${rate ? `<small title="${row.shareBasis}">${rate}${final ? ' маржа' : ''}</small>` : ''}</span>
        ${row.note ? `<small class="executive-waterfall-note">${escape(row.note)}</small>` : ''}</li>`;
    }).join('')}</ol>`;
}

function stockMarkup(stock) {
  const share = value=>known(value) ? rateValue(value) : 'Нет данных';
  const fbo = known(stock.fbo) ? `FBO ${moneyValue(stock.fbo)}` :
    stock.fboExcluded ? 'FBO вне учёта' : stock.fboUnavailable ? 'FBO нет данных' : '';
  const transit = known(stock.transitFboShare) ? share(stock.transitFboShare) : [
    known(stock.transitQty) ? `в пути ${count.format(stock.transitQty)} шт.` : '',fbo
  ].filter(Boolean).join(' · ') || 'Нет данных';
  const date = typeof stock.date==='string' ? new Date(stock.date+'T00:00:00Z') : null;
  const period = date && known(date.valueOf()) ? `<time datetime="${escape(stock.date)}">${dateFormat.format(date)}</time>` : '';
  const scope = stock.scopeNote ? ` title="${escape(stock.scopeNote)}"` : '';
  const transitNote = `${stock.transitFboPartial ? 'Доля по доступным данным. ' : ''}Учтённые товары в пути уже входят в готовую продукцию.`;
  const badges = [
    ['Готовая продукция',share(stock.finishedShare ?? stock.fgShare)],
    ['Товары в пути / FBO',transit,` title="${transitNote}"`],
    ['Сырьё',share(stock.rawShare)]
  ];
  return `<section class="executive-waterfall-stock" aria-labelledby="summary-stock-title">
    <header><h4 id="summary-stock-title">Запасы склада и МП</h4>${period}</header>
    <strong class="executive-stock-total"${scope}>${moneyValue(stock.total)}</strong>
    <ul class="executive-stock-badges">${badges.map(([label,value,detail=''])=>
      `<li${detail}>${label} <b>${escape(value)}</b></li>`).join('')}</ul></section>`;
}

export function renderExecutiveWaterfall(container,current,stock) {
  if (!container) return;
  container.classList.add('card','executive-waterfall');
  const rows = compactWaterfall(current);
  const periodLabel = current?.fullLabel || current?.label;
  container.innerHTML = `<header class="executive-waterfall-heading"><h3 id="summary-waterfall-title">Финансовая воронка</h3>
    ${periodLabel ? `<p>${escape(periodLabel)}</p>` : ''}</header>${rows.some(row=>known(row.value)) ? waterfallMarkup(rows) : '<p class="executive-waterfall-empty">Нет отчёта за период</p>'}
    ${stock ? stockMarkup(stock) : ''}`;
}
