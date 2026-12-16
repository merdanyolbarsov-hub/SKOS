const money = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2});
const compact = new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1});
const percent = new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1});
const known = Number.isFinite;
const escape = value=>String(value ?? '').replace(/[&<>"']/g,key=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[key]));
const moneyValue = value=>known(value) ? money.format(value) : '—';
const rateValue = value=>known(value) ? percent.format(value/100) : '—';
const signed = (value,format)=>known(value) ? (value>0 ? '+' : '')+format(value).replace(/^-/,'−') : '—';

function waterfallMarkup(rows) {
  const lastTotal = rows.findLastIndex(row=>row.kind==='total');
  const moves = rows.map((row,index)=>{
    const to = row.to ?? row.running ?? (row.kind==='total' ? row.value : null);
    const from = row.kind==='total' ? 0 : row.from ?? (known(to) && known(row.value) ? to-row.value : null);
    return {row,from,to,final:index===lastTotal,available:known(row.value) && known(from) && known(to)};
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
      const type = final ? (row.value<0 ? 'loss' : 'profit') : row.kind==='total' ? 'total' : row.value<0 ? 'deduction' : 'addition';
      const value = row.kind==='delta' ? signed(row.value,moneyValue) : moneyValue(row.value);
      const rate = row.kind==='delta' ? signed(row.share,rateValue) : rateValue(row.share);
      const position = available ? scale(Math.min(from,to)) : 0;
      const width = available ? Math.abs(scale(to)-scale(from)) : 0;
      const marker = available ? `<i${width===0 ? ' class="is-zero"' : ''} style="left:${position}%;width:${width}%"></i>` : '';
      return `<li class="executive-waterfall-row${row.partial ? ' is-partial' : ''}" data-waterfall-kind="${type}">
        <span class="executive-waterfall-label">${escape(row.label)}</span>
        <span class="executive-waterfall-track" aria-hidden="true">${marker}${connector(move,index)}</span>
        <span class="executive-waterfall-value"><strong>${value}</strong>
          <small>${rate}${final && known(row.share) ? ' маржа' : ''}</small></span>
        ${row.note ? `<small class="executive-waterfall-note">${escape(row.note)}</small>` : ''}</li>`;
    }).join('')}</ol>`;
}

export function renderExecutiveWaterfall(container,current) {
  if (!container) return;
  container.classList.add('card','executive-waterfall');
  const rows = current?.waterfall || [];
  const periodLabel = current?.fullLabel || current?.label;
  container.innerHTML = `<header class="executive-waterfall-heading"><h3 id="summary-waterfall-title">Финансовая воронка</h3>
    ${periodLabel ? `<p>${escape(periodLabel)}</p>` : ''}</header>${rows.length ? waterfallMarkup(rows) : '<p class="executive-waterfall-empty">Нет данных за период</p>'}`;
}
