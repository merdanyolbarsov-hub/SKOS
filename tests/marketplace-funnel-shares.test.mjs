import assert from 'node:assert/strict';
import {test} from 'node:test';
import {funnel} from '../marketplace-operations.mjs';

const scope = {org:'ALL',market:'ALL',year:'2026',month:'12',scheme:'ALL'};

test('funnel percentages use matched quantities and prices when part of a period is incomplete',()=>{
  const orders = [
    {date:'2026-12-02',scheme:'FBO',ordered:10,orderedRub:1000,sold:8,soldRub:800,
      returned:2,returnedRub:200,refused:2,refusedRub:200},
    {date:'2026-12-03',scheme:'FBS',ordered:20,orderedRub:2000}
  ];
  const result = funnel([{market:'YM',orders}],scope);
  assert.equal(result.stages[1][1],null);
  assert.deepEqual(result.available,[[30,3000],[8,800],[null,200],[2,200],[6,600]]);
  assert.deepEqual(result.stages[1][3],{value:0.8,comparable:1,partial:true});
  assert.deepEqual(result.stages[1][4],{value:0.8,comparable:1,partial:true});
  assert.deepEqual(result.stages[2][3],{value:2/30,partial:true,minimum:true});
  assert.deepEqual(result.stages[3][3],{value:0.25,comparable:1,partial:true});
  assert.deepEqual(result.stages[4][4],{value:0.6,comparable:1,partial:true});
});

test('scheme filters exclude other schemes and unlinked WB refusals stay outside the denominator',()=>{
  const account = {market:'WB',orders:[
    {id:'one',date:'2026-12-02',scheme:'FBO',ordered:10,sold:2,returned:0},
    {id:'two',date:'2026-12-03',scheme:'FBS',ordered:30,sold:20,returned:5},
    {id:'three',date:'2026-12-03',scheme:'',ordered:10,sold:7,returned:0}
  ],wbStatusMonths:{'2026-12':{facts:[{id:'absent',date:'2026-12-02',scheme:'FBO',refused:1}]}}};
  const result = funnel([account],{...scope,scheme:'FBO'});
  assert.equal(result.count,1);
  assert.equal(result.schemeIncomplete,true);
  assert.equal(result.stages[0][1],10);
  assert.equal(result.stages[1][3].value,0.2);
  assert.equal(result.confirmedRefusals,1);
  assert.equal(result.stages[2][3],null);
});
