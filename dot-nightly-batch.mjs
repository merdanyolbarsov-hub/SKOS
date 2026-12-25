export const NIGHTLY_TYPE='skos-nightly-batch-v1';
export const NIGHTLY_LIMIT=50*1024*1024;
const fail=message=>{throw new Error(message);};
export function normalizeNightly(input,{normalizeDetails,normalizeHistory,today}){
  if(!input || Object.getPrototypeOf(input)!==Object.prototype || input.type!==NIGHTLY_TYPE ||
      input.version!==1 || !Object.keys(input).every(k=>['type','version','detailBatches','history'].includes(k)) ||
      !Array.isArray(input.detailBatches) || input.detailBatches.length>8 ||
      (!input.detailBatches.length && !input.history)) fail('Некорректный общий пакет отчётов.');
  const seen=new Set();
  const detailBatches=input.detailBatches.map(batch=>{
    const normalized=normalizeDetails(batch);
    if(!normalized?.snapshots?.length)fail('Пустая детализация в общем пакете.');
    for(const s of normalized.snapshots){
      const key=s.shop+'|'+s.kind;
      if(seen.has(key))fail('Дублирующийся кабинет/вид отчёта в общем пакете: '+key);
      seen.add(key);
    }
    return normalized;
  });
  const history=input.history==null?null:normalizeHistory(input.history,today);
  return {detailBatches,history};
}
export async function submitNightly({session,payload,today,correct,onProgress=()=>{},active=()=>true}){
  let batches=0,parts=0,dates=0,failedDates=0;
  const count=payload.detailBatches.length, totalDates=payload.history?.reports.length||0;
  const assertActive=()=>{if(!active())fail('Сеанс отчёта изменился.');};
  try{
    for(const batch of payload.detailBatches){
      assertActive();
      const result=await session.submitDetails({payload:batch,onProgress:({completed,total})=>onProgress({
        phase:'details',batch:batches+1,batches:count,completed,total,parts,dates,totalDates
      })});
      if(!result || result.saved+result.duplicate!==result.total)fail('Не все части подтверждены.');
      batches++;parts+=result.total;
    }
    if(payload.history){
      assertActive();
      const receipts=await session.submitHistory({payload:payload.history,today,correct,
        onProgress:({completed,total})=>onProgress({phase:'history',batch:batches,batches:count,completed,total,parts,dates,totalDates})});
      const verified=new Set(receipts.filter(r=>r.status==='saved'||r.status==='duplicate').map(r=>r.date));
      dates=payload.history.reports.filter(r=>verified.has(r.date)).length;
      failedDates=totalDates-dates;
    }
    assertActive();
    return {batches,parts,dates,failedDates,totalDates,complete:batches===count && !failedDates};
  }catch(error){
    return {batches,parts,dates,failedDates,totalDates,complete:false,error:error?.message||'Ошибка отправки общего пакета.'};
  }
}
