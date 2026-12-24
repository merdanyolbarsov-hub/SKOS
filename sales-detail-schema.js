(()=>{'use strict';
const ledgerStages=['sale','return','commission','acquiring','logistics','reverse','advertising','storage','penalty','other','adjustment','coverage'];
const isLedger=k=>['ozLedger','wbLedger','ymLedger'].includes(k);
const kindStages={
 wbBuyer:['orderedBuyer'],ymBuyer:['orderedBuyer'],ymCashAccrual:['settled','pending'],
 ozLedger:ledgerStages,wbLedger:ledgerStages,ymLedger:ledgerStages,
 ozSchemeOrders:['orderCount','assembly','dispatch','transit','pickup','delivered','cancelled','other','buyout','refund'],
 wbSchemeOrders:['active','pickup','purchased','refused','returned'],
 ozPayout:['planned','sent','processing','available'],
 wbPayout:['planned','sent','processing','available'],
 ymPayout:['planned','sent','processing','available'],
 ymOrders:['assembly','transit','pickup','purchased','cancelled','refusedReceived','refusedTransit','refusedPickup','refusedAccepted','returnedReceived','returnedPickup','returnedAccepted','returnedTransit'],
 ymFinance:["saleCash","salePoints","refundCash","refundPoints","compensation","commissionCash","commissionPoints","logisticsCash","logisticsPoints","reverseCash","reversePoints","adCash","adPoints","paymentFees","otherCash","otherPoints","payoutSent","cashWithheld","cashRebate","pointsWithheld","pointsRebate"],
 ymDaily:['orderCount','cohortServices','cohortLogistics','cohortPromotion','cohortPlacement'],
 ymStock:['ownAvailable','ownReserved'],
 ozCatalogStock:['fbsAvailable','fbsReserved','realFbsAvailable','fboAvailable','fboReserved'],
 wbOrders:['active','pickup','purchased','refused','returned'],
 wbReturns:['returnTransit','returnPickup','returnReceived','returnExpired'],
 wbDaily:['orderCount','ordered','sold','sale','loyaltyComp','transferGoods','logistics','storage','processing','other','penalty','feeAdjustment','loyaltyFee','loyaltyPoints','payoutTiming','payout','advertising'],
 wbStock:['stock','itemOrder','itemBuyout'],
 finance:['realization','partners','recalc','commission','acquiring','outbound','reverse','advertising','otherFee'],
 orders:['assembly','dispatch','transit','pickup','delivered','cancelled','other','buyout','refund'],
 warehouse:['reportedTotal','available','preparing','markingRemoval','markingDocs','expiring','defectSupply','defectStock','excess','checking','supplyDraft','supplyTransit','buyerTransit','customerReturnTransit','transfer','removalPrepare','removalReady','returnSeller'],
 returns:['retWarehouse','retToWarehouse','retAwait','retReceived','retToSeller','retPickup','retSearch','retWrittenOff','retDisposalWait','retDisposed','retOther']
};
const shops=new Set(['3382282','189791','721932']);
const ymShops=new Set(['82853934','70864889','191896135']);
const wbShops=new Set(['250037737','208229','1138201']);
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&new Date(d+'T00:00:00Z').toJSON()?.slice(0,10)===d;
const timestamp=t=>typeof t==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(t)&&Number.isFinite(Date.parse(t));
const isObject=x=>!!x&&Object.getPrototypeOf(x)===Object.prototype;
const keys=(x,allowed)=>isObject(x)&&Object.keys(x).length===allowed.length&&allowed.every(k=>Object.hasOwn(x,k));
const bounded=(x,n)=>typeof x==='string'&&x.length<=n&&!/[\u0000-\u0009\u000b-\u001f]/u.test(x);
const fail=()=>{throw Object.assign(new Error('Недопустимый формат детализации продаж.'),{status:400,code:'sales-detail'});};
const integer=x=>Number.isSafeInteger(x)&&x>=0;
function normalizeRows(input,kind){
 if(!Array.isArray(input)||input.length>50000)fail();
 return input.map(r=>{
  if(!Array.isArray(r)||r.length!==9||!validDate(r[0])||!kindStages[kind]?.includes(r[1])||!/^\d{1,20}$/.test(r[2])||!bounded(r[3],100)||!bounded(r[4],120)||!((isLedger(kind)||kind==='wbStock'&&r[1]==='itemBuyout'||kind==='wbDaily'&&r[1]==='sold')?Number.isSafeInteger(r[5]):integer(r[5]))||(isLedger(kind)?!Number.isSafeInteger(r[6]):kind==='wbBuyer'||kind==='ymBuyer'||kind==='ymCashAccrual'||kind==='wbDaily'||kind==='wbStock'||kind==='ymDaily'||kind==='ymStock'||kind==='ozCatalogStock'||kind==='ymFinance'?(r[6]!==null&&!Number.isSafeInteger(r[6])):kind==='finance'?(r[5]!==0||!Number.isSafeInteger(r[6])):(r[5]===0||(r[6]!==null&&!integer(r[6]))))||!bounded(r[7],100)||!bounded(r[8],180))fail();
  if(isLedger(kind)&&(!validDate(r[7])||r[7]>r[0]||(!['sale','return'].includes(r[1])&&r[5]!==0)||(r[1]==='coverage'&&(kind!=='wbLedger'||r[6]!==0||r[3]!==''))))fail();
  if((kind==='ozSchemeOrders'||kind==='wbSchemeOrders')&&!(['FBS','FBO','UNKNOWN'].includes(r[7])))fail();
  return r.slice();
 });
}
const fields=['shop','kind','asOf','from','through','rows'];
function normalizeSnapshot(s,part=false){
 if(!keys(s,part?[...fields,'type','version','snapshot','part','parts']:fields)||!(s.kind?.startsWith('ym')?ymShops:s.kind?.startsWith('wb')?wbShops:shops).has(s.shop)||!Object.hasOwn(kindStages,s.kind)||!timestamp(s.asOf)||!validDate(s.from)||!validDate(s.through)||s.from>s.through)fail();
 const rows=normalizeRows(s.rows,s.kind);
 if((isLedger(s.kind)||['wbBuyer','ymBuyer','ymCashAccrual','orders','finance','wbOrders','wbDaily','ymOrders','ymDaily','ymFinance','ozSchemeOrders','wbSchemeOrders'].includes(s.kind))&&rows.some(r=>r[0]<s.from||r[0]>s.through||(isLedger(s.kind)&&r[7]<s.from)))fail();
 return {shop:s.shop,kind:s.kind,asOf:s.asOf,from:s.from,through:s.through,rows};
}
function normalizeBatch(input){
 if(!keys(input,['type','version','snapshots'])||input.type!=='skos-sales-detail-batch'||input.version!==1||!Array.isArray(input.snapshots)||!input.snapshots.length||input.snapshots.length>18)fail();
 const snapshots=input.snapshots.map(s=>normalizeSnapshot(s));const ids=new Set(snapshots.map(s=>[s.shop,s.kind,s.asOf].join('|')));
 if(ids.size!==snapshots.length)fail();return {type:input.type,version:1,snapshots};
}
const stringFields=new Set([0,1,2,3,4,7,8]);
function encodePart(s,snapshot,part,parts,rows){
 const dict=[],keys=new Map();
 const number=v=>{if(!keys.has(v)){keys.set(v,dict.length);dict.push(v);}return keys.get(v);};
 const packed=rows.map(r=>r.map((x,i)=>stringFields.has(i)?number(x):x));
 return JSON.stringify({type:'skos-sales-detail-v1',version:1,shop:s.shop,kind:s.kind,asOf:s.asOf,from:s.from,through:s.through,snapshot,part,parts,dict,rows:packed});
}
function decodePart(body){
 if(typeof body!=='string'||!body.startsWith('{"type":"skos-sales-detail-v1"'))return null;
 try{
  const p=JSON.parse(body);
  if(p.type!=='skos-sales-detail-v1'||p.version!==1||!/^[a-f0-9]{64}$/.test(p.snapshot)||!integer(p.part)||!integer(p.parts)||p.parts<1||p.parts>500||p.part>=p.parts)fail();
  if(Object.hasOwn(p,'dict')){
    if(!Array.isArray(p.dict)||p.dict.length>15000||p.dict.some(x=>typeof x!=='string'||x.length>180))fail();
    p.rows=p.rows.map(r=>r.map((x,i)=>{if(!stringFields.has(i))return x;if(!integer(x)||x>=p.dict.length)fail();return p.dict[x];}));
    delete p.dict;
  }
  normalizeSnapshot(p,true);return p;
 }catch{return null;}
}
const hash=async s=>Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
async function split(input){
 const batch=normalizeBatch(input),bodies=[];
 for(const s of batch.snapshots){
  const id=await hash(JSON.stringify(s));const parts=[];
  const append=group=>{
    if(new TextEncoder().encode(encodePart(s,id,499,500,group)).length<=22000){parts.push(group);return;}
    if(group.length<2)fail();const mid=Math.floor(group.length/2);append(group.slice(0,mid));append(group.slice(mid));
  };
  for(let i=0;i<s.rows.length;i+=300)append(s.rows.slice(i,i+300));
  if(!parts.length)append([]);if(parts.length>500)fail();
  for(let i=0;i<parts.length;i++){
   const body=encodePart(s,id,i,parts.length,parts[i]);
   if(new TextEncoder().encode(body).length>23500)fail();
   bodies.push({body,asOf:s.asOf,hash:await hash(body)});
  }
 }
 return bodies;
}
function assemble(parts){
 const grouped=new Map();
 for(const p of parts.filter(Boolean)){
  const key=p.snapshot;let group=grouped.get(key);
  if(!group){group={...p,chunks:new Map()};grouped.set(key,group);}
  if(group.shop!==p.shop||group.kind!==p.kind||group.asOf!==p.asOf||group.from!==p.from||group.through!==p.through||group.parts!==p.parts){group.invalid=true;continue;}
  const old=group.chunks.get(p.part);if(old&&JSON.stringify(old)!==JSON.stringify(p.rows)){group.invalid=true;continue;}
  group.chunks.set(p.part,p.rows);
 }
 const best=new Map(),pending=new Map();
 for(const g of grouped.values()){
  const k=g.shop+'|'+g.kind;
  if(g.invalid||g.chunks.size!==g.parts){if(!pending.has(k)||pending.get(k)<g.asOf)pending.set(k,g.asOf);continue;}
  const row={shop:g.shop,kind:g.kind,asOf:g.asOf,from:g.from,through:g.through,rows:Array.from({length:g.parts},(_,i)=>g.chunks.get(i)).flat()};
  if(!best.has(k)||best.get(k).asOf<row.asOf)best.set(k,row);
 }
 return [...best.values()].map(s=>({...s,...(pending.get(s.shop+'|'+s.kind)>s.asOf?{stale:true}:{})}));
}
const schema={normalizeBatch,decodePart,split,assemble,kindStages};
globalThis.skosSalesDetailSchema=schema;if(typeof module==='object'&&module.exports)module.exports=schema;
})();


