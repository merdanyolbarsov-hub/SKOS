(() => {
  'use strict';
  const W=window, D=document, money=n=>Number.isFinite(n)?n.toLocaleString('ru-RU',{style:'currency',currency:'RUB'}):'—';
  const usd=n=>Number.isFinite(n)?n.toLocaleString('ru-RU',{style:'currency',currency:'USD'}):'—';
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const norm=s=>String(s||'').trim().toUpperCase().replace(/Ё/g,'Е').replace(/[–—]/g,'-').replace(/\s+/g,' ').replace(/^SKOS[ _-]+/,'SKOS-');
  const positive=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
  const componentLabels={fabric:'Ткань',accessories:'Фурнитура',sewing:'Пошив',pack:'Упаковка',delivery:'Доставка до склада',customs:'Таможня',other:'Прочее'};
  const state={month:'',query:'',filter:'active',sort:'name',limit:24,legacy:false,photos:new Map(),photoPending:false,photoStore:null};
  const oldRender=W.renderSkuTab,oldTab=W.tab;
  const monthNow=()=>W.today().slice(0,7);
  const rateFor=month=>Number(W.getAccountingRate?.(month));
  function getRows(month) {
    const rows=W.directoryModels(month).filter(r=>W.canonicalDirectoryModel(r.art)===r.art);
    const index=W.buildSkuIndex(month),rate=rateFor(month),counts=new Map(),variants=new Map();
    for(const s of W.db.skus||[]){
      if(s.marketplaceSince&&s.marketplaceSince>month)continue;
      const a=W.canonicalDirectoryModel(s.art);counts.set(a,(counts.get(a)||0)+1);
      if(!variants.has(a))variants.set(a,new Map());
      const color=s.col||'—',size=s.siz||'—';variants.get(a).set(JSON.stringify([color,size]),[color,size]);
    }
    const overrides=W.db.erp?.unitCostOverrides||[];
    const allAudit=W.db.erp?.modelCostAudit||[];
    return rows.map(row=>{
      const code=norm(row.articleCode||row.art);
      const fixed=W.directoryModelRubCost(row.art,month);
      const entry=overrides.find(o=>o.month===month&&o.scope==='model'&&norm(o.article)===code)||
        overrides.filter(o=>o.month<=month&&o.scope==='model-from'&&norm(o.article)===code).sort((a,b)=>b.month.localeCompare(a.month))[0];
      const fallback=positive(fixed)?fixed:W.resolveMarketplaceMeta(index,'',row.art,'','','',month,row.art)?.usd*rate;
      const rub=positive(entry?.rub)?entry.rub:positive(fallback)?fallback:null;
      const history=allAudit.filter(a=>a.article===row.art);
      const exact=overrides.filter(o=>o.month===month&&o.scope==='article-size'&&[code,norm(row.art)].some(k=>k&&norm(o.article).startsWith(k+' ')));
      return {...row,code,rub,fixed,source:positive(entry?.rub)?'Уточнение владельца':positive(fixed)?'Зафиксировано в ₽':positive(rub)?'Каталог / учётный курс':'Не задана',count:counts.get(row.art)||0,variants:[...(variants.get(row.art)?.values()||[])],history,exact};
    });
  }
  function formatPhoto(row) {
    const source=state.photos.get(row.art);
    return source?'<img class="cost-photo" src="'+esc(source)+'" alt="Фото варианта '+esc(row.articleCode||row.art)+'" loading="lazy" decoding="async" referrerpolicy="no-referrer">':'<span class="cost-photo cost-empty" aria-label="Фото не найдено">👕</span>';
  }
  function choosePhoto(details,pics,models){
    const keys=models.map(r=>[r.art,[norm(r.articleCode),norm(r.art)].filter(Boolean)]).sort((a,b)=>Math.max(...b[1].map(v=>v.length))-Math.max(...a[1].map(v=>v.length)));
    const result=new Map();
    for(const part of details||[]){
      if(!['orders','finance','ozLedger','ozSchemeOrders'].includes(part.kind))continue;
      for(const r of part.rows||[]){
        const u=pics?.[r[2]],art=norm(r[3]);if(!art||typeof u!=='string'||!/^https:\/\/ir-\d+\.ozone\.ru\/s3\/[^\s"'<>]+\.jpg$/u.test(u))continue;
        const matches=keys.filter(([,codes])=>codes.some(k=>art===k||art.startsWith(k+' ')));
        if(matches.length===1&&!result.has(matches[0][0]))result.set(matches[0][0],u);
      }
    }
    return result;
  }
  async function loadPhotos(rows){
    const store=W.skosDotReportStore;if(!store?.listDetails||state.photoPending||state.photoStore===store)return;
    state.photoPending=true;state.photoStore=store;
    try{
      const day=W.today(),from=day.slice(0,7)+'-01';
      const [details,pics]=await Promise.all([store.listDetails(from,day),fetch('abc-photos.json?v=20261223-1').then(r=>r.ok?r.json():{})]);
      if(state.photoStore!==store)return;
      state.photos=choosePhoto(details,pics,rows);
      if(W.db?.tab==='sku'&&!state.legacy)drawList();
    }catch{state.photoStore=null;}finally{state.photoPending=false;}
  }
  function createHost(){
    const tab=D.getElementById('tab-sku');if(!tab)return null;
    let host=D.getElementById('cost-catalog-root');
    if(host)return host;
    host=D.createElement('div');host.id='cost-catalog-root';host.className='cost-root';
    host.innerHTML='<style>#cost-catalog-root{--cc-line:var(--border,#65758b55);--cc-muted:var(--muted,#899bb0);display:grid;gap:14px}#cost-catalog-root.hidden{display:none} .cost-header{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap}.cost-header h1{font-size:clamp(26px,4vw,36px);margin:5px 0 8px}.cost-header p{margin:0;max-width:58rem}.cost-kpis,.cost-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:12px}.cost-kpi{border:1px solid var(--cc-line);border-radius:12px;padding:14px;border-top:3px solid #34b399}.cost-kpi strong{font-size:clamp(23px,3vw,30px);display:block;margin:6px 0}.cost-kpi.warn{border-top-color:#e5a94d}.cost-tools{display:flex;gap:10px;align-items:end;flex-wrap:wrap}.cost-tools label{flex:1 1 125px}.cost-item{min-width:0;border:1px solid var(--cc-line);border-radius:12px;padding:14px;display:grid;gap:10px}.cost-item h3{font-size:15px;margin:0;overflow-wrap:anywhere}.cost-item small{opacity:.8;line-height:1.4}.cost-item strong{font-size:24px;line-height:1.1}.cost-item-head{display:flex;align-items:center;gap:10px;min-width:0}.cost-photo{width:58px;height:72px;object-fit:cover;border-radius:8px;flex:none;background:#8394aa22}.cost-empty{display:grid;place-items:center;font-size:23px}.cost-card-dialog{width:min(760px,95vw);max-height:90vh;overflow:auto;margin:auto}.cost-card-dialog h2{margin-top:0}.cost-card-dialog .cost-parts{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px}.cost-card-dialog .input{max-width:100%}.cost-card-dialog details{margin:12px 0}.cost-card-dialog td{overflow-wrap:anywhere}.cost-grid .btn{width:100%}.cost-subtle{font-size:12px;opacity:.78}.cost-chip{font-size:12px;padding:4px 7px;border-radius:7px;background:#7d8ba326;display:inline-block;width:fit-content}.cost-card-dialog .cost-photo{width:68px;height:84px}.cost-legacy-switch{margin:0 0 10px}.cost-card-dialog fieldset{border:1px solid #8291a455;padding:12px;border-radius:10px}</style>'+
    '<header class="card cost-header"><div><small>SKOS FINANCE / ЭКОНОМИКА ТОВАРА</small><h1>🏷️ Себестоимость товаров</h1><p>Единая стоимость каждой модели, ручные уточнения, история, техкарта и данные партий.</p></div><button class="btn" type="button" data-cost-legacy>Каталог ШК / импорт</button></header>'+
    '<div class="card cost-kpis" data-cost-kpis></div>'+
    '<div class="card cost-tools"><label>Учётный месяц<input class="input" type="month" data-cost-month></label><label>Поиск модели<input class="input" type="search" placeholder="Название, артикул" data-cost-search></label><label>Статус<select class="select" data-cost-filter><option value="active">Активные</option><option value="all">Все модели</option><option value="missing">Без цены</option><option value="archive">Архив</option></select></label><label>Сортировка<select class="select" data-cost-sort><option value="name">По названию</option><option value="desc">Цена ↓</option><option value="asc">Цена ↑</option></select></label></div>'+
    '<p class="section-hint" data-cost-status role="status"></p><div class="cost-grid" data-cost-grid></div><button class="btn" type="button" data-cost-more>Показать ещё</button>'+
    '<div class="card"><h3>Уточнения себестоимости из отчётов</h3><p class="section-hint">Здесь все действующие уточнения, в том числе исторические артикулы, которых нет среди активных моделей. Точная цена артикула и размера имеет приоритет.</p><div data-cost-exceptions></div><button class="btn" data-cost-add-exception type="button">+ Добавить уточнение</button></div>';
    tab.append(host);
    const get=s=>host.querySelector(s);
    get('[data-cost-legacy]').onclick=()=>{state.legacy=true;W.renderSkuTab();};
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
    get('[data-cost-kpis]').innerHTML=[['Активные модели',active.length,'В каталоге'],['Цена указана',known.length,'Моделей с подтверждённой учётной ценой'],['Без цены',active.length-known.length,'Нужно уточнить'],['Курс месяца',positive(rate)?money(rate):'—','За 1 USD по учётному курсу']].map(([label,v,caption],i)=>'<div class="cost-kpi '+(i===2?'warn':'')+'"><small>'+label+'</small><strong>'+esc(v)+'</strong><small>'+caption+'</small></div>').join('');
    const q=norm(state.query),list=rows.filter(r=>(state.filter==='all'||state.filter==='archive'&&r.arch||state.filter==='active'&&!r.arch||state.filter==='missing'&&!r.arch&&!positive(r.rub))&&(!q||[r.art,r.articleCode,r.name,r.dirLabel].some(s=>norm(s).includes(q))));
    list.sort((a,b)=>state.sort==='name'?String(a.dirLabel).localeCompare(b.dirLabel,'ru',{numeric:true}):state.sort==='desc'?(b.rub??-1)-(a.rub??-1):(a.rub??Infinity)-(b.rub??Infinity));
    get('[data-cost-status]').textContent='Месяц '+m+' · '+list.length+' моделей по фильтру. '+(W.directoryCanChange(m)?'Изменения сохраняются в учётной базе; закрытые периоды защищены.':'Только просмотр: месяц закрыт или нет прав редактирования.');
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
    const modelPrices=(store.modelRubCosts?.[row.art]||[]).slice().sort((a,b)=>String(b.from).localeCompare(String(a.from)));
    const audit=row.history.slice().sort((a,b)=>String(b.at).localeCompare(String(a.at)));
    const applicable=audit.filter(a=>a.month===m||a.scope==='from'&&a.month<=m).sort((a,b)=>b.month.localeCompare(a.month)||b.at.localeCompare(a.at))[0];
    const parts=applicable?.components||{},monthEnd=new Date(Date.UTC(Number(m.slice(0,4)),Number(m.slice(5,7)),0)).toISOString().slice(0,10);
    const recipe=W.inventoryCostRecipe?.(store,row.art,monthEnd)||[],batches=actualBatches(row);
    const dialog=D.createElement('dialog');dialog.className='card report-column-dialog cost-card-dialog';
    dialog.innerHTML='<form><div class="cost-item-head">'+formatPhoto(row)+'<div><h2>'+esc(row.dirLabel||row.art)+'</h2><p>'+esc(row.articleCode||row.art)+' · '+esc(m)+' · '+row.count+' ШК</p></div></div>'+
      '<p>Действующая цена: <strong>'+money(row.rub)+'</strong> · '+esc(row.source)+'. '+(row.exact.length?'Есть точные исключения по размерам; они остаются приоритетными.':'')+'</p>'+
      '<fieldset '+(!writable?'disabled':'')+'><legend>Ручная детализация на 1 штуку, ₽</legend><div class="cost-parts">'+Object.entries(componentLabels).map(([k,label])=>'<label>'+label+'<input class="input" data-part="'+k+'" type="number" min="0" max="100000000" step="0.01" value="'+esc(parts[k]??'')+'" placeholder="Не задано"></label>').join('')+'</div><p>Сумма введённых компонентов: <b data-part-total>—</b> <button class="btn" type="button" data-use-parts>Подставить в итог</button></p><p class="section-hint">Пустые расходы неизвестны. Сумма компонентов не заменяет итоговую цену без вашего решения.</p>'+
      '<div class="cost-parts"><label>Итог за штуку, ₽<input class="input" name="rub" type="number" min="0.01" max="100000000" step="0.01" required value="'+esc(positive(row.rub)?Math.round(row.rub*100)/100:'')+'"></label><label>Итог за штуку, USD<input class="input" name="usd" type="number" min="0" step="0.01" '+(!positive(rate)?'readonly':'')+' value="'+esc(positive(row.rub)&&positive(rate)?(row.rub/rate).toFixed(2):'')+'"></label><label>Действие цены<select class="select" name="scope"><option value="month">Только выбранный месяц</option><option value="from">С выбранного месяца и далее</option></select></label></div>'+
      '<label>Комментарий<input class="input" name="note" maxlength="300" placeholder="Партия, причина изменения и т. д."></label><p class="section-hint">Цена в USD пересчитывается по учётному курсу выбранного месяца. Закрытые месяцы не меняются. Старые цены остаются в истории.</p></fieldset>'+
      '<details><summary>Техкарта производства ('+recipe.length+')</summary>'+(recipe.length?table(['Материал / услуга','Норма','Цена ед. USD','На штуку USD'],recipe.map(x=>[x.matName,x.norm,usd(x.priceUsd),usd(x.norm*x.priceUsd)])):'<p>Техкарта в базе не заполнена.</p>')+'<p>Техкарта показана отдельно: не суммируется повторно с ручными компонентами.</p><button class="btn" type="button" data-production>Перейти к производству</button></details>'+
      '<details><summary>Фактические партии ('+batches.length+')</summary>'+(batches.length?table(['Дата','Количество','Себест. USD / шт.'],batches.map(b=>[b.date,b.qty,usd(b.value)])):'<p>Нет связанных производственных партий.</p>')+'<p class="section-hint">Фактические партии сохраняют стоимость производства; текущие отчёты DOT используют цену модели по месяцу, пока партия не связана с продажей.</p></details>'+
      '<details><summary>История установленных цен ('+modelPrices.length+')</summary>'+(modelPrices.length?table(['Месяц','Сфера действия','Цена, ₽'],modelPrices.map(p=>[p.from,p.monthOnly?'Только месяц':'С месяца',money(p.rub)])):'<p>Нет зафиксированных версий цены.</p>')+'</details>'+
      '<details><summary>История ручных изменений ('+audit.length+')</summary>'+(audit.length?table(['Изменено','Период','До','После','Комментарий'],audit.map(a=>[String(a.at).slice(0,16).replace('T',' ')+' UTC',a.month,money(a.previous),money(a.rub),a.note||'—'])):'<p>История заполнится при первой правке в этом разделе.</p>')+'</details>'+
      '<details><summary>Цвета и размеры ('+row.variants.length+')</summary>'+table(['Цвет','Размер'],row.variants)+'</details><p role="status"></p><div class="row-actions">'+(writable?'<button class="btn btn-primary" type="submit">Сохранить изменения</button>':'')+'<button class="btn" type="button" data-close>Закрыть</button></div></form>';
    const form=dialog.querySelector('form'),readParts=()=>Object.fromEntries([...form.querySelectorAll('[data-part]')].map(x=>[x.dataset.part,x.value===''?null:x.valueAsNumber]));
    const recalc=()=>{const values=Object.values(readParts()).filter(x=>x!==null);form.querySelector('[data-part-total]').textContent=values.length&&values.every(Number.isFinite)?money(values.reduce((s,x)=>s+x,0)):'—';};
    for(const el of form.querySelectorAll('[data-part]'))el.oninput=recalc;
    form.elements.rub.oninput=()=>{if(positive(rate))form.elements.usd.value=positive(form.elements.rub.valueAsNumber)?(form.elements.rub.valueAsNumber/rate).toFixed(2):'';};
    form.elements.usd.oninput=()=>{if(positive(rate))form.elements.rub.value=positive(form.elements.usd.valueAsNumber)?(form.elements.usd.valueAsNumber*rate).toFixed(2):'';};
    form.querySelector('[data-use-parts]').onclick=()=>{const values=Object.values(readParts()).filter(x=>x!==null);if(values.length&&values.every(x=>Number.isFinite(x)&&x>=0)){form.elements.rub.value=values.reduce((s,x)=>s+x,0).toFixed(2);form.elements.rub.oninput();}};
    form.querySelector('[data-production]').onclick=()=>{dialog.close();W.tab('stk');};
    form.querySelector('[data-close]').onclick=()=>dialog.close();
    dialog.onclose=()=>dialog.remove();
    form.onsubmit=e=>{
      e.preventDefault();const status=form.querySelector('[role=status]');
      try{
        if(!writable||store!==W.ensureStore())throw Error('Откройте карточку в актуальной базе.');
        const rub=form.elements.rub.valueAsNumber,scope=form.elements.scope.value;
        if(!positive(rub))throw Error('Введите положительную цену.');
        if(scope==='from'&&!confirm('Применить цену '+money(rub)+' с '+m+' и далее до следующей версии?'))return;
        W.saveSkosCatalogCost(row.art,m,rub,scope,readParts(),form.elements.note.value,row.rub);
        dialog.close();drawList();W.showToastProgress?.('Сохранено в учётной базе. Синхронизация — через Облако.',3500);
      }catch(error){status.textContent=error.message;}
    };
    recalc();D.body.append(dialog);dialog.showModal();
  }
  function drawExceptions(host,m){
    const all=W.ensureStore().unitCostOverrides||[],ongoing=new Map();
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
        const old=store.unitCostOverrides||[];
        if(existing&&!old.includes(existing))throw Error('Данные изменились. Откройте форму снова.');
        const article=norm(f.elements.article.value),rub=f.elements.rub.valueAsNumber;
        if(!remove&&(!article||article.includes(';')||!positive(rub)))throw Error('Проверьте артикул и сумму.');
        if(scope==='model-from'&&Object.keys(W.db.locked||{}).some(k=>k>=m&&W.db.locked[k]))throw Error('Есть закрытый последующий месяц.');
        const next=old.filter(o=>!replaceExisting||o!==existing);
        if(!remove&&next.some(o=>o.month===m&&o.scope===scope&&norm(o.article)===article))throw Error('Такое уточнение уже есть.');
        const after=remove?null:{month:m,scope,article,rub:Math.round(rub*100)/100};
        if(after)next.push(after);
        store.unitCostOverrides=next;
        store.modelCostExceptionAudit=[...(store.modelCostExceptionAudit||[]),{at:new Date().toISOString(),before:existing||null,after}];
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
  W.skosCostCatalogTest={choosePhoto,actualBatches};
  navFix();
})();
