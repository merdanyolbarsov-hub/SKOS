(() => {
'use strict';
const fmt=time=>new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(time)+' МСК';
const statusLabels={queued:'Запрос в очереди',running:'Обновление выполняется',complete:'Обновление подтверждено',partial:'Обновлено частично',expired:'Запрос требует проверки'};
const partLabels={running:'в работе',success:'проверено',partial:'частично',failed:'ошибка'};
let activeStore=null, timer, busy=false, data=null,lastRead=0, readingStore=null,readEpoch=0;
function mount(){
  const existing=document.getElementById('skos-refresh-all');
  if(existing)return existing;
  const target=document.querySelector('#tab-dash .summary-overview-heading');
  if(!target)return null;
  const root=document.createElement('div');
  root.id='skos-refresh-all';root.className='skos-refresh-all';root.hidden=true;
  root.innerHTML='<div class="skos-refresh-heading"><span class="skos-refresh-icon" aria-hidden="true">◷</span><div><strong>Обновления данных</strong><small>Автоматически · ежедневно в 00:05 МСК</small><small data-refresh-summary>Проверяем состояние…</small></div></div><details data-refresh-details><summary><span data-refresh-compact>Статус обновления</span></summary><div class="skos-refresh-panel"><p role="status" data-refresh-message>Читаем состояние…</p><p data-refresh-last></p><p class="skos-refresh-explain">Площадкам требуется время для формирования отчётов. Обновление считается завершённым только после загрузки и сверки данных. Ручная выгрузка через сайт отключена; отчёт по запросу можно получить у DOT.</p><button type="button" class="btn" data-refresh-read>Проверить статус</button><details data-refresh-worker hidden><summary>Отметки DOT (владелец)</summary><p>Только после фактической загрузки и сверки.</p><select data-refresh-job aria-label="Цикл"></select><select data-refresh-market aria-label="Площадка"><option value="ozon">Ozon</option><option value="wb">Wildberries</option><option value="ym">Яндекс Маркет</option><option value="payouts">Выплаты</option></select><select data-refresh-state aria-label="Результат"><option value="running">В работе</option><option value="success">Загружено и сверено</option><option value="partial">Частично</option><option value="failed">Ошибка</option></select><button type="button" class="btn" data-refresh-save>Сохранить отметку</button><button type="button" class="btn" data-refresh-scheduled>Зарегистрировать плановый цикл</button></details></div></details>';
  target.after(root);
  root.querySelector('[data-refresh-read]').onclick=()=>refresh(true);
  root.querySelector('[data-refresh-scheduled]').onclick=()=>act(store=>store.scheduled(),'Плановый цикл зарегистрирован.');
  root.querySelector('[data-refresh-save]').onclick=()=>act(store=>store.progress(root.querySelector('[data-refresh-job]').value,root.querySelector('[data-refresh-market]').value,root.querySelector('[data-refresh-state]').value),'Отметка сохранена.');
  root.querySelector('[data-refresh-details]').addEventListener('toggle',()=>{if(root.querySelector('[data-refresh-details]').open)void refresh(true);});
  return root;
}
function paint(root,store){
  const q=s=>root.querySelector(s), model=window.skosRefreshModel;
  const last=data?.pending||data?.latest;
  q('[data-refresh-compact]').textContent=data?.pending?'Запрос в очереди / выполняется':last?.status==='running'?'Плановое обновление выполняется':last?.status==='partial'?'Последнее обновление: частично':data?.lastSuccess?'Обновлено: '+fmt(data.lastSuccess.completedAt):last?.status==='expired'?'Запрос требует проверки':'Нет подтверждённого полного обновления';
  root.dataset.refreshTone=last?.status||'unknown';
  const latestMark=last?.finished?Math.max(last.request,...Object.values(last.parts).map(p=>p.time||0)):last?.request;
  q('[data-refresh-summary]').textContent=Number.isFinite(latestMark)?(last.finished?'Последний цикл: ':'Запрос: ')+fmt(latestMark):'Последний цикл: нет подтверждённого времени';
  q('[data-refresh-last]').textContent=data?.lastSuccess?'Последнее полное подтверждение: '+fmt(data.lastSuccess.completedAt):'В проверенных последних циклах полное обновление не подтверждено.';
  let label=last?statusLabels[last.status]+' · '+fmt(last.request):data?'Нет зарегистрированных запросов.':'Читаем состояние очереди…';
  if(last)label+=' · '+model.markets.map(m=>model.titles[m]+': '+(partLabels[last.parts[m]?.state]||'ожидает')).join('; ');
  q('[data-refresh-message]').textContent=label;
  q('[data-refresh-worker]').hidden=!store.canManage();
  const selector=q('[data-refresh-job]'),selected=selector.value;
  selector.replaceChildren(...(data?.list||[]).filter(j=>!j.complete).slice(0,8).map(j=>{
    const option=document.createElement('option');option.value=j.id;option.textContent=fmt(j.request)+(j.mode==='manual'?' · вручную':' · плановый');return option;
  }));
  if([...selector.options].some(o=>o.value===selected))selector.value=selected;
  else if(data?.pending&&[...selector.options].some(o=>o.value===data.pending.id))selector.value=data.pending.id;
  q('[data-refresh-save]').disabled=!selector.value||busy;
}
async function refresh(force=false){
  const root=mount(),store=window.skosRefreshControl;
  if(!root)return;
  root.hidden=!store;
  if(!store){data=null;activeStore=null;return;}
  if(store!==activeStore){data=null;activeStore=store;lastRead=0;force=true;}
  // A single initial read establishes the badge. A closed, idle panel does
  // not query historical markers every five minutes in each visible tab.
  // Explicit refresh/open and known pending manual requests still work.
  if(!force&&!root.querySelector('[data-refresh-details]').open&&!data?.pending)return;
  if(!force&&Date.now()-lastRead<300000)return;
  if(busy||readingStore===store)return;
  readingStore=store;const epoch=++readEpoch;
  try{
    lastRead=Date.now();const next=await store.read();
    if(window.skosRefreshControl!==store||epoch!==readEpoch)return;
    data=next;paint(root,store);
  }catch(e){
    if(window.skosRefreshControl!==store||epoch!==readEpoch)return;
    root.querySelector('[data-refresh-message]').textContent='Статус недоступен. Запрос не подтверждён.';
    root.querySelector('[data-refresh-compact]').textContent='Статус недоступен';root.querySelector('[data-refresh-summary]').textContent='Не удалось проверить состояние';
  }finally{if(readingStore===store)readingStore=null;}
}
async function act(action,message){
  const root=mount(),store=window.skosRefreshControl;if(busy||!store?.canManage())return;
  busy=true;++readEpoch;root.querySelector('[data-refresh-details]').open=true;paint(root,store);
  root.querySelector('[data-refresh-message]').textContent='Сохраняем запрос или отметку в облаке…';
  root.querySelector('[data-refresh-compact]').textContent='Подтверждаем действие…';
  try{
    await action(store);
    if(window.skosRefreshControl!==store)return;
    data=await store.read();lastRead=Date.now();paint(root,store);
  }catch(e){
    if(window.skosRefreshControl===store){root.querySelector('[data-refresh-message]').textContent='Не удалось подтвердить действие: '+String(e.message||e);root.querySelector('[data-refresh-compact]').textContent='Действие не подтверждено';}
  }finally{busy=false;if(window.skosRefreshControl===store){root.querySelector('[data-refresh-save]').disabled=!root.querySelector('[data-refresh-job]').value;}}
}
function tick(){if(document.hidden)return;void refresh();}
document.addEventListener('visibilitychange',tick);
for(const ev of ['skos-dot-reports-updated','skos-sales-details-updated'])document.addEventListener(ev,()=>{if(!document.hidden)void refresh(true);});
timer=setInterval(tick,15000);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',tick);else tick();
})();
