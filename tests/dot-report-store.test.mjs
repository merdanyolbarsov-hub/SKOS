import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('../dot-report-store.js',import.meta.url),'utf8');
const accessPath = 'skosDotSettings/access';
const stamp = '2027-01-02T12:00:00.000Z';
const report = {date:'2027-01-02',slot:3,body:'Отчёт DOT\nЗаказано 5 шт.'};

function harness(role='owner') {
  const records = new Map();
  const queryFields = [];
  const snapshot = id=>({id:id.split('/').at(-1),exists:()=>records.has(id),data:()=>records.get(id)});
  const put = (path,data)=>{ records.set(path,data); };
  const sdk = {
    collection:(_db,path)=>path,
    doc:(_base,...parts)=>typeof _base==='string' ? [_base,...parts].join('/') : parts.join('/'),
    where:(field,operation,value)=>({field,operation,value}),
    orderBy:(field,direction)=>({field,direction}),
    limit:value=>({limit:value}),
    query:(path,...filters)=>{ queryFields.push(...filters); return {path,filters}; },
    getDocFromServer:async path=>snapshot(path),
    getDocsFromServer:async ({path,filters})=>{
      const filter = filters.find(item=>item.operation==='==');
      const order = filters.find(item=>item.direction);
      const limit = filters.find(item=>item.limit)?.limit;
      const keys = [...records.keys()].filter(key=>key.startsWith(path+'/') &&
        (!filter || records.get(key)[filter.field]===filter.value));
      if (order?.direction==='desc') keys.sort((a,b)=>records.get(b)[order.field].localeCompare(records.get(a)[order.field]));
      return {docs:keys.slice(0,limit).map(snapshot)};
    },
    setDoc:async (path,data)=>put(path,data),
    runTransaction:async (_db,operation)=>{
      const writes = [];
      const result = await operation({get:async path=>snapshot(path),set:(path,data)=>writes.push([path,data])});
      for (const [path,data] of writes) put(path,data);
      return result;
    },
    serverTimestamp:()=>({toDate:()=>new Date(stamp)})
  };
  const window = {};
  runInNewContext(source,{window});
  const store = window.makeSkosDotReportStore(sdk,{},{currentRole:()=>role});
  return {store,records,queryFields,setRole:value=>{ role = value; }};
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
  assert.deepEqual(queryFields,[{field:'date',direction:'desc'},{limit:8},{field:'date',operation:'==',value:report.date}]);
});
