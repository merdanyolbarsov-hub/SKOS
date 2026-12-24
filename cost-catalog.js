(() => {
  'use strict';
  const W=window, D=document, money=n=>Number.isFinite(n)?n.toLocaleString('ru-RU',{style:'currency',currency:'RUB'}):'—';
  const usd=n=>Number.isFinite(n)?n.toLocaleString('ru-RU',{style:'currency',currency:'USD'}):'—';
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const norm=s=>String(s||'').trim().toUpperCase().replace(/Ё/g,'Е').replace(/[–—]/g,'-').replace(/\s+/g,' ').replace(/^SKOS[ _-]+/,'SKOS-');
  const positive=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
  const V=W.SkosCostV2;
  const PUBLIC_MODEL_PHOTOS={"SKOS-B":"https://mow-basket-cdn-40.geobasket.ru/vol1610/part161073/161073758/images/big/1.webp?picsUpdate=2","SKOS-FK":"https://ir-20.ozone.ru/s3/multimedia-1-a/wc50/22008154582.jpg","SKOS-FKPY":"https://ir-20.ozone.ru/s3/multimedia-1-j/wc50/20327728807.jpg","SKOS-FKY":"https://ir-20.ozone.ru/s3/multimedia-1-7/wc50/20351233951.jpg","SKOS-FKZD":"https://ir-20.ozone.ru/s3/multimedia-1-q/wc50/20733427898.jpg","SKOS-FKZJ":"https://ir-20.ozone.ru/s3/multimedia-1-e/wc50/15324849698.jpg","SKOS-GK":"https://ir-20.ozone.ru/s3/multimedia-1-0/wc50/12351436200.jpg","SKOS-KDYK":"https://ir-20.ozone.ru/s3/multimedia-1-1/wc50/20172908809.jpg","SKOS-KK":"https://ir-20.ozone.ru/s3/multimedia-1-1/wc50/12313040833.jpg","SKOS-MR":"https://ir-20.ozone.ru/s3/multimedia-1-3/wc50/12450908739.jpg","SKOS-RK":"https://ir-20.ozone.ru/s3/multimedia-1-h/wc50/8593311797.jpg","SKOS-RYK":"https://ir-20.ozone.ru/s3/multimedia-1-l/wc50/20176288689.jpg","SKOS-S":"https://ir-20.ozone.ru/s3/multimedia-1-i/wc50/8018265582.jpg","SKOS-SK":"https://ir-20.ozone.ru/s3/multimedia-1-z/wc50/12311944307.jpg","SKOS-SR":"https://ir-20.ozone.ru/s3/multimedia-1-v/wc50/8171802067.jpg","SKOS-TN":"https://basket-26.wbbasket.ru/vol4713/part471365/471365654/images/big/1.webp?picsUpdate=0","SKOS-TR":"https://ir-20.ozone.ru/s3/multimedia-1-e/wc50/10965281738.jpg","SKOS-YN":"https://mow-basket-cdn-15.geobasket.ru/vol4713/part471365/471365653/images/big/1.webp?picsUpdate=0","SKOS-YR":"https://ir-20.ozone.ru/s3/multimedia-1-p/wc50/11683774393.jpg","YR":"https://ir-20.ozone.ru/s3/multimedia-1-p/wc50/11681256553.jpg","SKOS-BR":"https://mow-basket-cdn-18.geobasket.ru/vol3763/part376386/376386136/images/big/1.webp?picsUpdate=0","SKOS-FKJ":"https://mow-basket-cdn-08.geobasket.ru/vol16830/part1683077/1683077226/images/big/1.webp?picsUpdate=0","SKOS-FKK":"https://mow-basket-cdn-12.geobasket.ru/vol5512/part551261/551261830/images/big/1.webp?picsUpdate=0","SKOS-FKZ":"https://mow-basket-cdn-22.geobasket.ru/vol5515/part551563/551563520/images/big/1.webp?picsUpdate=0","SKOS-FKZK":"https://mow-basket-cdn-08.geobasket.ru/vol5515/part551560/551560866/images/big/1.webp?picsUpdate=1","SKOS-KSYR":"https://mow-basket-cdn-54.geobasket.ru/vol12754/part1275445/1275445612/images/big/1.webp?picsUpdate=0","SKOS-KYR":"https://mow-basket-cdn-50.geobasket.ru/vol12780/part1278000/1278000228/images/big/1.webp?picsUpdate=0","SKOS-LB":"https://mow-basket-cdn-26.geobasket.ru/vol4713/part471306/471306564/images/big/1.webp?picsUpdate=0","SKOS-R":"https://mow-basket-cdn-55.geobasket.ru/vol1117/part111761/111761033/images/big/1.webp?picsUpdate=0","SKOS-SH":"https://mow-basket-cdn-26.geobasket.ru/vol5376/part537682/537682344/images/big/1.webp?picsUpdate=0"};
  const state={rateDraft:{},month:'',query:'',filter:'active',sort:'name',limit:24,legacy:false,photos:new Map(),marketVariants:new Map(),marketModels:new Map(),photoPending:false,photoStore:null};
  const oldRender=W.renderSkuTab,oldTab=W.tab;
  const monthNow=()=>W.today().slice(0,7);
  const rateFor=month=>V.rate(month);
  function getRows(month) {
    const rows=W.directoryModels(month).filter(r=>W.canonicalDirectoryModel(r.art)===r.art);
    const present=new Set(rows.flatMap(r=>[norm(r.art),norm(r.articleCode)]));
    for(const [code,title] of state.marketModels){if(!present.has(code))rows.push({art:code,articleCode:code,name:title||code,dirLabel:title||code,arch:false,marketOnly:true});}
    const counts=new Map(),variants=new Map();
    for(const s of W.db.skus||[]){
      if(s.marketplaceSince&&s.marketplaceSince>month)continue;
      const a=W.canonicalDirectoryModel(s.art);counts.set(a,(counts.get(a)||0)+1);
      if(!variants.has(a))variants.set(a,new Map());
      const color=s.col||'—',size=s.siz||'—';if(!['—','Базовый',''].includes(color)||!['—','Базовый',''].includes(size))variants.get(a).set(JSON.stringify([color,size]),[color,size,'Справочник']);
    }
    const overrides=W.db.erp?.unitCostOverridesV2||[];
    const allAudit=W.db.erp?.modelCostAuditV2||[];
    return rows.map(row=>{
      const code=norm(row.articleCode||row.art);
      const fixed=W.directoryModelRubCost(row.art,month);
      const entry=overrides.find(o=>o.month===month&&o.scope==='model'&&norm(o.article)===code)||
        overrides.filter(o=>o.month<=month&&o.scope==='model-from'&&norm(o.article)===code).sort((a,b)=>b.month.localeCompare(a.month))[0];
      const saved=V.record(row.art,month),rub=positive(entry?.rub)?entry.rub:positive(fixed)?fixed:null;
      const history=allAudit.filter(a=>a.article===row.art);
      const exact=overrides.filter(o=>o.month===month&&o.scope==='article-size'&&[code,norm(row.art)].some(k=>k&&norm(o.article).startsWith(k+' ')));
      const verified=state.marketVariants.get(row.art);return {...row,code,rub,fixed,source:positive(entry?.rub)?'Новое уточнение':positive(fixed)?'Подтверждено':saved?'Черновик':row.marketOnly?'Модель из маркетплейса':'Не заполнена',count:counts.get(row.art)||0,variants:verified?.size?[...verified.values()]:[...(variants.get(row.art)?.values()||[])],history,exact};
    });
  }
  function formatPhoto(row) {
    const source=PUBLIC_MODEL_PHOTOS[norm(row.articleCode||row.art)]||state.photos.get(row.art);
    return source?'<img class="cost-photo" src="'+esc(source)+'" alt="Фото варианта '+esc(row.articleCode||row.art)+'" loading="lazy" decoding="async" referrerpolicy="no-referrer">':'<span class="cost-photo cost-empty" aria-label="Фото не найдено">👕</span>';
  }
  function choosePhoto(details,pics,models){
    const keys=models.map(r=>[r.art,[norm(r.articleCode),norm(r.art)].filter(Boolean)]).sort((a,b)=>Math.max(...b[1].map(v=>v.length))-Math.max(...a[1].map(v=>v.length)));
    const result=new Map();
    for(const part of details||[]){
      if(!['orders','finance','ozLedger','ozSchemeOrders','warehouse'].includes(part.kind))continue;
      for(const r of part.rows||[]){
        const u=pics?.[r[2]],art=norm(r[3]);if(!art||typeof u!=='string'||!/^https:\/\/ir-\d+\.ozone\.ru\/s3\/[^\s"'<>]+\.jpg$/u.test(u))continue;
        const matches=keys.filter(([,codes])=>codes.some(k=>art===k||art.startsWith(k+' ')));
        if(matches.length===1&&!result.has(matches[0][0]))result.set(matches[0][0],u);
      }
    }
    return result;
  }
  // Current marketplace rows are private and read through the signed-in report store.
  function availableVariants(details,models){
    const modelKeys=models.map(r=>[r.art,[norm(r.articleCode),norm(r.art)].filter(Boolean)]);
    const extra=new Map(); const out=new Map(),sizeRE=/(?:^|[\s_/-]|(?<=[А-ЯЁ]))((?:[2-6]XL|XXXXL|XXXL|XXL|XL|XXS|XS|S|M|L|[2-6]ХL|\d{2}(?:[-–]\d{2})?))$/iu;
    const matchesCode=(art,k)=>art===k||art.startsWith(k+' ')||art.startsWith(k+'_')||art.startsWith(k)&&/[А-ЯЁ]/u.test(art.charAt(k.length))&&!/[А-ЯЁ]/u.test(k.at(-1));
    for(const s of details||[]){
      if(s.stale||!['warehouse','wbStock','wbOrders','orders','ozSchemeOrders'].includes(s.kind))continue;
      const wb=['wbStock','wbOrders'].includes(s.kind),source=wb?'Wildberries':'Ozon';
      for(const r of s.rows||[]){
        const art=norm(wb?r[4]:r[3]);if(!art)continue;
        const matches=modelKeys.filter(([,codes])=>codes.some(k=>matchesCode(art,k)));
        if(matches.length>1)continue;
        let match=matches[0];if(!match){const code=art.match(/^(SKOS-[A-Z0-9]+(?:-[A-Z0-9]+)*|TW\d+|DVOYKAKOST|YR)(?=\s|_|[А-ЯЁ]|$)/u)?.[1];if(!code)continue;const links=W.directoryArticleLinks?.(W.today().slice(0,7)),alias=links?.get(W.marketplaceArticleKey?.(code));const canonical=alias&&modelKeys.find(([k])=>k===alias);if(canonical)match=[canonical[0],[code]];else if(['YR','SKOS-RK','SKOS-RYK'].includes(code))continue;else{const title=String(wb?r[3]||code:r[4]||code);extra.set(code,title);match=[code,[code]];}}
        const [key,codes]=match,prefix=codes.filter(k=>matchesCode(art,k)).sort((a,b)=>b.length-a.length)[0];
        let tail=art.slice(prefix.length).replace(/^[\s_]+/,'').trim();
        const sm=tail.match(sizeRE);
        let size=wb?String(r[8]??'').split(' | ')[0].split(' / ')[0].trim():sm?.[1]||'';
        if(sm)tail=tail.slice(0,sm.index).trim();
        if(!size||size==='—'||size==='0')continue;
        const color=tail?W.canonicalMarketVariant?.(tail.charAt(0)+tail.slice(1).toLowerCase(),'color')||tail:'Не указан';
        size=W.canonicalMarketVariant?.(String(size).toUpperCase(),'size')||String(size).toUpperCase();
        const map=out.get(key)||new Map(),id=JSON.stringify([norm(color),norm(size)]);
        const previous=map.get(id);map.set(id,[color,size,previous&&!previous[2].includes(source)?previous[2]+' + '+source:previous?.[2]||source]);out.set(key,map);
      }
    }return {variants:out,extra};
  }
  async function loadPhotos(rows){
    const store=W.skosDotReportStore;if(!store?.listDetails||state.photoPending||state.photoStore===store)return;
    state.photoPending=true;state.photoStore=store;
    try{
      const day=W.today(),from=day.slice(0,7)+'-01';
      const [details,pics]=await Promise.all([store.listDetails(from,day),fetch('abc-photos.json?v=20261223-1').then(r=>r.ok?r.json():{})]);
      if(state.photoStore!==store)return;
      state.photos=choosePhoto(details,pics,rows);
      const found=availableVariants(details,rows);state.marketVariants=found.variants;state.marketModels=found.extra;
      for(const row of rows){const image=PUBLIC_MODEL_PHOTOS[norm(row.articleCode||row.art)];if(image)state.photos.set(row.art,image);}
      if(W.db?.tab==='sku'&&!state.legacy)drawList();
    }catch{state.photoStore=null;}finally{state.photoPending=false;}
  }
  function createHost(){
    const tab=D.getElementById('tab-sku');if(!tab)return null;
    let host=D.getElementById('cost-catalog-root');
    if(host)return host;
    host=D.createElement('div');host.id='cost-catalog-root';host.className='cost-root';
    host.innerHTML='<style>#cost-catalog-root{--cc-line:var(--border,#65758b55);--cc-muted:var(--muted,#899bb0);display:grid;gap:14px}#cost-catalog-root.hidden{display:none} .cost-header{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap}.cost-header h1{font-size:clamp(26px,4vw,36px);margin:5px 0 8px}.cost-header p{margin:0;max-width:58rem}.cost-kpis,.cost-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:12px}.cost-kpi{border:1px solid var(--cc-line);border-radius:12px;padding:14px;border-top:3px solid #34b399}.cost-kpi strong{font-size:clamp(23px,3vw,30px);display:block;margin:6px 0}.cost-kpi.warn{border-top-color:#e5a94d}.cost-tools{display:flex;gap:10px;align-items:end;flex-wrap:wrap}.cost-tools label{flex:1 1 125px}.cost-item{min-width:0;border:1px solid var(--cc-line);border-radius:12px;padding:14px;display:grid;gap:10px}.cost-item h3{font-size:15px;margin:0;overflow-wrap:anywhere}.cost-item small{opacity:.8;line-height:1.4}.cost-item strong{font-size:24px;line-height:1.1}.cost-item-head{display:flex;align-items:center;gap:10px;min-width:0}.cost-photo{width:58px;height:72px;object-fit:cover;border-radius:8px;flex:none;background:#8394aa22}.cost-empty{display:grid;place-items:center;font-size:23px}.cost-card-dialog{width:min(1000px,95vw);max-height:90vh;overflow:auto;margin:auto}.cost-card-dialog h2{margin-top:0}.cost-card-dialog .cost-parts{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px}.cost-card-dialog .input{max-width:100%}.cost-card-dialog details{margin:12px 0}.cost-card-dialog td{overflow-wrap:anywhere}.cost-grid .btn{width:100%}.cost-subtle{font-size:12px;opacity:.78}.cost-chip{font-size:12px;padding:4px 7px;border-radius:7px;background:#7d8ba326;display:inline-block;width:fit-content}.cost-card-dialog .cost-photo{width:68px;height:84px}.cost-legacy-switch{margin:0 0 10px} .cost-card-dialog fieldset{border:1px solid #8291a455;padding:12px;border-radius:10px}.cost-detail-table{min-width:660px}.cost-detail-table td{vertical-align:middle}.cost-detail-table .input,.cost-detail-table .select{width:100%;min-width:70px}.cost-detail-table .cost-line-excluded{opacity:.6}.cost-detail-table th:first-child{min-width:150px}.cost-rate-editor{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.cost-rate-editor input{max-width:110px}</style>'+
    '<header class="card cost-header"><div><small>SKOS FINANCE / ЭКОНОМИКА ТОВАРА</small><h1>🏷️ Себестоимость товаров</h1><p>Новый расчёт с чистого листа: материалы, фурнитура, услуги, курс, налог и итог.</p></div><div class="row-actions"><button class="btn" type="button" data-cost-legacy>Каталог ШК</button><button class="btn" type="button" data-reset-legacy>Очистить старые цены</button></div></header>'+
    '<div class="card cost-kpis" data-cost-kpis></div>'+
    '<div class="card cost-tools"><label>Учётный месяц<input class="input" type="month" data-cost-month></label><label>Поиск модели<input class="input" type="search" placeholder="Название, артикул" data-cost-search></label><label>Статус<select class="select" data-cost-filter><option value="active">В работе</option><option value="all">Все модели</option><option value="missing">Без цены</option><option value="archive">Архив</option></select></label><label>Сортировка<select class="select" data-cost-sort><option value="name">По названию</option><option value="desc">Цена ↓</option><option value="asc">Цена ↑</option></select></label></div>'+
    '<p class="section-hint" data-cost-status role="status"></p><div class="cost-grid" data-cost-grid></div><button class="btn" type="button" data-cost-more>Показать ещё</button>'+
    '<div class="card"><h3>Уточнения себестоимости из отчётов</h3><p class="section-hint">Здесь все действующие уточнения, в том числе исторические артикулы, которых нет среди активных моделей. Точная цена артикула и размера имеет приоритет. Старые уточнения удалены; добавляйте только новые подтверждённые.</p><div data-cost-exceptions></div><button class="btn" data-cost-add-exception type="button">+ Добавить уточнение</button></div>';
    tab.append(host);
    const get=s=>host.querySelector(s);
    get('[data-cost-legacy]').onclick=()=>{state.legacy=true;W.renderSkuTab();};
    get('[data-reset-legacy]').onclick=()=>{if(W.__skosReadOnly)return;if(confirm('Очистить прежние неподтверждённые стоимости, не удаляя товары, заказы, финансовые отчёты и новые цены?')){try{V.resetLegacy();drawList();W.showToastProgress?.('Старые цены очищены. Для записи в облако сохраните базу.',4000);}catch(e){get('[data-cost-status]').textContent=e.message;}}};
    get('[data-cost-month]').onchange=e=>{state.month=e.target.value||monthNow();state.limit=24;drawList();};
    get('[data-cost-search]').oninput=e=>{state.query=e.target.value;state.limit=24;drawList();};
    get('[data-cost-filter]').onchange=e=>{state.filter=e.target.value;state.limit=24;drawList();};
    get('[data-cost-sort]').onchange=e=>{state.sort=e.target.value;state.limit=24;drawList();};
    get('[data-cost-more]').onclick=()=>{state.limit+=24;drawList();};
    get('[data-cost-add-exception]').onclick=()=>openException(null);
    return host;
  }
  function drawList(){
    const host=createHost();if(!host||!W.db)return;
    state.month||=monthNow();const m=state.month, rows=getRows(m),active=rows.filter(r=>!r.arch),known=active.filter(r=>positive(r.rub)),rate=rateFor(m);
    const get=s=>host.querySelector(s);
    get('[data-cost-month]').value=m;get('[data-cost-search]').value=state.query;get('[data-cost-filter]').value=state.filter;get('[data-cost-sort]').value=state.sort;
    get('[data-cost-kpis]').innerHTML=[['Модели в работе',active.length,'Каталог и найденные артикулы'],['Цена указана',known.length,'Подтверждённые новые цены'],['Без цены',active.length-known.length,'Заполнить вручную']].map(([label,v,caption],i)=>'<div class="cost-kpi '+(i===2?'warn':'')+'"><small>'+label+'</small><strong>'+esc(v)+'</strong><small>'+caption+'</small></div>').join('')+'<div class="cost-kpi"><small>Курс месяца · ₽ за USD</small><strong>'+money(rate)+'</strong><div class="cost-rate-editor"><input type="number" min="0.0001" step="0.0001" class="input" aria-label="Курс месяца для себестоимости" data-cost-rate value="'+esc(state.rateDraft[m]??rate??'')+'" '+(!W.directoryCanChange(m)?'readonly':'')+'><button class="btn" type="button" data-save-rate '+(!W.directoryCanChange(m)?'disabled':'')+'>Сохранить</button></div><small>Только для расчёта себестоимости выбранного месяца.</small></div>';
    get('[data-cost-rate]').oninput=e=>{state.rateDraft[m]=e.target.value;};
    get('[data-save-rate]').onclick=()=>{try{V.setRate(m,get('[data-cost-rate]').valueAsNumber);delete state.rateDraft[m];drawList();}catch(e){get('[data-cost-status]').textContent=e.message;}};
    get('[data-reset-legacy]').hidden=W.__skosReadOnly||Boolean(W.db.erp?.costLegacyClearedV2);
    const q=norm(state.query),list=rows.filter(r=>(state.filter==='all'||state.filter==='archive'&&r.arch||state.filter==='active'&&!r.arch||state.filter==='missing'&&!r.arch&&!positive(r.rub))&&(!q||[r.art,r.articleCode,r.name,r.dirLabel].some(s=>norm(s).includes(q))));
    list.sort((a,b)=>state.sort==='name'?String(a.dirLabel).localeCompare(b.dirLabel,'ru',{numeric:true}):state.sort==='desc'?(b.rub??-1)-(a.rub??-1):(a.rub??Infinity)-(b.rub??Infinity));
    get('[data-cost-status]').textContent='Месяц '+m+' · '+list.length+' моделей. Старые цены аннулированы. '+(W.directoryCanChange(m)?'Заполните и подтвердите новые цены; закрытые периоды защищены.':'Только просмотр: месяц закрыт или нет прав редактирования.');
    get('[data-cost-grid]').innerHTML=list.slice(0,state.limit).map((r,i)=>'<article class="card cost-item"><div class="cost-item-head">'+formatPhoto(r)+'<div><h3>'+esc(r.dirLabel||r.name||r.art)+'</h3><small>'+esc(r.articleCode||r.art)+' · '+r.count+' ШК</small></div></div><span class="cost-chip">'+esc(r.arch?'Архив':r.source)+'</span><strong>'+money(r.rub)+'</strong><small>'+usd(positive(r.rub)&&positive(rate)?r.rub/rate:null)+' за шт. · '+r.variants.length+' вариантов'+(r.exact.length?' · '+r.exact.length+' уточнений':'')+'</small><button class="btn '+(W.directoryCanChange(m)&&!r.arch?'btn-primary':'')+'" type="button" data-cost-open="'+i+'">'+(W.directoryCanChange(m)&&!r.arch?'Редактировать / детали':'Карточка / история')+'</button></article>').join('')||'<div class="card">Модели не найдены.</div>';
    for(const b of host.querySelectorAll('[data-cost-open]'))b.onclick=()=>openCard(list[Number(b.dataset.costOpen)],m);
    for(const img of host.querySelectorAll('img.cost-photo'))img.onerror=()=>{img.replaceWith(Object.assign(D.createElement('span'),{className:'cost-photo cost-empty',textContent:'👕'}));};
    get('[data-cost-more]').hidden=list.length<=state.limit;
    drawExceptions(host,m);
    void loadPhotos(rows);
  }
  function actualBatches(row){
    const exact=new Set([row.art,row.articleCode].filter(Boolean).map(norm));
    const others=W.directoryModels(state.month||monthNow()).filter(r=>r.art!==row.art);
    const uniqueNames=[row.name,row.dirLabel].filter(Boolean).map(norm).filter(n=>!others.some(r=>[r.name,r.dirLabel,r.art,r.articleCode].some(v=>norm(v)===n)));
    const aliases=new Set([...exact,...uniqueNames]);
    return (W.db.erp?.orders||[]).filter(o=>aliases.has(norm(o.product))).flatMap(o=>(o.production?.releases||[]).map(b=>({date:b.date,qty:b.qty,id:b.id,value:positive(b.qty)&&Number.isFinite(b.materialUsd)&&Number.isFinite(b.serviceUsd)?(b.materialUsd+b.serviceUsd)/b.qty:null}))).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  }
  function table(headers,rows){
    return '<div style="overflow-x:auto"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  }
  function openCard(row,m){
    if(!row)return;const store=W.ensureStore(),writable=W.directoryCanChange(m)&&!row.arch,rate=rateFor(m);
    const modelPrices=V.getPrices(row.art).slice().sort((a,b)=>String(b.from).localeCompare(String(a.from)));
    const audit=row.history.slice().sort((a,b)=>String(b.at).localeCompare(String(a.at)));
    const active=V.record(row.art,m)||{},parts=active.items||{},batches=actualBatches(row);
    const menu=[...new Set(V.fields.map(x=>x.group))];
    const options=(values,selected)=>values.map(v=>'<option value="'+esc(v)+'" '+(v===selected?'selected':'')+'>'+esc(v)+'</option>').join('');
    const groupRows=group=>V.fields.filter(x=>x.group===group).map(x=>{
      const p=parts[x.key]||{},unit=p.unit||x.unit,currency=p.currency||'RUB';
      return '<tr data-cost-line="'+x.key+'"><th scope="row">'+esc(x.label)+(x.key==='tax'?'<small class="cost-subtle"> · база × ставка %</small>':'')+'</th>'+
      '<td><input class="input" data-qty type="number" min="0" step="any" aria-label="'+esc(x.label)+' · расход или база" value="'+esc(p.qty??'')+'" placeholder="—"></td>'+
      '<td><select class="select" data-unit aria-label="'+esc(x.label)+' · единица">'+options(V.units,unit)+'</select></td>'+
      '<td><input class="input" data-price type="number" min="0" step="any" aria-label="'+esc(x.label)+' · цена или ставка" value="'+esc(p.price??'')+'" placeholder="—"></td>'+
      '<td><select class="select" data-currency aria-label="'+esc(x.label)+' · валюта">'+options(['RUB','USD'],currency)+'</select></td><td data-line-result>—</td></tr>';
    }).join('');
    const dialog=D.createElement('dialog');dialog.className='card report-column-dialog cost-card-dialog';
    dialog.innerHTML='<form><div class="cost-item-head">'+formatPhoto(row)+'<div><h2>'+esc(row.dirLabel||row.art)+'</h2><p>'+esc(row.articleCode||row.art)+' · '+esc(m)+' · '+row.count+' ШК</p></div></div>'+
      '<p>Действующая себестоимость: <strong>'+money(row.rub)+'</strong> · '+esc(row.source)+'. Курс месяца: '+money(rate)+' / $.</p>'+
      '<fieldset '+(!writable?'disabled':'')+'><legend>Расчёт на 1 изделие</legend><label>Способ закупки / производства<select class="select" name="mode"><option value="production" '+(active.mode!=='purchase'?'selected':'')+'>Собственное производство</option><option value="purchase" '+(active.mode==='purchase'?'selected':'')+'>Готовая продукция</option></select></label>'+
      '<p class="section-hint">Вводите только применимые позиции. Пустые поля не считаются нулём. В режиме закупки готового товара ткань, фурнитура и пошив не суммируются повторно. Для налога укажите базу, ставку в % и валюту базы; ставка заранее не установлена.</p>'+
      menu.map(g=>'<details open><summary>'+esc(g)+' · '+V.fields.filter(x=>x.group===g).length+' поз.</summary><div style="overflow-x:auto"><table class="cost-detail-table"><thead><tr><th>Наименование</th><th>Расход / база</th><th>Ед.</th><th>Цена / ставка</th><th>Валюта</th><th>Итого ₽</th></tr></thead><tbody>'+groupRows(g)+'</tbody></table></div></details>').join('')+
      '<p>Сумма введённых компонентов: <strong data-part-total>—</strong></p><div class="cost-parts"><label>Ручной итог (необязательно)<input type="number" name="manual" class="input" min="0.01" step="any" value="'+esc(active.manual?.amount??'')+'" placeholder="Автоматический расчёт"></label><label>Валюта ручного итога<select class="select" name="manualCurrency">'+options(['RUB','USD'],active.manual?.currency||'RUB')+'</select></label><label>Итог ₽<output data-preview>—</output></label><label>Итог USD<output data-preview-usd>—</output></label><label>Период действия<select class="select" name="scope"><option value="month">Только выбранный месяц</option><option value="from">С выбранного месяца и далее</option></select></label></div>'+
      '<label>Комментарий<input class="input" name="note" maxlength="300" placeholder="Партия, причина изменения" value="'+esc(active.note||'')+'"></label>'+
      '<label><input type="checkbox" name="confirmed" '+(active.confirmed?'checked':'')+'> Подтверждаю, что итог заполнен полностью и его можно использовать в юнит-экономике.</label><p class="section-hint">Без подтверждения сохранится только черновик. Цена не считается нулевой.</p></fieldset>'+
      '<details><summary>Производственные партии ('+batches.length+')</summary>'+(batches.length?table(['Дата','Количество'],batches.map(b=>[b.date,b.qty])):'<p>Нет связанных партий.</p>')+'<p>Прежние оценки себестоимости исключены; сохранены только сведения о партиях.</p></details>'+
      '<details><summary>История новых цен ('+modelPrices.length+')</summary>'+(modelPrices.length?table(['Месяц','Сфера действия','Цена ₽'],modelPrices.map(p=>{const r=V.evaluate(p,rateFor(p.from));return[p.from,p.monthOnly?'Только месяц':'С месяца',r.known?money(r.rub):'Черновик'];})):'<p>Новых подтверждённых версий пока нет.</p>')+'</details>'+
      '<details><summary>История новых правок ('+audit.length+')</summary>'+(audit.length?table(['Изменено','Период','До','После','Комментарий'],audit.map(a=>[String(a.at).slice(0,16).replace('T',' ')+' UTC',a.month,money(a.previous),money(a.rub),a.note||'—'])):'<p>Будет заполнена после внесения новых данных.</p>')+'</details>'+
      '<details><summary>Цвета и размеры ('+row.variants.length+')</summary>'+table(['Цвет','Размер','Источник'],row.variants)+'</details><p role="status"></p><div class="row-actions">'+(writable?'<button class="btn btn-primary" type="submit">Сохранить изменения</button>':'')+'<button class="btn" type="button" data-close>Закрыть</button></div></form>';
    const form=dialog.querySelector('form');
    const read=()=>({mode:form.elements.mode.value,items:Object.fromEntries([...form.querySelectorAll('[data-cost-line]')].map(tr=>{
      const qty=tr.querySelector('[data-qty]'),price=tr.querySelector('[data-price]');return[tr.dataset.costLine,{qty:qty.value===''?null:qty.valueAsNumber,price:price.value===''?null:price.valueAsNumber,unit:tr.querySelector('[data-unit]').value,currency:tr.querySelector('[data-currency]').value}];
    })),manual:form.elements.manual.value===''?null:{amount:form.elements.manual.valueAsNumber,currency:form.elements.manualCurrency.value},confirmed:form.elements.confirmed.checked,note:form.elements.note.value});
    const recalc=()=>{
      const computed=V.evaluate(read(),rateFor(m));
      for(const line of computed.lines){const tr=form.querySelector('[data-cost-line="'+line.key+'"]');tr.classList.toggle('cost-line-excluded',!line.included);tr.querySelector('[data-line-result]').textContent=!line.included?'Не включено':line.invalid?'Уточнить':money(line.amount);}
      form.querySelector('[data-part-total]').textContent=money(computed.subtotal);
      form.querySelector('[data-preview]').textContent=money(computed.preview);
      form.querySelector('[data-preview-usd]').textContent=usd(positive(rateFor(m))&&Number.isFinite(computed.preview)?computed.preview/rateFor(m):null);
    };
    form.addEventListener('input',recalc);form.addEventListener('change',recalc);
    form.querySelector('[data-close]').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
    form.onsubmit=e=>{
      e.preventDefault();const status=form.querySelector('[role=status]');
      try{if(!writable||store!==W.ensureStore())throw Error('Откройте актуальную карточку.');
        const input=read(),scope=form.elements.scope.value;
        if(input.confirmed&&scope==='from'&&!confirm('Применить новый подтверждённый расчёт с '+m+' и далее?'))return;
        if(row.marketOnly&&!W.directoryModels(m).some(x=>x.art===row.art)){if(!confirm('Добавить подтверждённый артикул '+row.art+' в справочник моделей?'))return;if(!W.createDirectoryModel(row.art,row.dirLabel||row.art,m))throw Error('Артикул уже связан с другой моделью.');}
        const result=V.write(row.art,m,input,scope);dialog.close();drawList();W.showToastProgress?.(result.known?'Новая цена сохранена в учётной базе':'Черновик сохранён. Не используется для прибыли.',3500);
      }catch(error){status.textContent=error.message;}
    };
    recalc();D.body.append(dialog);dialog.showModal();
  }
  function drawExceptions(host,m){
    const all=W.ensureStore().unitCostOverridesV2||[],ongoing=new Map();
    for(const o of all.filter(o=>o.scope==='model-from'&&o.month<=m).sort((a,b)=>a.month.localeCompare(b.month)))ongoing.set(norm(o.article),o);
    const entries=[...all.filter(o=>o.month===m&&o.scope!=='model-from'),...ongoing.values()];
    const models=W.directoryModels(m).filter(r=>!r.arch&&W.canonicalDirectoryModel(r.art)===r.art);
    const root=host.querySelector('[data-cost-exceptions]'),can=W.directoryCanChange(m),labels={'article-size':'Артикул / размер','model':'Модель · только месяц','model-from':'Модель · с месяца'};
    root.innerHTML=entries.length?'<div style="overflow-x:auto"><table><thead><tr><th>Артикул</th><th>Область цены</th><th>Период</th><th>₽/шт.</th><th>Действия</th></tr></thead><tbody>'+entries.map((o,i)=>'<tr><td>'+esc(o.article)+'</td><td>'+esc(labels[o.scope]||o.scope)+'</td><td>'+esc(o.month)+'</td><td>'+money(o.rub)+'</td><td>'+(can?'<button type="button" class="btn" data-exception="'+i+'">Редактировать</button>':'—')+'</td></tr>').join('')+'</tbody></table></div>':'<p>Действующих уточнений на выбранный месяц нет.</p>';
    for(const b of root.querySelectorAll('[data-exception]'))b.onclick=()=>{
      const o=entries[Number(b.dataset.exception)];
      const row=o.scope!=='article-size'&&models.find(r=>[r.art,r.articleCode].some(v=>norm(v)===norm(o.article)));
      if(row){const card=getRows(m).find(r=>r.art===row.art);if(card)openCard(card,m);}
      else openException(o);
    };
    host.querySelector('[data-cost-add-exception]').hidden=!can;
  }
  async function openException(existing){
    const m=state.month,store=W.ensureStore();if(!W.directoryCanChange(m))return;
    const scope=existing?.scope||'article-size',replaceExisting=existing?.month===m;
    const dialog=D.createElement('dialog');dialog.className='card report-column-dialog cost-card-dialog';
    dialog.innerHTML='<form><h2>Уточнение себестоимости</h2><p>'+esc(m)+' · '+esc(scope==='article-size'?'точный артикул и размер':scope==='model-from'?'цена модели с выбранного месяца':'цена модели на месяц')+'</p><label>Артикул / размер<input class="input" name="article" required value="'+esc(existing?.article||'')+'"></label><label>Себестоимость ₽/шт.<input class="input" name="rub" type="number" min="0.01" max="100000000" step="0.01" required value="'+esc(existing?.rub||'')+'"></label><p role="status"></p><div class="row-actions"><button class="btn btn-primary" type="submit">Сохранить</button>'+(replaceExisting?'<button type="button" class="btn" data-delete>Снять уточнение</button>':'')+'<button type="button" class="btn" data-close>Закрыть</button></div></form>';
    const f=dialog.querySelector('form'),status=f.querySelector('[role=status]');
    const save=remove=>{
      try{
        if(!W.directoryCanChange(m)||store!==W.ensureStore())throw Error('Нет доступа к изменению.');
        const old=store.unitCostOverridesV2||[];
        if(existing&&!old.includes(existing))throw Error('Данные изменились. Откройте форму снова.');
        const article=norm(f.elements.article.value),rub=f.elements.rub.valueAsNumber;
        if(!remove&&(!article||article.includes(';')||!positive(rub)))throw Error('Проверьте артикул и сумму.');
        if(scope==='model-from'&&Object.keys(W.db.locked||{}).some(k=>k>=m&&W.db.locked[k]))throw Error('Есть закрытый последующий месяц.');
        const next=old.filter(o=>!replaceExisting||o!==existing);
        if(!remove&&next.some(o=>o.month===m&&o.scope===scope&&norm(o.article)===article))throw Error('Такое уточнение уже есть.');
        const after=remove?null:{month:m,scope,article,rub:Math.round(rub*100)/100};
        if(after)next.push(after);
        store.unitCostOverridesV2=next;
        store.modelCostExceptionAuditV2=[...(store.modelCostExceptionAuditV2||[]),{at:new Date().toISOString(),before:existing||null,after}];
        W.save(true);dialog.close();drawList();
      }catch(e){status.textContent=e.message;}
    };
    f.onsubmit=e=>{e.preventDefault();save(false);};
    f.querySelector('[data-close]').onclick=()=>dialog.close();
    if(replaceExisting)f.querySelector('[data-delete]').onclick=()=>{if(confirm('Снять уточнение? Будет применяться стоимость модели.'))save(true);};
    dialog.onclose=()=>dialog.remove();D.body.append(dialog);dialog.showModal();
  }
  W.renderSkuTab=function(){
    const tab=D.getElementById('tab-sku');if(!tab)return;
    const host=createHost();let back=D.getElementById('cost-legacy-back');
    if(state.legacy){
      oldRender.apply(this,arguments);
      host.classList.add('hidden');
      tab.firstElementChild.classList.remove('hidden');
      D.getElementById('skos-folders-wrap')?.classList.remove('hidden');
      for(const element of tab.querySelectorAll('[onchange*="importCostCsv"],#skos-tpl-dl-btn,#skos-catalog-sheets-import,[onclick*="migrateSkosModelCosts"]')){(element.closest('label')||element).classList.add('hidden');}
      const oldBack=D.getElementById('skos-back-to-directories');if(oldBack)oldBack.remove();
      if(!back){back=D.createElement('button');back.id='cost-legacy-back';back.type='button';back.className='btn cost-legacy-switch';back.textContent='← Себестоимость товаров';back.onclick=()=>{state.legacy=false;W.renderSkuTab();};tab.firstElementChild.prepend(back);}
      return;
    }
    for(const child of tab.children)child.classList.toggle('hidden',child!==host);
    drawList();
  };
  function navFix(){
    const sku=D.getElementById('nav-sku'),dict=D.getElementById('nav-dict');if(!sku)return;
    sku.style.removeProperty('display');sku.hidden=false;
    if(W.db?.tab==='sku'){sku.classList.add('active');sku.setAttribute('aria-current','page');dict?.classList.remove('active');dict?.removeAttribute('aria-current');}
  }
  W.tab=function(id){if(id==='sku'&&W.db?.tab!=='sku')state.legacy=false;const result=oldTab.apply(this,arguments);navFix();return result;};
  D.addEventListener('DOMContentLoaded',navFix);
  // The old "products and costs" shortcut is intentionally removed from the directory.
  const dictRender=W.renderDictTab;
  W.renderDictTab=function(){const res=dictRender.apply(this,arguments);D.getElementById('skos-open-product-directory')?.remove();return res;};
  W.skosCostCatalogTest={choosePhoto,actualBatches,availableVariants};
  navFix();
})();
