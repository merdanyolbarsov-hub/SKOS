// Sales process presentation only; underlying records are not changed.
const brands={OZON:['Ozon','ozon'],WB:['Wildberries','wildberries'],YM:['Яндекс Маркет','yandex-market']};
const all=Object.keys(brands), F=Number.isFinite;
const nf=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const rf=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const n=x=>F(x)?nf.format(x):'—',rub=x=>F(x)?rf.format(x):'—',pct=(x,y)=>F(x)&&F(y)&&y>0?nf.format(x/y*100)+'%':'—';
const q=(o,k)=>o?.[k]?.qty, cents=(o,k)=>F(o?.[k]?.cents)?o[k].cents/100:null;
const add=(...xs)=>xs.every(F)?xs.reduce((s,x)=>s+x,0):null;
const known=(coverage,x)=>coverage&&F(x)?x:null;
const fact=(qty,money)=>({qty:F(qty)?qty:null,money:F(money)?money:null});
const ozFact=(o,k)=>fact(q(o,k),o?.[k]?.sellerRub);
const centsFact=(o,k)=>fact(q(o,k),cents(o,k));
const empty=()=>fact(null,null);
const formatCoverage=(d)=>n(d.coverage)+' / '+n(d.expected);
const stages=[
 ['assembly','📋','Сборка / обработка','warn'],['dispatch','📤','Ожидает отгрузки','warn'],['transit','🚚','В пути к покупателю','blue'],['pickup','📍','Ждут в ПВЗ','blue'],['active','📦','Активные WB без точной стадии','warn'],['delivered','📬','Доставлено / завершено','good'],['cancel','😔','Отказы и отмены','bad'],['other','❔','Иной / не сопоставленный статус','muted']
];
const main=[['ordered','🛒','Заказано товаров','blue'],['bought','✅','Подтверждённый выкуп','good'],['cancel','😔','Отказы и отмены','bad'],['returned','↩️','Возврат после выкупа','bad'],['transit','🚚','В пути к покупателю','blue'],['pickup','📍','Ждут покупателя в ПВЗ','blue']];
export function movementData(oz,wb,ym){
 const o=oz?.sums||{},s=oz?.stageMap||{},w=wb?.stat||{},y=ym?.stat||{};
 const oc=oz?.coverage,of=oz?.flowCoverage,wc=wb?.coverage,yc=ym?.coverage;
 const ozStage=k=>of?ozFact(s,k):empty(), wbStage=k=>wc?centsFact(w,k):empty(), ymStage=k=>yc?centsFact(y,k):empty();
 const oReturn=of?fact(oz?.moneyReturn?.qty,oz?.moneyReturn?.sellerRub):empty();
 const wDone=wc?fact(add(q(w,'purchased'),q(w,'returned')),add(cents(w,'purchased'),cents(w,'returned'))):empty();
 const yDone=yc?fact(add(q(y,'purchased'),ym.returns?.qty),add(cents(y,'purchased'),F(ym.returns?.cents)?ym.returns.cents/100:null)):empty();
 const yCancel=yc?fact(add(q(y,'cancelled'),ym.refusals?.qty),add(cents(y,'cancelled'),F(ym.refusals?.cents)?ym.refusals.cents/100:null)):empty();
 const data={
 OZON:{coverage:oc||0,expected:oz?.expected||0,orderCount:known(oc,o.orders),ordered:fact(known(oc,o.orderedUnits),known(oc,o.orderedSellerRub)),bought:of?fact(oz?.netBuyout?.qty,oz?.netBuyout?.sellerRub):empty(),returned:oReturn,assembly:ozStage('assembly'),dispatch:ozStage('dispatch'),transit:ozStage('transit'),pickup:ozStage('pickup'),active:empty(),delivered:ozStage('delivered'),cancel:ozStage('cancelled'),other:ozStage('other')},
 WB:{coverage:wc||0,expected:wb?.expected||0,orderCount:known(wc,wb?.orders),ordered:fact(known(wc,wb?.order?.qty),wc&&F(wb?.order?.cents)?wb.order.cents/100:null),bought:wbStage('purchased'),returned:wbStage('returned'),assembly:empty(),dispatch:empty(),transit:empty(),pickup:wbStage('pickup'),active:wbStage('active'),delivered:wDone,cancel:wbStage('refused'),other:wc&&F(wb?.order?.qty)&&F(wb?.cohort?.qty)&&wb.order.qty>=wb.cohort.qty?fact(wb.order.qty-wb.cohort.qty,null):empty()},
 YM:{coverage:yc||0,expected:ym?.expected||0,orderCount:known(yc,ym?.orders),ordered:fact(known(yc,ym?.order?.qty),yc&&F(ym?.order?.cents)?ym.order.cents/100:null),bought:ymStage('purchased'),returned:yc?fact(ym.returns?.qty,F(ym.returns?.cents)?ym.returns.cents/100:null):empty(),assembly:ymStage('assembly'),dispatch:empty(),transit:ymStage('transit'),pickup:ymStage('pickup'),active:empty(),delivered:yDone,cancel:yCancel,other:empty()}
 };
 return data;
}
function aggregate(data,selected,key){
 const ok=selected.filter(m=>F(data[m][key]?.qty)),moneyOK=selected.filter(m=>F(data[m][key]?.money));
 return {qty:ok.length?add(...ok.map(m=>data[m][key].qty)):null,money:moneyOK.length?add(...moneyOK.map(m=>data[m][key].money)):null,ok,moneyOK};
}
const labelScope=(selected,ok)=>ok.length===selected.length?'':ok.length?' · '+ok.map(m=>brands[m][0]).join(' + '):' · нет данных';
function icon(m){return '<img src="assets/marketplaces/'+brands[m][1]+'.png" width="24" height="24" alt="">'}
export function renderMovementOverview(host,oz,wb,ym,market='ALL'){
 const selected=market==='ALL'?all:[market],data=movementData(oz,wb,ym),agg=k=>aggregate(data,selected,k),ordered=agg('ordered');
 const orderMarkets=selected.filter(m=>F(data[m].orderCount));
 const totalOrders=orderMarkets.length?orderMarkets.reduce((a,m)=>a+data[m].orderCount,0):null;
 const complete=selected.every(m=>data[m].coverage&&data[m].coverage===data[m].expected);
 const scope=market==='ALL'?'Все три площадки':brands[market][0];
 const moneyLine=(a)=>F(a.money)?rub(a.money)+labelScope(selected,a.moneyOK):'Сумма не подтверждена';
 const pills=(k,a)=>k==='ordered'?(ordered.qty>0?'100%':'—'):pct(a.qty,ordered.qty);
 const card=([k,emoji,name,tone])=>{const a=agg(k);return '<article class="mv-kpi '+tone+'"><header><span class="mv-emoji" aria-hidden="true">'+emoji+'</span><b>'+pills(k,a)+'</b></header><h3>'+name+'</h3><strong>'+n(a.qty)+' <small>шт.</small></strong><div class="mv-money">'+moneyLine(a)+'</div><p>'+(k==='ordered'?n(totalOrders)+' заказов · наша цена'+labelScope(selected,orderMarkets):'От исходной группы'+labelScope(selected,a.ok))+'</p></article>';};
 let html='<style>'+styles+'</style><section class="mv-board"><header class="mv-top"><div><span class="mv-kicker">SKOS · ОПЕРАЦИОННЫЙ КОНТРОЛЬ</span><h2>Движение заказов по площадкам</h2><p>Что стало с каждым заказанным товаром · '+scope+'</p></div><span class="mv-coverage '+(complete?'good':'warn')+'">'+(complete?'✓ Период сверён':'⚠ Охват неполный')+'</span></header><div class="mv-tabs" aria-label="Площадки">'+['ALL',...all].map(m=>'<button type="button" data-mv-market="'+m+'" aria-pressed="'+(market===m)+'">'+(m==='ALL'?'🌐 Все площадки':icon(m)+brands[m][0])+'</button>').join('')+'</div><div class="mv-coverage-row">'+selected.map(m=>'<span>'+icon(m)+brands[m][0]+' <b>'+formatCoverage(data[m])+'</b> кабинет-дней</span>').join('')+'</div><div class="mv-kpi-grid">'+main.map(card).join('')+'</div>';
 html+='<section class="mv-section"><h3>📊 Где находятся товары</h3><p>Доли от всей исходной группы; выкуп и денежный возврат — подгруппы доставленных и завершённых заказов.</p><div class="mv-stage-grid">';
 for(const [k,emoji,name,tone] of stages){const a=agg(k);html+='<article class="mv-stage '+tone+'"><span>'+emoji+' '+name+'</span><div><b>'+n(a.qty)+' шт.</b><em>'+pct(a.qty,ordered.qty)+'</em></div><small>'+moneyLine(a)+(a.moneyOK.join()===a.ok.join()?'':labelScope(selected,a.ok))+'</small></article>';}
 html+='</div><p class="mv-note">На WB точная стадия до ПВЗ не подтверждена. Не считаем неизвестную стадию равной нулю. Суммы — наша цена, не фактическая выручка.</p></section><section class="mv-section"><h3>🏬 Сравнение площадок</h3><div class="mv-markets">';
 for(const m of selected){const d=data[m];html+='<article class="mv-market"><header>'+icon(m)+'<b>'+brands[m][0]+'</b><span>'+formatCoverage(d)+'</span></header><div class="mv-market-total"><span>Заказано</span><strong>'+n(d.ordered.qty)+' шт.</strong><small>'+rub(d.ordered.money)+' · '+n(d.orderCount)+' заказов</small></div>';
 for(const [k,emoji,name,tone] of main.slice(1)){const a=d[k],p=F(a.qty)&&d.ordered.qty>0?a.qty/d.ordered.qty*100:0;html+='<div class="mv-mini '+tone+'"><div><span>'+emoji+' '+name+'</span><b>'+n(a.qty)+' шт. · '+pct(a.qty,d.ordered.qty)+'</b></div><i><em style="width:'+Math.min(100,Math.max(0,p))+'%"></em></i><small>'+rub(a.money)+'</small></div>';}
 html+='<button class="mv-detail-button" data-mv-detail="'+m+'" type="button">Товары, размеры и статусы ↓</button></article>';}
 html+='</div></section></section>';
 host.innerHTML=html;
 for(const b of host.querySelectorAll('[data-mv-market]'))b.addEventListener('click',()=>{const select=document.getElementById('sp-market');if(select&&select.value!==b.dataset.mvMarket){select.value=b.dataset.mvMarket;select.dispatchEvent(new Event('change',{bubbles:true}));}});
 for(const b of host.querySelectorAll('[data-mv-detail]'))b.addEventListener('click',()=>document.getElementById('mv-detail-'+b.dataset.mvDetail)?.scrollIntoView({behavior:'smooth',block:'start'}));
}
const styles=`
#tab-sales-process .mv-board{--mv-border:var(--line);margin-bottom:22px;color:var(--ink);font-variant-numeric:tabular-nums}
#tab-sales-process .mv-top{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:17px 0}
#tab-sales-process .mv-kicker{font-size:.75rem;color:var(--blue-ink);font-weight:800;letter-spacing:.1em}
#tab-sales-process .mv-top h2{font-size:clamp(1.4rem,2.5vw,2.2rem);font-weight:850;letter-spacing:-.035em;margin:5px 0}
#tab-sales-process .mv-top p,.mv-section>p{font-size:.91rem;color:var(--muted);line-height:1.45}
#tab-sales-process .mv-coverage{background:var(--tone-fill);color:var(--tone);border-radius:25px;padding:8px 12px;font-size:.85rem;font-weight:750;white-space:nowrap}
#tab-sales-process .mv-tabs{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 12px}
#tab-sales-process .mv-tabs button{background:var(--surface);color:var(--ink);border:1px solid var(--line);display:flex;align-items:center;gap:8px;padding:9px 13px;border-radius:10px;font-weight:750;cursor:pointer;font-size:.9rem}
#tab-sales-process .mv-tabs button[aria-pressed=true]{background:var(--blue-fill);border-color:var(--blue-ink);color:var(--blue-ink)}
#tab-sales-process .mv-tabs img,.mv-market img,.mv-coverage-row img{object-fit:contain;border-radius:5px}
#tab-sales-process .mv-coverage-row{display:flex;flex-wrap:wrap;gap:9px;background:var(--inside);border:1px solid var(--line);border-radius:12px;padding:10px;margin-bottom:14px}
#tab-sales-process .mv-coverage-row span{display:flex;align-items:center;gap:6px;font-size:.8rem;color:var(--muted)}
#tab-sales-process .mv-coverage-row img{width:18px;height:18px}
#tab-sales-process .mv-kpi-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
#tab-sales-process .mv-kpi{background:linear-gradient(145deg,var(--surface),var(--inside));border:1px solid var(--line);border-top:3px solid var(--tone);border-radius:16px;padding:16px;min-width:0;display:flex;flex-direction:column;gap:7px;box-shadow:var(--surface-shadow)}
#tab-sales-process .mv-kpi header{display:flex;align-items:center;justify-content:space-between;gap:5px}
#tab-sales-process .mv-emoji{display:grid;place-items:center;background:var(--tone-fill);height:42px;width:42px;border-radius:12px;font-size:1.55rem}
#tab-sales-process .mv-kpi header b{color:var(--tone);background:var(--tone-fill);border-radius:8px;padding:6px 9px;font-size:.95rem}
#tab-sales-process .mv-kpi h3{font-size:1rem;margin:3px 0;font-weight:780;line-height:1.2}
#tab-sales-process .mv-kpi strong{font-size:clamp(1.75rem,3vw,2.7rem);line-height:1.1;letter-spacing:-.045em;color:var(--tone);overflow-wrap:anywhere}
#tab-sales-process .mv-kpi strong small{font-size:.85rem;font-weight:650}
#tab-sales-process .mv-money{font-size:.98rem;font-weight:750;overflow-wrap:anywhere;line-height:1.3}
#tab-sales-process .mv-kpi p,.mv-stage small,.mv-note{font-size:.79rem;color:var(--muted);line-height:1.45}
#tab-sales-process .mv-section{background:var(--surface);border:1px solid var(--line);border-radius:17px;margin:16px 0;padding:16px}
#tab-sales-process .mv-section h3{font-size:1.2rem;margin:0 0 7px;font-weight:820}
#tab-sales-process .mv-stage-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin:12px 0}
#tab-sales-process .mv-stage{display:flex;flex-direction:column;gap:7px;background:var(--inside);border:1px solid var(--line);border-left:3px solid var(--tone,var(--muted));padding:12px;border-radius:10px}
#tab-sales-process .mv-stage span{font-size:.88rem;font-weight:700}
#tab-sales-process .mv-stage div{display:flex;flex-wrap:wrap;gap:6px;justify-content:space-between;align-items:baseline}
#tab-sales-process .mv-stage b{font-size:1.2rem;color:var(--tone,var(--muted))}
#tab-sales-process .mv-stage em{font-style:normal;font-size:.82rem;color:var(--tone,var(--muted))}
#tab-sales-process .mv-markets{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:12px}
#tab-sales-process .mv-market{background:var(--inside);border:1px solid var(--line);padding:14px;border-radius:13px;min-width:0}
#tab-sales-process .mv-market header{display:flex;align-items:center;gap:8px;font-size:1rem}
#tab-sales-process .mv-market header span{margin-left:auto;color:var(--muted);font-size:.78rem}
#tab-sales-process .mv-market-total{display:grid;gap:5px;margin:12px 0}
#tab-sales-process .mv-market-total span{font-size:.85rem;color:var(--muted)}
#tab-sales-process .mv-market-total strong{color:var(--blue-ink);font-size:1.7rem}
#tab-sales-process .mv-market-total small,.mv-mini small{font-size:.79rem;color:var(--muted)}
#tab-sales-process .mv-mini{padding:9px 0;border-top:1px solid var(--line)}
#tab-sales-process .mv-mini div{display:flex;flex-wrap:wrap;justify-content:space-between;gap:5px;font-size:.85rem}
#tab-sales-process .mv-mini b{color:var(--tone)}
#tab-sales-process .mv-mini i{display:block;height:6px;border-radius:5px;background:var(--surface);overflow:hidden;margin:6px 0}
#tab-sales-process .mv-mini em{display:block;height:100%;background:var(--tone);border-radius:5px}
#tab-sales-process .mv-detail-button{width:100%;padding:9px;color:var(--blue-ink);background:var(--blue-fill);border:1px solid var(--line);border-radius:8px;font-size:.85rem;font-weight:700;cursor:pointer}
#tab-sales-process .mv-raw{margin:12px 0;border:1px solid var(--line);border-radius:12px;padding:12px;background:var(--surface)}
#tab-sales-process .mv-raw summary{cursor:pointer;font-size:.95rem;font-weight:750}
#tab-sales-process .mv-detail-heading{display:flex;align-items:center;gap:10px;font-size:1.35rem;line-height:1.3;padding:16px 0 8px;border-top:2px solid var(--line);margin-top:28px}
#tab-sales-process .mv-detail-heading img{width:28px;height:28px;border-radius:6px}
#tab-sales-process .mv-platform-detail{scroll-margin-top:24px}
@media(max-width:1050px){#tab-sales-process .mv-kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}#tab-sales-process .mv-stage-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:550px){#tab-sales-process .mv-top{align-items:start;flex-direction:column}#tab-sales-process .mv-kpi{padding:12px}#tab-sales-process .mv-kpi h3{font-size:.9rem}#tab-sales-process .mv-kpi strong{font-size:1.7rem}#tab-sales-process .mv-money{font-size:.83rem}#tab-sales-process .mv-emoji{height:34px;width:34px;font-size:1.25rem}#tab-sales-process .mv-coverage-row span{font-size:.7rem}#tab-sales-process .mv-section{padding:12px}}
`;
