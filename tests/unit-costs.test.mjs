import assert from 'node:assert/strict';
import {makeCostResolver,parseCostOverrides,attachCost} from '../unit-costs.mjs';
import {computeUnit,classifyUnit} from '../unit-economics.mjs';
const rows=parseCostOverrides('2026-12;model;SKOS-TEST;123\n2026-12;article-size;OLD S;456');
const resolver=makeCostResolver({models:()=>[{art:'internal',articleCode:'SKOS-TEST'},{art:'alt',articleCode:'SKOS-RK-RYK'}],cost:(key,month)=>key==='internal'?200:250},rows);
assert.equal(resolver({art:'SKOS-TEST red M'},'2026-12-01').rub,123);
assert.equal(resolver({art:'SKOS-TEST red M'},'2027-01-01').rub,200);
assert.equal(resolver({art:'SKOS-RK black'},'2026-12-01').rub,250);
assert.equal(resolver({art:'OLD',size:'S',mp:'WB'},'2026-12-01').rub,456);
assert.equal(resolver({art:'OLD',size:'M',mp:'WB'},'2026-12-01'),null);
assert.equal(resolver({art:'SKOS-TESTX red M'},'2026-12-01'),null);
const ongoing=makeCostResolver({models:()=>[],cost:()=>undefined},parseCostOverrides('2026-12;model-from;SKOS-TEST;321'));
assert.equal(ongoing({art:'SKOS-TEST blue'},'2027-01-01').rub,321);assert.equal(ongoing({art:'SKOS-TEST blue'},'2026-11-01'),null);
assert.throws(()=>parseCostOverrides('2026-12;model;X;0'));
assert.throws(()=>parseCostOverrides('2026-12;model;X;50\n2026-12;model;X;60'));
const day='2026-12-01',range={from:day,through:day,market:'WB',shop:'3382282'};
const details=[{shop:'250037737',kind:'wbOrders',from:day,through:day,rows:[[day,'purchased','1','title','SKOS-TEST red',2,100000,'','L / 50'],[day,'returned','1','title','SKOS-TEST red',1,100000,'','L / 50'],[day,'refused','2','title','UNKNOWN',9,100000,'','M / 48'],[day,'purchased','2','title','UNKNOWN',1,100000,'','M / 48']]}];
const a=computeUnit(details,[],range,resolver).accounts[0];
assert.equal(a.bought,3);assert.equal(a.cogs,24600);assert.equal(a.knownCostUnits,2);assert.equal(a.unknownCostUnits,1);
const classified=classifyUnit([{key:'a',orderCoverage:true,linkedContribution:80},{key:'b',orderCoverage:true,linkedContribution:-4},{key:'c',orderCoverage:true,linkedContribution:null}],'linkedContribution');
assert.deepEqual(classified.map(x=>[x.key,x.abc]),[['a','A'],['b','Минус']]);
console.log('Cost tests passed');

// The legacy grey and black classic suit use the existing canonical monthly cost.
// No hardcoded monetary value or fuzzy matching of other products.
const suit=makeCostResolver({models:()=>[{art:'suit',articleCode:'SKOS-KDYK'}],cost:(key,month,org)=>key==='suit'&&month==='2026-12'?(org==='KEMOFF'?880:880):null});
assert.equal(suit({art:'двойкасерый',mp:'WB',org:'MSKOS'},'2026-12-27').rub,880);
assert.equal(suit({art:'двойкачёрный',mp:'WB',org:'KEMOFF'},'2026-12-27').rub,880);
assert.equal(suit({art:'двойкабелый',mp:'WB',org:'MSKOS'},'2026-12-27'),null);
assert.equal(suit({art:'двойкачерный',mp:'WB'},'2027-01-01'),null);
