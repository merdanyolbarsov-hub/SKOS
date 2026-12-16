const money = new Intl.NumberFormat('ru-RU', {style:'currency',currency:'RUB',maximumFractionDigits:2});
const compact = new Intl.NumberFormat('ru-RU', {notation:'compact',maximumFractionDigits:1});
const percent = new Intl.NumberFormat('ru-RU', {style:'percent',maximumFractionDigits:1});
const points = new Intl.NumberFormat('ru-RU', {maximumFractionDigits:1});
const monthNames = ['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'];
const expenseSeries = [
  ['advertising','Реклама','advertising'],['commission','Комиссия','commission'],['logistics','Логистика','logistics'],
  ['storage','Хранение','storage'],['penalties','Штрафы','penalties'],['other','Прочие','other'],
  ['adjustment','Корректировки','adjustment']
].map(([id,label,color])=>({id,label,color}));
let chartNumber = 0;

const known = Number.isFinite;
const escape = value => String(value ?? '').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const amount = (value,rate) => !known(value) ? '—' : rate ? percent.format(value/100) : money.format(value);
const difference = (value,rate) => !known(value) ? '—' : (value>0 ? '+' : '')+
  (rate ? points.format(value)+' п. п.' : money.format(value));
const metric = (id,label,color,rate = false,share) => ({id,label,color,rate,value:row=>row?.[id],share});
const rowShare = id => row=>row?.[id];

function monthlyPart(row,id) {
  return row?.parts?.find(part=>part.id===id);
}

function chartDefinitions(data) {
  const gross = metric('grossSales','Продажи до возвратов','gross',false,row=>row?.grossSales>0 ? 100 : null);
  const revenue = metric('netRevenue','Чистая выручка','revenue',false,rowShare('netShare'));
  revenue.shareLabel = 'Выкуп по выручке';
  const returns = metric('returns','Возвраты','loss',false,rowShare('returnRate'));
  const profit = metric('marginalProfit',data.profitLabel || 'Маржинальная прибыль','profit',false,rowShare('margin'));
  const margin = metric('margin','Маржа','margin',true);
  const cost = metric('cost','Себестоимость','commission',false,rowShare('costRate'));
  const expenses = metric('marketplaceExpenses','Расходы маркетплейсов','expense',false,rowShare('expenseRate'));
  const advertisingRate = metric('advertisingRate','ДРР','rate',true);
  const stacks = expenseSeries.filter(({id})=>data.periods.some(row=>known(monthlyPart(row,id)?.value))).map(part=>{
    const labels = new Set(data.periods.map(row=>monthlyPart(row,part.id)?.label).filter(Boolean));
    const label = labels.size===1 ? labels.values().next().value : part.id==='commission' ? 'Комиссия и услуги' : part.label;
    return {...part,label,value:row=>monthlyPart(row,part.id)?.value,share:row=>monthlyPart(row,part.id)?.share};
  });
  return [
    {title:'Продажи и чистая выручка',areas:[gross,revenue],metrics:[gross,revenue,returns],
      note:'Выкуп по выручке и доля возвратов рассчитаны от продаж до возвратов.'},
    {title:'Прибыль и маржа',bars:[profit],lines:[margin],metrics:[profit,cost],
      note:'Маржа и доля себестоимости рассчитаны от чистой выручки.'},
    {title:'Расходы маркетплейсов и ДРР',stacks,bars:stacks.length ? [] : [expenses],total:expenses,lines:[advertisingRate],metrics:[expenses,advertisingRate,...stacks],
      note:'Доля расходов и ДРР рассчитаны от чистой выручки.'}
  ];
}

function bounds(values) {
  return values.reduce(([min,max],value)=>known(value) ? [Math.min(min,value),Math.max(max,value)] : [min,max],[0,0]);
}

function axes(moneyValues,rightValues) {
  const [min,max] = bounds(moneyValues), [rightMin,rightMax] = bounds(rightValues);
  const span = max-min || 1;
  const base = 10**Math.floor(Math.log10(span/4));
  const step = base*([1,2,5,10].find(factor=>factor*base>=span/4) || 10);
  let below = Math.ceil(Math.abs(min)/step), above = Math.ceil(max/step);
  if (rightMin<0) below = Math.max(below,1);
  if (rightMax>0 || below===0) above = Math.max(above,1);
  const rightStep = Math.max(below ? Math.abs(rightMin)/below : 0,above ? rightMax/above : 0,1);
  return {min:-below*step,max:above*step,step,below,above,rightStep};
}

function runs(rows,series,getX,getY) {
  const segments = [];
  let group = [];
  rows.forEach((row,index)=>{
    const value = series.value(row);
    if (known(value)) group.push({x:getX(index),y:getY(value),partial:row.partial});
    else if (group.length) { segments.push(group); group = []; }
  });
  if (group.length) segments.push(group);
  return segments;
}

function smoothPath(path) {
  return path.slice(1).reduce((line,current,i)=>{
    const before = path[i], midpoint = (before.x+current.x)/2;
    return `${line} C${midpoint},${before.y} ${midpoint},${current.y} ${current.x},${current.y}`;
  },`M${path[0].x},${path[0].y}`);
}

function shortMonth(row,index) {
  const number = Number(row?.period?.slice(5,7));
  return (monthNames[number-1] || row?.label || index+1)+(row?.partial ? '*' : '');
}

export function paintPlot(rows,definition) {
  const {areas=[],bars=[],stacks=[],lines=[],total} = definition;
  const signed = row => stacks.reduce(([negative,positive],series)=>{
    const value = series.value(row);
    return !known(value) ? [negative,positive] : [negative+Math.min(0,value),positive+Math.max(0,value)];
  },[0,0]);
  const moneyValues = rows.flatMap(row=>[...areas,...bars].map(series=>series.value(row)).concat(stacks.length ?
    [...signed(row),total?.value(row)] : []));
  const rightValues = rows.flatMap(row=>lines.map(series=>series.value(row)));
  const axis = axes(moneyValues,rightValues);
  const left = 62, right = lines.length ? 57 : 12;
  const width = Math.max(516,rows.length*35+left+right), height = 224;
  const top = 15, bottom = 195, inside = width-left-right;
  const spacing = inside/Math.max(1,rows.length), x = index=>left+spacing*(index+.5);
  const y = value=>bottom-(bottom-top)*(value-axis.min)/(axis.max-axis.min);
  const rateY = value=>y(value/axis.rightStep*axis.step);
  const floor = y(0);
  const tick = Array.from({length:axis.below+axis.above+1},(_,i)=>{
    const step = i-axis.below, v = step*axis.step, pos = y(v);
    return `<line class="summary-chart-grid${step===0 ? ' summary-chart-zero' : ''}" x1="${left}" x2="${width-right}" y1="${pos}" y2="${pos}"/>
      <text x="${left-6}" y="${pos+4}" text-anchor="end">${escape(compact.format(v))}</text>
      ${lines.length ? `<text x="${width-right+6}" y="${pos+4}">${escape(percent.format(step*axis.rightStep/100))}</text>` : ''}`;
  }).join('');
  const barWidth = Math.min(24,spacing*.54);
  const rectangle = (series,index,start,end,partial) => {
    const size = Math.abs(y(start)-y(end)), point = Math.min(y(start),y(end));
    const color = end<start && series.color==='profit' ? 'loss' : series.color;
    return `<rect class="summary-chart-bar summary-series-${color}${partial ? ' is-partial' : ''}" x="${x(index)-barWidth/2}" y="${size ? point : point-1}" width="${barWidth}" height="${size || 2}" rx="2"/>`;
  };
  const barPlot = rows.map((row,index)=>{
    if (!row) return '';
    if (!stacks.length) return bars.map(series=>{
      const value = series.value(row);
      return known(value) ? rectangle(series,index,0,value,row.partial) : '';
    }).join('');
    let positive=0,negative=0;
    const parts = stacks.map(series=>{
      const part = monthlyPart(row,series.id), value = part?.value;
      if (!known(value) || value===0) return '';
      const start = value>0 ? positive : negative;
      if (value>0) positive += value;
      else negative += value;
      return rectangle(series,index,start,start+value,row.partial || part.partial);
    }).join('');
    const value = total?.value(row);
    return parts || (known(value) ? rectangle(total,index,0,value,row.partial) : '');
  }).join('');
  const linePlot = (series,getY,filled) => runs(rows,series,x,getY).map(group=>{
    const path = smoothPath(group), first = group[0], last = group.at(-1);
    const part = group.some(point=>point.partial) ? ' is-partial' : '';
    return `<g class="summary-series-${series.color}${part}">${filled && group.length>1 ? `<path class="summary-chart-area" d="${path} L${last.x},${floor} L${first.x},${floor} Z"/>` : ''}
      ${group.length>1 ? `<path class="summary-chart-line" d="${path}"/>` : ''}
      ${group.map(point=>`<circle class="summary-chart-point${point.partial ? ' is-partial' : ''}" cx="${point.x}" cy="${point.y}" r="2.5"/>`).join('')}</g>`;
  }).join('');
  const missing = rows.map((row,index)=>{
    const series = [...areas,...bars,...stacks,...lines,...(total ? [total] : [])];
    return series.some(item=>known(item.value(row))) ? '' :
      `<line class="summary-chart-gap" x1="${x(index)-5}" x2="${x(index)+5}" y1="${floor}" y2="${floor}"/>`;
  }).join('');
  return {width,left,right,spacing,x,html:`<svg class="summary-chart-svg" viewBox="0 0 ${width} ${height}" aria-hidden="true">
      <text x="${left-5}" y="11" text-anchor="end">₽</text>${lines.length ? `<text x="${width-right+6}" y="11">%</text>` : ''}
      ${tick}${missing}<rect class="summary-chart-cursor" data-summary-cursor y="${top}" height="${bottom-top}" width="${spacing}"/>
      ${areas.map(series=>linePlot(series,y,true)).join('')}${barPlot}${lines.map(series=>linePlot(series,rateY,false)).join('')}
      ${rows.map((row,index)=>`<text x="${x(index)}" y="215" text-anchor="middle">${escape(shortMonth(row,index))}</text>`).join('')}</svg>`};
}

function fullMonth(row,index) {
  return row?.fullLabel || row?.label || row?.period || `Месяц ${index+1}`;
}

function displayMetric(series,row) {
  const value = series.value(row), share = series.share?.(row);
  return amount(value,series.rate)+(known(value) && known(share) ? ' · '+amount(share,true) : '');
}

function showMonthTooltip(tooltip,stage,view,plot,definition,row,prior,index) {
  const main = definition.metrics[0], comparison = row?.comparison?.[main.id];
  const values = definition.metrics.slice(0,3).map(series=>{
    const label = monthlyPart(row,series.id)?.label || series.label;
    const partial = row?.partial || monthlyPart(row,series.id)?.partial ||
      (row?.costIncomplete && ['marginalProfit','cost'].includes(series.id));
    return `<div><dt>${escape(label)}</dt><dd>${displayMetric(series,row)}${partial && known(series.value(row)) ? ' *' : ''}</dd></div>`;
  }).join('');
  tooltip.innerHTML = `<strong>${escape(fullMonth(row,index))}</strong><dl>${values}</dl>${known(main.value(prior)) ?
    `<p>Было ${displayMetric(main,prior)} · Изменение ${difference(comparison?.delta,main.rate)}</p>` : ''}`;
  tooltip.hidden = false;
  const area = stage.getBoundingClientRect(), chart = view.getBoundingClientRect();
  const anchor = chart.left-area.left+plot.x(index)/plot.width*chart.width;
  const left = anchor+12+tooltip.offsetWidth <= area.width-5 ? anchor+12 : anchor-12-tooltip.offsetWidth;
  tooltip.style.left = `${Math.max(5,left)}px`;
}

function readout(card,definition,row,prior,comparison,index) {
  const heading = fullMonth(row,index);
  const details = definition.metrics.map(series=>{
    const value = series.value(row), before = series.value(prior);
    const incomplete = item=>item?.partial || monthlyPart(item,series.id)?.partial ||
      (item?.costIncomplete && ['marginalProfit','margin','cost','costRate'].includes(series.id));
    const partial = incomplete(row), beforePartial = incomplete(prior);
    const compared = comparison?.[series.id];
    const label = monthlyPart(row,series.id)?.label || series.label;
    const priorLabel = monthlyPart(prior,series.id)?.label || series.label;
    const delta = compared ? compared.delta :
      (known(value) && known(before) && !partial && !beforePartial && label===priorLabel ? value-before : null);
    const share = series.share?.(row);
    const beforeShare = series.share?.(prior);
    const shareDelta = known(delta) && known(share) && known(beforeShare) ? ' · '+difference(share-beforeShare,true) : '';
    return `<div><dt>${escape(label)}${series.shareLabel && known(share) ? `<small>${series.shareLabel}</small>` : ''}</dt>
      <dd>${displayMetric(series,row)}${known(value) && partial ? ' *' : ''}</dd>
      ${prior ? `<small>Было ${displayMetric(series,prior)}${known(before) && beforePartial ? ' *' : ''} · Изменение ${difference(delta,series.rate)}${shareDelta}</small>` : ''}</div>`;
  }).join('');
  card.innerHTML = `<p class="summary-chart-readout-month">${escape(heading)}${row?.costIncomplete && definition.title==='Прибыль и маржа' ? ' · себестоимость неполная' : ''}</p>
    ${prior?.fullLabel || prior?.label ? `<p class="summary-chart-comparison-period">Сравнение · ${escape(prior.fullLabel || prior.label)}</p>` : ''}<dl>${details}</dl>`;
}

export function renderSummaryCharts(container,data,{renderMarketChart} = {}) {
  if (!container) return;
  const periods = Array.isArray(data?.periods) ? data.periods : [];
  const definitions = chartDefinitions({...data,periods});
  const interactive = [];
  container.classList.add('summary-charts');
  container.replaceChildren();
  const currentPeriod = data?.current?.period || data?.current?.id;
  let active = Number.isInteger(data?.selectedMonth) && data.selectedMonth>=0 && data.selectedMonth<periods.length ? data.selectedMonth :
    periods.findIndex(row=>currentPeriod && (row?.period===currentPeriod || row?.id===currentPeriod));
  if (active<0) active = Math.max(0,periods.findLastIndex(row=>row?.available && !row.future));
  const setActive = index => {
    active = index;
    for (const {buttons,cursor,plot,output,definition,tooltip} of interactive) {
      tooltip.hidden = true;
      buttons.forEach((button,index)=>{
        button.tabIndex = index===active ? 0 : -1;
        button.setAttribute('aria-pressed',String(index===active));
      });
      cursor.setAttribute('x',plot.x(active)-plot.spacing/2);
      const row = periods[active], prior = data?.previousPeriods?.[active] ?? null;
      readout(output,definition,row,prior,row?.comparison,active);
    }
  };
  for (const definition of definitions) {
    const heading = `summary-chart-heading-${++chartNumber}`;
    const card = document.createElement('section');
    card.className = 'summary-chart card';
    card.setAttribute('aria-labelledby',heading);
    const {title,note,areas=[],bars=[],stacks=[],lines=[]} = definition;
    const plotted = [...areas,...bars,...stacks,...lines];
    const any = periods.some(row=>plotted.some(series=>known(series.value(row))));
    card.innerHTML = `<header class="summary-chart-header"><h3 id="${heading}">${title}</h3></header>${any ?
      `<ul class="summary-chart-legend" aria-label="Ряды графика">${plotted.map(series=>
        `<li class="summary-series-${series.color}"><i aria-hidden="true"></i>${escape(series.label)}</li>`).join('')}</ul>` :
      '<p class="summary-chart-empty">Нет данных за выбранный период.</p>'}`;
    if (any) {
      const plot = paintPlot(periods,definition);
      const wrapper = document.createElement('div');
      wrapper.className = 'summary-chart-scroll';
      const stage = document.createElement('div');
      stage.className = 'summary-chart-stage';
      const tooltip = document.createElement('div');
      tooltip.className = 'summary-chart-tooltip';
      tooltip.setAttribute('aria-hidden','true');
      tooltip.hidden = true;
      const view = document.createElement('div');
      view.className = 'summary-chart-plot';
      view.style.setProperty('--chart-min-width',`${plot.width}px`);
      view.innerHTML = plot.html;
      const picker = document.createElement('div');
      picker.className = 'summary-chart-periods';
      picker.setAttribute('role','group');
      picker.setAttribute('aria-label','Месяцы · '+title);
      picker.style.insetInlineStart = `${plot.left/plot.width*100}%`;
      picker.style.insetInlineEnd = `${plot.right/plot.width*100}%`;
      const buttons = periods.map((row,index)=>{
        const button = document.createElement('button');
        button.type = 'button';
        const name = fullMonth(row,index);
        button.setAttribute('aria-label',[name,...definition.metrics.map(series=>series.label+' '+displayMetric(series,row))].join(', '));
        button.addEventListener('pointerenter',event=>{
          if (event.pointerType!=='mouse') return;
          setActive(index);
          showMonthTooltip(tooltip,stage,view,plot,definition,row,data?.previousPeriods?.[index],index);
        });
        button.addEventListener('focus',()=>setActive(index));
        button.addEventListener('click',()=>setActive(index));
        button.addEventListener('keydown',event=>{
          const target = {'ArrowLeft':index-1,'ArrowRight':index+1,'Home':0,'End':periods.length-1}[event.key];
          if (target==null) return;
          event.preventDefault();
          buttons[Math.max(0,Math.min(periods.length-1,target))].focus();
        });
        return button;
      });
      picker.replaceChildren(...buttons);
      picker.addEventListener('pointerleave',()=>{tooltip.hidden=true;});
      wrapper.addEventListener('scroll',()=>{tooltip.hidden=true;},{passive:true});
      view.append(picker);
      wrapper.append(view);
      stage.append(wrapper,tooltip);
      const output = document.createElement('div');
      output.className = 'summary-chart-readout';
      const caption = document.createElement('p');
      caption.className = 'summary-chart-note';
      caption.textContent = note;
      card.append(stage,output,caption);
      interactive.push({buttons,cursor:view.querySelector('[data-summary-cursor]'),plot,output,definition,tooltip});
    }
    container.append(card);
  }
  if (typeof renderMarketChart==='function') {
    const card = document.createElement('section');
    card.className = 'summary-chart card';
    renderMarketChart(card,data?.markets || [],data?.marketDonuts || {});
    container.append(card);
  }
  if (data?.coverageNote || periods.some(row=>row?.partial)) {
    const note = document.createElement('p');
    note.className = 'summary-chart-note summary-chart-coverage';
    note.textContent = data?.coverageNote || '* По доступным данным.';
    container.append(note);
  }
  if (periods.length) setActive(active);
}
