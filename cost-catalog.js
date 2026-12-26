(() => {
  'use strict';
  const W=window, D=document, money=n=>Number.isFinite(n)?n.toLocaleString('ru-RU',{style:'currency',currency:'RUB'}):'—';
  const usd=n=>Number.isFinite(n)?n.toLocaleString('ru-RU',{style:'currency',currency:'USD'}):'—';
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const norm=s=>String(s||'').trim().toUpperCase().replace(/Ё/g,'Е').replace(/[–—]/g,'-').replace(/\s+/g,' ').replace(/^SKOS[ _-]+/,'SKOS-');
  const positive=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
  const V=W.SkosCostV2;
  const companies=[['3382282','ООО «СКОС»'],['189791','MSKOS'],['721932','KEMOFF']];
  const companyCost=(r,m,org)=>V.read(r.art,m,org);
  const completeCost=(r,m)=>companies.every(([org])=>positive(companyCost(r,m,org)));
  const PUBLIC_MODEL_PHOTOS={"SKOS-B":"https://mow-basket-cdn-40.geobasket.ru/vol1610/part161073/161073758/images/big/1.webp?picsUpdate=2","SKOS-FK":"https://ir-20.ozone.ru/s3/multimedia-1-a/wc50/22008154582.jpg","SKOS-FKPY":"https://ir-20.ozone.ru/s3/multimedia-1-j/wc50/20327728807.jpg","SKOS-FKY":"https://ir-20.ozone.ru/s3/multimedia-1-7/wc50/20351233951.jpg","SKOS-FKZD":"https://ir-20.ozone.ru/s3/multimedia-1-q/wc50/20733427898.jpg","SKOS-FKZJ":"https://ir-20.ozone.ru/s3/multimedia-1-e/wc50/15324849698.jpg","SKOS-GK":"https://ir-20.ozone.ru/s3/multimedia-1-0/wc50/12351436200.jpg","SKOS-KDYK":"https://ir-20.ozone.ru/s3/multimedia-1-1/wc50/20172908809.jpg","SKOS-KK":"https://ir-20.ozone.ru/s3/multimedia-1-1/wc50/12313040833.jpg","SKOS-MR":"https://ir-20.ozone.ru/s3/multimedia-1-3/wc50/12450908739.jpg","SKOS-RK":"https://ir-20.ozone.ru/s3/multimedia-1-h/wc50/8593311797.jpg","SKOS-RYK":"https://ir-20.ozone.ru/s3/multimedia-1-l/wc50/20176288689.jpg","SKOS-S":"https://ir-20.ozone.ru/s3/multimedia-1-i/wc50/8018265582.jpg","SKOS-SK":"https://ir-20.ozone.ru/s3/multimedia-1-z/wc50/12311944307.jpg","SKOS-SR":"https://ir-20.ozone.ru/s3/multimedia-1-v/wc50/8171802067.jpg","SKOS-TN":"https://basket-26.wbbasket.ru/vol4713/part471365/471365654/images/big/1.webp?picsUpdate=0","SKOS-TR":"https://ir-20.ozone.ru/s3/multimedia-1-e/wc50/10965281738.jpg","SKOS-YN":"https://mow-basket-cdn-15.geobasket.ru/vol4713/part471365/471365653/images/big/1.webp?picsUpdate=0","SKOS-YR":"https://ir-20.ozone.ru/s3/multimedia-1-p/wc50/11683774393.jpg","YR":"https://ir-20.ozone.ru/s3/multimedia-1-p/wc50/11681256553.jpg","SKOS-BR":"https://mow-basket-cdn-18.geobasket.ru/vol3763/part376386/376386136/images/big/1.webp?picsUpdate=0","SKOS-FKJ":"https://mow-basket-cdn-08.geobasket.ru/vol16830/part1683077/1683077226/images/big/1.webp?picsUpdate=0","SKOS-FKK":"https://mow-basket-cdn-12.geobasket.ru/vol5512/part551261/551261830/images/big/1.webp?picsUpdate=0","SKOS-FKZ":"https://mow-basket-cdn-22.geobasket.ru/vol5515/part551563/551563520/images/big/1.webp?picsUpdate=0","SKOS-FKZK":"https://mow-basket-cdn-08.geobasket.ru/vol5515/part551560/551560866/images/big/1.webp?picsUpdate=1","SKOS-KSYR":"https://mow-basket-cdn-54.geobasket.ru/vol12754/part1275445/1275445612/images/big/1.webp?picsUpdate=0","SKOS-KYR":"https://mow-basket-cdn-50.geobasket.ru/vol12780/part1278000/1278000228/images/big/1.webp?picsUpdate=0","SKOS-LB":"https://mow-basket-cdn-26.geobasket.ru/vol4713/part471306/471306564/images/big/1.webp?picsUpdate=0","SKOS-R":"https://mow-basket-cdn-55.geobasket.ru/vol1117/part111761/111761033/images/big/1.webp?picsUpdate=0","SKOS-SH":"https://mow-basket-cdn-26.geobasket.ru/vol5376/part537682/537682344/images/big/1.webp?picsUpdate=0"};
  const state={rateDraft:{},costDraft:{},month:'',query:'',filter:'active',sort:'name',limit:24,legacy:false,photos:new Map(),marketVariants:new Map(),marketModels:new Map(),photoPending:false,photoStore:null};
  const oldRender=W.renderSkuTab,oldTab=W.tab;
  const monthNow=()=>W.today().slice(0,7);
  const rateFor=month=>V.rate(month);
  function variantKey(color,size){let s=norm(size).replace(/Х/g,'X').replace(/М/g,'M').replace(/Л/g,'L');if(s==='2XL')s='XXL';if(/^X{3,5}L$/.test(s))s=(s.length-1)+'XL';return JSON.stringify([norm(color),s]);}
  function mergeVariants(row,market,directory){
    const result=new Map(),code=norm(row.articleCode||row.art),art=norm(row.art);
    const put=(color,size,source,id)=>{
      color=String(color||'').trim();size=String(size||'').trim();
      if(!color&&!size)return;const key=variantKey(color,size),old=result.get(key);
      if(old){const sources=new Set((old[2]||'').split(' + '));for(const s of String(source||'').split(' + '))if(s)sources.add(s);old[2]=[...sources].join(' + ');if(id)old[3]=id;}
      else result.set(key,[color||'—',size||'—',source||'—',id||'']);
    };
    const imported=W.db?.erp?.marketVariantsCatalogV2?.records||{};
    const primaryKeys=new Set([code,art]);
    if(code==='SKOS-RK-RYK'){primaryKeys.add('SKOS-RK');primaryKeys.add('SKOS-RYK');}
    if(code==='SKOS-YR')primaryKeys.add('YR');
    for(const k of primaryKeys)for(const v of imported[k]||[])put(v.color,v.size,v.source);
    for(const v of market?.values()||[])put(v[0],v[1],v[2]);
    // The old directory remains a labelled fallback where actual catalog/marketplace data is absent.
    if(!result.size)for(const v of directory?.values()||[])put(v[0],v[1],v[2]);
    for(const v of W.db?.erp?.manualModelVariantsV2?.[row.art]||[])put(v.color,v.size,'Вручную',v.id);
    return [...result.values()].sort((a,b)=>String(a[0]).localeCompare(String(b[0]),'ru')||(W.compareSkosSizes?.(a[1],b[1])??String(a[1]).localeCompare(String(b[1]),'ru',{numeric:true})));
  }
  function importCatalog(data){
    if(W.__skosReadOnly)throw Error('Только владелец может загрузить каталог.');
    if(data?.format!=='skos-verified-variants-v1'||!Array.isArray(data.records)||data.records.length>30000)throw Error('Неверный файл каталога.');
    const grouped={};
    for(const v of data.records){
      const model=norm(v.model),color=String(v.color||'').trim(),size=String(v.size||'').trim(),source=String(v.source||'');
      if(!model||model.length>100||color.length>100||!size||size.length>40||!['Ozon','Wildberries','Ozon + Wildberries','Wildberries + Ozon'].includes(source))throw Error('Неверная строка каталога.');
      if(!Object.hasOwn(grouped,model))Object.defineProperty(grouped,model,{value:[],writable:true,enumerable:true,configurable:true});
      const list=grouped[model],old=list.find(x=>variantKey(x.color,x.size)===variantKey(color,size));
      if(old)old.source=[...new Set((old.source+' + '+source).split(' + '))].join(' + ');
      else list.push({color:color||'Не указан',size,source});
    }
    const count=Object.values(grouped).reduce((n,x)=>n+x.length,0);
    if(!count)throw Error('Файл не содержит проверенных размеров.');
    const previous=W.ensureStore().marketVariantsCatalogV2?.records||{};
    const next={...previous};for(const [model,newRows] of Object.entries(grouped)){const merged=new Map((previous[model]||[]).map(v=>[variantKey(v.color,v.size),v]));for(const v of newRows){const key=variantKey(v.color,v.size),old=merged.get(key);merged.set(key,old?{...v,source:[...new Set((old.source+' + '+v.source).split(' + '))].join(' + ')}:v);}next[model]=[...merged.values()];}
    W.ensureStore().marketVariantsCatalogV2={checkedAt:String(data.checkedAt||W.today()).slice(0,30),records:next,coverage:String(data.coverage||'').slice(0,350)};
    W.save(true);return {models:Object.keys(grouped).length,pairs:count};
  }
  // One canonical model catalog for cost cards and the unit expense reserve editor.
  function catalogModels(month,details) {
    const rows=W.directoryModels(month).filter(r=>W.canonicalDirectoryModel(r.art)===r.art);
    const present=new Set(rows.flatMap(r=>[norm(r.art),norm(r.articleCode)]));
    const extra=new Map(state.marketModels);
    if(Array.isArray(details))for(const [code,title] of availableVariants(details,rows).extra)extra.set(code,title);
    for(const code of Object.keys(W.db?.erp?.marketVariantsCatalogV2?.records||{}))if(!extra.has(code)&&!['YR','SKOS-RK','SKOS-RYK'].includes(code))extra.set(code,code);
    for(const [code,title] of extra){if(!present.has(code)){rows.push({art:code,articleCode:code,name:title||code,dirLabel:title||code,arch:false,marketOnly:true});present.add(code);}}
    return rows;
  }
  W.skosCostCatalogModels=catalogModels;
  function getRows(month) {
    const rows=catalogModels(month);
    const counts=new Map(),variants=new Map();
    for(const s of W.db.skus||[]){
      if(s.marketplaceSince&&s.marketplaceSince>month)continue;
      const a=W.canonicalDirectoryModel(s.art);counts.set(a,(counts.get(a)||0)+1);
      if(!variants.has(a))variants.set(a,new Map());
      const color=s.col||'—',size=s.siz||'—';if(!['—','Базовый',''].includes(color)||!['—','Базовый',''].includes(size))variants.get(a).set(JSON.stringify([color,size]),[color,size,'Справочник']);
    }
    const allAudit=W.db.erp?.modelCostAuditV2||[];
    return rows.map(row=>{
      const code=norm(row.articleCode||row.art);
      const fixed=W.directoryModelRubCost(row.art,month);
      const saved=V.record(row.art,month),rub=positive(fixed)?fixed:null;
      const history=allAudit.filter(a=>a.article===row.art);
      const verified=state.marketVariants.get(row.art);return {...row,code,rub,fixed,source:positive(fixed)?'Подтверждено':saved?'Не заполнена':row.marketOnly?'Модель из маркетплейса':'Не заполнена',count:counts.get(row.art)||0,variants:mergeVariants(row,verified,variants.get(row.art)),history};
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
    host.innerHTML='<style>#cost-catalog-root{--cc-line:var(--border,#65758b55);--cc-muted:var(--muted,#899bb0);display:grid;gap:14px}#cost-catalog-root.hidden{display:none} .cost-header{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap}.cost-header h1{font-size:clamp(26px,4vw,36px);margin:5px 0 8px}.cost-header p{margin:0;max-width:58rem}.cost-kpis,.cost-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:12px}.cost-kpi{border:1px solid var(--cc-line);border-radius:12px;padding:14px;border-top:3px solid #34b399}.cost-kpi strong{font-size:clamp(23px,3vw,30px);display:block;margin:6px 0}.cost-kpi.warn{border-top-color:#e5a94d}.cost-tools{display:flex;gap:10px;align-items:end;flex-wrap:wrap}.cost-tools label{flex:1 1 125px}.cost-item{min-width:0;border:1px solid var(--cc-line);border-radius:12px;padding:14px;display:grid;gap:10px}.cost-item h3{font-size:15px;margin:0;overflow-wrap:anywhere}.cost-item small{opacity:.8;line-height:1.4}.cost-item strong{font-size:24px;line-height:1.1}.cost-item input[data-cost-value]{width:100%;font-size:22px;font-weight:700;min-height:44px}.cost-item label{display:grid;gap:6px}.cost-item-head{display:flex;align-items:center;gap:10px;min-width:0}.cost-photo{width:58px;height:72px;object-fit:cover;border-radius:8px;flex:none;background:#8394aa22}.cost-empty{display:grid;place-items:center;font-size:23px}.cost-card-dialog{width:min(1000px,95vw);max-height:90vh;overflow:auto;margin:auto}.cost-card-dialog h2{margin-top:0}.cost-card-dialog .cost-parts{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px}.cost-card-dialog .input{max-width:100%}.cost-card-dialog details{margin:12px 0}.cost-card-dialog td{overflow-wrap:anywhere}.cost-grid .btn{width:100%}.cost-subtle{font-size:12px;opacity:.78}.cost-chip{font-size:12px;padding:4px 7px;border-radius:7px;background:#7d8ba326;display:inline-block;width:fit-content}.cost-card-dialog .cost-photo{width:68px;height:84px}.cost-legacy-switch{margin:0 0 10px} .cost-card-dialog fieldset{border:1px solid #8291a455;padding:12px;border-radius:10px}.cost-detail-table{min-width:660px}.cost-detail-table td{vertical-align:middle}.cost-detail-table .input,.cost-detail-table .select{width:100%;min-width:70px}.cost-detail-table .cost-line-excluded{opacity:.6}.cost-detail-table th:first-child{min-width:150px}.cost-rate-editor{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.cost-rate-editor input{max-width:110px}</style>'+
    '<header class="card cost-header"><div><small>SKOS FINANCE / ЭКОНОМИКА ТОВАРА</small><h1>🏷️ Себестоимость товаров</h1><p>Одна себестоимость в рублях на модель для всех цветов, размеров и площадок. Долларовый эквивалент рассчитывается автоматически по курсу выбранного месяца.</p></div><div class="row-actions"><button class="btn" type="button" data-cost-legacy>Каталог ШК</button><label class="btn" data-variant-import-label>Загрузить размеры из каталога<input type="file" data-variant-import accept=".json,application/json" hidden></label><button class="btn" type="button" data-reset-legacy>Очистить старые цены</button></div></header>'+
    '<section class="card" data-cost-cloud><div class="row-actions"><button class="btn btn-success" type="button" data-cost-publish>☁ Сохранить цены в облако</button><button class="btn" type="button" data-cost-recover>Найти цены этого устройства</button></div><p class="section-hint" data-cost-cloud-status role="status">Цены отправляются отдельно от отчётов и появляются на всех устройствах после подтверждения облака.</p></section>'+
    '<div class="card cost-kpis" data-cost-kpis></div>'+
    '<div class="card cost-tools"><label>Учётный месяц<input class="input" type="month" data-cost-month></label><label>Поиск модели<input class="input" type="search" placeholder="Название, артикул" data-cost-search></label><label>Статус<select class="select" data-cost-filter><option value="active">В работе</option><option value="all">Все модели</option><option value="missing">Без цены</option><option value="archive">Архив</option></select></label><label>Сортировка<select class="select" data-cost-sort><option value="name">По названию</option><option value="desc">Цена ↓</option><option value="asc">Цена ↑</option></select></label></div>'+
    '<p class="section-hint" data-cost-status role="status"></p><p class="section-hint" data-variant-coverage></p><div class="cost-grid" data-cost-grid></div><button class="btn" type="button" data-cost-more>Показать ещё</button>';
    tab.append(host);
    const get=s=>host.querySelector(s);
    get('[data-cost-legacy]').onclick=()=>{state.legacy=true;W.renderSkuTab();};
    get('[data-variant-import]').onchange=async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;try{const payload=JSON.parse(await file.text());if(payload?.format!=='skos-verified-variants-v1'||!Array.isArray(payload.records))throw Error('Выберите файл проверенных вариантов.');if(!confirm('Добавить '+payload.records.length+' строк цветов и размеров из каталогов? Цены, заказы и ручные варианты не меняются.'))return;const r=importCatalog(payload);drawList();W.showToastProgress?.('Каталог: '+r.models+' моделей, '+r.pairs+' сочетаний.',4000);}catch(error){get('[data-cost-status]').textContent=error.message;}};
    get('[data-reset-legacy]').onclick=()=>{if(W.__skosReadOnly)return;if(confirm('Очистить прежние неподтверждённые стоимости, не удаляя товары, заказы, финансовые отчёты и новые цены?')){try{V.resetLegacy();drawList();W.showToastProgress?.('Старые цены очищены. Для записи в облако сохраните базу.',4000);}catch(e){get('[data-cost-status]').textContent=e.message;}}};
    get('[data-cost-month]').onchange=e=>{state.month=e.target.value||monthNow();state.limit=24;drawList();};
    get('[data-cost-search]').oninput=e=>{state.query=e.target.value;state.limit=24;drawList();};
    get('[data-cost-filter]').onchange=e=>{state.filter=e.target.value;state.limit=24;drawList();};
    get('[data-cost-sort]').onchange=e=>{state.sort=e.target.value;state.limit=24;drawList();};
    get('[data-cost-more]').onclick=()=>{state.limit+=24;drawList();};
    get('[data-cost-publish]').onclick=()=>publishCosts(host);
    get('[data-cost-recover]').onclick=()=>recoverCosts(host);
    return host;
  }
  function drawList(){
    const host=createHost();if(!host||!W.db)return;
    state.month||=monthNow();const m=state.month, rows=getRows(m),active=rows.filter(r=>!r.arch),known=active.filter(r=>completeCost(r,m)),rate=rateFor(m);
    const get=s=>host.querySelector(s);
    get('[data-cost-month]').value=m;get('[data-cost-search]').value=state.query;get('[data-cost-filter]').value=state.filter;get('[data-cost-sort]').value=state.sort;
    get('[data-variant-coverage]').textContent=W.db.erp?.marketVariantsCatalogV2?.coverage||'Каталоги ещё не загружены полностью: показаны варианты из доступных отчётов и справочника.';
    get('[data-cost-kpis]').innerHTML=[['Модели в работе',active.length,'Каталог и найденные артикулы'],['Все 3 магазина',known.length,'Цена есть для всех трёх магазинов'],['Без цены',active.length-known.length,'Заполнить вручную']].map(([label,v,caption],i)=>'<div class="cost-kpi '+(i===2?'warn':'')+'"><small>'+label+'</small><strong>'+esc(v)+'</strong><small>'+caption+'</small></div>').join('')+'<div class="cost-kpi"><small>Курс месяца · ₽ за USD</small><strong>'+money(rate)+'</strong><div class="cost-rate-editor"><input type="number" min="0.0001" step="0.0001" class="input" aria-label="Курс месяца для себестоимости" data-cost-rate value="'+esc(state.rateDraft[m]??rate??'')+'" '+(!W.directoryCanChange(m)?'readonly':'')+'><button class="btn" type="button" data-save-rate '+(!W.directoryCanChange(m)?'disabled':'')+'>Сохранить</button></div><small>Только для расчёта себестоимости выбранного месяца.</small></div>';
    get('[data-cost-rate]').oninput=e=>{state.rateDraft[m]=e.target.value;};
    get('[data-save-rate]').onclick=()=>{try{V.setRate(m,get('[data-cost-rate]').valueAsNumber);delete state.rateDraft[m];drawList();}catch(e){get('[data-cost-status]').textContent=e.message;}};
    get('[data-reset-legacy]').hidden=W.__skosReadOnly||Boolean(W.db.erp?.costLegacyClearedV2);
    get('[data-variant-import-label]').hidden=W.__skosReadOnly;
    get('[data-cost-cloud]').hidden=W.__skosReadOnly;
    const q=norm(state.query),list=rows.filter(r=>(state.filter==='all'||state.filter==='archive'&&r.arch||state.filter==='active'&&!r.arch||state.filter==='missing'&&!r.arch&&!completeCost(r,m))&&(!q||[r.art,r.articleCode,r.name,r.dirLabel].some(s=>norm(s).includes(q))));
    list.sort((a,b)=>state.sort==='name'?String(a.dirLabel).localeCompare(b.dirLabel,'ru',{numeric:true}):state.sort==='desc'?(b.rub??-1)-(a.rub??-1):(a.rub??Infinity)-(b.rub??Infinity));
    get('[data-cost-status]').textContent='Месяц '+m+' · '+list.length+' моделей. Старые цены аннулированы. '+(W.db.erp?.marketVariantsCatalogV2?.checkedAt?'Варианты из каталогов: '+W.db.erp.marketVariantsCatalogV2.checkedAt+'. ':'')+(W.directoryCanChange(m)?'Введите суммы в ₽. Сохраните их в облако общей кнопкой, чтобы обновить все устройства. Закрытые периоды защищены.':'Только просмотр: месяц закрыт или нет прав редактирования.');
    get('[data-cost-grid]').innerHTML=list.slice(0,state.limit).map((r,i)=>{
      const can=W.directoryCanChange(m)&&!r.arch;
      const fields=companies.map(([org,name])=>{
        const id=i+'-'+org,key=m+'|'+V.orgKey(r.art,org),effective=companyCost(r,m,org),raw=state.costDraft[key]??effective??'',value=Number(raw),direct=V.companyRecord(r.art,m,org);
        return '<label style="border-top:1px solid var(--line,#666);padding-top:8px">'+esc(name)+' · ₽/шт.<input class="input" type="number" min="0.01" max="100000000" step="0.01" inputmode="decimal" data-cost-value="'+id+'" value="'+esc(raw)+'" placeholder="Введите сумму" '+(!can?'readonly':'')+'></label><small>'+esc(direct?(positive(effective)?'Цена магазина':'Не заполнена'):positive(effective)?'Общая ранее подтверждённая цена':'Не заполнена')+'</small><strong data-cost-usd="'+id+'" style="font-size:16px">'+usd(positive(value)&&positive(rate)?value/rate:null)+'</strong>';
      }).join('');
      return '<article class="card cost-item"><div class="cost-item-head">'+formatPhoto(r)+'<div><h3>'+esc(r.dirLabel||r.name||r.art)+'</h3><small>'+esc(r.articleCode||r.art)+' · '+r.count+' ШК</small></div></div>'+fields+'<small>Для всех '+r.variants.length+' вариантов модели</small>'+(can?'<button class="btn btn-primary" type="button" data-cost-save="'+i+'">Сохранить цены модели</button>':'')+'<button class="btn" type="button" data-cost-open="'+i+'">Цвета и размеры</button><small role="status" data-cost-item-status="'+i+'"></small></article>';
    }).join('')||'<div class="card">Модели не найдены.</div>';
    for(const b of host.querySelectorAll('[data-cost-open]'))b.onclick=()=>openCard(list[Number(b.dataset.costOpen)],m);
    for(const input of host.querySelectorAll('[data-cost-value]')){
      const [i,org]=input.dataset.costValue.split('-'),row=list[Number(i)],key=m+'|'+V.orgKey(row.art,org);
      input.oninput=()=>{state.costDraft[key]=input.value;const v=input.valueAsNumber;host.querySelector('[data-cost-usd="'+input.dataset.costValue+'"]').textContent=usd(positive(v)&&positive(rateFor(m))?v/rateFor(m):null);};
      input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();host.querySelector('[data-cost-save="'+i+'"]')?.click();}};
    }
    for(const b of host.querySelectorAll('[data-cost-save]'))b.onclick=()=>{
      const i=Number(b.dataset.costSave),row=list[i],status=host.querySelector('[data-cost-item-status="'+i+'"]');
      try{
        const edits=pendingPriceEdits(Object.fromEntries(Object.entries(state.costDraft).filter(([k])=>companies.some(([org])=>k===m+'|'+V.orgKey(row.art,org)))),(month,article)=>month===m&&article===row.art?row:null,W.directoryCanChange);
        if(edits.some(x=>x.value===null)&&!confirm('Очистить выбранные цены магазинов?'))return;
        for(const e of edits)applyPrice(e);
        drawList();W.showToastProgress?.('Цены в черновике. Нажмите «Сохранить цены в облако».',4500);
      }catch(e){status.textContent=e.message;}
    };
    for(const img of host.querySelectorAll('img.cost-photo'))img.onerror=()=>{img.replaceWith(Object.assign(D.createElement('span'),{className:'cost-photo cost-empty',textContent:'👕'}));};
    get('[data-cost-more]').hidden=list.length<=state.limit;
    void loadPhotos(rows);
  }
  // Validate every edited card, including those on another catalog page or month.
  // Do not clear a confirmed value simply because an untouched input is blank.
  function pendingPriceEdits(draft,findRow,canChange){
    const edits=[];
    for(const [key,raw] of Object.entries(draft)){
      const split=key.indexOf('|'),month=key.slice(0,split),rawArticle=key.slice(split+1),org=rawArticle.match(/\|org:(3382282|189791|721932)$/)?.[1],article=org?rawArticle.replace(/\|org:\d+$/,''):rawArticle;
      const row=findRow(month,article);
      if(!row||row.arch||!canChange(month))throw Error('Недоступна модель '+article+' за '+month+'. Проверьте месяц.');
      const value=raw===''?null:Number(raw);
      if(value!==null&&(!positive(value)||value<0.01||value>1e8||Math.abs(value*100-Math.round(value*100))>1e-5))throw Error('Проверьте цену модели '+article+' за '+month+': положительная сумма, не более двух знаков после запятой.');
      const before=org?companyCost(row,month,org):row.rub;
      if(value===null&&!positive(before)||value===before)continue;
      edits.push({key,row,month,value,...(org?{org}:{})});
    }
    return edits;
  }
  function applyPrice({key,row,month,value,org}){
    if(row.marketOnly&&!W.directoryModels(month).some(x=>x.art===row.art)&&!W.createDirectoryModel(row.art,row.dirLabel||row.art,month))throw Error('Артикул '+row.art+' уже связан с другой моделью.');
    if(org)V.writeCompany(row.art,month,org,value);else V.writeSingle(row.art,month,value);
    delete state.costDraft[key];
  }
  async function publishCosts(host){
    const button=host.querySelector('[data-cost-publish]'),status=host.querySelector('[data-cost-cloud-status]'),cloud=D.getElementById('skos-cloud-button');
    if(button.disabled)return;
    if(!W.isSkosCloudOwner?.()||!cloud||cloud.disabled){status.textContent='Облако ещё недоступно или занято. Цены не отправлены; не обновляйте страницу.';return;}
    button.disabled=true;
    try{
      const monthRows=new Map();
      const edits=pendingPriceEdits(state.costDraft,(month,article)=>{
        if(!monthRows.has(month))monthRows.set(month,getRows(month));
        return monthRows.get(month).find(r=>r.art===article);
      },W.directoryCanChange);
      if(edits.some(x=>x.value===null)&&!confirm('Очистить ранее подтверждённые цены выделенных моделей? Остальные цены не изменятся.'))return;
      for(const e of edits)applyPrice(e);
      drawList();
      status.textContent='Сохраняем только цены в актуальную облачную базу…';
      const result=await W.publishSkosCostRegister({month:state.month||monthNow()});
      drawList();status.textContent=result.message;
    }catch(e){status.textContent=e.message+' Неотправленные значения остаются в черновике.';}
    finally{button.disabled=false;}
  }
  async function recoverCosts(host){
    const b=host.querySelector('[data-cost-recover]'),status=host.querySelector('[data-cost-cloud-status]');
    if(b.disabled)return;
    if(Object.keys(state.costDraft).length){status.textContent='Сначала сохраните введённые сейчас цены общей зелёной кнопкой.';return;}
    b.disabled=true;
    try{
      status.textContent='Ищем сохранённые цены в черновиках этого устройства…';
      const result=await W.publishSkosCostRegister({recoverMonth:state.month||monthNow()});
      drawList();status.textContent=result.message;
    }catch(e){status.textContent=e.message+' Черновики не удалены.';}
    finally{b.disabled=false;}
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
    const dialog=D.createElement('dialog');dialog.className='card report-column-dialog cost-card-dialog';
    dialog.innerHTML='<form><div class="cost-item-head">'+formatPhoto(row)+'<div><h2>'+esc(row.dirLabel||row.art)+'</h2><p>'+esc(row.articleCode||row.art)+' · '+esc(m)+' · '+row.count+' ШК</p></div></div>'+
      '<p>Себестоимость: '+companies.map(([id,name])=>esc(name)+': <b>'+money(companyCost(row,m,id))+'</b>').join(' · ')+' за шт. Редактируется в основной карточке.</p>'+
      '<details open><summary>Цвета и размеры <span data-variant-count>('+row.variants.length+')</span></summary><div data-variant-list></div>'+(writable?'<div class="cost-parts"><label>Цвет<input class="input" data-manual-color list="cost-known-colors" placeholder="Например, графит" maxlength="100"></label><label>Размер<input class="input" data-manual-size placeholder="XL или S, M, L, XL" maxlength="200"></label><datalist id="cost-known-colors"></datalist></div><div class="row-actions"><button type="button" class="btn" data-add-color>+ Добавить цвет</button><button type="button" class="btn btn-primary" data-add-size>+ Добавить размер</button><button type="button" class="btn" data-cancel-variant hidden>Отмена редактирования</button></div><p class="section-hint">Цвет можно добавить без размера, размер — для выбранного цвета. Ручные строки не меняют карточки WB и Ozon.</p><p role="status" data-variant-status></p>':'')+'</details><div class="row-actions"><button class="btn" type="button" data-close>Закрыть</button></div></form>';
    const form=dialog.querySelector('form');
    let editingVariant=null;
    const vlist=form.querySelector('[data-variant-list]'),vStatus=form.querySelector('[data-variant-status]');
    const currentVariants=()=>getRows(m).find(x=>x.art===row.art)?.variants||row.variants;
    const manualRows=()=>W.ensureStore().manualModelVariantsV2?.[row.art]||[];
    const clearVariant=()=>{editingVariant=null;if(writable){form.querySelector('[data-manual-color]').value='';form.querySelector('[data-manual-size]').value='';form.querySelector('[data-add-size]').textContent='+ Добавить размер';form.querySelector('[data-cancel-variant]').hidden=true;}};
    function renderVariants(){
      const rows=currentVariants();
      form.querySelector('[data-variant-count]').textContent='('+rows.length+')';
      vlist.innerHTML=rows.length?'<div style="overflow-x:auto"><table><thead><tr><th>Цвет</th><th>Размер</th><th>Источник</th><th>Действие</th></tr></thead><tbody>'+rows.map((v,i)=>'<tr><td>'+esc(v[0])+'</td><td>'+esc(v[1])+'</td><td>'+esc(v[2])+'</td><td>'+(writable&&v[3]?'<button type="button" class="btn" data-variant-edit="'+i+'">Изменить</button> <button type="button" class="btn" data-variant-remove="'+i+'">Убрать ручную строку</button>':'—')+'</td></tr>').join('')+'</tbody></table></div>':'<p>Цвета и размеры пока не указаны.</p>';
      if(!writable)return;
      form.querySelector('#cost-known-colors').innerHTML=[...new Set(rows.map(v=>v[0]).filter(x=>x!=='—'&&x!=='Не указан'))].map(x=>'<option value="'+esc(x)+'"></option>').join('');
      const set=next=>{if(!W.directoryCanChange(m)||store!==W.ensureStore())throw Error('Откройте актуальную карточку.');store.manualModelVariantsV2={...store.manualModelVariantsV2,[row.art]:next};W.save(true);renderVariants();drawList();};
      for(const b of vlist.querySelectorAll('[data-variant-edit]'))b.onclick=()=>{const id=rows[Number(b.dataset.variantEdit)][3],v=manualRows().find(x=>x.id===id);if(!v)return;editingVariant=id;form.querySelector('[data-manual-color]').value=v.color||'';form.querySelector('[data-manual-size]').value=v.size||'';form.querySelector('[data-add-size]').textContent='Сохранить вариант';form.querySelector('[data-cancel-variant]').hidden=false;};
      for(const b of vlist.querySelectorAll('[data-variant-remove]'))b.onclick=()=>{const id=rows[Number(b.dataset.variantRemove)][3];if(!confirm('Убрать только ручное дополнение? Данные площадок не изменятся.'))return;try{set(manualRows().filter(x=>x.id!==id));clearVariant();}catch(e){vStatus.textContent=e.message;}};
      const add=onlyColor=>{try{
        const color=form.querySelector('[data-manual-color]').value.trim(),size=onlyColor?'':form.querySelector('[data-manual-size]').value.trim();
        if(onlyColor&&!color||!onlyColor&&!size&&!(editingVariant&&color))throw Error(onlyColor?'Введите цвет.':'Введите размер.');
        if(color.length>100||size.length>200)throw Error('Слишком длинное название.');
        const sizes=editingVariant||onlyColor?[size]:size.split(/[,;]+/).map(s=>s.trim()).filter(Boolean);if(sizes.some(s=>s.length>40))throw Error('Слишком длинный размер.');
        const next=manualRows().filter(v=>v.id!==editingVariant);let added=0;
        for(const s of sizes){if(next.some(v=>variantKey(v.color,v.size)===variantKey(color,s))||!editingVariant&&rows.some(v=>variantKey(v[0]==='—'?'':v[0],v[1]==='—'?'':v[1])===variantKey(color,s)))continue;next.push({id:editingVariant||crypto.randomUUID(),color,size:s,at:new Date().toISOString()});added++;}
        if(!added)throw Error('Этот вариант уже указан.');set(next);clearVariant();vStatus.textContent='Сохранено: '+added+' вариант(ов).';
      }catch(e){vStatus.textContent=e.message;}};
      form.querySelector('[data-add-color]').onclick=()=>add(true);
      form.querySelector('[data-add-size]').onclick=()=>add(false);
      form.querySelector('[data-cancel-variant]').onclick=clearVariant;
    }
    renderVariants();
    form.onsubmit=e=>e.preventDefault();
    form.querySelector('[data-close]').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
    D.body.append(dialog);dialog.showModal();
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
    const cloud=D.getElementById('skos-cloud-button');if(cloud&&W.db?.tab==='sku'&&!W.__skosReadOnly)cloud.hidden=false;
    sku.style.removeProperty('display');sku.hidden=false;
    if(W.db?.tab==='sku'){sku.classList.add('active');sku.setAttribute('aria-current','page');dict?.classList.remove('active');dict?.removeAttribute('aria-current');}
  }
  W.tab=function(id){if(id==='sku'&&W.db?.tab!=='sku')state.legacy=false;const result=oldTab.apply(this,arguments);navFix();return result;};
  D.addEventListener('DOMContentLoaded',navFix);
  // The old "products and costs" shortcut is intentionally removed from the directory.
  const dictRender=W.renderDictTab;
  W.renderDictTab=function(){const res=dictRender.apply(this,arguments);D.getElementById('skos-open-product-directory')?.remove();return res;};
  W.skosCostCatalogTest={choosePhoto,actualBatches,availableVariants,mergeVariants,importCatalog,pendingPriceEdits};
  navFix();
})();

