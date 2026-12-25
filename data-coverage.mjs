// Date coverage from accepted, authorized DOT reports only. No extra database query.
const DAY=86400000;
const iso=t=>new Date(t).toISOString().slice(0,10);
const valid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&iso(Date.parse(d))===d;
const accounts=[
 ['Ozon','ООО «СКОС»','3382282'],['Ozon','MSKOS','189791'],['Ozon','KEMOFF','721932'],
 ['Wildberries','ООО «СКОС»','250037737'],['Wildberries','MSKOS','208229'],['Wildberries','KEMOFF','1138201'],
 ['Яндекс Маркет','ООО «СКОС»','82853934'],['Яндекс Маркет','MSKOS','70864889'],['Яндекс Маркет','KEMOFF','191896135']
];
function days(from,to,limitFrom,limitTo){
 if(!valid(from)||!valid(to)||from>to)return [];
 const a=Date.parse(from<limitFrom?limitFrom:from),b=Date.parse(to>limitTo?limitTo:to),out=[];
 for(let t=a;t<=b;t+=DAY)out.push(iso(t));return out;
}
const intersect=(...sets)=>new Set([...sets[0]].filter(d=>sets.every(s=>s.has(d))));
const union=(...sets)=>new Set(sets.flatMap(s=>[...s]));
export function ranges(set){
 const out=[];for(const d of [...set].sort()){const last=out.at(-1);if(last&&Date.parse(d)-Date.parse(last[1])===DAY)last[1]=d;else out.push([d,d]);}return out;
}
const isoRu=d=>valid(d)?d.slice(8,10)+'.'+d.slice(5,7)+'.'+d.slice(0,4):'—';
const datesText=s=>ranges(s).map(([a,b])=>a===b?isoRu(a):isoRu(a)+' — '+isoRu(b)).join('; ')||'Нет данных';
export function buildDataCoverage(reports,details,{from,today}){
 if(!valid(from)||!valid(today)||from>today)throw Error('Некорректный период проверки');
 const yesterday=iso(Date.parse(today)-DAY),inWindow=d=>valid(d)&&d>=from&&d<=today;
 const byKey=new Map();
 for(const x of details||[]){const key=x.shop+'|'+x.kind;const old=byKey.get(key);if(!old||x.asOf>old.asOf)byKey.set(key,x);}
 const rdays=(s,k)=>new Set((s?.rows||[]).filter(r=>r[1]===k&&inWindow(r[0])&&Number.isFinite(r[5])&&(k==='orderCount'||Number.isFinite(r[6]))).map(r=>r[0]));
 const span=s=>new Set(s?days(s.from,s.through,from,today):[]);
 const wbFinance=s=>new Set((s?.rows||[]).filter(r=>r[1]==='coverage').flatMap(r=>days(r[7],r[0],from,today)));
 const ozDaily=new Map(accounts.filter(x=>x[0]==='Ozon').map(x=>[x[2],new Set()]));
 for(const report of reports||[]){if(!inWindow(report.date))continue;for(const row of report.payload?.rows||[]){const id=String(row.shop||'');if(row.mp==='OZON'&&!row.scheme&&ozDaily.has(id)&&Number.isFinite(row.values?.orders)&&Number.isFinite(row.values?.orderedUnits))ozDaily.get(id).add(report.date);}}
 const result=accounts.map(([market,name,id])=>{
  const get=kind=>byKey.get(id+'|'+kind);
  let summary,flow,finance,used,payout;
  if(market==='Ozon'){
   summary=ozDaily.get(id); const o=get('orders'),f=get('ozLedger');flow=span(o);finance=span(f);used=[o,f];payout=get('ozPayout');
  }else if(market==='Wildberries'){
   const s=get('wbDaily'),o=get('wbOrders'),f=get('wbLedger');summary=rdays(s,'ordered');flow=span(o);finance=wbFinance(f);used=[s,o,f];payout=get('wbPayout');
  }else{
   const s=get('ymDaily'),o=get('ymOrders'),f=get('ymFinance'),l=get('ymLedger');summary=rdays(s,'orderCount');flow=span(o);finance=intersect(rdays(f,'saleCash'),span(l));used=[s,o,f,l];payout=get('ymPayout');
  }
  const complete=intersect(summary,flow,finance),stale=used.some(s=>s?.stale),sliceDate=payout?.asOf?new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Europe/Moscow'}).format(new Date(payout.asOf)):null;
  const lastSnapshotAt=used.map(x=>x?.asOf).filter(x=>typeof x==='string'&&Number.isFinite(Date.parse(x))).sort().at(-1)||null;
  return {market,name,id,summary,flow,finance,complete,stale,lastSnapshotAt,payoutDate:valid(sliceDate)?sliceDate:null,payoutStale:!!payout?.stale};
 });
 const all=intersect(...result.map(x=>x.complete)),closed=new Set([...all].filter(d=>d<=yesterday));
 const any=union(...result.flatMap(x=>[x.summary,x.flow,x.finance]));
 const earliestAny=[...any].filter(d=>d<=yesterday).sort()[0]||null;
 const first=[...closed].sort()[0]||null;
 let prefix=null;if(first){for(const d of days(first,yesterday,from,today)){if(!closed.has(d))break;prefix=d;}}
 const maxClosed=[...closed].sort().at(-1)||null;
 const expected=days(first||earliestAny||yesterday,yesterday,from,today);
 return {rows:result,common:closed,first,earliestAny,prefix,maxClosed,yesterday,today,partialToday:result.some(x=>x.summary.has(today)||x.flow.has(today)||x.finance.has(today)),fresh:!!prefix&&prefix===yesterday&&!result.some(x=>x.stale),missing:result.filter(x=>x.stale||expected.some(d=>!x.complete.has(d))).length};
}
const marketCode={'Ozon':'OZON','Wildberries':'WB','Яндекс Маркет':'YM'};
const latestDay=set=>[...set].sort().at(-1)||null;
export function coverageScope(model,market='ALL',shop='ALL'){
 const shopIndex=accounts.findIndex(x=>x[0]==='Ozon'&&x[2]===shop);
 const rows=model.rows.filter((row,i)=>(market==='ALL'||marketCode[row.market]===market)&&(shop==='ALL'||(shopIndex>=0&&i%3===shopIndex)));
 const complete=rows.length?intersect(...rows.map(x=>x.complete)):new Set();
 const closed=new Set([...complete].filter(d=>d<=model.yesterday));
 const start=[...closed].sort()[0]||null;
 let through=null;
 if(start)for(const day of days(start,model.yesterday,start,model.today)){if(!closed.has(day))break;through=day;}
 const available=union(...rows.flatMap(x=>[x.summary,x.flow,x.finance]));
 const orderThrough=latestDay(union(...rows.map(x=>x.summary)));
 const financeThrough=latestDay(union(...rows.map(x=>x.finance)));
 const latestAvailable=latestDay(available);
 const lastSnapshotAt=rows.map(x=>x.lastSnapshotAt).filter(Boolean).sort().at(-1)||null;
 return {rows,start,through,latestAvailable,orderThrough,financeThrough,lastSnapshotAt,fresh:through===model.yesterday&&!rows.some(x=>x.stale)};
}
const scopeTitle=(market,shop)=>({ALL:'Все площадки',OZON:'Ozon',WB:'Wildberries',YM:'Яндекс Маркет'}[market]||'Все площадки')+(shop==='ALL'?'':' · 1 магазин');
const timeRu=t=>t?new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(t))+' МСК':'—';
function paintMarketStrip(header,model){
 let strip=header.querySelector('.dc-market-strip');
 if(!strip){strip=el(document,'div','dc-market-strip');strip.setAttribute('aria-label','Даты отчётов площадок');header.append(strip);}
 strip.replaceChildren();
 for(const market of ['OZON','WB','YM']){
  const scope=coverageScope(model,market);
  const item=el(document,'div','dc-market');
  item.dataset.tone=scope.fresh?'good':'warn';
  item.append(el(document,'strong','',scopeTitle(market,'ALL')),
   el(document,'span','',scope.through?'Полностью по '+isoRu(scope.through):'Нет полного периода'),
   el(document,'small','','Заказы по '+isoRu(scope.orderThrough)+' · финансы по '+isoRu(scope.financeThrough)),
   el(document,'small','','Последний отчёт: '+timeRu(scope.lastSnapshotAt)));
  strip.append(item);
 }
}
function el(doc,tag,cls,text){const x=doc.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;}
function mount(){
 const header=document.querySelector('#tab-dash .summary-overview-heading');if(!header)return null;
 let root=document.getElementById('skos-data-coverage');if(root)return root;
 root=el(document,'details','dc-panel');root.id='skos-data-coverage';
 const button=el(document,'summary','dc-summary');button.append(el(document,'span','dc-dot'),el(document,'span','dc-title','Данные: проверяем…'),el(document,'span','dc-chevron','▾'));root.append(button,el(document,'div','dc-body'));header.append(root);return root;
}
export function coverageMessage(text='Проверяем отчёты…'){
 const panel=mount();if(!panel)return;panel.parentElement.querySelector('.dc-market-strip')?.remove();panel.dataset.tone='neutral';panel.querySelector('.dc-title').textContent=text;panel.querySelector('.dc-body').replaceChildren(el(document,'p','dc-note',text));
}
export function paintDataCoverage(reports,details,options){
 const m=buildDataCoverage(reports,details,options), panel=mount();
 if(!panel)return m;
 const market=options.market||'ALL',shop=options.shop||'ALL',scope=coverageScope(m,market,shop);
 panel.dataset.tone=scope.fresh?'good':scope.latestAvailable?'warn':'neutral';
 panel.querySelector('.dc-title').textContent=scopeTitle(market,shop)+': '+(scope.through?'полностью '+isoRu(scope.start)+' — '+isoRu(scope.through):'нет полного периода');
 paintMarketStrip(panel.parentElement,m);
 const body=panel.querySelector('.dc-body'),top=el(document,'div','dc-header');
 top.append(el(document,'strong','',m.fresh?'✓ Все 9 кабинетов по основным отчётам':'⚠ Не все основные отчёты по '+isoRu(m.yesterday)),el(document,'span','',m.fresh?'Последний закрытый день: '+isoRu(m.yesterday):'Требуют проверки: '+m.missing+' из 9 кабинетов'));
 const note=el(document,'p','dc-note','Верхняя дата относится к выбранной площадке и магазину. Общая проверка всех девяти кабинетов — ниже. «Полностью» означает непрерывный период по заказам, движению и финансам; отдельные более свежие отчёты могут быть частичными. Проверка за последние 90 дней.');
 const wrap=el(document,'div','dc-table-wrap'),table=el(document,'table','dc-table'),thead=el(document,'thead'),tr=el(document,'tr');
 for(const h of ['Площадка / магазин','Дневная сводка','Движение товаров','Финансовый отчёт','Выплаты · срез']){const th=el(document,'th','',h);th.scope='col';tr.append(th);}thead.append(tr);table.append(thead);
 const tbody=el(document,'tbody');for(const row of m.rows){const line=el(document,'tr'),name=el(document,'th','');name.scope='row';name.append(el(document,'strong','',row.market),el(document,'small','',row.name));line.append(name);
  for(const set of [row.summary,row.flow,row.finance]){const td=el(document,'td',set.has(m.yesterday)?'dc-ok':'dc-lag',datesText(set));if(set.has(m.today))td.append(el(document,'small','','Сегодня — промежуточно'));line.append(td);}
  const pay=el(document,'td','',row.payoutDate?isoRu(row.payoutDate):'Нет данных');if(row.payoutStale)pay.append(el(document,'small','dc-lag','Новый снимок не завершён'));line.append(pay);if(row.stale)name.append(el(document,'small','dc-lag','Новый снимок не завершён'));tbody.append(line);}
 table.append(tbody);wrap.append(table);
 const extra=el(document,'p','dc-note',m.maxClosed&&m.prefix!==m.maxClosed?'Дополнительные общие даты (с пропусками): '+datesText(m.common)+'. ':'');
 if(m.earliestAny&&m.first&&m.earliestAny<m.first)extra.append(document.createTextNode('До общего периода есть отдельные отчёты с '+isoRu(m.earliestAny)+'. '));
 if(m.partialToday)extra.append(document.createTextNode('Сегодня ('+isoRu(m.today)+') есть промежуточные данные; день не закрыт. '));
 extra.append(document.createTextNode('Цена покупателя, реклама и банковские зачисления могут иметь отдельный охват. Дата отчёта не означает, что все возвраты или начисления окончательны.'));
 body.replaceChildren(top,note,wrap,extra);return m;
}
