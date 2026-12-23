// Read-only payout calendar, using private DOT report snapshots, not bank statements.
const platforms={OZON:{name:'Ozon',logo:'ozon',kind:'ozPayout',shops:{'3382282':'3382282','189791':'189791','721932':'721932'}},WB:{name:'Wildberries',logo:'wildberries',kind:'wbPayout',shops:{'3382282':'250037737','189791':'208229','721932':'1138201'}},YM:{name:'Яндекс Маркет',logo:'yandex-market',kind:'ymPayout',shops:{'3382282':'82853934','189791':'70864889','721932':'191896135'}}};
const names={'3382282':'ООО «СКОС»','189791':'MSKOS','721932':'KEMOFF'};
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rub=n=>Number.isFinite(n)?(n/100).toLocaleString('ru-RU',{style:'currency',currency:'RUB'}):'—';
const fmtDate=d=>d?d.split('-').reverse().join('.'):'—';
const sum=rows=>rows.reduce((s,r)=>s+r.amount,0);
const precise=rows=>rows.some(r=>/Округление/.test(r.note));
const amount=rows=>(precise(rows)?'≈ ':'')+rub(sum(rows));
const brand=m=>'<img src="assets/marketplaces/'+platforms[m].logo+'.png" width="21" height="21" alt="">'+platforms[m].name;
const mskDay=t=>new Date(Date.parse(t)+3*3600000).toISOString().slice(0,10);
export function payoutData(details,shop='ALL',market='ALL'){
 const selected=market==='ALL'?Object.keys(platforms):[market],legal=shop==='ALL'?Object.keys(names):[shop];
 const groups=[],rows=[];
 for(const m of selected)for(const org of legal){
  const p=platforms[m];if(!p||!p.shops[org])continue;
  const id=p.shops[org],sn=(details||[]).filter(s=>s.kind===p.kind&&s.shop===id).sort((a,b)=>b.asOf.localeCompare(a.asOf))[0];
  groups.push({m,org,covered:!!sn,asOf:sn?.asOf,stale:sn?.stale,from:sn?.from});
  if(!sn)continue;
  const unique=new Set();
  for(const r of sn.rows){const [date,status,idx,type,period,qty,cents,doc,note]=r;const key=[date,status,idx].join('|');if(unique.has(key)||!Number.isSafeInteger(cents))continue;unique.add(key);
   rows.push({m,org,date,status,type,period,amount:cents,doc,note,asOf:sn.asOf});}
 }
 return {selected,legal,groups,rows};
}
const tag=(m)=>'<span class="pay-brand">'+brand(m)+'</span>';
const row=(r)=>'<tr><td>'+esc(fmtDate(r.date))+'</td><td>'+tag(r.m)+'</td><td>'+esc(names[r.org])+'</td><td>'+esc(r.period||'—')+'</td><td><b>'+(precise([r])?'≈ ':'')+rub(r.amount)+'</b></td><td>'+esc(r.type)+(r.doc?' · № '+esc(r.doc):'')+'<small>'+esc(r.note)+'</small></td></tr>';
function table(head,rows){return '<div class="pay-table-scroll"><table class="pay-table"><thead><tr>'+head.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';}
const card=(label,value,note,tone)=>'<article class="pay-kpi '+tone+'"><span>'+label+'</span><strong>'+value+'</strong><small>'+note+'</small></article>';
export function paintPayoutOverview(host,details,shop='ALL',market='ALL'){
 const {selected,legal,groups,rows}=payoutData(details,shop,market);
 const covered=groups.filter(x=>x.covered).length,asOf=groups.map(x=>x.asOf).filter(Boolean).sort().at(-1);
 const planned=rows.filter(r=>r.status==='planned').sort((a,b)=>a.date.localeCompare(b.date)),processing=rows.filter(r=>r.status==='processing'),available=rows.filter(r=>r.status==='available'),sent=rows.filter(r=>r.status==='sent').sort((a,b)=>b.date.localeCompare(a.date));
 const dates=[...new Set(planned.map(x=>x.date))];
 const next=dates[0],last=dates.at(-1);
 const historyDays=asOf?mskDay(asOf):null;
 const groupNote=covered===groups.length?'Все выбранные кабинеты':'Только проверенные '+covered+' из '+groups.length+' кабинетов';
 const moneyOrDash=(r,confirmed)=>r.length?amount(r):confirmed?'0,00 ₽':'—';
 const scheduleKnown=groups.some(g=>g.m!=='WB'&&g.covered),wbKnown=groups.some(g=>g.m==='WB'&&g.covered);
 let html='<style>'+css+'</style><section class="pay-board"><header class="pay-title"><div><span class="pay-kicker">SKOS FINANCE / ДЕНЕЖНЫЙ КАЛЕНДАРЬ</span><h2>💳 Ожидаемые выплаты</h2><p>Сколько денег ждём, за какой период, и что уже отправлено. Не банковская выписка.</p></div><span class="pay-status">'+covered+' / '+groups.length+' кабинетов'+(asOf?' · '+esc(fmtDate(historyDays)):'')+'</span></header>';
 html+='<div class="pay-grid">'+card('📅 По графику',moneyOrDash(planned,scheduleKnown),dates.length?fmtDate(next)+' — '+fmtDate(last)+' · суммы могут меняться':groupNote,'blue')+card('⏳ В обработке WB',moneyOrDash(processing,wbKnown),'Заявки, дата платежа не подтверждена','warn')+card('💰 Доступно к выводу WB',moneyOrDash(available,wbKnown),'Нет назначенной даты · не отправлено','warn')+card('✅ Отправлено в банк',moneyOrDash(sent,covered>0),'История 01.12–'+(historyDays?fmtDate(historyDays):'—')+' · по реестрам','good')+'</div>';
 html+='<div class="pay-disclaimer">≈ означает округление исходной суммы Ozon до рубля. Платежи WB в обработке и доступные к выводу не складываются с календарём назначенных выплат. Фактическое зачисление на банковский счёт пока не сверяем.</div>';
 html+='<h3>📆 Календарь предстоящих платежей</h3>';
 if(planned.length){html+='<div class="pay-days">'+dates.map(date=>{const a=planned.filter(r=>r.date===date);return '<article class="pay-day"><header><span>'+fmtDate(date)+'</span><strong>'+amount(a)+'</strong></header>'+selected.filter(m=>a.some(r=>r.m===m)).map(m=>'<div>'+tag(m)+'<b>'+amount(a.filter(r=>r.m===m))+'</b></div>').join('')+'</article>';}).join('')+'</div>'+table(['Планируемая дата','Площадка','Магазин','Период начислений','Ожидаем','Основание / статус'],planned.map(row));}
 else html+='<p class="pay-muted">Нет назначенных дат по выбранным кабинетам. WB показывает заявки и доступную сумму отдельно.</p>';
 if(processing.length||available.length){html+='<h3>⌛ Wildberries · без назначенной даты</h3>'+table(['Дата заявки / среза','Магазин','Статус','Сумма','Номер / примечание'],[...processing,...available].map(r=>'<tr><td>'+fmtDate(r.date)+'</td><td>'+esc(names[r.org])+'</td><td>'+esc(r.type)+(r.status==='processing'?' · в обработке':'')+'</td><td><b>'+rub(r.amount)+'</b></td><td>'+esc(r.doc||'—')+'<small>'+esc(r.note)+'</small></td></tr>'));}
 html+='<h3>✅ Отправленные выплаты по площадкам</h3><p class="pay-muted">Дата отправки Ozon и Яндекса; дата обработки банком по данным WB. История c 01.12.2026 по дату сверки; не зависит от периода заказов в верхнем фильтре.</p><div class="pay-platform-grid">'+selected.map(m=>{let a=sent.filter(r=>r.m===m),g=groups.filter(g=>g.m===m);return '<article class="pay-platform"><span>'+tag(m)+'</span><strong>'+moneyOrDash(a,g.every(x=>x.covered))+'</strong>'+legal.map(org=>{const gg=g.find(x=>x.org===org);return '<div><span>'+esc(names[org])+'</span><b>'+moneyOrDash(a.filter(r=>r.org===org),gg?.covered)+'</b></div>';}).join('')+'</article>';}).join('')+'</div>';
 html+='<details class="pay-history" open><summary>История отправленных платежей · '+sent.length+' записей</summary><div class="pay-filter"><label>С даты <input type="date" id="pay-from" value="2026-12-01" min="2026-12-01" max="'+esc(historyDays||'2026-12-23')+'"></label><label>По дату <input type="date" id="pay-through" value="'+esc(historyDays||'2026-12-23')+'" min="2026-12-01" max="'+esc(historyDays||'2026-12-23')+'"></label><strong id="pay-filter-total">'+moneyOrDash(sent,covered>0)+'</strong></div><div id="pay-sent-rows">'+table(['Отправка / обработка','Площадка','Магазин','Период начислений','Сумма','Документ / статус'],sent.map(row))+'</div></details>';
 html+='<div class="pay-disclaimer">Источники: Ozon «Выплаты», Яндекс Маркет «Финансы → Выплаты», WB «История вывода» и «Доступно к выводу». Данные сохраняются отдельно от финансовых начислений, без повторного прибавления к выручке. '+esc(groupNote)+(groups.some(g=>g.stale)?' · Есть незавершённое обновление.':'')+'</div></section>';
 host.innerHTML=html;
 const from=host.querySelector('#pay-from'),through=host.querySelector('#pay-through');
 for(const e of [from,through])e?.addEventListener('change',()=>{if(!from.value||!through.value||from.value>through.value)return;const a=sent.filter(r=>r.date>=from.value&&r.date<=through.value);host.querySelector('#pay-filter-total').textContent=moneyOrDash(a,covered>0);host.querySelector('#pay-sent-rows').innerHTML=table(['Отправка / обработка','Площадка','Магазин','Период начислений','Сумма','Документ / статус'],a.map(row));});
}
const css=`
#payout-overview{min-width:0;width:100%;margin:20px 0}
.pay-board{border:1px solid var(--line);border-radius:17px;background:var(--surface);padding:18px;color:var(--ink);box-shadow:var(--surface-shadow);font-variant-numeric:tabular-nums}
.pay-title{display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:15px}
.pay-title h2{font-size:clamp(1.4rem,2.2vw,1.9rem);margin:4px 0}.pay-kicker{font-size:.72rem;color:var(--blue-ink);font-weight:800;letter-spacing:.08em}
.pay-title p,.pay-muted,.pay-disclaimer{color:var(--muted);line-height:1.5;font-size:.82rem}
.pay-status{color:var(--profit);background:var(--profit-fill);padding:7px 10px;border-radius:20px;font-size:.76rem;font-weight:750;white-space:nowrap}
.pay-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.pay-kpi{--pt:var(--blue-ink);border:1px solid var(--line);background:var(--inside);border-top:3px solid var(--pt);border-radius:13px;padding:13px;display:grid;gap:8px;min-width:0}
.pay-kpi.good{--pt:var(--profit)}.pay-kpi.warn{--pt:var(--amber-ink)}
.pay-kpi span{font-size:.83rem;font-weight:700}.pay-kpi strong{color:var(--pt);font-size:clamp(1.12rem,1.9vw,1.8rem);overflow-wrap:anywhere}.pay-kpi small{color:var(--muted);font-size:.72rem;line-height:1.4}
.pay-disclaimer{background:var(--inside);border-radius:8px;border-left:3px solid var(--amber-ink);padding:10px 13px;margin:14px 0}
.pay-board h3{font-size:1.15rem;margin:22px 0 9px}
.pay-days{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:9px;margin-bottom:14px}
.pay-day{border:1px solid var(--line);background:var(--inside);border-radius:11px;padding:12px;min-width:0}
.pay-day header{display:grid;gap:5px;padding-bottom:8px;border-bottom:1px solid var(--line)}.pay-day header span{color:var(--muted);font-size:.8rem}.pay-day header strong{color:var(--blue-ink);font-size:1.25rem;overflow-wrap:anywhere}
.pay-day>div,.pay-platform>div{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:4px;margin-top:8px;font-size:.77rem}
.pay-brand{display:inline-flex;gap:6px;align-items:center;font-weight:700}.pay-brand img{border-radius:4px;object-fit:contain}
.pay-table-scroll{overflow:auto;width:100%}.pay-table{width:100%;border-collapse:collapse;font-size:.82rem}.pay-table th,.pay-table td{text-align:left;border-bottom:1px solid var(--line);padding:10px 8px;vertical-align:top}.pay-table th{color:var(--muted);font-size:.71rem;white-space:nowrap}.pay-table td small{display:block;color:var(--muted);margin-top:3px;font-size:.72rem;min-width:100px}.pay-table td b{white-space:nowrap}
.pay-platform-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:10px;margin:12px 0}.pay-platform{padding:13px;background:var(--inside);border:1px solid var(--line);border-radius:12px}.pay-platform>strong{display:block;font-size:1.35rem;color:var(--profit);margin:9px 0}.pay-platform>div{padding:7px 0;border-top:1px solid var(--line)}
.pay-history{border:1px solid var(--line);border-radius:10px;padding:12px;margin-top:14px}.pay-history summary{font-weight:750;cursor:pointer}.pay-filter{display:flex;gap:10px;align-items:end;flex-wrap:wrap;margin:12px 0}.pay-filter label{display:grid;gap:4px;color:var(--muted);font-size:.76rem}.pay-filter input{border:1px solid var(--line);border-radius:7px;background:var(--inside);color:var(--ink);padding:6px}.pay-filter strong{margin-left:auto;color:var(--profit)}
@media(max-width:1000px){.pay-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:550px){.pay-title{align-items:start;flex-direction:column}.pay-board{padding:12px}.pay-kpi{padding:9px}.pay-kpi strong{font-size:1.07rem}.pay-kpi span{font-size:.75rem}.pay-kpi small{font-size:.67rem}}
`;
