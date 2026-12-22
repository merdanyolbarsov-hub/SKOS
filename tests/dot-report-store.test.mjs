import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {webcrypto} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import schema from '../dot-marketplace-schema.js';
import detailSchema from '../sales-detail-schema.js';

const source = readFileSync(new URL('../dot-report-store.js',import.meta.url),'utf8');
const accessPath = 'skosDotSettings/access';
const stamp = '2027-01-02T12:00:00.000Z';
const report = {date:'2027-01-02',slot:3,body:'Отчёт DOT\nЗаказано 5 шт.'};

function harness(role='owner',acceptPayload) {
  const records = new Map();
  const failures = new Map();
  const queryFields = [];
  let watcher, activeTransactions=0, peakTransactions=0;
  const snapshot = id=>({id:id.split('/').at(-1),exists:()=>records.has(id),data:()=>records.get(id)});
  const put = (path,data)=>{ records.set(path,data); };
  function querySnapshot({path,filters},fromCache=false,hasPendingWrites=false) {
    const order = filters.find(item=>item.direction);
    const limit = filters.find(item=>item.limit)?.limit;
    const bounds = filters.filter(item=>item.operation);
    const keys = [...records.keys()].filter(key=>{
      if (!key.startsWith(path+'/')) return false;
      const data = records.get(key);
      return bounds.every(({field,operation,value})=>operation==='==' ? data[field]===value :
        operation==='>=' ? data[field]>=value : data[field]<=value);
    });
    if (order?.direction==='desc') keys.sort((a,b)=>records.get(b)[order.field].localeCompare(records.get(a)[order.field]));
    const cursor = filters.find(item=>item.after)?.after;
    const start = cursor ? keys.findIndex(key=>key.endsWith('/'+cursor))+1 : 0;
    const subset = keys.slice(start, limit===undefined ? undefined : start+limit);
    return {docs:subset.map(snapshot),size:subset.length,metadata:{fromCache,hasPendingWrites}};
  }
  const sdk = {
    collection:(_db,path)=>path,
    doc:(_base,...parts)=>typeof _base==='string' ? [_base,...parts].join('/') : parts.join('/'),
    where:(field,operation,value)=>({field,operation,value}),
    orderBy:(field,direction)=>({field,direction}),
    limit:value=>({limit:value}),
    startAfter:value=>({after:value.id}),
    query:(path,...filters)=>{ queryFields.push(...filters); return {path,filters}; },
    getDocFromServer:async path=>snapshot(path),
    getDocsFromServer:async target=>querySnapshot(target),
    onSnapshot:(target,options,onNext,onError)=>{
      assert.equal(options.includeMetadataChanges,true);
      watcher = {target,onNext,onError};
      return ()=>{ watcher = undefined; };
    },
    setDoc:async (path,data)=>put(path,data),
    runTransaction:async (_db,operation)=>{
      const writes = [];
      activeTransactions++;
      peakTransactions = Math.max(peakTransactions,activeTransactions);
      try {
        const result = await operation({get:async path=>snapshot(path),set:(path,data)=>writes.push([path,data])});
        for (const [path] of writes) if (failures.has(path)) throw failures.get(path);
        for (const [path,data] of writes) put(path,data);
        return result;
      } finally {
        activeTransactions--;
      }
    },
    serverTimestamp:()=>({toDate:()=>new Date(stamp)})
  };
  const window = {skosDotMarketplaceSchema:schema,skosSalesDetailSchema:detailSchema,crypto:webcrypto};
  runInNewContext(source,{window,TextEncoder});
  const store = window.makeSkosDotReportStore(sdk,{},{currentRole:()=>role,acceptPayload});
  return {store,records,queryFields,failures,peakTransactions:()=>peakTransactions,setRole:value=>{ role = value; },
    emit:(fromCache,pending)=>watcher?.onNext(querySnapshot(watcher.target,fromCache,pending)),
    reject:failure=>watcher?.onError(failure)};
}

const access = (canSubmit,viewerCanSubmit,canManage)=>({canSubmit,viewerCanSubmit,canManage});

test('DOT roles read access from the server, and viewer submission defaults off',async ()=>{
  const {store,records,setRole} = harness('viewer');
  assert.deepEqual({...await store.access()},access(false,false,false));
  await assert.rejects(store.submit(report),{status:403});
  await assert.rejects(store.allowViewer(true),{status:403});
  setRole('owner');
  assert.deepEqual({...await store.access()},access(true,false,true));
  assert.deepEqual({...await store.allowViewer(true)},access(true,true,true));
  assert.deepEqual({...records.get(accessPath)},{viewerCanSubmit:true});
  setRole('viewer');
  assert.deepEqual({...await store.access()},access(true,true,false));
  assert.equal((await store.submit(report)).duplicate,false);
  setRole('owner');
  await store.allowViewer(false);
  setRole('viewer');
  await assert.rejects(store.submit(report),{status:403});
  assert.equal((await store.list()).length,1);
  setRole(null);
  assert.deepEqual({...await store.access()},access(false,false,false));
  await assert.rejects(store.list(),{status:403});
});

test('DOT slots are immutable and identical retries leave the original timestamp and body',async ()=>{
  const {store,records} = harness();
  const body = '  Первая строка\n<текст>\n ';
  const inserted = await store.submit({...report,body});
  assert.equal(inserted.id,'2027-01-02_03');
  assert.equal(inserted.duplicate,false);
  const original = records.get('skosDotReports/'+inserted.id);
  assert.equal(original.body,body);
  assert.equal(original.receivedAt.toDate().toISOString(),stamp);
  const retry = await store.submit({...report,body});
  assert.equal(retry.duplicate,true);
  await assert.rejects(store.submit(report),{status:409,code:'dot-report-conflict'});
  assert.equal(records.get('skosDotReports/'+inserted.id),original);
});

test('DOT validates real dates and text, and lists snapshots latest-first within the requested calendar day',async ()=>{
  const {store,queryFields} = harness();
  for (const date of ['2027-02-29','2027-04-31','0000-12-01','2027-1-02']) {
    await assert.rejects(store.submit({...report,date}),{status:400});
  }
  for (const slot of ['03',1,24]) await assert.rejects(store.submit({...report,slot}),{status:400});
  for (const body of [' \n\t ',42,'я'.repeat(24001)]) await assert.rejects(store.submit({...report,body}),{status:400});
  await assert.rejects(store.allowViewer('true'),{status:400});
  await assert.rejects(store.list('2027-02-29'),{status:400});
  await store.submit({...report,slot:21});
  await store.submit(report);
  await store.submit({...report,date:'2028-02-29',slot:0,body:'я'.repeat(24000)});
  assert.deepEqual(Array.from(await store.list(),row=>row.id),['2028-02-29_00']);
  assert.deepEqual(Array.from(await store.list(report.date),row=>[row.slot,row.receivedAt]),[[21,stamp],[3,stamp]]);
  assert.deepEqual(queryFields,[{field:'date',direction:'desc'},{limit:1},{field:'date',operation:'==',value:'2028-02-29'},{field:'date',operation:'==',value:report.date}]);
});

const structured = (...values)=>({rows:values.map(value=>({mp:value.mp,org:value.org || 'ООО «Скос»',values:value.values}))});

test('Ozon pilot validates complete batches and filters before selecting the latest confirmed day',async ()=>{
  const {store,records,emit} = harness('owner',schema.pilotPayload);
  const pilot = {mp:'OZON',org:'ооо «СКОС»',values:{orders:5}};
  const otherOrg = {mp:'OZON',org:'ИП Керимов',values:{orders:200}};
  const otherMarket = {...pilot,mp:'WB'};
  const date = report.date;
  const saved = await store.submit({date,slot:3,payload:structured(pilot)});
  assert.equal(saved.payload.rows[0].values.orders,5);
  for (const row of [otherOrg,otherMarket]) {
    await assert.rejects(store.submit({date,slot:6,payload:structured(pilot,row)}),{status:400,code:'dot-report-pilot'});
    const body = schema.encode(structured(row));
    await assert.rejects(store.submit({date,slot:6,body}),{status:400,code:'dot-report-pilot'});
  }
  records.set('skosDotReports/'+date+'_06',{date,slot:6,body:schema.encode(structured(otherOrg)),receivedAt:{toDate:()=>new Date(stamp)}});
  assert.deepEqual(Array.from(await store.listRange(date,date),row=>row.slot),[3]);
  let updates;
  const stop = store.watchRange(date,date,rows=>{updates=Array.from(rows,row=>row.slot);});
  emit(false);
  assert.deepEqual(updates,[3]);
  stop();
});

test('structured DOT writes use deterministic encoding and leave legacy text readable and immutable',async ()=>{
  const {store} = harness();
  await store.submit(report);
  const a = {mp:'WB',values:{rev:12.34,sQty:2}};
  const b = {mp:'YM',values:{orderedUnits:0,pay:-7.01}};
  await assert.rejects(store.submit({date:report.date,slot:report.slot,payload:structured(a,b)}),{status:409});
  await assert.rejects(store.submit({...report,slot:6,payload:structured(a,b)}),{status:400});
  const saved = await store.submit({date:report.date,slot:6,payload:structured(a,b)});
  assert.equal(saved.payload.rows[0].values.rev,12.34);
  assert.equal((await store.submit({date:report.date,slot:6,payload:structured(b,a)})).duplicate,true);
  const rows = await store.list(report.date);
  assert.equal(rows[0].payload.rows[1].values.orderedUnits,0);
  assert.equal(rows[1].body,report.body);
  assert.equal(Object.hasOwn(rows[1],'payload'),false);
  await assert.rejects(store.submit({date:report.date,slot:9,payload:structured({mp:'WB',org:'я'.repeat(24_000),values:{orders:1}})}),
    {status:400,code:'dot-report-body'});
});

test('DOT range readings select only the latest valid structured snapshot for each scoped day',async ()=>{
  const {store,records,queryFields,setRole,emit,reject} = harness();
  const save = (date,slot,orders)=>store.submit({date,slot,payload:structured({mp:'WB',values:{orders}})});
  await save('2026-12-31',21,99);
  await save('2027-01-01',3,2);
  await save('2027-01-01',6,3);
  await store.submit({date:'2027-01-01',slot:21,body:'Текст без числовых данных'});
  await save('2027-01-02',3,4);
  records.set('skosDotReports/2027-01-02_21',{
    date:'2027-01-02',slot:21,body:'{"type":"skos-dot-marketplace","version":1,"rows":[null]}'
  });
  await save('2027-01-03',21,22);
  const from = '2027-01-01', through = '2027-01-02';
  const totals = rows=>Array.from(rows,row=>[row.date,row.slot,row.payload.rows[0].values.orders]);
  const selected = [['2027-01-02',3,4],['2027-01-01',6,3]];
  assert.deepEqual(totals(await store.listRange(from,through)),selected);
  assert.deepEqual(queryFields,[{field:'date',operation:'>=',value:from},{field:'date',operation:'<=',value:through},
    {field:'date',direction:'desc'}]);
  await assert.rejects(store.listRange(through,from),{status:400});
  const updates = [], errors = [];
  const stop = store.watchRange(from,through,rows=>updates.push(totals(rows)),error=>errors.push(error.message));
  emit(true);
  emit(false,true);
  assert.deepEqual(updates,[]);
  emit(false);
  await save('2027-01-02',9,5);
  emit(false);
  reject(new Error('live read failed'));
  assert.deepEqual(updates,[selected,[['2027-01-02',9,5],['2027-01-01',6,3]]]);
  assert.deepEqual(errors,['live read failed']);
  setRole(null);
  emit(false);
  assert.equal(updates.length,2);
  await assert.rejects(store.listRange(from,through),{status:403});
  stop();
});

const historyDay = (date,orders=4,mp='OZON')=>({date,rows:[{mp,org:'ООО «Скос»',values:{orders}}]});
const backfill = (...reports)=>({version:1,reports});

test('DOT preflights the entire pilot history before any day is written',async ()=>{
  const {store,records,peakTransactions,setRole} = harness('owner',schema.pilotPayload);
  const today = '2027-01-07';
  const allowed = historyDay('2027-01-01');
  const oversized = {...historyDay('2027-01-02'),rows:[{mp:'OZON',org:'ООО «Скос»',shop:'я'.repeat(24000),values:{orders:1}}]};
  await assert.rejects(store.submitHistory({today,payload:backfill(allowed,historyDay('2027-01-07'))}),{status:400});
  await assert.rejects(store.submitHistory({today,payload:backfill(allowed,historyDay('2027-01-02',4,'WB'))}),
    {status:400,code:'dot-report-pilot'});
  await assert.rejects(store.submitHistory({today,payload:backfill(allowed,oversized)}),{status:400,code:'dot-report-body'});
  setRole('viewer');
  await assert.rejects(store.submitHistory({today,payload:backfill(allowed)}),{status:403});
  assert.equal(records.size,0);
  assert.equal(peakTransactions(),0);
});

test('DOT history reports every immutable day and safely retries a partial upload',async ()=>{
  const {store,records,failures,peakTransactions} = harness('owner',schema.pilotPayload);
  const today = '2027-01-07';
  const days = Array.from({length:6},(_,i)=>historyDay('2027-01-0'+(i+1)));
  const read = receipts=>Array.from(receipts,row=>[row.id,row.status]);
  await store.submit({date:days[0].date,slot:21,payload:{rows:days[0].rows}});
  const protectedId = days[1].date+'_21';
  const failedId = days[4].date+'_21';
  await store.submit({date:days[1].date,slot:21,body:'Старый отчёт без числовых строк'});
  failures.set('skosDotReports/'+failedId,Object.assign(new Error('connection lost'),{code:'unavailable'}));
  const updates = [];
  const payload = backfill(...days.reverse());
  const attempted = await store.submitHistory({today,payload,onProgress:progress=>updates.push({...progress})});
  assert.deepEqual(read(attempted),[
    ['2027-01-01_21','duplicate'],['2027-01-02_21','conflict'],['2027-01-03_21','saved'],['2027-01-04_21','saved'],
    ['2027-01-05_21','error'],['2027-01-06_21','saved']
  ]);
  assert.deepEqual(updates,[{completed:4,total:6},{completed:6,total:6}]);
  assert.equal(peakTransactions(),4);
  assert.equal(records.get('skosDotReports/'+protectedId).body,'Старый отчёт без числовых строк');
  assert.equal(records.has('skosDotReports/'+failedId),false);
  failures.clear();
  const retry = await store.submitHistory({today,payload});
  assert.deepEqual(read(retry),[
    ['2027-01-01_21','duplicate'],['2027-01-02_21','conflict'],['2027-01-03_21','duplicate'],['2027-01-04_21','duplicate'],
    ['2027-01-05_21','saved'],['2027-01-06_21','duplicate']
  ]);
  assert.equal((await store.listRange('2027-01-01','2027-01-06')).length,5);
});

test('owner backup streams structured reports over multiple pages without arbitrary legacy text',async ()=>{
  const {store,records,setRole} = harness('viewer');
  await assert.rejects(store.exportStructured(),{status:403});
  setRole('owner');
  const body=schema.encode({rows:[{mp:'OZON',org:'ООО «Скос»',values:{orders:1}}]});
  for (let i=0;i<251;i++) {
    const date=new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10);
    records.set('skosDotReports/'+date+'_00',{date,slot:0,body:i===0?'legacy text':body,
      receivedAt:{toDate:()=>new Date(stamp)}});
  }
  const exported=await store.exportStructured();
  assert.equal(exported.rows.length,250);
  assert.equal(exported.omittedFreeText,1);
  assert.equal(exported.rows.some(row=>Object.hasOwn(row,'body')),false);
  assert.equal(new Set(exported.rows.map(row=>row.date)).size,250);
});

test('owner revisions add a second account without changing original or creating duplicates',async ()=>{
  const {store,records,setRole}=harness('owner',schema.accountPayload);
  const a={mp:'OZON',org:'ООО «Скос»',shop:'3382282',values:{orders:10,rev:1000}};
  const b={mp:'OZON',org:'MSKOS FASHION',shop:'189791',values:{orders:5,rev:500}};
  const c={mp:'OZON',org:'KEMOFF',shop:'721932',values:{orders:2,rev:200}};
  const date='2027-01-01',slot=21;
  const payload=row=>({date,slot,payload:{rows:[row]}});
  await store.submit(payload(a));
  const original=records.get('skosDotReports/'+date+'_21');
  await assert.rejects(store.submit(payload(b)),{status:409});
  const added=await store.submit({...payload(b),correct:true});
  assert.equal(added.revision,true);
  assert.equal((await store.submit({...payload(b),correct:true})).duplicate,true);
  await store.submit({...payload(c),correct:true});
  assert.equal(records.get('skosDotReports/'+date+'_21'),original);
  assert.equal(records.size,3);
  const [day]=await store.listRange(date,date);
  assert.equal(day.payload.rows.length,3);
  assert.equal(day.payload.rows.reduce((n,row)=>n+row.values.orders,0),17);
  assert.equal(day.accountSlots['3382282'],21);
  assert.equal(day.accountSlots['189791'],21);
  await store.allowViewer(true);
  setRole('viewer');
  await assert.rejects(store.submit({...payload({...a,values:{orders:9}}),correct:true}),{status:409});
  assert.equal(records.size,4); // original, two immutable revisions, viewer setting
});

test('independent logistics detail writes are idempotent, owner-only, and do not overwrite finance',async()=>{
 const {store,setRole,records}=harness();
 const market={date:'2027-01-02',slot:3,payload:{rows:[{mp:'OZON',org:'ООО «СКОС»',shop:'3382282',values:{orders:5}}]}};
 await store.submit(market);
 const payload={type:'skos-sales-detail-batch',version:1,snapshots:[{shop:'3382282',kind:'warehouse',asOf:'2027-01-02T12:00:00Z',from:'2027-01-02',through:'2027-01-02',rows:[['2027-01-02','available','123','SKOS-FK L','Костюм',2,900000,'Склад','']]}]};
 const prior=records.get('skosDotReports/2027-01-02_03').body;
 assert.equal((await store.submitDetails({payload})).saved,1);
 assert.equal((await store.submitDetails({payload})).duplicate,1);
 assert.equal(records.get('skosDotReports/2027-01-02_03').body,prior);
 assert.equal((await store.listRange('2027-01-02','2027-01-02'))[0].payload.rows[0].values.orders,5);
 assert.equal((await store.listDetails('2027-01-02','2027-01-02'))[0].rows[0][5],2);
 assert.equal((await store.list('2027-01-02')).length,1);
 setRole('viewer');await assert.rejects(store.submitDetails({payload}),{status:403});
 assert.equal((await store.listDetails('2027-01-02','2027-01-02')).length,1);
 setRole(null);await assert.rejects(store.listDetails('2027-01-02','2027-01-02'),{status:403});
});
