import {NIGHTLY_TYPE,NIGHTLY_LIMIT,normalizeNightly,submitNightly} from './dot-nightly-batch.mjs';
const hours = [0,3,6,9,12,15,18,21];
const timeZone = 'Europe/Moscow';
const markets = {WB:'Wildberries',OZON:'Ozon',YM:'Яндекс Маркет'};
const numeric = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const localClock = new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',hourCycle:'h23'});
const calendar = new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',dateStyle:'long'});
const timestamp = new Intl.DateTimeFormat('ru-RU',{timeZone,dateStyle:'short',timeStyle:'short'});
const hourText = hour=>String(hour).padStart(2,'0')+':00';
const slotText = hour=>hourText(hour)+'–'+hourText(hour+3);
const clockParts = now=>Object.fromEntries(localClock.formatToParts(now).map(part=>[part.type,part.value]));
const clockDate = ({year,month,day})=>[year,month,day].join('-');
const moscowDay = ()=>clockDate(clockParts(new Date()));
const previousDays = (date,days)=>new Date(Date.parse(date+'T00:00:00Z')-days*86400000).toISOString().slice(0,10);
const displayDay = date=>calendar.format(new Date(date+'T00:00:00Z'));

function completedSlot(now=new Date()) {
  const previous = new Date(now.valueOf()-3*60*60*1000);
  const parts = clockParts(previous);
  return {date:clockDate(parts),slot:Math.floor(Number(parts.hour)/3)*3};
}

function dateValue(value) {
  if (typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return '';
  const date = new Date(value+'T00:00:00Z');
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0,10)===value ? value : '';
}

function linkSlot(value) {
  return hours.find(hour=>value===hourText(hour) || value===String(hour) || value===String(hour).padStart(2,'0'));
}

function errorText(error,operation) {
  if (error?.code==='dot-report-conflict' || error?.status===409) {
    return 'За этот интервал отчёт уже получен. Вы можете открыть сохранённый отчёт или выбрать другой интервал.';
  }
  if (error?.status===403 || error?.code==='permission-denied') {
    return operation==='submit' || operation==='history' ? 'Отправка отчётов закрыта. Попросите владельца проверить ваше разрешение.' :
      'Доступ к отчётам DOT закрыт. Если вы уже вошли в SKOS, владелец может проверить правила доступа к разделу.';
  }
  if (error?.status===401 || error?.code==='unauthenticated') return 'Войдите в SKOS и повторите действие.';
  if (error?.status===400) return error.message || 'Проверьте дату, интервал и данные отчёта.';
  return {
    submit:'Не удалось подтвердить отправку. Можно повторить её с той же датой и интервалом.',
    history:'Не удалось подтвердить приём истории. Повторите отправку этой же пачки.',
    access:'Не удалось проверить разрешение на отправку.',
    manage:'Не удалось изменить доступ. Обновите раздел и проверьте разрешение.',
    list:'Не удалось загрузить отчёты. Обновите раздел.'
  }[operation];
}

function show(node,value) {
  node.textContent = value;
  node.hidden = !value;
}

const format = (value,unit)=>Number.isFinite(value) ? numeric.format(value)+' '+unit : '';
const joined = (...values)=>values.filter(Boolean).join(' · ') || '—';
const remaining = (gross,returns)=>Number.isFinite(gross) && Number.isFinite(returns) ?
  (Math.round(gross*100)-Math.round(returns*100))/100 : null;
const reportScope = row=>joined(markets[row.mp] || row.mp,row.org,row.shop,row.scheme);
const reportColumns = [
  ['Площадка и юрлицо',reportScope],
  ['Заказы',({values})=>joined(Number.isFinite(values.orders) ? 'Заказов '+numeric.format(values.orders) : '',
    format(values.orderedUnits,'шт.'),format(values.orderedBuyerRub,'₽'))],
  ['Продажи до возвратов',({values})=>joined(format(values.sQty,'шт.'),format(values.rev,'₽'))],
  ['Возвраты',({values})=>joined(format(values.rQty,'шт.'),format(values.ret,'₽'))],
  ['Чистая выручка',({values})=>format(remaining(values.rev,values.ret),'₽') || '—'],
  ['Себестоимость',({values})=>format(values.cogs,'₽') || '—'],
  ['Начислено к выплате',({values})=>format(values.pay,'₽') || '—']
];

function parseJson(body) {
  try {return JSON.parse(body);}
  catch {throw new Error('Данные не читаются как JSON. Проверьте кавычки и запятые.');}
}

function dotSource() {
  const schema = window.skosDotMarketplaceSchema;
  if (!schema) throw new Error('Проверка формата пока недоступна. Обновите страницу.');
  const orgs = window.db?.orgs || [];
  const entity = window.skosSummaryMarketplace.legalEntities(orgs);
  const permitted = payload=>schema.accountPayload(payload);
  return {schema,entity,permitted};
}

function pilotError() {
  return new Error('Укажите ID кабинета Ozon: ООО СКОС 3382282, MSKOS 189791 или KEMOFF 721932. Кабинеты не должны пересекаться.');
}

function intervalPayload(body,date,slot) {
  const input = parseJson(body);
  if (Array.isArray(input?.reports)) throw new Error('Для списка reports выберите режим «История за 90 дней».');
  if (input && typeof input==='object' && !Array.isArray(input)) {
    if (Object.hasOwn(input,'date') && dateValue(input.date)!==date) throw new Error('Дата в JSON отличается от даты отчёта.');
    if (Object.hasOwn(input,'slot') && linkSlot(String(input.slot))!==slot) throw new Error('Интервал в JSON отличается от выбранного.');
    delete input.date;
    delete input.slot;
  }
  const {schema,entity,permitted} = dotSource();
  const unmerged = schema.normalize(input);
  const payload = schema.normalize({...unmerged,rows:unmerged.rows.map(row=>({...row,org:entity(row.org,row.mp)}))});
  if (!permitted(payload)) throw pilotError();
  return payload;
}

function historyPayload(body,today) {
  const input = parseJson(body);
  if (Array.isArray(input) || Array.isArray(input?.rows)) throw new Error('Для одного отчёта выберите режим «Один интервал».');
  const {schema,entity,permitted} = dotSource();
  if (!schema.normalizeHistory) throw new Error('Загрузка истории пока недоступна. Обновите страницу.');
  const payload = schema.normalizeHistory(input,today,{normalizeOrg:entity});
  const outsidePilot = payload.reports.find(report=>!permitted(report));
  if (outsidePilot) throw new Error('Отчёт за '+outsidePilot.date+' · '+pilotError().message);
  return payload;
}

function buildView(root) {
  const options = hours.map(hour=>`<option value="${hour}">${slotText(hour)}</option>`).join('');
  root.innerHTML = `
    <div class="card">
      <header class="card-header">
        <h1 class="card-title" id="dot-reports-title">Отчёты DOT</h1>
        <div class="row-actions">
          <button type="button" class="btn" data-dot-refresh>Обновить</button>
          <button type="button" class="btn" data-dot-archive>Архив и ручные отчёты</button>
        </div>
      </header>
      <p class="section-hint">Ozon · ООО «СКОС» / MSKOS FASHION / KEMOFF</p>
      <div class="form-grid hidden" data-view-filters data-dot-filters hidden>
        <label>Дата отчёта<input type="date" class="input" data-dot-date></label>
        <label>Интервал, МСК<select class="select" data-dot-slot>
          <option value="">Все интервалы</option>${options}
        </select></label>
        <div><button type="button" class="btn" data-dot-latest>К последнему отчёту</button></div>
      </div>
      <p class="section-hint" role="status" data-dot-access-status hidden></p>
      <p class="section-hint" role="status" data-dot-history-status hidden></p>
      <article aria-labelledby="dot-report-heading" data-dot-report hidden>
        <h2 class="card-title" id="dot-report-heading"></h2>
        <p class="section-hint" data-dot-report-meta></p>
        <div data-dot-structured hidden>
          <div class="bank-review-table" tabindex="0" aria-label="Показатели отчёта DOT">
            <table><thead><tr>${reportColumns.map(([label])=>'<th scope="col">'+label+'</th>').join('')}</tr></thead>
              <tbody data-dot-report-rows></tbody></table>
          </div>
          <div data-dot-reasons hidden>
            <h3 class="card-title">Причины возвратов</h3>
            <ul class="section-hint" data-dot-reason-rows style="padding-inline-start:18px"></ul>
          </div>
          <details class="section-hint">
            <summary>JSON отчёта</summary>
            <pre class="input" data-dot-raw-json tabindex="0"
              style="font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;max-block-size:24rem;overflow:auto"></pre>
          </details>
        </div>
        <div data-dot-legacy hidden>
          <p class="section-hint">Архивный текст отчёта</p>
          <pre class="input" data-dot-report-body dir="auto" tabindex="0"
            style="font:inherit;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;max-block-size:min(65vh,42rem);overflow:auto"></pre>
        </div>
      </article>
    </div>
    <form class="card" data-view-form data-dot-send aria-labelledby="dot-submit-title" hidden>
      <header class="card-header"><h2 class="card-title" id="dot-submit-title">Новый отчёт DOT</h2></header>
      <div class="form-grid">
        <label>Режим отправки<select class="select" name="mode">
          <option value="interval">Один интервал</option>
          <option value="history">История за 90 дней</option>
          <option value="details">Детализация движения товаров</option>
          <option value="nightly">Общее обновление · все площадки</option>
        </select></label>
        <label data-dot-interval>Дата отчёта<input class="input" type="date" name="date" required></label>
        <label data-dot-interval>Интервал, МСК<select class="select" name="slot">${options}</select></label>
      </div>
      <label class="section-hint" style="display:block;margin-block:10px 4px">Загрузить JSON из файла <input class="input" type="file" accept=".json,application/json" data-dot-json-file></label>
      <label class="section-hint" for="dot-report-text" style="display:block;margin-block:10px 4px">Данные отчёта в JSON</label>
      <textarea class="input" name="body" id="dot-report-text" rows="8" spellcheck="false" autocapitalize="off"
        aria-describedby="dot-json-help" required></textarea>
      <p class="section-hint" id="dot-json-help">Вставьте JSON по выбранным кабинетам Ozon. В «Сводке» выберите отдельный магазин.</p>
      <details class="section-hint">
        <summary>Формат JSON</summary>
        <p>В примере условные цифры. Для каждого кабинета и схемы используйте отдельную строку. Указывайте суммы в рублях, а количество в штуках.
          Пропускайте поля, если значения отсутствуют. В поле rev укажите продажи до возвратов, в ret — сумму возвратов.</p>
        <pre class="input" style="font:inherit;white-space:pre-wrap;overflow-wrap:anywhere" data-dot-example></pre>
      </details>
      <div class="row-actions" style="margin-top:8px">
        <button type="submit" class="btn btn-primary">Отправить отчёт DOT</button>
        <label data-dot-correction hidden><input type="checkbox" name="correct"> Добавить другой кабинет или исправить существующий отчёт (исходная версия сохранится)</label>
      </div>
      <p class="section-hint" role="status" data-dot-submit-status hidden></p>
      <details class="section-hint" data-dot-history-results hidden>
        <summary>Результаты по датам</summary>
        <ul data-dot-history-receipts style="padding-inline-start:18px"></ul>
      </details>
    </form>
    <div class="card" data-dot-manage data-owner-action hidden>
      <label><input type="checkbox" data-dot-permission> Разрешить читателю отправлять отчёты DOT</label>
      <p class="section-hint">Разрешение действует только в разделе «Отчёты DOT».</p>
      <p class="section-hint" role="status" data-dot-permission-status hidden></p>
    </div>`;
  root.setAttribute('aria-labelledby','dot-reports-title');

  const get = selector=>root.querySelector(selector);
  const form = get('[data-dot-send]'), report = get('[data-dot-report]');
  const filters = get('[data-dot-filters]'), refresh = get('[data-dot-refresh]');
  const date = get('[data-dot-date]'), slot = get('[data-dot-slot]'), latest = get('[data-dot-latest]');
  const historyStatus = get('[data-dot-history-status]'), submitStatus = get('[data-dot-submit-status]');
  const accessStatus = get('[data-dot-access-status]');
  const manage = get('[data-dot-manage]'), permission = get('[data-dot-permission]');
  const permissionStatus = get('[data-dot-permission-status]');
  const submit = form.querySelector('button[type="submit"]');
  const mode = form.elements.mode;
  const correction = get('[data-dot-correction]');
  const historyResults = get('[data-dot-history-results]'), historyReceipts = get('[data-dot-history-receipts]');
  const structured = get('[data-dot-structured]'), legacy = get('[data-dot-legacy]');
  const reportRows = get('[data-dot-report-rows]'), reasonRows = get('[data-dot-reason-rows]');
  const reportBody = get('[data-dot-report-body]'), rawJson = get('[data-dot-raw-json]');
  const example = {version:1,rows:[{mp:'OZON',org:'ООО «Скос»',shop:'3382282',values:{
    orders:12,orderedUnits:15,orderedBuyerRub:9000,rev:5400,ret:300,sQty:9,rQty:1,cogs:2300
  },returnReasons:[{reason:'Не подошёл размер',qty:1}]}]};
  const intervalHelp = get('#dot-json-help').textContent;
  const isHistory = ()=>mode.value==='history';
  const isDetails = ()=>mode.value==='details';
  const isNightly = ()=>mode.value==='nightly';
  let store, access, readId=0, sending=false, managing=false, checking=false;
  const active = session=>session===store && session===window.skosDotReportStore;

  const updateControls = ()=>{
    filters.hidden = !store;
    filters.classList.toggle('hidden',!store);
    refresh.disabled = !store || checking || managing;
    slot.disabled = !date.value;
    form.hidden = access?.canSubmit!==true;
    submit.disabled = !access?.canSubmit || sending;
    mode.disabled = sending;
    manage.hidden = access?.canManage!==true;
    correction.hidden=access?.canManage!==true;
    form.elements.correct.disabled=access?.canManage!==true || sending;
    permission.disabled = !access?.canManage || managing || checking;
    permission.checked = access?.viewerCanSubmit===true;
  };

  function paintMode() {
    const history = isHistory(), details=isDetails(), nightly=isNightly(), today = moscowDay();
    const through = previousDays(today,1);
    for (const field of form.querySelectorAll('[data-dot-interval]')) field.classList.toggle('hidden',history||details||nightly);
    form.elements.date.disabled = form.elements.slot.disabled = history||details||nightly;
    submit.textContent = nightly ? 'Загрузить общий пакет' : details ? 'Отправить детализацию' : history ? 'Отправить историю DOT' : 'Отправить отчёт DOT';
    get('#dot-json-help').textContent = nightly ? 'Один общий файл до 50 МБ: проверенные детали всех площадок и дневная история Ozon. Загружается последовательно, без задвоения. При неполном отчёте указываем фактический охват.' : details ? 'Выберите JSON детализации из проверенных выгрузок. Данные сохраняются отдельно от финансов; прежние отчёты не меняются.' : history ?
      'Вставьте доступные дневные итоги отдельных кабинетов Ozon с '+displayDay(previousDays(today,90))+' по '+displayDay(through)+
        ' включительно по Москве. Один итог на дату.' : intervalHelp;
    const model = history ? {version:1,reports:[{date:through,rows:example.rows}]} : example;
    get('[data-dot-example]').textContent = JSON.stringify(model,null,2);
  }

  function clearHistoryReceipts() {
    historyResults.hidden = true;
    historyResults.open = false;
    historyReceipts.replaceChildren();
  }

  mode.onchange = ()=>{
    paintMode();
    show(submitStatus,'');
    clearHistoryReceipts();
  };

  function setSelection(selectedDate='',selectedSlot) {
    date.value = selectedDate;
    slot.value = selectedSlot==null || !selectedDate ? '' : String(selectedSlot);
    updateControls();
  }

  function selectionToUrl() {
    const url = new URL(location.href);
    if (url.searchParams.get('view')!=='dot-reports') return;
    if (date.value) url.searchParams.set('date',date.value);
    else url.searchParams.delete('date');
    if (date.value && slot.value) url.searchParams.set('slot',hourText(Number(slot.value)));
    else url.searchParams.delete('slot');
    history.replaceState(history.state,'',url);
  }

  function showReport(row) {
    get('#dot-report-heading').textContent = date.value ? 'Отчёт за выбранную дату' : 'Последний отчёт';
    const day = dateValue(row.date);
    const received = row.receivedAt ? new Date(row.receivedAt) : null;
    get('[data-dot-report-meta]').textContent = [
      day ? calendar.format(new Date(day+'T00:00:00Z')) : '',
      hours.includes(row.slot) ? slotText(row.slot)+' МСК' : '',
      typeof row.id==='string' ? '№ '+row.id : '',
      received && Number.isFinite(received.valueOf()) ? 'Получен '+timestamp.format(received)+' МСК' : ''
    ].filter(Boolean).join(' · ');
    const rows = row.payload?.rows;
    const typed = Array.isArray(rows) && rows.length>0;
    structured.hidden = !typed;
    legacy.hidden = typed;
    reportBody.textContent = !typed && typeof row.body==='string' ? row.body : '';
    rawJson.textContent = typed ? JSON.stringify(row.payload,null,2) : '';
    reportRows.replaceChildren();
    reasonRows.replaceChildren();
    if (typed) {
      for (const source of rows) {
        const tr = document.createElement('tr');
        for (const [index,[,field]] of reportColumns.entries()) {
          const cell = tr.insertCell();
          cell.textContent = field(source);
          if (index>0) cell.className = 'num';
        }
        reportRows.append(tr);
        for (const {reason,qty} of source.returnReasons || []) {
          const item = document.createElement('li');
          item.textContent = joined(reportScope(source),reason,format(qty,'шт.'));
          reasonRows.append(item);
        }
      }
    }
    get('[data-dot-reasons]').hidden = !reasonRows.childElementCount;
    report.hidden = false;
    show(historyStatus,'');
  }

  async function loadReports() {
    const session = store, request = ++readId;
    report.hidden = true;
    if (!session) {
      show(historyStatus,'Войдите в SKOS, чтобы открыть отчёты DOT.');
      return;
    }
    show(historyStatus,'Загружаем отчёты…');
    const selectedDate = dateValue(date.value), selectedSlot = slot.value;
    try {
      const rows = await session.list(selectedDate || undefined);
      if (!active(session) || request!==readId) return;
      const found = selectedSlot==='' ? rows[0] : rows.find(row=>row.slot===Number(selectedSlot));
      if (found) showReport(found);
      else show(historyStatus,selectedDate ? 'За выбранный интервал отчёт пока не получен.' : 'Отчётов DOT пока нет.');
    } catch (error) {
      if (active(session) && request===readId) show(historyStatus,errorText(error,'list'));
    }
  }

  async function loadAccess() {
    if (!store || checking) return;
    const session = store;
    checking = true;
    updateControls();
    try {
      const result = await session.access();
      if (active(session)) {
        access = result;
        show(accessStatus,access.canSubmit ? '' : 'Отправка отчётов доступна с разрешения владельца.');
      }
    } catch (error) {
      if (active(session)) {
        access = null;
        show(accessStatus,errorText(error,'access'));
      }
    } finally {
      if (active(session)) {
        checking = false;
        updateControls();
      }
    }
  }

  const reload = ()=>Promise.all([loadAccess(),loadReports()]);
  refresh.onclick = reload;
  get('[data-dot-archive]').onclick = ()=>window.tab('rep');
  date.onchange = ()=>{
    setSelection(dateValue(date.value));
    selectionToUrl();
    return loadReports();
  };
  slot.onchange = ()=>{
    selectionToUrl();
    return loadReports();
  };
  latest.onclick = ()=>{
    setSelection();
    selectionToUrl();
    return loadReports();
  };

  async function sendHistory(session,payload,today,body,correct) {
    const receipts = await session.submitHistory({payload,today,correct,onProgress:({completed,total})=>{
      if (active(session)) show(submitStatus,'Обработано '+completed+' из '+total+' дат…');
    }});
    if (!active(session)) return;
    const byDate = new Map(receipts.map(receipt=>[receipt.date,receipt]));
    const results = payload.reports.map(({date})=>byDate.get(date) ||
      {date,status:'error',message:'Сохранение не подтверждено.'});
    const received = results.filter(row=>row.status==='saved' || row.status==='duplicate');
    const saved = received.filter(row=>row.status==='saved').length;
    const duplicates = received.length-saved;
    const failed = results.length-received.length;
    const conflicts = results.some(row=>row.status==='conflict');
    const resultLabels = {saved:'Принят',duplicate:'Уже получен',conflict:'Другой отчёт уже сохранён',error:'Ошибка отправки'};
    historyReceipts.replaceChildren(...results.map(row=>{
      const element = document.createElement('li');
      element.textContent = joined(row.date,resultLabels[row.status],
        typeof row.id==='string' ? '№ '+row.id : '',
        row.message || '');
      return element;
    }));
    historyResults.hidden = false;
    historyResults.open = failed>0;
    show(submitStatus,'Принято '+received.length+' из '+results.length+' дат. Новых '+saved+', повторных '+duplicates+
      (failed ? ', с ошибкой '+failed+'.' : '.')+
      (results.some(row=>row.status==='error') ? ' Пачку можно отправить повторно.' : '')+
      (conflicts ? ' Для конфликтных дат сверьте сохранённый отчёт.' : ''));
    if (!failed && form.elements.body.value===body) { form.elements.body.value = ''; form.elements.correct.checked=false; }
    const last = received.at(-1);
    if (!last) return;
    setSelection(last.date,last.slot);
    selectionToUrl();
    document.dispatchEvent(new CustomEvent('skos-dot-reports-updated',{
      detail:{date:last.date,dates:received.map(row=>row.date)}
    }));
    await loadReports();
  }

  const jsonFile = get('[data-dot-json-file]');
  jsonFile.onchange = async ()=>{
    const file = jsonFile.files?.[0], session=store;
    jsonFile.value='';
    if(!file || !access?.canSubmit || sending)return;
    if(file.size>NIGHTLY_LIMIT){show(submitStatus,'Выберите JSON-файл не более 50 МБ.');return;}
    try {
      const body=await file.text();
      if(!active(session) || !access?.canSubmit || sending)return;
      const parsed=parseJson(body);
      if(parsed?.type!==NIGHTLY_TYPE && file.size>10*1024*1024){show(submitStatus,'Обычный JSON-файл должен быть не более 10 МБ.');return;}
      if(parsed?.type===NIGHTLY_TYPE){mode.value='nightly';paintMode();}
      else if(parsed?.type==='skos-sales-detail-batch'){mode.value='details';paintMode();}
      else if(Array.isArray(parsed?.reports)){mode.value='history';paintMode();}
      else {mode.value='interval';paintMode();}
      form.elements.body.value=body;
      show(submitStatus,parsed?.type===NIGHTLY_TYPE ? 'Общий файл прочитан. Проверьте режим и нажмите «Загрузить общий пакет».' : 'Файл прочитан. Проверьте режим и нажмите «Отправить отчёт DOT».');
    }catch(error){show(submitStatus,error.message||'Не удалось прочитать JSON-файл.');}
  };
  form.onsubmit = async event=>{
    event.preventDefault();
    if (!store || !access?.canSubmit || sending) return;
    if(isNightly()){
      if(!access?.canManage||typeof store.submitDetails!=='function'||typeof store.submitHistory!=='function'){
        show(submitStatus,'Общее обновление может отправить только владелец.');return;
      }
      const body=form.elements.body.value,session=store,today=moscowDay();
      try{
        const parsed=parseJson(body);
        const payload=normalizeNightly(parsed,{
          today,
          normalizeDetails:batch=>window.skosSalesDetailSchema?.normalizeBatch(batch),
          normalizeHistory:(history,day)=>historyPayload(JSON.stringify(history),day)
        });
        const correct=form.elements.correct.checked;
        if(payload.history && !correct){
          show(submitStatus,'Для обновления дневной истории отметьте «исправить существующий отчёт». Исходная версия сохранится.');return;
        }
        sending=true;updateControls();clearHistoryReceipts();
        show(submitStatus,'Общий пакет проверен. Начинаем загрузку…');
        const result=await submitNightly({session,payload,today,correct,active:()=>active(session),onProgress:step=>{
          if(!active(session))return;
          show(submitStatus,step.phase==='details' ?
            'Детализация '+step.batch+' из '+step.batches+' · '+step.completed+' из '+step.total+' частей' :
            'Дневная история · '+step.completed+' из '+step.total+' дат');
        }});
        if(!active(session))return;
        const summary='Принято '+result.batches+' из '+payload.detailBatches.length+' пакетов детализации ('+result.parts+' частей), '+result.dates+' из '+result.totalDates+' дат истории.';
        if(result.complete){if(form.elements.body.value===body){form.elements.body.value='';form.elements.correct.checked=false;}show(submitStatus,summary+' Загрузка завершена.');}
        else show(submitStatus,summary+' Обновление частичное. '+(result.error||'Не все даты приняты.')+' Можно повторить тот же файл без дублей.');
        document.dispatchEvent(new CustomEvent('skos-sales-details-updated'));
        if(result.dates)document.dispatchEvent(new CustomEvent('skos-dot-reports-updated'));
      }catch(error){if(active(session))show(submitStatus,error?.message||'Не удалось проверить общий пакет.');}
      finally{if(active(session)){sending=false;updateControls();}}
      return;
    }
    if(isDetails()){
      if(!access?.canManage||typeof store.submitDetails!=='function'){show(submitStatus,'Детализацию может отправить только владелец.');return;}
      const body=form.elements.body.value,session=store;
      try{
        const payload=window.skosSalesDetailSchema?.normalizeBatch(parseJson(body));
        if(!payload)throw new Error('Формат детализации недоступен.');
        sending=true;updateControls();show(submitStatus,'Отправляем детализацию…');
        const result=await session.submitDetails({payload,onProgress:({completed,total})=>{if(active(session))show(submitStatus,'Обработано '+completed+' из '+total+' частей…');}});
        if(active(session)){
          if(form.elements.body.value===body)form.elements.body.value='';
          show(submitStatus,'Принято '+result.total+' из '+result.total+' частей. Новых '+result.saved+', повторных '+result.duplicate+'.');
          document.dispatchEvent(new CustomEvent('skos-sales-details-updated'));
        }
      }catch(err){if(active(session))show(submitStatus,(err?.message||'Ошибка отправки детализации')+' · Можно повторить тот же файл без задвоения.');}
      finally{if(active(session)){sending=false;updateControls();}}return;
    }
    const history = isHistory(), today = history ? moscowDay() : '';
    const reportDate = dateValue(form.elements.date.value), reportSlot = linkSlot(form.elements.slot.value);
    const body = form.elements.body.value;
    clearHistoryReceipts();
    if (!body.trim() || !history && (!reportDate || reportSlot==null)) {
      show(submitStatus,history ? 'Добавьте данные истории в JSON.' : 'Укажите дату, интервал и добавьте данные в JSON.');
      return;
    }
    if (history && typeof store.submitHistory!=='function') {
      show(submitStatus,'Загрузка истории пока недоступна. Обновите страницу.');
      return;
    }
    let payload;
    try {payload = history ? historyPayload(body,today) : intervalPayload(body,reportDate,reportSlot);}
    catch (error) {
      show(submitStatus,error.message);
      return;
    }
    const correct = access?.canManage===true && form.elements.correct.checked;
    const session = store;
    sending = true;
    updateControls();
    show(submitStatus,history ? 'Отправляем историю…' : 'Отправляем отчёт…');
    try {
      if (history) {
        await sendHistory(session,payload,today,body,correct);
        return;
      }
      const saved = await session.submit({date:reportDate,slot:reportSlot,payload,correct});
      if (!active(session)) return;
      if (form.elements.body.value===body) form.elements.body.value = '';
      setSelection(reportDate,reportSlot);
      selectionToUrl();
      const receipt = saved?.duplicate ? 'Этот отчёт уже получен.' : 'Отчёт DOT получен.';
      show(submitStatus,receipt+(typeof saved?.id==='string' ? ' Номер отчёта '+saved.id+'.' : ''));
      document.dispatchEvent(new CustomEvent('skos-dot-reports-updated',{detail:{date:reportDate}}));
      await loadReports();
    } catch (error) {
      if (!active(session)) return;
      show(submitStatus,errorText(error,history ? 'history' : 'submit'));
      if (!history && (error?.status===409 || error?.code==='dot-report-conflict')) {
        setSelection(reportDate,reportSlot);
        selectionToUrl();
        await loadReports();
      }
    } finally {
      if (active(session)) {
        sending = false;
        updateControls();
      }
    }
  };
  permission.onchange = async ()=>{
    if (!store || !access?.canManage || managing || checking) return;
    const session = store, allowed = permission.checked;
    managing = true;
    updateControls();
    show(permissionStatus,'Сохраняем разрешение…');
    try {
      const result = await session.allowViewer(allowed);
      if (!active(session)) return;
      access = result;
      show(permissionStatus,access.viewerCanSubmit ? 'Отправка отчётов разрешена.' : 'Отправка отчётов закрыта.');
    } catch (error) {
      if (active(session)) show(permissionStatus,errorText(error,'manage'));
    } finally {
      if (active(session)) {
        managing = false;
        updateControls();
      }
    }
  };

  function connect(next) {
    if (next===store) return;
    store = next;
    access = null;
    sending = managing = checking = false;
    report.hidden = true;
    reportBody.textContent = '';
    rawJson.textContent = '';
    reportRows.replaceChildren();
    reasonRows.replaceChildren();
    get('[data-dot-report-meta]').textContent = '';
    form.elements.body.value = '';
    mode.value = 'interval';
    paintMode();
    clearHistoryReceipts();
    show(accessStatus,'');
    show(submitStatus,'');
    show(permissionStatus,'');
    const url = new URL(location.href);
    const viewDate = dateValue(url.searchParams.get('date')), viewSlot = linkSlot(url.searchParams.get('slot'));
    const current = completedSlot();
    setSelection(viewDate,viewSlot);
    form.elements.date.value = viewDate || current.date;
    form.elements.slot.value = String(viewDate && viewSlot!=null ? viewSlot : current.slot);
    return reload();
  }
  return {root,connect,reopen:next=>next===store && store ? reload() : connect(next)};
}

let view;
window.renderDotReports = ()=>{
  const root = document.getElementById('tab-dot-reports');
  if (!root) return;
  if (view?.root!==root) view = buildView(root);
  return view.connect(window.skosDotReportStore ?? null);
};

document.addEventListener('skos-section-change',()=>{
  if (window.db?.tab==='dot-reports') view?.reopen(window.skosDotReportStore ?? null);
});
