import {addReviewData} from './summary-order-review.mjs?v=20261224-wbprice';
const shops = {'250037737':'ООО «СКОС»','208229':'MSKOS FASHION','1138201':'KEMOFF'};
const stages = [['active','В работе · до ПВЗ не подтверждено','warn'],['pickup','Доставлен до ПВЗ · заказ активен','blue'],['purchased','Выкуплено','good'],['refused','Отказ / отмена','bad'],['returned','Возврат после выкупа','bad']];
const fees=[['sale','Продажа по финотчёту'],['loyaltyComp','В т. ч. компенсация лояльности'],['transferGoods','К перечислению за товар'],['fee','Разница продажи и перечисления за товар'],['logistics','Логистика'],['storage','Хранение'],['processing','Обработка товара'],['other','Прочие удержания / выплаты'],['penalty','Штрафы'],['feeAdjustment','Корректировка вознаграждения'],['loyaltyFee','Программа лояльности'],['loyaltyPoints','Баллы'],['payoutTiming','Изменение срока перечисления'],['payout','Итого начислено к выплате'],['advertising','Реклама (статистика за полный выбранный период)']];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf=new Intl.NumberFormat('ru-RU');const rf=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});const num=n=>Number.isFinite(n)?nf.format(n):'—';const money=n=>Number.isFinite(n)?rf.format(n/100):'—';
const pct=(n,d)=>Number.isFinite(n)&&d>0?(100*n/d).toLocaleString('ru-RU',{maximumFractionDigits:2})+'%':'—';
const msk=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function total(rows){return rows.reduce((a,r)=>({qty:a.qty+r[5],cents:a.cents+(r[6]??0)}),{qty:0,cents:0});}
function dayCount(a,b){return Math.floor((Date.parse(b)-Date.parse(a))/86400000)+1;}
export function summarizeWB(snapshots,from,through,shop='ALL'){
 const ids=shop==='ALL'?Object.keys(shops):[shop], matching=snapshots.filter(s=>ids.includes(s.shop)&&s.kind.startsWith('wb'));
 const range=s=>s.rows.filter(r=>r[0]>=from&&r[0]<=through);
 const raw=matching.filter(s=>s.kind==='wbOrders').flatMap(s=>range(s).map(r=>[...r,s.shop]));
 const daily=matching.filter(s=>s.kind==='wbDaily').flatMap(s=>range(s).map(r=>[...r,s.shop]));
 const returns=matching.filter(s=>s.kind==='wbReturns').flatMap(s=>s.rows.map(r=>[...r,s.shop]));
 const returnsCoverage=matching.filter(s=>s.kind==='wbReturns').length;
 const stock=matching.filter(s=>s.kind==='wbStock').flatMap(s=>s.rows.map(r=>[...r,s.shop]));
 const coverage=new Set(daily.filter(r=>r[1]==='ordered').map(r=>r[9]+'|'+r[0])).size;
 const finCoverage=new Set(daily.filter(r=>r[1]==='payout'&&Number.isFinite(r[6])).map(r=>r[9]+'|'+r[0])).size;
 const expected=dayCount(from,through)*ids.length;
 const by=k=>{const rows=daily.filter(r=>r[1]===k);return rows.length?total(rows):null;};
 const stat=Object.fromEntries(stages.map(([k])=>[k,total(raw.filter(r=>r[1]===k))]));
 const pickupVerified=matching.filter(x=>x.kind==='wbOrders'&&x.rows.some(r=>r[1]==='pickup')).length===ids.length;if(!pickupVerified)stat.pickup={qty:null,cents:null};
 const order=by('ordered'),cohort=total(raw),fin=Object.fromEntries(fees.map(([k])=>[k,by(k)?.cents??null]));
 const ad=daily.filter(r=>r[1]==='advertising'&&r[0]===from&&r[7]===through);fin.advertising=new Set(ad.map(r=>r[9])).size===ids.length?total(ad).cents:null;
 fin.fee=fin.sale!=null&&fin.transferGoods!=null?fin.sale-fin.transferGoods:null;
 const byDay=Array.from(new Set(daily.map(r=>r[0]))).sort().map(d=>{
  const get=k=>{const rows=daily.filter(r=>r[0]===d&&r[1]===k);return rows.length?total(rows):null;};
  return {d,orders:get('orderCount')?.qty,qty:get('ordered')?.qty,amount:get('ordered')?.cents,sold:get('sold')?.qty,sale:get('sale')?.cents,pay:get('payout')?.cents,active:total(raw.filter(r=>r[0]===d&&r[1]==='active')).qty,pickup:total(raw.filter(r=>r[0]===d&&r[1]==='pickup')).qty,bought:total(raw.filter(r=>r[0]===d&&r[1]==='purchased')).qty,refused:total(raw.filter(r=>r[0]===d&&r[1]==='refused')).qty,returned:total(raw.filter(r=>r[0]===d&&r[1]==='returned')).qty};
 });
 const result={ids,matching,raw,daily,stock,returns,returnsCoverage,coverage,finCoverage,expected,order,cohort,stat,fin,byDay,pickupVerified,orders:by('orderCount')?.qty,sold:by('sold'),stockTotal:total(stock.filter(r=>r[1]==='stock')).qty};return addReviewData(snapshots,{from,through},result,null).wb;
}
const card=(title,value,sub,tone='blue')=>'<article class="sp-hero-card '+tone+'"><p>'+title+'</p><strong>'+value+'</strong><span>'+sub+'</span></article>';
const table=(heads,rows)=>'<div style="overflow:auto"><table class="sp-table"><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((v,i)=>i===0?'<th scope="row">'+v+'</th>':'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const box=(title,note,body)=>'<section class="sp-board-section"><header><div><h2>'+title+'</h2><p>'+note+'</p></div></header>'+body+'</section>';
const reasonMap={'At pickup':'Отказ при получении','Prior to receipt':'Отказ до получения','Pickup period ended':'Истёк срок хранения','-':'Не указано','':'Не указано'};
function reason(r){const x=r[8].split(' | ').slice(1).join(' | ').trim();return reasonMap[x]||x||'Не указано';}
function detailRows(rows){const map=new Map();for(const r of rows){let k=[r[9],r[2],r[3],r[4],r[7],r[8].split(' | ')[0]].join('|');let v=map.get(k)||{r,q:0,m:0};v.q+=r[5];v.m+=r[6]??0;map.set(k,v);}return [...map.values()].sort((a,b)=>b.q-a.q);}
function detailHTML(rows){return table(['Товар / артикул / размер','Кабинет','Склад / схема','шт.','Наша сумма'], detailRows(rows).map(({r,q,m})=>[esc(r[3])+' <small>'+esc(r[4])+' · WB '+esc(r[2])+' · '+esc(r[8].split(' | ')[0])+'</small>',esc(shops[r[9]]),esc(r[7]),num(q),r[1]==='stock'?'—':money(m)]));}
export function paintWB(out,r){
 if(!r.coverage){out.innerHTML='<p class="sp-muted">Нет подтверждённых отчётов WB за выбранный период.</p>';return;}
 const d=r.order?.qty, flowDen=r.cohort?.qty, gap=(d??0)-flowDen, cash=r.fin, buyer=r.buyer;
 const feeRows=fees.map(([k,label])=>[esc(label),money(cash[k]),k==='sale'||k==='loyaltyComp'||k==='transferGoods'||k==='payout'?'—':(cash[k]!=null&&cash.sale>0?pct(cash[k],cash.sale):'—')]);
 const rows=r.raw.filter(x=>x[1]==='refused');const reasons=new Map();
 for(const x of rows){const k=reason(x);reasons.set(k,(reasons.get(k)||0)+x[5]);}
 const stockRows=r.stock.filter(x=>x[1]==='stock');
 const warehouses=new Map();for(const x of stockRows){const k=x[7];warehouses.set(k,(warehouses.get(k)||0)+x[5]);}
 const allReady=r.coverage===r.expected&&r.finCoverage===r.expected;
 const returnStages=[['returnTransit','Едет в СЦ / к нам'],['returnPickup','Готов к выдаче нам'],['returnReceived','Передан нам'],['returnExpired','Срок получения истёк']];
 const returnRows=r.returns||[];const sliceInfo=k=>r.matching.filter(s=>s.kind===k).map(s=>(shops[s.shop]||s.shop)+': '+new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(new Date(s.asOf))+' МСК').join(' · ')||'нет данных';
 const registry=box('Возвраты продавцу · реестр движения WB','Отдельный реестр «Возвраты и движения», активные и история. Не включает все отказы покупателей, не суммировать с исходными заказами. Истёкший срок не означает утилизацию. Цена не подтверждена. Охват кабинетов: '+r.returnsCoverage+' / '+r.ids.length+'. Срез: '+sliceInfo('wbReturns'),table(['Статус','шт.','Наша сумма'],returnStages.map(([k,n])=>[n,r.returnsCoverage?num(returnRows.filter(x=>x[1]===k).reduce((a,x)=>a+x[5],0)):'—','—']))+'<details><summary>Товары, размеры, адрес и причины</summary>'+table(['Товар / размер','Кабинет','Адрес и статус','Дата в реестре','шт.'],returnRows.map(x=>[esc(x[3])+' <small>'+esc(x[8]).replace('Return of defective item','Возврат брака').replace('Return of incorrect item','Возврат неверного товара')+'</small>',esc(shops[x[9]]),esc(x[7])+' <small>'+esc(returnStages.find(([k])=>k===x[1])?.[1]||x[1])+'</small>',esc(x[0]),num(x[5])]))+'</details>');

 out.innerHTML='<div class="sp-hero"><div class="sp-hero-kicker">WILDBERRIES · ОПЕРАЦИОННЫЙ И ФИНАНСОВЫЙ УЧЁТ <b class="'+(allReady?'':'sp-warning')+'">'+r.coverage+' / '+r.expected+' кабинет-дней</b></div><div class="sp-hero-grid">'+
 card('Заказано по нашей цене',money(r.order?.cents),num(d)+' шт. · '+num(r.orders)+' заказов')+
 card('Заказано по цене покупателя',money(buyer?.amount),buyer?.full?'Фактическая цена по ленте: '+num(buyer.known)+' шт.':buyer?.known?'Частично · '+num(buyer.known)+' из '+num(buyer.ordered)+' шт.':'Нет подтверждённой суммы')+
 card('Выкуп по исходным заказам',num(r.stat.purchased.qty)+' шт.',money(r.stat.purchased.cents)+' · '+pct(r.stat.purchased.qty,flowDen),'good')+
 card('Продажа по финотчёту',money(cash.sale),num(r.sold?.qty)+' шт. по дате операции','good')+
 card('Начислено к выплате',money(cash.payout),'Не банковское перечисление','good')+
 '</div></div><div class="sp-alert '+(gap?'sp-warning':'')+'">'+(gap?'Дневная сводка '+num(d)+' шт., лента '+num(flowDen)+' шт. · '+(gap>0?'Не сопоставлено '+num(gap)+' шт.':'Лента больше на '+num(-gap)+' шт.'):'Количество товаров в ленте совпадает со сводкой WB. '+num(flowDen)+' шт.')+' <span>Проценты этапов от товаров по ленте; суммы этапов по нашей цене. Цена покупателя показана отдельно по подтверждённым данным.</span></div>'+
 box('Движение заказов','Состояние на дату выгрузки. WB показывает активный статус; ПВЗ выделен по заполненному фактическому времени доставки до ПВЗ. Для остальных активных точная стадия сборки/отгрузки не подтверждена. Статусы взаимоисключающие.',
 '<div class="sp-stages">'+stages.map(([k,label,tone])=>'<button class="sp-stage '+tone+'" data-wb-stage="'+k+'"><span class="sp-stage-label">'+label+'</span><span class="sp-stage-main"><strong>'+num(r.stat[k].qty)+' <small>шт.</small></strong><b>'+pct(r.stat[k].qty,flowDen)+'</b></span><span class="sp-stage-money">'+money(r.stat[k].cents)+'</span><span class="sp-stage-note">Нажмите для детализации</span></button>').join('')+'</div><div id="wb-stage-detail"></div>')+
 box('Причины отказов и отмен','По ленте WB представлено место/момент отказа, не мотив покупателя. Причины денежных возвратов не предоставлены.',table(['Тип отказа','шт.','Доля'],[...reasons].sort((a,b)=>b[1]-a[1]).map(([k,q])=>[esc(k),num(q),pct(q,r.stat.refused.qty)])))+
 registry+box('Финансы и удержания','Охват финансов: '+r.finCoverage+' / '+r.expected+' кабинет-дней. Дневные финансовые отчёты WB по дате операции, независимы от даты заказа. Разница перечисления за товар не является чистой комиссией. Компенсация лояльности входит в продажу. Реклама доступна для всего сверенного периода, не распределяется по дням. Не вычитать её повторно без сверки взаиморасчётов.',table(['Показатель','Сумма','Доля от продажи'],feeRows))+
 box('Товарный остаток','Текущий остаток по отчёту «Продажи по товарам»; не остаток на историческую дату. Не включает неподтверждённые статусы обратной логистики. Срез: '+sliceInfo('wbStock'), '<div class="sp-hero-grid">'+card('Остаток',num(r.stockTotal)+' шт.','По складам в отчёте')+'</div>'+table(['Склад WB (как в отчёте)','шт.'],[...warehouses].sort((a,b)=>b[1]-a[1]).map(([k,q])=>[esc(k),num(q)]))+'<details><summary>Детализация по товарам и размерам</summary>'+detailHTML(stockRows)+'</details>')+
 box('По дням','Заказы — по дате заказа, выкуп по когорте и отдельно по финансовой дате. Суммы в рублях.',table(['Дата','Заказов','шт.','Наша цена','В работе (до ПВЗ)','В ПВЗ','Выкуп когорты','Отказ','Возврат','Выкуп по дате операции','Продажа','Начислено'],r.byDay.map(x=>[x.d,num(x.orders),num(x.qty),money(x.amount),num(x.active),r.pickupVerified?num(x.pickup):'—',num(x.bought),num(x.refused),num(x.returned),num(x.sold),money(x.sale),money(x.pay)])))+
 '<p class="sp-muted">Источники: WB «Сводный отчёт продавца», «Лента заказов», «Продажи по товарам», ежедневные финансовые отчёты. Не подтверждены банковские выплаты, себестоимость, налоги, утилизация и точные статусы возврата на склад.</p>';
 for(const b of out.querySelectorAll('[data-wb-stage]'))b.addEventListener('click',()=>{out.querySelector('#wb-stage-detail').innerHTML='<h3 style="margin-top:16px">'+esc(stages.find(([k])=>k===b.dataset.wbStage)[1])+'</h3>'+detailHTML(r.raw.filter(x=>x[1]===b.dataset.wbStage));});
}
let view,token=0;
function init(){const t=document.getElementById('tab-wb-finance');if(!t)return null; t.innerHTML='<style>#wb-board .sp-hero-card strong{font-size:clamp(1rem,1.9vw,1.8rem);overflow-wrap:anywhere;line-height:1.25}#wb-board .sp-stages{grid-template-columns:repeat(4,minmax(0,1fr))}@media(max-width:850px){#wb-board .sp-stages{grid-template-columns:repeat(2,minmax(0,1fr))}}</style><div id="wb-board" class="wb-board" style="--sp-border:var(--line,#34435b);--sp-bg:var(--surface,#1e293b);--sp-muted:var(--muted,#9fb3cc)"><div class="summary-overview-heading"><h1>Wildberries · движение и финансы</h1></div><p class="sp-intro">Три юридических лица отдельно. Заказы, движение, финансы и текущие остатки.</p><div class="filters-box sp-filters"><label>С даты <input id="wb-from" type="date"></label><label>По дату <input id="wb-through" type="date"></label><label>Кабинет <select id="wb-shop" class="filter-select"><option value="ALL">Все 3 кабинета WB</option>'+Object.entries(shops).map(([id,n])=>'<option value="'+id+'">'+n+'</option>').join('')+'</select></label><button class="btn" type="button" id="wb-refresh">Обновить</button></div><p id="wb-status" role="status"></p><div id="wb-result"></div></div>';
 // Avoid duplicate section id; use an explicit CSS class for shared palette.
 const get=id=>t.querySelector('#'+id);let today=msk();get('wb-from').value=today.slice(0,7)+'-01';get('wb-through').value=new Date(Date.parse(today)-86400000).toISOString().slice(0,10);
 for(const id of ['wb-from','wb-through','wb-shop'])get(id).addEventListener('change',()=>load());get('wb-refresh').addEventListener('click',()=>load());
 return {from:get('wb-from'),through:get('wb-through'),shop:get('wb-shop'),status:get('wb-status'),out:get('wb-result')};}
async function load(){view??=init();if(!view)return;const {from,through,shop,status,out}=view;let n=++token;out.replaceChildren();if(!from.value||!through.value||from.value>through.value||dayCount(from.value,through.value)>366){status.textContent='Выберите период не более 366 дней.';return;}const store=window.skosDotReportStore;if(!store?.listDetails){status.textContent='Войдите в SKOS Finance для чтения отчётов.';return;}status.textContent='Загружаем отчёты Wildberries…';try{const today=msk(),since=new Date(Date.parse(today)-90*86400000).toISOString().slice(0,10),rs=await store.listDetails(since,today);if(n!==token)return;paintWB(out,summarizeWB(rs,from.value,through.value,shop.value));status.textContent='';}catch(e){if(n===token)status.textContent='Не удалось загрузить данные. Повторите обновление.';}}
if(typeof window!=='undefined'){window.renderWBFinance=()=>void load();document.addEventListener('skos-sales-details-updated',()=>{if(window.db?.tab==='wb-finance')void load();});if(window.db?.tab==='wb-finance')window.render?.();}
