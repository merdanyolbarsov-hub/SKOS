import test from 'node:test';
import assert from 'node:assert/strict';
import versions from '../skos-cloud-versions.js';

test('daily rolls at Moscow midnight; weekly is Monday; monthly can change independently',()=>{
  assert.deepEqual(versions.periods(new Date('2026-11-30T20:59:59Z')),{
    daily:'2026-11-30',weekly:'2026-11-30',monthly:'2026-11'
  });
  assert.deepEqual(versions.checkpointPlan({daily:'2026-11-30',weekly:'2026-11-30',monthly:'2026-11'},new Date('2026-11-30T21:00:00Z')),[
    ['daily','2026-12-01'],['monthly','2026-12']
  ]);
  assert.equal(versions.periods(new Date('2026-12-06T21:00:00Z')).weekly,'2026-12-07');
});
test('portable backup omits credentials and dangerous keys while preserving business rows',()=>{
  const snapshot = JSON.parse('{"schema":1,"data":{"orgs":[{"id":"o7","name":"ООО"}],"erp":{"api_Key":"key","access-token":"secret","clientId":"seller","__proto__":{"unsafe":1},"nested":[{"authorization":"Bearer secret","orderId":"10"}]}}}');
  assert.deepEqual(versions.portable(snapshot),{schema:1,data:{orgs:[{id:'o7',name:'ООО'}],erp:{clientId:'seller',nested:[{orderId:'10'}]}}});
  assert.equal(snapshot.data.erp['access-token'],'secret');
});
test('validate portable refuses missing sections and strips transport metadata',()=>{
  const data = {orgs:[{id:'1'}],skus:[],reports:[],itemSales:[],dds:[]};
  const snapshot = {schema:1,data,folderNames:{'1':'А'},portableBackup:{dot:{status:'not-exported'}}};
  assert.deepEqual(versions.validatePortable(snapshot),{schema:1,data,folderNames:{'1':'А'}});
  assert.throws(()=>versions.validatePortable({schema:1,data:{...data,reports:undefined}}));
  assert.throws(()=>versions.validatePortable({schema:1,data:{...data,orgs:[7]}}));
  assert.deepEqual(versions.backupInfo({data:{...data,erp:{taxDebts:[1,2],taxCash:{}}}}),
    {bytes:new Blob([JSON.stringify({data:{...data,erp:{taxDebts:[1,2],taxCash:{}}}})]).size,groups:6,rows:3});
});

test('intentional reset preserves catalog and cost configuration, clears financial journals without mutating input',()=>{
  const snapshot={schema:1,data:{orgs:[{id:'o7'}],skus:[{id:'sku',usd:5}],dds:[{id:'dds'}],
    reports:[{id:'r'}],itemSales:[{id:'i'}],taxes:[{id:'t'}],expenses:[{id:'e'}],initBalances:{o7:5},
    erp:{materials:[{name:'m',initQty:10,initUsd:3}],staffList:[{name:'n',initDebt:5}],
      inventoryCosts:[{price:7}],modelRubCosts:{sku:[{rub:3}]},payrollOps:[{id:1}],marketplaceConnections:[{org:'o7'}],
      marketplaceApi:{accounts:{o7:{orders:[1]}},revision:'1'}}},folderNames:{sku:'a'}};
  const next=versions.prepareAccountingReset(snapshot);
  assert.deepEqual(next.data.dds,[]);assert.deepEqual(next.data.reports,[]);
  assert.deepEqual(next.data.erp.inventoryCosts,snapshot.data.erp.inventoryCosts);
  assert.deepEqual(next.data.erp.modelRubCosts,snapshot.data.erp.modelRubCosts);
  assert.deepEqual(next.data.erp.marketplaceConnections,snapshot.data.erp.marketplaceConnections);
  assert.equal(next.data.erp.materials[0].initQty,0);assert.equal(next.data.erp.materials[0].initUsd,3);
  assert.equal(next.data.erp.staffList[0].initDebt,0);assert.deepEqual(next.data.erp.marketplaceApi.accounts,{});
  assert.equal(snapshot.data.dds.length,1);assert.equal(snapshot.data.erp.materials[0].initQty,10);
  assert.throws(()=>versions.prepareAccountingReset({...snapshot,data:{...snapshot.data,unknown:[1]}}),/Нужна проверка/);
});
