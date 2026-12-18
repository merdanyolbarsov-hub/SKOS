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

function completedSlot(now=new Date()) {
  const previous = new Date(now.valueOf()-3*60*60*1000);
  const {year,month,day,hour} = Object.fromEntries(localClock.formatToParts(previous).map(part=>[part.type,part.value]));
  return {date:[year,month,day].join('-'),slot:Math.floor(Number(hour)/3)*3};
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
    return operation==='submit' ? 'Отправка отчётов закрыта. Попросите владельца проверить ваше разрешение.' :
      'Доступ к отчётам DOT закрыт. Если вы уже вошли в SKOS, владелец может проверить правила доступа к разделу.';
  }
  if (error?.status===401 || error?.code==='unauthenticated') return 'Войдите в SKOS и повторите действие.';
  if (error?.status===400) return error.message || 'Проверьте дату, интервал и данные отчёта.';
  return {
    submit:'Не удалось подтвердить отправку. Можно повторить её с той же датой и интервалом.',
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

function jsonPayload(body,date,slot) {
  let input;
  try {input = JSON.parse(body);}
  catch {throw new Error('Данные не читаются как JSON. Проверьте кавычки и запятые.');}
  if (input && typeof input==='object' && !Array.isArray(input)) {
    if (Object.hasOwn(input,'date') && dateValue(input.date)!==date) throw new Error('Дата в JSON отличается от даты отчёта.');
    if (Object.hasOwn(input,'slot') && linkSlot(String(input.slot))!==slot) throw new Error('Интервал в JSON отличается от выбранного.');
    delete input.date;
    delete input.slot;
  }
  const schema = window.skosDotMarketplaceSchema;
  if (!schema) throw new Error('Проверка формата пока недоступна. Обновите страницу.');
  const orgs = window.db?.orgs || [];
  const pilotOrg = orgs.find(row=>row.id===schema.pilot.orgId)?.name;
  const entity = window.skosSummaryMarketplace.legalEntities(orgs);
  const unmerged = schema.normalize(input);
  const payload = schema.normalize({...unmerged,rows:unmerged.rows.map(row=>({...row,org:entity(row.org,row.mp)}))});
  if (!pilotOrg || !schema.pilotPayload(payload,pilotOrg)) throw new Error('Пилот принимает только отчёты Ozon для ООО «Скос».');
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
      <p class="section-hint">Пилот · ООО «Скос» · Ozon</p>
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
        <label>Дата отчёта<input class="input" type="date" name="date" required></label>
        <label>Интервал, МСК<select class="select" name="slot">${options}</select></label>
      </div>
      <label class="section-hint" for="dot-report-text" style="display:block;margin-block:10px 4px">Данные отчёта в JSON</label>
      <textarea class="input" name="body" id="dot-report-text" rows="8" spellcheck="false" autocapitalize="off"
        aria-describedby="dot-json-help" required></textarea>
      <p class="section-hint" id="dot-json-help">Вставьте JSON из Ozon по ООО «Скос» за выбранный интервал. В «Сводке» выберите то же юрлицо и площадку.</p>
      <details class="section-hint">
        <summary>Формат JSON</summary>
        <p>В примере условные цифры. Для каждого кабинета и схемы используйте отдельную строку. Указывайте суммы в рублях, а количество в штуках.
          Пропускайте поля, если значения отсутствуют. В поле rev укажите продажи до возвратов, в ret — сумму возвратов.</p>
        <pre class="input" style="font:inherit;white-space:pre-wrap;overflow-wrap:anywhere" data-dot-example></pre>
      </details>
      <div class="row-actions" style="margin-top:8px">
        <button type="submit" class="btn btn-primary">Отправить отчёт DOT</button>
      </div>
      <p class="section-hint" role="status" data-dot-submit-status hidden></p>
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
  const structured = get('[data-dot-structured]'), legacy = get('[data-dot-legacy]');
  const reportRows = get('[data-dot-report-rows]'), reasonRows = get('[data-dot-reason-rows]');
  const reportBody = get('[data-dot-report-body]'), rawJson = get('[data-dot-raw-json]');
  const example = {version:1,rows:[{mp:'OZON',org:'ООО «Скос»',values:{
    orders:12,orderedUnits:15,orderedBuyerRub:9000,rev:5400,ret:300,sQty:9,rQty:1,cogs:2300
  },returnReasons:[{reason:'Не подошёл размер',qty:1}]}]};
  get('[data-dot-example]').textContent = JSON.stringify(example,null,2);
  let store, access, readId=0, sending=false, managing=false, checking=false;
  const active = session=>session===store && session===window.skosDotReportStore;

  const updateControls = ()=>{
    filters.hidden = !store;
    filters.classList.toggle('hidden',!store);
    refresh.disabled = !store || checking || managing;
    slot.disabled = !date.value;
    form.hidden = access?.canSubmit!==true;
    submit.disabled = !access?.canSubmit || sending;
    manage.hidden = access?.canManage!==true;
    permission.disabled = !access?.canManage || managing || checking;
    permission.checked = access?.viewerCanSubmit===true;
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
  form.onsubmit = async event=>{
    event.preventDefault();
    if (!store || !access?.canSubmit || sending) return;
    const reportDate = dateValue(form.elements.date.value), reportSlot = linkSlot(form.elements.slot.value);
    const body = form.elements.body.value;
    if (!reportDate || reportSlot==null || !body.trim()) {
      show(submitStatus,'Укажите дату, интервал и добавьте данные в JSON.');
      return;
    }
    let payload;
    try {payload = jsonPayload(body,reportDate,reportSlot);}
    catch (error) {
      show(submitStatus,error.message);
      return;
    }
    const session = store;
    sending = true;
    updateControls();
    show(submitStatus,'Отправляем отчёт…');
    try {
      const saved = await session.submit({date:reportDate,slot:reportSlot,payload});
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
      show(submitStatus,errorText(error,'submit'));
      if (error?.status===409 || error?.code==='dot-report-conflict') {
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
