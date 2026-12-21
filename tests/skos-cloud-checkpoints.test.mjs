import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../cloud-firestore.js',import.meta.url),'utf8');
const day='2026-12-01', now='2026-12-01T10:00:00.000Z';
const latest='SKOS_V_20261201100000000_aaaaaaaa';
const second='SKOS_V_20261201103000000_bbbbbbbb';

function fixture() {
  const pointer = 'skosCloud/latest';
  const date = {toDate:()=>new Date(now)};
  const records = new Map([[pointer,{title:latest,date}]]);
  let uid='owner',writes=0;
  const snapshot = path=>({id:path.split('/').at(-1),exists:()=>records.has(path),data:()=>records.get(path)});
  const sdk = {
    collection:(db,...parts)=>[...(typeof db==='string'?[db]:[]),...parts].join('/'),
    doc:(base,...parts)=>[...(typeof base==='string'?[base]:[]),...parts].join('/'),
    orderBy:(...args)=>args,limit:x=>x,query:(ref)=>ref,serverTimestamp:()=>date,
    getDocsFromServer:async ref=>({docs:[...records.keys()].filter(key=>key.startsWith(ref+'/')).map(snapshot)}),
    async runTransaction(_db,work) {
      return work({get:async path=>snapshot(path),set:(path,data)=>{ writes++; records.set(path,data); }});
    }
  };
  const window={};
  runInNewContext(source,{window});
  return {api:window.makeSkosFirestore(sdk,{},{ownerUid:'owner',viewerUid:'viewer'},()=>uid),
    records,pointer,writes:()=>writes,setUid:next=>{ uid=next; }};
}

test('nightly point is immutable and a second run for the same period does not copy data',async ()=>{
  const {api,records,pointer,writes} = fixture();
  assert.equal((await api.checkpoint('daily',day,latest)).title,latest);
  records.set(pointer,{...records.get(pointer),title:second});
  assert.equal((await api.checkpoint('daily',day,second)).title,latest);
  assert.equal(writes(),1);
  const points=await api.points();
  assert.equal(points.length,1);
  assert.equal(points[0].date,now);
  assert.equal(points[0].id,'daily_'+day);
});

test('rejects stale targets, internal chunks, invalid periods and non-owner callers',async ()=>{
  const {api,writes,setUid}=fixture();
  await assert.rejects(api.checkpoint('daily',day,second),{status:409});
  await assert.rejects(api.checkpoint('daily','2026-12',latest),/Неверные данные/);
  await assert.rejects(api.checkpoint('daily',day,'SKOS_V_00000000000000000_aaaaaaaa'),/Неверные данные/);
  setUid('viewer');
  await assert.rejects(api.checkpoint('daily',day,latest),{status:403});
  await assert.rejects(api.points(),{status:403});
  assert.equal(writes(),0);
});
