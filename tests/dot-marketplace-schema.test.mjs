import assert from 'node:assert/strict';
import test from 'node:test';
import schema from '../dot-marketplace-schema.js';

const ozon = {mp:'OZON',org:'ООО «Скос»'};
const wb = {mp:'WB',org:'ИП Керимов'};
const row = (scope=ozon,values={orders:5})=>({...scope,values});

test('structured DOT encoding is deterministic and preserves independently confirmed fields and corrections',()=>{
  const ordered = row({...ozon,shop:'17',scheme:'FBS'},
    {receivedPayout:0,orders:0,sQty:5,rQty:9,rev:23.45,ret:10,com:-0.15,log:12,adv:0,cogs:-3.25,pay:-7,
      storage:1,other:-1,tax:-3,operatingExpenses:1,taxPaid:41.2,penalties:-1.05,payoutAdjustments:-4});
  ordered.returnReasons = [{reason:' Не подошёл  размер ',qty:2},{reason:'Брак',qty:1},{reason:'Брак',qty:2}];
  const input = [row(wb),ordered];
  const payload = schema.normalize(input);
  const reordered = [ordered,{values:{orders:5},...wb}];
  assert.equal(schema.encode(input),schema.encode({version:1,rows:reordered}));
  assert.deepEqual(schema.decode(schema.encode(payload)),payload);
  assert.equal(payload.rows[0].values.orders,0);
  assert.equal(payload.rows[0].values.receivedPayout,0);
  assert.equal(payload.rows[0].values.cogs,-3.25);
  assert.equal(payload.rows[0].values.rQty,9);
  assert.deepEqual(payload.rows[0].returnReasons,[{reason:'Брак',qty:3},{reason:'Не подошёл размер',qty:2}]);
  assert.equal(Object.hasOwn(payload.rows[0].values,'orderedUnits'),false);
});

test('only declared typed DOT envelopes are decoded, and malformed information never becomes accounting',()=>{
  assert.equal(schema.decode('Произвольный ранее сохранённый текст'),null);
  assert.equal(schema.decode(JSON.stringify(schema.normalize([row()]))),null);
  assert.equal(schema.decode('{"type":"skos-dot-marketplace","version":2,"rows":[]}'),null);
  assert.equal(schema.decode('{"type":"skos-dot-marketplace","version":1,"rows":[null]}'),null);
  for (const invalid of [
    [row({...ozon,mp:'Ozon'})],[row({...ozon,shop:123})],[row({...ozon,scheme:'FBY'})],
    [row(ozon,{orders:'1'})],[row(ozon,{orders:1.1})],[row(ozon,{sQty:-1})],[row(ozon,{rev:Infinity})],
    [row(ozon,{cogs:1.001})],[row(ozon,{ret:-10})],[row(ozon,{unlisted:10})],[row(ozon,{})],
    [{...row(),returnReasons:[{reason:'Брак',qty:1}]}],
    [{...row(ozon,{rQty:1}),returnReasons:[{reason:'Брак',qty:2}]}],
    [{...row(ozon,{rQty:2}),returnReasons:[{reason:'Брак',qty:'1'}]}],new Array(1)
  ]) assert.throws(()=>schema.normalize(invalid),{status:400,code:'dot-report-payload'});
});

test('structured DOT rejects only scopes that can count the same marketplace and legal entity twice',()=>{
  const fbo = row({...ozon,shop:'37',scheme:'FBO'});
  const fbs = row({...ozon,shop:'37',scheme:'FBS'});
  const otherShop = row({...ozon,shop:'41',scheme:'FBO'});
  const otherOrg = row({...ozon,org:'ИП Керимов'});
  assert.equal(schema.normalize([fbo,fbs,otherShop,otherOrg,row(wb)]).rows.length,5);
  assert.throws(()=>schema.normalize([row(),fbo]),/пересекаются/);
  assert.throws(()=>schema.normalize([fbo,row({...ozon,scheme:'FBO'})]),/пересекаются/);
  assert.throws(()=>schema.normalize([fbo,row({...ozon,shop:'37'})]),/пересекаются/);
  assert.throws(()=>schema.normalize([fbo,row({...ozon,org:' ооо Скос ',shop:'037',scheme:'FBO'})]),/пересекаются/);
  assert.equal(schema.normalize([row({...ozon,scheme:'FBO'}),fbs]).rows.length,2);
  assert.equal(schema.normalize([row({...ozon,shop:'37'}),otherShop]).rows.length,2);
});
