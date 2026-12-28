import {articleModel} from './unit-costs.mjs?v=20261228-suitcost';
const monthOK=m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const norm=v=>String(v||'').trim().toUpperCase().replace(/Ё/g,'Е').replace(/[–—]/g,'-').replace(/\s+/g,' ').replace(/^SKOS[ _-]+/,'SKOS-');
const valid=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1000000;
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);
const aliases={'YR':'SKOS-YR','SKOS-RK':'SKOS-RK-RYK','SKOS-RYK':'SKOS-RK-RYK','TW01':'SKOS-TJ','КЛАССИКГОЛУБОЙ':'SKOS-KR','КЛАССИК ЧЕРНЫЙ':'SKOS-KR'};
export function parseReserve(raw){
 const t=String(raw??'').trim().replace(',','.');if(!t)return null;
 if(!/^\d+(?:\.\d{1,2})?$/.test(t)||!valid(Number(t)))throw Error('Укажите сумму USD от 0 до 1 000 000, до двух знаков после запятой');
 return Number(t);
}
export function reserveStore(api){
 const modelList=m=>(api.models?.(m)||[]).map(x=>({key:String(api.canonical?.(x.art)||x.art),label:String(x.articleCode||x.art)})).filter(x=>x.key&&x.key!=='undefined'&&x.key!=='__proto__'&&x.key!=='constructor'&&x.key!=='prototype');
 const cache=new Map();
 function resolve(x,m){
  if(!cache.has(m)){const map=new Map();for(const a of modelList(m)){const c=norm(a.label);if(map.has(c)&&map.get(c)!==a.key)map.set(c,null);else if(!map.has(c))map.set(c,a.key);}cache.set(m,map);}
  const map=cache.get(m),art=norm(x.art),model=articleModel(art),exact=norm(x.art+(x.mp==='WB'&&x.size&&x.size!=='Не указан'?' '+x.size:''));
  let key=map.get(model)||map.get(art);
  if(!key&&x.mp==='WB'&&String(x.code)==='44629781'&&art==='FK СЕРЫЙ'&&norm(x.size)==='L')key=map.get('SKOS-FK');
  if(!key){const alias=aliases[model]||aliases[art];if(alias==='SKOS-KR'&&!['КЛАССИК ЧЕРНЫЙ 3XL','КЛАССИКГОЛУБОЙ S'].includes(exact))return null;key=alias?map.get(alias):null;}
  return key||null;
 }
 return {models:m=>[...new Map(modelList(m).map(x=>[x.key,x])).values()].sort((a,b)=>a.label.localeCompare(b.label,'ru')),resolve,
  get:(m,k)=>{const rows=api.read()?.[m];return own(rows,k)&&valid(rows[k])?rows[k]:null;},
  rate:m=>{const r=api.rate?.(m);return typeof r==='number'&&Number.isFinite(r)&&r>0?r:null;},
  canChange:m=>monthOK(m)&&api.canChange?.(m)===true,
  set(m,k,raw){if(!monthOK(m)||api.canChange?.(m)!==true)throw Error('Месяц закрыт или нет доступа на редактирование');
   if(!modelList(m).some(x=>x.key===k))throw Error('Модель не найдена в справочнике');
   const v=parseReserve(raw),all={...(api.read()||{})},rows={...(all[m]||{})};if(v===null)delete rows[k];else rows[k]=v;
   if(Object.keys(rows).length)all[m]=rows;else delete all[m];api.write(all);return v;
  }};
}
export function calculateReserve(children,contribution,api){
 if(!api)return {total:null,adjusted:null,reason:'Резерв не настроен',groups:[]};
 const groups=new Map();let unresolved=false;
 for(const x of children||[])for(const r of x.sourceRows||[]){
  if(!['sale','return'].includes(r[1])||!r[5])continue;
  const month=String(r[0]).slice(0,7),key=api.resolve({...x,code:r[2],art:r[3],size:r[8]},month);
  if(!monthOK(month)||!key||!Number.isSafeInteger(r[5])||r[5]<0){unresolved=true;continue;}
  const id=JSON.stringify([month,key]);if(!groups.has(id))groups.set(id,{month,key,net:0});groups.get(id).net+=r[5]*(r[1]==='sale'?1:-1);
 }
 const rows=[...groups.values()].map(g=>{const usd=api.get(g.month,g.key),rate=api.rate(g.month);const per=usd===0?0:usd===null||rate===null?null:Math.round(usd*rate*100);return {...g,usd,rate,per,total:per===null?null:per*g.net};});
 const known=!unresolved&&rows.length>0&&rows.every(g=>Number.isSafeInteger(g.total));const total=known?rows.reduce((s,g)=>s+g.total,0):null;
 return {total,adjusted:total!==null&&Number.isFinite(contribution)?contribution-total:null,groups:rows,reason:unresolved?'Не сопоставлена модель финансовой операции':!rows.length?'Нет продаж или возвратов в финотчёте':!known?'Не задан резерв или курс месяца':!Number.isFinite(contribution)?'Нет подтверждённой себестоимости / вклада':''};
}
