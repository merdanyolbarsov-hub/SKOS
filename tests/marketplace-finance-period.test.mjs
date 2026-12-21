import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import '../marketplace-finance-period.js';
import {applyFinanceReport,makeFinanceReport,planFinanceReportImport,reconcileFinanceReport} from '../marketplace-finance-reports.mjs';
import {parseSummaryMoney} from '../summary-accounting.mjs';
import organizationArchive from '../organization-archive.js';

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

test('a legacy October report is audited in place and the canonical lock still applies',()=>{
  const account = {org:'org',market:'WB',store:'fixture'};
  const org = 'ООО Тест';
  const old = {id:'old-oct',per:'31.10.2026',org,mp:'WB',expectedPayout:20};
  const data = {reports:[old],itemSales:[{repId:old.id}],locked:{}};
  const incoming = {report:makeFinanceReport(account,org,'2026-10',[{expectedPayout:25}]),items:[]};
  assert.throws(()=>applyFinanceReport(data,incoming),/уже есть финансовый отчёт/);
  const scope = planFinanceReportImport(data,account,org,'2026-10',{allowReplacement:true,unscoped:true,auditProtected:true});
  assert.deepEqual(scope.previous,[old]);
  const reconciled = reconcileFinanceReport(incoming,scope.previous);
  assert.equal(reconciled.state,'review');
  data.locked['2026-10'] = true;
  assert.throws(()=>applyFinanceReport(data,{...incoming,report:{...incoming.report,per:'10.2026'}}),/Месяц 2026-10 закрыт/);
  assert.deepEqual(data.reports,[old]);
  delete data.locked['2026-10'];
  assert.throws(()=>applyFinanceReport(data,incoming),{financeConflict:true});
  assert.deepEqual(data.reports,[old]);
  assert.deepEqual(data.itemSales,[{repId:old.id}]);
});

test('executive report retains localized signed fees and the recorded accrual adjustment',()=>{
  const app = readFileSync(new URL('../app.js',import.meta.url),'utf8');
  const read = runInNewContext('const reportDocumentAmounts = row=>row.marketDocumentAmounts || {};'+
    app.slice(app.indexOf('  const executiveAmount'),app.indexOf('  function executiveReportCosts'))+
    '\nexecutiveReportMoney',{window:{skosSummaryPeriod:{parseSummaryMoney}}});
  const report = {mp:'OZON',rev:'1\u202f000,01',ret:'−60,03',com:'208,04',log:'60,06',ads:'−20,00',
    expectedPayout:'760,72',commission:'200',sQty:'1 222',rQty:'−2'};
  const row = read(report);
  assert.equal(row.net,100001);
  assert.equal(row.gross,106004);
  assert.equal(row.returned,6003);
  assert.equal(row.fees,24810);
  assert.equal(row.ads,-2000);
  assert.equal(row.commissionServices,20804);
  assert.equal(row.commission,20000);
  assert.equal(row.payout,76072);
  assert.equal(row.adjustments,881);
  assert.equal(row.soldUnits,1222);
  assert.equal(row.returnUnits,2);
  const inferred = read({...report,expectedPayout:null});
  assert.equal(inferred.payout,75191);
  assert.equal(inferred.payoutComputed,true);
  assert.equal(read({...report,expectedPayout:null,log:null}).payout,null);
  const split = {...report,com:null,expectedPayout:null,storage:5,penalties:0,otherExpenses:-1};
  assert.equal(read(split).commissionServices,20400);
  assert.equal(read(split).payout,75595);
  const subtotal = read({...split,otherExpenses:null});
  assert.equal(subtotal.commissionServices,20500);
  assert.equal(subtotal.feesIncomplete,true);
  assert.equal(subtotal.payout,null);
  const documented = read({...report,rev:1025,ret:80,marketDocumentAmounts:{compensation:25}},900);
  assert.equal(documented.net,100000);
  assert.equal(documented.gross,108000);
  assert.equal(documented.compensation,2500);
  const salesAndReturns = read({...report,rev:1000,ret:80,marketDocumentAmounts:{revenue:700,grossSales:950,returns:100}});
  assert.equal(salesAndReturns.gross,95000);
  assert.equal(salesAndReturns.net,85000);
  assert.equal(salesAndReturns.payout,76072);
  const otherPayout = read({...report,expectedPayout:550});
  assert.equal(otherPayout.net,row.net);
  assert.notEqual(otherPayout.adjustments,row.adjustments);
});

test('the financial reader uses the archived record once and retains its provisional amounts',()=>{
  const app = readFileSync(new URL('../app.js',import.meta.url),'utf8');
  const section = (start,end)=>app.slice(app.indexOf(start),app.indexOf(end,app.indexOf(start)+start.length));
  const org = 'ООО Скос';
  const archive = {id:'archive',org,mp:'Ozon',per:'Октябрь 2026',source:'sheets-2026',rev:100,expectedPayout:90};
  const overlapping = {id:'old-api',org,mp:'OZON',per:'2026-10',source:'marketplace-api',rev:110,marketplaceShop:'one'};
  const separate = {...overlapping,id:'other-org',org:'Другая компания',marketplaceShop:'two'};
  const window = {
    db:{reports:[overlapping,archive,separate],orgs:[{name:org},{name:separate.org}]},
    marketplaceFinanceScope:scopeOf,reportPeriod:periodOf,today:()=>'2026-12-18',stockMonthEnd:month=>month+'-31',
    directoryRows:()=>[],num:value=>Number(value)||0,
    marketplaceReportFinance:()=>({discounts:0,ads:0,com:0}),
    marketplaceReportAvailability:()=> (_year,_month,_org,_market,reports)=>{
      const rows = reports.map(report=>({key:JSON.stringify([periodOf(report),report.org,report.mp]),
        name:report.org,period:periodOf(report),mp:report.mp,reports:[report],missing:0}));
      return {rows,available:Boolean(rows.length)};
    }
  };
  const declarations = `const marketplaceNames = new Map(['OZON'].map(market=>[market,market]));
    const directorReportKey = (...values)=>JSON.stringify(values);
    const isAccountingMonth = month=>/^[0-9]{4}-[0-9]{2}$/.test(month);
    const hasReportPayout = ()=>false;
    const executiveAmount = value=>value==null ? null : value*100;
    const closedReportSales = report=>({net:report.rev*100});
    const reportDocumentAmounts = ()=>({});
    const executiveReportCosts = ()=>()=>({incomplete:false});
    const directorReportChecks = (_reports,_year,_month,_org,_market,coverage)=>coverage.rows.map(row=>({
      ...row,status:row.reports[0].id==='archive' ? 'attention' : 'loaded',notes:'Сверка начисления'
    }));
    const summaryRow = (year,month,market,read,coverage,_cost,readSales)=>{
      const reports = read(year,month,market);
      return {ids:reports.map(report=>report.id),net:reports.reduce((sum,report)=>sum+readSales(report).net/100,0),
        coverage:coverage(year,month,market,reports)};
    };
  `;
  const read = runInNewContext(declarations+
    section('  function filterMarketplaceReports','  const isHistoricalWb')+
    section('  function executiveReportMoney','  function executiveReportCosts')+
    section('  const activeFinanceOwner','  function periodOrgCharges')+
    section('  function createExecutiveFinance','  window.createExecutiveFinanceReader')+
    `\n(registryHistoryFrom,includeArchived=false)=>createExecutiveFinance({org:'ALL',scheme:'ALL',registryHistoryFrom,includeArchived}).raw('2026','10','OZON')`,{window});
  const raw = read('');
  assert.deepEqual(Array.from(raw.ids),['archive','other-org']);
  assert.equal(raw.net,210);
  assert.equal(raw.coverage.registryReports,1);
  assert.equal(raw.coverage.apiReports,1);
  assert.equal(raw.coverage.reportReview,1);
  assert.equal(raw.coverage.financePending,false);
  assert.equal(read('2026-10-21').net,210);
  const old = read('2026-11-01');
  assert.deepEqual(Array.from(old.ids),['archive']);
  assert.equal(old.net,100);
  assert.equal(old.coverage.apiReports,0);
  window.skosOrganizationArchive = organizationArchive;
  assert.deepEqual(Array.from(read('').ids),['archive']);
  assert.deepEqual(Array.from(read('',true).ids),['archive','other-org']);
  assert.deepEqual(window.db.reports,[overlapping,archive,separate]);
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
