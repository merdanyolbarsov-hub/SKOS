import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {parseSummaryMoney} from '../summary-accounting.mjs';
import '../marketplace-finance-period.js';

const app = readFileSync(new URL('../app.js',import.meta.url),'utf8');
const section = (start,end)=>app.slice(app.indexOf(start),app.indexOf(end,app.indexOf(start)+start.length));
const org = 'ООО «Скос»';
const period = '2026-11';

function manualForm(fields) {
  const messages = [];
  const controls = Object.fromEntries(Object.entries({org,mp:'OZON',yr:'2026',mo:'11',shop:'',
    rev:'',ret:'',ads:'',log:'',com:'',cog:'',payout:'',bo:'',sold:'',returned:'',...fields})
    .map(([id,value])=>['mn-'+id,{value,focus(){}}]));
  let persisted = '', editor;
  const window = {
    db:{reports:[],locked:{},orgs:[{id:'o7',name:org}]},marketplaceFinanceScope:globalThis.marketplaceFinanceScope,
    reportPeriod:globalThis.marketplaceFinanceReportPeriod,directoryRows:()=>[],productionReportLinks:()=>new Map(),
    skosSummaryPeriod:{parseSummaryMoney},save:()=>{persisted=JSON.stringify(window.db.reports);},
    closeModals(){},render(){},renderRepTab(){},editJournalRecord:(_title,fields,save)=>{editor={fields,save};}
  };
  runInNewContext(`
    const marketplaceNames = new Map([['WB','Wildberries'],['OZON','Ozon'],['YM','Яндекс Маркет']]);
    const isAccountingMonth = month=>/^[0-9]{4}-[0-9]{2}$/.test(month);
    const verificationCents = value=>Math.round(value*100);
    const reportDocumentAmounts = report=>report.mp==='YM' ? report.ymDocuments || {} : report.marketDocumentAmounts || {};
  `+section('  const isManualMarketplaceReport','  function revenueRows')+
    section('  const executiveAmount','  const summaryCostText')+
    section('  function readReportAmount','  function readDocumentAmounts')+
    section('  const manualReportFields','  function mountReportUpload'),
  {window,document:{getElementById:id=>controls[id]},alert:message=>messages.push(message),confirm:()=>true,
    crypto:{randomUUID:()=>'manual-roundtrip'}});
  return {window,messages,save:()=>window.saveMan({preventDefault(){}}),
    reopen(){
      window.db.reports=JSON.parse(persisted);
      window.editReportRow(window.db.reports[0].id);
      return {report:window.db.reports[0],editor};
    }};
}

test('manual marketplace totals and quantities survive a save, reload, and edit',()=>{
  const form = manualForm({rev:'8 500,01 ₽',ret:'300,50',ads:'−25,07',log:'725,43',com:'1525,28',
    cog:'0',payout:'5399,00',bo:'84,27',sold:'1 200',returned:'100'});
  form.save();
  const {window} = form;
  const {report,editor} = form.reopen();
  assert.deepEqual(report,{id:'r_manual-roundtrip',source:'manual',org,mp:'OZON',yr:'2026',mo:'11',per:period,
    rev:8500.01,ret:300.5,ads:-25.07,log:725.43,com:1525.28,cogs:0,expectedPayout:5399,bo:84.27,sQty:1200,rQty:100});
  const booked = window.marketplaceReportFinance(report);
  assert.equal(booked.revenue,850001);
  assert.equal(booked.gross,880051);
  assert.equal(booked.fees,222564);
  assert.equal(booked.profit,627437);
  assert.equal(booked.cogs,0);
  assert.equal(booked.payout,539900);
  assert.equal(booked.manualBuyoutPercent,84.27);
  assert.equal(booked.soldUnits,1200);
  const defaults = Object.fromEntries(editor.fields.map(([key,_label,value])=>[key,value]));
  assert.equal(defaults.bo,84.27);
  assert.equal(defaults.sQty,1200);
  editor.save({...defaults,bo:'0',rQty:'110',expectedPayout:''});
  const edited = form.reopen().report;
  assert.equal(edited.bo,0);
  assert.equal(edited.rQty,110);
  assert.equal(edited.expectedPayout,null);
  assert.equal(edited.rev,8500.01);
  assert.equal(window.marketplaceReportFinance(edited).recorded,false);
});

test('payout-only manual rows retain unknown revenue and periods stay locked',()=>{
  const form = manualForm({payout:'900,00'});
  form.window.db.locked[period]=true;
  form.save();
  assert.equal(form.window.db.reports.length,0);
  assert.match(form.messages.at(-1),/закрыт/);
  delete form.window.db.locked[period];
  form.save();
  const {report} = form.reopen();
  const money = form.window.marketplaceReportFinance(report);
  assert.equal(money.recorded,true);
  assert.equal(money.payout,90000);
  for (const key of ['revenue','fees','cogs','profit','manualBuyoutPercent']) assert.equal(money[key],null,key);
});

test('invalid inputs are rejected and legacy manual IDs do not catch uploaded files',()=>{
  const form = manualForm({rev:'10',bo:'100,01'});
  form.save();
  assert.equal(form.window.db.reports.length,0);
  assert.match(form.messages.at(-1),/0 до 100/);
  const legacy = {id:'r_1780000000000',bo:0,expectedPayout:50};
  assert.equal(form.window.isManualMarketplaceReport(legacy),true);
  assert.equal(form.window.isManualMarketplaceReport({...legacy,id:legacy.id+'_OZON'}),false);
  assert.equal(form.window.isManualMarketplaceReport({...legacy,sources:[{name:'отчёт.csv'}]}),false);
});
