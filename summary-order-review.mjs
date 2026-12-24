// Read-only enrichment of existing order/finance snapshots. No changes to the source ledger.
const finite=Number.isFinite;
const days=(a,b)=>Math.floor((Date.parse(b)-Date.parse(a))/864e5)+1;
const dayRows=(details,kind,ids,range)=>details.filter(s=>s.kind===kind&&ids.includes(s.shop)&&!s.stale).flatMap(s=>s.rows.filter(r=>r[0]>=range.from&&r[0]<=range.through).map(r=>[...r,s.shop]));
const coverage=(rows,stage)=>new Set(rows.filter(r=>r[1]===stage).map(r=>r[9]+'|'+r[0])).size;
const qty=r=>r.reduce((s,x)=>s+x[5],0);
const cent=r=>r.reduce((s,x)=>s+(finite(x[6])?x[6]:0),0);
function buyer(details,kind,ids,range,ordered){
 const rows=dayRows(details,kind,ids,range).filter(r=>r[1]==='orderedBuyer');
 const known=qty(rows),value=cent(rows),expected=days(range.from,range.through)*ids.length;
 const full=coverage(rows,'orderedBuyer')===expected&&finite(ordered)&&known===ordered&&rows.every(r=>finite(r[6])||r[5]===0);
 return {known,amount:rows.length?value:null,full,total:full?value:null,ordered,coverage:coverage(rows,'orderedBuyer'),expected};
}
function cashAccrual(details,ids,range){
 const rows=dayRows(details,'ymCashAccrual',ids,range),expected=days(range.from,range.through)*ids.length;
 if(!['settled','pending'].every(k=>coverage(rows,k)===expected&&rows.filter(r=>r[1]===k).every(r=>finite(r[6]))))return {total:null,settled:null,pending:null};
 const val=k=>cent(rows.filter(r=>r[1]===k));
 return {total:val('settled')+val('pending'),settled:val('settled'),pending:val('pending')};
}
export function addReviewData(details,range,wb,ym){
 if(wb){wb.flowFull=wb.ids.every(id=>details.some(s=>s.shop===id&&s.kind==='wbOrders'&&!s.stale&&s.from<=range.from&&s.through>=range.through));wb.buyer=buyer(details,'wbBuyer',wb.ids,range,wb.flowFull?wb.cohort?.qty:wb.order?.qty);wb.buyer.source='лента заказов';wb.buyer.summaryUnits=wb.order?.qty;if(!wb.flowFull){wb.buyer.full=false;wb.buyer.total=null;}}
 if(ym){ym.buyer=buyer(details,'ymBuyer',ym.ids,range,ym.order?.qty);ym.cashAccrual=cashAccrual(details,ym.ids,range);ym.flowFull=ym.ids.every(id=>details.some(s=>s.shop===id&&s.kind==='ymOrders'&&!s.stale&&s.from<=range.from&&s.through>=range.through));}
 return {wb,ym};
}
const n=v=>finite(v)?v.toLocaleString('ru-RU'):'—';
const pct=(v,total)=>finite(v)&&total>0?(v/total*100).toLocaleString('ru-RU',{maximumFractionDigits:2})+'%':'—';
export function flowTable(wb,ym,selected){
 const models=[];
 if(selected.includes('WB')&&wb?.order&&wb.flowFull){
  const stat=wb.stat,raw=wb.raw||[],total=wb.order.qty;
  const count=k=>qty(raw.filter(r=>r[1]===k));
  const rows=[['Подтверждённый выкуп',count('purchased'),'good'],['Отказы / отмены',count('refused'),'bad'],['Возврат после выкупа',count('returned'),'bad'],['В ПВЗ, ждёт покупателя',count('pickup'),'blue'],['В работе / в пути до ПВЗ · точный этап не указан',count('active'),'warn']];
  models.push({name:'Wildberries',total,rows});
 }
 if(selected.includes('YM')&&ym?.order&&ym.flowFull){
  const stat=ym.stat,total=ym.order.qty;
  const rows=[['Подтверждённый выкуп',stat.purchased.qty,'good'],['Отказы / отмены',stat.cancelled.qty+ym.refusals.qty,'bad'],['Возврат после выкупа',ym.returns.qty,'bad'],['В ПВЗ, ждёт покупателя',stat.pickup.qty,'blue'],['В пути к покупателю',stat.transit.qty,'blue'],['Оформлено / ожидает обработки',stat.assembly.qty,'warn']];
  models.push({name:'Яндекс Маркет',total,rows});
 }
 if(!models.length)return '';
 return '<section class="sp-board-section xc-flow-review"><header><h2>Куда делись заказанные товары</h2><p>Взаимоисключающие статусы на момент выгрузки; все товары, включая находящиеся в процессе.</p></header><div class="xc-market-grid">'+models.map(m=>{
  const total=m.rows.reduce((s,r)=>s+r[1],0),gap=m.total-total;
  const rows=m.rows;
  return '<article class="xc-market"><header><h3>'+m.name+'</h3><p>По ленте <b>'+n(total)+' шт.</b> · дневная сводка '+n(m.total)+' шт. · '+(gap===0?'Сошлось':gap>0?'В сводке на '+n(gap)+' шт. больше':'В ленте на '+n(-gap)+' шт. больше')+'</p></header>'+rows.map(([label,qty,tone])=>'<div class="xc-status-row '+tone+'"><span>'+label+'</span><b>'+n(qty)+' шт.</b><small>'+pct(qty,total)+'</small></div>').join('')+'<div class="xc-flow-total">Итого по статусам <b>'+n(total)+' шт.</b></div></article>';
 }).join('')+'</div></section>';
}
