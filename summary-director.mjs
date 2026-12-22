/* The director view uses the same scoped daily records as the existing summary.
   All money is accumulated in integer kopecks. Missing fields never become zero. */
import {parseSummaryMoney as cents,summaryRubles as rubles,sumSummaryCents as add} from './summary-accounting.mjs?v=dot-three-accounts-1';

const names={'3382282':'ООО «СКОС»','189791':'MSKOS','721932':'KEMOFF'};
const keys=Object.keys(names);
const stages=['assembly','dispatch','transit','pickup','delivered','cancelled','other'];
const moneyFields=['orderedSellerRub','orderedBuyerRub','rev','ret','com','log','adv','storage','other','penalties','payoutAdjustments','pay','receivedPayout'];
const quantityFields=['orders','orderedUnits','sQty','rQty'];
const sum=(rows,read,money=false)=>{
  if(!rows.length)return null;
  const values=rows.map(read);
  if(!values.every(v=>Number.isFinite(v)))return null;
  return money?rubles(add(values.map(cents))):values.every(Number.isSafeInteger)?add(values):null;
};
const percent=(value,base)=>Number.isFinite(value)&&Number.isFinite(base)&&base>0?value/base*100:null;
const subtract=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?rubles(add([cents(a),-cents(b)])):null;
const total=(...vals)=>vals.every(Number.isFinite)?rubles(add(vals.map(cents))):null;
function aggregate(rows){
  const data=Object.fromEntries([...moneyFields,...quantityFields].map(k=>[k,sum(rows,r=>r.values[k],moneyFields.includes(k))]));
  data.realization=subtract(data.rev,data.ret);
  data.netUnits=Number.isSafeInteger(data.sQty)&&Number.isSafeInteger(data.rQty)?data.sQty-data.rQty:null;
  data.fees=total(data.com,data.log,data.adv,data.storage,data.other,data.penalties);
  data.services=total(data.com,data.storage,data.other,data.penalties);
  data.reconciled=total(data.realization,Number.isFinite(data.fees)?-data.fees:null,data.payoutAdjustments);
  data.payDiff=subtract(data.pay,data.reconciled);
  return data;
}
export function buildDirectorData(rows,dates,shop,scheme='ALL'){
  const expectedShops=shop==='ALL'?keys:shop?[shop]:[...new Set(rows.map(r=>r.shop).filter(Boolean))];
  const expected=dates.length*expectedShops.length;
  const coverage=new Set(rows.map(r=>r.date+'|'+r.shop)).size;
  const complete=expected>0&&coverage===expected&&scheme==='ALL'&&rows.every(r=>r.closed);
  const daily=dates.map(date=>{
    const group=rows.filter(r=>r.date===date), a=aggregate(group);
    return {date,...a,complete:expectedShops.length>0&&new Set(group.map(r=>r.shop)).size===expectedShops.length&&scheme==='ALL'&&group.every(r=>r.closed)};
  });
  const byShop=expectedShops.map(id=>{
    const group=rows.filter(r=>r.shop===id);
    return {id,name:names[id]||id,...aggregate(group),days:new Set(group.map(r=>r.date)).size,
      complete:dates.length>0&&new Set(group.map(r=>r.date)).size===dates.length&&scheme==='ALL'&&group.every(r=>r.closed)};
  });
  const flow=rows.filter(r=>r.orderFlow&&stages.every(k=>Number.isSafeInteger(r.orderFlow.stages?.[k]?.qty))&&Number.isSafeInteger(r.orderFlow.netBuyout?.qty)&&Number.isSafeInteger(r.orderFlow.moneyReturn?.qty));
  const ordered=sum(flow,r=>r.values.orderedUnits);
  const stage=Object.fromEntries(stages.map(k=>[k,sum(flow,r=>r.orderFlow.stages[k].qty)]));
  const balance=Object.values(stage).every(Number.isFinite)?add(Object.values(stage)):null;
  const buyout=sum(flow,r=>r.orderFlow.netBuyout.qty);
  const refunds=sum(flow,r=>r.orderFlow.moneyReturn.qty);
  const cohort=ordered!=null&&ordered===balance&&buyout>=0&&buyout<=ordered&&refunds>=0?{
    ordered,buyout,refunds,stage,open:add(['assembly','dispatch','transit','pickup'].map(k=>stage[k])),
    sellerBuyout:sum(flow,r=>r.orderFlow.netBuyout.sellerRub,true),covered:new Set(flow.map(r=>r.date+'|'+r.shop)).size,
    rate:percent(buyout,ordered),asOf:flow.map(r=>r.orderFlow.statusAsOf).filter(Boolean).sort()[0]
  }:null;
  return {totals:aggregate(rows),daily,byShop,cohort,coverage,expected,complete,first:dates[0],last:dates.at(-1)};
}
const nf=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const cf=new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1});
const pf=new Intl.NumberFormat('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:1});
const fmt=v=>Number.isFinite(v)?nf.format(v):'—';
const money=v=>Number.isFinite(v)?fmt(v)+' ₽':'—';
const pct=v=>Number.isFinite(v)?pf.format(v)+'%':'—';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=s=>s?.split('-').reverse().join('.')||'—';
const shortDate=s=>s?.slice(5).split('-').reverse().join('.')||'—';
const signed=v=>Number.isFinite(v)?(v>0?'+':'')+money(v):'—';
const row=(label,value,extra='',tone='')=>`<div class="sd-line ${tone}"><span>${label}${extra?'<small>'+extra+'</small>':''}</span><b>${value}</b></div>`;
const stat=(label,value,sub='',tone='')=>`<div class="sd-stat ${tone}"><span>${label}</span><strong>${value}</strong><small>${sub}</small></div>`;
function trend(data){
  const rows=data.daily.filter(r=>r.date>=data.first&&r.date<=data.last);
  if(!rows.some(r=>Number.isFinite(r.orderedSellerRub)||Number.isFinite(r.realization)))return '<p class="sd-empty">Нет дневных данных для графика.</p>';
  // Use actual daily values, including gaps; do not connect unavailable dates.
  const max=Math.max(1,...rows.flatMap(r=>[r.orderedSellerRub||0,r.orderedBuyerRub||0,r.realization||0]));
  const min=Math.min(0,...rows.flatMap(r=>[r.orderedSellerRub||0,r.orderedBuyerRub||0,r.realization||0]));
  const w=720,h=230,L=63,R=12,T=12,B=36,W=w-L-R,H=h-T-B;
  const x=i=>L+(i+.5)*W/rows.length, y=v=>T+H-(v-min)*H/(max-min);
  const grid=[0,.25,.5,.75,1].map(p=>`<line x1="${L}" x2="${w-R}" y1="${y(min+(max-min)*p)}" y2="${y(min+(max-min)*p)}" class="sd-gridline"/><text x="${L-8}" y="${y(min+(max-min)*p)+4}" text-anchor="end">${cf.format(min+(max-min)*p)}</text>`).join('');
  const bw=Math.max(1,Math.min(18,W/rows.length*.27));
  const bars=rows.map((r,i)=>{
    const bars=[['orderedSellerRub','sd-order-bar',-bw],['orderedBuyerRub','sd-buyer-bar',0]].map(([key,cls,shift])=>Number.isFinite(r[key])?`<rect x="${x(i)+shift}" y="${Math.min(y(r[key]),y(0))}" width="${bw-1>0?bw-1:bw}" height="${Math.abs(y(0)-y(r[key]))}" rx="2" class="${cls}" opacity="${r.complete?1:.45}"/>`:'').join('');
    const tick=i===0||i===rows.length-1||i%Math.max(1,Math.ceil(rows.length/8))===0?`<text x="${x(i)}" y="${h-12}" text-anchor="middle">${shortDate(r.date)}</text>`:'';
    return `<g><title>${date(r.date)} · Наша цена: ${money(r.orderedSellerRub)} · Покупатель: ${money(r.orderedBuyerRub)} · Реализация: ${money(r.realization)}${r.complete?'':' · неполные данные'}</title>${bars}${tick}</g>`;
  }).join('');
  let prev=null;const line=rows.map((r,i)=>{
    const value=r.realization;if(!r.complete||!Number.isFinite(value)){prev=null;return '';}
    const point=[x(i),y(value)],seg=prev?`<line x1="${prev[0]}" y1="${prev[1]}" x2="${point[0]}" y2="${point[1]}" class="sd-revenue-line"/>`:'';
    prev=point;return seg+`<circle cx="${point[0]}" cy="${point[1]}" r="3" class="sd-revenue-dot"><title>${date(r.date)}: ${money(value)}</title></circle>`;
  }).join('');
  return `<div class="sd-chart-scroll"><svg class="sd-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Дневная динамика заказов и финансовой реализации">${grid}${bars}${line}</svg></div><div class="sd-legend"><span><i class="sd-swatch seller"></i>Наша цена</span><span><i class="sd-swatch buyer"></i>Цена покупателя</span><span><i class="sd-swatch revenue"></i>Реализация по дате начисления</span></div>`;
}
function bridge(t,complete){
  const entries=[['Реализация до денежных возвратов',t.rev],['Возвраты денег',Number.isFinite(t.ret)?-t.ret:null],['Реализация после возвратов',t.realization,'subtotal'],['Комиссия за продажу',Number.isFinite(t.com)?-t.com:null],['Логистика',Number.isFinite(t.log)?-t.log:null],['Реклама по начислениям',Number.isFinite(t.adv)?-t.adv:null],['Хранение, штрафы, прочие услуги',total(t.storage,t.penalties,t.other)==null?null:-total(t.storage,t.penalties,t.other)],['Перерасчёт и корректировки выплат',t.payoutAdjustments],['Начислено к перечислению',t.pay,'total']];
  return entries.map(([label,v,cls],i)=>row(label,i===0||cls?money(v):signed(v),cls==='total'?'Не банковское поступление':'',cls||((v??0)<0?'negative':'positive'))).join('')+
    `<div class="sd-check ${complete&&t.payDiff===0?'ok':'warn'}">${!complete?'Охват неполный — итог предварительный.':t.payDiff===0?'✓ Сверка начислений: разница 0 ₽':Number.isFinite(t.payDiff)?'Расхождение для проверки: '+signed(t.payDiff):'Сверка недоступна: отсутствуют составляющие.'}</div>`;
}
function cohort(c,data){
  if(!c)return '<p class="sd-empty">Нет проверенной разбивки по исходным заказам. Финансовые операции не используются для расчёта выкупа.</p>';
  const metrics=[['Подтверждённый выкуп',c.buyout,'green'],['Отменено',c.stage.cancelled,'red'],['В пути и в ПВЗ',add([c.stage.transit,c.stage.pickup]),'blue'],['Сборка и отгрузка',add([c.stage.assembly,c.stage.dispatch]),'amber']];
  return `<div class="sd-cohort-head"><strong>${pct(c.rate)}</strong><div>Выкуп от всех товаров<br><small>${fmt(c.buyout)} из ${fmt(c.ordered)} шт.</small></div></div>
  <div class="sd-bars">${metrics.map(([name,value,color])=>`<div><div class="sd-bar-label"><span>${name}</span><b>${fmt(value)} · ${pct(percent(value,c.ordered))}</b></div><div class="sd-track"><i class="${color}" style="width:${Math.min(100,Math.max(0,percent(value,c.ordered)||0))}%"></i></div></div>`).join('')}</div>
  <div class="sd-cohort-foot">${row('Выкуп по нашей цене',money(c.sellerBuyout))}${row('Денежные возвраты в этой группе',fmt(c.refunds)+' шт.')}${row('Доставлено (статус Ozon)',fmt(c.stage.delivered)+' шт.')}</div>
  <p class="sd-note">Исходные заказы выбранного периода. Статусы могут измениться; показатели пересекаются (доставленные и выкупленные не складываются). Охват: ${c.covered}/${data.expected} магазин-дней.${c.asOf?' Срез с '+esc(new Date(c.asOf).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'}))+' МСК.':''}</p>`;
}
export function renderDirectorBoard(host,model,finance){
  host.hidden=!model; if(!model){host.replaceChildren();return;}
  const t=model.totals, day=model.daily.filter(r=>r.complete).at(-1), previous=day&&model.daily.find(r=>Date.parse(day.date)-Date.parse(r.date)===86400000&&r.complete);
  const change=(key)=>previous&&Number.isFinite(day[key])&&previous[key]>0?((day[key]-previous[key])/previous[key])*100:null;
  const changes=day&&previous?`<div class="sd-daycompare"><span>${shortDate(day.date)} к ${shortDate(previous.date)} · полные дни</span><div>${[['Заказы, шт.','orderedUnits'],['Наша цена','orderedSellerRub'],['Реализация','realization'],['Реклама начисл.','adv']].map(([label,k])=>`<div><small>${label}</small><b>${Number.isFinite(change(k))?(change(k)>0?'+':'')+pct(change(k)):'—'}</b></div>`).join('')}</div></div>`:'<div class="sd-note">Сравнение дней появится после загрузки двух соседних полных дат.</div>';
  const ratios=[['Логистика',t.log],['Реклама (начисления)',t.adv],['Комиссия и услуги',t.services],['Все расходы Ozon',t.fees]];
  const fullProfit=Number.isFinite(finance.netProfit)&&!finance.fieldPartial?.netProfit&&!finance.costIncomplete&&!finance.chargeIncomplete&&!finance.feesIncomplete&&!finance.profitUnavailable;
  host.innerHTML=`<div class="sd-section-head"><div><span class="sd-eyebrow">АНАЛИТИКА / OZON</span><h2>Деньги и эффективность</h2></div><span class="sd-badge ${model.complete?'ok':'warn'}">${model.coverage} / ${model.expected} магазин-дней</span></div>
    <div class="sd-stats">${stat('Количество заказов',fmt(t.orders),fmt(t.orderedUnits)+' товаров')}${stat('Средняя цена товара',money(Number.isFinite(t.orderedSellerRub)&&t.orderedUnits>0?t.orderedSellerRub/t.orderedUnits:null),'по нашей цене')}${stat('Разница двух цен',money(subtract(t.orderedSellerRub,t.orderedBuyerRub)),pct(percent(subtract(t.orderedSellerRub,t.orderedBuyerRub),t.orderedSellerRub))+' от нашей цены')}${stat('Выкуп по когорте',pct(model.cohort?.rate),'не по дате начисления','accent')}</div>
    <div class="sd-layout"><section class="sd-panel sd-trend"><div class="sd-panel-head"><div><span class="sd-eyebrow">01 / ДИНАМИКА</span><h3>Заказы и реализация по дням</h3></div><span class="sd-muted">${date(model.first)} — ${date(model.last)}</span></div>${trend(model)}${changes}</section>
    <section class="sd-panel"><div class="sd-panel-head"><div><span class="sd-eyebrow">02 / КОНВЕРСИЯ</span><h3>Что стало с заказами</h3></div><button type="button" class="sd-link" data-sd-nav="sales-process">Процесс продажи →</button></div>${cohort(model.cohort,model)}</section>
    <section class="sd-panel"><div class="sd-panel-head"><div><span class="sd-eyebrow">03 / РАСЧЁТ</span><h3>От реализации к выплате</h3></div></div>${bridge(t,model.complete)}</section>
    <section class="sd-panel"><div class="sd-panel-head"><div><span class="sd-eyebrow">04 / ЭФФЕКТИВНОСТЬ</span><h3>Сколько удерживает Ozon</h3></div></div><p class="sd-note">Доля расходов от реализации после возвратов, по финансовым начислениям. Не договорные тарифы и не фактический расход CPC.</p>
    <div class="sd-bars">${ratios.map(([label,v])=>`<div><div class="sd-bar-label"><span>${label}</span><b>${money(v)} · ${pct(percent(v,t.realization))}</b></div><div class="sd-track"><i class="amber" style="width:${Math.min(100,Math.max(0,percent(v,t.realization)||0))}%"></i></div></div>`).join('')}</div>
    <div class="sd-cohort-foot">${row('Доля денежных возвратов',pct(percent(t.ret,t.rev)),'от реализации до возвратов')}${row('Начислено на реализованную единицу',money(t.netUnits>0&&Number.isFinite(t.pay)?t.pay/t.netUnits:null),'по дате финансовых операций')}${row('Фактически поступило в банк',money(t.receivedPayout))}</div></section></div>
    <section class="sd-panel sd-shop-panel"><div class="sd-panel-head"><div><span class="sd-eyebrow">05 / КАБИНЕТЫ</span><h3>Результат по магазинам</h3></div><span class="sd-muted">Отдельный учёт юрлиц</span></div><div class="sd-table-scroll"><table class="sd-table"><thead><tr><th>Магазин</th><th>Товары</th><th>Наша цена</th><th>Цена покупателя</th><th>Реализация</th><th>Расходы МП</th><th>К перечислению</th><th>Охват</th></tr></thead><tbody>${model.byShop.map(s=>`<tr><th>${esc(s.name)}</th><td>${fmt(s.orderedUnits)}</td><td>${money(s.orderedSellerRub)}</td><td>${money(s.orderedBuyerRub)}</td><td>${money(s.realization)}</td><td>${money(s.fees)}</td><td class="sd-positive">${money(s.pay)}</td><td>${s.days}/${model.daily.length}${s.complete?'':'*'}</td></tr>`).join('')}</tbody></table></div></section>
    <section class="sd-panel sd-risk"><div><span class="sd-eyebrow">06 / КОНТРОЛЬ ДАННЫХ</span><h3>${fullProfit?'Чистая прибыль подтверждена по учёту':'Чистая прибыль пока не подтверждена'}</h3><p>Доходы, расходы и реальные платежи проверяются отдельно. Неполные источники не считаются нулевыми.</p></div><div class="sd-risk-items">${[['Себестоимость',!finance.costIncomplete&&!finance.fieldPartial?.cost&&Number.isFinite(finance.cost)],['Налоги',!finance.fieldPartial?.tax&&Number.isFinite(finance.tax)&&!finance.chargeIncomplete],['Расходы бизнеса',!finance.fieldPartial?.operatingExpenses&&Number.isFinite(finance.operatingExpenses)&&!finance.chargeIncomplete],['Банк',Number.isFinite(t.receivedPayout)],['Расходы Ozon',model.complete&&Number.isFinite(t.fees)]].map(([l,ok])=>`<span class="${ok?'ok':'warn'}">${ok?'✓':'!'} ${l}: ${ok?'есть данные':'проверить'}</span>`).join('')}</div></section>
    <p class="sd-note">Источник: сохранённые отчёты DOT. ${model.complete?'Закрытые выбранные даты.':'Показана доступная часть периода; проценты и суммы предварительные.'} Заказы в нашей цене — потенциальная стоимость, не выручка. Корректировки не являются отдельной продажей. Начисление не равно поступлению на банковский счёт.</p>`;
  host.querySelector('[data-sd-nav]')?.addEventListener('click',()=>window.tab?.('sales-process'));
}
