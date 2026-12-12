import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import worker from '../cloudflare-worker.js';
import {addWbStatusRoutes,addYandexFinanceRoutes} from '../tools/update-ozon-worker.mjs';

test('the common Worker requires its key and forwards validated WB status requests',async t=>{
  const requests = [];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    requests.push({url:String(url),method:options.method,body:options.body});
    return Response.json({orders:[{id:42,wbStatus:'sold',phone:'private'}]});
  });
  const send = (key,orders)=>worker.fetch(new Request('https://relay.example',{
    method:'POST',headers:{Origin:'https://merdanyolbarsov-hub.github.io','X-SKOS-Relay-Key':key},
    body:JSON.stringify({operation:'wb-fbs-status',token:'wb',body:{orders}})
  }),{SKOS_RELAY_KEY:'relay'});
  assert.equal((await send('wrong',[42])).status,401);
  assert.equal((await send('relay',[0])).status,400);
  assert.deepEqual(await (await send('relay',[42])).json(),{orders:[{id:42,wbStatus:'sold'}]});
  assert.deepEqual(requests,[{
    url:'https://marketplace-api.wildberries.ru/api/v3/orders/status',method:'POST',body:'{"orders":[42]}'
  }]);
});

test('the deployment adds WB status handling without replacing previous common Worker routes',async ()=>{
  const current = await readFile(new URL('../cloudflare-worker.js',import.meta.url),'utf8');
  const previous = current.replace("import wbStatusWorker from './cloudflare-wb-worker.js';\n",'')
    .replace(/      if \(operation==='wb-order-feed'.*?\n.*?wbStatusWorker\.fetch.*?\n      \}\n/s,'');
  const {source,added} = addWbStatusRoutes(previous);
  assert.equal(added.length,4);
  assert.ok(source.includes("'ozon-fbs'") && source.includes("'ym-netting'"));
  assert.ok(source.includes('return wbStatusWorker.fetch('));
  assert.deepEqual(addWbStatusRoutes(source),{source,added:[]});
});

test('the payments route can be added to a Worker that already serves Yandex order report generation',async ()=>{
  const current = await readFile(new URL('../cloudflare-worker.js',import.meta.url),'utf8');
  const previous = current.replace(/^ *'ym-netting':.*\n/m,'');
  const {source,added} = addYandexFinanceRoutes(previous);
  assert.deepEqual(added,['ym-netting']);
  assert.match(source,/united-netting\/generate\?format=FILE&language=RU/);
  assert.deepEqual(addYandexFinanceRoutes(source),{source,added:[]});
});
