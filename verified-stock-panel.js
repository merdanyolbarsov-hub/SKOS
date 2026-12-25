(() => {
"use strict";
const W=globalThis, ids={
"189791":["Ozon","M-SKOS"],"3382282":["Ozon","O-SKOS"],"721932":["Ozon","KEMOFF"],
"208229":["Wildberries","M-SKOS"],"250037737":["Wildberries","O-SKOS"],"1138201":["Wildberries","KEMOFF"],
"70864889":["Яндекс Маркет","M-SKOS"],"82853934":["Яндекс Маркет","O-SKOS"],"191896135":["Яндекс Маркет","KEMOFF"]};
const preference=["189791","3382282","208229","250037737","70864889","191896135","82853934","721932","1138201"];
const kinds=["ozCatalogStock","wbStock","ymStock"];
const norm=s=>String(s??"").normalize("NFKC").trim().replace(/ё/g,"е").toLowerCase();
const sizeKey=s=>{let v=String(s??"").trim().toUpperCase().replace(/[ХСМЛ]/g,c=>({Х:"X",С:"S",М:"M",Л:"L"}[c])).replace(/[–—]/g,"-");if(/^\d{1,2}X$/.test(v))v+="L";if(/^(XX+)L$/.test(v))v=(v.length-1)+"XL";return v==="0"||v==="—"?"":v;};
const sizeRx=/(?:\d{1,2}[XХ][LЛ]?|[XХ]{1,6}[LЛ]|[XХ]{1,3}[SС]|[SMLХСМЛ]|\d{2}(?:[-–]\d{2})?)$/iu;
function variant(article,explicitSize="",aliases=null,title=""){
 let raw=String(article??"").normalize("NFKC").replace(/\s+/g," ").trim().replace(/^SK0S-/i,"SKOS-");
 let match=raw.match(/^(?:(?:SKOS|MELSKOS)-[A-Z0-9]+(?:-[A-Z0-9]+)*|TW\d+|TB\d+|YR|DVOYKAKOST|KK|[А-ЯЁ]+(?=\s|$))/u);
 let model=match?.[0]||raw.split(" ")[0]||"Не указан";
 if(model==="YR")model="SKOS-YR";
 if(!match&&/^SKOS-/i.test(raw)){match=raw.match(/^(SKOS-[A-Z0-9]+)(?=\s|_|[А-ЯЁ]|$)/iu);if(match)model=match[1].toUpperCase();}
 let suffix=match?raw.slice(match[0].length).replace(/^[\s_]+/,""):"";
 let size=sizeKey(explicitSize), m=suffix.match(sizeRx);
 if(!size&&m)size=sizeKey(m[0]);
 if(m&&sizeKey(m[0])===size)suffix=suffix.slice(0,m.index).replace(/[\s_-]+$/,"").trim();
 let color=suffix.replace(/\s+(?:брюки|джинсы|костюм|футболка|шорты|толстовка|худи)$/iu,"").trim();
 color=color.replace(/^бело[- ]сер\S*$/iu,"бело-серый").replace(/^черно[- ]?молочн\S*$/iu,"черно-молочный").replace(/^серо[- ]?черн\S*$/iu,"серо-черный");
 const cn=norm(color).replace(/[\s\p{Pd}]/gu,"");
 const synonyms={"бирюз":"бирюзовый","бирюза":"бирюзовый","мята":"мятный","темнобеж":"темно-бежевый","темноголубая":"темно-голубой","белая":"белый","голуьой":"голубой","темнобежевыйй":"темно-бежевый","коралловй":"коралловый"};
 if(synonyms[cn])color=synonyms[cn];
 if(model==="SKOS-YR"&&cn==="голубойп")color="голубой";
 if(model==="SKOS-FKPY"&&cn==="глубокийчерный")color="черный";
 if(model==="SKOS-SH"&&!size)size="52-56"; // five matching one-size hats in marketplace catalog
 if(model==="SKOS-B"){
  if(/светлосер.*клетк/.test(cn)||/светлосер/.test(cn)&&/в клетку/i.test(title))color="Светло-серый в клетку";
  else if(/(?:темно)?сер.*клетк/.test(cn)||/^темносер(?:ый|ые|ая)$/.test(cn))color="Тёмно-серый в клетку";
 }
 color=W.normalizeSkosColor?.(color)||color;
 const alias=aliases?.get?.(W.marketplaceArticleKey?.(model)||norm(model));
 if(alias&&typeof alias==="string")model=W.canonicalDirectoryModel?.(alias)||alias;
 model=String(model).trim();
 const ck=norm(color).replace(/[\s\p{Pd}]/gu,"");
 const mk=norm(model).replace(/\s/g,"");
 const parsed=!!match&&!!(color||size);
 return {model,color,size,key:parsed?[mk,ck,size].join("|"):"raw|"+norm(raw)+"|"+size,parsed};
}
function collect(snapshots,mode,aliases){
 const latest=new Map();for(const s of snapshots||[]){if(!kinds.includes(s.kind)||!ids[s.shop]||s.stale)continue;let prev=latest.get(s.shop);if(!prev||prev.asOf<s.asOf)latest.set(s.shop,s);}
 const byShop=new Map(), records=[], unresolved=[], conflicts=[];
 for(const [shop,s] of latest){
  const market=ids[shop][0],map=new Map();let sourceTotal=0;
  for(const r of s.rows||[]){
   const stage=r[1], isOwn=s.kind==="ozCatalogStock"?stage==="fbsAvailable" : s.kind==="wbStock"?stage==="stock"&&norm(r[7])==="seller warehouse":stage==="ownAvailable";
   const isMp=s.kind==="ozCatalogStock"?stage==="fboAvailable":s.kind==="wbStock"?stage==="stock"&&norm(r[7])!=="seller warehouse":false;
   if(mode==="own"?!isOwn:!isMp)continue;
   const art=s.kind==="ozCatalogStock"?r[3]:r[4], title=s.kind==="ozCatalogStock"?r[4]:r[3];
   // Verified cross-catalog variant correction: two Ozon cards list XL; WB identifies the second as 5XL.
   const corrected=shop==="189791"&&r[2]==="330646620"&&norm(art)==="skos-tr голубой xl"?"SKOS-TR голубой 5XL":art;
   const v=variant(corrected,s.kind==="wbStock"?r[8]:"",aliases,title),qty=Number(r[5]);
   if(!Number.isSafeInteger(qty)||qty<0)continue;sourceTotal+=qty;
   const rec={...v,shop,market,shopName:ids[shop][1],sku:r[2],article:art,title,qty,corrected:corrected!==art,asOf:s.asOf,location:s.kind==="wbStock"?r[7]:s.kind==="ymStock"?r[7]:"",};
   if(mode==="own"){
    const previous=map.get(v.key);
    if(previous){if(previous.qty!==qty)conflicts.push({shop,article:art,key:v.key,quantities:[previous.qty,qty]});if(qty>previous.qty)map.set(v.key,rec);}
    else map.set(v.key,rec);
   }else if(qty>0)records.push(rec);
  }
  byShop.set(shop,{s,rows:[...map.values()],reported:mode==="own"?sourceTotal:s.kind==="ymStock"?null:sourceTotal});
 }
 if(mode==="own"){
  const chosen=new Map();
  for(const shop of preference){
   const item=byShop.get(shop);if(!item||(item.reported===0&&["721932","1138201"].includes(shop)))continue; // KEMOFF Ozon/WB have no active FBS feed; other known zeros must stand
   for(const r of item.rows){
    if(chosen.has(r.key)){const p=chosen.get(r.key);if(p.qty!==r.qty)conflicts.push({shop,article:r.article,key:r.key,quantities:[p.qty,r.qty]});continue;}
    if(!r.parsed&&shop!==preference[0]){if(r.qty>0)unresolved.push(r);continue;}
    chosen.set(r.key,r);
   }
  }
  records.push(...chosen.values());
 }
 return {rows:records,byShop,conflicts,unresolved};
}
// Read-only presentation projection; never writes inferred inventory to the accounting ledger.
function projectOwnCards(models,rows,{modelKey,variantKey,canonical}) {
 const list=models.map(m=>({...m,qty:[null,m.qty[1],m.qty[2]],variants:new Map([...m.variants].map(([k,v])=>[k,{...v,qty:[null,v.qty[1],v.qty[2]]}]))}));
 const ids=new Map(list.map(m=>[modelKey(m.art),m]));
 for(const r of rows){
  if(!Number.isSafeInteger(r.qty)||r.qty<0)continue;
  const art=canonical(r.model)||r.model, k=modelKey(art);
  let m=ids.get(k);
  if(!m){m={art,articleCode:art,dirLabel:r.title||art,caption:art,qty:[null,null,null],variants:new Map(),factDate:""};ids.set(k,m);list.push(m);}
  const vk=variantKey(r.color,r.size);
  let v=m.variants.get(vk);
  if(!v){v={color:r.color,size:r.size,qty:[null,null,null]};m.variants.set(vk,v);}
  v.qty[0]=(v.qty[0]??0)+r.qty;
  m.qty[0]=(m.qty[0]??0)+r.qty;
 }
 return list;
}
W.skosVerifiedStockTest={variant,collect,projectOwnCards};
W.projectOwnStockCards=projectOwnCards;
if(typeof document==="undefined")return;
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const qty=x=>x==null?"—":new Intl.NumberFormat("ru-RU").format(x);
const mskToday=()=>new Date(Date.now()+3*3600000).toISOString().slice(0,10);
const stamp=x=>x?new Date(x).toLocaleString("ru-RU",{timeZone:"Europe/Moscow",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}):"—";
let cache;
function load(store,day,force=false){
 if(force||cache?.store!==store||cache?.day!==day){const from=new Date(Date.parse(day+"T00:00:00Z")-7*86400000).toISOString().slice(0,10);
  const promise=store.listDetails(from,day);cache={store,day,promise};promise.catch(()=>{if(cache?.promise===promise)cache=undefined;});}
 return cache.promise;
}
function exportCsv(rows,mode){const data=[["Источник","Магазин","Модель","Цвет","Размер","Артикул","SKU","Склад","Количество","Дата среза"],...rows.map(r=>[r.market,r.shopName,r.model,r.color,r.size,r.article,r.sku,r.location,r.qty,stamp(r.asOf)])];const quote=v=>'"'+String(v??"").replace(/"/g,'""')+'"';const blob=new Blob(["\uFEFF"+data.map(r=>r.map(quote).join(";")).join("\r\n")],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="SKOS-"+mode+"-"+mskToday()+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
W.mountVerifiedStock=(root,mode,onResult)=>{
 if(!root||root.querySelector("[data-verified-stock]"))return;
 const panel=document.createElement("section");panel.className="card fs-visual";panel.dataset.verifiedStock=mode;panel.style.marginBottom="18px";
 const t=mode==="own"?"Наш склад РФ · единый остаток":"Склады маркетплейсов · проверенные остатки";
 panel.innerHTML='<div class="card-header"><div><div class="fs-eyebrow">SKOS FINANCE / ОСТАТКИ</div><h2>'+t+'</h2><p class="section-hint">'+(mode==="own"?"Единый синхронизируемый остаток FBS: Ozon прежде всего, WB и Яндекс только для отсутствующих вариантов. Не суммируем кабинеты. Это доступное количество из учётной программы, переданное площадкам. Резерв не прибавляем. Физическая инвентаризация отдельно.":"Доступные остатки Ozon FBO и Wildberries на складах МП. Отчёт Яндекса содержит только FBS; FBY не подтверждён. Резервы, доставка и возвраты не прибавляются.")+'</p></div><button class="btn" data-recheck>Проверить данные</button></div><div data-stock-content><p class="section-hint">Загружаем проверенные срезы…</p></div>';
 root.prepend(panel);
 const content=panel.querySelector("[data-stock-content]");
 async function refresh(force=false){
  const store=W.skosDotReportStore;if(!store?.listDetails){content.textContent="Нет доступа к отчётам DOT. Войдите в SKOS Finance.";return;}
  content.textContent="Загружаем проверенные срезы…";
  try{
   const details=await load(store,mskToday(),force);if(!panel.isConnected||store!==W.skosDotReportStore)return;
   let aliases;try{aliases=W.directoryArticleLinks?.(mskToday().slice(0,7));}catch{}
   const result=collect(details,mode,aliases);
   const rows=result.rows;
   if(mode==='own'&&typeof onResult==='function')onResult(result);
   const coverage=[...result.byShop].sort((a,b)=>preference.indexOf(a[0])-preference.indexOf(b[0]));
   const total=rows.length?rows.reduce((p,r)=>p+r.qty,0):null;
   const dates=coverage.map(([,v])=>stamp(v.s.asOf));
   const hints=mode==="own"?"Повторяющиеся позиции не складываются; различия между кабинетами не меняют основной источник.":"Сумма только по полученным складским данным, по каждому кабинету отдельно.";
   content.innerHTML='<div class="finished-totals fs-warehouse-totals"><div class="fs-warehouse-card"><span class="fs-warehouse-label">'+(mode==="own"?"📦 Доступно на нашем складе РФ":"🏬 Доступно на МП")+'</span><strong>'+qty(total)+' <small>шт.</small></strong><small>'+esc(hints)+'</small></div><div class="fs-warehouse-card"><span class="fs-warehouse-label">🗂 Варианты / позиции</span><strong>'+qty(new Set(rows.map(r=>r.key)).size)+'</strong><small>Модель · цвет · размер</small></div><div class="fs-warehouse-card"><span class="fs-warehouse-label">🔎 Источники</span><strong>'+coverage.length+'/9</strong><small>Последние доступные срезы · МСК</small></div></div>'+
    '<p class="section-hint">'+(mode==="own"?"Ozon M-SKOS → Ozon O-SKOS → Wildberries → Яндекс. KEMOFF Ozon и WB без активного FBS не используются как источник общего склада.":"По Яндексу FBY не предоставлен — не считаем это нулём.")+'</p>'+
    '<details class="finished-panel"><summary>По площадкам и кабинетам · дата среза</summary><div class="market-table-scroll"><table><thead><tr><th>Площадка</th><th>Магазин</th><th>Данные на (МСК)</th><th>Остаток, шт.</th></tr></thead><tbody>'+Object.entries(ids).map(([id,[market,shop]])=>{const x=result.byShop.get(id);return '<tr><td>'+esc(market)+'</td><td>'+esc(shop)+'</td><td>'+esc(stamp(x?.s?.asOf))+'</td><td>'+qty(x?.reported)+'</td></tr>';}).join("")+'</tbody></table></div></details>'+
    (mode==="own"&&result.unresolved.length?'<p class="section-hint">Нужна сверка артикулов: '+qty(result.unresolved.length)+' дополнительных позиций не включены в общий итог без точного совпадения модели и варианта.</p>':"")+
    (mode==="own"&&result.conflicts.length?'<p class="section-hint">Различающиеся повторные записи: '+qty(result.conflicts.length)+'; сохранён приоритет основного источника.</p>':"")+
    (mode==='own'?'<details class="finished-panel"><summary>Подробная выгрузка по артикулам, цветам и размерам</summary>':'')+'<div class="form-grid" style="margin:12px 0"><label>Модель<select class="select" data-model><option value="">Все модели</option></select></label><label>Цвет<select class="select" data-color><option value="">Все цвета</option></select></label><label>Размер<select class="select" data-size><option value="">Все размеры</option></select></label><label>Площадка<select class="select" data-market><option value="">Все площадки</option><option>Ozon</option><option>Wildberries</option><option>Яндекс Маркет</option></select></label><label>Магазин<select class="select" data-shop><option value="">Все магазины</option><option>M-SKOS</option><option>O-SKOS</option><option>KEMOFF</option></select></label><label>Поиск<input class="input" data-find placeholder="Артикул или название"></label><button class="btn" data-export>Скачать CSV</button></div><p data-matches class="section-hint"></p><div data-pagination></div><div class="market-table-scroll"><table><thead><tr><th>Модель / артикул</th><th>Цвет</th><th>Размер</th><th>Источник</th><th>Количество, шт.</th></tr></thead><tbody data-stock-rows></tbody></table></div>'+(mode==='own'?'</details>':'');
   const get=x=>content.querySelector("[data-"+x+"]"), options=(key,values)=>{const node=get(key);for(const value of values)if(value)node.add(new Option(value,value));};
   const uniq=(key)=>[...new Set(rows.map(r=>r[key]))].sort((a,b)=>a.localeCompare(b,"ru",{numeric:true}));
   options("model",uniq("model"));options("color",uniq("color"));options("size",uniq("size"));
   let filtered=[],page=0,pageSize=40;
   const select=()=>{filtered=rows.filter(r=>["model","color","size","market"].every(k=>!get(k).value||r[k]===get(k).value)&&(!get("shop").value||r.shopName===get("shop").value)&&norm([r.model,r.article,r.color,r.size,r.title,r.sku].join(" ")).includes(norm(get("find").value))).sort((a,b)=>a.model.localeCompare(b.model,"ru",{numeric:true})||a.color.localeCompare(b.color,"ru")||a.size.localeCompare(b.size,"ru",{numeric:true})||b.qty-a.qty);page=0;draw();};
   function draw(){get("matches").textContent=qty(filtered.length)+" строк · "+qty(filtered.reduce((p,r)=>p+r.qty,0))+" шт.";const pages=Math.max(1,Math.ceil(filtered.length/pageSize));get("pagination").innerHTML='<div class="row-actions"><button class="btn" data-prev '+(page===0?"disabled":"")+'>← Назад</button><span>'+ (page+1) +' / '+pages+'</span><button class="btn" data-next '+(page+1>=pages?"disabled":"")+'>Далее →</button></div>';get("pagination").querySelector("[data-prev]").onclick=()=>{if(page>0){page--;draw();}};get("pagination").querySelector("[data-next]").onclick=()=>{if(page+1<pages){page++;draw();}};get("stock-rows").innerHTML=filtered.slice(page*pageSize,(page+1)*pageSize).map(r=>'<tr><td><strong>'+esc(r.model)+'</strong><br><small>'+esc(r.article)+(r.corrected?" · размер уточнён по WB":"")+(r.sku!=="0"?" · "+esc(r.sku):"")+'</small></td><td>'+esc(r.color||"—")+'</td><td>'+esc(r.size||"—")+'</td><td>'+esc(r.market+" · "+r.shopName)+'<br><small>'+esc(r.location||stamp(r.asOf))+'</small></td><td class="num"><strong>'+qty(r.qty)+'</strong></td></tr>').join("")||'<tr><td colspan="5">Нет строк по фильтру</td></tr>';}
   for(const k of ["model","color","size","market","shop","find"])get(k).addEventListener(k==="find"?"input":"change",select);
   get("export").onclick=()=>exportCsv(filtered,mode);
   select();
  }catch(e){if(panel.isConnected)content.textContent="Не удалось загрузить остатки. Нажмите «Проверить данные».";}
 }
 panel.querySelector("[data-recheck]").onclick=()=>refresh(true);
 refresh();
};
})();