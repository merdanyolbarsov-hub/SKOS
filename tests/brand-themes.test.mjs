import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {realizationComparison,overviewData,paintExecutiveCross} from '../summary-executive-cross.mjs';
let code=fs.readFileSync(new URL('../themes.js',import.meta.url),'utf8');
const choices=['slate','day','winter','spring','summer','autumn','auto','executive','studio'];
function launch(local={}){
 const storage={...local},root={dataset:{}},select={value:''},motion={checked:false},canvas={getContext:()=>null,hidden:false};
 let ready;
 vm.runInNewContext(code,{document:{documentElement:root,hidden:false,addEventListener(e,cb){if(e==='DOMContentLoaded')ready=cb},getElementById(id){return {'skos-theme-select':select,'skos-theme-motion':motion,'skos-theme-canvas':canvas}[id]}},localStorage:{getItem:key=>storage[key],setItem:(k,v)=>storage[k]=v},window:{matchMedia:()=>({matches:false,addEventListener(){}}),addEventListener(){}},cancelAnimationFrame(){},Date});
 ready();return {storage,root,select,canvas};
}
test('all nine themes preserve and restore the selected setting, branded themes have no animation',()=>{
 for(const t of choices){const p=launch({skos_theme:t,skos_executive_theme_intro:'yes'});assert.equal(p.select.value,t);if(t!=='auto')assert.equal(p.root.dataset.theme,t);
 for(const target of ['executive','studio']){p.select.value=target;p.select.onchange();assert.equal(p.root.dataset.theme,target);assert.equal(p.storage.skos_theme,target);assert.equal(p.canvas.hidden,true);assert.equal(launch(p.storage).root.dataset.theme,target)}}
});
test('new installation defaults to Executive, invalid storage falls back',()=>{assert.equal(launch().root.dataset.theme,'executive');assert.equal(launch({skos_theme:'invalid'}).root.dataset.theme,'slate')});
test('realization bars match actual normalized sources, preserve zero, negative and missing',()=>{
 const rows=realizationComparison({OZON:{rev:100,coverage:69,expected:69},WB:{rev:-50,finCoverage:68,expected:69},YM:{rev:null,finCoverage:0,expected:69}},['OZON','WB','YM']);
 assert.deepEqual(rows.map(x=>[x.value,x.width,x.partial,x.known]),[[100,100,false,true],[-50,50,true,true],[null,0,true,false]]);
 assert.equal(realizationComparison({WB:{rev:0,finCoverage:69,expected:69}},['WB'])[0].known,true);
});
test('the comparison cannot alter the accounting inputs or fabricate a missing amount',()=>{
 const data={OZON:{rev:100,coverage:69,expected:69},YM:{rev:null,expected:69}};const snapshot=structuredClone(data);realizationComparison(data,['YM']);assert.deepEqual(data,snapshot);
 const host={innerHTML:'',querySelectorAll:()=>[]};const oz={coverage:1,expected:1,sums:{rev:100.23,ret:10.23,orders:2,orderedUnits:3}};paintExecutiveCross(host,oz,{}, {},'ALL');assert.match(host.innerHTML,/Реализация по площадкам/);assert.match(host.innerHTML,/90,00 ₽/);assert.match(host.innerHTML,/отсутствующие данные обозначены/);
});
test('only presentation files and theme choice are wired into the live index',()=>{
 const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.match(html,/value="studio">SKOS Studio/);assert.match(html,/skos-brand-themes\.css\?v=/);assert.match(html,/themes\.js\?v=20261224-brand-themes/);
});
