import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allocateSummaryDays,auditSummaryAccounting,operatingResultCents,parseSummaryMoney,sumSummaryCents}
  from '../summary-accounting.mjs';

test('localized money is parsed to signed kopecks without binary tie or overflow errors',()=>{
  assert.equal(parseSummaryMoney('−2 050,10'),-205010);
  assert.equal(parseSummaryMoney('-0,005'),-1);
  assert.equal(parseSummaryMoney(1.005),101);
  assert.equal(parseSummaryMoney('20 002,40'),2000240);
  assert.equal(parseSummaryMoney('90 071 992 547 409,91'),Number.MAX_SAFE_INTEGER);
  assert.equal(parseSummaryMoney('90 071 992 547 409,92'),null);
  for (const raw of [null,undefined,false,NaN,'','1,2,3','300 ₽','2e3','1000.12-']) {
    assert.equal(parseSummaryMoney(raw),null);
  }
  assert.equal(sumSummaryCents([Number.MAX_SAFE_INTEGER,11,-11]),Number.MAX_SAFE_INTEGER);
});

test('day allocation conserves every monthly kopeck for positive and negative charges',()=>{
  for (const amount of [3335,-3335,0,1,-1]) for (const days of [28,29,30,31]) {
    const pieces = Array.from({length:days},(_,index)=>allocateSummaryDays(amount,index+1,index+1,days));
    assert.equal(sumSummaryCents(pieces),amount);
    assert.equal(allocateSummaryDays(amount,3,10,days),sumSummaryCents(pieces.slice(2,10)));
  }
  assert.equal(allocateSummaryDays(3335,31,31,31),108);
  assert.equal(allocateSummaryDays(50,0,15,31),null);
});

test('reconciliation detects broken payout and profit equations on complete inputs',()=>{
  const base = {netRevenue:'1 004,23',marketplaceExpenses:218.27,payoutAdjustments:-0.81,
    expectedPayout:785.15,afterMarketplace:785.96,cost:415.33,marginalProfit:370.63,tax:46.10,operatingExpenses:16.26,netProfit:308.27};
  assert.deepEqual(auditSummaryAccounting(base),[]);
  assert.deepEqual(auditSummaryAccounting({...base,netProfit:307.46}),['netProfit']);
  assert.deepEqual(auditSummaryAccounting({...base,payoutAdjustments:0.81}),['expectedPayout']);
  assert.deepEqual(auditSummaryAccounting({...base,netProfit:0,fieldPartial:{netProfit:true}}),[]);
});

test('operating result uses known revenue and expenses, independent of settlement',()=>{
  assert.deepEqual(operatingResultCents({netRevenue:10000000,marketplaceExpenses:4100000,cost:3400000,
    tax:600000,operatingExpenses:200000,expectedPayout:9900000}),
  {afterMarketplace:5900000,marginalProfit:2500000,netProfit:1700000});
  assert.deepEqual(operatingResultCents({netRevenue:null,tax:200}),
    {afterMarketplace:null,marginalProfit:null,netProfit:null});
});
