(() => {
  'use strict';
  const W=window;
  const validMonth=m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m||'');
  const positive=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
  const round=x=>Math.round((x+Number.EPSILON)*100)/100;
  const fields=[
    ['sewing','Пошив одежды','Услуги','шт'],['finished','Готовая продукция','Запас','шт'],
    ['logistics','Логистика','Услуги','шт'],['tax','Налог 20% / таможенный налог','Налог','%'],
    ['customs','Таможенная служба','Услуги','шт'],['warehouse','Доставка до склада','Услуги','шт'],
    ['linen','Ткань лён','Ткани','м'],['fleece','Ткань флис','Ткани','м'],['crinkle','Ткань жатая','Ткани','м'],
    ['muslin','Ткань муслин','Ткани','м'],['trousers','Ткань брюк','Ткани','м'],['gabardine','Ткань габардин','Ткани','м'],
    ['suit','Ткань костюм','Ткани','м'],['accordion','Ткань гармошка','Ткани','м'],
    ['shirtButton','Пуговица рубашек','Фурнитура','шт'],['fleeceButton','Пуговица для флис','Фурнитура','шт'],
    ['trousersButton','Пуговица для брюк','Фурнитура','шт'],['suitButton','Пуговица для костюм','Фурнитура','шт'],
    ['trousersZip','Замок для брюк','Фурнитура','шт'],['fleeceZip','Замок для флис','Фурнитура','шт'],
    ['uniformZip','Замок для формы','Фурнитура','шт'],['hook','Крючок','Фурнитура','шт'],
    ['waistband','Карсаж','Фурнитура','м'],['lining','Ичлик','Фурнитура','м'],['interfacing','Клейвой','Фурнитура','м'],
    ['wideInterfacing','Клейвой ширина 1,5 м²','Фурнитура','м²'],
    ['fabricLabel','Тканевая этикетка','Этикетки','шт'],['sideLabel','Боковая этикетка','Этикетки','шт'],
    ['hangLabel','Висячая этикетка','Этикетки','шт'],['sizeLabel','Размерная этикетка','Этикетки','шт'],
    ['labelString','Верёвка для этикеток','Этикетки','шт'],
    ['elastic2','Резинка 2 см','Резинки и упаковка','м'],['elastic3','Резинка 3 см','Резинки и упаковка','м'],
    ['elastic5','Резинка 5 см','Резинки и упаковка','м'],['cord','Шнурок','Резинки и упаковка','шт'],
    ['bag5','Пакет 5','Резинки и упаковка','шт'],['bag10','Пакет 10','Резинки и упаковка','шт']
  ].map(([key,label,group,unit])=>({key,label,group,unit}));
  const keys=new Set(fields.map(x=>x.key));
  const units=['шт','м','м²','кг','г','компл.','услуга','%'];
  const norm=v=>String(v||'').trim().toUpperCase().replace(/Ё/g,'Е').replace(/[–—]/g,'-').replace(/\s+/g,' ').replace(/^SKOS[ _-]+/,'SKOS-');
  const store=()=>W.ensureStore();
  function rate(month){const x=W.db?.erp?.costRatesV2?.[month];const fallback=Number(W.getAccountingRate?.(month));return positive(x)?x:positive(fallback)?fallback:null;}
  function included(key,mode){
    if(key==='finished')return mode==='purchase';
    if(mode==='purchase'&&(key==='sewing'||fields.some(f=>f.key===key&&['Ткани','Фурнитура'].includes(f.group))||['elastic2','elastic3','elastic5','cord'].includes(key)))return false;
    return true;
  }
  function lineAmount(x,fx){
    if(!x||x.qty==null&&x.price==null)return {amount:null,empty:true};
    if(!Number.isFinite(x.qty)||x.qty<0||!Number.isFinite(x.price)||x.price<0||x.qty>1e9||x.price>1e9||!units.includes(x.unit)||!['RUB','USD'].includes(x.currency)||x.unit==='%'&&x.price>1000)return {amount:null,invalid:true};
    if(x.currency==='USD'&&!positive(fx))return {amount:null,invalid:true};
    const value=x.qty*x.price*(x.unit==='%'?0.01:1)*(x.currency==='USD'?fx:1);
    return Number.isFinite(value)&&value<=1e10?{amount:round(value)}:{amount:null,invalid:true};
  }
  function evaluate(record,fx){
    const m=record?.mode==='purchase'?'purchase':'production';
    const items=record?.items||{};
    const lines=fields.map(f=>({...f,...lineAmount(items[f.key],fx),included:included(f.key,m)}));
    const valid=lines.filter(x=>x.included&&Number.isFinite(x.amount));
    const incomplete=lines.some(x=>x.included&&x.invalid);
    const excluded=lines.filter(x=>!x.included&&!x.empty);
    const subtotal=valid.length?round(valid.reduce((sum,x)=>sum+x.amount,0)):null;
    const manual=record?.manual;
    let rub=subtotal,manualInvalid=false;
    if(manual?.amount!=null){if(!positive(manual.amount)||manual.amount>1e10||!['RUB','USD'].includes(manual.currency)||manual.currency==='USD'&&!positive(fx))manualInvalid=true;else rub=round(manual.amount*(manual.currency==='USD'?fx:1));}
    const readyMissing=m==='purchase'&&!positive(lines.find(x=>x.key==='finished')?.amount)&&manual?.amount==null;
    const complete=!incomplete&&!manualInvalid&&!readyMissing&&positive(rub);
    return {lines,subtotal,rub:complete?rub:null,preview:manualInvalid?null:rub,known:Boolean(record?.confirmed&&complete),incomplete:incomplete||manualInvalid||readyMissing,excluded};
  }
  function getPrices(article,s=W.db?.erp){const a=s?.modelRubCostsV2;return a&&Object.hasOwn(a,article)&&Array.isArray(a[article])?a[article]:[];}
  function record(article,month,s=W.db?.erp){
    const list=getPrices(article,s);
    return list.find(x=>x.from===month&&x.monthOnly)||list.filter(x=>!x.monthOnly&&x.from<=month).sort((a,b)=>b.from.localeCompare(a.from))[0];
  }
  const organizations=['3382282','189791','721932'];
  const orgKey=(article,org)=>organizations.includes(String(org))?article+'|org:'+org:article;
  function companyRecord(article,month,org){return record(orgKey(article,org),month);}
  function read(article,month,org){const r=org&&companyRecord(article,month,org)||record(article,month);const v=evaluate(r,rate(month));return v.known?v.rub:undefined;}
  function cleanItems(items){
    const out={};for(const [k,v] of Object.entries(items||{})){if(!keys.has(k)||!v||v.qty==null&&v.price==null)continue;
      const qty=v.qty==null?null:Number(v.qty),price=v.price==null?null:Number(v.price);
      if(qty!=null&&(!Number.isFinite(qty)||qty<0||qty>1e9)||price!=null&&(!Number.isFinite(price)||price<0||price>1e9)||!units.includes(v.unit)||!['RUB','USD'].includes(v.currency))throw Error('Проверьте расход, цену и валюту: '+fields.find(x=>x.key===k).label);
      out[k]={qty,price,unit:v.unit,currency:v.currency};
    }return out;
  }
  function write(article,month,input,scope){
    if(!validMonth(month)||!W.directoryCanChange(month)||!['month','from'].includes(scope))throw Error('Период закрыт или нет прав.');
    if(scope==='from'&&Object.keys(W.db.locked||{}).some(m=>m>=month&&W.db.locked[m]))throw Error('Есть закрытый последующий период. Выберите только этот месяц.');
    const model=W.directoryModels(month).find(r=>r.art===article&&!r.arch&&W.canonicalDirectoryModel(r.art)===r.art);if(!model)throw Error('Модель не найдена или в архиве.');
    const s=store(),items=cleanItems(input.items),manual=input.manual?.amount==null?null:{amount:Number(input.manual.amount),currency:input.manual.currency};
    const out={from:month,monthOnly:scope==='month',mode:input.mode==='purchase'?'purchase':'production',items,manual,confirmed:Boolean(input.confirmed),note:String(input.note||'').slice(0,300),at:new Date().toISOString()};
    const result=evaluate(out,rate(month));
    if(out.confirmed&&!result.known)throw Error('Заполните начатые строки и укажите положительный итог. Или сохраните как черновик.');
    const previous=read(article,month),old=getPrices(article,s);
    let list=old.filter(a=>a.from!==month||Boolean(a.monthOnly)!==out.monthOnly);
    // A new forward version supersedes any same-month version only for that month; earlier months remain untouched.
    if(!out.monthOnly&&list.some(a=>a.from===month&&a.monthOnly))list=list.filter(a=>a.from!==month||!a.monthOnly);
    s.modelRubCostsV2={...s.modelRubCostsV2,[article]:[...list,out]};
    const code=norm(model.articleCode||model.art);
    // Model-level historical adjustments are replaced by the new confirmed cost register. Exact size exceptions remain separate.
    s.unitCostOverridesV2=(s.unitCostOverridesV2||[]).filter(a=>!(norm(a.article)===code&&a.scope==='model'&&a.month===month)&&!(norm(a.article)===code&&a.scope==='model-from'&&a.month===month&&scope==='from'));
    s.modelCostAuditV2=[...(s.modelCostAuditV2||[]),{article,month,scope,previous:previous??null,rub:result.known?result.rub:null,at:out.at,note:out.note}];
    W.save(true);return result;
  }
  // Single RUB amount applies to every variant of the model. Empty stays unknown.
  function writeSingle(article,month,value){
    const amount=value===null||value===''?null:Number(value);
    if(amount!==null&&(!positive(amount)||amount>1e8))throw Error('Введите положительную себестоимость в рублях.');
    const lockedLater=Object.keys(W.db.locked||{}).some(m=>m>=month&&W.db.locked[m]);
    const scope=lockedLater?'month':'from';
    return write(article,month,{mode:'production',items:{},manual:amount===null?null:{amount,currency:'RUB'},confirmed:amount!==null,note:''},scope);
  }
  function writeCompany(article,month,org,value){
    if(!organizations.includes(String(org))||!validMonth(month)||!W.directoryCanChange(month))throw Error('Недоступный магазин или закрытый месяц.');
    if(!W.directoryModels(month).some(r=>r.art===article&&!r.arch&&W.canonicalDirectoryModel(r.art)===r.art))throw Error('Модель не найдена или в архиве.');
    const amount=value===null||value===''?null:Number(value);
    if(amount!==null&&(!positive(amount)||amount>1e8||Math.abs(amount*100-Math.round(amount*100))>1e-5))throw Error('Введите положительную сумму в рублях.');
    const s=store(),k=orgKey(article,org),monthOnly=Object.keys(W.db.locked||{}).some(m=>m>=month&&W.db.locked[m]);
    const out={from:month,monthOnly,mode:'production',items:{},manual:amount===null?null:{amount,currency:'RUB'},confirmed:amount!==null,note:'',at:new Date().toISOString()};
    const previous=read(article,month,org);
    s.modelRubCostsV2={...s.modelRubCostsV2,[k]:[...getPrices(k,s).filter(r=>r.from!==month||monthOnly&&!r.monthOnly),out]};
    s.modelCostAuditV2=[...(s.modelCostAuditV2||[]),{article:k,month,scope:monthOnly?'month':'from',previous:previous??null,rub:amount,at:out.at,note:'Себестоимость магазина'}];
    W.save(true);return evaluate(out,rate(month));
  }
  function setRate(month,x){
    if(!validMonth(month)||!W.directoryCanChange(month)||!positive(x)||x>1e6)throw Error('Введите положительный курс открытого месяца.');
    const s=store();s.costRatesV2={...s.costRatesV2,[month]:x};W.save(true);
  }
  function resetLegacy(){
    if(W.__skosReadOnly)throw Error('Только владелец может очистить старые цены.');
    const s=store();if(s.costLegacyClearedV2)return false;
    for(const key of ['modelRubCosts','unitCostOverrides','modelCostAudit','modelCostExceptionAudit','modelCostBreakdowns'])delete s[key];
    for(const row of W.db.skus||[]){
      for(const key of ['usd','costUsd','rub','costRub','unitUsd','unitRub'])delete row[key];
      row.usd=0;row.isNew=true;
    }
    const dropCostFields=obj=>{
      if(!obj||typeof obj!=='object')return;
      if(Array.isArray(obj)){for(const x of obj)dropCostFields(x);return;}
      for(const key of ['unitUsd','unitRub','costUsd','costRub','usd','rub'])if(Object.hasOwn(obj,key))delete obj[key];
      for(const key of ['directoryHistory','history','versions','changes'])if(obj[key])dropCostFields(obj[key]);
    };
    for(const r of Object.values(s.directoryModels||{}))dropCostFields(r);
    // Raw orders, stock movements, payout registers and other marketplace finance fields remain intact.
    for(const r of [...(W.db.reports||[]),...(W.db.itemSales||[])]){delete r.cogs;delete r.cost;delete r.hasCost;}
    s.costLegacyClearedV2={at:new Date().toISOString()};
    W.save(true);return true;
  }
  W.SkosCostV2={fields,units,rate,included,lineAmount,evaluate,getPrices,record,read,companyRecord,orgKey,organizations,write,writeSingle,writeCompany,setRate,resetLegacy};
  // Existing product matching is preserved; only the reported price is restricted to new confirmed costs.
  for(const name of ['resolveMarketplaceMeta','resolveMetaFast']){
    const source=W[name];if(typeof source!=='function')continue;
    W[name]=function(...args){const row=source.apply(this,args);if(!row)return row;const month=name==='resolveMarketplaceMeta'?(args[6]||args[0]?.period):(args[4]||args[0]?.period);const rub=read(row.art,month);return {...row,rub:positive(rub)?rub:undefined,usd:positive(rub)&&positive(rate(month))?rub/rate(month):0};};
  }
})();