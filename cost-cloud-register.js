(() => {
  'use strict';
  const W=window;
  const own=(o,k)=>Object.hasOwn(o||{},k);
  const obj=x=>x&&typeof x==='object'&&!Array.isArray(x)?x:{};
  const list=(d,a)=>Array.isArray(d?.erp?.modelRubCostsV2?.[a])?d.erp.modelRubCostsV2[a]:[];
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const clone=x=>JSON.parse(JSON.stringify(x));
  const validMonth=m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m||'');
  const scalar=r=>r?.confirmed===true&&r.manual?.currency==='RUB'&&typeof r.manual.amount==='number'&&Number.isFinite(r.manual.amount)&&r.manual.amount>0&&r.manual.amount<=1e8&&Object.keys(obj(r.items)).length===0;
  const clear=r=>r?.confirmed===false&&r.manual===null&&Object.keys(obj(r.items)).length===0;
  const key=r=>r.from+'|'+Boolean(r.monthOnly);
  function effective(rows,month){
    return rows.find(r=>r.from===month&&r.monthOnly)||rows.filter(r=>!r.monthOnly&&r.from<=month).sort((a,b)=>b.from.localeCompare(a.from))[0];
  }
  function assertWritable(data,article,r,allowed){
    if(!(allowed.has(article)||/\|org:(3382282|189791|721932)$/.test(article)&&allowed.has(article.replace(/\|org:\d+$/,'')))||!validMonth(r.from)||typeof r.monthOnly!=='boolean'||(!scalar(r)&&!clear(r)))throw Error('Некорректная цена: '+article);
    if(Object.entries(data.locked||{}).some(([m,locked])=>locked&&(m===r.from||(!r.monthOnly&&m>=r.from))))throw Error('Закрытый учётный период: '+article+' · '+r.from);
  }
  function plan(latest,base,local,allowed){
    const next=clone(latest), changes=[];
    const e=next.erp||=( {});
    const all=Object.keys(obj(local?.erp?.modelRubCostsV2));
    for(const a of all){
      const before=list(base,a), mine=list(local,a), online=list(latest,a);
      if(equal(mine,before)||equal(mine,online))continue;
      if(!equal(online,before))throw Error('Цена '+a+' уже изменена в другом устройстве. Сверьте актуальное значение.');
      const old=new Map(before.map(r=>[key(r),r]));
      for(const r of mine)if(!equal(old.get(key(r)),r))assertWritable(latest,a,r,allowed);
      // A forward write may remove an exact-month override; it must itself be valid.
      for(const r of before)if(!mine.some(v=>key(v)===key(r))&&!mine.some(v=>v.from===r.from&&!v.monthOnly&&validMonth(v.from)))throw Error('Небезопасное удаление истории: '+a);
      (e.modelRubCostsV2||={})[a]=clone(mine);
      changes.push(a);
    }
    const baseRates=obj(base?.erp?.costRatesV2), localRates=obj(local?.erp?.costRatesV2), remoteRates=obj(latest?.erp?.costRatesV2);
    let rates=0;
    for(const [m,v] of Object.entries(localRates)){
      if(v===baseRates[m]||v===remoteRates[m])continue;
      if(remoteRates[m]!==baseRates[m])throw Error('Курс '+m+' уже изменён на другом устройстве.');
      if(!validMonth(m)||latest.locked?.[m]||typeof v!=='number'||!Number.isFinite(v)||v<=0||v>1e6)throw Error('Неверный курс '+m);
      (e.costRatesV2||={})[m]=v;rates++;
    }
    // Preserve audit rows only for changed models and never duplicate already published rows.
    if(changes.length){
      const audit=Array.isArray(latest.erp?.modelCostAuditV2)?latest.erp.modelCostAuditV2:[];
      const known=new Set(audit.map(x=>JSON.stringify(x)));
      e.modelCostAuditV2=[...audit,...(local.erp?.modelCostAuditV2||[]).filter(x=>changes.includes(x.article)&&!known.has(JSON.stringify(x)))];
      const localOverrides=local.erp?.unitCostOverridesV2;
      if(Array.isArray(localOverrides)){
        const removed=(base.erp?.unitCostOverridesV2||[]).filter(x=>!localOverrides.some(y=>equal(x,y))&&['model','model-from'].includes(x.scope));
        const norm=x=>String(x||'').toUpperCase().replace(/[^A-ZА-ЯЁ0-9]/g,'');
        e.unitCostOverridesV2=(latest.erp?.unitCostOverridesV2||[]).filter(x=>!removed.some(y=>equal(x,y)&&changes.some(a=>norm(a)===norm(y.article))));
      }
    }
    let taxRates=0;
    const baseTax=obj(base?.erp?.managementTaxRatesV1),localTax=obj(local?.erp?.managementTaxRatesV1),remoteTax=obj(latest?.erp?.managementTaxRatesV1);
    for(const [k,v] of Object.entries(localTax)){
      if(equal(v,baseTax[k])||equal(v,remoteTax[k]))continue;
      if(!equal(remoteTax[k],baseTax[k]))throw Error('Налоговые ставки уже изменены на другом устройстве: '+k);
      const [m,org,...rest]=k.split('|');
      const validRate=n=>n===null||typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=100;
      if(rest.length||!validMonth(m)||!['3382282','189791','721932'].includes(org)||latest.locked?.[m]||!v||!validRate(v.profit)||!validRate(v.turnover))throw Error('Некорректные налоговые ставки: '+k);
      (e.managementTaxRatesV1||={})[k]=clone(v);taxRates++;
    }
    let groupExpenses=0;
    const baseGroup=obj(base?.erp?.groupExpenseTotalsV1),localGroup=obj(local?.erp?.groupExpenseTotalsV1),remoteGroup=obj(latest?.erp?.groupExpenseTotalsV1);
    for(const [m,v] of Object.entries(localGroup)){
      if(v===baseGroup[m]||v===remoteGroup[m])continue;
      if(remoteGroup[m]!==baseGroup[m])throw Error('Общие расходы уже изменены на другом устройстве: '+m);
      if(!validMonth(m)||latest.locked?.[m]||typeof v!=='number'||!Number.isFinite(v)||v<0||v>1e12||Math.abs(v*100-Math.round(v*100))>=.001)throw Error('Некорректная сумма общих расходов: '+m);
      (e.groupExpenseTotalsV1||={})[m]=v;groupExpenses++;
    }
    return {data:next,changes,rates,taxRates,groupExpenses};
  }
  function recover(latest,source,month,allowed,scan=false){
    const next=scan?null:clone(latest),changes=[],values=[];
    if(!validMonth(month)||latest.locked?.[month])return {data:next,changes,values,rates:0};
    const reset=Date.parse(latest.erp?.costLegacyClearedV2?.at||'');
    if(!Number.isFinite(reset))return {data:next,changes,values,rates:0};
    for(const a of Object.keys(obj(source?.erp?.modelRubCostsV2))){
      if(!(allowed.has(a)||/\|org:(3382282|189791|721932)$/.test(a)&&allowed.has(a.replace(/\|org:\d+$/,'')))||effective(list(latest,a),month))continue;
      const r=effective(list(source,a),month);
      if(!scalar(r)||r.from!==month||!Number.isFinite(Date.parse(r.at))||Date.parse(r.at)<reset)continue;
      const record=clone(r);
      if(Object.entries(latest.locked||{}).some(([m,v])=>v&&m>=month))record.monthOnly=true;
      assertWritable(latest,a,record,allowed);
      if(!scan){const erp=next.erp||={}; (erp.modelRubCostsV2||={})[a]=[...list(latest,a),record];
        (erp.modelCostAuditV2||=[]).push({article:a,month,scope:record.monthOnly?'month':'from',previous:null,rub:record.manual.amount,at:new Date().toISOString(),note:'Восстановлено из локального черновика'});}
      changes.push(a);values.push([a,r.manual.amount]);
    }
    return {data:next,changes,values,rates:0};
  }
  const withoutRegister=d=>{const x={...d,erp:{...d.erp}};for(const k of ['modelRubCostsV2','costRatesV2','modelCostAuditV2','managementTaxRatesV1','groupExpenseTotalsV1'])delete x.erp[k];if(Array.isArray(x.erp.unitCostOverridesV2)&&!x.erp.unitCostOverridesV2.length)delete x.erp.unitCostOverridesV2;return x;};
  // Read the latest prices into a dirty browser without replacing its local edits
  // or changing the publication base for the rest of the accounting data.
  function mergeIncoming(latest,base,local){
    const mine=obj(local.erp?.modelRubCostsV2), old=obj(base.erp?.modelRubCostsV2), online=obj(latest.erp?.modelRubCostsV2);
    const reg={...mine};let changed=0;
    for(const a of new Set([...Object.keys(old),...Object.keys(online)])){
      if(!equal(list(local,a),list(base,a))||equal(list(local,a),list(latest,a)))continue;
      if(own(online,a))reg[a]=clone(online[a]);else delete reg[a];
      changed++;
    }
    const myRates=obj(local.erp?.costRatesV2),oldRates=obj(base.erp?.costRatesV2),newRates=obj(latest.erp?.costRatesV2),rates={...myRates};
    for(const m of new Set([...Object.keys(oldRates),...Object.keys(newRates)])){
      if(myRates[m]!==oldRates[m]||myRates[m]===newRates[m])continue;
      if(own(newRates,m))rates[m]=newRates[m];else delete rates[m];
      changed++;
    }
    const tax={...obj(local.erp?.managementTaxRatesV1)},oldTax=obj(base.erp?.managementTaxRatesV1),newTax=obj(latest.erp?.managementTaxRatesV1);
    for(const k of new Set([...Object.keys(oldTax),...Object.keys(newTax)])){
      if(!equal(tax[k],oldTax[k])||equal(tax[k],newTax[k]))continue;
      if(own(newTax,k))tax[k]=clone(newTax[k]);else delete tax[k];
      changed++;
    }
    const group={...obj(local.erp?.groupExpenseTotalsV1)},oldGroup=obj(base.erp?.groupExpenseTotalsV1),newGroup=obj(latest.erp?.groupExpenseTotalsV1);
    for(const m of new Set([...Object.keys(oldGroup),...Object.keys(newGroup)])){
      if(group[m]!==oldGroup[m]||group[m]===newGroup[m])continue;
      if(own(newGroup,m))group[m]=newGroup[m];else delete group[m];
      changed++;
    }
    return {changed,register:reg,rates,tax,group};
  }
  W.SkosCostCloud={plan,recover,withoutRegister,mergeIncoming};
})();
