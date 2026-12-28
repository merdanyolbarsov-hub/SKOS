import test from 'node:test';
import assert from 'node:assert/strict';
import {explainLabel,searchGlossary,glossary} from '../metric-glossary.mjs';
test('all glossary entries have complete plain-language sections and unique IDs',()=>{
 assert.ok(glossary.length>=100);
 assert.equal(new Set(glossary.map(x=>x.id)).size,glossary.length);
 for(const x of glossary)for(const k of ['title','meaning','formula','example','important'])assert.equal(typeof x[k],'string',x.id+' '+k);
});
test('ABC distinct denominators reproduce the requested product example',()=>{
 const all=explainLabel('Выкуп\n от всех','abc'),closed=explainLabel('Выкуп от закрытых','abc');
 assert.equal(all.id,'buyout-all');assert.equal(closed.id,'buyout-closed');
 assert.match(all.example,/30,9%/);assert.match(closed.example,/41,5%/);
 assert.equal((3487/11284*100).toFixed(1),'30.9');
 assert.equal((3487/(3487+4683+226)*100).toFixed(1),'41.5');
 assert.match(closed.meaning,/не считаем/);
});
test('ambiguous labels use their specific section, and unknown text is not guessed',()=>{
 assert.equal(explainLabel('Результат до налогов','opiu').id,'profit-before-tax');
 assert.equal(explainLabel('Результат до налогов','unit').id,'contribution');
 assert.equal(explainLabel('Доля (%)','balance').id,'balance-share');
 assert.equal(explainLabel('Доля, %','abc').id,'ratio-share');
 assert.equal(explainLabel('B','dash'),null);
 assert.equal(explainLabel('Выплачено','dds').id,'paid-dds');
 assert.equal(explainLabel('Статья','balance').id,'balance-item');
 assert.equal(explainLabel('Статья','exp').id,'expense-item');
 assert.equal(explainLabel('SKU 123456','abc'),null);
 assert.equal(explainLabel('Галочка неизвестного показателя','dash'),null);
});
test('coverage of common labels across each operational section',()=>{
 const cases=[['Заказы по нашей цене','dash','seller-price'],['Подтверждённый выкуп','dash','net-buyout'],['Возврат после выкупа','sales-process','return-after'],['Начислено к выплате','dash','accrual'],['Начислено после услуг','unit','accrual'],['Себестоимость, ₽/шт.','unit','cogs'],['Курс месяца · ₽ за USD','sku','rate-usd'],['📦 Доступно на нашем складе РФ','finished','fbs'],['Остатки на МП (FBO)','fbo','fbo'],['Расчётные налоги','opiu','tax'],['Сырьё','balance','raw-stock'],['Входящее сальдо исходной базы','dds','balance-open'],['Отправлено площадкой','dash','sent'],['Налог с прибыли','exp','tax-profit']];
 for(const [label,c,id] of cases)assert.equal(explainLabel(label,c)?.id,id,label);
 assert.ok(searchGlossary('выкуп от закрытых').some(x=>x.id==='buyout-closed'));
 assert.ok(searchGlossary('логистика').length>2);
});
