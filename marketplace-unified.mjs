export const marketNames={OZON:'Ozon',WB:'Wildberries',YM:'Яндекс Маркет',ALL:'Все площадки'};
export const wbIds={'3382282':'250037737','189791':'208229','721932':'1138201',ALL:'ALL'};
const fmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}), rf=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const num=n=>Number.isFinite(n)?fmt.format(n):'—',rub=n=>Number.isFinite(n)?rf.format(n):'—';
const pct=(n,d)=>Number.isFinite(n)&&d>0?fmt.format(n/d*100)+'%':'—';
const known=(a,b)=>a?.coverage?b:null;
const plus=xs=>xs.some(Number.isFinite)?xs.filter(Number.isFinite).reduce((a,b)=>a+b,0):null;
export function crossMarketMetrics(oz,wb){
 const o=oz?.sums||{}, w=wb?.fin||{};
 const ow=wb?.order?.qty;
 return [
 ['Заказов',known(oz,o.orders),known(wb,wb?.orders),'qty'],
 ['Товары заказано',known(oz,o.orderedUnits),known(wb,ow),'qty'],
 ['Заказано по нашей цене',known(oz,o.orderedSellerRub),known(wb,wb?.order?.cents/100),'rub'],
 ['Заказано по цене покупателя',known(oz,o.orderedBuyerRub),Number.isFinite(wb?.buyer?.total)?wb.buyer.total/100:null,'rub',false],
 ['Выкуп по исходным заказам, шт.',known(oz,oz?.netBuyout?.qty),known(wb,wb?.stat?.purchased?.qty),'qty'],
 ['Выкуп по исходным заказам, %',known(oz,oz?.netBuyout?.qty),known(wb,wb?.stat?.purchased?.qty),'pct',true],
 ['Возврат после выкупа, шт.',known(oz,oz?.moneyReturn?.qty),known(wb,wb?.stat?.returned?.qty),'qty'],
 ['Отказ / отмена, шт.',known(oz,oz?.stageMap?.cancelled?.qty),known(wb,wb?.stat?.refused?.qty),'qty'],
 ['Реализация после денежных возвратов Ozon / продажа по финотчёту WB',known(oz,Number.isFinite(o.rev)&&Number.isFinite(o.ret)?o.rev-o.ret:null),known(wb,w.sale!=null?w.sale/100:null),'rub',false],
 ['Логистика — финансовые расходы',known(oz,o.log),known(wb,w.logistics!=null?w.logistics/100:null),'rub'],
 ['Комиссия Ozon / разница продажи и перечисления WB',known(oz,o.com),known(wb,w.fee!=null?w.fee/100:null),'rub',false],
 ['Реклама: начисления Ozon / статистика WB',known(oz,o.adv),known(wb,w.advertising!=null?w.advertising/100:null),'rub',false],
 ['Реклама WB: удержано по финотчёту (часть прочих удержаний)',null,known(wb,w.adWithheld!=null?w.adWithheld/100:null),'rub',false],
 ['Хранение',known(oz,o.storage),known(wb,w.storage!=null?w.storage/100:null),'rub'],
 ['Штрафы',known(oz,o.penalties),known(wb,w.penalty!=null?w.penalty/100:null),'rub'],
 ['Начислено к выплате',known(oz,o.pay),known(wb,w.payout!=null?w.payout/100:null),'rub'],
 ['Фактически поступило в банк',known(oz,o.receivedPayout),null,'rub',false],
 ];
}
export function renderCrossTable(host,oz,wb,market='ALL',{finance=false,ym=null}={}){
 const selected=market==='ALL'?['OZON','WB','YM']:[market];
 const o=oz?.sums||{},w=wb?.order||{},y=ym?.order||{};const yf=ym?.finance, f=yf?.fin||{}, fr=k=>yf?.financeCoverage&&Number.isFinite(f[k])?f[k]/100:null;
 const rows=crossMarketMetrics(oz,wb).filter(r=>finance||!['Реализация','Логистика','Комиссия','Реклама','Хранение','Штрафы','Начислено','Фактически'].some(x=>r[0].startsWith(x)));
 const ymValues={'Заказов':ym?.orders,'Товары заказано':y.qty,'Заказано по нашей цене':y.cents!=null?y.cents/100:null,'Заказано по цене покупателя':Number.isFinite(ym?.buyer?.total)?ym.buyer.total/100:null,'Выкуп по исходным заказам, шт.':ym?.stat?.purchased?.qty,'Выкуп по исходным заказам, %':ym?.stat?.purchased?.qty,'Возврат после выкупа, шт.':ym?.returns?.qty,'Отказ / отмена, шт.':ym?.stat?.cancelled?.qty+ym?.refusals?.qty};
 if(finance){rows.push(['Денежные возвраты Яндекс (рубли + баллы)',null,null,'rub',false],['Выплачено по реестру Яндекс (не банк)',null,null,'rub',false],['После услуг Яндекс (оперативный расчёт)',null,null,'rub',false],['Яндекс · денежные начисления к перечислению',null,null,'rub',false],['Яндекс · ожидающие денежные операции',null,null,'rub',false]);Object.assign(ymValues,{'Реализация после денежных возвратов Ozon / продажа по финотчёту WB':fr('realization'),'Логистика — финансовые расходы':fr('logistics'),'Комиссия Ozon / разница продажи и перечисления WB':fr('commission'),'Реклама: начисления Ozon / статистика WB':fr('advertising'),'Денежные возвраты Яндекс (рубли + баллы)':Number.isFinite(f.refundCash)&&Number.isFinite(f.refundPoints)?(f.refundCash+f.refundPoints)/100:null,'Выплачено по реестру Яндекс (не банк)':fr('payoutSent'),'После услуг Яндекс (оперативный расчёт)':fr('result'),'Яндекс · денежные начисления к перечислению':Number.isFinite(ym?.cashAccrual?.total)?ym.cashAccrual.total/100:null,'Яндекс · ожидающие денежные операции':Number.isFinite(ym?.cashAccrual?.pending)?ym.cashAccrual.pending/100:null});}
 if(!finance)rows.push(['Ожидает обработки / сборки',known(oz,oz?.stageMap?.assembly?.qty),null,'qty',true],['Ожидает отгрузки',known(oz,oz?.stageMap?.dispatch?.qty),null,'qty',true],['В пути к покупателю',known(oz,oz?.stageMap?.transit?.qty),null,'qty',true],['Ждёт покупателя в ПВЗ',known(oz,oz?.stageMap?.pickup?.qty),known(wb,wb?.stat?.pickup?.qty),'qty',true],['Активные заказы без точной стадии WB',null,known(wb,wb?.stat?.active?.qty),'qty',true]);
 Object.assign(ymValues,{'Ожидает обработки / сборки':ym?.stat?.assembly?.qty,'В пути к покупателю':ym?.stat?.transit?.qty,'Ждёт покупателя в ПВЗ':ym?.stat?.pickup?.qty});
 const show=(v,t,d)=>t==='rub'?rub(v):t==='pct'?pct(v,d):num(v);
 let html='<div class="sp-board-section"><header><div><h2>'+ (finance?'Движение денег по площадкам':'Движение заказов по площадкам')+'</h2><p>Суммируются только одинаковые показатели. Общие суммы — доступные данные, без неподтверждённых полей. Отсутствие отчёта не означает ноль.</p></div></header><div class="sp-alert sp-warning"><b>Охват:</b> '+selected.map(m=>m==='OZON'?'Ozon '+(oz?.coverage??0)+' / '+(oz?.expected??0)+' кабинет-дней':m==='WB'?'WB '+(wb?.coverage??0)+' / '+(wb?.expected??0)+' кабинет-дней':'Яндекс '+(ym?.coverage??0)+' / '+(ym?.expected??0)+' кабинет-дней').join(' · ')+(finance&&selected.includes('YM')?' · Финансы Яндекс '+(yf?.financeCoverage??0)+' / '+(yf?.expected??0)+' кабинет-дней':'')+'</div>';
 html+='<div style="overflow:auto"><table class="sp-table"><thead><tr><th>Показатель</th>'+selected.map(m=>'<th>'+marketNames[m]+'</th>').join('')+(market==='ALL'?'<th>Итого по доступным данным</th>':'')+'</tr></thead><tbody>';
 for(const [label,a,b,t,canSum=true] of rows){
  const c=ym?.coverage||finance&&yf?.financeCoverage?ymValues[label]:null,values={OZON:a,WB:b,YM:Number.isFinite(c)?c:null},den={OZON:o.orderedUnits,WB:wb?.flowFull?wb?.cohort?.qty:null,YM:y.qty};
  const knownVals=selected.map(m=>values[m]);
  const total=canSum?plus(knownVals):null;
  html+='<tr><th scope="row">'+label+'</th>'+selected.map(m=>'<td>'+show(values[m],t,den[m])+'</td>').join('')+(market==='ALL'?'<td><b>'+show(total,t,plus([Number.isFinite(a)?den.OZON:null,Number.isFinite(b)?den.WB:null,Number.isFinite(c)?den.YM:null]))+'</b></td>':'')+'</tr>';
 }
 host.innerHTML=html+'</tbody></table></div><p class="sp-muted">По WB точная стадия до ПВЗ, чистая комиссия и полная покупательская цена заказов не подтверждены. Выкуп указан по заказам выбранных дат. Яндекс: расходы включают рубли и баллы по отчёту услуг; выплаты показаны отдельно, банк не подтверждён. Реализация Яндекса — оперативная оценка, не закрывающий отчёт.</p></div>';
}

