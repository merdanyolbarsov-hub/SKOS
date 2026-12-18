import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const load = (name,context)=>runInNewContext(readFileSync(new URL('../'+name,import.meta.url),'utf8'),context);

function financeWindow() {
  const target = {innerHTML:'',querySelector:()=>({}),insertAdjacentHTML:()=>{}};
  const taxDebts = [{debt:10,tax:'УСН'}];
  const wallets = [{id:'bank',cur:'RUB',legalName:'ООО «Скос»'},{id:'other',cur:'RUB',legalName:'ИП Пример'},{id:'usd',cur:'USD'}];
  const db = {
    orgs:[{id:'bank',name:'ООО «Скос»'},{id:'other',name:'ИП Пример'}],
    initBalances:{bank:100,usd:10},locked:{},taxes:[{type:'УСН'}],
    dds:[
      {id:'legacy-payout',wal:'bank',dt:'30.12.2026',amt:20},
      {id:'legacy-cash',wal:'c4',date:'2026-12-29',amt:1},
      {id:'transfer-out',transferId:'fx',wal:'bank',date:'2027-01-02',amt:-51,rate:50},
      {id:'transfer-in',transferId:'fx',wal:'usd',date:'2027-01-02',amt:1,rate:50},
      {id:'booked-payout',wal:'bank',date:'2027-01-02',amt:99},
      {id:'tax-payment',wal:'bank',dt:'02.01.2027',amt:-10,cat:'УСН'},
      {id:'future-payout',wal:'bank',date:'2027-01-03',amt:1_000}
    ],erp:{monthReconciliation:{opening:{bank:140,usd:8}}}
  };
  const window = {
    db,today:()=> '2027-01-02',esc:value=>String(value),num:value=>Number(value) || 0,
    directoryWallets:()=>wallets,getCashWallets:()=>wallets,
    directoryRows:key=>key==='orgs' ? db.orgs : [{id:'c_2',name:'Поступление от Озон',dirLabel:'Выплаты Ozon'}],
    getRate:()=>70,getAccountingRate:()=>65,taxAccrualThrough:()=>50,loadViewFilter:()=>'',
    isManualMarketplaceReport:()=>false,
    fmtReportRub:value=>value.toFixed(2)+' ₽',reportCents:value=>Math.round(value*100),
    calcStockStats:()=>({totalUsd:0,rawUsd:0,wipUsd:0,fgUsd:0}),
    ensureStore:()=>({osList:[],taxDebts,dictTaxTypes:[]}),
    stockMonthEnd:month=>month+'-31'
  };
  const context = {window,document:{getElementById:()=>target}};
  load('marketplace-finance-period.js',context);
  load('monthly-reconciliation.js',context);
  load('financial-reports.js',context);
  window.marketplaceFinanceScope = context.marketplaceFinanceScope;
  return {window,target};
}

test('Balance uses the dated DDS ledger and values USD at the balance rate',()=>{
  const {window,target} = financeWindow();
  const byWallet = date=>Object.fromEntries(window.ddsBalancesAt(date).map(wallet=>[wallet.id,wallet.end]));
  assert.deepEqual(byWallet('2026-12-31'),{bank:120,other:0,usd:10,c4:1});
  assert.deepEqual(byWallet('2027-01-01'),{bank:140,other:0,usd:8,c4:1});
  assert.deepEqual(byWallet('2027-01-02'),{bank:178,other:0,usd:9,c4:1});
  assert.deepEqual(Array.from(window.recordedTaxCashMovements(),({date,cents})=>[date,cents]),[['2027-01-02',-1000]]);
  window.renderBalanceTab();
  assert.match(target.innerHTML,/Деньги на счетах и в кассах[\s\S]*?878\.00 ₽/);
  assert.match(target.innerHTML,/Учтённое налоговое сальдо[\s\S]*?50\.00 ₽/);
});

test('a linked bank withdrawal and an FX transfer have distinct reversible cash pairs',()=>{
  const {window} = financeWindow();
  const bank = {id:'withdrawal',wal:'bank',date:'2027-01-02',amt:-100};
  const cash = {id:'cash-leg',wal:'cash',bankParentId:bank.id,dt:'03.01.2027',amt:100};
  const unlinked = {wal:'cash',date:'2027-01-02',amt:100};
  window.db.dds.push(bank,cash,unlinked);
  const related = row=>Array.from(window.ddsLinkedOperations(row),entry=>entry.id);
  assert.deepEqual(related(bank),['withdrawal','cash-leg']);
  assert.deepEqual(related(cash),['withdrawal','cash-leg']);
  assert.deepEqual(related(unlinked),[undefined]);
  assert.deepEqual(related(window.db.dds.find(row=>row.id==='transfer-in')),['transfer-out','transfer-in']);
  assert.equal(window.ddsOperationDate(cash),'2027-01-03');
});

test('marketplace receipts use the bank date, article and legal owner',()=>{
  const {window} = financeWindow();
  window.db.dds.push(
    {wal:'bank',date:'2027-01-01',amt:31.12,cat:'Выплаты Ozon',source:'bank-csv'},
    {wal:'bank',dt:'02.01.2027',amt:41.23,catId:'c_2',source:'manual'},
    {wal:'bank',date:'2027-01-02',amt:13.45,cat:'Поступление от ВБ'},
    {wal:'bank',date:'2027-01-02',amt:10,cat:'Поступление от ЯМ'},
    {wal:'bank',date:'2027-01-02',amt:-10,cat:'Поступление от Озон'},
    {wal:'other',date:'2027-01-02',amt:125,cat:'Поступление от Озон'},
    {wal:'usd',date:'2027-01-02',amt:126,cat:'Поступление от Озон'},
    {wal:'bank',date:'2027-01-02',amt:127,note:'Яндекс Маркет',cat:'Прочие поступления'},
    {wal:'bank',date:'2027-01-02',amt:128,cat:'Поступление от Озон',transferId:'fx'},
    {wal:'bank',date:'2027-01-03',amt:129,cat:'Поступление от Озон'},
    {wal:'bank',date:'2026-12-31',amt:130,cat:'Поступление от Озон'}
  );
  const read = (extra={})=>window.ddsMarketplaceReceipts({year:'2027',month:'01',org:'ООО Скос',market:'OZON',...extra});
  assert.equal(read(),72.35);
  assert.equal(read({market:'ALL'}),95.8);
  assert.equal(read({org:'ALL'}),197.35);
  assert.equal(read({market:'WB'}),13.45);
  assert.equal(read({market:'YM'}),10);
  assert.equal(read({scheme:'FBS'}),null);
  assert.equal(read({month:'02'}),null);
});
