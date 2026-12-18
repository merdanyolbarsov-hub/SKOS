import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applyFinanceReport,financeReportCovered,makeFinanceReport,planFinanceReportImport,reconcileFinanceReport,scopeYandexFinanceTables} from '../marketplace-finance-reports.mjs';
import {wbFinanceTable} from '../marketplace-finance-tables.mjs';
import {ozonAccrualTable} from '../marketplace-ozon-finance.mjs';

const ym = {market:'YM',org:'o1',store:'42'};
const ozon = {market:'OZON',org:'o1',store:'17'};
const org = 'ООО Магазин';
const period = '2026-11';

test('the report and its sales are replaced by cabinet and month',()=>{
  const old = {id:'other',mp:'OZON',org,per:period};
  const db = {reports:[old],itemSales:[{repId:old.id}]};
  const first = makeFinanceReport(ym,org,period,[{rev:100,cogs:30},{log:10,expectedPayout:85}]);
  const second = makeFinanceReport(ym,org,period,[{rev:110,cogs:35},{log:10,expectedPayout:95}]);
  assert.equal(first.id,second.id);
  applyFinanceReport(db,{report:first,items:[{repId:first.id,rev:100}]});
  applyFinanceReport(db,{report:second,items:[{repId:second.id,rev:110}]});
  assert.deepEqual(db.reports,[second,old]);
  assert.deepEqual(db.itemSales,[{repId:old.id},{repId:second.id,rev:110}]);
  assert.equal(second.expectedPayout,95);
});

test('a closed month, existing rollup or edited report survives an API retry',()=>{
  const report = makeFinanceReport(ym,org,period,[{rev:110}]);
  const older = {id:'legacy',mp:'YM',org,yr:2026,mo:11};
  const data = {reports:[older],itemSales:[]};
  assert.equal(financeReportCovered(data,ym,org,period),true);
  assert.throws(()=>applyFinanceReport(data,{report,items:[]}),/уже есть/);
  assert.throws(()=>applyFinanceReport({locked:{[period]:true}},{report,items:[]}),/закрыт/);
  assert.throws(()=>applyFinanceReport({reports:[{...report,apiEdited:true}]},{report,items:[]}),/уже есть/);
  assert.deepEqual(data.reports,[older]);
});

test('WB finance uses the current API field names for barcode, logistics, commission and loyalty',()=>{
  const [head,row] = wbFinanceTable([{sellerOperName:'Продажа',quantity:2,retailAmount:'100',forPay:'80',
    vendorCode:'SKU',sku:'0000000123',deliveryService:'15',paidStorage:'2',vw:'11',vwNds:'2.2',
    cashbackAmount:'3',cashbackDiscount:'4',cashbackCommissionChange:'5',currency:'RUB'}]);
  const record = Object.fromEntries(head.map((name,i)=>[name,row[i]]));
  assert.equal(record['баркод'],'0000000123');
  assert.equal(record['хранение'],'2');
  assert.equal(record['вознаграждение вайлдберриз вв без ндс'],'11');
  assert.equal(record['компенсация скидки по программе лояльности'],'4');
  assert.equal(record['сумма баллов удержанных по программе лояльности'],'3');
  assert.throws(()=>wbFinanceTable([{sellerOperName:'Продажа',retailAmount:'100'}]),/отсутствуют/);
});

test('Ozon parses a sale and a service only if their components match the API total',()=>{
  const money = amount=>({amount,currency:'RUB'});
  const posting = {accrued_category:'POSTING',date:'2026-11-12',accrual_id:'15',unit_number:'P',
    posting:{products:[{sku:'42',commission:{sale_amount:money('200'),commission:money('-30')},
      delivery:{services:[{type_id:7,accrued:money('-15')}]}}]},total_amount:money('155')};
  const fees = {accrued_category:'NON_ITEM',date:'2026-11-14',accrual_id:'16',
    non_item_fee:{type_id:8,accrued:money('-5')},total_amount:money('-5')};
  const types = [{id:7,name:'Доставка'},{id:8,description:'Хранение'}];
  const [,sale,commission,shipping,storage] = ozonAccrualTable([posting,fees],types);
  assert.deepEqual([sale[2],commission[2],shipping[2],storage[2]],['200.00','-30.00','-15.00','-5.00']);
  assert.throws(()=>ozonAccrualTable([{...posting,total_amount:money('156')}],types),/не сходится/);
  assert.throws(()=>ozonAccrualTable([fees],[]),/неизвестным типом/);
});

test('Yandex multi-store reports only include the requested shop and its linked service rows',()=>{
  const orders = {
    layout:{columns:new Map([['номер заказа',0],['id магазинов',1]]),lineIndex:0},
    rows:[['Заказ','Магазин'],['a','42'],['b','99']]
  };
  const services = {
    layout:{columns:new Map([['номер заказа',0]]),lineIndex:0},
    rows:[['Заказ','Логистика'],['a','21.00'],['b','500.00']]
  };
  const [scopedOrders,scopedServices] = scopeYandexFinanceTables([orders,services],42);
  assert.deepEqual(scopedOrders.rows,[orders.rows[0],orders.rows[1]]);
  assert.deepEqual(scopedServices.rows,[services.rows[0],services.rows[1]]);
  assert.throws(()=>scopeYandexFinanceTables([orders,services],600),/нет ID магазина 600/);
  assert.throws(()=>scopeYandexFinanceTables([orders,{...services,rows:[...services.rows,['unknown','15']]}],42),
    /без однозначной привязки/);
});

test('a discrepancy preserves the archived report and its item rows',()=>{
  const manual = {id:'manual',mp:'YM',org,per:period,expectedPayout:80};
  const unaffected = {id:'other',mp:'OZON',org,per:period};
  const db = {reports:[manual,unaffected],itemSales:[{repId:manual.id},{repId:unaffected.id}]};
  const plan = planFinanceReportImport(db,ym,org,period,{allowReplacement:true,unscoped:true,auditProtected:true});
  assert.deepEqual(plan,{blocked:false,previous:[manual],auditOnly:true});
  const report = makeFinanceReport(ym,org,period,[{rev:100,expectedPayout:95}]);
  const incoming = {report,items:[{repId:report.id}]};
  assert.deepEqual(reconcileFinanceReport(incoming,plan.previous),
    {finance:null,state:'review',payout:{saved:8000,api:9500}});
  const checkpoint = {...incoming,replaces:[{id:manual.id,fingerprint:'stale'}]};
  assert.throws(()=>applyFinanceReport(db,checkpoint),{financeConflict:true});
  assert.throws(()=>applyFinanceReport({reports:[unaffected]},checkpoint),{financeConflict:true});
  assert.deepEqual(db.reports,[manual,unaffected]);
  assert.deepEqual(db.itemSales,[{repId:manual.id},{repId:unaffected.id}]);
});

test('an Ozon accrual total with zero quantities cannot replace verified item detail',()=>{
  const previous = {id:'manual-ozon',mp:'OZON',org,per:period,rev:200,ret:50,expectedPayout:170,cogs:90};
  const item = {repId:previous.id,sQty:5,rQty:1,cogs:90};
  const data = {reports:[previous],itemSales:[item]};
  const report = makeFinanceReport(ozon,org,period,[{rev:220,ret:50,expectedPayout:190,sQty:0,rQty:0,cogs:0}]);
  const incoming = {report,items:[{repId:report.id,rev:220,sQty:0,rQty:0}]};
  assert.equal(reconcileFinanceReport(incoming,[previous]).state,'review');
  assert.throws(()=>applyFinanceReport(data,incoming),{financeConflict:true});
  assert.deepEqual(data,{reports:[previous],itemSales:[item]});
});

test('an Ozon report with booked cost survives a quantity-free refresh even without item rows',()=>{
  const previous = makeFinanceReport(ozon,org,period,[{rev:200,ret:50,expectedPayout:170,cogs:90}]);
  const data = {reports:[previous]};
  const report = {...previous,rev:220,expectedPayout:190,cogs:0};
  assert.throws(()=>applyFinanceReport(data,{report,items:[]}),{financeConflict:true});
  assert.deepEqual(data,{reports:[previous]});
});

test('an Ozon API refresh keeps sales and return quantities until the new detail is complete',()=>{
  const previous = makeFinanceReport(ozon,org,period,[{rev:200,ret:50,expectedPayout:170,sQty:5,rQty:1,cogs:90}]);
  const item = {repId:previous.id,sQty:5,rQty:1,cogs:90};
  const data = {reports:[previous],itemSales:[item]};
  const report = makeFinanceReport(ozon,org,period,[{rev:220,ret:50,expectedPayout:190,sQty:6,rQty:1,cogs:110}]);
  const partial = {repId:report.id,sQty:6,rQty:0,cogs:120};
  assert.throws(()=>applyFinanceReport(data,{report,items:[partial]}),{financeConflict:true});
  assert.deepEqual(data,{reports:[previous],itemSales:[item]});

  const complete = {repId:report.id,sQty:6,rQty:1,cogs:110};
  applyFinanceReport(data,{report,items:[complete]});
  assert.deepEqual(data,{reports:[report],itemSales:[complete]});

  const noRefunds = {...report,ret:0,rQty:0,cogs:120};
  applyFinanceReport(data,{report:noRefunds,items:[partial]});
  assert.deepEqual(data,{reports:[noRefunds],itemSales:[partial]});
});

test('a new Ozon month accepts accrual amounts while quantities are unavailable',()=>{
  const report = makeFinanceReport(ozon,org,period,[{rev:220,ret:50,expectedPayout:190,sQty:0,rQty:0,cogs:0}]);
  const items = [{repId:report.id,rev:220,sQty:0,rQty:0}];
  const data = {reports:[],itemSales:[]};
  applyFinanceReport(data,{report,items});
  assert.deepEqual(data,{reports:[report],itemSales:items});
});

test('known Ozon quantities survive a refresh with only some postings confirmed',()=>{
  const previous = makeFinanceReport(ozon,org,period,[{rev:200,ret:50,expectedPayout:170,sQty:5,rQty:1,cogs:90}]);
  const item = {repId:previous.id,sQty:5,rQty:1,cogs:90};
  const data = {reports:[previous],itemSales:[item]};
  const report = {...previous,sQty:3,cogs:40,partialDetails:['sQty','cogs']};
  const items = [{...item,sQty:3,cogs:40}];
  assert.throws(()=>applyFinanceReport(data,{report,items}),{financeConflict:true});
  assert.deepEqual(data,{reports:[previous],itemSales:[item]});
});

test('matching amounts and incomplete amounts leave a single old report',()=>{
  const manual = {id:'manual',mp:'YM',org,per:period,expectedPayout:95};
  const report = makeFinanceReport(ym,org,period,[{rev:100,expectedPayout:95.01}]);
  assert.deepEqual(reconcileFinanceReport({report,items:[]},[manual]),{finance:null,state:'matched'});
  const partial = makeFinanceReport(ym,org,period,[{rev:100,expectedPayout:0,partialDetails:['expectedPayout']}]);
  assert.deepEqual(reconcileFinanceReport({report:partial,items:[]},[manual]),{finance:null,state:'unverified'});
  assert.deepEqual(reconcileFinanceReport(null,[manual]),{finance:null,state:'unverified'});
});

test('unscoped multi-shop reports, linked item rows and concurrent edits are protected',()=>{
  const manual = {id:'manual',mp:'YM',org,per:period,expectedPayout:80};
  const db = {reports:[manual],itemSales:[{repId:manual.id}]};
  assert.equal(planFinanceReportImport(db,ym,org,period,{allowReplacement:true}).blocked,true);
  const linked = {...db,itemSales:[{repId:manual.id,lotCosts:[{qty:1}]}]};
  assert.equal(planFinanceReportImport(linked,ym,org,period,{allowReplacement:true,unscoped:true}).blocked,true);
  const report = makeFinanceReport(ym,org,period,[{rev:100,expectedPayout:95}]);
  manual.expectedPayout = 85;
  assert.throws(()=>applyFinanceReport(db,{report,items:[]}),{financeConflict:true});
  assert.deepEqual(db.reports,[manual]);
});

test('registry protection recognizes archived legal-entity IDs and marketplace aliases',()=>{
  const manual = {id:'archive',mp:' Яндекс Маркет ',org:'old-id',per:period,source:'sheets-2026',expectedPayout:80};
  const data = {orgs:[{id:'old-id',name:org}],reports:[manual]};
  const plan = planFinanceReportImport(data,ym,org,period,{allowReplacement:true,unscoped:true,auditProtected:true});
  assert.deepEqual(plan,{blocked:false,previous:[manual],auditOnly:true});
  const report = makeFinanceReport(ym,org,period,[{expectedPayout:95}]);
  assert.throws(()=>applyFinanceReport(data,{report,items:[]}),{financeConflict:true});
  assert.deepEqual(data.reports,[manual]);
});

test('the orders API can resolve an ID mismatch between a Yandex XLSX and the cabinet',()=>{
  const table = {
    layout:{columns:new Map([['номер заказа',0],['id магазинов',1]]),lineIndex:0},
    rows:[['Заказ','ID магазина'],['000123','991'],['124','991'],['125','992']]
  };
  assert.throws(()=>scopeYandexFinanceTables([table],42),{orderNumbers:['123','124','125']});
  const verified = new Map([['123','42'],['124','43'],['125','42']]);
  const [scoped] = scopeYandexFinanceTables([table],42,verified);
  assert.deepEqual(scoped.rows,[table.rows[0],table.rows[1],table.rows[3]]);
  assert.throws(()=>scopeYandexFinanceTables([table],42,new Map([['123','42']])),/не подтвердил магазин для 1/);
  const [partlyVerified] = scopeYandexFinanceTables([table],42,new Map([['123','42'],['125','43']]));
  assert.deepEqual(partlyVerified.rows,table.rows.slice(0,3));
  assert.throws(()=>scopeYandexFinanceTables([table],50,verified),/отчёт относится к другим магазинам/);
});

test('a protected manual report is checked without replacing its documents or lot links',()=>{
  const manual = {id:'manual',mp:'YM',org,per:period,expectedPayout:80,ymPdfProof:{version:1}};
  const data = {reports:[manual],itemSales:[{repId:manual.id,lotCosts:[{qty:1}]}]};
  const plan = planFinanceReportImport(data,ym,org,period,{allowReplacement:true,unscoped:true,auditProtected:true});
  assert.deepEqual(plan,{blocked:false,previous:[manual],auditOnly:true});
  const patch = {report:makeFinanceReport(ym,org,period,[{expectedPayout:95}]),items:[]};
  const audit = reconcileFinanceReport(patch,plan.previous,{auditOnly:plan.auditOnly});
  assert.deepEqual(audit,{finance:null,state:'review',payout:{saved:8000,api:9500}});
  applyFinanceReport(data,audit.finance);
  assert.deepEqual(data.reports,[manual]);
  assert.deepEqual(data.itemSales,[{repId:manual.id,lotCosts:[{qty:1}]}]);
});

test('Ozon uses an explicit logistics balance and adjustments only when detail equals the API total',()=>{
  const rub = amount=>({amount,currency:'RUB'});
  const types = [{id:7,name:'Доставка'}];
  const item = {sku:'42',commission:{sale_amount:rub('200'),commission:rub('-30'),
    bonus:rub('7'),coinvestment:rub('3')},delivery:{services:[{type_id:7,accrued:rub('-15')}],total_accrued:rub('-20')}};
  const row = {accrued_category:'POSTING',date:'2026-12-12',accrual_id:'15',unit_number:'P',
    posting:{products:[item]},total_amount:rub('160')};
  const [,sale,commission,shipping,adjustment,bonus,coinvestment] = ozonAccrualTable([row],types);
  assert.deepEqual([sale[2],commission[2],shipping[2],adjustment[2],bonus[2],coinvestment[2]],
    ['200.00','-30.00','-15.00','-5.00','7.00','3.00']);
  const [, ...included] = ozonAccrualTable([{...row,total_amount:rub('155')}],types);
  assert.deepEqual(included.map(line=>line[2]),['200.00','-30.00','-15.00']);
  const [, ...adjusted] = ozonAccrualTable([{...row,total_amount:rub('165'),
    posting:{products:[{...item,delivery:{...item.delivery,total_accrued:rub('-15')}}]}}],types);
  assert.deepEqual(adjusted.map(line=>line[2]),['200.00','-30.00','-15.00','7.00','3.00']);
  const [, ...singleCredit] = ozonAccrualTable([{...row,total_amount:rub('158')}],types);
  assert.equal(singleCredit.at(-1)[1],'Софинансирование');
  assert.equal(singleCredit.at(-1)[2],'3.00');
  assert.throws(()=>ozonAccrualTable([{...row,total_amount:rub('159')}],types),
    /2026-12-12 · POSTING · по строкам 155.00.*итог API 159.00.*разница 4.00/);
});

test('Yandex workbook partner IDs are matched using the verified business and shop name',()=>{
  const tables = [{
    layout:{columns:new Map([['номер заказа',0],['id магазинов',1],['id бизнес-аккаунта',2],['названия магазинов',3]]),lineIndex:0},
    rows:[['Заказ','магазин','кабинет','название'],['27','991','12','Магазин'],['28','992','12','Другой магазин']]
  }];
  const [table] = scopeYandexFinanceTables(tables,42,undefined,{business:'12',name:'магазин'});
  assert.deepEqual(table.rows,tables[0].rows.slice(0,2));
  assert.throws(()=>scopeYandexFinanceTables(tables,42,undefined,{business:'13',name:'магазин'}),{orderNumbers:['27','28']});
});
