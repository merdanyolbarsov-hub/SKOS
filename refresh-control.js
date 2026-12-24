(() => {
'use strict';
const PREFIX='SKOS-REFRESH-1:';
const STEP=5*60*1000, MAX_WAIT=6*60*60*1000;
const markets=['ozon','wb','ym','payouts'];
const titles={ozon:'Ozon',wb:'Wildberries',ym:'Яндекс Маркет',payouts:'Выплаты'};
const states=['running','success','partial','failed'];
const validId=id=>typeof id==='string'&&/^\d{13}$/.test(id)&&[0,1].includes(Number(id)%STEP);
const bucket=(now,manual=true)=>String(Math.floor(now/STEP)*STEP+(manual?1:0));
const mskDate=ms=>new Date(ms+3*3600000);
const marker=(id,part,state)=>PREFIX+id+':'+part+':'+state;
const decode=body=>{
  if(typeof body!=='string'||!body.startsWith(PREFIX))return null;
  const [id,part,state,...rest]=body.slice(PREFIX.length).split(':');
  if(rest.length||!validId(id))return null;
  if(part==='request'&&['manual','scheduled'].includes(state))return {id,part,state};
  if(markets.includes(part)&&states.includes(state))return {id,part,state};
  return null;
};
const terminal=s=>['success','partial','failed'].includes(s);
function summarize(rows,now=Date.now()) {
  const jobs=new Map();
  for(const row of rows){
    const d=decode(row.body);if(!d||!Number.isFinite(row.time))continue;
    if(!jobs.has(d.id))jobs.set(d.id,{id:d.id,parts:{}});
    const job=jobs.get(d.id);
    if(d.part==='request'){job.request=row.time;job.mode=d.state;continue;}
    const old=job.parts[d.part];
    // A late duplicate 'running' event must never mask a terminal result.
    if(!old||(!terminal(old.state)||terminal(d.state))&&row.time>old.time)
      job.parts[d.part]={state:d.state,time:row.time};
  }
  const list=[...jobs.values()].filter(j=>Number.isFinite(j.request)).sort((a,b)=>b.request-a.request);
  for(const j of list){
    const results=markets.map(m=>j.parts[m]?.state);
    j.complete=results.every(x=>x==='success');
    j.finished=results.every(terminal);
    j.expired=!j.finished&&now-j.request>MAX_WAIT;
    j.status=j.complete?'complete':j.finished?'partial':j.expired?'expired':results.some(Boolean)?'running':'queued';
    if(j.complete)j.completedAt=Math.max(...markets.map(m=>j.parts[m].time));
  }
  return {latest:list[0]||null,pending:list.find(j=>j.mode==='manual'&&!j.finished&&!j.expired)||null,
    lastSuccess:list.filter(j=>j.complete).sort((a,b)=>b.completedAt-a.completedAt)[0]||null,list};
}
window.makeSkosRefreshControl=function(sdk,db,{currentRole}){
  const ref=sdk.collection(db,'skosDotReports');
  const owner=()=>currentRole()==='owner';
  const readable=()=>['owner','viewer'].includes(currentRole());
  async function write(id,part,state) {
    if(!owner())throw Error('Обновление доступно только владельцу.');
    const body=marker(id,part,state);if(!decode(body))throw Error('Некорректный запрос.');
    // Immutable revision documents use existing owner-only rules. No key or private amount is stored.
    const dateTime=mskDate(Number(id)),date=dateTime.toISOString().slice(0,10),slot=Math.floor(dateTime.getUTCHours()/3)*3;
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body))),v=>v.toString(16).padStart(2,'0')).join('');
    const doc=sdk.doc(ref,date+'_'+String(slot).padStart(2,'0')+'_r_'+hash);
    return sdk.runTransaction(db,async tx=>{
      if(!owner())throw Error('Сеанс завершён.');
      const exists=await tx.get(doc);
      if(exists.exists()){
        if(exists.data().body!==body)throw Error('Конфликт запроса.');
        return false;
      }
      tx.set(doc,{date,slot,body,receivedAt:sdk.serverTimestamp()});return true;
    });
  }
  async function read() {
    if(!readable())throw Error('Требуется вход.');
    // Prefix range on existing single-field 'body' index. Only tiny marker docs are returned.
    const query=sdk.query(ref,sdk.where('body','>=',PREFIX),sdk.where('body','<',PREFIX.slice(0,-1)+';'),sdk.orderBy('body','desc'),sdk.limit(80));
    const result=await sdk.getDocsFromServer(query);
    if(!readable())throw Error('Сеанс завершён.');
    return summarize(result.docs.filter(d=>!d.metadata?.hasPendingWrites).map(d=>({body:d.data().body,time:d.data().receivedAt?.toMillis?.()})));
  }
  async function request(){
    const data=await read();if(data.pending)return data.pending.id;
    const id=bucket(Date.now());await write(id,'request','manual');return id;
  }
  async function progress(id,market,status) {
    const data=await read(),job=data.list.find(j=>j.id===id);
    if(!job)throw Error('Запрос не найден.');
    if(!markets.includes(market)||!states.includes(status))throw Error('Некорректный статус.');
    if(job.parts[market]?.state==='success'&&status!=='success')throw Error('Обновление уже подтверждено.');
    return write(id,market,status);
  }
  async function scheduled(now=Date.now()){
    const shifted=mskDate(now),minute=shifted.getUTCHours()*60+shifted.getUTCMinutes();
    // Single daily cycle: before 00:05 MSK the most recent scheduled run is yesterday.
    const day=mskDate(now-(minute<5?86400000:0)).toISOString().slice(0,10);
    const id=String(Date.parse(day+'T00:05:00+03:00'));
    await write(id,'request','scheduled');return id;
  }
  return {read,request,progress,scheduled,canManage:owner};
};
window.skosRefreshMarker=decode;
window.skosRefreshModel={summarize,decode,marker,bucket,titles,markets};
})();
