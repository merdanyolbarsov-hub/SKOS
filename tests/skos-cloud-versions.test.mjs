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
