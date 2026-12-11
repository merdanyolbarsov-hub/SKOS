import assert from 'node:assert/strict';
import {test} from 'node:test';
import {planMarketplaceMonths} from '../marketplace-months.mjs';
import {accountKey} from '../marketplace-operations.mjs';

const today = '2026-12-11';
const month = '2026-11';
const accounts = ['WB','OZON','YM'].map(market=>({
  org:'seller',market,syncFrom:month,syncTo:month
}));
const cached = checked => Object.fromEntries(accounts.map(account=>[accountKey(account),{
  syncedMonths:{[month]:{from:month+'-01',through:month+'-30',checked}}
}]));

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

test('selecting a month respects the Wildberries API history window',()=>{
  const month = '2026-08';
  const olderAccounts = accounts.map(account=>({...account,syncFrom:month}));
  const pending = planMarketplaceMonths(olderAccounts,{},today,undefined,{month});
  assert.deepEqual(pending.map(task=>task.account.market),['OZON','YM']);
  assert.ok(pending.every(task=>task.month===month));
});
