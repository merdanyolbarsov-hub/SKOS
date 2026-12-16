import assert from 'node:assert/strict';
import {test} from 'node:test';
import {inactiveMarketplaceMonth,ozonFinanceSourceVersion,planMarketplaceFinanceMonths,planMarketplaceMonths,yandexFinanceSourceVersion,yandexOrderSourceVersion} from '../marketplace-months.mjs';
import {accountKey} from '../marketplace-operations.mjs';

const today = '2026-12-11';
const month = '2026-11';
const accounts = ['WB','OZON','YM'].map(market=>({
  org:'seller',market,syncFrom:month,syncTo:month
}));
const cached = checked => Object.fromEntries(accounts.map(account=>[accountKey(account),{
  syncedMonths:{[month]:{from:month+'-01',through:month+'-30',checked,sourceVersion:yandexOrderSourceVersion}}
}]));

test('only three consecutive closed periods with confirmed empty finance pause new months',()=>{
  const account = {...accounts[2],syncFrom:'2026-01',syncTo:''};
  const empty = {checked:today,state:'empty',empty:true,sourceVersion:yandexFinanceSourceVersion};
  const checks = {'2026-09':empty,'2026-10':empty,'2026-11':empty};
  assert.equal(inactiveMarketplaceMonth(account,checks,null,today),'2026-11');
  assert.equal(inactiveMarketplaceMonth(account,checks,null,'2027-01-02'),'2026-11');
  assert.equal(inactiveMarketplaceMonth(account,{...checks,'2026-10':{...empty,checked:'2026-10-25'}},null,today),'');
  assert.equal(inactiveMarketplaceMonth(account,{...checks,'2026-11':{state:'payments-only',checked:today}},null,today),'');
  assert.equal(inactiveMarketplaceMonth(account,checks,null,today,'2026-12'),'');
  assert.equal(inactiveMarketplaceMonth(account,checks,{syncedMonths:{'2026-12':{empty:false}}},today),'');
  assert.equal(inactiveMarketplaceMonth(account,{'2026-10':empty,'2026-11':empty,'2026-12':empty},null,today),'');
});

test('an inferred pause skips empty-period refreshes while backfilling unfinished history',()=>{
  const account = {...accounts[1],syncFrom:'2026-10',syncTo:'2026-11',inferredInactive:true};
  const previous = {[accountKey(account)]:{syncedMonths:{
    '2026-11':{from:'2026-11-01',through:'2026-11-30',checked:'2026-12-10',empty:true}
  }}};
  const pending = planMarketplaceMonths([account],previous,today,()=>true);
  assert.deepEqual(pending.map(task=>task.month),['2026-10']);
});

test('the regular queue refreshes the previous month once a day even when it is the end of the cabinet period',()=>{
  const pending = planMarketplaceMonths(accounts,cached('2026-12-10'),today);
  assert.deepEqual(pending.map(task=>task.account.market),['WB','OZON','YM']);
  assert.ok(pending.every(task=>task.month===month));
  assert.deepEqual(planMarketplaceMonths(accounts,cached(today),today),[]);
});

test('a selected month can be reloaded for every eligible marketplace after an earlier sync',()=>{
  const refreshed = new Set([accountKey(accounts[0])]);
  const pending = planMarketplaceMonths(accounts,cached(today),today,undefined,{month,refreshed});
  assert.deepEqual(pending.map(task=>task.account.market),['OZON','YM']);
  assert.ok(pending.every(task=>task.month===month && !task.onlySupplement));
  assert.deepEqual(planMarketplaceMonths(accounts,cached(today),today,undefined,{month:'2026-12'}),[]);
});

test('the live queue loads orders through today for every active cabinet before historical months',()=>{
  const active = accounts.map(account=>({...account,syncTo:''}));
  const pausedByHistory = {...active[2],syncTo:'2026-10',inferredInactive:true};
  const tasks = planMarketplaceMonths([...active.slice(0,2),pausedByHistory],{},today,undefined,{prioritizeCurrent:true});
  assert.deepEqual(tasks.slice(0,3).map(task=>[task.account.market,task.month,task.through]),
    active.map(account=>[account.market,'2026-12',today]));
  assert.ok(!tasks.some(task=>task.account===pausedByHistory && task.month==='2026-11'));
  assert.ok(!planMarketplaceMonths(accounts,{},today,undefined,{prioritizeCurrent:true})
    .some(task=>task.month==='2026-12'));
  assert.ok(!planMarketplaceMonths(active,{},today,undefined,{prioritizeCurrent:true,isClosed:()=>true}).length);
});

test('selecting a month respects the Wildberries API history window',()=>{
  const month = '2026-08';
  const olderAccounts = accounts.map(account=>({...account,syncFrom:month}));
  const pending = planMarketplaceMonths(olderAccounts,{},today,undefined,{month});
  assert.deepEqual(pending.map(task=>task.account.market),['OZON','YM']);
  assert.ok(pending.every(task=>task.month===month));
});

test('a full financial sync schedules January through the current month for all three marketplaces',()=>{
  const full = accounts.map(account=>({...account,syncFrom:'2026-01',syncTo:''}));
  const tasks = planMarketplaceFinanceMonths(full,{},today);
  assert.equal(tasks.length,36);
  assert.deepEqual(tasks.filter(task=>task.month==='2026-01').map(task=>task.account.market),['WB','OZON','YM']);
  assert.deepEqual(tasks.filter(task=>task.month==='2026-12').map(task=>task.through),[today,today,today]);
  assert.ok(!tasks.some(task=>task.month==='2027-01'));
});

test('closed accounting periods never schedule operations, supplements, or finance in the sync queue',()=>{
  const settings = accounts.map(account=>({...account,syncFrom:'2026-10',syncTo:''}));
  const isClosed = month=>month<'2026-12';
  const needsSupplement = task=>{
    assert.equal(task.month,'2026-12');
    return true;
  };
  const operations = planMarketplaceMonths(settings,{},today,needsSupplement,{isClosed});
  const finance = planMarketplaceFinanceMonths(settings,{},today,undefined,{automatic:true,isClosed});
  assert.deepEqual(operations.map(task=>task.month),['2026-12','2026-12','2026-12']);
  assert.deepEqual(finance.map(task=>task.month),['2026-12','2026-12','2026-12']);
  assert.deepEqual(planMarketplaceMonths(settings,{},today,needsSupplement,{month:'2026-11',isClosed}),[]);
  assert.deepEqual(planMarketplaceFinanceMonths(settings,{},today,'2026-11',{isClosed}),[]);
  assert.equal(planMarketplaceMonths(settings,{},today,undefined,{month:'2026-11'}).length,3);
});

test('history resumes unfinished coverage and moves forward into a new year without reloading complete past months',()=>{
  const [wb,ozon,ym] = accounts.map(account=>({...account,syncFrom:'2026-01',syncTo:''}));
  const checks = {
    [accountKey(wb)]:{'2026-01':{checked:'2026-02-01'},'2026-02':{checked:'2026-02-14'}},
    [accountKey(ozon)]:Object.fromEntries(['2026-12','2027-01'].map(month=>[month,
      {checked:'2027-01-02',sourceVersion:ozonFinanceSourceVersion}]))
  };
  const tasks = planMarketplaceFinanceMonths([wb,ozon,ym],checks,'2027-01-02');
  assert.ok(!tasks.some(task=>task.account===wb && task.month==='2026-01'));
  assert.ok(tasks.some(task=>task.account===wb && task.month==='2026-02' && task.through==='2026-02-28'));
  assert.ok(tasks.some(task=>task.account===ym && task.month==='2027-01' && task.through==='2027-01-02'));
  assert.ok(!tasks.some(task=>task.account===ozon && ['2026-12','2027-01'].includes(task.month)));
});

test('recent Ozon accruals are refreshed once for the new source of quantities',()=>{
  const ozon = {...accounts[1],syncFrom:'2026-09',syncTo:''};
  const previous = {checked:today,state:'loaded'};
  const checks = {[accountKey(ozon)]:{'2026-09':previous,'2026-10':previous,
    '2026-11':{...previous,sourceVersion:ozonFinanceSourceVersion},'2026-12':previous}};
  const tasks = planMarketplaceFinanceMonths([ozon],checks,today,undefined,{isClosed:month=>month==='2026-10'});
  assert.deepEqual(tasks.map(task=>task.month),['2026-12']);
});

test('the financial planner limits an explicit retry to the selected month and cabinet period',()=>{
  assert.deepEqual(planMarketplaceFinanceMonths(accounts,{},today,'2026-01'),[]);
  const tasks = planMarketplaceFinanceMonths(accounts,{},today,'2026-11');
  assert.equal(tasks.length,3);
  assert.ok(tasks.every(task=>task.month==='2026-11' && task.through==='2026-11-30'));
});

test('older Yandex months are checked once with the updated report sources',()=>{
  const ym = {...accounts[2],syncFrom:'2026-01',syncTo:'2026-02'};
  const checks = {[accountKey(ym)]:{
    '2026-01':{checked:'2026-03-01'},
    '2026-02':{checked:'2026-03-01',sourceVersion:yandexFinanceSourceVersion}
  }};
  assert.deepEqual(planMarketplaceFinanceMonths([ym],checks,today).map(task=>task.month),['2026-01']);
});

test('manual sync can retry Yandex history before its next automatic check',()=>{
  const ym = {...accounts[2],syncFrom:'2026-01',syncTo:'2026-01'};
  const checks = {[accountKey(ym)]:{'2026-01':{checked:'',sourceVersion:yandexFinanceSourceVersion,retryOn:'2026-12-15'}}};
  assert.equal(planMarketplaceFinanceMonths([ym],checks,today).length,1);
  assert.equal(planMarketplaceFinanceMonths([ym],checks,today,undefined,{automatic:true}).length,0);
  assert.equal(planMarketplaceFinanceMonths([ym],checks,'2026-12-15',undefined,{automatic:true}).length,1);
});

test('previously saved Yandex order ranges are retried with inclusive end dates',()=>{
  const ym = {...accounts[2],syncFrom:'2026-01',syncTo:'2026-01'};
  const old = {from:'2026-01-01',through:'2026-01-31',checked:'2026-03-01'};
  const saved = entry=>({[accountKey(ym)]:{syncedMonths:{'2026-01':entry}}});
  assert.deepEqual(planMarketplaceMonths([ym],saved(old),today).map(task=>task.month),['2026-01']);
  assert.deepEqual(planMarketplaceMonths([ym],saved({...old,sourceVersion:yandexOrderSourceVersion}),today),[]);
});
