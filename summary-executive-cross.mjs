import {flowTable} from './summary-order-review.mjs?v=20261224-wbwithheld';
// Presentation-only marketplace overview. Source records and accounting calculations remain unchanged.
const names={ALL:'Все площадки',OZON:'Ozon',WB:'Wildberries',YM:'Яндекс Маркет'};
const logos={OZON:'ozon',WB:'wildberries',YM:'yandex-market'};
const all=['OZON','WB','YM'];
const finite=Number.isFinite;
const fmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const cash=new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
const num=n=>finite(n)?fmt.format(n):'—';
const rub=n=>finite(n)?cash.format(n)+' ₽':'—';
const percent=(n,d)=>finite(n)&&finite(d)&&d>0?fmt.format(n/d*100)+'%':'—';
const logo=m=>'<img src="assets/marketplaces/'+logos[m]+'.png" width="20" height="20" alt="">';
const add=xs=>xs.length&&xs.every(finite)?Math.round(xs.reduce((s,x)=>s+x,0)*100)/100:null;
const money=(v)=>finite(v)?v/100:null;
const val=(ok,v)=>ok&&finite(v)?v:null;
const ratio=(n,d)=>finite(n)&&finite(d)&&d>0?n/d*100:null;
const safeWidth=x=>finite(x)?Math.min(100,Math.max(0,x)):0;
export function setMarketplaceIcon(m){
 const icon=document.getElementById('summary-marketplace-icon');
 if(icon)icon.innerHTML=m==='ALL'?all.map(logo).join(''):logos[m]?logo(m):'';
}
export function overviewData(oz,wb,ym){
 const o=oz?.sums||{}, w=wb?.fin||{}, f=ym?.finance?.fin||{};
 const oc=!!oz?.coverage, of=!!oz?.flowCoverage, wc=!!wb?.coverage, yc=!!ym?.coverage, yf=!!ym?.finance?.financeCoverage;
 const y=k=>val(yf,money(f[k])), wr=k=>val(wc,money(w[k]));
 return {
 OZON:{coverage:oz?.coverage??0,expected:oz?.expected??0,orders:val(oc,o.orders),units:val(oc,o.orderedUnits),seller:val(oc,o.orderedSellerRub),buyer:val(oc,o.orderedBuyerRub),bought:val(of,oz?.netBuyout?.qty),flowUnits:val(of,oz?.covered),returned:val(of,oz?.moneyReturn?.qty),cancel:val(of,oz?.stageMap?.cancelled?.qty),gross:val(oc,o.rev),refund:val(oc,o.ret),rev:val(oc,finite(o.rev)&&finite(o.ret)?o.rev-o.ret:null),logistics:val(oc,o.log),commission:val(oc,o.com),ads:val(oc,o.adv),storage:val(oc,o.storage),penalty:val(oc,o.penalties),accrued:val(oc,o.pay),bank:val(oc,o.receivedPayout),revNote:'Реализация за вычетом денежных возвратов',commissionNote:'Вознаграждение по начислениям, с корректировками'},
 WB:{coverage:wb?.coverage??0,expected:wb?.expected??0,finCoverage:wb?.finCoverage??0,orders:val(wc,wb?.orders),units:val(wc,wb?.order?.qty),seller:val(wc,money(wb?.order?.cents)),buyer:money(wb?.buyer?.total),buyerDetail:wb?.buyer,bought:val(wc,wb?.stat?.purchased?.qty),flowUnits:val(wc,wb?.flowFull?wb?.cohort?.qty:null),returned:val(wc,wb?.stat?.returned?.qty),cancel:val(wc,wb?.stat?.refused?.qty),gross:null,refund:null,rev:wr('sale'),logistics:wr('logistics'),commission:null,feeDiff:wr('fee'),ads:wr('advertising'),adWithheld:wr('adWithheld'),adWithheldCoverage:w.adWithheldCoverage??0,storage:wr('storage'),penalty:wr('penalty'),accrued:wr('payout'),revNote:'Продажа по финансовому отчёту WB',commissionNote:'Разница продажи и перечисления за товар; не чистая комиссия'},
 YM:{coverage:ym?.coverage??0,expected:ym?.expected??0,finCoverage:ym?.finance?.financeCoverage??0,orders:val(yc,ym?.orders),units:val(yc,ym?.order?.qty),seller:val(yc,money(ym?.order?.cents)),buyer:money(ym?.buyer?.total),buyerDetail:ym?.buyer,bought:val(yc,ym?.stat?.purchased?.qty),flowUnits:val(yc,ym?.order?.qty),returned:val(yc,ym?.returns?.qty),cancel:val(yc,finite(ym?.stat?.cancelled?.qty)&&finite(ym?.refusals?.qty)?ym.stat.cancelled.qty+ym.refusals.qty:null),gross:money(add([f.saleCash,f.salePoints])),refund:money(add([f.refundCash,f.refundPoints])),rev:y('realization'),logistics:y('logistics'),commission:y('commission'),ads:y('advertising'),payout:y('payoutSent'),cashAccrued:money(ym?.cashAccrual?.total),cashPending:money(ym?.cashAccrual?.pending),cashSettled:money(ym?.cashAccrual?.settled),result:y('result'),paymentFees:y('paymentFees'),revNote:'Рубли + баллы, оперативно после возвратов',commissionNote:'Комиссия за размещение, рубли + баллы'}
 };
}
function aggregate(data,selected,key){
 const included=selected.filter(m=>finite(data[m][key]));
 return {value:add(included.map(m=>data[m][key])),included,partial:included.length!==selected.length};
}
function rateFor(data,selected,n,d){
 const used=selected.filter(m=>finite(data[m][n])&&finite(data[m][d]));
 let x=add(used.map(m=>data[m][n])),den=add(used.map(m=>data[m][d]));
 return {text:percent(x,den),included:used,partial:used.length!==selected.length};
}
const tone=(k)=>k==='rev'||k==='bought'||k==='accrued'||k==='payout'||k==='result'?'good':['refund','returned','cancel','penalty'].includes(k)?'bad':['logistics','commission','ads','storage','feeDiff','paymentFees'].includes(k)?'warn':'neutral';
const scopeNote=x=>x.partial?(x.included.length?'Только '+x.included.map(m=>names[m]).join(' + '):'Нет подтверждённых данных'):'';
const kpi=(key,label,value,sub,badge='')=>'<article class="xc-kpi '+tone(key)+'"><div class="xc-label">'+label+(badge?'<span class="xc-pill">'+badge+'</span>':'')+'</div><strong>'+value+'</strong><p>'+sub+'</p></article>';
const metric=(label,amount,den,key)=>'<div class="xc-line '+tone(key)+'"><span>'+label+'</span><b>'+rub(amount)+'</b><small>'+percent(amount,den)+'</small></div>';
// Visual comparison only: all values come from the already-normalized overview data.
export function realizationComparison(data,selected){
 const rows=selected.map(m=>({m,value:data[m]?.rev,coverage:data[m]?.finCoverage??data[m]?.coverage,expected:data[m]?.expected}));
 const widthBase=Math.max(0,...rows.filter(r=>finite(r.value)).map(r=>Math.abs(r.value)));
 return rows.map(r=>({...r,known:finite(r.value),width:widthBase>0&&finite(r.value)?Math.abs(r.value)/widthBase*100:0,partial:r.coverage!==r.expected}));
}
function realizationChart(data,selected){
 const rows=realizationComparison(data,selected);
 return '<section class="xc-realization-chart"><header><div><span class="xc-kicker">ФИНАНСЫ / СРАВНЕНИЕ</span><h3>Реализация по площадкам</h3></div><small>За выбранный период</small></header>'+rows.map(r=>'<div class="xc-realization-row"><span>'+logo(r.m)+names[r.m]+(r.partial?' <small>неполный период</small>':'')+'</span><strong>'+rub(r.known?r.value:null)+'</strong><div class="xc-realization-track" aria-hidden="true"><i'+(r.value<0?' class="negative"':'')+' style="width:'+safeWidth(r.width)+'%;--series:var(--xc-'+r.m.toLowerCase()+')"></i></div></div>').join('')+'<p>По финансовым отчётам; отсутствующие данные обозначены «—». Это не прибыль и не банковские поступления.</p></section>';
}
export function paintExecutiveCross(host,oz,wb,ym,market='ALL'){
 const selected=market==='ALL'?all:[market],data=overviewData(oz,wb,ym),a=k=>aggregate(data,selected,k);
 const rate=(n,d)=>rateFor(data,selected,n,d);
 const totalUnits=a('units'),totalOrders=a('orders'),seller=a('seller'),buyer=a('buyer'),rev=a('rev'),bought=a('bought'),refund=a('refund'),returned=a('returned'),cancel=a('cancel'),log=a('logistics'),ads=a('ads'),com=a('commission'),accrued=a('accrued'),sent=a('payout');
 const coverage=selected.map(m=>({m,c:data[m].coverage,e:data[m].expected})),partialDays=coverage.some(x=>x.c!==x.e)||selected.includes('YM')&&data.YM.finCoverage!==data.YM.expected||selected.includes('WB')&&data.WB.finCoverage!==data.WB.expected;
 const rateText=(k,den='rev')=>{const r=rate(k,den);return r.text+(r.partial&&r.included.length?' · '+r.included.map(m=>names[m]).join(' + '):'');};
 const note=(x,desc)=>[desc,scopeNote(x)].filter(Boolean).join(' · ');
 const buyerNotes=selected.map(m=>{const p=data[m],v=p.buyerDetail;if(!v||!finite(v.amount)||!v.known)return '';if(m==='WB'&&v.full)return 'WB: фактическая цена по ленте '+num(v.known)+' шт.'+(v.summaryUnits!==v.known?' (в дневной сводке '+num(v.summaryUnits)+' шт.)':'');if(v.full)return '';return names[m]+': подтверждено '+num(v.known)+' из '+num(v.ordered)+' шт. · '+rub(v.amount/100)+' (частичная сумма; не весь объём заказов)';}).filter(Boolean).join(' · ');
 const buyerSub=[note(buyer,'Цена после скидок покупателя'),buyerNotes,...(selected.includes('WB')&&!finite(data.WB.buyer)?['WB: пока не подтверждена цена всех позиций выбранного периода.']:[])].filter(Boolean).join(' · ');
 const caption=market==='ALL'?'Консолидировано по трём площадкам':'Показатели '+names[market];
 let html='<div class="xc-overview"><div class="xc-top"><div><span class="xc-kicker">SKOS FINANCE / КОНТРОЛЬ БИЗНЕСА</span><h2>'+caption+'</h2><p>Заказы — по дате заказа. Финансы — по дате операции.</p></div><span class="xc-coverage '+(partialDays?'warn':'good')+'">'+(partialDays?'Частичная загрузка':'Период загружен')+'</span></div><nav class="xc-tabs" aria-label="Быстрый выбор маркетплейса">'+['ALL',...all].map(m=>'<button type="button" data-xc-market="'+m+'" aria-pressed="'+(m===market)+'">'+(m==='ALL'?'<span class="xc-all-symbol">▦</span>':logo(m))+names[m]+'</button>').join('')+'</nav>';
 html+='<div class="xc-status">'+coverage.map(({m,c,e})=>'<span>'+logo(m)+names[m]+' <b>'+num(c)+' / '+num(e)+'</b> дней × кабинеты</span>').join('')+(selected.includes('WB')?'<span>Финансы WB <b>'+data.WB.finCoverage+' / '+data.WB.expected+'</b></span>':'')+(selected.includes('YM')?'<span>Финансы Яндекс <b>'+data.YM.finCoverage+' / '+data.YM.expected+'</b></span>':'')+'</div>';
 html+='<h3 class="xc-section-title">01 · Заказы и выкуп</h3><div class="xc-grid">'+
 kpi('seller','Заказы по нашей цене',rub(seller.value),note(seller,num(totalOrders.value)+' заказов · '+num(totalUnits.value)+' шт.'))+
 kpi('buyer','Заказы по цене покупателя',rub(buyer.value),buyerSub)+
 kpi('bought','Подтверждённый выкуп',num(bought.value)+' шт.',note(bought,'От исходных заказанных товаров'),rateText('bought','flowUnits'))+
 kpi('cancel','Отказы и отмены',num(cancel.value)+' шт.',note(cancel,'По исходным заказам'),rateText('cancel','flowUnits'))+
 kpi('returned','Возврат после выкупа',num(returned.value)+' шт.',note(returned,'Доля от заказанных товаров'),rateText('returned','flowUnits'))+
 kpi('refund','Денежные возвраты',rub(refund.value),note(refund,'Доля от продаж до возвратов'),rateText('refund','gross'))+'</div>'+realizationChart(data,selected)+flowTable(wb,ym,selected);
 html+='<h3 class="xc-section-title">02 · Финансовый результат и расходы</h3><div class="xc-grid">'+
 kpi('rev','Реализация по отчётам',rub(rev.value),note(rev,market==='ALL'?'Сумма показателей трёх площадок; не налоговая выручка':data[market].revNote))+
 kpi('logistics','Логистика и обработка',rub(log.value),note(log,'Доля от реализации'),rateText('logistics'))+
 kpi('commission','Комиссия по отчётам',rub(com.value),note(com,'WB — отдельная разница перечисления'),rateText('commission'))+
 kpi('ads','Расходы на рекламу',rub(ads.value),note(ads,'Доля от реализации, не рекламный ДРР'),rateText('ads'))+(selected.includes('WB')?kpi('ads','WB · удержания за продвижение',rub(data.WB.adWithheld),'Подтверждено финотчётами: '+data.WB.adWithheldCoverage+' / '+data.WB.expected+' кабинет-дней · уже в прочих удержаниях, не полный расход кампаний'): '')+
 (market==='YM'?kpi('accrued','Начислено к перечислению · Яндекс',rub(data.YM.cashAccrued),'Денежные операции по датам; включая перечисленное и ожидающее, минус удержания'):kpi('accrued','Начислено к выплате',rub(accrued.value),note(accrued,'Не фактическое поступление в банк'))+(market==='ALL'?kpi('accrued','Яндекс · денежные начисления',rub(data.YM.cashAccrued),'Денежные операции; отдельно от Ozon/WB. Не добавлять к начислениям других площадок.'):''))+
 (selected.includes('YM')?kpi('accrued','Яндекс · ожидающие операции',rub(data.YM.cashPending),'Будущие переводы минус будущие удержания по дате транзакции; не график'): '')+
 kpi('payout','Отправлено площадкой',rub(sent.value),note(sent,'По реестру; не подтверждено банком'))+'</div>';
 html+='<div class="xc-note">Себестоимость и маржинальный результат по начислениям доступны в Юнит-экономике; чистая прибыль требует общих расходов и налогов. На Яндекс Маркете суммы включают рубли и баллы. Не суммируем неподтверждённые показатели и не вычитаем услуги повторно. Проценты рассчитаны только по площадкам с известным числителем и знаменателем.</div>';
 html+='<h3 class="xc-section-title">03 · '+(market==='ALL'?'Результат каждой площадки':'Детализация площадки')+'</h3><div class="xc-market-grid">';
 for(const m of selected){const p=data[m],share=ratio(p.seller,seller.value),buyPct=percent(p.bought,p.flowUnits);
  html+='<article class="xc-market"><button type="button" class="xc-market-title" data-xc-market="'+m+'">'+logo(m)+'<b>'+names[m]+'</b><span>'+num(p.coverage)+' / '+num(p.expected)+'</span></button><div class="xc-market-main"><span>Заказы по нашей цене</span><strong>'+rub(p.seller)+'</strong><small>'+num(p.orders)+' заказов · '+num(p.units)+' шт.'+(market==='ALL'?' · '+percent(p.seller,seller.value)+' общей суммы':'')+'</small></div><div class="xc-bar"><i style="width:'+safeWidth(share)+'%;background:var(--xc-'+m.toLowerCase()+')"></i></div><div class="xc-market-net"><span>Реализация по отчёту</span><b>'+rub(p.rev)+'</b><small>'+p.revNote+'</small></div><div class="xc-mini"><span class="good">Выкуп <b>'+buyPct+'</b></span><span class="bad">Отказы <b>'+percent(p.cancel,p.flowUnits)+'</b></span><span class="bad">Возвраты <b>'+percent(p.returned,p.flowUnits)+'</b></span></div><div class="xc-line-head"><span>Расходы</span><span>Сумма</span><span>% от реализации</span></div>'+
 metric('Логистика',p.logistics,p.rev,'logistics')+metric(m==='WB'?'Разница перечисления¹':'Комиссия',m==='WB'?p.feeDiff:p.commission,p.rev,'commission')+metric('Реклама',p.ads,p.rev,'ads')+(m==='WB'?metric('В т. ч. удержано за продвижение',p.adWithheld,p.rev,'ads'):'')+metric('Хранение',p.storage,p.rev,'storage')+metric('Штрафы',p.penalty,p.rev,'penalty')+(m==='YM'?metric('Платёжные услуги',p.paymentFees,p.rev,'paymentFees'):'')+
 '<div class="xc-pay"><span>'+ (m==='YM'?'Отправлено по реестру':'Начислено к выплате')+'</span><b>'+rub(m==='YM'?p.payout:p.accrued)+'</b></div>'+(m==='WB'?'<small class="xc-foot">¹ Не чистая комиссия. Удержания за продвижение — часть финансовых расходов; статистика кампаний отдельно.</small>':m==='YM'?'<small class="xc-foot">Начислено в денежных операциях: '+rub(p.cashAccrued)+' · после услуг (рубли + баллы): '+rub(p.result)+'</small>':'<small class="xc-foot">Комиссия с корректировками; отрицательное значение — корректировка.</small>')+'</article>';
 }
 html+='</div></div>';
 host.innerHTML=html;
 for(const b of host.querySelectorAll('[data-xc-market]'))b.addEventListener('click',()=>{
   const select=document.getElementById('f-mp');
   if(select&&select.value!==b.dataset.xcMarket){select.value=b.dataset.xcMarket;select.dispatchEvent(new Event('change',{bubbles:true}));}
 });
}

