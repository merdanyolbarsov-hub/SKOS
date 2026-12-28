// Cost amounts are read from private directory / private period adjustments, never embedded in the site.
const norm=v=>String(v||'').trim().toUpperCase().replace(/Ё/g,'Е').replace(/[–—]/g,'-').replace(/\s+/g,' ');
const normalizeModel=v=>norm(v).replace(/^SKOS[ _-]+/,'SKOS-');
export function articleModel(v){
 const t=normalizeModel(v);
 // Two legacy articles of the classic suit, approved as the same model across colours.
 if(t==="ДВОЙКАСЕРЫЙ"||t==="ДВОЙКАЧЕРНЫЙ")return "SKOS-KDYK";
 return t.match(/^SKOS-[A-Z0-9]+(?:-[A-Z0-9]+)*(?=$|[^A-Z0-9-])/u)?.[0]||t.match(/^YR(?=$|[^A-Z0-9])|^TW01(?=$|[^A-Z0-9])|^ДВОЙКА(?=$|[^A-Z0-9])/u)?.[0]||t;
}
const aliases={'YR':'SKOS-YR','SKOS-RK':'SKOS-RK-RYK','SKOS-RYK':'SKOS-RK-RYK','TW01':'SKOS-TJ','КЛАССИКГОЛУБОЙ':'SKOS-KR','КЛАССИК ЧЕРНЫЙ':'SKOS-KR'};
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
export function parseCostOverrides(text){
 const rows=[];const keys=new Set();
 for(const line of String(text||'').split(/\r?\n/)){
  if(!line.trim())continue;
  const [month,scope,article,raw,...rest]=line.split(';').map(x=>x.trim());
  const rub=Number(raw?.replace(',','.'));
  if(rest.length||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!['model','model-from','article-size'].includes(scope)||!article||!positive(rub))throw Error('Неверная строка: '+line);
  const key=[month,scope,normalizeModel(article)].join('|');if(keys.has(key))throw Error('Дублирование: '+article);keys.add(key);
  rows.push({month,scope,article:normalizeModel(article),rub:Math.round(rub*100)/100});
 }
 return rows;
}
export const serializeOverrides=rows=>(rows||[]).map(x=>[x.month,x.scope,x.article,x.rub].join(';')).join('\n');
export function makeCostResolver(api,overrides=[]){
 const cache=new Map();
 return (x,date)=>{
  const month=date.slice(0,7),art=normalizeModel(x.art),exact=normalizeModel(x.art+(x.mp==='WB'&&x.size&&x.size!=='Не указан'?' '+x.size:'')),model=articleModel(art);
  // Explicit historical cost overrides outrank directory matches, but only in their recorded month.
  const specific=overrides.find(o=>o.month===month&&o.scope==='article-size'&&normalizeModel(o.article)===exact);
  const modelOverride=overrides.find(o=>o.month===month&&o.scope==='model'&&normalizeModel(o.article)===model);
  if(positive(specific?.rub))return {rub:specific.rub,source:'Уточнение'};
  if(positive(modelOverride?.rub))return {rub:modelOverride.rub,source:'Уточнение'};
  const ongoing=overrides.filter(o=>o.month<=month&&o.scope==='model-from'&&normalizeModel(o.article)===model).sort((a,b)=>b.month.localeCompare(a.month))[0];
  if(positive(ongoing?.rub))return {rub:ongoing.rub,source:'Уточнение'};
  if(!cache.has(month)){
   const map=new Map();
   for(const row of api.models?.(month)||[]){
    const code=normalizeModel(row.articleCode||row.art);
    if(!code)continue;
    const key=api.canonical?.(row.art)||row.art;
    // Ambiguous directory codes are not guessed.
    if(map.has(code)&&map.get(code)!==key)map.set(code,null);else if(!map.has(code))map.set(code,key);
   }cache.set(month,map);
  }
  const map=cache.get(month);
  let key=map.get(model)||map.get(art);
  // Exact old WB variant matched to SKOS-FK by the same barcode in Ozon catalog.
  if(!key&&x.mp==='WB'&&String(x.code)==='44629781'&&art==='FK СЕРЫЙ'&&norm(x.size)==='L')key=map.get('SKOS-FK');
  if(!key){
   const alias=aliases[model]||aliases[art];
   // Old classic variants matched by barcode only for two exact documented variants.
   if(alias==='SKOS-KR'&&!['КЛАССИК ЧЕРНЫЙ 3XL','КЛАССИКГОЛУБОЙ S'].includes(exact))return null;
   key=alias?map.get(alias):null;
  }
  if(!key)return null;
  const rub=api.cost?.(key,month,x.org||x.id);
  return positive(rub)?{rub,source:'Справочник'}:null;
 };
}
export function attachCost(x,qty,date,resolve){
 if(qty<=0)return;
 x.costUnits+=qty;
 const c=resolve?.(x,date);
 if(!positive(c?.rub)){x.unknownCostUnits+=qty;return;}
 x.knownCostUnits+=qty;x.cogs+=Math.round(c.rub*100)*qty;
 x.costSources.add(c.source);
}
