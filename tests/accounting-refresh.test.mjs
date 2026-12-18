import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const app = readFileSync(new URL('../app.js',import.meta.url),'utf8');
const saveCode = app.slice(app.indexOf('  window.save = immediate'),app.indexOf("  window.addEventListener('beforeunload'"));
const renderCode = app.slice(app.indexOf('  const accountingViews'),app.indexOf('  /* === Часть 5/10:'));

function fixture() {
  const frames = [], paints = [], timers = new Map();
  const persisted = [];
  let nextTimer = 0;
  const window = {db:{tab:'dash',amount:0},ensureStore(){},
    flushLocalSave(){ persisted.push(this.db.amount); },
    renderDashTab(){ paints.push(['dash',this.db.amount]); },
    renderDdsTab(){ paints.push(['dds',this.db.amount]); },
    renderTradeTab(){ paints.push(['trade',this.db.amount]); }};
  window.flushLocalSave = window.flushLocalSave.bind(window);
  runInNewContext('let saveT;\n'+saveCode+'\n'+renderCode,{window,
    requestAnimationFrame:callback=>frames.push(callback),
    setTimeout:callback=>{const id=++nextTimer;timers.set(id,callback);return id;},
    clearTimeout:id=>timers.delete(id)});
  return {window,frames,paints,persisted,timers};
}

test('saving accounting data refreshes the visible section once using the latest state',()=>{
  const {window,frames,paints,persisted,timers} = fixture();
  window.db.amount = 10;
  window.save();
  window.db.amount = 21;
  window.save();
  window.render();
  assert.equal(timers.size,1);
  assert.equal(frames.length,1);
  frames.shift()();
  assert.deepEqual(paints,[['dash',21]]);
  window.save(true);
  assert.equal(timers.size,0);
  assert.deepEqual(persisted,[21]);
});

test('a save-triggered redraw avoids trade and ignores a replaced working state',()=>{
  const {window,frames,paints,persisted} = fixture();
  window.save(true);
  window.db = {tab:'dds',amount:9};
  frames.shift()();
  assert.deepEqual(paints,[]);

  window.save(true);
  window.db.tab = 'trade';
  frames.shift()();
  window.save(true);
  assert.equal(frames.length,0);
  window.render();
  frames.shift()();
  assert.deepEqual(paints,[['trade',9]]);
  assert.deepEqual(persisted,[0,9,9]);
});

test('a render-time persistence and a read-only save do not start a redraw loop',()=>{
  const {window,frames,persisted} = fixture();
  window.renderDashTab = ()=>window.save(true);
  window.render();
  frames.shift()();
  assert.deepEqual(persisted,[0]);
  assert.equal(frames.length,0);

  window.__skosReadOnly = true;
  window.save(true);
  assert.deepEqual(persisted,[0]);
  assert.equal(frames.length,0);
});

test('catalogue changes price each report’s own linked goods and preserve manual and closed costs',()=>{
  const source = app.slice(app.indexOf('  const manualCosts = report=>'),app.indexOf('  function splitCsvLine('));
  const report = (id,fields)=>({id,org:'company',mp:'WB',per:'2026-12',yr:'2026',mo:'12',cogs:80,...fields});
  const reports = [report('manual',{source:'manual',cogs:900}),report('one'),report('two'),
    report('closed',{per:'2026-11',yr:'2026',mo:'11',cogs:700}),report('unmatched',{cogs:300})];
  const window = {db:{reports,locked:{'2026-11':true},itemSales:[
    {repId:'one',bc:'bar-a',sQty:3,rQty:1},
    {repId:'two',bc:'bar-b',sQty:4,rQty:0},
    {repId:'manual',bc:'bar-a',sQty:1,rQty:0,source:'marketplace-csv'},
    {repId:'closed',bc:'bar-b',sQty:1,rQty:0,source:'marketplace-csv'},
    {org:'company',mp:'WB',per:'2026-12',yr:'2026',mo:'12',bc:'bar-b',sQty:99,rQty:0},
  ]},reportPeriod:row=>row.per,buildSkuIndex:()=>({}),getAccountingRate:()=>80,num:value=>Number(value)||0,
    resolveMetaFast:(_,barcode)=>({rub:barcode==='bar-a' ? 12.5 : 11})};
  runInNewContext('const reportItemId = row=>row.repId;\n'+source,{window});
  window.recalcReportsCogs();
  assert.deepEqual(reports.map(row=>row.cogs),[900,25,44,700,300]);
});

test('a quarterly tax accrual divides into three months without moving dated cash payments',()=>{
  const source = app.slice(app.indexOf('  const quarterMonths'),app.indexOf('  function periodOrgCharges('));
  const window = {db:{taxes:[{yr:'2026',kv:4,amt:100.01}],dds:[{date:'2026-11-05',amt:-80}]},num:Number};
  runInNewContext('const verificationCents = value=>Math.round(value*100);\n'+
    'const isAccountingMonth = value=>/^\\d{4}-\\d{2}$/.test(value);\n'+source,{window});
  const months = ['2026-10','2026-11','2026-12'];
  assert.deepEqual(months.map(month=>window.taxAccrualThrough(month,month)),[33.33,33.33,33.35]);
  assert.equal(window.taxAccrualThrough(months[0],months[2]),100.01);
  assert.deepEqual(window.db.dds,[{date:'2026-11-05',amt:-80}]);
});
