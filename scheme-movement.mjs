// Scheme-filtered historical order cohorts; original ALL dashboard stays unchanged.
const platform = {
 OZON:{kind:'ozSchemeOrders',ids:{'3382282':'3382282','189791':'189791','721932':'721932'},label:'Ozon',stages:{assembly:'Ожидает сборки',dispatch:'Ожидает отгрузки',transit:'В пути к покупателю',pickup:'Ожидает в ПВЗ',delivered:'Доставлено',cancelled:'Отменено',other:'Другой статус',buyout:'Подтверждённый выкуп',refund:'Возврат после выкупа'},external:['buyout','refund','orderCount']},
 WB:{kind:'wbSchemeOrders',ids:{'3382282':'250037737','189791':'208229','721932':'1138201'},label:'Wildberries',stages:{active:'Заказ активен',pickup:'В ПВЗ',purchased:'Выкуплено',refused:'Отказано',returned:'Возврат после выкупа'},external:[]},
 YM:{kind:'ymOrders',ids:{'3382282':'82853934','189791':'70864889','721932':'191896135'},label:'Яндекс Маркет',stages:{assembly:'Ожидает обработки',transit:'В пути',pickup:'Ожидает в ПВЗ',purchased:'Выкуплено',cancelled:'Отменено',refusedReceived:'Невыкуп получен',refusedTransit:'Невыкуп в пути',refusedPickup:'Невыкуп ожидает получения',refusedAccepted:'Невыкуп принят',returnedReceived:'Возврат получен',returnedTransit:'Возврат в пути',returnedPickup:'Возврат ожидает получения',returnedAccepted:'Возврат принят'},external:[]}
};
const num=n=>n==null?'—':new Intl.NumberFormat('ru-RU').format(n);
const rub=n=>n==null?'—':new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(n/100);
const pct=(n,d)=>d?new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:2}).format(n/d):'—';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function stat(rows){return {qty:rows.reduce((n,r)=>n+r[5],0),cents:rows.some(r=>r[6]===null)?null:rows.reduce((n,r)=>n+r[6],0)};}
export function summarizeScheme(details,range){
 const {from,through,shop,scheme,market}=range;
 const selected=market==='ALL'?Object.keys(platform):[market];
 return selected.map(key=>{
  const p=platform[key],ids=shop==='ALL'?Object.values(p.ids):[p.ids[shop]];
  const found=(details||[]).filter(s=>s.kind===p.kind&&ids.includes(s.shop));
  // Entire chosen period must be covered by one snapshot per requested account.
  // YM scheme verification applies only to source scope already verified as FBS.
  const full=found.length===ids.length && found.every(s=>!s.stale&&s.from<=from&&s.through>=through) &&
   (key!=='YM'||(from>='2026-12-01'&&through<='2026-12-22'));
  if(!full)return {key,label:p.label,full:false};
  const dated=found.flatMap(s=>s.rows.filter(r=>r[0]>=from&&r[0]<=through));
  const raw=dated.filter(r=>key==='YM'?scheme==='FBS':r[7]===scheme);
  const unknown=key==='YM'?0:stat(dated.filter(r=>r[7]==='UNKNOWN')).qty;
  const ordered=stat(raw.filter(r=>!p.external.includes(r[1])));
  const allByScheme=stat(dated.filter(r=>!p.external.includes(r[1])));
  const orderCount=key==='OZON'?stat(raw.filter(r=>r[1]==='orderCount')).qty:null;
  const stages=Object.entries(p.stages).map(([stage,label])=>{const rows=raw.filter(r=>r[1]===stage);return {stage,label,...stat(rows),rows};});
  return {key,label:p.label,full:true,ordered,allByScheme,orderCount,unknown,asOf:found.map(s=>s.asOf).sort().at(-1),stages};
 });
}
export function renderSchemeMovement(el,details,range){
 const all=summarizeScheme(details,range);
 const schemeLabel=range.scheme==='FBS'?'🏠 FBS · наш склад':'🏬 FBO · склад маркетплейса';
 el.innerHTML='<style>'+styles+'</style><section class="scheme-note"><h2>'+esc(schemeLabel)+'</h2><p>Заказы исходной группы по дате оформления. Суммы — по нашей цене, не банковские выплаты. Разбивка складских остатков и прочих финансовых услуг не подтверждена по схеме; в этом режиме не показывается. Снимки статусов зафиксированы в момент выгрузки.</p></section>';
 if(all.length>1&&all.every(s=>s.full)){
  const qty=all.reduce((n,s)=>n+s.ordered.qty,0);const cents=all.some(s=>s.ordered.cents==null)?null:all.reduce((n,s)=>n+s.ordered.cents,0);
  const summary=document.createElement('section');summary.className='scheme-total';summary.innerHTML='<span>Итого по подтверждённым строкам движения заказов</span><strong>'+num(qty)+' шт. · '+rub(cents)+'</strong><p>Не итог ежедневной сводки: отдельные строки Wildberries могут отсутствовать в выгрузке движения.</p>';el.append(summary);
 }
 for(const s of all){
  const block=document.createElement('section');block.className='mv-platform-detail scheme-platform';el.append(block);
  if(!s.full){block.innerHTML='<h2>'+esc(s.label)+'</h2><p>Нет полного подтверждённого покрытия по схеме за выбранные даты и кабинеты. Итог не рассчитан.</p>';continue;}
  const asof=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(new Date(s.asOf));
  block.innerHTML='<h2>'+esc(s.label)+'</h2><p>Снимок: '+esc(asof)+' МСК. '+(s.unknown?'Не определена схема для '+num(s.unknown)+' шт. Их нет в выбранном итоге. ':'')+(s.key==='WB'?'По выгрузке движения заказов. За 01–22.12 по всем трём кабинетам выгрузка содержит 2 745 шт., сводка — 2 746 шт.; нераспределённая единица не включена в FBO/FBS. ':'')+(s.key==='YM'?'В рамках подтверждённых кабинетов/дат все заказы по FBS. ':'')+'</p>'+
   '<div class="scheme-kpi-grid"><article class="scheme-kpi"><span>Заказано товаров</span><strong>'+num(s.ordered.qty)+'</strong><div>'+rub(s.ordered.cents)+' · '+pct(s.ordered.qty,s.allByScheme.qty)+' от товаров с обеими схемами / неизвестной схемой</div></article>'+
   (s.orderCount!=null?'<article class="scheme-kpi"><span>Уникальных заказов в схеме</span><strong>'+num(s.orderCount)+'</strong><div>Заказ может содержать обе схемы, поэтому количества заказов FBO/FBS не складываются.</div></article>':'')+'</div>'+
   '<div class="scheme-stages">'+s.stages.map(x=>{const tone=/buyout|purchased|delivered/.test(x.stage)?'good':/cancel|refus|refund|return/.test(x.stage)?'bad':/assembly|dispatch/.test(x.stage)?'warn':'blue';const emoji=tone==='good'?'✅':tone==='bad'?'↩️':tone==='warn'?'📦':'🚚';return '<button type="button" class="scheme-stage '+tone+'" data-scheme-stage="'+esc(x.stage)+'" '+(x.rows.length?'':'disabled')+'><span>'+emoji+' '+esc(x.label)+'</span><div><strong>'+num(x.qty)+' шт.</strong><b>'+pct(x.qty,s.ordered.qty)+'</b></div><small>'+rub(x.cents)+'</small>'+(x.rows.length?'<em>Товары и размеры ›</em>':'')+'</button>';}).join('')+'</div>';
  for(const st of s.stages.filter(x=>x.rows.length)){
   const fold=document.createElement('details');fold.className='mv-raw';fold.dataset.schemeDetail=st.stage;block.append(fold);
   const products=new Map();
   for(const r of st.rows){const k=[r[2],r[3],r[4],r[8]].join('|');const v=products.get(k)||{sku:r[2],art:r[3],name:r[4],reason:r[8],qty:0,cents:0};v.qty+=r[5];v.cents=v.cents===null||r[6]===null?null:v.cents+r[6];products.set(k,v);}
   fold.innerHTML='<summary>'+esc(st.label)+' · детализация ('+num(st.qty)+' шт.)</summary><div style="overflow:auto"><table><thead><tr><th>SKU</th><th>Артикул</th><th>Модель</th><th>Шт.</th><th>Наша сумма</th><th>Примечание</th></tr></thead><tbody>'+[...products.values()].sort((a,b)=>b.qty-a.qty).map(v=>'<tr><td>'+esc(v.sku)+'</td><td>'+esc(v.art)+'</td><td>'+esc(v.name)+'</td><td>'+num(v.qty)+'</td><td>'+rub(v.cents)+'</td><td>'+esc(v.reason)+'</td></tr>').join('')+'</tbody></table></div>';
  }
  for(const b of block.querySelectorAll('[data-scheme-stage]'))b.addEventListener('click',()=>{const f=block.querySelector('[data-scheme-detail="'+b.dataset.schemeStage+'"]');if(f){f.open=true;f.scrollIntoView({behavior:'smooth',block:'start'});}});
 }
}

const styles=`
#tab-sales-process .scheme-note,#tab-sales-process .scheme-total,#tab-sales-process .scheme-platform{background:var(--surface);border:1px solid var(--line);border-radius:16px;margin:14px 0;padding:16px;color:var(--ink)}
#tab-sales-process .scheme-note h2{font-size:1.65rem;color:var(--blue-ink);margin-bottom:8px}
#tab-sales-process .scheme-note p,#tab-sales-process .scheme-platform p,#tab-sales-process .scheme-total p{font-size:.85rem;color:var(--muted);line-height:1.5;margin:7px 0}
#tab-sales-process .scheme-total strong{display:block;color:var(--blue-ink);font-size:clamp(1.45rem,3vw,2.3rem);margin:7px 0}
#tab-sales-process .scheme-total span{font-weight:750}
#tab-sales-process .scheme-platform h2{font-size:1.4rem}
#tab-sales-process .scheme-kpi-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:14px 0}
#tab-sales-process .scheme-kpi{border:1px solid var(--line);border-top:3px solid var(--blue-ink);border-radius:12px;padding:14px;background:var(--inside);display:grid;gap:6px}
#tab-sales-process .scheme-kpi span{font-weight:750;font-size:.85rem}
#tab-sales-process .scheme-kpi strong{font-size:1.8rem;color:var(--blue-ink)}
#tab-sales-process .scheme-kpi div{font-size:.79rem;color:var(--muted);line-height:1.4}
#tab-sales-process .scheme-stages{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
#tab-sales-process .scheme-stage{padding:12px;border:1px solid var(--line);color:var(--ink);background:var(--inside);border-top:3px solid var(--tone);border-radius:12px;text-align:left;min-width:0;display:grid;gap:8px;cursor:pointer}
#tab-sales-process .scheme-stage:disabled{cursor:default}
#tab-sales-process .scheme-stage span{font-size:.87rem;font-weight:700}
#tab-sales-process .scheme-stage div{display:flex;gap:6px;flex-wrap:wrap;justify-content:space-between;align-items:baseline}
#tab-sales-process .scheme-stage strong{font-size:1.25rem;color:var(--tone)}
#tab-sales-process .scheme-stage b{background:var(--tone-fill);color:var(--tone);font-size:.77rem;border-radius:5px;padding:4px}
#tab-sales-process .scheme-stage small{font-size:.82rem;overflow-wrap:anywhere}
#tab-sales-process .scheme-stage em{font-style:normal;color:var(--muted);font-size:.73rem}
#tab-sales-process .mv-raw{margin:10px 0;border:1px solid var(--line);border-radius:9px;padding:12px}
#tab-sales-process .mv-raw summary{cursor:pointer;font-weight:700}
@media(max-width:850px){#tab-sales-process .scheme-stages{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;
