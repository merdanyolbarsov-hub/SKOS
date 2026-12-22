const ru=new Intl.NumberFormat('ru-RU'), money=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}), per=new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:2});
const n=x=>Number.isFinite(x)?ru.format(x):'—', rub=x=>Number.isFinite(x)?money.format(x):'—', pc=(x,y)=>Number.isFinite(x)&&y>0?per.format(x/y):'—';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shops={'3382282':'ООО «СКОС»','189791':'MSKOS FASHION','721932':'KEMOFF'};
const dateTime=s=>s?new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(new Date(s)):'—';
export const orderLabels={assembly:'Ожидает сборки',dispatch:'Ожидает отгрузки',transit:'В пути к покупателю',pickup:'Ждёт покупателя в ПВЗ',delivered:'Доставлено',cancelled:'Отменено / невыкуп',other:'Другой статус',buyout:'Подтверждённый выкуп',refund:'Возврат денег после выкупа'};
export const warehouseLabels={reportedTotal:'Всего товаров по отчёту Ozon',available:'Доступно к продаже',preparing:'Готовят к продаже',checking:'Проходит проверку',supplyDraft:'Ожидает отгрузки поставки',supplyTransit:'Едет на склад Ozon',transfer:'Между складами Ozon',buyerTransit:'Доставляют покупателям (FBO)',customerReturnTransit:'Возврат от покупателя на склад',markingRemoval:'Маркировка: ожидает вывоза',markingDocs:'Маркировка: ждёт УПД',expiring:'Истекает срок годности',defectSupply:'Брак с поставки',defectStock:'Брак со стока',excess:'Излишки к вывозу',removalPrepare:'Готовят к вывозу',removalReady:'Готово к вывозу',returnSeller:'Возвращается нам со склада'};
export const returnLabels={retWarehouse:'Реестр: на складе Ozon',retToWarehouse:'Едет на склад Ozon',retAwait:'Ожидает отправки',retToSeller:'Едет к нам',retPickup:'Ожидает в ПВЗ для нас',retReceived:'Получено сотрудниками',retSearch:'Ozon ищет товар',retWrittenOff:'Списано Ozon',retDisposalWait:'Ожидает утилизации',retDisposed:'Утилизировано',retOther:'Другой статус'};
export function selectDetailRows(snapshots,kind,range,stage){
 const scope=snapshots.filter(s=>s.kind===kind&&(range.shop==='ALL'||range.shop===s.shop));
 const rows=[];
 for(const s of scope)for(const r of s.rows) {
  if(stage&&r[1]!==stage)continue;
  if(kind==='orders'&&(r[0]<range.from||r[0]>range.through))continue;
  rows.push({shop:s.shop,day:r[0],stage:r[1],sku:r[2],article:r[3],title:r[4],qty:r[5],cents:r[6],location:r[7],reason:r[8]});
 }
 return {rows,scope};
}
export function sumDetail(rows){
 let qty=0,cents=0,missing=0;
 for(const r of rows){qty+=r.qty;if(r.cents===null)missing+=r.qty;else cents+=r.cents;}
 return {qty,amount:qty===missing&&qty>0?null:cents/100,missing};
}
export function reasonsFor(rows){
 const m=new Map();
 for(const r of rows){const reason=r.reason||'Без детализации';m.set(reason,(m.get(reason)||0)+r.qty);}
 return [...m].sort((a,b)=>b[1]-a[1]).map(([label,qty])=>({label,qty}));
}
const sizeOf=article=>/(?:^|\s)([2-9]X[Ll]|X{1,5}L|XS|S|M|L|[2-6]\d|[2-9]ХЛ|Х{1,5}Л)\s*$/iu.exec(article)?.[1]?.toUpperCase()||'—';
const val=(a)=>!a?'—':rub(a.amount)+(a.missing?' · '+n(a.missing)+' шт. без цены':'');
function aggregateRows(rows){
 const keys=new Map();
 for(const r of rows){
  const k=JSON.stringify([r.shop,r.sku,r.article,r.title,r.location,r.reason]);
  let a=keys.get(k);
  if(!a){a={...r,qty:0,cents:0,missing:0};keys.set(k,a);}
  a.qty+=r.qty;if(r.cents===null)a.missing+=r.qty;else a.cents+=r.cents;
 }
 return [...keys.values()].sort((a,b)=>b.qty-a.qty||a.article.localeCompare(b.article,'ru'));
}
const icon=(name)=>({assembly:'01',dispatch:'02',transit:'03',pickup:'04',delivered:'05',cancelled:'06',other:'···'}[name]||'');
const tone=key=>['delivered','available','retReceived','buyout'].includes(key)?'good':['cancelled','refund','retWrittenOff','retDisposed','defectStock','defectSupply'].includes(key)?'bad':['assembly','dispatch','pickup','preparing','checking','retPickup','retDisposalWait','retSearch','removalReady'].includes(key)?'warn':'blue';
const block=(id,title,sub,body)=>`<section class="sp-board-section" id="${id}"><header><div><h2>${title}</h2><p>${sub}</p></div></header>${body}</section>`;
const tile=(key,label,v,total,{kind='',desc='',disabled=false,unknown=false}={})=>`<button type="button" class="sp-stage ${tone(key)}" data-sp-kind="${kind}" data-sp-stage="${key}" ${disabled?'disabled':''}>
 <span class="sp-stage-label">${icon(key)?'<i>'+icon(key)+'</i>':''}${label}</span><div class="sp-stage-main"><strong>${unknown?'Нет данных':n(v?.qty)}${unknown?'':' <small>шт.</small>'}</strong><b>${total>0&&v?pc(v.qty,total):''}</b></div>
 <span class="sp-stage-money">${val(v)}</span><span class="sp-stage-note">${desc||'По нашей цене · Детали ›'}</span></button>`;
const kpi=(label,big,sub,extra,t)=>`<article class="sp-hero-card ${t}"><p>${label}</p><strong>${big}</strong><span>${sub}</span><div>${extra}</div></article>`;
const fact=(f)=>f?{qty:f.qty,amount:f.sellerRub,missing:0}:null;
function freshness(scope){return scope.length?scope.map(s=>shops[s.shop]+' '+dateTime(s.asOf)+(s.stale?' (предыдущий полный срез)':'')).map(esc).join(' · '):'Снимок отсутствует';}
function reasonsPreview(label,stage,rows,den){
 const rs=reasonsFor(rows);return `<div class="sp-reason-panel"><div class="sp-reason-heading"><b>${label}</b><button type="button" class="btn" data-sp-reasons="${stage}">Все причины ›</button></div>${rs.length?rs.slice(0,4).map(r=>`<div class="sp-reason-row"><div><span>${esc(r.label)}</span><b>${n(r.qty)} · ${pc(r.qty,den)}</b></div><i style="width:${den>0?Math.min(100,100*r.qty/den):0}%"></i></div>`).join(''):'<p class="sp-muted">Подробные причины пока не загружены.</p>'}</div>`;
}
export function renderSalesProcessBoard(out,r,snapshots,range,{detailsError=false}={}){
 const orders=selectDetailRows(snapshots,'orders',range),inv=selectDetailRows(snapshots,'warehouse',range),ret=selectDetailRows(snapshots,'returns',range);
 const expectedShops=range.shop==='ALL'?3:1;
 const orderDetails=orders.scope.length>0&&orders.rows.length>0;
 const orderCounts=Object.fromEntries(Object.keys(orderLabels).map(k=>[k,sumDetail(orders.rows.filter(x=>x.stage===k))]));
 const invCounts=Object.fromEntries(Object.keys(warehouseLabels).map(k=>[k,inv.scope.length?sumDetail(inv.rows.filter(x=>x.stage===k)):null]));
 const retCounts=Object.fromEntries(Object.keys(returnLabels).map(k=>[k,ret.scope.length?sumDetail(ret.rows.filter(x=>x.stage===k)):null]));
 const s=r.sums,nBuy=fact(r.netBuyout),cancel=fact(r.stageMap.cancelled),refund=fact(r.moneyReturn),covered=r.covered;
 const inTransit=r.stageMap.transit&&r.stageMap.pickup?{qty:r.stageMap.transit.qty+r.stageMap.pickup.qty,amount:r.stageMap.transit.sellerRub+r.stageMap.pickup.sellerRub}:null;
 const detailN=orders.rows.filter(x=>!['buyout','refund'].includes(x.stage)).reduce((a,b)=>a+b.qty,0);
 const complete=r.coverage===r.expected && r.flowCoverage===r.expected;
 const detailFull=detailN===covered && orders.scope.length===expectedShops;
 const cancellationRows=orders.rows.filter(x=>x.stage==='cancelled'),refundRows=orders.rows.filter(x=>x.stage==='refund');
 const receivedSelected=ret.rows.filter(x=>x.stage==='retReceived'&&x.day>=range.from&&x.day<=range.through);
 const receivedInRange=sumDetail(receivedSelected);
 const stageOrder=['assembly','dispatch','transit','pickup','delivered','cancelled','other'];
 const warehouseOrder=['reportedTotal','available','preparing','checking','supplyDraft','supplyTransit','transfer','buyerTransit','customerReturnTransit','removalPrepare','removalReady','returnSeller'];
 const warehouseExtra=['markingRemoval','markingDocs','expiring','defectSupply','defectStock','excess'];
 const retOrder=['retAwait','retToWarehouse','retToSeller','retPickup','retReceived','retWarehouse','retSearch','retOther'];
 const statusBar=covered>0?stageOrder.map(k=>{let x=r.stageMap[k];return x?.qty?`<span title="${orderLabels[k]}: ${pc(x.qty,covered)}" class="${tone(k)}" style="flex:${x.qty}"></span>`:''}).join(''):'';
 const risk=invCounts.defectSupply&&invCounts.defectStock&&invCounts.expiring?invCounts.defectSupply.qty+invCounts.defectStock.qty+invCounts.expiring.qty:null;
 const main=`
 <div class="sp-hero"><div class="sp-hero-kicker"><span>OZON · КОНТРОЛЬ ДВИЖЕНИЯ</span><b class="${complete?'sp-ok':'sp-warning'}">${complete?'Период сверён':'Неполный охват'} · ${r.coverage}/${r.expected}</b></div><div class="sp-hero-grid">
 ${kpi('Заказано',n(s.orderedUnits)+' шт.',n(s.orders)+' заказов',rub(s.orderedSellerRub),'blue')}
 ${kpi('Выкуп подтверждён',n(nBuy?.qty)+' шт.',pc(nBuy?.qty,covered)+' от исходной группы',val(nBuy),'good')}
 ${kpi('К покупателям / в ПВЗ',n(inTransit?.qty)+' шт.',pc(inTransit?.qty,covered)+' от исходной группы',val(inTransit),'warn')}
 ${kpi('Отменено / невыкуп',n(cancel?.qty)+' шт.',pc(cancel?.qty,covered)+' от исходной группы',val(cancel),'bad')}
 </div><nav class="sp-jump" aria-label="Быстрый переход"><button data-sp-jump="sp-orders">01 Заказы</button><button data-sp-jump="sp-warehouse">02 Склады</button><button data-sp-jump="sp-returns">03 Возвраты</button><button data-sp-jump="sp-disposal">04 Утилизация</button><button data-sp-jump="sp-days">05 Дни</button></nav></div>
 <div class="sp-alert ${detailsError||!detailFull?'sp-warning':''}">${detailsError?'Не удалось загрузить подробности; показаны сводные отчёты.':detailFull?'✓ Все статусы выбранного периода сверены.':'Детализация по '+n(detailN)+' из '+n(covered)+' товаров.'} <span>Суммы в движении — по нашей предельной цене; это не выручка и не себестоимость. Не складывайте разные учётные группы.</span></div>
 ${block('sp-orders','01 · Судьба заказов','По дате исходного заказа; статусы на момент выгрузки. Нажмите на карточку, чтобы увидеть модели, цвет, размер и количество.',
 `<div class="sp-stage-bar" aria-label="Доли товаров в статусах">${statusBar}</div><div class="sp-stages">${stageOrder.map(k=>tile(k,orderLabels[k],fact(r.stageMap[k]),covered,{kind:'orders',unknown:!r.stageMap[k]})).join('')}${tile('buyout',orderLabels.buyout,nBuy,covered,{kind:'orders',unknown:!nBuy,desc:'Сверено по начислениям · Детали ›'})}${tile('refund',orderLabels.refund,refund,covered,{kind:'orders',unknown:!refund,desc:'Возврат после покупки · Детали ›'})}</div><div class="sp-reasons">${reasonsPreview('Почему отменили заказ','cancelled',cancellationRows,cancel?.qty||0)}${reasonsPreview('Почему вернули после выкупа','refund',refundRows,refund?.qty||0)}</div><p class="sp-muted">«Доставлено» — статус отправления, не подтверждённый выкуп; в показателе FBO «в пути» могут быть включены заказы в ПВЗ. Возврат денег и выкуп — отдельные финансово подтверждённые подгруппы, их не прибавляют к диаграмме статусов.</p><p class="sp-muted">Срез заказов: ${freshness(orders.scope)}</p>`)}
 ${block('sp-warehouse','02 · Где сейчас товар Ozon','Текущий складской отчёт (независимо от дат заказов). Стоимость = последняя проверенная предельная цена из кабинета; при отсутствии цены показывается только подтверждённая часть.',
 `<div class="sp-stages warehouse">${warehouseOrder.map(k=>tile(k,warehouseLabels[k],invCounts[k],null,{kind:'warehouse',unknown:!invCounts[k],desc:k==='reportedTotal'?'Отдельная цифра отчёта, не сумма карточек':'Наша цена · Детали ›'})).join('')}</div><details class="sp-warehouse-extra"><summary>Другие складские статусы: брак, маркировка, излишки</summary><div class="sp-stages warehouse">${warehouseExtra.map(k=>tile(k,warehouseLabels[k],invCounts[k],null,{kind:'warehouse',unknown:!invCounts[k]})).join('')}</div></details><p class="sp-muted">Охват: ${inv.scope.length} из ${expectedShops} кабинетов. Складской отчёт Ozon включает пересекающиеся показатели (например «всего», «доступно», «в движении»). Это отдельные строки, не суммируйте с заказами или реестром возвратов. Последний срез МСК: ${freshness(inv.scope)}</p>`)}
 ${block('sp-returns','03 · Возвраты к нам','Состояние реестра за доступный период; «На складе Ozon» в реестре — статус возврата, а не физический остаток. Нажмите на статус, чтобы увидеть товары и место возврата.',
 `<div class="sp-pickup-callout"><strong>${n(retCounts.retPickup?.qty)} шт.</strong><div><b>Ожидают получения в ПВЗ</b><span>${val(retCounts.retPickup)}</span></div><button type="button" class="btn" data-sp-kind="returns" data-sp-stage="retPickup">Посмотреть список ›</button></div><div class="sp-stages warehouse">${retOrder.map(k=>tile(k,returnLabels[k],retCounts[k],null,{kind:'returns',unknown:!retCounts[k],desc:k==='retReceived'?'Получено за период реестра · Детали ›':k==='retWarehouse'?'Исторический статус реестра · Детали ›':'Наша цена · Детали ›'})).join('')}</div><p class="sp-muted">Получено сотрудниками за выбранные даты: <b>${ret.scope.length?n(receivedInRange.qty):'—'} шт.</b> · ${ret.scope.length?val(receivedInRange):'—'} <button type="button" class="btn" data-sp-kind="returns" data-sp-stage="retReceivedSelected">Показать</button></p><p class="sp-muted">Охват: ${ret.scope.length} из ${expectedShops} кабинетов. Реестр возвратов: ${ret.scope.length?esc(ret.scope[0].from)+' – '+esc(ret.scope[0].through):'—'}. Срез МСК: ${freshness(ret.scope)}. Статус «Получен» меняется после отметки Ozon; суммы и количества не считаются физическим остатком.</p>`)}
 ${block('sp-disposal','04 · Списание и утилизация','Фактическое списание не означает автоматически подтверждённую утилизацию.',
 `<div class="sp-stages">${tile('retDisposalWait',returnLabels.retDisposalWait,retCounts.retDisposalWait?.qty?retCounts.retDisposalWait:null,null,{kind:'returns',unknown:!retCounts.retDisposalWait?.qty,desc:'В выгрузке нет подтверждённого статуса, если пусто'})}${tile('retDisposed',returnLabels.retDisposed,retCounts.retDisposed?.qty?retCounts.retDisposed:null,null,{kind:'returns',unknown:!retCounts.retDisposed?.qty,desc:'Только явный статус утилизации'})}${tile('retWrittenOff',returnLabels.retWrittenOff,retCounts.retWrittenOff,null,{kind:'returns',unknown:!retCounts.retWrittenOff,desc:'Списали · Причину и товары открыть ›'})}</div><p class="sp-muted">Риск утилизации: ${n(risk)} шт. брака или истекающего срока годности по складскому отчёту. Это не подтверждённое решение об утилизации.</p>`)}
 ${block('sp-days','05 · По дням','Дата заказа, количество и наша цена. Выберите один день в фильтре сверху для всех подробностей.',
 `<div class="director-table" tabindex="0"><table class="sp-table"><thead><tr><th>Дата</th><th>Заказов</th><th>Товаров</th><th>Наша цена</th><th>Выкуп шт. / %</th><th>Выкуп наша база</th><th>Отменено</th><th>В доставке</th><th>ПВЗ</th><th>Возврат денег, шт.</th></tr></thead><tbody>${r.daily.map(x=>`<tr><th>${esc(x.date)}</th><td>${n(x.orders)}</td><td>${n(x.units)}</td><td>${rub(x.sellerRub)}</td><td>${n(x.bought?.qty)} / ${pc(x.bought?.qty,x.flowUnits)}</td><td>${rub(x.bought?.sellerRub)}</td><td>${n(x.cancelled?.qty)}</td><td>${n(x.transit?.qty)}</td><td>${n(x.pickup?.qty)}</td><td>${n(x.returns?.qty)}</td></tr>`).join('')}</tbody></table></div>`)}
 <details class="sp-board-section"><summary>Учётные начисления и источники (справочно)</summary><p class="sp-muted">Финансовые проводки относятся к дате начисления, а не исходного заказа. К выплате ${rub(s.pay)}, банковские поступления ${r.coverage===r.expected?rub(s.receivedPayout):'—'}. Без выписки банковская сумма неизвестна.</p><p class="sp-muted">Отчёты: ${r.coverage} из ${r.expected} кабинет-дней, статусы: ${r.flowCoverage} из ${r.expected}. Источники: FBO/FBS, начисления, управление остатками, реестр возвратов, шаблон предельных цен.</p></details>
 <dialog id="sp-drill" class="sp-drill"><header><div><small>SKOS FINANCE · ДЕТАЛИЗАЦИЯ</small><h2 id="sp-drill-title"></h2><p id="sp-drill-meta" class="sp-muted"></p></div><button type="button" class="btn" data-sp-close>Закрыть ✕</button></header><div id="sp-drill-body"></div></dialog>`;
 out.innerHTML=main;
 const dialog=out.querySelector('#sp-drill'),body=out.querySelector('#sp-drill-body');
 const title=out.querySelector('#sp-drill-title'),meta=out.querySelector('#sp-drill-meta');
 const close=out.querySelector('[data-sp-close]');close.onclick=()=>dialog.close();
 function openRows(label,rows,expected){
  title.textContent=label;const totals=sumDetail(rows);
  meta.textContent=rows.length?'Детализировано '+n(totals.qty)+' шт. · '+val(totals)+(expected!=null&&expected!==totals.qty?' · Покрытие '+n(totals.qty)+' из '+n(expected):''):'Нет подтверждённых подробных строк для выбранного статуса.';
  const groups=aggregateRows(rows);let page=0;let size=50;
  body.innerHTML='<label class="sp-search-label">Поиск по товару, артикулу, размеру, SKU или месту <input type="search" id="sp-detail-search" class="input" placeholder="Например: флис, XL, 351…"></label><div id="sp-drill-table" class="director-table" tabindex="0"></div><div class="sp-drill-pager"><button class="btn" id="sp-prev">Назад</button><span id="sp-pager-text"></span><button class="btn" id="sp-next">Далее</button></div>';
  const search=body.querySelector('#sp-detail-search'),table=body.querySelector('#sp-drill-table'),prev=body.querySelector('#sp-prev'),next=body.querySelector('#sp-next'),pager=body.querySelector('#sp-pager-text');
  function render(){
   let query=search.value.trim().toLowerCase(), filtered=groups.filter(g=>[g.shop,g.article,g.title,g.sku,g.location,g.reason,sizeOf(g.article)].join(' ').toLowerCase().includes(query));
   page=Math.min(page,Math.max(0,Math.ceil(filtered.length/size)-1));
   table.innerHTML='<table class="sp-table"><thead><tr><th>Кабинет / товар</th><th>Размер</th><th>SKU</th><th>Место / причина</th><th>Шт.</th><th>Наша сумма</th></tr></thead><tbody>'+filtered.slice(page*size,(page+1)*size).map(g=>`<tr><td><b>${esc(g.article||g.title)}</b><small>${esc(shops[g.shop])} · ${esc(g.title)}</small></td><td>${esc(sizeOf(g.article))}</td><td>${esc(g.sku)}</td><td>${esc(g.location||'—')}${g.reason?'<small>'+esc(g.reason)+'</small>':''}</td><td>${n(g.qty)}</td><td>${g.missing===g.qty?'—':rub(g.cents/100)}${g.missing?'<small>'+n(g.missing)+' без цены</small>':''}</td></tr>`).join('')+'</tbody></table>';
   pager.textContent=filtered.length?'Строки '+(page*size+1)+'–'+Math.min((page+1)*size,filtered.length)+' из '+filtered.length:'Нет строк';prev.disabled=page===0;next.disabled=(page+1)*size>=filtered.length;
  }
  search.oninput=()=>{page=0;render();};prev.onclick=()=>{page--;render();};next.onclick=()=>{page++;render();};render();if(!dialog.open)dialog.showModal();
 }
 function openReasons(stage){
  const data=stage==='cancelled'?cancellationRows:refundRows,base=stage==='cancelled'?cancel?.qty:refund?.qty;
  title.textContent=stage==='cancelled'?'Причины отмен и отказов':'Причины возврата денег';
  meta.textContent='Процент от '+n(base)+' товаров соответствующей группы. Нажмите причину для списка товаров.';
  const reasons=reasonsFor(data);
  body.innerHTML='<div class="sp-reason-list">'+reasons.map((x,i)=>`<button type="button" class="sp-reason-choice" data-sp-reason-idx="${i}"><span>${esc(x.label)}</span><strong>${n(x.qty)} шт. · ${pc(x.qty,base)}</strong></button>`).join('')+'</div>';
  if(!reasons.length)body.textContent='Нет подтверждённых подробных причин.';
  for(const b of body.querySelectorAll('[data-sp-reason-idx]'))b.onclick=()=>{const x=reasons[Number(b.dataset.spReasonIdx)];openRows(x.label,data.filter(r=>(r.reason||'Без детализации')===x.label),x.qty);};
  if(!dialog.open)dialog.showModal();
 }
 out.onclick=e=>{
  const b=e.target.closest('[data-sp-jump],[data-sp-kind],[data-sp-reasons]');if(!b)return;
  if(b.dataset.spJump){out.querySelector('#'+b.dataset.spJump)?.scrollIntoView({behavior:'smooth',block:'start'});return;}
  if(b.dataset.spReasons){openReasons(b.dataset.spReasons);return;}
  const k=b.dataset.spStage,kind=b.dataset.spKind;
  if(kind==='orders'){const v=k==='buyout'?nBuy:k==='refund'?refund:fact(r.stageMap[k]);openRows(orderLabels[k],orders.rows.filter(x=>x.stage===k),v?.qty);}
  else if(kind==='warehouse')openRows(warehouseLabels[k],inv.rows.filter(x=>x.stage===k),invCounts[k]?.qty);
  else if(k==='retReceivedSelected')openRows('Получено за выбранный период',receivedSelected,receivedInRange.qty);
  else openRows(returnLabels[k],ret.rows.filter(x=>x.stage===k),retCounts[k]?.qty);
 };
}
