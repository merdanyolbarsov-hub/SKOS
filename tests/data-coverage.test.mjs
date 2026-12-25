import test from 'node:test';
import assert from 'node:assert/strict';
import {buildDataCoverage,ranges,coverageScope} from '../data-coverage.mjs';
const days=Array.from({length:24},(_,i)=>'2026-12-'+String(i+1).padStart(2,'0'));
const cfg={from:'2026-09-25',today:'2026-12-24'},asOf='2026-12-24T00:00:00Z';
const oz=['3382282','189791','721932'],wb=['250037737','208229','1138201'],ym=['82853934','70864889','191896135'];
const entry=(d,k,q=0,m=0,period='')=>[d,k,'0','','',q,m,period,''];
function scenario(n=23){
 const dates=days.slice(0,n),last=dates.at(-1),detail=[];
 const snap=(shop,kind,rows=[],through=last)=>({shop,kind,rows,from:days[0],through,asOf});
 const reports=dates.map(date=>({date,payload:{rows:oz.map(shop=>({mp:'OZON',shop,values:{orders:0,orderedUnits:0}}))}}));
 for(const shop of oz)detail.push(snap(shop,'orders'),snap(shop,'ozLedger'),snap(shop,'ozPayout'));
 for(const shop of wb)detail.push(snap(shop,'wbDaily',dates.map(d=>entry(d,'ordered'))),snap(shop,'wbOrders'),snap(shop,'wbLedger',[entry(last,'coverage',0,0,days[0])]));
 for(const shop of ym)detail.push(snap(shop,'ymDaily',dates.map(d=>entry(d,'orderCount',0,null))),snap(shop,'ymOrders'),snap(shop,'ymFinance',dates.map(d=>entry(d,'saleCash'))),snap(shop,'ymLedger'));
 return {reports,detail};
}
test('all nine accepted, yesterday included, zero orders are valid',()=>{const {reports,detail}=scenario();const m=buildDataCoverage(reports,detail,cfg);assert.equal(m.first,days[0]);assert.equal(m.prefix,days[22]);assert.equal(m.fresh,true);assert.equal(m.missing,0);assert.equal(m.rows.length,9);});
test('WB movement through 23 but daily and ledger through 22, YM one lagging',()=>{const {reports,detail}=scenario();for(const x of detail){if(wb.includes(x.shop)&&['wbDaily','wbLedger'].includes(x.kind)){x.through=days[21];x.rows=x.kind==='wbDaily'?x.rows.filter(r=>r[0]<=days[21]):[entry(days[21],'coverage',0,0,days[0])];}if(x.shop===ym[0]&&x.kind!=='ymOrders'){x.through=days[21];x.rows=x.rows.filter(r=>r[0]<=days[21]);}}
 const m=buildDataCoverage(reports,detail,cfg);assert.equal(m.prefix,days[21]);assert.equal(m.missing,4);assert.equal(m.fresh,false);assert(m.rows[3].flow.has(days[22]));assert(!m.rows[3].finance.has(days[22]));});
test('internal gap not hidden by later records',()=>{const {reports,detail}=scenario();reports.splice(4,1);const m=buildDataCoverage(reports,detail,cfg);assert.equal(m.prefix,days[3]);assert.equal(m.maxClosed,days[22]);assert.deepEqual(ranges(m.common),[[days[0],days[3]],[days[5],days[22]]]);assert.equal(m.fresh,false);});
test('current day shown as preliminary, never extends closed range',()=>{const {reports,detail}=scenario(24);const m=buildDataCoverage(reports,detail,cfg);assert.equal(m.prefix,days[22]);assert.equal(m.partialToday,true);assert(!m.common.has(days[23]));});
test('no finance, no complete claim',()=>{const {reports,detail}=scenario();const d=detail.filter(x=>x.kind!=='wbLedger');const m=buildDataCoverage(reports,d,cfg);assert.equal(m.first,null);assert.equal(m.prefix,null);assert.equal(m.missing,3);});
test('partial newer snapshot keeps last accepted date but flags incomplete',()=>{const {reports,detail}=scenario();detail.find(x=>x.kind==='orders').stale=true;const m=buildDataCoverage(reports,detail,cfg);assert.equal(m.prefix,days[22]);assert.equal(m.fresh,false);assert.equal(m.missing,1);});
test('financial date marker range not inferred from transaction qty',()=>{const {reports,detail}=scenario();const w=detail.find(x=>x.kind==='wbLedger');w.rows=[entry(days[5],'coverage',0,0,days[1]),entry(days[22],'coverage',0,0,days[7]),entry(days[6],'sale',1,100,days[6])];const m=buildDataCoverage(reports,detail,cfg);assert.equal(m.first,days[1]);assert.equal(m.prefix,days[5]);assert(!m.rows[3].finance.has(days[6]));});
test('empty access or malformed day never displays completed',()=>{const m=buildDataCoverage([],[],cfg);assert.equal(m.prefix,null);assert.equal(m.fresh,false);assert.equal(m.missing,9);assert.throws(()=>buildDataCoverage([],[],{from:'2026-99-99',today:cfg.today}));});

test('market dates reflect selected shop rather than global lag',()=>{const {reports,detail}=scenario();for(const x of detail){if(x.shop===ym[0]&&x.kind!=='ymOrders'){x.through=days[21];x.rows=x.rows.filter(r=>r[0]<=days[21]);}}const m=buildDataCoverage(reports,detail,cfg);assert.equal(coverageScope(m,'ALL').through,days[21]);assert.equal(coverageScope(m,'OZON').through,days[22]);assert.equal(coverageScope(m,'YM','3382282').through,days[21]);assert.equal(coverageScope(m,'YM','189791').through,days[22]);assert.equal(coverageScope(m,'ALL','189791').rows.length,3);assert.equal(coverageScope(m,'OZON').lastSnapshotAt,asOf);});
test('latest accessible day does not masquerade as full date',()=>{const {reports,detail}=scenario(24);for(const x of detail){if(wb.includes(x.shop)&&x.kind==='wbLedger'){x.through=days[21];x.rows=[entry(days[21],'coverage',0,0,days[0])];}}const s=coverageScope(buildDataCoverage(reports,detail,cfg),'WB');assert.equal(s.through,days[21]);assert.equal(s.latestAvailable,days[23]);assert.equal(s.orderThrough,days[23]);assert.equal(s.financeThrough,days[21]);assert.equal(s.fresh,false);});
