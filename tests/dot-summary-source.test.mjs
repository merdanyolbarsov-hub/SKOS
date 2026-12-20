import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createDotSummarySource} from '../dot-summary-source.mjs';

const flush = ()=>new Promise(resolve=>setImmediate(resolve));
const report = (date,slot=0,version=1)=>({date,slot,receivedAt:date+'T04:0'+version+':00.000Z'});

function fakeStore() {
  const reads = [], watches = [];
  return {
    reads,watches,
    listRange(from,through) {
      return new Promise((resolve,reject)=>reads.push({from,through,resolve,reject}));
    },
    watchRange(from,through,change,error) {
      const watch = {from,through,change,error,stopped:false};
      watches.push(watch);
      return ()=>{watch.stopped = true;};
    }
  };
}

test('DOT summary retains one latest snapshot per date and keeps refresh and midnight requests bounded',async()=>{
  const store = fakeStore();
  let changes = 0;
  const source = createDotSummarySource({onChange:()=>{changes++;}});
  assert.deepEqual(source.read(store,'2027-01-01'),{status:'loading',snapshots:[]});
  assert.deepEqual(store.reads.map(({from,through})=>[from,through]),[['2020-01-01','2026-10-02']]);
  const first = store.watches[0];
  assert.deepEqual([first.from,first.through],['2026-10-03','2027-01-02']);
  for (let i=0; i<3; i++) source.read(store,'2027-01-01');
  assert.equal(store.reads.length,1);
  assert.equal(store.watches.length,1);

  const historical = report('2026-10-02',12);
  const lastYear = report('2026-12-31',18);
  const latest = report('2027-01-01',3);
  store.reads[0].resolve([historical,report('2031-01-01')]);
  first.change([lastYear,report('2026-12-31',3),latest]);
  assert.equal(changes,0,'no callback while synchronous UI state is being set');
  await flush();
  assert.equal(changes,1);
  assert.deepEqual(source.read(store,'2027-01-01'),{status:'ready',snapshots:[historical,lastYear,latest]});

  const current = source.refresh('2027-01-01');
  const next = report('2027-01-01',12);
  assert.deepEqual([store.reads[1].from,store.reads[1].through],['2027-01-01','2027-01-01']);
  store.reads[1].resolve([next]);
  await current;
  first.change([latest]);
  assert.equal(source.read(store,'2027-01-01').snapshots.at(-1),next);

  assert.equal(source.read(store,'2027-01-02').status,'loading');
  assert.equal(first.stopped,true);
  assert.deepEqual([store.reads[2].from,store.reads[2].through],['2026-10-03','2026-10-03']);
  const second = store.watches[1];
  assert.deepEqual([second.from,second.through],['2026-10-04','2027-01-03']);
  first.change([report('2027-01-02',21)]);
  const january = report('2027-01-02',6);
  second.change([january]);
  store.reads[2].resolve([]);
  await flush();
  assert.deepEqual(source.read(store,'2027-01-02'),{status:'ready',snapshots:[historical,lastYear,next,january]});
});

test('DOT summary clears cached records and ignores callbacks from a superseded or signed-out store',async()=>{
  const first = fakeStore(), second = fakeStore();
  const source = createDotSummarySource();
  source.read(first,'2027-01-01');
  const queued = source.refresh('2027-01-01');
  source.read(second,'2027-01-01');
  assert.equal(first.watches[0].stopped,true);
  first.reads[0].resolve([report('2026-12-28')]);
  first.reads[1].resolve([report('2027-01-01')]);
  first.watches[0].change([report('2027-01-01',6)]);
  assert.equal(await queued,false);
  assert.deepEqual(source.read(second,'2027-01-01'),{status:'loading',snapshots:[]});
  second.watches[0].change([report('2027-01-01',3)]);
  assert.deepEqual(source.read(undefined,'2027-01-01'),{status:'idle',snapshots:[]});
  assert.equal(second.watches[0].stopped,true);
  second.reads[0].resolve([report('2026-01-01')]);
  await flush();
  assert.deepEqual(source.read(undefined,'2027-01-01'),{status:'idle',snapshots:[]});
});

test('DOT summary distinguishes unavailable rules, confirmed no data, and stale refresh',async()=>{
  const source = createDotSummarySource();
  const broken = fakeStore();
  source.read(broken,'2026-12-20');
  broken.reads[0].reject(new Error('permission denied'));
  broken.watches[0].error();
  await flush();
  assert.deepEqual(source.read(broken,'2026-12-20'),{status:'error',snapshots:[]});
  assert.equal(broken.reads.length,1);

  const calls = [];
  const retry = {
    async listRange(from,through) {
      calls.push([from,through]);
      if (from===through) throw new Error('offline');
      return from==='2020-01-01' ? [] : [report('2026-12-20')];
    }
  };
  source.read(retry,'2026-12-20');
  await flush();
  const known = source.read(retry,'2026-12-20');
  assert.equal(known.status,'ready');
  assert.deepEqual(calls,[['2020-01-01','2026-09-20'],['2026-09-21','2026-12-21']]);
  assert.equal(await source.refresh(),false);
  assert.deepEqual(source.read(retry,'2026-12-20'),{...known,stale:true});
  source.reset();
  const empty = {listRange:async()=>[]};
  source.read(empty,'2026-12-20');
  await flush();
  assert.deepEqual(source.read(empty,'2026-12-20'),{status:'ready',snapshots:[]});
});

test('DOT updates an open summary as historical snapshots arrive during a bulk upload',async()=>{
  const store = fakeStore();
  let changes=0;
  const source = createDotSummarySource({onChange:()=>{changes++;}});
  source.read(store,'2027-01-01');
  store.reads[0].resolve([]);
  store.watches[0].change([]);
  await flush();
  assert.deepEqual(source.read(store,'2027-01-01'),{status:'ready',snapshots:[]});
  const priorChanges = changes;

  const firstDay = report('2026-10-03',3);
  const november = report('2026-11-18',6);
  const december = report('2026-12-12',9);
  store.watches[0].change([firstDay,november,report('2026-10-02',21)]);
  store.watches[0].change([firstDay,november,december]);
  await flush();
  assert.equal(changes,priorChanges+1);
  assert.deepEqual(source.read(store,'2027-01-01'),{status:'ready',snapshots:[firstDay,november,december]});
  assert.equal(store.reads.length,1);
  assert.equal(store.watches.length,1);

  const nextStore = fakeStore();
  assert.deepEqual(source.read(nextStore,'2027-01-02'),{status:'loading',snapshots:[]});
  nextStore.reads[0].resolve([firstDay]);
  nextStore.watches[0].change([november,december]);
  await flush();
  assert.deepEqual(source.read(nextStore,'2027-01-02'),{status:'ready',snapshots:[firstDay,november,december]});
});
