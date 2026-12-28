import {explainLabel, searchGlossary, glossary} from './metric-glossary.mjs?v=20261228-help2';

const LABELS=[
 'th','dt','legend','h1','h2','h3','h4',
 '.abx-kpi > small:first-child','.abx-card-metric > small','.abx-card-buy > small','.abx-card-foot > small','.abx-group strong','.abx-metric-tabs button','.abx-mode button',
 '.xc-label','.xc-line > span:first-child','.summary-kpi-label','.summary-metric-label','.summary-director-label',
 '.sp-hero-card > p:first-child','.sp-stage-label','.sp-detail > span:first-child','.sp-muted b',
 '.ux-kpi > div > small','.ue-kpi > small:first-child','.ux-flow-row > div > b:first-child','.ux-account-metrics > span','.ux-detail-grid dt',
 '.op360-stage > span:first-child','.op360-exp > summary > span:first-child','.op360-exp-body > div > span:first-child',
 '.fs-warehouse-label','.fs-eyebrow','.cost-kpi>small:first-child','.cost-item>small','.cost-item label:has(input[data-cost-value])','.cost-rate-editor label','label','.kpi-card > div:first-child','.kpi-label','.kpi-card > small:first-child',
 '.cash-account-heading > span:first-child','.finance-key','.finance-label','.finance-line-label',
 '.wf-row > span:first-child','.wf-sub > span:first-child','.wf-tot > span:first-child',
 '.finished-totals [class*="label"]','.card-title','.stat-label','.metric-label',
 '#tab-cost label > span:first-child','label > span:first-child'
].join(',');
const ID='skos-metric-help-dialog';
const direct=new WeakMap();
const exclusions='[hidden],.hidden,[aria-hidden="true"],#'+ID;
const interactive='button,a,summary,label,input,select,textarea,[role="button"],[role="tab"]';
let dialog,returnFocus,scheduled=false,observer;
function contextOf(el){
 const s=el.closest('section[id^="tab-"],#page-unit');
 return s?.id==='page-unit'?'unit':s?.id.replace(/^tab-/,'')||'';
}
function ownLabel(el){
 // Keep line breaks between text nodes and omit badges / decoration / controls / values.
 const copy=el.cloneNode(true);
 for(const e of copy.querySelectorAll('[aria-hidden="true"],.xc-pill,.skh-help-icon,svg,input,select,textarea,option'))e.remove();
 return [...textNodes(copy)].join(' ').replace(/\s+/g,' ').trim();
}
function* textNodes(node){
 for(const child of node.childNodes){if(child.nodeType===3&&child.nodeValue.trim())yield child.nodeValue;else if(child.nodeType===1)yield* textNodes(child);}
}
function resolve(el){
 const c=contextOf(el);
 if(el.matches('.abx-group strong'))return explainLabel(el.textContent,c);
 if(el.matches('.cost-item label:has(input[data-cost-value])'))return glossary.find(x=>x.id==='cogs');
 const label=ownLabel(el);
 return label.length<=120?explainLabel(label,c):null;
}
function addIcon(el,entry){
 // For true controls with existing actions, only the separate icon opens help; the button still sorts/filters.
 let icon=el.querySelector(':scope > .skh-help-icon');
 if(!icon){
  icon=document.createElement('span');icon.className='skh-help-icon';icon.setAttribute('aria-hidden','true');icon.textContent='?';el.append(icon);
 }
 icon.setAttribute('title','Что означает: '+entry.title);
 direct.set(icon,entry.id);el.dataset.metricHelpButton=entry.id;
}
function clear(el){
 if(el.dataset.metricHelp){delete el.dataset.metricHelp;if(el.dataset.skhAddedTab==='1'){el.removeAttribute('tabindex');delete el.dataset.skhAddedTab;}if(el.dataset.skhAddedRole==='1'){el.removeAttribute('role');delete el.dataset.skhAddedRole;}el.removeAttribute('data-skh-title');}
 if(el.dataset.metricHelpButton){delete el.dataset.metricHelpButton;el.querySelector(':scope > .skh-help-icon')?.remove();}
 direct.delete(el);
}
function decorate(el){
 if(el.closest(exclusions))return;
 const entry=resolve(el);if(!entry){clear(el);return;}
 const isNative=el.matches('button,a,summary,label,input,select,textarea,[role=tab]')||(el.getAttribute('role')==='button'&&el.dataset.skhAddedRole!=='1');
 if(isNative&&!el.matches('button,summary,label'))return;
 if(el.querySelector('input,select,textarea,button,a,[role="button"]')&&!isNative)return;
 if(el.matches('button,summary,label')){addIcon(el,entry);return;}
 if(el.dataset.metricHelp===entry.id)return;
 el.dataset.metricHelp=entry.id;el.dataset.skhTitle='Что означает: '+entry.title;direct.set(el,entry.id);
 // Keep TH/DT/heading semantics. Existing card buttons remain separate actionable targets.
 if(!el.closest(interactive)){
  if(!el.hasAttribute('tabindex')){el.tabIndex=0;el.dataset.skhAddedTab='1';}
  if(['SPAN','SMALL','DIV','P','B','STRONG'].includes(el.tagName)&&!el.hasAttribute('role')){el.setAttribute('role','button');el.dataset.skhAddedRole='1';}
 }
}
function activeSections(){
 const roots=[...document.querySelectorAll('.content > section,.content > #page-unit')].filter(e=>!e.hidden&&!e.classList.contains('hidden'));
 return roots.length?roots:[document.querySelector('.content')].filter(Boolean);
}
function scan(){
 scheduled=false;
 for(const root of activeSections())for(const el of root.querySelectorAll(LABELS))decorate(el);
 // Product drilldowns and other already-open dialogs are not always direct child sections.
 for(const root of document.querySelectorAll('dialog[open]:not(#'+ID+')'))for(const el of root.querySelectorAll(LABELS))decorate(el);
}
function schedule(){if(scheduled)return;scheduled=true;setTimeout(scan,70);}
function node(tag,cls,text){
 const x=document.createElement(tag);if(cls)x.className=cls;if(text)x.textContent=text;return x;
}
function showDialog(){
 if(!dialog){
  dialog=document.createElement('dialog');dialog.id=ID;dialog.className='skh-dialog';
  dialog.setAttribute('aria-labelledby','skh-title');dialog.addEventListener('close',()=>{returnFocus?.isConnected&&returnFocus.focus?.({preventScroll:true});returnFocus=null;});
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
  document.body.append(dialog);
 }
 if(!dialog.open){returnFocus=document.activeElement;dialog.showModal();}
 return dialog;
}
function header(title,subtitle,back=false){
 const h=node('header','skh-head');const div=node('div','');div.append(node('small','skh-kicker','SKOS FINANCE · ПРОСТЫМИ СЛОВАМИ'));
 const ht=node('h2','',title);ht.id='skh-title';div.append(ht,node('p','',subtitle));h.append(div);
 const close=node('button','skh-x','×');close.type='button';close.setAttribute('aria-label','Закрыть пояснение');close.onclick=()=>dialog.close();h.append(close);return h;
}
function infoBox(title,body,cls=''){
 const box=node('section','skh-info '+cls);box.append(node('h3','',title),node('p','',body));return box;
}
function showEntry(id,fromList=false){
 const e=glossary.find(x=>x.id===id);if(!e)return;
 const d=showDialog();d.replaceChildren(header(e.title,'Что это и для чего нужен этот показатель.'));
 const main=node('div','skh-content');main.append(infoBox('1. Что означает',e.meaning),infoBox('2. Как считается',e.formula,'skh-formula'),infoBox('3. Пример',e.example,'skh-example'));
 if(e.important)main.append(infoBox('4. Важно не перепутать',e.important,'skh-caution'));
 const actions=node('div','skh-actions');const more=node('button','skh-back','Все показатели');more.type='button';more.onclick=showList;const ok=node('button','skh-ok','Понятно');ok.type='button';ok.onclick=()=>d.close();actions.append(more,ok);main.append(actions);d.append(main);ok.focus({preventScroll:true});
}
function showList(){
 const d=showDialog();d.replaceChildren(header('Словарь показателей','Выберите любой термин. Все пояснения на простом языке.'));
 const main=node('div','skh-content');const label=node('label','skh-search-label','Найти показатель');const input=node('input','skh-search');input.type='search';input.placeholder='Например: выкуп, логистика, прибыль';label.append(input);const out=node('div','skh-list');const count=node('p','skh-count');main.append(label,count,out);d.append(main);
 const draw=()=>{const rs=searchGlossary(input.value);count.textContent=rs.length+' из '+glossary.length+' показателей';out.replaceChildren(...rs.map(e=>{let b=node('button','skh-list-item');b.type='button';b.append(node('strong','',e.title),node('span','',e.meaning));b.onclick=()=>showEntry(e.id,true);return b;}));};
 input.oninput=draw;draw();input.focus({preventScroll:true});
}
function clickHelp(e){
 const el=e.target?.closest?.('[data-metric-help],.skh-help-icon');
 if(!el||el.closest('#'+ID))return;
 const id=el.classList.contains('skh-help-icon')?direct.get(el)||el.parentElement?.dataset.metricHelpButton:el.dataset.metricHelp;
 if(!id)return;
 e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();showEntry(id);
}
function keyHelp(e){
 if(!['Enter',' '].includes(e.key))return;
 const el=e.target?.closest?.('[data-metric-help]');if(!el||el!==e.target||!el.dataset.metricHelp||el.closest('button,a,summary,label'))return;
 e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();showEntry(el.dataset.metricHelp);
}
function mount(){
 const top=document.getElementById('skos-topbar-actions');
 if(top&&!document.getElementById('skos-metric-help')){
  const b=node('button','btn skh-global','? Показатели');b.id='skos-metric-help';b.type='button';b.title='Словарь показателей: что означает каждая цифра';b.setAttribute('aria-haspopup','dialog');b.onclick=showList;top.append(b);
 }
 document.addEventListener('click',clickHelp,true);document.addEventListener('keydown',keyHelp,true);
 // Observe rendering only. The data attributes and tabindex added by this module are not observed.
 const root=document.querySelector('.main-wrap')||document.body;
 observer=new MutationObserver(records=>{if(records.some(r=>!r.target.closest?.('#'+ID)))schedule();});
 observer.observe(root,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class','hidden','open']});
 document.addEventListener('close',schedule,true);document.addEventListener('toggle',schedule,true);
 scan();
}
if(typeof document!=='undefined'){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();}
