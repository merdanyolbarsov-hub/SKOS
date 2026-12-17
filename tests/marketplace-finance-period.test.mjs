import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import '../marketplace-finance-period.js';
import {applyFinanceReport,makeFinanceReport,planFinanceReportImport,reconcileFinanceReport} from '../marketplace-finance-reports.mjs';

const periodOf = globalThis.marketplaceFinanceReportPeriod;
const scopeOf = globalThis.marketplaceFinanceScope;

test('accounting October is selected from native and legacy report periods',()=>{
  const cases = [
    {per:'2026-10'}, {per:'2026-10-31T23:30:00-05:00'}, {per:'31.10.2026'}, {period:'2026.10'},
    {period:'10.2026'}, {period:'10/2026'}, {period:'Октябрь 2026'}, {period:'2026 окт.'}, {yr:2026,mo:10},
    {year:2026,month:'октября'}, {per:'неизвестно',period:' 2026-10 '}, {per:'',yr:'2026',mo:'10'}
  ];
  for (const row of cases) {
    assert.equal(periodOf(Object.freeze(row)),'2026-10',JSON.stringify(row));
  }
  const rows = [{per:'09.2026',rev:500},{per:'Октябрь 2026',rev:700},{per:'2026-11',rev:900}];
  const byPeriod = rows.filter(row=>periodOf(row)==='2026-10');
  assert.deepEqual(byPeriod,[rows[1]]);
  assert.equal(byPeriod.reduce((total,row)=>total+row.rev,0),700);
});

test('missing, ambiguous and invalid dates stay unassigned',()=>{
  assert.equal(periodOf({per:'31.09.2026'}),'');
  assert.equal(periodOf({per:'10/11/2026'}),'');
  assert.equal(periodOf({period:'2026-02-29'}),'');
  assert.equal(periodOf({period:'2028-02-29'}),'2028-02');
  assert.equal(periodOf({per:'2026-10-31 through 2026-11-01'}),'');
  assert.equal(periodOf({per:'2026-13',yr:2026,mo:0}),'');
  assert.equal(periodOf({yr:'2026'}),'');
  assert.equal(periodOf({per:'2027-01',yr:'2026',mo:'10'}),'2027-01');
});

test('finance scopes resolve stored marketplace, scheme and month spellings',()=>{
  assert.equal(scopeOf.month(1),'01');
  assert.equal(scopeOf.month(' Окт. '),'10');
  assert.equal(scopeOf.month('all'),'ALL');
  assert.equal(scopeOf.month('13'),'13');
  assert.equal(scopeOf.marketplace(' Wildberries '),'WB');
  assert.equal(scopeOf.marketplace('ozon'),'OZON');
  assert.equal(scopeOf.marketplace('Яндекс Маркет'),'YM');
  assert.equal(scopeOf.marketplace('Неизвестная площадка'),'Неизвестная площадка');
  assert.equal(scopeOf.scheme(' fbo '),'FBO');
  assert.equal(scopeOf.scheme('фбс'),'FBS');
  assert.equal(scopeOf.scheme('fby'),'FBY');
  assert.equal(scopeOf.scheme('FBO / FBY'),'FBO');
  assert.equal(scopeOf.scheme('FBM'),'FBM');
  assert.equal(scopeOf.scheme(null),'');
});

test('legal-entity aliases merge wallet IDs and historical names only when unambiguous',()=>{
  const organization = 'ООО «Скос»';
  const resolve = scopeOf.legalEntities([
    {id:'o7',name:organization,dirLabel:'ООО «Скос Плюс»'},
    {id:'o8',name:organization,dirLabel:'ООО «Скос Плюс»'},
    {id:'kerimov',name:'ИП Керимов Сахет',dirLabel:'Общий аккаунт'},
    {id:'another',name:'ИП Другая',dirLabel:'Общий аккаунт'}
  ].map(Object.freeze));
  assert.equal(resolve('o7'),organization);
  assert.equal(resolve('o8'),organization);
  assert.equal(resolve(' ООО  СКОС '),organization);
  assert.equal(resolve('ООО "Скос Плюс"'),organization);
  assert.equal(resolve('ИП Керимов Сахет'),'ИП Керимов Сахет');
  assert.equal(resolve('Общий аккаунт'),'Общий аккаунт');
  assert.equal(resolve('Неизвестный аккаунт'),'Неизвестный аккаунт');
});

test('a legacy October report must be reconciled before API replacement and the canonical lock still applies',()=>{
  const account = {org:'org',market:'WB',store:'fixture'};
  const org = 'ООО Тест';
  const old = {id:'old-oct',per:'31.10.2026',org,mp:'WB',expectedPayout:20};
  const data = {reports:[old],itemSales:[{repId:old.id}],locked:{}};
  const incoming = {report:makeFinanceReport(account,org,'2026-10',[{expectedPayout:25}]),items:[]};
  assert.throws(()=>applyFinanceReport(data,incoming),/уже есть финансовый отчёт/);
  const scope = planFinanceReportImport(data,account,org,'2026-10',{allowReplacement:true,unscoped:true});
  assert.deepEqual(scope.previous,[old]);
  const reconciled = reconcileFinanceReport(incoming,scope.previous);
  assert.equal(reconciled.state,'replaced');
  data.locked['2026-10'] = true;
  assert.throws(()=>applyFinanceReport(data,{...reconciled.finance,report:{...incoming.report,per:'10.2026'}}),/Месяц 2026-10 закрыт/);
  assert.deepEqual(data.reports,[old]);
  delete data.locked['2026-10'];
  applyFinanceReport(data,reconciled.finance);
  assert.deepEqual(data.reports,[incoming.report]);
  assert.deepEqual(data.itemSales,[]);
});

test('the spreadsheet exporter keeps October reports and items when the month column is text',()=>{
  const html = readFileSync(new URL('../tools/transfer-2026.html',import.meta.url),'utf8');
  const code = html.match(/<script type="text\/plain" id="migration-code">([\s\S]+?)<\/script>/)[1];
  const header = Array(37).fill('');
  Object.assign(header,{0:'Oct-ref',1:'Wildberries',2:'ООО Скос',4:'2026-10-01',5:'2026-10-31',6:'10',27:350});
  const item = Array(45).fill('');
  Object.assign(item,{0:'ООО Скос',1:' 10 ',2:'Футболка',3:2,9:350});
  const read = (_book,sheet)=>sheet==='Отчеты маркетплейсов' ? [header] : sheet==='UNIT ВБ' ? [item] : [];
  const {data} = runInNewContext(code+'\nbuildSkos2026File(read)',{read});
  assert.equal(data.reports.length,1);
  assert.equal(data.reports[0].per,'2026-10');
  assert.equal(data.reports[0].rev,350);
  assert.equal(data.reports[0].sQty,2);
  assert.equal(data.itemSales[0].repId,data.reports[0].id);
});
