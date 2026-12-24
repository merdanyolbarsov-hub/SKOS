(() => {
  'use strict';

  // A deliberate refresh button bypasses the short shared read cache.
  window.document?.addEventListener('click',event=>{
    const button=event.target?.closest?.('button');
    if(button?.textContent?.trim()==='Обновить')window.skosDotReportStore?.invalidateCache?.();
  },true);
  const slots = new Set([0,3,6,9,12,15,18,21]);
  const roleAllowsRead = role => role==='owner' || role==='viewer';
  const error = (message,status,code) => Object.assign(new Error(message),{status,code});
  const noAccess = () => error('Нет доступа к отчётам DOT.',403,'dot-report-access');
  const validDate = date => typeof date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    date.slice(0,4)!=='0000' && new Date(date+'T00:00:00Z').toJSON()?.slice(0,10)===date;
  const accessState = (role,viewerCanSubmit=false) => ({
    canSubmit:role==='owner' || role==='viewer' && viewerCanSubmit,
    viewerCanSubmit,canManage:role==='owner'
  });
  const orderedReports = snapshot => snapshot.docs.filter(entry=>!entry.metadata?.hasPendingWrites)
    .map(entry=>({id:entry.id,...entry.data()}))
    .sort((a,b)=>b.date.localeCompare(a.date) || b.slot-a.slot || (b.receivedAt?.toMillis?.() || b.receivedAt?.toDate?.().valueOf() || 0)-(a.receivedAt?.toMillis?.() || a.receivedAt?.toDate?.().valueOf() || 0) || b.id.localeCompare(a.id));
  const detailPart=body=>window.skosSalesDetailSchema?.decodePart(body);
  const hiddenBody=body=>detailPart(body)||window.skosRefreshMarker?.(body);
  function readReport({id,date,slot,body,receivedAt}) {
    const payload = window.skosDotMarketplaceSchema?.decode(body);
    return {id,date,slot,body,receivedAt:receivedAt?.toDate().toISOString() ?? null,...(payload && {payload})};
  }
  function latestStructured(snapshot,acceptPayload) {
    const days = new Map(), seen = new Set(), rows = [];
    const schema = window.skosDotMarketplaceSchema;
    for (const data of orderedReports(snapshot)) {
      if (!data.receivedAt) continue;
      const row = readReport(data);
      if (!row.payload || !acceptPayload(row.payload)) continue;
      // Keep only the most recent cumulative snapshot of each account per day.
      // Legacy non-account payloads keep their original whole-day semantics.
      if (!schema.accountPayload(row.payload)) {
        if (!seen.has(row.date)) { rows.push(row); seen.add(row.date); }
        continue;
      }
      let day = days.get(row.date);
      if (!day) { day={...row,payload:{version:1,rows:[]},accountSlots:{},accountVersions:{}}; days.set(row.date,day); rows.push(day); }
      if (row.receivedAt>day.receivedAt) day.receivedAt=row.receivedAt;
      for (const shop of new Set(row.payload.rows.map(schema.shopId))) {
        if (Object.hasOwn(day.accountSlots,shop)) continue;
        day.accountSlots[shop]=row.slot; day.accountVersions[shop]=row.id;
        day.payload.rows.push(...row.payload.rows.filter(item=>schema.shopId(item)===shop));
      }
    }
    return rows;
  }

  window.makeSkosDotReportStore = function (sdk,db,{currentRole,acceptPayload=()=>true}) {
    const reports = sdk.collection(db,'skosDotReports');
    const settings = sdk.doc(db,'skosDotSettings','access');
    const viewerEnabled = snapshot => snapshot.exists() && snapshot.data().viewerCanSubmit===true;
    const rangeQuery = (from,through) => {
      if (!validDate(from) || !validDate(through) || from>through) {
        throw error('Укажите правильный период отчётов DOT.',400,'dot-report-date');
      }
      return sdk.query(reports,sdk.where('date','>=',from),sdk.where('date','<=',through),sdk.orderBy('date','desc'));
    };

    // In-memory only, per authenticated store. Multiple dashboard widgets use
    // the same 90-day interval: one server query, shared by all of them.
    // Do not cache failures or serve a former user's session.
    const rangeReads = new Map();
    const RANGE_TTL = 90000;
    let cacheGeneration = 0;
    function invalidateCache(){cacheGeneration++;rangeReads.clear();}
    function cachedRange(from,through) {
      const role=currentRole();
      if(!roleAllowsRead(role))throw noAccess();
      const query=rangeQuery(from,through),key=role+'|'+from+'|'+through;
      const now=Date.now(),old=rangeReads.get(key);
      if(old && old.until>now)return old.promise;
      if(old)rangeReads.delete(key);
      const generation=cacheGeneration;
      const entry={until:Infinity,promise:null};
      entry.promise=Promise.resolve().then(()=>sdk.getDocsFromServer(query)).then(result=>{
        if(currentRole()!==role)throw noAccess();
        if(cacheGeneration===generation&&rangeReads.get(key)===entry)entry.until=Date.now()+RANGE_TTL;
        return result;
      }).catch(failure=>{if(rangeReads.get(key)===entry)rangeReads.delete(key);throw failure;});
      rangeReads.set(key,entry);
      while(rangeReads.size>8)rangeReads.delete(rangeReads.keys().next().value);
      return entry.promise;
    }

    function prepare({date,slot,body,payload}) {
      if (!validDate(date) || !slots.has(slot)) throw error('Проверьте дату и время отчёта.',400,'dot-report-slot');
      const structured = payload!==undefined;
      const schema = window.skosDotMarketplaceSchema;
      if (structured) {
        if (body!==undefined) throw error('Передайте текст или числовые строки отчёта.',400,'dot-report-body');
        if (!schema) throw error('Формат числового отчёта DOT недоступен.',503,'dot-report-schema');
        body = schema.encode(payload);
      }
      if (typeof body!=='string' || !body.trim() || [...body].length>24000) {
        throw error('Введите текст отчёта длиной до 24 000 символов.',400,'dot-report-body');
      }
      const decoded = schema?.decode(body);
      if (decoded && !acceptPayload(decoded)) {
        throw error('Проверьте отдельные ID кабинетов Ozon: 3382282, 189791, 721932.',400,'dot-report-pilot');
      }
      return {id:date+'_'+String(slot).padStart(2,'0'),report:{date,slot,body},...(structured && {payload:decoded})};
    }

    async function write({id,report,payload},role,correct=false) {
      if (currentRole()!==role) throw noAccess();
      const ref = sdk.doc(reports,id);
      const result = await sdk.runTransaction(db,async transaction=>{
        if (currentRole()!==role || (role==='viewer' && !viewerEnabled(await transaction.get(settings)))) {
          throw noAccess();
        }
        const previous = await transaction.get(ref);
        if (previous.exists()) {
          const saved = previous.data();
          if (saved.date===report.date && saved.slot===report.slot && saved.body===report.body) return {id,duplicate:true};
          if (!correct || role!=='owner' || !payload) throw error('За этот интервал уже сохранён другой отчёт DOT.',409,'dot-report-conflict');
          // A content-addressed owner revision is immutable; retries do not add money twice.
          const hash = Array.from(new Uint8Array(await window.crypto.subtle.digest('SHA-256',new TextEncoder().encode(report.body))),byte=>byte.toString(16).padStart(2,'0')).join('');
          const revisionId=id+'_r_'+hash;
          const revisionRef=sdk.doc(reports,revisionId);
          const existing=await transaction.get(revisionRef);
          if (existing.exists()) return {id:revisionId,duplicate:true};
          transaction.set(revisionRef,{...report,receivedAt:sdk.serverTimestamp()});
          return {id:revisionId,duplicate:false,revision:true};
        }
        transaction.set(ref,{...report,receivedAt:sdk.serverTimestamp()});
        return {id,duplicate:false};
      });
      invalidateCache();
      return {...result,...report,...(payload && {payload})};
    }

    async function writeHistoryDay(prepared,role,correct) {
      const {id,report:{date,slot}} = prepared;
      try {
        const saved = await write(prepared,role,correct);
        return {id:saved.id,date,slot,status:saved.duplicate ? 'duplicate' : 'saved',
          message:saved.duplicate ? 'Такой отчёт уже сохранён.' : saved.revision ? 'Сохранена версия; исходный отчёт остался.' : 'Сохранён итог за день.'};
      } catch (failure) {
        if (failure?.status===409) return {id,date,slot,status:'conflict',message:failure.message};
        const denied = failure?.status===403 || ['permission-denied','unauthenticated'].includes(failure?.code);
        const message = denied ? 'Проверьте вход в SKOS и разрешение на отправку. Затем повторите.' :
          'Не удалось сохранить день. Повторите отправку истории.';
        return {id,date,slot,status:'error',message};
      }
    }

    return {
      invalidateCache,
      async listDetails(from,through) {
        if (!roleAllowsRead(currentRole())) throw noAccess();
        const result=await cachedRange(from,through);
        return window.skosSalesDetailSchema?.assemble(orderedReports(result).map(r=>detailPart(r.body))) || [];
      },
      async submitDetails({payload,onProgress}={}) {
        const role=currentRole();
        if(role!=='owner')throw noAccess();
        const schema=window.skosSalesDetailSchema;
        if(!schema)throw error('Детализация недоступна.',503,'sales-detail');
        const records=await schema.split(payload);let saved=0,duplicate=0;
        invalidateCache();
        try { for(let i=0;i<records.length;i+=4){
          await Promise.all(records.slice(i,i+4).map(async record=>{
            if(currentRole()!==role)throw noAccess();
            const msk=new Date(Date.parse(record.asOf)+3*3600000),date=msk.toISOString().slice(0,10),slot=Math.floor(msk.getUTCHours()/3)*3;
            const id=date+'_'+String(slot).padStart(2,'0')+'_r_'+record.hash,ref=sdk.doc(reports,id);
            const result=await sdk.runTransaction(db,async tx=>{
              if(currentRole()!==role)throw noAccess();
              const present=await tx.get(ref);
              if(present.exists()){
                if(present.data().body!==record.body)throw error('Конфликт содержимого детализации.',409,'sales-detail');
                return 'duplicate';
              }
              tx.set(ref,{date,slot,body:record.body,receivedAt:sdk.serverTimestamp()});return 'saved';
            });
            if(result==='saved')saved++;else duplicate++;
          }));
          onProgress?.({completed:saved+duplicate,total:records.length});
        }
        return {total:records.length,saved,duplicate};
        } finally { invalidateCache(); }
      },
      async exportStructured() {
        const role = currentRole();
        if (role!=='owner') throw noAccess();
        const accepted = [], pageSize = 250;
        let cursor, omittedFreeText = 0;
        for (;;) {
          const order = [sdk.orderBy('date','desc'),sdk.limit(pageSize)];
          const result = await sdk.getDocsFromServer(sdk.query(reports,...order,
            ...(cursor ? [sdk.startAfter(cursor)] : [])));
          if (currentRole()!==role) throw noAccess();
          for (const document of result.docs) {
            const row = readReport({id:document.id,...document.data()});
            if (row.payload) {
              // Keep exact normalized typed data; avoid exporting arbitrary legacy text.
              accepted.push({date:row.date,slot:row.slot,receivedAt:row.receivedAt,payload:row.payload});
            } else omittedFreeText++;
          }
          if (result.size<pageSize) break;
          cursor = result.docs.at(-1);
        }
        return {status:'exported',rows:accepted,omittedFreeText};
      },

      async list(date) {
        if (!roleAllowsRead(currentRole())) throw noAccess();
        if (date!=null && !validDate(date)) throw error('Укажите правильную дату отчёта.',400,'dot-report-date');
        const latest = date==null;
        let latestDate=date;
        if(latest){
          const first=(await sdk.getDocsFromServer(sdk.query(reports,sdk.orderBy('date','desc'),sdk.limit(1)))).docs[0];
          if(!first)return [];
          if(!hiddenBody(first.data().body))latestDate=first.data().date;
          else {
            let cursor;const pageSize=100;
            for(;;){
              const batch=await sdk.getDocsFromServer(sdk.query(reports,sdk.orderBy('date','desc'),sdk.limit(pageSize),...(cursor?[sdk.startAfter(cursor)]:[])));
              const found=batch.docs.find(r=>!hiddenBody(r.data().body));
              if(found){latestDate=found.data().date;break;}
              if(batch.size<pageSize)break;
              cursor=batch.docs.at(-1);
            }
          }
        }
        if (!latestDate) return [];
        const snapshot = await sdk.getDocsFromServer(sdk.query(reports,sdk.where('date','==',latestDate)));
        const rows = orderedReports(snapshot).filter(r=>!hiddenBody(r.body));
        return (latest ? rows.slice(0,1) : rows).map(readReport);
      },

      async listRange(from,through) {
        if (!roleAllowsRead(currentRole())) throw noAccess();
        return latestStructured(await cachedRange(from,through),acceptPayload);
      },

      watchRange(from,through,onChange,onError) {
        const role = currentRole();
        if (!roleAllowsRead(role)) throw noAccess();
        return sdk.onSnapshot(rangeQuery(from,through),{includeMetadataChanges:true},snapshot=>{
          if (currentRole()===role && !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
            invalidateCache();
            onChange(latestStructured(snapshot,acceptPayload));
          }
        },failure=>{
          if (currentRole()===role) onError?.(failure);
        });
      },

      async submit(input = {}) {
        const role = currentRole();
        if (!roleAllowsRead(role)) throw noAccess();
        return write(prepare(input),role,input.correct===true);
      },

      async submitHistory({payload,today,onProgress,correct=false} = {}) {
        const role = currentRole();
        if (!roleAllowsRead(role)) throw noAccess();
        const schema = window.skosDotMarketplaceSchema;
        if (!schema?.normalizeHistory) throw error('Загрузка истории DOT пока недоступна.',503,'dot-report-schema');
        const {reports} = schema.normalizeHistory(payload,today);
        const prepared = reports.map(({date,rows})=>{
          try {
            return prepare({date,slot:21,payload:{rows}});
          } catch (failure) {
            if (failure?.status===400) throw error('Отчёт за '+date+' · '+failure.message,failure.status,failure.code);
            throw failure;
          }
        });
        if (role==='viewer' && !viewerEnabled(await sdk.getDocFromServer(settings))) throw noAccess();
        if (currentRole()!==role) throw noAccess();
        const receipts = [];
        for (let start=0; start<prepared.length; start+=4) {
          receipts.push(...await Promise.all(prepared.slice(start,start+4).map(day=>writeHistoryDay(day,role,correct===true))));
          onProgress?.({completed:receipts.length,total:prepared.length});
        }
        return receipts;
      },

      async access() {
        const role = currentRole();
        if (!roleAllowsRead(role)) return accessState(role);
        const snapshot = await sdk.getDocFromServer(settings);
        return currentRole()===role ? accessState(role,viewerEnabled(snapshot)) : accessState(null);
      },

      async allowViewer(viewerCanSubmit) {
        if (currentRole()!=='owner') throw noAccess();
        if (typeof viewerCanSubmit!=='boolean') throw error('Укажите разрешение читателя.',400,'dot-report-permission');
        await sdk.setDoc(settings,{viewerCanSubmit});
        return accessState('owner',viewerCanSubmit);
      }
    };
  };
})();

