import {parseArticle} from './abc-ozon.mjs?v=20261223-2';
import {makeCostResolver,attachCost,parseCostOverrides,serializeOverrides,articleModel} from './unit-costs.mjs?v=20261224-3';
import {computeLedger,renderLedger} from './finance-ledger.mjs?v=20261224-executive';
import {mountUnitExecutive,buildUnitPhotos} from './unit-executive.mjs?v=20261224-executive';
const ORGS=[['3382282','ООО «СКОС»','250037737','82853934'],['189791','MSKOS','208229','70864889'],['721932','KEMOFF','1138201','191896135']];
const MARKETS=[['OZON','Ozon'],['WB','Wildberries'],['YM','Яндекс Маркет']];
const FIN=['realization','partners','recalc','commission','acquiring','outbound','reverse','advertising','otherFee'];
const n=v=>Number.isFinite(v)?v.toLocaleString('ru-RU',{maximumFractionDigits:2}):'—';
const money=v=>Number.isFinite(v)?(v/100).toLocaleString('ru-RU',{style:'currency',currency:'RUB'}):'—';
const pc=(a,b)=>Number.isFinite(a)&&b>0?n(a/b*100)+'%':'—';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sum=(...a)=>a.every(Number.isFinite)?a.reduce((x,y)=>x+y,0):null;
const neg=x=>Number.isFinite(x)?-x:null;
const cents=n=>Number.isFinite(n)?Math.round(n*100):null;
const avg=(a,b)=>Number.isFinite(a)&&b>0?a/b:null;
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const rows=(s,kind,id,r)=>s.filter(x=>x.kind===kind&&x.shop===id&&!x.stale).flatMap(x=>x.rows.filter(y=>y[0]>=r.from&&y[0]<=r.through));
const covered=(s,k,id,r)=>s.some(x=>x.kind===k&&x.shop===id&&!x.stale&&x.from<=r.from&&x.through>=r.through);
const days=r=>Math.floor((Date.parse(r.through)-Date.parse(r.from))/864e5)+1;
const by=(a,k,i=6)=>{const b=a.filter(x=>x[1]===k);return b.length&&b.every(x=>Number.isFinite(x[i]))?b.reduce((s,x)=>s+x[i],0):null;};
const quantity=(a,cond)=>a.reduce((s,x)=>s+(cond(x[1])?x[5]:0),0);
const orderStatus=(mp,k)=>mp==='OZON'?k==='buyout'?'buy':k==='refund'?'ret':k==='cancelled'?'cancel':'stage':mp==='WB'?k==='purchased'?'buy':k==='returned'?'ret':k==='refused'?'cancel':'stage':k==='purchased'?'buy':k.startsWith('returned')?'ret':k==='cancelled'||k.startsWith('refused')?'cancel':'stage';
export function computeUnit(details,reports,r,resolveCost){
 const accounts=[],sku=[];
 for(const [org,name,wb,ym] of ORGS.filter(x=>r.shop==='ALL'||x[0]===r.shop)){
  for(const [mp,platform] of MARKETS.filter(x=>r.market==='ALL'||x[0]===r.market)){
   const id=mp==='OZON'?org:mp==='WB'?wb:ym,ok=mp==='OZON'?'orders':mp==='WB'?'wbOrders':'ymOrders',fk=mp==='OZON'?'finance':mp==='WB'?'wbDaily':'ymFinance';
   const scheme=r.scheme||'ALL',filtered=scheme!=='ALL',sk=mp==='OZON'?'ozSchemeOrders':mp==='WB'?'wbSchemeOrders':null;
   const o=filtered?(sk?rows(details,sk,id,r).filter(x=>x[7]===scheme&&x[1]!=='orderCount').map(x=>mp==='WB'?[x[0],x[1],x[2],x[4],x[3],x[5],x[6],x[7],x[8]]:x):[]):rows(details,ok,id,r),f=filtered?[]:rows(details,fk,id,r),orderCoverage=filtered?!!sk&&covered(details,sk,id,r):covered(details,ok,id,r),financeCoverage=!filtered&&covered(details,fk,id,r);
   const entry={org,name,mp,platform,id,orderCoverage,financeCoverage,ordered:null,bought:null,refused:null,returned:null,revenue:null,commission:null,logistics:null,reverse:null,ad:null,other:null,adjustment:null,result:null,finQty:null,basis:'',skuGap:null};
   const items=new Map();
   function item(art,code,title,size=''){
    const p=parseArticle(art+(size?' '+size:'')),key=code+'|'+art+'|'+size;
    if(!items.has(key))items.set(key,{key:mp+'|'+id+'|'+key,org,name,mp,platform,id,code,art,title,model:articleModel(art).startsWith('SKOS-')&&/^SKOS-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(articleModel(art))?articleModel(art):(p.model||art),color:p.color,size:p.size||size,ordered:0,bought:0,returned:0,refused:0,orderMoney:0,orderMoneyKnown:true,f:Object.fromEntries(FIN.map(k=>[k,0])),finCount:0,cogs:0,costUnits:0,knownCostUnits:0,unknownCostUnits:0,costSources:new Set(),orderCoverage,financeCoverage:mp==='OZON'&&financeCoverage});
    return items.get(key);
   }
   for(const a of o){const [date,k,code,v,w,q,value,,note]=a;const typ=orderStatus(mp,k),art=mp==='OZON'?v:w,title=mp==='OZON'?w:v,size=mp==='WB'?String(note||'').split(' | ')[0].split(' / ')[0]:'';
    const x=item(art,mp==='YM'?art:code,title,size);
    if(mp!=='OZON'||!['buyout','refund'].includes(k)){x.ordered+=q;if(Number.isFinite(value))x.orderMoney+=value;else x.orderMoneyKnown=false;}
    if(typ==='buy'){x.bought+=q;attachCost(x,q,date,resolveCost);}if(typ==='ret')x.returned+=q;if(typ==='cancel')x.refused+=q;
   }
   if(mp==='OZON')for(const a of f){const [,k,code,art,title,,v]=a;if(!FIN.includes(k)||!Number.isFinite(v))continue;const x=item(art,code,title);x.f[k]+=v;x.finCount++;}
   const arr=[...items.values()];for(const x of arr)x.missingLinked=x.bought>0&&!(x.financeCoverage&&x.finCount&&x.f.realization>0)?x.bought:0;sku.push(...arr);
   entry.cogs=arr.reduce((s,x)=>s+x.cogs,0);entry.knownCostUnits=arr.reduce((s,x)=>s+x.knownCostUnits,0);entry.unknownCostUnits=arr.reduce((s,x)=>s+x.unknownCostUnits,0);
   if(orderCoverage){entry.ordered=arr.reduce((s,x)=>s+x.ordered,0);entry.bought=arr.reduce((s,x)=>s+x.bought,0);entry.returned=arr.reduce((s,x)=>s+x.returned,0);entry.refused=arr.reduce((s,x)=>s+x.refused,0);}
   if(filtered){entry.financeCoverage=false;entry.basis='Финансовый реестр не разделён по FBO/FBS';accounts.push(entry);continue;}
   if(mp==='OZON'){
    const d=reports.filter(x=>x.date>=r.from&&x.date<=r.through).flatMap(x=>(x.payload?.rows||[]).filter(y=>y.mp==='OZON'&&y.shop===id&&!y.scheme).map(y=>({...y,date:x.date})));
    const full=d.length===days(r)&&new Set(d.map(x=>x.date)).size===days(r);
    entry.financeCoverage=full;const v=k=>full&&d.every(x=>Number.isFinite(x.values?.[k]))?d.reduce((s,x)=>s+cents(x.values[k]),0):null;
    const qty=k=>full&&d.every(x=>Number.isFinite(x.values?.[k]))?d.reduce((s,x)=>s+x.values[k],0):null;
    entry.revenue=sum(v('rev'),neg(v('ret')));entry.commission=v('com');entry.logistics=v('log');entry.ad=v('adv');entry.other=sum(v('storage'),v('other'),v('penalties'));entry.adjustment=v('payoutAdjustments');entry.result=v('pay');entry.finQty=sum(qty('sQty'),neg(qty('rQty')));entry.basis='Начислено по отчёту (не выплата)';
    if(full&&orderCoverage)entry.skuGap=qty('orderedUnits')-entry.ordered;
    if(financeCoverage){entry.reverse=arr.reduce((s,x)=>s-x.f.reverse,0);entry.reverseBasis='Только расходы, связанные с заказами выбранной группы';}
   }else if(mp==='WB'){
    const full=financeCoverage&&new Set(f.filter(x=>x[1]==='ordered').map(x=>x[0])).size===days(r);entry.financeCoverage=full;const v=k=>full?by(f,k):null;
    entry.revenue=v('sale');entry.commission=sum(v('sale'),neg(v('transferGoods')));entry.logistics=v('logistics');entry.other=sum(v('storage'),v('processing'),v('penalty'));entry.result=v('payout');entry.finQty=null;entry.basis='Начислено по отчёту (не выплата)';const hold=f.filter(x=>x[1]==='advertising'&&x[8]?.startsWith('Удержания WB Продвижение'));entry.ad=full?by(f.filter(x=>x[0]===r.from&&x[7]===r.through&&!x[8]?.startsWith('Удержания WB Продвижение')),'advertising'):null;entry.adWithheld=by(hold,'advertising');entry.adWithheldDays=new Set(hold.map(x=>x[0])).size;entry.commissionBasis='Разница продажи и перечисления за товар, не чистая комиссия';entry.skuGap=orderCoverage&&full?by(f,'ordered',5)-entry.ordered:null;
   }else{
    const full=financeCoverage&&new Set(f.filter(x=>x[1]==='saleCash').map(x=>x[0])).size===days(r);entry.financeCoverage=full;const v=k=>full?by(f,k):null;
    entry.revenue=sum(v('saleCash'),v('salePoints'),neg(v('refundCash')),neg(v('refundPoints')));entry.commission=sum(v('commissionCash'),v('commissionPoints'));entry.logistics=sum(v('logisticsCash'),v('logisticsPoints'));entry.reverse=sum(v('reverseCash'),v('reversePoints'));entry.ad=sum(v('adCash'),v('adPoints'));entry.other=sum(v('otherCash'),v('otherPoints'),v('paymentFees'));entry.adjustment=v('compensation');entry.result=sum(entry.revenue,entry.adjustment,neg(entry.commission),neg(entry.logistics),neg(entry.ad),neg(entry.other));entry.finQty=full?sum(by(f,'saleCash',5),neg(by(f,'refundCash',5))):null;entry.basis='Расчётный остаток после услуг, деньги + баллы';
   }
   accounts.push(entry);
  }
 }
 return {accounts,sku};
}
export function classifyUnit(items,metric){
 const value=x=>Math.max(0,x[metric]||0),eligible=items.filter(x=>x.orderCoverage&&(metric!=='linkedContribution'||Number.isFinite(x.linkedContribution))).sort((a,b)=>value(b)-value(a)||a.key.localeCompare(b.key));
 const total=eligible.reduce((s,x)=>s+value(x),0);let cum=0;return eligible.map(x=>{const v=value(x),prior=cum;cum+=v;return {...x,abc:metric==='linkedContribution'&&x[metric]<0?'Минус':!total||!v?'C':prior/total<.8?'A':prior/total<.95?'B':'C',share:total?v/total:null};});
}
// Scenario only. All costs per shipped trial and per retained sale are distinct.
// b = net retention probability; per-order expected contribution includes reverse costs on non-retained units.
export function scenario(x){
 const {price,cost,forward,reverse,pack,retainedPct,commissionPct,taxPct,adPct,targetPct}=x;
 if(!Object.values(x).every(Number.isFinite)||[price,cost,forward,reverse,pack,retainedPct,commissionPct,taxPct,adPct,targetPct].some(v=>v<0)||retainedPct>100||commissionPct+taxPct+adPct>=100||targetPct>=100)return null;
 const b=retainedPct/100,v=(commissionPct+taxPct+adPct)/100;
 if(!b)return null;
 const fixed=cost+(forward+pack+(1-b)*reverse)/b;
 const retained=price*(1-v)-fixed,order=retained*b;
 const target=targetPct/100,limit=(1-(commissionPct+taxPct)/100-target)*price-fixed;
 const breakEven=fixed/(1-v);
 const priceTarget=1-v-target>0?fixed/(1-v-target):null;
 return {retained,order,breakEven,priceTarget,adMax:Math.max(0,limit),adPctMax:price>0?Math.max(0,limit/price*100):null,feasible:limit>=0};
}
const card=(a,b,c,t='blue')=>'<article class="ue-kpi '+t+'"><small>'+a+'</small><strong>'+b+'</strong><span>'+c+'</span></article>';
const table=(heads,rs)=>'<div class="ue-scroll"><table class="sp-table"><thead><tr>'+heads.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rs.map(row=>'<tr>'+row.map((x,i)=>i?'<td>'+x+'</td>':'<th scope="row">'+x+'</th>').join('')+'</tr>').join('')+'</tbody></table></div>';
const section=(a,b,c)=>'<section class="ue-panel"><h2>'+a+'</h2><p class="ue-note">'+b+'</p>'+c+'</section>';
const group=(x,level)=>{const g=new Map();for(const r of x){const key=level==='sku'?r.key:[r.mp,r.id,r.model].join('|');if(!g.has(key))g.set(key,{...r,key,art:level==='sku'?r.art:r.model,title:level==='sku'?r.title:'Модель',ordered:0,bought:0,refused:0,returned:0,orderMoney:0,finCount:0,cogs:0,costUnits:0,knownCostUnits:0,unknownCostUnits:0,costSources:new Set(),missingLinked:0,f:Object.fromEntries(FIN.map(k=>[k,0]))});let a=g.get(key);for(const k of ['ordered','bought','refused','returned','orderMoney','finCount','cogs','costUnits','knownCostUnits','unknownCostUnits','missingLinked'])a[k]+=r[k];a.orderMoneyKnown&&=r.orderMoneyKnown;for(const source of r.costSources)a.costSources.add(source);for(const k of FIN)a.f[k]+=r.f[k];}return [...g.values()];};
const mk=(v,l)=>'<option value="'+v+'">'+l+'</option>';
const label=(x)=>esc(x.platform)+' · '+esc(x.name);
function renderBoard(host,data,state){
 const a=data.accounts,known=a.filter(x=>x.orderCoverage).length,fin=a.filter(x=>x.financeCoverage).length;
 const totals=k=>a.length&&a.every(x=>Number.isFinite(x[k]))?a.reduce((s,x)=>s+x[k],0):null;
 const costKnown=totals('knownCostUnits'),costMissing=totals('unknownCostUnits'),cogs=totals('cogs');
 const ord=totals('ordered'),bought=totals('bought'),refused=totals('refused'),returned=totals('returned'),gap=totals('skuGap');
 const displayRows=group(data.sku,state.level).filter(x=>x.orderCoverage&&(!state.search||[x.art,x.title,x.code,x.platform,x.name,x.color,x.size].join(' ').toLowerCase().includes(state.search.toLowerCase())));
 const allGroups=group(data.sku,state.level).filter(x=>x.orderCoverage);for(const x of allGroups)x.linkedContribution=x.financeCoverage&&x.bought>0&&!x.unknownCostUnits&&!x.missingLinked?Object.values(x.f).reduce((s,v)=>s+v,0)-x.cogs:null;
 const list=classifyUnit(allGroups,state.metric).filter(x=>displayRows.some(y=>y.key===x.key));
 const page=Math.max(0,Math.min(state.page||0,Math.ceil(list.length/100)-1));state.page=page;
 const risk=[...displayRows].filter(x=>x.ordered>=10).sort((x,y)=>(y.refused+y.returned)/y.ordered-(x.refused+x.returned)/x.ordered).slice(0,5);
 const top=[...displayRows].sort((x,y)=>y.bought-x.bought).slice(0,5);
 const unitRows=a.map(x=>[label(x),money(x.revenue),money(x.commission)+(x.commissionBasis?' <small>*</small>':''),money(x.logistics),money(x.ad)+(x.adWithheld!=null?' <small>Удержано WB: '+money(x.adWithheld)+' ('+x.adWithheldDays+' дн.; не полный расход)</small>':''),money(x.other),money(x.adjustment),money(x.result),n(x.finQty),money(avg(x.result,x.finQty)),enclose(x.basis)]);
 function enclose(x){return '<small>'+esc(x)+'</small>'}
 host.innerHTML='<div id="ue-executive"></div><section class="ue-panel ux-section" id="ue-cohort"><div class="ux-section-head"><div><small>05 · ОПЕРАЦИОННЫЙ СРЕЗ</small><h2>Заказы, выкуп и возвраты</h2></div><span>Другие даты, не финансовый отчёт</span></div><div class="ue-kpis">'+card('Кабинеты',known+' / '+a.length,'Товарные отчёты')+card('Финансовый охват',fin+' / '+a.length,'Отчёты за весь период')+card('Заказано по лентам',n(ord)+' шт.','Только детализированные позиции; не общий итог при расхождении')+card('Чистый выкуп по когорте',n(bought)+' шт.',pc(bought,ord)+' от заказанных','good')+card('Отказы и возвраты',n(sum(refused,returned))+' шт.',pc(sum(refused,returned),ord)+' от заказанных','bad')+card('Себестоимость выкупа',known===a.length?money(cogs):'—',n(costKnown)+' шт. с ценой · '+n(costMissing)+' шт. без цены','good')+card('Чистая прибыль','Не рассчитана','Не все расходы сопоставлены с выкупом; налоги отдельно','warn')+'</div></section><details class="ux-disclosure"><summary>Расширенная сверка начислений и себестоимости ▾</summary><div id="ue-ledger"></div>'+
 section('01 · Экономика одной единицы','Начисления по финансовым датам. Оригинальные заказы и выкуп живут по дате заказа, поэтому их нельзя делить на эти начисления. На единицу показано только там, где подтверждено количество финансовых продаж за период. Себестоимость выкупа ниже рассчитана по исходной когорте заказов, её нельзя вычитать из начислений по финансовой дате.',
 table(['Кабинет','Реализация / продажа','Комиссия *','Логистика','Реклама','Другие расходы (часть)','Корректировки / компенсация','Остаток / начислено','Чистые фин. шт.','До себест. на фин. шт.','Основание'],unitRows)+'<p class="ue-note">* WB: разница продажи и перечисления за товар, не чистая комиссия. Ozon: отрицательная комиссия означает кредит/корректировку. Итог Ozon/WB берётся из отчёта, а не повторным вычитанием рекламы. Яндекс — расчётный остаток после услуг с учётом баллов, не банковский перевод. Суммы разных баз не объединены искусственно.</p>')+
 section('Себестоимость товаров · сверка','Справочник используется по месяцу заказа и только по совпавшему артикулу. Уточнения владельца действуют в указанном месяце или с указанного месяца. Себестоимость выкупленных товаров не является списанием всех заказов. Если цена отсутствует, сумма частичная.',table(['Кабинет','Чистый выкуп, шт.','Цена найдена, шт.','Без цены, шт.','Себестоимость выкупа'],a.map(x=>[label(x),n(x.bought),x.orderCoverage?n(x.knownCostUnits):'—',x.orderCoverage?n(x.unknownCostUnits):'—',x.orderCoverage?money(x.cogs)+(x.unknownCostUnits?' <small>частично</small>':''):'—']))+((!window.__skosReadOnly&&window.directoryCanChange)?'<details><summary>Уточнения себестоимости (приватный справочник)</summary><p class="ue-note">Строка: месяц;model;артикул модели;рубли. Для действующей цены с месяца: model-from вместо model. Для точного артикула с размером: месяц;article-size;артикул размер;рубли. Не изменяет активный ассортимент.</p><textarea class="input" id="ue-cost-overrides" rows="6" style="width:100%">'+esc(serializeOverrides(window.db?.erp?.unitCostOverrides))+'</textarea><button class="btn" id="ue-save-cost">Сохранить уточнения</button><p role="status" id="ue-cost-status"></p></details>':'') )+
 '</details><details class="ux-disclosure"><summary>Операционный ABC: заказы по моделям и размерам ▾</summary>'+section('02 · Рентабельность ассортимента · ABC' ,'Группы A/B/C — по доле показателя (80/15/5). Себестоимость выкупа показана по товарной когорте. Вклад Ozon по связанным строкам — не чистая прибыль, не включает нераспределённые расходы и налоги. WB/Яндекс: нет финансов по SKU. ABC по вкладу охватывает только сопоставимые позиции Ozon; отрицательные позиции выделены отдельно. Финансы по SKU Ozon относятся к исходной когорте; общие начисления не распределены. WB и Яндекс: движение по SKU; расходы пока на уровне кабинета.',
 '<div class="ue-tools"><label>Группировка<select id="ue-level" class="select">'+mk('model','Модели')+mk('sku','Артикул / размер')+'</select></label><label>ABC по<select id="ue-metric" class="select">'+mk('ordered','Заказано')+mk('bought','Чистый выкуп')+mk('refused','Отказы')+mk('returned','Возвраты')+mk('linkedContribution','Вклад Ozon (связанные строки)')+'</select></label><label>Поиск<input id="ue-search" class="input" placeholder="Артикул, цвет, размер" value="'+esc(state.search)+'"></label><button id="ue-find" class="btn">Найти</button><button id="ue-abc" class="btn">Открыть ABC</button></div>'+
 '<p class="ue-note">Найдено '+n(list.length)+' позиций; страница '+n(page+1)+' / '+n(Math.max(1,Math.ceil(list.length/100)))+'. '+(a.some(x=>x.skuGap)?'Есть расхождения между лентой и общей сводкой (см. таблицу возвратов).':'')+'</p>'+
 table(['Класс','Площадка · магазин','Модель / товар','Заказано','Наша сумма заказов','Выкуп','%','Отказ','Возврат','Реализация (связанная)','Лог. туда / обратно','Реклама (связанная)','Остаток связанных строк','Себест. / выкуп, шт.','Себест. выкупа','Вклад связанных строк после себест.','Вклад / выкуп'],list.slice(page*100,(page+1)*100).map(x=>{const f=x.f,has=x.financeCoverage&&x.finCount>0;return ['<b class="ue-class">'+x.abc+'</b>',label(x),esc(x.art)+(state.level==='sku'?'<small>'+esc(x.color)+' / '+esc(x.size)+' · '+esc(x.code)+'</small>':''),n(x.ordered),x.orderMoneyKnown?money(x.orderMoney):'—',n(x.bought),pc(x.bought,x.ordered),n(x.refused)+' · '+pc(x.refused,x.ordered),n(x.returned),has?money(f.realization):'—',has?money(-f.outbound)+' / '+money(-f.reverse):'—',has?money(-f.advertising):'—',has?money(Object.values(f).reduce((s,v)=>s+v,0)):'—',x.knownCostUnits?money(avg(x.cogs,x.knownCostUnits)):'—',x.costUnits?money(x.cogs)+(x.unknownCostUnits?' <small>частично · '+n(x.unknownCostUnits)+' шт. без цены</small>':''):'—',money(x.linkedContribution),money(avg(x.linkedContribution,x.bought))];}))+'<div class="ue-tools"><button id="ue-prev" class="btn" '+(page===0?'disabled':'')+'>← Назад</button><button id="ue-next" class="btn" '+((page+1)*100>=list.length?'disabled':'')+'>Далее →</button></div>')+
 section('03 · Экономика отказов и возвратов','Операционные статусы от исходных заказов. Обратная логистика отдельно; WB не публикует её отдельной строкой в доступном отчёте. У Ozon показаны расходы, связанные с когортой; у Яндекса — по финансовой дате. Не складывать базы.',
 table(['Кабинет','Всего заказано в ленте','Отказы','Доля отказов','Возвраты после выкупа','Доля возвратов от попыток выкупа','Обратная логистика','Разница со сводкой, шт.'],a.map(x=>[label(x),n(x.ordered),n(x.refused),pc(x.refused,x.ordered),n(x.returned),pc(x.returned,sum(x.bought,x.returned)),money(x.reverse)+(x.reverseBasis?' <small>когорта</small>':''),n(x.skuGap)])))+
 '</details>'+section('06 · Калькулятор цены и рекламы','Самостоятельный сценарий, не фактическая себестоимость. Введите все условия; расходы туда и упаковка на каждую отправку, обратная логистика на невыкупленную единицу; комиссия, налог и реклама как доля сохранённой реализации. Не моделирует НДС и нестандартные тарифы автоматически.',
 '<div class="ue-tools ue-calc">'+[['price','Цена реализации, ₽'],['cost','Себестоимость, ₽'],['retainedPct','Чистый выкуп, %'],['commissionPct','Комиссия и эквайринг, %'],['taxPct','Налог, %'],['adPct','Реклама, %'],['forward','Логистика туда, ₽'],['reverse','Обратная, ₽'],['pack','Упаковка, ₽'],['targetPct','Целевая маржа, %']].map(([k,l])=>'<label>'+l+'<input type="number" min="0" step="any" class="input" data-ue-calc="'+k+'" placeholder="Введите" value="'+esc(state.calc[k]??'')+'"></label>').join('')+'</div><div id="ue-calc-output"></div>')+
 section('07 · Операционные рекомендации','Приоритеты для проверки, а не автоматические решения о рекламе или закупке. Рейтинг реальной рентабельности появится после подтверждения затрат.',
 '<div class="ue-rec"><div><h3>Держать на контроле · спрос</h3>'+top.map(x=>'<p><b>'+esc(x.art)+'</b> <small>'+label(x)+'</small><span>'+n(x.bought)+' выкупов · '+pc(x.bought,x.ordered)+'</span></p>').join('')+'</div><div><h3>Проверить причины отказов / возвратов</h3>'+risk.map(x=>'<p><b>'+esc(x.art)+'</b> <small>'+label(x)+'</small><span>'+pc(x.refused+x.returned,x.ordered)+' · '+n(x.ordered)+' заказано</span></p>').join('')+'</div><div><h3>Что не подтверждено</h3><p>Себестоимость позиций без совпадения и налоги. Сверка рекламы WB вне отчёта и общих расходов компании. Непривязанные услуги и реклама отдельно в финансовом результате. Пока не рекомендую повышать бюджет только по заказам.</p></div></div>');
 host.querySelector('#ue-level').value=state.level;host.querySelector('#ue-metric').value=state.metric;
 const update=()=>renderBoard(host,data,state);
 mountUnitExecutive(host.querySelector('#ue-executive'),data,state);
 const ledgerHost=host.querySelector('#ue-ledger');
 function drawLedger(){ledgerHost.innerHTML=renderLedger(data.ledger,state.ledgerSearch||'',state.ledgerPage||0);const run=()=>{state.ledgerSearch=ledgerHost.querySelector('#ledger-search').value;state.ledgerPage=0;drawLedger();};ledgerHost.querySelector('#ledger-find').onclick=run;ledgerHost.querySelector('#ledger-search').onkeydown=e=>{if(e.key==='Enter')run();};ledgerHost.querySelector('#ledger-prev').onclick=()=>{state.ledgerPage=Math.max(0,(state.ledgerPage||0)-1);drawLedger();};ledgerHost.querySelector('#ledger-next').onclick=()=>{state.ledgerPage=(state.ledgerPage||0)+1;drawLedger();};}
 const ledgerDisclosure=ledgerHost.closest('details');if(ledgerDisclosure){ledgerDisclosure.ontoggle=()=>{if(ledgerDisclosure.open&&!ledgerHost.hasChildNodes())drawLedger();};}else drawLedger();
 const saveCost=host.querySelector('#ue-save-cost');if(saveCost)saveCost.onclick=()=>{const status=host.querySelector('#ue-cost-status');try{if(window.__skosReadOnly)throw Error('Только просмотр');const rows=parseCostOverrides(host.querySelector('#ue-cost-overrides').value);const old=window.db?.erp?.unitCostOverrides||[];const before=serializeOverrides(old),after=serializeOverrides(rows);if(before===after){status.textContent='Без изменений';return;}for(const m of new Set([...old,...rows].map(x=>x.month))){if(!window.directoryCanChange(m)&&serializeOverrides(old.filter(x=>x.month===m))!==serializeOverrides(rows.filter(x=>x.month===m)))throw Error('Период закрыт: '+m);}window.ensureStore().unitCostOverrides=rows;window.save(true);void load(false);}catch(e){status.textContent=e.message;}};
 host.querySelector('#ue-level').onchange=e=>{state.level=e.target.value;state.page=0;update();};host.querySelector('#ue-metric').onchange=e=>{state.metric=e.target.value;state.page=0;update();};
 const search=()=>{state.search=host.querySelector('#ue-search').value;state.page=0;update();};host.querySelector('#ue-find').onclick=search;host.querySelector('#ue-search').onkeydown=e=>{if(e.key==='Enter')search();};
 host.querySelector('#ue-prev').onclick=()=>{state.page--;update();};host.querySelector('#ue-next').onclick=()=>{state.page++;update();};
 host.querySelector('#ue-abc').onclick=()=>window.tab?.('abc');
 const calculate=()=>{const c=Object.fromEntries([...host.querySelectorAll('[data-ue-calc]')].map(el=>[el.dataset.ueCalc,el.value===''?NaN:Number(el.value)]));for(const el of host.querySelectorAll('[data-ue-calc]'))state.calc[el.dataset.ueCalc]=el.value;
  const v=scenario(c),out=host.querySelector('#ue-calc-output');out.innerHTML=v?'<div class="ue-kpis">'+card('Безубыточная цена',money(v.breakEven*100),'За сохранённую единицу')+card('Цена для целевой маржи',money(v.priceTarget==null?null:v.priceTarget*100),'По заданному сценарию')+card('Вклад с выкупа',money(v.retained*100),'До постоянных расходов',v.retained>=0?'good':'bad')+card('Вклад с одной отправки',money(v.order*100),'Учитывает невыкуп',v.order>=0?'good':'bad')+card('Макс. реклама на выкуп',money(v.adMax*100),v.feasible?n(v.adPctMax)+'% от реализации':'Целевая маржа недостижима','warn')+'</div>':'<p class="ue-note">Введите все 10 значений. При нулевом выкупе безубыточной цены нет.</p>';};
 for(const el of host.querySelectorAll('[data-ue-calc]'))el.oninput=calculate;calculate();
}
let view,token=0,cache,photosPromise,state={level:'model',metric:'bought',search:'',calc:{}};
function setup(){
 const p=document.getElementById('page-unit');if(!p)return null;
 p.innerHTML='<div id="ue-root"><header class="ue-heading"><div><span>SKOS FINANCE / ТОВАРНАЯ ЭКОНОМИКА</span><h1>Юнит-экономика</h1><p>От финансового отчёта до экономики каждой модели</p></div><span class="ue-pending">Себестоимость: из справочника</span></header><div class="ue-tools ue-filters"><label>С даты<input class="input" type="date" id="ue-from"></label><label>По дату<input class="input" type="date" id="ue-to"></label><label>Магазин<select class="select" id="ue-shop">'+mk('ALL','Все 3 магазина')+ORGS.map(([id,n])=>mk(id,n)).join('')+'</select></label><label>Площадка<select class="select" id="ue-market">'+mk('ALL','Все площадки')+MARKETS.map(([id,n])=>mk(id,n)).join('')+'</select></label><label>Схема<select class="select" id="ue-scheme">'+mk('ALL','Все схемы')+mk('FBO','FBO / WB склад')+mk('FBS','FBS / наш склад')+'</select></label><button class="btn" id="ue-refresh">Обновить данные</button><button class="btn" id="ue-legacy">Старый учёт</button></div><p id="ue-status" role="status" class="ue-note"></p><nav class="ux-jumps" aria-label="Разделы юнит-экономики"><button type="button" data-ue-jump="ue-executive">💰 Итог</button><button type="button" data-ue-jump="ux-flow">📊 Расходы</button><button type="button" data-ue-jump="ux-accounts">🏬 Кабинеты</button><button type="button" data-ue-jump="ux-products">👕 Товары</button><button type="button" data-ue-jump="ux-ranking">🏆 Рейтинг</button><button type="button" data-ue-jump="ue-cohort">📦 Заказы</button><button type="button" data-ue-jump="ue-calc-output">🎯 Калькулятор</button></nav><div id="ue-output"></div></div>';
 const get=id=>p.querySelector('#ue-'+id);const v={p,from:get('from'),through:get('to'),shop:get('shop'),market:get('market'),scheme:get('scheme'),status:get('status'),out:get('output')};
 const t=today();v.from.value=t.slice(0,7)+'-01';v.through.value=new Date(Date.parse(t)-86400000).toISOString().slice(0,10);if(v.through.value<v.from.value)v.from.value=v.through.value;
 for(const el of [v.from,v.through,v.shop,v.market,v.scheme])el.onchange=()=>{state.finPage=0;state.page=0;load(false);};for(const b of p.querySelectorAll('[data-ue-jump]'))b.onclick=()=>{const el=document.getElementById(b.dataset.ueJump);(b.dataset.ueJump==='ue-calc-output'?el?.closest('section'):el)?.scrollIntoView({behavior:'smooth',block:'start'});};
 get('refresh').onclick=()=>load(true);
 get('legacy').onclick=()=>{view=null;legacy?.();const b=document.createElement('button');b.type='button';b.className='btn';b.textContent='← Юнит-экономика девяти кабинетов';b.onclick=()=>window.renderUnitTab();p.prepend(b);};
 return v;
}
async function load(force=false){
 view??=setup();if(!view)return;let v=view,key=++token;const store=window.skosDotReportStore;
 const r={from:v.from.value,through:v.through.value,shop:v.shop.value,market:v.market.value,scheme:v.scheme.value};
 if(!r.from||!r.through||!(days(r)>0&&days(r)<=366)||r.through>today()){v.status.textContent='Выберите допустимый период до 366 дней.';v.out.replaceChildren();return;}
 if(!store?.listRange||!store?.listDetails){v.status.textContent='Войдите в SKOS Finance для доступа к приватным отчётам.';return;}
 v.status.textContent='Загрузка финансов и товарной детализации…';v.out.replaceChildren();
 try{const ckey=r.from+'|'+r.through;if(force||cache?.store!==store||cache?.key!==ckey){cache={store,key:ckey,promise:Promise.all([store.listDetails(new Date(Date.parse(today())-90*86400000).toISOString().slice(0,10),today()),store.listRange(r.from,r.through)])};}const [details,report]=await cache.promise;if(key!==token||v!==view)return;
 const indexes=new Map();const getPrice=(k,m)=>{const rub=window.directoryModelRubCost?.(k,m);if(rub>0)return rub;if(!indexes.has(m))indexes.set(m,window.buildSkuIndex?.(m));const idx=indexes.get(m);if(!idx)return undefined;const meta=window.resolveMarketplaceMeta?.(idx,'',k,'','','',m,k);const fallback=meta?.usd*window.getAccountingRate?.(m);return Number.isFinite(fallback)&&fallback>0?fallback:undefined;};
 const resolve=makeCostResolver({models:m=>window.directoryModels?.(m),canonical:k=>window.canonicalDirectoryModel?.(k),cost:getPrice},window.db?.erp?.unitCostOverrides||[]);
 const data=computeUnit(details,report,r,resolve);data.range=r;data.ledger=r.scheme==='ALL'?computeLedger(details,data.accounts,r,resolve):{accounts:data.accounts.map(x=>({...x,available:false,reason:'Финансовые отчёты не разделены по схемам; выберите «Все схемы»'})),items:[]};photosPromise??=fetch(new URL('./abc-photos.json?v=20261223-1',import.meta.url)).then(r=>r.ok?r.json():{}).catch(()=>({}));data.photoLookup=buildUnitPhotos(details,await photosPromise);if(key!==token||v!==view)return;renderBoard(v.out,data,state);v.status.textContent='Период: '+r.from+' — '+r.through+' · МСК. '+(r.scheme==='ALL'?'Отсутствующие данные отмечены «—», а не нулём.':'Схема '+r.scheme+': только движение заказов Ozon/WB. Финансовая разбивка по схеме недоступна; Товары с неизвестной схемой и Яндекс без подтверждённой схемы не включены.');
 }catch(e){if(key===token){cache=undefined;v.status.textContent='Не удалось загрузить отчёты. Нажмите «Обновить».';}}
}
let legacy;
if(typeof window!=='undefined'){
 legacy=window.renderUnitTab;
 window.renderUnitTab=()=>{if(!document.getElementById('ue-root'))view=null;void load();};
 for(const ev of ['skos-dot-reports-updated','skos-sales-details-updated'])document.addEventListener(ev,()=>{cache=undefined;if(window.db?.tab==='unit')void load(true);});
 function addAbc(){const host=document.getElementById('tab-abc');if(!host||host.querySelector('#ue-abc-link'))return;const box=document.createElement('div');box.id='ue-abc-link';box.className='ue-abc-link';box.innerHTML='<div><strong>ABC по всем трём площадкам</strong><small>Общий рейтинг по заказам, выкупу, отказам и возвратам, связь с юнит-экономикой. Себестоимость выкупа и связанный вклад в юнит-экономике.</small></div><button type="button" class="btn" id="ue-abc-open">Открыть общий ABC</button>';box.querySelector('button').onclick=()=>window.tab?.('unit');host.prepend(box);}
 addAbc();if(window.db?.tab==='unit')window.renderUnitTab();
}

