const kinds=['sale','return','commission','acquiring','logistics','reverse','advertising','storage','penalty','other','adjustment'];
const n=v=>Number.isFinite(v)?v.toLocaleString('ru-RU',{maximumFractionDigits:2}):'—';
const money=v=>Number.isFinite(v)?(v/100).toLocaleString('ru-RU',{style:'currency',currency:'RUB'}):'—';
const pc=(a,b)=>Number.isFinite(a)&&b>0?n(a/b*100)+'%':'—';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=s=>String(s||'').trim().toUpperCase().replace(/Ё/g,'Е').replace(/\s+/g,' ');
const dateRange=(f,t)=>{const d=[];for(let x=Date.parse(f);x<=Date.parse(t);x+=86400000)d.push(new Date(x).toISOString().slice(0,10));return d;};
const blank=()=>({amounts:Object.fromEntries(kinds.map(k=>[k,0])),sold:0,returned:0,cost:0,costKnown:0,costMissing:0,netQty:0,unassigned:0});
function rowInto(x,r,cost){
 const [d,k,code,art,title,q,v,,size]=r;
 x.amounts[k]+=v;
 if(k==='sale'||k==='return'){
  if(k==='sale')x.sold+=q;else x.returned+=q;
  x.netQty+=(k==='sale'?q:-q);
  if(q){const c=cost?.({art,code,title,size,mp:x.mp,org:x.org,id:x.id},d);if(c?.rub>0){x.cost+=Math.round(c.rub*100)*q*(k==='sale'?1:-1);x.costKnown+=Math.abs(q);}else x.costMissing+=Math.abs(q);}
 }
}
function finish(x){x.revenue=x.amounts.sale+x.amounts.return;x.accrued=Object.values(x.amounts).reduce((s,v)=>s+v,0);x.contribution=x.costMissing?null:x.accrued-x.cost;return x;}
export function computeLedger(details,accounts,range,cost){
 const result=[],items=[];
 for(const a of accounts){
  const k=a.mp==='OZON'?'ozLedger':a.mp==='WB'?'wbLedger':'ymLedger';
  const snap=details.find(s=>s.shop===a.id&&s.kind===k&&!s.stale&&s.from<=range.from&&s.through>=range.through);
  const entry={...blank(),id:a.id,org:a.org,mp:a.mp,platform:a.platform,name:a.name,available:false,reason:'Детализация финансов не загружена',oldResult:a.result};
  if(!snap){result.push(entry);continue;}
  let eligible=snap.rows.filter(r=>r[0]>=range.from&&r[0]<=range.through);
  if(a.mp==='WB'){
   const cover=snap.rows.filter(r=>r[1]==='coverage'&&r[7]>=range.from&&r[0]<=range.through);
   const covered=new Set(cover.flatMap(r=>dateRange(r[7],r[0])));
   if(!dateRange(range.from,range.through).every(d=>covered.has(d))){entry.reason='Доступны только полные периоды финансовых отчётов WB';result.push(entry);continue;}
   eligible=eligible.filter(r=>r[7]>=range.from);
  }
  const g=new Map();entry.sourceRows=[];
  for(const r of eligible){const [d,k,code,art,title,q,v,,size]=r;if(!kinds.includes(k))continue;
   entry.sourceRows.push(r);rowInto(entry,r,cost);
   if(!art){entry.unassigned+=v;continue;}
   const key=[a.mp,a.id,norm(art),norm(size)].join('|');
   if(!g.has(key))g.set(key,{...blank(),key,mp:a.mp,id:a.id,org:a.org,name:a.name,platform:a.platform,art,code,title,size,sourceRows:[]});
   g.get(key).sourceRows.push(r);rowInto(g.get(key),r,cost);
  }
  entry.available=true;entry.reason='';finish(entry);
  const omitted=[...g.values()].filter(x=>x.costMissing).map(x=>finish(x));
  const mappedMissing=omitted.reduce((n,x)=>n+x.costMissing,0);
  if(mappedMissing===entry.costMissing){const removed=omitted.reduce((n,x)=>n+x.accrued,0),removedCost=omitted.reduce((n,x)=>n+x.cost,0);entry.knownProjection={contribution:entry.accrued-removed-(entry.cost-removedCost),cost:entry.cost-removedCost,excludedRevenue:omitted.reduce((n,x)=>n+x.revenue,0),excludedAccrual:removed,excluded:omitted.map(x=>({art:x.art,size:x.size,code:x.code,missing:x.costMissing,revenue:x.revenue,accrued:x.accrued}))};}
  entry.gap=Number.isFinite(a.result)?entry.accrued-a.result:null;result.push(entry);
  for(const x of g.values())items.push(finish(x));
 }
 return {accounts:result,items};
}
const t=(heads,rs)=>'<div class="ue-scroll"><table class="sp-table"><thead><tr>'+heads.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rs.map(row=>'<tr>'+row.map((x,i)=>i?'<td>'+x+'</td>':'<th scope="row">'+x+'</th>').join('')+'</tr>').join('')+'</tbody></table></div>';
const label=x=>esc(x.platform)+' · '+esc(x.name);
export function renderLedger(data,search='',page=0){
 const a=data.accounts,valid=a.filter(x=>x.available),known=valid.filter(x=>!x.costMissing);
 const all=k=>valid.length===a.length&&valid.every(x=>Number.isFinite(x[k]))?valid.reduce((s,x)=>s+x[k],0):null;
 const sales=all('revenue'),res=all('accrued'),cost=valid.some(x=>x.costKnown)?all('cost'):null,contrib=all('contribution'),un=all('unassigned'),miss=all('costMissing');
 const sorted=data.items.filter(x=>!search||[x.art,x.size,x.title,x.name,x.platform].join(' ').toLowerCase().includes(search.toLowerCase())).sort((x,y)=>(y.contribution??-Infinity)-(x.contribution??-Infinity));
 const eligible=data.items.filter(x=>x.contribution>0),total=eligible.reduce((s,x)=>s+x.contribution,0);let run=0;
 const classes=new Map([...eligible].sort((x,y)=>y.contribution-x.contribution||x.key.localeCompare(y.key)).map(x=>{const before=run;run+=x.contribution;return [x.key,before/total<.8?'A':before/total<.95?'B':'C'];}));
 const pages=Math.max(1,Math.ceil(sorted.length/100));page=Math.min(Math.max(0,page),pages-1);
 return '<section class="ue-panel"><h2>Финансовый результат до налогов · по отчётам</h2><p class="ue-note">Финансовая дата / полный отчётный период WB, не дата заказа. Себестоимость по месяцу операции (при возврате — оценка по действующей цене, не стоимость исходной партии). Отдельно показаны начисления без артикула. Не включает расходы компании и налоги; реклама WB вне отчёта не вычтена, так как требуется сверка её оплаты. Это результат по начислениям, не банковская выплата и не чистая прибыль.</p>'+
 '<div class="ue-kpis">'+[['Покрытие',valid.length+' / '+a.length,'Кабинеты с отчётами'],['Реализация после возвратов',money(sales),'Финансовая дата'],['Начислено после услуг',money(res),'Все строки отчётов'],['Себестоимость реализации',money(cost),n(miss)+' движений без цены'],['Результат до налогов и расходов компании',money(contrib),'По финансовым отчётам'],['Без артикула',money(un),'Включено в итог, не распределено']].map(([l,v,d])=>'<article class="ue-kpi"><small>'+l+'</small><strong>'+v+'</strong><span>'+d+'</span></article>').join('')+'</div>'+
 t(['Кабинет','Продано / возврат, шт.','Реализация','Комиссия / эквайринг','Лог. / обратно','Реклама в отчёте','Прочие и корректировки','Начислено','Себест. (нет цены, шт.)','Результат до налогов*','Без SKU','Разница со сводкой'],a.map(x=>{if(!x.available)return[label(x),...Array(10).fill('—'),esc(x.reason)];const f=x.amounts;return[label(x),n(x.sold)+' / '+n(x.returned),money(x.revenue),money(-f.commission)+' / '+money(-f.acquiring),money(-f.logistics)+' / '+money(-f.reverse),x.mp==='WB'?money(-f.advertising)+' <small>в финотчёте</small>':money(-f.advertising),money(f.adjustment+f.storage+f.penalty+f.other),money(x.accrued),money(x.costKnown||!x.costMissing?x.cost:null)+(x.costMissing?' <small>'+n(x.costMissing)+' без цены</small>':''),money(x.contribution),money(x.unassigned),money(x.gap)];}))+ 
 '<p class="ue-note">* Разница со сводкой — сверка с ранее загруженными начислениями. Если ненулевая, отчёты разных выгрузок; цифры не подменены. Расходы без SKU не включены в рейтинг товара.</p>'+
 '<h3>ABC по финансовому вкладу · все площадки</h3><p class="ue-note">Положительный вклад A/B/C, отрицательный отдельно. Выручка, расходы и себестоимость по одной финансовой базе; товарные расходы без артикула не распределяются. Позиции с неизвестной себестоимостью исключены из класса. Удержания WB за рекламу учтены в финансовом результате; расходы вне отчёта не подтверждены, вклад предварительный.</p>'+
 '<div class="ue-tools"><label>Артикул<input id="ledger-search" class="input" value="'+esc(search)+'" placeholder="Артикул, размер, кабинет"></label><button id="ledger-find" class="btn">Найти</button><button class="btn" id="ledger-prev" '+(page===0?'disabled':'')+'>← Назад</button><button class="btn" id="ledger-next" '+(page+1>=pages?'disabled':'')+'>Далее →</button></div><p class="ue-note">'+n(sorted.length)+' позиций · страница '+(page+1)+' / '+pages+'</p>'+
 t(['Класс','Кабинет','Артикул / размер','Продано / возврат','Реализация','Комиссия / эквайринг','Лог. / обратно','Реклама в отчёте','Прочие и корректировки','Себест.','Вклад по связанным строкам','Маржа','На фин. шт.'],sorted.slice(page*100,(page+1)*100).map(x=>{const f=x.amounts;return[classes.get(x.key)||(x.contribution==null?'—':x.contribution<0?'Минус':'C'),label(x),esc(x.art)+' <small>'+esc(x.size)+'</small>',n(x.sold)+' / '+n(x.returned),money(x.revenue),money(-f.commission)+' / '+money(-f.acquiring),money(-f.logistics)+' / '+money(-f.reverse),x.mp==='WB'?'—':money(-f.advertising),money(f.adjustment+f.storage+f.penalty+f.other),money(x.costKnown||!x.costMissing?x.cost:null)+(x.costMissing?' <small>частично</small>':''),money(x.contribution),pc(x.contribution,x.revenue),x.netQty>0&&x.contribution!=null?money(x.contribution/x.netQty):'—'];}))+'</section>';
}

