import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createWbStatusLoader} from '../marketplace-wb-status.mjs';
import worker from '../cloudflare-wb-worker.js';

const today = '2026-12-12';
const task = {month:'2026-12',from:'2026-12-01',through:today};
const account = {market:'WB',org:'seller',token:'wb'};
const config = {proxy:'https://relay.example',relayKey:'relay'};

function fromRelay(answer) {
  let clock = 0;
  return createWbStatusLoader(config,{
    now:()=>clock,
    wait:async ms=>{clock+=ms;},
    retries:0,
    fetcher:async (_,options)=>Response.json(answer(JSON.parse(options.body)))
  });
}

test('WB accepts a single feed page and a terminal FBS page without cursors',async ()=>{
  const cursor = '91007199254740993';
  const loader = fromRelay(({operation,params,body})=>{
    if (operation==='wb-order-feed') return {data:{orders:[{srid:'1',createdAt:'2026-12-07',status:'return'}]}};
    if (operation==='wb-fbs-orders') {
      if (params.next===0) return {next:cursor,orders:[{id:'2',rid:'2',createdAt:'2026-12-05',deliveryType:'fbs'}]};
      assert.equal(params.next,cursor);
      return {orders:[]};
    }
    assert.equal(operation,'wb-fbs-status');
    assert.deepEqual(body.orders,[2]);
    return {orders:[{id:'2',wbStatus:'sold'}]};
  });
  const result = await loader.load(account,task,today);
  assert.deepEqual(result.issues,[]);
  assert.deepEqual(result.months[task.month].facts.map(row=>[row.id,row.sold,row.returned]),[['2',1,null],['1',1,1]]);
});

test('WB maps the explicit defective-return status separately from ordinary returns and cancellations',async ()=>{
  const feed = (id,status,cancelType)=>({srid:id,createdAt:'2026-12-07',status,cancelType,isMp:false});
  const loader = fromRelay(({operation})=>operation==='wb-order-feed' ? {data:{orders:[
    feed('a','returnDefective'),feed('b','return'),feed('c','cancel','receipt')
  ]}} : {orders:[]});
  const result = await loader.load(account,task,today);
  const records = result.months[task.month].facts;
  assert.equal(records[0].returnReason,'Возврат по браку');
  assert.equal(records[0].returned,1);
  assert.equal(records[1].returned,1);
  assert.equal(records[2].refused,1);
  assert.ok(records.slice(1).every(record=>!Object.hasOwn(record,'returnReason')));
});

test('WB pins every feed request to the first snapshot and compares equivalent timestamps',async ()=>{
  const order = id=>({srid:String(id),createdAt:'2026-12-05',status:'buyout'});
  const first = '2026-12-12T14:00:00.123000+03:00';
  const loader = fromRelay(({operation,body})=>{
    if (operation!=='wb-order-feed') return {orders:[],next:0};
    if (body.pagination.offset===0) {
      return {data:{snapshotTime:first,orders:Array.from({length:1000},(_,i)=>order(i+1))}};
    }
    assert.deepEqual(body.pagination,{offset:1000,limit:1000,snapshotTime:first});
    return {data:{snapshotTime:'2026-12-12T11:00:00.123Z',orders:[order(1001)]}};
  });
  const result = await loader.load(account,task,today);
  assert.deepEqual(result.issues,[]);
  assert.equal(result.months[task.month].facts.length,1001);
});

test('WB keeps open orders and distinguishes certified pre-dispatch cancellations from refusals',async ()=>{
  const date = '2026-12-05';
  const feed = (srid,status,cancelType,isMp = false)=>({srid,status,cancelType,isMp,createdAt:date});
  const fbs = new Map([
    ['fbs-active','ready_for_pickup'],
    ['fbs-before-assembly','declined_by_client'],
    ['fbs-generic-cancel','canceled'],
    ['fbs-status-conflict','declined_by_client'],
    ['fbs-sale-conflict','sold']
  ]);
  const tasks = [...fbs.keys()].map((rid,index)=>({id:index+1,rid,createdAt:date,deliveryType:'fbs'}));
  const loader = fromRelay(({operation,body})=>{
    if (operation==='wb-order-feed') return {data:{orders:[
      feed('fbo-active','created'),
      feed('fbo-before-receipt','cancel','app'),
      feed('fbo-expired','cancel','expire'),
      feed('fbs-before-assembly','cancel','app',true),
      feed('fbs-status-conflict','created',null,true),
      feed('fbs-sale-conflict','created',null,true),
      feed('unknown','other')
    ]}};
    if (operation==='wb-fbs-orders') return {orders:tasks,next:0};
    assert.equal(operation,'wb-fbs-status');
    return {orders:body.orders.map(id=>({id,wbStatus:fbs.get(tasks[id-1].rid)}))};
  });
  const result = await loader.load(account,task,today);
  assert.deepEqual(result.issues,[]);
  const facts = Object.fromEntries(result.months[task.month].facts.map(({id,open,preDispatch,refused,sold,returned})=>
    [id,[open,preDispatch,refused,sold,returned]]));
  assert.deepEqual(facts,{
    'fbs-active':[1,0,null,null,null],
    'fbs-before-assembly':[0,1,0,0,0],
    'fbs-generic-cancel':[0,null,null,null,null],
    'fbs-status-conflict':[null,null,0,0,0],
    'fbs-sale-conflict':[null,null,0,1,null],
    'fbo-active':[1,0,null,null,null],
    'fbo-before-receipt':[0,null,0,0,0],
    'fbo-expired':[0,0,1,0,0]
  });
});

test('the WB Worker round-trips an archive cursor larger than the safe integer range',async t=>{
  const cursor = '91007199254740993';
  t.mock.method(globalThis,'fetch',async url=>{
    const next = new URL(url).searchParams.get('next');
    if (next==='0') return new Response('{"next":'+cursor+',"orders":[]}');
    assert.equal(next,cursor);
    return new Response('{"orders":[]}');
  });
  async function request(next) {
    const response = await worker.fetch(new Request('https://relay.example',{
      method:'POST',headers:{Origin:'https://merdanyolbarsov-hub.github.io','X-SKOS-Relay-Key':'relay'},
      body:JSON.stringify({operation:'wb-fbs-archive',token:'wb',params:{next,month:8,year:2026,limit:1000}})
    }),{SKOS_RELAY_KEY:'relay'});
    assert.equal(response.status,200);
    return response.json();
  }
  assert.deepEqual(await request(0),{next:cursor,orders:[]});
  assert.deepEqual(await request(cursor),{orders:[]});
});
