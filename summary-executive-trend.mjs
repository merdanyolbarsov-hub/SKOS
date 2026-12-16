import {paintPlot} from './summary-charts.mjs?v=20261217-exec-plot';

const money = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2});
const compact = new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1});
const percent = new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1});
const series = [
  {id:'grossSales',label:'Продажи до возвратов',color:'gross'},
  {id:'netRevenue',label:'Чистая выручка',color:'revenue'},
  {id:'netProfit',label:'Чистая прибыль',color:'profit'},
  {id:'netMargin',label:'Маржа',color:'margin',rate:true}
].map(item=>({...item,value:row=>row?.[item.id]}));
const returns = {id:'returns',label:'Возвраты',color:'loss'};
let renderedCount = 0;

const known = Number.isFinite;
const escape = value=>String(value ?? '').replace(/[&<>"']/g,key=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[key]));
const moneyValue = value=>known(value) ? money.format(value) : '—';
const rateValue = value=>known(value) ? percent.format(value/100) : '—';
const signed = (value,format)=>known(value) ? (value>0 ? '+' : '')+format(value).replace(/^-/,'−') : '—';
const monthName = (row,index)=>row?.fullLabel || row?.label || row?.period || `Месяц ${index+1}`;

function metricValue(row,metric) {
  const value = row?.[metric.id];
  if (!known(value)) return '—';
  if (metric.rate) return rateValue(value);
  const rate = metric.id==='grossSales' ? (value>0 ? 100 : null) : row.netRevenue>0 ? value/row.netRevenue*100 : null;
  return moneyValue(value)+(known(rate) ? ' · '+rateValue(rate) : '');
}

function trendDetail(row,prior,index) {
  const entries = [...series,returns].map(metric=>`<div class="summary-series-${metric.color}">
    <dt><i aria-hidden="true"></i>${metric.label}</dt><dd>${metricValue(row,metric)}</dd></div>`).join('');
  const profitChange = row?.comparison?.netProfit;
  const oldProfit = prior?.netProfit;
  const difference = profitChange ? profitChange.delta : known(oldProfit) && known(row?.netProfit) && !row.partial && !prior?.partial ?
    row.netProfit-oldProfit : null;
  const compare = known(oldProfit) ? `<p class="executive-trend-detail-note">${escape(monthName(prior,index))} · Прибыль ${moneyValue(oldProfit)} · Изменение ${signed(difference,moneyValue)}</p>` : '';
  return `<strong class="executive-trend-month">${escape(monthName(row,index))}</strong><dl>${entries}</dl>${compare}`;
}

function addGradients(svg,uid,width) {
  const defs = document.createElementNS('http://www.w3.org/2000/svg','defs');
  const colors = series.slice(0,3).map(item=>item.color);
  defs.innerHTML = colors.map(color=>`<linearGradient class="summary-series-${color}" id="${uid}-${color}-area"
    gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="15" y2="195">
    <stop offset="0" stop-opacity=".24"/><stop offset="1" stop-opacity=".025"/></linearGradient>
    <linearGradient class="summary-series-${color}" id="${uid}-${color}-line" gradientUnits="userSpaceOnUse" x1="0" x2="${width}" y1="0" y2="0">
    <stop offset="0" stop-opacity=".65"/><stop offset=".62" stop-opacity="1"/><stop offset="1" stop-opacity=".87"/></linearGradient>`).join('');
  svg.prepend(defs);
  for (const color of colors) {
    for (const area of svg.querySelectorAll(`.summary-series-${color} .summary-chart-area`)) area.style.fill=`url(#${uid}-${color}-area)`;
    for (const line of svg.querySelectorAll(`.summary-series-${color} .summary-chart-line`)) line.style.stroke=`url(#${uid}-${color}-line)`;
  }
}

function drawTrend(panel,periods,previousPeriods,selectedMonth,current,uid) {
  const hasData = periods.some(row=>series.some(metric=>known(metric.value(row))));
  const first = periods[0]?.label, last = periods.at(-1)?.label;
  const range = first && last ? (first===last ? first : `${first} – ${last}`) : '';
  panel.innerHTML = `<header class="executive-trend-heading"><h3 id="${uid}-title">Комплексный финансовый тренд</h3>
    ${range ? `<p>${escape(range)}</p>` : ''}</header>
    ${hasData ? `<ul class="executive-trend-legend" aria-label="Показатели графика">${series.map(metric=>
      `<li class="summary-series-${metric.color}"><i aria-hidden="true"></i>${metric.label}${metric.rate ? ' %' : ''}</li>`).join('')}</ul>` :
      '<p class="executive-trend-empty">Нет данных за период</p>'}`;
  if (!hasData) return;
  const plot = paintPlot(periods,{areas:series.slice(0,3),lines:[series[3]]});
  const stage = document.createElement('div');
  stage.className = 'executive-trend-stage';
  stage.innerHTML = `<div class="executive-trend-scroll"><div class="executive-trend-plot" style="--executive-plot-width:${plot.width}px">${plot.html}
    <div class="executive-trend-months" role="group" aria-label="Месяц на графике"
      style="inset-inline-start:${plot.left/plot.width*100}%;inset-inline-end:${plot.right/plot.width*100}%"></div></div></div>
    <div class="executive-trend-tooltip" aria-hidden="true" hidden></div>`;
  const view = stage.querySelector('.executive-trend-plot');
  const scroller = stage.querySelector('.executive-trend-scroll');
  const cursor = view.querySelector('[data-summary-cursor]');
  const picker = stage.querySelector('.executive-trend-months');
  const tooltip = stage.querySelector('.executive-trend-tooltip');
  const detail = document.createElement('div');
  detail.className = 'executive-trend-detail';
  detail.setAttribute('aria-label','Значения за выбранный месяц');
  addGradients(view.querySelector('svg'),uid,plot.width);

  const activePeriod = current?.period;
  let active = Number.isInteger(selectedMonth) && selectedMonth>=0 && selectedMonth<periods.length ? selectedMonth :
    periods.findIndex(row=>activePeriod && row?.period===activePeriod);
  if (active<0) active = Math.max(0,periods.findLastIndex(row=>!row?.future && series.some(metric=>known(metric.value(row)))));
  const selectMonth = index=>{
    tooltip.hidden = true;
    cursor.setAttribute('x',plot.x(index)-plot.spacing/2);
    buttons.forEach((button,i)=>{
      button.tabIndex = i===index ? 0 : -1;
      button.setAttribute('aria-pressed',String(i===index));
    });
    detail.innerHTML = trendDetail(periods[index],previousPeriods[index],index);
  };
  const buttons = periods.map((row,index)=>{
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label',[monthName(row,index),...[...series,returns].map(metric=>metric.label+' '+metricValue(row,metric))].join(', '));
    button.addEventListener('focus',()=>selectMonth(index));
    button.addEventListener('click',()=>selectMonth(index));
    button.addEventListener('pointerenter',event=>{
      if (event.pointerType!=='mouse') return;
      selectMonth(index);
      tooltip.innerHTML = detail.innerHTML;
      tooltip.hidden = false;
      const outer = stage.getBoundingClientRect(), inner = view.getBoundingClientRect();
      const anchor = inner.left-outer.left+plot.x(index)/plot.width*inner.width;
      const preferRight = anchor+tooltip.offsetWidth+14<=outer.width;
      tooltip.style.left = `${Math.max(4,preferRight ? anchor+9 : anchor-tooltip.offsetWidth-9)}px`;
    });
    button.addEventListener('keydown',event=>{
      const target = {ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:periods.length-1}[event.key];
      if (target==null) return;
      event.preventDefault();
      buttons[Math.min(periods.length-1,Math.max(0,target))].focus();
    });
    return button;
  });
  picker.replaceChildren(...buttons);
  picker.addEventListener('pointerleave',()=>{ tooltip.hidden = true; });
  scroller.addEventListener('scroll',()=>{ tooltip.hidden = true; },{passive:true});
  panel.append(stage,detail);
  selectMonth(active);
  requestAnimationFrame(()=>{
    if (scroller.clientWidth && scroller.scrollWidth>scroller.clientWidth) {
      scroller.scrollLeft = plot.x(active)/plot.width*view.clientWidth-scroller.clientWidth/2;
    }
  });
}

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

export function renderExecutiveTrends(container,{periods=[],previousPeriods=[],current,selectedMonth}={}) {
  if (!container) return;
  const uid = `executive-trend-${++renderedCount}`;
  const trend = document.createElement('section');
  trend.className = 'card executive-trend';
  trend.setAttribute('aria-labelledby',uid+'-title');
  drawTrend(trend,periods,previousPeriods,selectedMonth,current,uid);
  const waterfall = document.createElement('section');
  waterfall.className = 'card executive-waterfall';
  waterfall.setAttribute('aria-labelledby',uid+'-waterfall');
  const rows = current?.waterfall || [];
  const periodLabel = current?.fullLabel || current?.label;
  waterfall.innerHTML = `<header class="executive-trend-heading"><h3 id="${uid}-waterfall">Финансовая воронка</h3>
    ${periodLabel ? `<p>${escape(periodLabel)}</p>` : ''}</header>${rows.length ? waterfallMarkup(rows) : '<p class="executive-trend-empty">Нет данных за период</p>'}`;
  container.classList.add('executive-trends');
  container.replaceChildren(trend,waterfall);
}
