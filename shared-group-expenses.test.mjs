import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
test('group expense is monthly, not allocated or an automatic tax deduction',()=>{
 const W={db:{erp:{groupExpenseTotalsV1:{'2026-11':120,'2026-12':300}}}};
 const ctx=vm.createContext({window:W,document:{getElementById:()=>null}});
 for(const file of ['shared-group-expenses.js','cost-cloud-register.js'])vm.runInContext(readFileSync(new URL(file,import.meta.url),'utf8'),ctx);
 const e=W.SkosGroupExpenses;
 assert.equal(e.total(W.db,'2026-12','2026-12'),30000);
 assert.equal(e.total(W.db,'2026-11','2026-12'),42000);
 assert.equal(e.total(W.db,'2026-10','2026-10'),null);
 const base={erp:{groupExpenseTotalsV1:{}},reports:[{id:'unchanged'}],locked:{}};
 const local=structuredClone(base);local.erp.groupExpenseTotalsV1['2026-12']=300;
 const result=W.SkosCostCloud.plan(base,base,local,new Set());
 assert.equal(result.groupExpenses,1);assert.equal(result.data.erp.groupExpenseTotalsV1['2026-12'],300);assert.equal(result.data.reports[0].id,'unchanged');
 assert.equal(W.SkosCostCloud.mergeIncoming(result.data,base,base).group['2026-12'],300);
 assert.throws(()=>W.SkosCostCloud.plan({...base,locked:{'2026-12':true}},base,local,new Set()),/Некорректная/);
});
