import assert from 'node:assert/strict';
import {test} from 'node:test';
import '../marketplace-finance-period.js';
import '../summary-marketplace.js';

const {normalizeMarketplace,recordMarketplace,legalEntities,shopParts} = globalThis.skosSummaryMarketplace;

test('the Summary filter and report/cache projections use the same marketplace codes',()=>{
  const spellings = {
    WB:['wb','WB','Wildberries','wildberries','ВБ','Вайлдберриз'],
    OZON:['ozon','Ozon','OZON','Озон'],
    YM:['ym','YM','yandex','Yandex','ЯМ','Яндекс Маркет','Yandex Market','Яндекс.Маркет']
  };
  for (const [market,aliases] of Object.entries(spellings)) for (const alias of aliases) {
    assert.equal(normalizeMarketplace(alias),market);
    for (const field of ['marketplace','mp','platform','market','source']) {
      assert.equal(recordMarketplace(Object.freeze({[field]:alias})),market);
    }
  }
  assert.equal(normalizeMarketplace('all'),'ALL');
  for (const source of ['manual','ALL','marketplace-api','marketplace-csv']) assert.equal(recordMarketplace({source}),'');
  assert.equal(recordMarketplace({mp:'old code',platform:'yandex',source:'manual'}),'YM');
  assert.equal(recordMarketplace({market:'WB',platform:'yandex'},'market'),'WB');
  assert.equal(recordMarketplace({marketplaceShop:'["o7","yandex",124]'}),'YM');
  assert.deepEqual(shopParts('["o7","yandex",124]'),['o7','YM','124']);
  assert.equal(recordMarketplace({org:'ООО «Скос» (Ozon)'}),'OZON');
  assert.equal(recordMarketplace({marketplaceShop:'[broken'}),'');
});

test('a cabinet suffix resolves to a known legal entity for its own platform only',()=>{
  const company = 'ООО «Скос»';
  const resolve = legalEntities([
    {id:'o7',name:company,dirLabel:'ООО Скос Групп'},
    {id:'wb-company',name:'ООО «Скос» (WB)'},
    {id:'other-id',name:'ООО Другой',dirLabel:'Общий аккаунт'},
    {id:'different-id',name:'ООО Третий',dirLabel:'Общий аккаунт'}
  ]);
  assert.equal(resolve('o7'),company);
  assert.equal(resolve('ооо "скос" (Ozon)','OZON'),company);
  assert.equal(resolve('ООО Скос Групп (Яндекс Маркет)','YM'),company);
  assert.equal(resolve('ООО «Скос» (Ozon)','WB'),'ООО «Скос» (Ozon)');
  assert.equal(resolve('ООО «Скос» (WB)','WB'),'ООО «Скос» (WB)');
  assert.equal(resolve('ИП Другой (Ozon)','OZON'),'ИП Другой (Ozon)');
  assert.equal(resolve('Общий аккаунт (Ozon)','OZON'),'Общий аккаунт (Ozon)');
});
