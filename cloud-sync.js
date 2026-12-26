(() => {
  'use strict';
  const config = window.skosCloudConfig;
  const defaults = window.skosClone(window.db);
  const gate = document.createElement('dialog');
  if (typeof gate.showModal !== 'function' || !window.crypto?.subtle) {
    document.querySelector('[data-startup-message]').textContent =
      'Для входа в SKOS обновите браузер и откройте сайт по HTTPS.';
    document.querySelector('#skos-startup progress').hidden = true;
    return;
  }
  gate.style.cssText = 'max-width:min(420px,92vw);margin:auto;padding:24px;border:1px solid #cbd5e1;border-radius:14px';
  gate.innerHTML = `<h2>SKOS Finance</h2><p role="status" style="margin:12px 0">Проверяем доступ…</p>
    <form data-skos-login>
      <label>Логин (почта)<input class="input" type="email" name="email" autocomplete="username" required></label>
      <label>Пароль<input class="input" type="password" name="password" autocomplete="current-password" required></label>
      <div class="row-actions" style="margin-top:12px">
        <button type="submit" class="btn btn-primary" disabled>Войти</button>
        <button type="button" class="btn" data-reset-password disabled>Восстановить пароль</button>
      </div>
      <p class="section-hint" style="margin-top:10px">Для восстановления укажите почту своего аккаунта. В письме будет ссылка для установки нового пароля.</p>
    </form>`;
  gate.addEventListener('cancel', event => event.preventDefault());
  document.body.append(gate);
  const startup = document.getElementById('skos-startup');
  const startupMessage = startup.querySelector('[data-startup-message]');
  const startupActions = document.createElement('div');
  startupActions.className = 'row-actions skos-startup-actions';
  startupActions.hidden = true;
  startupActions.innerHTML = '<button class="btn btn-primary" type="button">Обновить из облака</button><button class="btn" type="button">Выйти</button>';
  startupMessage.after(startupActions);
  const [retryCloud, exitStartup] = startupActions.querySelectorAll('button');
  const appContent = [...document.querySelectorAll('.sidebar, .main-wrap')];
  const setAppReady = ready => {
    startup.hidden = ready || gate.open;
    appContent.forEach(element => {
      element.inert = !ready;
      element.style.visibility = ready ? '' : 'hidden';
    });
  };
  const showLogin = () => {
    startup.hidden = true;
    if (!gate.open) gate.showModal();
  };
  setAppReady(false);
  window.__skosReadOnly = true;
  const message = gate.querySelector('[role=status]');
  const form = gate.querySelector('form');
  const login = form.querySelector('[type=submit]');
  const resetPassword = form.querySelector('[data-reset-password]');
  const email = form.elements.email;
  const password = form.elements.password;
  const cloud = document.getElementById('skos-cloud-button');
  const management = document.getElementById('skos-management');
  const links = management.querySelector('.management-links');
  const status = document.getElementById('skos-cloud-status');
  const viewerMode = document.querySelector('.viewer-mode');
  const archiveBar = document.querySelector('.cloud-archive-bar');
  const archiveDate = archiveBar.querySelector('[data-cloud-archive-date]');
  const liveVersion = archiveBar.querySelector('[data-live-version]');
  const logout = document.createElement('button');
  const changePassword = document.createElement('button');
  const changeEmail = document.createElement('button');
  const ownedFolders = window.getFolderNames;
  logout.className = 'btn';
  logout.type = 'button';
  logout.hidden = true;
  logout.textContent = 'Выйти';
  changePassword.className = 'btn';
  changePassword.type = 'button';
  changePassword.hidden = true;
  changePassword.textContent = 'Сменить пароль';
  changeEmail.className = 'btn';
  changeEmail.type = 'button';
  changeEmail.hidden = true;
  changeEmail.textContent = 'Сменить почту входа';
  const versions = document.createElement('button');
  versions.className = 'btn';
  versions.type = 'button';
  versions.hidden = true;
  versions.textContent = 'Версии и восстановление';
  versions.onclick = () => {
    management.open = false;
    window.openSkosVersions();
  };
  const usage = document.createElement('button');
  usage.className = 'btn';
  usage.type = 'button';
  usage.hidden = true;
  usage.textContent = 'Место в облаке';
  usage.onclick = () => {
    management.open = false;
    window.openSkosCloudUsage();
  };
  links.append(versions,usage,changePassword,changeEmail,logout);
  function cloudPresentation(state = '') {
    cloud.dataset.state = state;
    cloud.setAttribute('aria-label','Облако' + (({saving:' · Сохраняем',saved:' · Сохранено',draft:' · Есть черновик'})[state] || ''));
  }
  cloud.disabled = true;

  let ownerLatest, ownerCloudReady, viewerLatest, viewerArchive, viewerRevision = 0, protectLocal = false;
  let openedArchive = false, draftBaseVersion = null, applyingOwner = false;
  let workingRevision = 0;
  let user, role, timer, stopWatching, currentVersion, session = 0, updating = false, publishing = false;
  const recovery = window.skosCloudVersions;
  const accountingResetToken = Symbol();
  let lastSynced, lastBackup, saveError = '', backupError = '', pendingSave = false, needsConflictReview = false;
  let saveTimer, lastAttempt = 0, backupAttempt = 0, backupRunning = false, markedPeriods = {};
  const cloudPanel = makeCloudPanel();
  const automaticKey = () => 'skos_cloud_autosave:' + user?.uid;
  function autoEnabled() {
    try { return role==='owner' && localStorage.getItem(automaticKey())==='on'; } catch { return false; }
  }
  function showCloudPanel() {
    if (!cloudPanel || !recovery) return;
    cloudPanel.hidden = role!=='owner' || !ownerCloudReady;
    if (cloudPanel.hidden) return;
    const show = (name,value) => { cloudPanel.querySelector('[data-backup-' + name + ']').textContent = value; };
    let connection = navigator.onLine===false ? 'Без сети' :
      saveError ? 'Нужна проверка' : lastSynced ? 'Подключено' : 'Проверяем';
    show('connection',connection);
    show('saved',ownerLatest?.date ? format(ownerLatest.date) : 'Ещё не сохранено');
    show('sync',lastSynced ? format(lastSynced) : '—');
    show('date',lastBackup ? format(lastBackup) : '—');
    const info = [saveError,backupError,openedArchive ? 'Открыта версия для проверки; автосохранение приостановлено.' :
      pendingSave ? 'Есть непереданные изменения.' : ''].filter(Boolean).join(' ');
    const issue = cloudPanel.querySelector('[data-backup-error]');
    issue.textContent = info;
    issue.hidden = !info;
    cloudPanel.querySelector('[data-backup-auto]').checked = autoEnabled();
    for (const button of cloudPanel.querySelectorAll('button[data-cloud-owner]')) {
      button.disabled = publishing || updating || window.__skosReadOnly;
    }
  }
  function makeCloudPanel() {
    const target = document.querySelector('#tab-dash #summary-kpis');
    if (!target || !recovery) return null;
    const panel = document.createElement('section');
    panel.className = 'card';
    panel.hidden = true;
    panel.setAttribute('aria-labelledby','skos-backup-title');
    panel.innerHTML = `<div class="card-header"><h2 class="card-title" id="skos-backup-title">Облачное сохранение</h2></div>
      <p class="section-hint">Облако: <strong data-backup-connection></strong> · Сохранено: <time data-backup-saved></time> ·
        Синхронизация: <time data-backup-sync></time> · Последняя резервная копия: <time data-backup-date></time></p>
      <label><input type="checkbox" data-backup-auto> Автосохранение в Firebase после изменений</label>
      <p class="section-hint">Публикации видит читатель SKOS. Пока SKOS открыт, он отмечает дневную, недельную и месячную версии. Офлайн изменения остаются в черновике браузера.</p>
      <p role="status" data-backup-error hidden></p>
      <div class="row-actions">
        <button type="button" class="btn btn-success" data-cloud-owner data-backup-save>Сохранить сейчас</button>
        <button type="button" class="btn" data-cloud-owner data-backup-pull>Синхронизировать</button>
        <button type="button" class="btn" data-cloud-owner data-backup-create>Создать резервную копию</button>
        <button type="button" class="btn" data-cloud-owner data-backup-before>Копия перед обновлением</button>
        <button type="button" class="btn" data-cloud-owner data-backup-history>История сохранений</button>
        <button type="button" class="btn btn-danger" data-cloud-owner data-backup-reset>Начать учёт с чистого листа</button>
        <button type="button" class="btn btn-danger" data-cloud-owner data-backup-reset-file>Начать учёт с проверенным файлом резерва</button>
        <button type="button" class="btn btn-danger" data-cloud-owner data-backup-reset-digest>Начать учёт с контрольной суммой резерва</button>
        <input type="file" accept=".json,application/json" data-backup-reset-input hidden>
        <button type="button" class="btn" data-cloud-owner data-backup-restore>Восстановить данные</button>
        <button type="button" class="btn" data-backup-excel>Скачать Excel</button>
        <button type="button" class="btn" data-cloud-owner data-backup-download>Скачать полную резервную копию</button>
      </div>`;
    (target.parentElement?.querySelector('#summary-range-report') || target).after(panel);
    const get = name=>panel.querySelector('[data-backup-'+name+']');
    get('auto').onchange = event => {
      if (role!=='owner') return;
      if (event.target.checked && !confirm('Автоматически публиковать изменения в Firebase, где их видит читатель SKOS?')) {
        event.target.checked = false;
        return;
      }
      try { localStorage.setItem(automaticKey(),event.target.checked ? 'on' : 'off'); }
      catch { saveError = 'Не удалось сохранить настройку автосохранения.'; }
      if (event.target.checked) { pendingSave = true; scheduleSave(); }
      else clearTimeout(saveTimer);
      showCloudPanel();
    };
    get('save').onclick = () => window.syncCloud();
    get('pull').onclick = async () => {
      await refreshOwner();
      if (pendingSave && !openedArchive && !needsConflictReview && navigator.onLine!==false) {
        await window.syncCloud({skipHistory:true});
      }
    };
    get('create').onclick = () => makeManualBackup('manual');
    get('before').onclick = () => makeManualBackup('pre_update');
    get('history').onclick = () => window.openSkosVersions();
    get('restore').onclick = () => window.openSkosVersions(null,true);
    const startAccountingReset = async (backupFile = null, backupDigest = '') => {
      if (role!=='owner' || !ownerCloudReady || !ownerLatest?.snapshot || publishing || updating || window.__skosReadOnly) return;
      const active=session, base=ownerLatest, working=window.skosClone(capture()), revision=workingRevision;
      try {
        const proposed=recovery.prepareAccountingReset(base.snapshot);
        const info=countsText(base.snapshot);
        if (!confirm('Начать новый учёт? Будут очищены все периоды, ДДС, продажи, заказы, расходы, налоги, зарплатные операции, остатки и начальные балансы. '+info+
          '. Справочники, себестоимость, юрлица и подключения сохранятся. Предыдущие версии и отчёты DOT не удаляются.')) return;
        const [workingKey,baseKey,proposedKey]=await Promise.all([signature(working),signature(base.snapshot),signature(proposed)]);
        if (workingKey!==baseKey && workingKey!==proposedKey) throw new Error('В браузере есть другой черновик. Сначала сохраните или проверьте его; очистка не выполнена.');
        let verifiedBackupKey = '';
        if (backupDigest) {
          if (!/^[a-f0-9]{64}$/.test(backupDigest) || backupDigest!==baseKey) {
            throw new Error('Контрольная сумма полного резерва не совпадает с текущей базой. Очистка не выполнена.');
          }
          // The operator attests a full externally saved portable file; its
          // canonical SHA-256 must match the immutable current cloud snapshot.
          verifiedBackupKey = backupDigest;
        }
        if (backupFile) {
          if (backupFile.size>150*1024*1024) throw new Error('Файл резервной копии слишком большой для браузера.');
          const imported = recovery.validatePortable(JSON.parse(await backupFile.text()));
          verifiedBackupKey = await signature(imported);
          if (verifiedBackupKey!==baseKey) throw new Error('Файл не совпадает с текущей опубликованной базой. Скачайте актуальный полный резерв; очистка не выполнена.');
        }
        const live=await request('/latest');
        if (active!==session || ownerLatest?.id!==base.id || live?.id!==base.id || revision!==workingRevision ||
          workingKey!==await signature(capture())) throw new Error('База изменилась. Повторите проверку.');
        // Verify the exact immutable previous cloud version before committing. A local
        // copy must also already exist or be saved by ensureAccountingResetBackup.
        const archived=await request('/version/'+encodeURIComponent(base.id));
        if (active!==session || archived?.id!==base.id || baseKey!==await signature(archived.snapshot)) throw new Error('Не удалось проверить предыдущую облачную версию.');
        if (active!==session || ownerLatest?.id!==base.id || revision!==workingRevision) return;
        if (!confirm(verifiedBackupKey ? 'Подпись сохранённой полной копии совпала с неизменной облачной версией. Публиковать чистую рабочую базу? Старые версии сохранятся.' :
          'Подтверждена предыдущая версия. Публиковать только чистую рабочую базу? Старые версии сохранятся.')) return;
        await window.syncCloud({accountingResetToken, accountingResetBase:base.id, accountingResetRevision:revision,
          accountingResetBackupKey:verifiedBackupKey});
      } catch(error) {
        saveError=error?.message || 'Очистка не опубликована.';
        showCloudPanel();
        window.showToastProgress(saveError,4500);
      }
    };
    get('reset').onclick = () => void startAccountingReset();
    get('reset-file').onclick = () => get('reset-input').click();
    get('reset-digest').onclick = () => {
      if (!confirm('Используйте только после сохранения и проверки полной резервной копии вне браузера. Вы подтверждаете, что файл сохранён и доступен для восстановления?')) return;
      const key=prompt('Введите SHA-256 сохранённой полной копии SKOS (каноническая подпись учётных данных).');
      if (key) void startAccountingReset(null,key.trim().toLowerCase());
    };
    get('reset-input').onchange = async () => {
      const file=get('reset-input').files[0];
      get('reset-input').value='';
      if (file) await startAccountingReset(file);
    };
    get('excel').onclick = () => {
      if (window.skosExportWorkbook) return window.skosExportWorkbook();
      window.showToastProgress('Выгрузка XLSX не загружена.',3000);
    };
    get('download').onclick = () => downloadPortableBackup();
    return panel;
  }

  function scheduleSave(delay = 12000) {
    clearTimeout(saveTimer);
    if (!autoEnabled() || !pendingSave || openedArchive || needsConflictReview || protectLocal || navigator.onLine===false || !ownerCloudReady || !ownerLatest?.id) return;
    const active = session;
    saveTimer = setTimeout(async () => {
      if (session!==active || !autoEnabled() || openedArchive || needsConflictReview || !pendingSave) return;
      if (updating || publishing) { scheduleSave(); return; }
      lastAttempt = Date.now();
      await window.syncCloud({autosave:true,reportFailure:failure=>{
        if (failure.retryable) scheduleSave(180000);
      }});
    },Math.max(delay,90000-(Date.now()-lastAttempt)));
  }
  const backupDateKey = () => 'skos_cloud_backup_date:' + user?.uid;
  function setBackupDate(date) {
    if (!Number.isFinite(Date.parse(date)) || lastBackup && Date.parse(date)<=Date.parse(lastBackup)) return;
    lastBackup = date;
    try { localStorage.setItem(backupDateKey(),date); } catch {}
  }
  async function markScheduledBackups() {
    if (!recovery || role!=='owner' || !ownerCloudReady || !ownerLatest?.id || openedArchive ||
        navigator.onLine===false || backupRunning || Date.now()-backupAttempt<300000) return;
    const plan = recovery.checkpointPlan(markedPeriods,new Date());
    if (!plan.length) return;
    const active = session;
    const latest = ownerLatest.id;
    backupRunning = true;
    backupAttempt = Date.now();
    try {
      for (const [kind,period] of plan) {
        const point = await firestore.checkpoint(kind,period,latest);
        if (active!==session) return;
        markedPeriods[kind] = period;
        setBackupDate(point.date);
      }
      backupError = '';
    } catch (error) {
      if (active===session) backupError = error.code==='permission-denied' ?
        'История резервных точек требует обновления правил Firebase.' :
        'Не удалось отметить резервную версию; сохранённые версии не изменены.';
    } finally { if (active===session) { backupRunning = false; showCloudPanel(); } }
  }
  async function localBackup({snapshot,kind,active,baseVersion = draftBaseVersion}) {
    const date = new Date().toISOString();
    const id = user.uid + ':backup:' + date + ':' + crypto.randomUUID();
    await draftStore({id,date,snapshot,baseVersion,kind,requiresReview:true});
    if (active!==session) return false;
    setBackupDate(date);
    return true;
  }
  // The explicit reset often starts from a large snapshot just backed up by
  // restoreSnapshot. Reuse an existing durable copy only after checking
  // the complete published data signature, not just its date or record counts.
  async function ensureAccountingResetBackup(previousVersion,active) {
    const expected = await signature(previousVersion.snapshot);
    const prefix = user.uid + ':backup:';
    const keys = (await draftStore('keys')).filter(key=>typeof key==='string' && key.startsWith(prefix)).sort().reverse();
    for (const key of keys) {
      if (active!==session) return false;
      const row = await draftStore(undefined,key);
      if (row?.kind!=='pre_restore' || !row.snapshot || row.requiresReview!==true) continue;
      if (await signature(row.snapshot)===expected) {
        setBackupDate(row.date);
        return active===session;
      }
    }
    return localBackup({snapshot:previousVersion.snapshot,kind:'pre_restore',active,baseVersion:previousVersion.id});
  }
  let manualBackupBusy = false;
  async function makeManualBackup(kind) {
    if (role!=='owner' || !ownerCloudReady || manualBackupBusy || !recovery) return;
    const active = session;
    manualBackupBusy = true;
    try {
      const snapshot = window.skosClone(capture());
      const key = await signature(snapshot);
      if (session!==active) return;
      if (!await localBackup({kind,snapshot,active})) return;
      backupError = '';
      let cloudMarked = false;
      if (ownerLatest?.id && navigator.onLine!==false && !openedArchive && key===baselineSignature()) {
        const period = new Date().toISOString().replace(/\D/g,'')+'-'+crypto.randomUUID().slice(0,8);
        try {
          const point = await firestore.checkpoint(kind,period,ownerLatest.id);
          if (session!==active) return;
          cloudMarked = true;
          setBackupDate(point.date);
        } catch { backupError = 'Резервная копия сохранена локально; облачная отметка не подтверждена.'; }
      }
      window.showToastProgress(cloudMarked ? 'Копия сохранена, версия отмечена в облаке.' : 'Копия сохранена в этом браузере.',3500);
    } catch { if (session===active) backupError = 'Не удалось сохранить копию. Скачайте резервную копию файлом.'; }
    finally { if (session===active) { manualBackupBusy = false; showCloudPanel(); } }
  }
  async function downloadPortableBackup() {
    if (role!=='owner' || !ownerCloudReady || !recovery) return;
    const active = session, snapshot = recovery.portable(capture());
    const exportedAt = new Date().toISOString();
    let dot = {status:'not-exported'};
    try {
      if (navigator.onLine!==false && window.skosDotReportStore?.exportStructured) {
        dot = await readCloud(window.skosDotReportStore.exportStructured(),60000);
      }
    } catch { if (session===active) window.showToastProgress('Отдельные отчёты DOT не выгружены. Копия учётной базы будет скачана.',4500); }
    if (session!==active) return;
    const payload = {...snapshot,portableBackup:{format:'skos-portable-v1',exportedAt,dot}};
    window.skosDownload(new Blob([JSON.stringify(payload)],{type:'application/json;charset=utf-8'}),
      'SKOS-резервная-копия-'+exportedAt.slice(0,10)+'.json');
  }
  window.downloadSkosPortableBackup = downloadPortableBackup;
  window.addEventListener('offline',()=>{ clearTimeout(saveTimer); showCloudPanel(); });
  window.addEventListener('online',()=>{
    showCloudPanel();
    if (role==='owner') refreshOwner().then(()=>{ scheduleSave(1500); void markScheduledBackups(); });
    else if (role==='viewer') refresh();
  });
  const tell = text => {
    message.textContent = text;
    if (!startup.hidden) startupMessage.textContent = text;
    const settings = document.getElementById('skos-cloud-settings');
    if (settings) settings.textContent = text;
    status.textContent = text;
    status.hidden = !role || !text;
    cloud.title = text;
    showCloudPanel();
  };
  const format = date => new Date(date).toLocaleString('ru-RU');
  const signatureKey = 'skos_owner_cloud_signature';
  let savedSignature = '';
  const baselineSignature = () => {
    try { return savedSignature || localStorage.getItem(signatureKey) || ''; } catch { return savedSignature; }
  };
  function capture(data = window.db, folderNames = window.getFolderNames()) {
    const {cloud, tab, ...content} = data;
    return {schema:1,data:content,folderNames};
  }

  const rateDraftKey = () => 'skos_owner_rate_draft:' + user.uid;
  const monthRate = (data, month) => [data?.rates?.[month] ?? null, data?.rateText?.[month] ?? null];
  const sameRate = (a,b) => a[0] === b[0] && a[1] === b[1];
  function readRateDrafts() {
    try { return JSON.parse(localStorage.getItem(rateDraftKey())) || {}; } catch { return {}; }
  }
  function writeRateDrafts(drafts) {
    try {
      if (Object.keys(drafts).length) localStorage.setItem(rateDraftKey(),JSON.stringify(drafts));
      else localStorage.removeItem(rateDraftKey());
    } catch {}
  }
  window.saveRateDraft = month => {
    if (role !== 'owner' || !ownerCloudReady) return;
    const drafts = readRateDrafts();
    const base = monthRate(ownerLatest?.snapshot.data,month);
    const value = monthRate(window.db,month);
    if (sameRate(value,base)) delete drafts[month];
    else drafts[month] = {base,value};
    writeRateDrafts(drafts);
  };
  function restoreRateDrafts() {
    const drafts = readRateDrafts();
    const published = ownerLatest?.snapshot.data;
    let restored = false;
    for (const [month,{base,value}] of Object.entries(drafts)) {
      if (window.db.locked?.[month] || !sameRate(base,monthRate(published,month))) {
        delete drafts[month];
      } else if (!sameRate(value,monthRate(window.db,month))) {
        window.preserveAccountingRate(month);
        (window.db.rates ||= {})[month] = value[0];
        (window.db.rateText ||= {})[month] = value[1];
        restored = true;
      }
    }
    writeRateDrafts(drafts);
    return restored;
  }
  function updatePublishedRateDrafts(data) {
    const drafts = readRateDrafts();
    for (const [month,draft] of Object.entries(drafts)) {
      const published = monthRate(data,month);
      if (sameRate(draft.value,published)) delete drafts[month];
      else draft.base = published;
    }
    writeRateDrafts(drafts);
  }

  function recordCounts({data}) {
    return [(data.reports || []).length, (data.dds || []).length, (data.skus || []).length];
  }
  const countsText = snapshot => {
    const [reports,dds,skus] = recordCounts(snapshot);
    return 'Отчёты МП: ' + reports + ' · ДДС: ' + dds + ' · Штрихкоды: ' + skus;
  };
  const hasRecords = ({data}) => [
    ...['reports','itemSales','dds','skus','expenses','taxes'].map(key => data[key]),
    ...['internalTrade','payrollOps','contractorOps','inventoryCosts','materials','orders','osList','fgStocks','matIn','defects','taxDebts']
      .map(key => data.erp?.[key])
  ].some(list => Array.isArray(list) && list.length) || Object.values(data.initBalances || {}).some(value => window.num(value) !== 0);

  function canPublishMarketplaceReset(previous, draft) {
    const matches = (legacy,manualOnly) => {
      const reset = window.planMarketplaceReportReset({...previous, locked:draft.locked}, previous.locked, legacy, manualOnly);
      return !reset.remainingReports.length && JSON.stringify(reset.remainingItems) === JSON.stringify(draft.itemSales);
    };
    if (!matches(false) && !matches(true) && !matches(true,true)) return false;

    // The full reset also clears these non-marketplace journals. Keep its effects out of this exception.
    const preservesCounts = (before, after, keys) => keys.every(key =>
      (after?.[key]?.length || 0) >= (before?.[key]?.length || 0));
    return preservesCounts(previous, draft, ['dds','expenses','taxes','skus']) &&
      preservesCounts(previous.erp, draft.erp, ['matIn','orders','fgStocks','defects','materialDefects','contractorOps','payrollOps','taxDebts']) &&
      Object.entries(previous.initBalances || {}).every(([key,amount]) =>
        !window.num(amount) || Object.hasOwn(draft.initBalances || {},key));
  }
  async function signature(payload) {
    const {erp, mode, ...data} = payload.data;
    const {dictSub, stkSub, ...records} = erp || {};
    const ordered = (_, value) => value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])) : value;
    const bytes = new TextEncoder().encode(JSON.stringify({data:{...data,erp:records},folderNames:payload.folderNames},ordered));
    const digest = await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  function apply(payload, owner) {
    const {cloud, tab, ...data} = window.skosClone(payload.data);
    const selectedTab = window.db.tab;
    if (role==='viewer' && viewerLatest) {
      data.mode = window.db.mode;
      if (!data.erp || typeof data.erp!=='object') data.erp = {};
      for (const key of ['stkSub','dictSub']) if (window.db.erp?.[key]) data.erp[key] = window.db.erp[key];
    }
    for (const key of Object.keys(window.db)) delete window.db[key];
    Object.assign(window.db, window.skosClone(defaults), data, {tab:selectedTab});
    const folders = window.skosClone(payload.folderNames || {});
    window.getFolderNames = () => folders;
    if (owner) {
      try {
        localStorage.setItem(window._CFG.FMAP, JSON.stringify(payload.folderNames || {}));
        window.getFolderNames = ownedFolders;
      } catch {}
    }
    window.ensureStore();
    window.initializeProductionModelCosts();
    window.fillAllSelects();
    window.onPerChange();
    window.tab(window.db.tab || 'dash');
  }
  function draftStore(action, id) {
    return new Promise((resolve,reject) => {
      const open = indexedDB.open('skos-local-recovery',1);
      open.onupgradeneeded = () => open.result.createObjectStore('drafts',{keyPath:'id'});
      open.onerror = () => { clearTimeout(timeout); reject(open.error); };
      let timedOut = false;
      const timeout = setTimeout(() => {
        timedOut = true;
        reject(new Error('Хранилище черновиков недоступно.'));
      },3000);
      open.onsuccess = () => {
        const database = open.result;
        clearTimeout(timeout);
        if (timedOut) { database.close(); return; }
        const transaction = database.transaction('drafts',action && action !== 'keys' ? 'readwrite' : 'readonly');
        const store = transaction.objectStore('drafts');
        let result;
        if (action === 'delete-many') {
          for (const key of id) store.delete(key);
        } else if (action === 'keys') result = store.getAllKeys();
        else result = action === 'delete' ? store.delete(id) : action ? store.put(action) : id ? store.get(id) : store.getAll();
        transaction.oncomplete = () => { database.close(); resolve(result?.result); };
        transaction.onerror = transaction.onabort = () => {
          database.close(); reject(transaction.error);
        };
      };
    });
  }
  function workingDraftId() {
    try {
      const key = 'skos_working_draft_tab';
      let tab = sessionStorage.getItem(key);
      if (!tab) { tab = crypto.randomUUID(); sessionStorage.setItem(key,tab); }
      return user.uid + ':working:' + tab;
    } catch { return user.uid + ':working'; }
  }
  let draftWrites = Promise.resolve();
  function persistWorkingDraft(snapshot) {
    const id = workingDraftId(), active = session;
    const draft = snapshot && {id,date:new Date().toISOString(),snapshot,
      baseVersion:draftBaseVersion,requiresReview:openedArchive};
    draftWrites = draftWrites.then(() => draft ? draftStore(draft) : draftStore('delete',id)).catch(() => {
      if (draft && active === session) tell('Не удалось сохранить черновик в браузере. Опубликуйте его или скачайте «Бэкап» перед обновлением страницы.');
    });
  }
  async function archiveLocal(snapshot, key, active, baseVersion) {
    try {
      await draftStore({id:user.uid + ':' + key, date:new Date().toISOString(), snapshot,baseVersion});
      return true;
    } catch {
      if (session === active) protectLocal = true;
      return false;
    }
  }
  window.clearSkosDraftArchive = async button => {
    if (role !== 'owner' || window.__skosReadOnly || button.disabled) return;
    const active = session;
    const revision = workingRevision;
    const prefix = user.uid + ':';
    button.disabled = true;
    try {
      const [keys,currentKey] = await Promise.all([draftStore('keys'),signature(capture())]);
      if (active !== session || revision !== workingRevision || window.__skosReadOnly) return;
      const archives = keys.filter(key => typeof key === 'string' && key.startsWith(prefix) &&
        /^[a-f0-9]{64}$/.test(key.slice(prefix.length)) && key !== prefix + currentKey);
      if (!archives.length) {
        window.showToastProgress('Старых черновиков для очистки нет.',3500);
        return;
      }
      if (!confirm('Удалить старые резервные черновики этого браузера? Количество: ' + archives.length +
        '.\nЕсли нужна копия для восстановления, сначала скачайте её в «Управление → Версии и восстановление».')) return;
      await draftStore('delete-many',archives);
      if (active === session) window.showToastProgress('Удалено старых черновиков: ' + archives.length + '.',4000);
    } catch {
      if (active === session) window.showToastProgress('Не удалось очистить старые черновики. Повторите попытку.',4000);
    } finally {
      button.disabled = false;
    }
  };
  window.archiveSkosImportDraft = async (data, folderNames, replacement = false) => {
    if (role !== 'owner' || window.__skosReadOnly || !ownerCloudReady) return false;
    const active = session;
    const snapshot = capture(data, folderNames);
    const key = await signature(snapshot);
    if (session !== active) return false;
    await draftStore({id:user.uid + ':' + key, date:new Date().toISOString(), snapshot,
      baseVersion:replacement ? null : draftBaseVersion,requiresReview:replacement});
    return session === active && !window.__skosReadOnly;
  };
  window.markSkosBackupReplacement = () => {
    if (role !== 'owner' || window.__skosReadOnly || !ownerCloudReady) return;
    draftBaseVersion = null;
    openedArchive = true;
  };
  async function openOwnerLatest(latest, draft, active, working) {
    const revision = workingRevision;
    const nextVersion = latest?.id ?? null;
    const resume = working && !working.requiresReview && working.baseVersion === nextVersion;
    let savedRecovery = false;
    if (draft && latest) {
      const [draftKey, cloudKey] = await Promise.all([signature(draft), signature(latest.snapshot)]);
      if (active !== session) return;
      if (!resume && draftKey !== cloudKey && draftKey !== baselineSignature()) {
        savedRecovery = await archiveLocal(draft, draftKey, active, working ? working.baseVersion : draftBaseVersion);
      }
      if (active !== session) return;
    }
    if (!window.__skosReadOnly && draft &&
        (await signature(capture()) !== await signature(draft) || workingRevision !== revision)) {
      if (active === session) tell('Есть новая версия облака. Изменения открытой базы сохранены в этом браузере.');
      return;
    }
    if (active !== session) return;
    ownerLatest = latest;
    draftBaseVersion = nextVersion;
    openedArchive = false;
    applyingOwner = true;
    window.__skosReadOnly = false;
    needsConflictReview = false;
    saveError = '';
    pendingSave = Boolean(resume);
    document.body.classList.remove('skos-viewer');
    if (latest) apply(latest.snapshot, !protectLocal);
    else if (draft) apply(draft, !protectLocal);
    else window.onPerChange();
    // Keep the cloud baseline separate from unpublished per-month rate edits.
    const baseline = rememberBaseline(active);
    if (resume && latest) apply(draft, !protectLocal);
    if (restoreRateDrafts()) window.onPerChange();
    if (!protectLocal && latest) localSave();
    applyingOwner = false;
    await baseline;
    if (active !== session) return;
    ownerCloudReady = true;
    cloudPresentation(resume || savedRecovery || protectLocal ? 'draft' : latest ? 'saved' : '');
    if (!resume && !protectLocal) persistWorkingDraft(null);
    cloud.disabled = false;
    startupActions.hidden = true;
    logout.hidden = false;
    versions.hidden = usage.hidden = false;
    versions.textContent = 'Версии и восстановление';
    if (gate.open) gate.close();
    setAppReady(true);
    tell(latest ? 'Облако · ' + format(latest.date) + ' · ' + countsText(latest.snapshot) +
      (resume ? '. Открыт ваш черновик из этого браузера.' : savedRecovery || protectLocal ?
        '. Черновик доступен в «Управление → Версии и восстановление».' : '') :
      'Сохранённых версий в облаке пока нет. Для первой публикации откройте «Сводка → Облако».');
    if (resume) scheduleSave();
    void markScheduledBackups();
  }
  const setFolderName = window.setFolderName;
  window.setFolderName = (code,name) => {
    if (protectLocal) window.getFolderNames()[code] = name;
    else setFolderName(code,name);
  };
  const localSave = window.flushLocalSave;
  window.removeEventListener('beforeunload',localSave);
  function recordWorkingDraft() {
    if (role === 'owner' && ownerCloudReady && !window.__skosReadOnly && !applyingOwner) {
      workingRevision++;
      if (!publishing) cloudPresentation('draft');
      persistWorkingDraft(window.skosClone(capture()));
      pendingSave = true;
      if (!publishing) scheduleSave();
      showCloudPanel();
    }
  }
  window.saveMarketplaceResetDraft = () => {
    needsConflictReview = true;
    saveError = 'Очистка данных осталась черновиком. Проверьте и сохраните её вручную.';
    recordWorkingDraft();
  };
  window.flushLocalSave = () => {
    if (!protectLocal) localSave();
    recordWorkingDraft();
  };
  window.addEventListener('beforeunload',window.flushLocalSave);
  let firestore;
  async function readCloud(operation, timeoutMs = 12000) {
    let timeout;
    try {
      return await Promise.race([operation, new Promise((_, reject) => {
        timeout = setTimeout(() => reject(Object.assign(new Error('Облако отвечает слишком долго.'),
          {code:'deadline-exceeded'})), timeoutMs);
      })]);
    } finally { clearTimeout(timeout); }
  }
  async function request(path, body) {
    try {
      if (path === '/session') return await firestore.session();
      if (path === '/latest') return await readCloud(firestore.latest());
      if (path === '/history') return await readCloud(firestore.history());
      if (path === '/publish') return await firestore.publish(body.snapshot, body.expected);
      return await readCloud(firestore.version(decodeURIComponent(path.slice('/version/'.length))), 60000);
    } catch (error) {
      if (error.code === 'permission-denied') error.status = 403;
      throw error;
    }
  }
  let pendingVersion = '';
  function showCloudWaiting(text) {
    if (gate.open) gate.close();
    setAppReady(false);
    startupActions.hidden = false;
    tell(text);
  }
  retryCloud.onclick = () => role === 'owner' ? refreshOwner() : refresh();
  exitStartup.onclick = () => logout.click();

  function showViewerVersion(version, archived) {
    apply(version.snapshot, false);
    const counts = countsText(version.snapshot);
    viewerArchive = archived ? {id:version.id,date:version.date} : undefined;
    if (!archived) {
      currentVersion = version.id;
      viewerLatest = {id:version.id,title:version.title,date:version.date,counts};
    }
    archiveDate.textContent = archived ? 'Архив · '+format(version.date) : '';
    archiveBar.hidden = !archived;
    tell((archived ? 'Архив · ' : 'Облако · ') + format(version.date) + ' · ' + counts);
  }

  liveVersion.onclick = async () => {
    if (role!=='viewer' || !viewerArchive) return;
    const active = session, archive = viewerArchive;
    liveVersion.disabled = true;
    try {
      const latest = await request('/latest');
      if (!latest) throw new Error();
      const version = await request('/version/' + encodeURIComponent(latest.title));
      if (active===session && viewerArchive===archive) {
        viewerRevision++;
        showViewerVersion(version,false);
      }
    } catch {
      if (active===session && viewerArchive===archive) archiveDate.textContent =
        'Архив · '+format(archive.date)+' · Не удалось загрузить текущую версию.';
    } finally {
      liveVersion.disabled = false;
    }
  };

  async function refresh(versionId = '') {
    if (role !== 'viewer' || viewerArchive) return;
    if (updating) {
      if (versionId && versionId !== currentVersion) pendingVersion = versionId;
      return;
    }
    const active = session, revision = viewerRevision;
    updating = true;
    try {
      const latest = await request('/latest');
      if (active !== session || revision!==viewerRevision || viewerArchive) return;
      if (!latest) { showCloudWaiting('Вход выполнен. Владелец ещё не опубликовал базу.'); return; }
      if (latest.id !== currentVersion) {
        const version = await request('/version/' + encodeURIComponent(latest.title));
        if (active !== session || revision!==viewerRevision || viewerArchive) return;
        showViewerVersion(version,false);
      } else {
        tell('Облако · ' + format(latest.date) + ' · ' + viewerLatest.counts);
      }
      if (gate.open) gate.close();
      startupActions.hidden = true;
      setAppReady(true);
    } catch (error) {
      if (active !== session || revision!==viewerRevision || viewerArchive) return;
      if (error.status === 401 || error.status === 403) {
        setAppReady(false);
        tell('Нет доступа к облачной базе.');
        showLogin();
      } else if (currentVersion) {
        tell('Связь с облаком прервана. Показана последняя загруженная версия.');
      } else {
        showCloudWaiting('Вход выполнен. Облачная база пока недоступна. Повторим загрузку автоматически.');
      }
    } finally {
      if (active !== session) return;
      updating = false;
      const queued = pendingVersion;
      pendingVersion = '';
      if (queued && queued !== currentVersion) refresh(queued);
    }
  }

  window.isSkosCloudOwner = ()=>role==='owner' && ownerCloudReady && !window.__skosReadOnly;
  const apiRevision = data => data?.erp?.marketplaceApi?.revision ?? null;
  const publishedApiRevision = () => apiRevision(ownerLatest?.snapshot.data);
  const marketplaceCheckpointId = () => user.uid+':marketplace-api';
  function checkMarketplaceOwner(active = session) {
    if (active!==session || !window.isSkosCloudOwner() || openedArchive) {
      throw new Error('Для загрузки API откройте текущую базу под аккаунтом владельца.');
    }
  }
  async function applyMarketplaceFinance(data, finance) {
    if (!finance) return;
    const {applyFinanceReport} = await import('./marketplace-finance-reports.mjs?v=20261220-summary-kernel');
    applyFinanceReport(data,finance);
  }
  function marketplacePeriodBlocked(info,finance) {
    return info?.month && window.db.locked?.[info.month] && !(info.ordersOnly===true && !finance);
  }
  function checkMarketplacePeriodOpen(info,finance) {
    if (marketplacePeriodBlocked(info,finance)) {
      throw Object.assign(new Error('Месяц '+info.month+' закрыли во время загрузки.'),{marketplaceMonthClosed:true});
    }
  }
  async function applyMarketplaceCheckpoint(checkpoint,active) {
    const applyFinance = checkpoint.finance
      ? (await import('./marketplace-finance-reports.mjs?v=20261220-summary-kernel')).applyFinanceReport : null;
    checkMarketplaceOwner(active);
    const revision = apiRevision(window.db);
    if (revision===checkpoint.api.revision) return;
    checkMarketplacePeriodOpen(checkpoint.info,checkpoint.finance);
    if (revision!==checkpoint.localRevision && revision!==checkpoint.baseRevision) {
      throw new Error('База изменилась во время сохранения месяца. Откройте текущую версию.');
    }
    const api = window.skosClone(checkpoint.api);
    applyFinance?.(window.db,checkpoint.finance);
    window.ensureStore().marketplaceApi = api;
    window.registerMarketplaceColors(window.db,api);
    window.flushLocalSave();
    window.render();
  }
  window.readSkosMarketplaceCheckpoint = async () => {
    const active = session;
    checkMarketplaceOwner(active);
    const id = marketplaceCheckpointId();
    const saved = await draftStore(null,id);
    checkMarketplaceOwner(active);
    const published = publishedApiRevision();
    if (!saved) {
      if (ownerLatest && apiRevision(window.db)!==published) {
        throw new Error('В текущем черновике другая версия данных API. Откройте актуальную версию базы.');
      }
      return null;
    }
    if (published===saved.api.revision) {
      await draftStore('delete',id);
      return null;
    }
    if (marketplacePeriodBlocked(saved.info,saved.finance) && apiRevision(window.db)!==saved.api.revision) {
      await draftStore('delete',id);
      return null;
    }
    if (published!==saved.baseRevision ||
        ![saved.baseRevision,saved.localRevision,saved.api.revision].includes(apiRevision(window.db))) {
      const snapshot = window.skosClone(capture());
      await applyMarketplaceFinance(snapshot.data,saved.finance);
      snapshot.data.erp.marketplaceApi = saved.api;
      window.registerMarketplaceColors(snapshot.data,saved.api);
      const key = await signature(snapshot);
      checkMarketplaceOwner(active);
      await draftStore({id:user.uid+':'+key,date:new Date().toISOString(),snapshot,requiresReview:true});
      await draftStore('delete',id);
      throw new Error('В облаке обновлены данные API. Локальный месяц доступен в «Версии и восстановление». Запустите очередь из актуальной версии.');
    }
    try {
      await applyMarketplaceCheckpoint(saved,active);
    } catch (error) {
      if (!error.marketplaceMonthClosed) throw error;
      await draftStore('delete',id);
      return null;
    }
    return saved;
  };
  window.saveSkosMarketplaceCheckpoint = async (api,localRevision,info,finance) => {
    const active = session;
    checkMarketplaceOwner(active);
    checkMarketplacePeriodOpen(info,finance);
    const baseRevision = publishedApiRevision();
    if (apiRevision(window.db)!==localRevision || (ownerLatest && baseRevision!==localRevision)) {
      throw new Error('Данные API изменились во время загрузки. Запустите очередь из текущей версии.');
    }
    if (finance) {
      await applyMarketplaceFinance({...window.db},finance);
      if (ownerLatest?.snapshot) await applyMarketplaceFinance({...ownerLatest.snapshot.data},finance);
    }
    checkMarketplaceOwner(active);
    const checkpoint = {id:marketplaceCheckpointId(),api,baseRevision,localRevision,info,finance};
    await draftStore(checkpoint);
    checkMarketplaceOwner(active);
    if (publishedApiRevision()!==baseRevision || apiRevision(window.db)!==localRevision) {
      throw new Error('Данные API изменились. Загруженный месяц сохранён в браузере.');
    }
    try {
      await applyMarketplaceCheckpoint(checkpoint,active);
    } catch (error) {
      if (error.marketplaceMonthClosed) await draftStore('delete',checkpoint.id);
      throw error;
    }
    return checkpoint;
  };
  window.publishSkosMarketplaceCheckpoint = async (checkpoint,reportFailure) => {
    const active = session;
    checkMarketplaceOwner(active);
    if (!ownerLatest?.snapshot) return 'local';
    const published = publishedApiRevision()===checkpoint.api.revision ||
      await window.syncCloud({marketplaceApi:checkpoint.api,marketplaceBaseRevision:checkpoint.baseRevision,finance:checkpoint.finance,reportFailure});
    if (!published) return 'pending';
    if (active===session) await draftStore('delete',checkpoint.id).catch(()=>{});
    return 'published';
  };

  window.unpublishedMarketplaceHistory = ({org,market,year,month}) => {
    if (role!=='owner' || openedArchive || !ownerLatest?.snapshot) return {};
    const local = window.db.erp?.marketplaceBuyoutHistory || {};
    const published = ownerLatest.snapshot.data.erp?.marketplaceBuyoutHistory || {};
    return Object.fromEntries(Object.entries(local).flatMap(([key,account])=>{
      if ((org!=='ALL' && account.org!==org) || (market!=='ALL' && account.market!==market)) return [];
      const months = Object.fromEntries(Object.entries(account.months || {}).filter(([period,entry])=>
        period.slice(0,4)===year && (month==='ALL' || period.slice(5)===month) &&
        JSON.stringify(entry)!==JSON.stringify(published[key]?.months?.[period])));
      return Object.keys(months).length ? [[key,{...account,months}]] : [];
    }));
  };

  // Price changes are merged into the newest published snapshot, never into an old copy of all reports.
  window.publishSkosCostRegister = async ({recoverMonth,month} = {}) => {
    if (role !== 'owner' || !ownerCloudReady || window.__skosReadOnly || !ownerLatest?.snapshot)
      throw Error('Для сохранения цен требуется действующий вход владельца.');
    if (publishing || updating) throw Error('Облако занято. Повторите сохранение цен через несколько секунд.');
    if (openedArchive) throw Error('Открыта архивная база. Сначала откройте актуальную версию, затем восстановите только цены.');
    const active=session, revision=workingRevision, base=ownerLatest, local=window.skosClone(capture());
    const helper=window.SkosCostCloud;
    if (!helper) throw Error('Обновите версию сайта после сохранения локального черновика.');
    const allowed=new Set(window.directoryModels(recoverMonth || month || new Date().toISOString().slice(0,7)).filter(r=>!r.arch).map(r=>r.art));
    // A cost saved in another open accounting month must also be recognized.
    for (const rows of Object.values(local.data.erp?.modelRubCostsV2||{})) for (const r of rows||[]) {
      if (/^\d{4}-(0[1-9]|1[0-2])$/.test(r.from||'')) for (const model of window.directoryModels(r.from)) if(!model.arch)allowed.add(model.art);
    }
    publishing=true; clearTimeout(saveTimer); cloud.disabled=true; cloudPresentation('saving'); cloud.setAttribute('aria-busy','true');
    tell('Сверяем себестоимость с актуальной облачной базой…');
    let verified=null, applied=false;
    try {
      const latest=await fetchOwnerLatest();
      if(active!==session||!latest?.snapshot)throw Error('Не удалось получить актуальную облачную базу.');
      if(revision!==workingRevision)throw Error('Появились новые локальные изменения. Повторите сохранение.');
      let planned;
      if(recoverMonth){
        const localKeys=(await draftStore('keys')).filter(k=>typeof k==='string'&&k.startsWith(user.uid+':'));
        let best=null;
        function consider(data,date){
          const p=helper.recover(latest.snapshot.data,data,recoverMonth,allowed,true);
          if(p.changes.length&&(!best||Date.parse(date)>Date.parse(best.date)))best={data,date,changes:p.changes.length};
        }
        consider(local.data,new Date().toISOString());
        for(const k of localKeys){
          const row=await draftStore(null,k).catch(()=>null);
          if(row?.snapshot?.data)consider(row.snapshot.data,row.date);
          if(active!==session)throw Error('Сеанс изменился.');
        }
        try{
          const raw=JSON.parse(localStorage.getItem(window._CFG.KEY));
          if(raw)consider(raw,'1970-01-01T00:00:00.000Z');
        }catch{}
        if(!best) return {count:0,rates:0,message:'В этом браузере не найдено новых сохранённых цен для пустых моделей. Откройте эту кнопку на компьютере, где вводили цены.'};
        planned=helper.recover(latest.snapshot.data,best.data,recoverMonth,allowed);
        const preview=planned.values.map(([a,v])=>a+': '+v.toLocaleString('ru-RU')+' ₽').join('\n');
        if(!confirm('Восстановить только '+planned.changes.length+' новых цен из черновика этого браузера за '+recoverMonth+'? Существующие облачные цены и все другие данные останутся без изменений.\n\n'+preview))return {count:0,rates:0,message:'Восстановление отменено. Черновики не изменены.'};
      }else{
        planned=helper.plan(latest.snapshot.data,base.snapshot.data,local.data,allowed);
      }
      if(!planned.changes.length&&!planned.rates&&!planned.taxRates&&!planned.groupExpenses)return {count:0,rates:0,message:'Новых цен для отправки нет. Облачная версия уже проверена. Если цены остались в старом черновике, нажмите «Найти цены этого устройства».'};
      if(active!==session||revision!==workingRevision)throw Error('Появились новые локальные изменения. Повторите сохранение.');
      const snapshot={...latest.snapshot,data:planned.data};
      const result=await request('/publish',{snapshot,expected:latest.id});
      const reread=await request('/version/'+encodeURIComponent(result.title||result.id));
      if(active!==session||reread.id!==result.id||await signature(reread.snapshot)!==await signature(snapshot))
        throw Error('Облако не подтвердило точное содержимое новой версии. Не удаляйте черновик.');
      verified={...result,...reread};
      // Only discard the old working copy if its non-cost data are unchanged.
      // Otherwise leave the user's other local edits untouched and protected by the version guard.
      const without=p=>({...p,data:helper.withoutRegister(p.data)});
      if(revision===workingRevision&&await signature(without(local))===await signature(without(base.snapshot))){
        await openOwnerLatest(verified,null,active);
        applied=ownerLatest?.id===verified.id;
      }
      if(!applied){
        needsConflictReview=true;
        pendingSave=true;
        tell('Цены подтверждены облаком. Другие локальные изменения сохранены в этом браузере; не публикуйте старую базу целиком.');
      }
      return {count:planned.changes.length,rates:planned.rates,message:'✓ Облако подтвердило: '+planned.changes.length+' моделей, '+planned.rates+' курсов, '+(planned.taxRates||0)+' настроек налогов, '+(planned.groupExpenses||0)+' общих расходов. Данные доступны на всех устройствах.'+(applied?'':' Другие локальные изменения не затронуты.')};
    } finally {
      publishing=false; cloud.removeAttribute('aria-busy'); cloud.disabled=role!=='owner'||window.__skosReadOnly;
      if(active===session){
        cloudPresentation(verified&&applied?'saved':pendingSave||needsConflictReview?'draft':'saved');
        showCloudPanel();
      }
    }
  };

  window.syncCloud = async (options = {}) => {
    const autosave = options.autosave === true;
    const apiPatch = options.marketplaceApi;
    const historyPatch = options.marketplaceHistory;
    const scopedPatch = apiPatch || historyPatch;
    const explicitReset = options.accountingResetToken===accountingResetToken;
    const fail = (message,retryable = false) => {
      options.reportFailure?.({message,retryable});
      return false;
    };
    if (role !== 'owner' || (!scopedPatch && !autosave && cloud.hidden) || window.__skosReadOnly || !ownerCloudReady) {
      return fail('Для отправки в облако требуется вход владельца.');
    }
    if (publishing || updating) return fail('Облако занято обновлением базы.',true);
    if (autosave && (openedArchive || needsConflictReview)) return fail('Нужна проверка владельцем.');
    if (historyPatch && (openedArchive || !ownerLatest?.snapshot)) {
      return fail('Для публикации истории откройте текущую облачную базу.');
    }
    if (apiPatch && (openedArchive || !ownerLatest?.snapshot || publishedApiRevision()!==options.marketplaceBaseRevision ||
      apiRevision(window.db)!==apiPatch.revision)) {
      return fail('Облачная база изменилась. Откройте актуальную версию через «Управление → Версии и восстановление».');
    }
    if (navigator.onLine === false) {
      saveError = 'Нет сети: изменения остались в этом браузере.';
      showCloudPanel();
      if (!autosave) window.showToastProgress(saveError, 3500);
      return fail('Нет связи с облаком.',true);
    }
    publishing = true;
    cloud.disabled = true;
    cloudPresentation('saving');
    cloud.setAttribute('aria-busy','true');
    tell('Публикуем базу. Читатель пока видит предыдущую версию.');
    const previousVersion = ownerLatest;
    const active = session;
    let published = false;
    let hasNewEdits = false;
    let notice, snapshot, unchanged = false;
    try {
      if (!apiPatch && !explicitReset) window.flushLocalSave();
      snapshot = explicitReset ? recovery.prepareAccountingReset(previousVersion.snapshot) : window.skosClone(scopedPatch ? previousVersion.snapshot : capture());
      if (apiPatch) {
        await applyMarketplaceFinance(snapshot.data,options.finance);
        snapshot.data.erp = {...snapshot.data.erp,marketplaceApi:apiPatch};
        window.registerMarketplaceColors(snapshot.data,apiPatch);
      }
      if (historyPatch) {
        const history = {...snapshot.data.erp?.marketplaceBuyoutHistory};
        for (const [key,account] of Object.entries(historyPatch)) {
          const months = {...history[key]?.months};
          for (const [period,entry] of Object.entries(account.months)) {
            const saved = months[period];
            if (saved && (entry.from>saved.from || entry.through<saved.through || (entry.partial && !saved.partial))) continue;
            months[period] = entry;
          }
          history[key] = {...account,months};
        }
        snapshot.data.erp = {...snapshot.data.erp,marketplaceBuyoutHistory:history};
      }
      const publishRevision = workingRevision;
      const [baseline, latest] = await Promise.all([signature(snapshot),request('/latest')]);
      if (active !== session) return;
      lastSynced = new Date().toISOString();
      if ((latest?.id ?? null) !== (previousVersion?.id ?? null)) {
        throw Object.assign(new Error('В другом браузере уже опубликована новая версия. Черновик остался в этом браузере. Откройте «Управление → Версии и восстановление».'), {status:409});
      }
      if (previousVersion && baseline === baselineSignature()) {
        unchanged = true;
        saveError = '';
        if (!scopedPatch && workingRevision === publishRevision && !openedArchive) {
          pendingSave = false;
          persistWorkingDraft(null);
        }
        notice = 'Облако актуально · ' + format(previousVersion.date) + '. Изменений для публикации нет.';
        return Boolean(historyPatch);
      }
      if (!explicitReset && openedArchive && previousVersion && !confirm('Вы открыли другую версию базы. Публикация заменит всю текущую базу, включая данные других месяцев. Чтобы оставить текущую версию, нажмите «Отмена». Заменить текущую базу?')) {
        notice = 'Публикация отменена. Открытая копия осталась в этом браузере.';
        return;
      }
      const previous = previousVersion?.snapshot;
      if (explicitReset && (!previous || autosave || scopedPatch ||
        previousVersion.id!==options.accountingResetBase || options.accountingResetRevision!==workingRevision ||
        baseline!==await signature(recovery.prepareAccountingReset(previous)))) {
        throw Object.assign(new Error('Черновик не совпадает с согласованным сбросом. Очистка не опубликована.'), {status:409});
      }
      if (previous && !explicitReset) {
        const ddsEmptied = !snapshot.data.dds.length && previous.data.dds.length;
        const reportsEmptied = !snapshot.data.reports.length && previous.data.reports.length;
        const databaseEmptied = !hasRecords(snapshot) && hasRecords(previous);
        const allowedReset = !ddsEmptied && reportsEmptied && canPublishMarketplaceReset(previous.data, snapshot.data);
        if (ddsEmptied || ((reportsEmptied || databaseEmptied) && !allowedReset)) {
          const reason = ddsEmptied ? 'В черновике опустел журнал ДДС.' : 'В черновике отсутствуют записи вне очистки открытых отчётов МП.';
          throw Object.assign(new Error(reason + ' В облаке · ' + countsText(previous) +
            '. В черновике · ' + countsText(snapshot) + '. Сравните версии в настройках облака.'), {status:409});
        }
      }
      if ((openedArchive || explicitReset) && previousVersion) {
        // The live version must be recoverable before any destructive publication.
        let preRestore;
        try {
          if (explicitReset && options.accountingResetBackupKey) {
            // The chosen portable file was verified in the explicit reset flow.
            // Recheck its signature against the exact published snapshot. No
            // redundant IndexedDB copy is required if a full external file exists.
            preRestore = options.accountingResetBackupKey===await signature(previousVersion.snapshot);
            if (!preRestore) throw new Error('Файл резерва не совпадает с текущей версией.');
          } else {
            preRestore = explicitReset ? await ensureAccountingResetBackup(previousVersion,active) :
              await localBackup({snapshot:previousVersion.snapshot,kind:'pre_restore',active,baseVersion:previousVersion.id});
          }
        } catch (error) {
          throw Object.assign(new Error('Не удалось подтвердить резервную копию текущей базы в браузере: '+(error?.name || 'хранилище недоступно')+'. Публикация отменена.'),{status:409});
        }
        if (!preRestore || active!==session) return false;
      }
      if (explicitReset && (active!==session || options.accountingResetRevision!==workingRevision)) throw Object.assign(new Error('Данные изменились во время проверки резерва. Очистка отменена.'),{status:409});
      const result = await request('/publish',{snapshot, expected:previousVersion?.id || null});
      if (active !== session) return;
      saveBaseline(baseline);
      ownerLatest = {...result,snapshot};
      draftBaseVersion = result.id;
      openedArchive = false;
      if (!scopedPatch) updatePublishedRateDrafts(snapshot.data);
      published = true;
      if (explicitReset) {
        writeRateDrafts({});
        apply(snapshot,!protectLocal);
      }
      needsConflictReview = false;
      saveError = '';
      lastSynced = result.date;
      notice = 'База опубликована ' + format(result.date) + ' · ' + countsText(snapshot);
      const revision = workingRevision;
      const currentKey = await signature(capture());
      if (active !== session) return;
      hasNewEdits = currentKey !== baseline || revision !== workingRevision;
      pendingSave = hasNewEdits;
      persistWorkingDraft(hasNewEdits ? window.skosClone(capture()) : null);
      if (hasNewEdits) notice += '. Есть изменения после начала публикации. Нажмите «Облако» ещё раз, чтобы отправить их.';
    } catch (error) {
      if (error.status === 413 && snapshot) {
        let archived = false;
        try { archived = await window.archiveSkosImportDraft(snapshot.data,snapshot.folderNames); } catch {}
        notice = error.message + (archived
          ? ' Черновик сохранён в «Версии и восстановление».'
          : ' Скачайте «Бэкап» открытой базы перед обновлением страницы.');
      } else {
        notice = error.status === 409 ? error.message :
          error.status === 403 ? 'Облако отклонило публикацию. Проверьте вход владельца.' :
          error.code === 'resource-exhausted' || error.status === 429 ? 'Облако сообщило о превышении лимита.' :
          'Облако не подтвердило публикацию. Проверьте связь и повторите или скачайте «Бэкап».';
      }
      if (!published && active===session) {
        saveError = notice;
        if (error.status === 409) needsConflictReview = true;
        const retryable = ![403,409,413,429].includes(error.status) &&
          ([408,500,502,503,504].includes(error.status) ||
            ['unavailable','deadline-exceeded','aborted','internal'].includes(error.code));
        const reason = retryable ? 'Облако временно недоступно.' : notice;
        fail(reason,retryable);
      }
    } finally {
      publishing = false;
      cloudPresentation((published || unchanged) && !pendingSave ? 'saved' : pendingSave ? 'draft' : '');
      cloud.removeAttribute('aria-busy');
      cloud.disabled = role !== 'owner' || window.__skosReadOnly;
      if (active === session && notice) {
        if (window.hasMarketplaceDraft?.()) notice += ' Файлы из черновика отчётов попадут в облако после «Сохранить в учёт» и публикации.';
        tell(notice);
        if (!autosave) window.showToastProgress(notice, 4500);
        if (published && !scopedPatch && !autosave && !options.skipHistory) window.openSkosVersions(previousVersion);
        if (published) {
          if (hasNewEdits) scheduleSave();
          void markScheduledBackups();
        }
      }
    }
    return published;
  };

  async function refreshOwner(versionId = '', forced = false) {
    if (role !== 'owner' || publishing || updating || (versionId && versionId === ownerLatest?.id)) return;
    const active = session;
    updating = true;
    try {
      const latest = await fetchOwnerLatest();
      if (active !== session) return;
      lastSynced = new Date().toISOString();
      if (ownerCloudReady && !forced && latest?.id === ownerLatest?.id) {
        if (!needsConflictReview && saveError.startsWith('Связь с облаком')) saveError = '';
        return;
      }
      let draft, working;
      if (window.__skosReadOnly) {
        working = await draftStore(null,workingDraftId()).catch(() => null);
        if (working) draft = working.snapshot;
        else try {
          const saved = JSON.parse(localStorage.getItem(window._CFG.KEY));
          if (saved) draft = capture(saved, ownedFolders());
        } catch {}
      } else {
        draft = window.skosClone(capture());
        if (!forced && await signature(draft) !== baselineSignature()) {
          if (active === session) {
            needsConflictReview = true;
            saveError = 'Есть новая версия облака. Черновик сохранён локально; сравните версии.';
            // Do not hide freshly published prices merely because another local
            // section has edits. Only unmodified cost records are updated.
            if(latest?.snapshot&&ownerLatest?.snapshot&&window.SkosCostCloud){
              const incoming=window.SkosCostCloud.mergeIncoming(latest.snapshot.data,ownerLatest.snapshot.data,draft.data);
              if(incoming.changed){
                applyingOwner=true;
                try{
                  const erp=window.ensureStore();
                  erp.modelRubCostsV2=incoming.register;
                  erp.costRatesV2=incoming.rates;
                  erp.managementTaxRatesV1=incoming.tax;
                  erp.groupExpenseTotalsV1=incoming.group;
                  window.onPerChange();
                  window.tab(window.db.tab||'dash');
                  if(!protectLocal)localSave();
                  persistWorkingDraft(window.skosClone(capture()));
                } finally {applyingOwner=false;}
                saveError='Новые цены из облака загружены. Остальные локальные изменения сохранены; сравните версии.';
              }
            }
            tell(saveError);
          }
          return;
        }
      }
      if (active !== session) return;
      await openOwnerLatest(latest, draft, active, working);
    } catch {
      if (active !== session) return;
      if (ownerCloudReady) {
        saveError = 'Связь с облаком прервана. Показана последняя загруженная версия.';
        tell(saveError);
      }
      else showCloudWaiting('Вход владельца выполнен. Облачная база пока недоступна. Повторим загрузку автоматически.');
    } finally {
      if (active === session) { updating = false; showCloudPanel(); }
    }
  }

  async function fetchOwnerLatest() {
    const latest = await request('/latest');
    if (!latest) return null;
    if (latest.id === ownerLatest?.id) return ownerLatest;
    const version = await request('/version/' + encodeURIComponent(latest.title));
    return {...latest,...version};
  }

  async function rememberBaseline(active) {
    const baseline = await signature(capture());
    if (active !== session) return;
    saveBaseline(baseline);
  }

  function saveBaseline(baseline) {
    savedSignature = baseline;
    try { localStorage.setItem(signatureKey,baseline); } catch {}
  }

  window.reloadSkosCloud = () => refreshOwner('',true);
  async function restoreSnapshot(snapshot,active) {
    if (active!==session || role!=='owner' || !ownerCloudReady || window.__skosReadOnly || publishing || updating) {
      throw new Error('Восстановление требует действующего входа владельца и свободной базы.');
    }
    const before = window.skosClone(capture()), revision = workingRevision;
    if (!confirm('Открыть выбранную резервную копию вместо базы в этом браузере? Перед открытием будет сохранено текущее состояние. Публикация в облако потребует отдельного подтверждения.')) return false;
    if (!await localBackup({snapshot:before,kind:'pre_restore',active})) return false;
    // Keep an independent durable copy of the proposed replacement, not just a pending write.
    if (!await localBackup({snapshot,kind:'manual',active,baseVersion:null})) return false;
    if (active!==session || revision!==workingRevision || publishing || updating || window.__skosReadOnly) {
      throw new Error('База изменилась во время резервного копирования. Повторите восстановление.');
    }
    writeRateDrafts({});
    openedArchive = true;
    draftBaseVersion = null;
    apply(snapshot,!protectLocal);
    window.flushLocalSave();
    tell('Копия открыта локально. Автосохранение приостановлено; для замены облачной базы потребуется подтверждение.');
    return true;
  }
  window.restoreSkosPortableBackup = payload => {
    if (!recovery) throw new Error('Безопасное восстановление пока недоступно.');
    const input = payload?.schema===undefined ? {schema:1,data:payload} : payload;
    return restoreSnapshot(recovery.validatePortable(input),session);
  };
  window.openSkosVersions = async (previousVersion,restoreIntent = false) => {
    const canManage = role==='owner';
    if ((!canManage && role!=='viewer') || (canManage && (publishing || updating)) ||
        document.getElementById('skos-versions-dialog')?.open) return;
    const active = session;
    let current = canManage ? ownerLatest : viewerLatest;
    const known = new Map([current,previousVersion].filter(Boolean).map(version => [version.id,version]));
    try {
      const dialog = document.createElement('dialog');
      dialog.id = 'skos-versions-dialog';
      dialog.className = 'card report-column-dialog cloud-dialog';
      dialog.setAttribute('aria-labelledby','skos-versions-title');
      dialog.innerHTML = `<h2 id="skos-versions-title">Версии базы SKOS</h2>
        <p data-current-version></p><p data-archived-version></p>
        <label>Публикация или резервная копия<select class="select" aria-label="Версия"></select></label><p role="status"></p>
        <div class="row-actions"><button type="button" class="btn" data-inspect>Состав и размер</button>
        ${canManage ? '<button type="button" class="btn" data-download>Скачать копию</button><button type="button" class="btn" data-select-backup>Открыть файл JSON</button><input type="file" accept=".json,application/json" data-backup-file hidden>' : ''}
        <button type="button" class="btn btn-primary" data-open-version>${canManage?'Восстановить в браузере':'Открыть для просмотра'}</button>
        <button type="button" class="btn" data-close autofocus>Закрыть</button></div>`;
      const currentInfo = dialog.querySelector('[data-current-version]');
      const archivedInfo = dialog.querySelector('[data-archived-version]');
      function showCurrentInfo() {
        currentInfo.hidden = !current;
        if (!current) return;
        const counts = current.snapshot ? countsText(current.snapshot) : current.counts;
        currentInfo.textContent = ['Текущая версия в облаке',format(current.date),counts].filter(Boolean).join(' · ');
      }
      showCurrentInfo();
      archivedInfo.hidden = !previousVersion;
      if (previousVersion) archivedInfo.textContent = 'Предыдущая версия в архиве · ' + format(previousVersion.date) +
        ' · ' + countsText(previousVersion.snapshot);
      const select = dialog.querySelector('select');
      const added = new Set();
      const versionLabel = title => {
        const date = known.get(title)?.date || title.slice(7,24).replace(/^(....)(..)(..)(..)(..)(..)(...)$/, '$1-$2-$3T$4:$5:$6.$7Z');
        return format(date) + (title===current?.id ? ' · текущая' : ' · архив');
      };
      const addVersion = title => {
        if (added.has(title)) return;
        select.add(new Option(versionLabel(title),title));
        added.add(title);
      };
      for (const title of known.keys()) addVersion(title);
      const local = [], points = new Map();
      const inspect = dialog.querySelector('[data-inspect]');
      const download = dialog.querySelector('[data-download]');
      const open = dialog.querySelector('[data-open-version]');
      const close = dialog.querySelector('[data-close]');
      const versionStatus = dialog.querySelector('[role=status]');
      let acting = false;
      const updateActions = () => {
        for (const control of [inspect,download,open,select]) if (control) {
          control.disabled = acting || !select.options.length;
        }
      };
      close.onclick = () => dialog.close();
      const backupPicker = dialog.querySelector('[data-backup-file]');
      const selectBackup = dialog.querySelector('[data-select-backup]');
      if (backupPicker && recovery) {
        selectBackup.onclick = () => backupPicker.click();
        backupPicker.onchange = async () => {
          const file = backupPicker.files[0];
          backupPicker.value = '';
          if (!file || acting) return;
          acting = true;
          updateActions();
          selectBackup.disabled = true;
          try {
            if (file.size>150*1024*1024) throw new Error('Файл резервной копии слишком большой для браузера.');
            const payload = JSON.parse(await file.text());
            const snapshot = recovery.validatePortable(payload);
            if (active===session && dialog.open && await restoreSnapshot(snapshot,active) && dialog.open) dialog.close();
          } catch (error) {
            versionStatus.textContent = error instanceof SyntaxError ? 'Неверный файл JSON.' :
              error?.message || 'Резервная копия не открыта.';
          } finally { acting = false; selectBackup.disabled = false; updateActions(); }
        };
      }
      dialog.onclose = () => dialog.remove();
      const act = async action => {
        acting = true;
        updateActions();
        const title = select.value;
        try {
          const existing = known.get(title) || local.find(row=>row.id === title);
          const point = points.get(title);
          const version = existing?.snapshot ? existing : await request('/version/' + encodeURIComponent(point?.title || title));
          const {snapshot} = version;
          if (active !== session || !dialog.open) return;
          if (action === 'inspect') {
            const info = recovery?.backupInfo(snapshot);
            const location = point ? 'Отмечено в облаке' : existing?.id?.includes(':') || title==='protected' ? 'Копия в браузере' : 'Облачная версия';
            versionStatus.textContent = [location,format(point?.date || version.date),
              info && new Intl.NumberFormat('ru-RU').format(info.bytes)+' байт JSON · разделов: '+info.groups+' · строк: '+info.rows,
              countsText(snapshot),'Открытая база: '+countsText(capture())].filter(Boolean).join(' · ');
          } else if (action === 'download') {
            window.skosDownload(new Blob([JSON.stringify(recovery ? recovery.portable(snapshot) : snapshot)],{type:'application/json;charset=utf-8'}), 'SKOS-' + title.replace(/[^0-9a-z_-]/gi,'-') + '.json');
          } else if (!canManage) {
            const latest = await request('/latest');
            if (active !== session || !dialog.open) return;
            if (latest && latest.id!==viewerLatest?.id) viewerLatest = {...latest,counts:''};
            viewerRevision++;
            showViewerVersion(version,version.id!==latest?.id);
            dialog.close();
          } else if (await restoreSnapshot(snapshot,active) && dialog.open) dialog.close();
        } catch { versionStatus.textContent = 'Копия не открыта. Проверьте соединение и место для резервной копии браузера.'; }
        finally { acting = false; updateActions(); }
      };
      inspect.onclick = () => act('inspect');
      if (download) download.onclick = () => act('download');
      open.onclick = () => act('open');
      updateActions();
      if (!select.options.length) versionStatus.textContent = 'Загружаем историю облака…';
      document.body.append(dialog);
      dialog.showModal();
      const [cloudVersions,localDrafts,latest,remotePoints] = await Promise.allSettled([
        request('/history'), canManage ? draftStore() : Promise.resolve([]), request('/latest'),
        canManage && recovery ? readCloud(firestore.points()) : Promise.resolve([])
      ]);
      if (active !== session || !dialog.open) return;
      if (latest.status==='fulfilled' && latest.value && latest.value.id!==current?.id) {
        current = latest.value;
        known.set(current.id,current);
        const selected = select.value;
        addVersion(current.id);
        for (const option of select.options) option.textContent = versionLabel(option.value);
        const currentOption = [...select.options].find(option=>option.value===current.id);
        select.prepend(currentOption);
        if (selected) select.value = selected;
        showCurrentInfo();
      }
      if (cloudVersions.status === 'fulfilled') for (const title of cloudVersions.value) addVersion(title);
      if (localDrafts.status === 'fulfilled') local.push(...localDrafts.value.filter(row => row.snapshot && row.id.startsWith(user.uid + ':')));
      if (canManage && protectLocal) {
        try {
          const raw = JSON.parse(localStorage.getItem(window._CFG.KEY));
          if (raw) local.unshift({id:'protected', date:new Date().toISOString(), snapshot:capture(raw,ownedFolders())});
        } catch {}
      }
      for (const point of remotePoints.status==='fulfilled' ? remotePoints.value : []) {
        const id = 'point:'+point.id;
        points.set(id,point);
        setBackupDate(point.date);
        select.add(new Option((recovery?.pointKinds[point.kind] || 'Резервная точка')+
          ' · '+format(point.date)+' · облако',id));
      }
      for (const row of local) {
        if (row.kind) setBackupDate(row.date);
        select.add(new Option((recovery?.pointKinds[row.kind] || 'Черновик')+' · '+format(row.date)+' · этот браузер',row.id));
      }
      showCloudPanel();
      updateActions();
      if (versionStatus.textContent === 'Загружаем историю облака…') versionStatus.textContent = '';
      if (cloudVersions.status === 'rejected') versionStatus.textContent = 'Не удалось загрузить полный архив облака.';
      else if (!select.options.length) versionStatus.textContent = 'Сохранённых версий пока нет.';
      else if (restoreIntent) versionStatus.textContent = 'Выберите версию или JSON. Облачная база не меняется при открытии копии.';
      else if (remotePoints.status==='rejected') versionStatus.textContent = 'Именованные точки резервного копирования недоступны; показаны версии базы.';
    } catch { tell('Не удалось получить историю облака.'); }
  };

  window.openSkosCloudUsage = async () => {
    if (role!=='owner' || window.__skosReadOnly || document.getElementById('skos-usage-dialog')) return;
    const active = session;
    const dialog = document.createElement('dialog');
    dialog.id = 'skos-usage-dialog';
    dialog.className = 'card report-column-dialog cloud-dialog';
    dialog.setAttribute('aria-labelledby','skos-usage-title');
    dialog.innerHTML = `<h2 id="skos-usage-title">Место в облаке SKOS</h2>
      <p role="status">Измеряем черновик и считаем опубликованные версии…</p>
      <div data-cloud-usage></div>
      <p class="section-hint">Лимит хранения Firestore на бесплатном тарифе Spark — 1 ГиБ на проект.
        <a href="https://firebase.google.com/docs/firestore/quotas#free-quota" target="_blank" rel="noopener">Квоты Firestore</a></p>
      <button type="button" class="btn">Закрыть</button>`;
    dialog.querySelector('button').onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
    const [size,history] = await Promise.allSettled([window.measureSkosCloudSnapshot(capture()),request('/history')]);
    if (active!==session || !dialog.open) return;
    const status = dialog.querySelector('[role=status]');
    if (size.status==='rejected') {
      status.textContent = 'Не удалось измерить размер черновика.';
      return;
    }
    const {raw,packed,chunks,maxBytes,maxPackedBytes,multipart} = size.value;
    const number = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
    const bytes = value => value >= 1024**2 ? number.format(value/(1024**2))+' МиБ' :
      number.format(value/1024)+' КиБ';
    const count = history.status==='fulfilled' ? history.value.length : null;
    const similarCopies = Math.floor(1024**3 / (packed+1024*(chunks+1)));
    const remaining = count===null ? null : Math.max(0,similarCopies-count);
    status.textContent = raw>maxBytes || packed>maxPackedBytes ? 'Черновик превышает лимит одной публикации.' :
      multipart ? 'Черновик будет загружен частями при нажатии «Облако».' : 'Черновик укладывается в лимит одной публикации.';
    dialog.querySelector('[data-cloud-usage]').innerHTML = `
      <dl class="cloud-usage-values"><div><dt>Черновик без сжатия</dt><dd>${bytes(raw)} из ${bytes(maxBytes)}</dd></div>
      <div><dt>Размер после сжатия</dt><dd>${bytes(packed)} из ${bytes(maxPackedBytes)}</dd></div>
      <div><dt>Сохранённых публикаций</dt><dd>${count===null?'Недоступно':number.format(count)}</dd></div></dl>
      <p>При таком размере в 1 ГиБ ориентировочно помещается ${number.format(similarCopies)} полных версий SKOS.</p>
      ${remaining!==null ? `<p>Если все версии примерно такого же размера, хватит ещё на ${number.format(remaining)} публикаций.
        При одном сохранении в день это примерно ${number.format(remaining)} дней.</p>` : ''}
      <p class="section-hint">Фактическое место зависит от размеров старых версий, индексов и других данных проекта Firebase.</p>`;
  };

  function openAccountChange(auth, authSdk, authMessages, kind) {
    const account = auth.currentUser;
    const changingEmail = kind === 'email';
    if (!role || (changingEmail && role !== 'viewer') || !account?.email || account.uid !== user?.uid ||
        document.querySelector('.skos-account-dialog')) return;
    const openedFor = session;
    const dialog = document.createElement('dialog');
    dialog.id = changingEmail ? 'skos-email-dialog' : 'skos-password-dialog';
    dialog.className = 'card skos-account-dialog';
    dialog.setAttribute('aria-labelledby','skos-account-title');
    dialog.innerHTML = `<h2 id="skos-account-title">${changingEmail ? 'Сменить почту входа' : 'Сменить пароль'}</h2>
      <p class="skos-account-email"></p>
      <form data-skos-account>
        <fieldset>
          <label>Текущий пароль<input class="input" type="password" name="currentPassword" autocomplete="current-password" required></label>${changingEmail ? `
          <label>Новая почта<input class="input" type="email" name="newEmail" autocomplete="email" required></label>
          <p class="section-hint">До подтверждения ссылки в письме для входа действует текущая почта.</p>` : `
          <label>Новый пароль<input class="input" type="password" name="newPassword" autocomplete="new-password" required></label>
          <label>Повторите новый пароль<input class="input" type="password" name="confirmPassword" autocomplete="new-password" required></label>`}
        </fieldset>
        <p role="status" class="skos-account-status" hidden></p>
        <div class="row-actions">
          <button type="submit" class="btn btn-primary">${changingEmail ? 'Отправить ссылку' : 'Сохранить пароль'}</button>
          <button type="button" class="btn" data-cancel-account>Отмена</button>
        </div>
      </form>`;
    dialog.querySelector('.skos-account-email').textContent = account.email;
    const fields = dialog.querySelector('form');
    const current = fields.elements.currentPassword;
    const next = changingEmail ? fields.elements.newEmail : fields.elements.newPassword;
    const confirmation = fields.elements.confirmPassword;
    const inputs = fields.querySelector('fieldset');
    const status = fields.querySelector('[role=status]');
    const save = fields.querySelector('[type=submit]');
    const cancel = fields.querySelector('[data-cancel-account]');
    const active = () => dialog.open && session === openedFor && auth.currentUser?.uid === account.uid;
    const showStatus = text => {
      status.textContent = text;
      status.hidden = !text;
    };
    const setBusy = busy => { inputs.disabled = save.disabled = cancel.disabled = busy; };
    const wrongPassword = new Set(['auth/wrong-password','auth/invalid-credential','auth/invalid-login-credentials']);
    cancel.onclick = () => dialog.close();
    dialog.addEventListener('cancel',event => { if (save.disabled) event.preventDefault(); });
    dialog.addEventListener('close',() => dialog.remove(),{once:true});
    fields.onsubmit = async event => {
      event.preventDefault();
      if (!active() || save.disabled || save.hidden) return;
      const newValue = changingEmail ? next.value.trim() : next.value;
      if (!changingEmail && newValue !== confirmation.value) {
        showStatus('Новые пароли не совпадают. Повторите новый пароль.');
        confirmation.focus();
        return;
      }
      const sameValue = changingEmail ? newValue.toLowerCase() === account.email.toLowerCase() : newValue === current.value;
      if (sameValue) {
        showStatus(changingEmail ? 'Укажите адрес, который отличается от текущей почты входа.' :
          'Введите новый пароль, который отличается от текущего.');
        next.focus();
        return;
      }
      setBusy(true);
      showStatus('Проверяем текущий пароль…');
      try {
        const credential = authSdk.EmailAuthProvider.credential(account.email,current.value);
        await authSdk.reauthenticateWithCredential(account,credential);
        if (!active()) return;
        if (changingEmail) {
          showStatus('Отправляем ссылку для подтверждения…');
          await authSdk.verifyBeforeUpdateEmail(account,newValue);
        } else {
          showStatus('Сохраняем новый пароль…');
          await authSdk.updatePassword(account,newValue);
        }
        if (!active()) return;
        fields.reset();
        inputs.hidden = save.hidden = true;
        showStatus(changingEmail ? `Ссылка отправлена на ${newValue}. После подтверждения войдите с новой почтой и прежним паролем.` :
          'Пароль изменён. При следующем входе используйте новый пароль.');
        cancel.textContent = 'Закрыть';
      } catch (error) {
        if (!active()) return;
        const code = error?.code;
        if (wrongPassword.has(code)) {
          current.value = '';
          showStatus('Текущий пароль не подошёл. Проверьте раскладку и повторите ввод.');
        } else if (code === 'auth/weak-password' || code === 'auth/password-does-not-meet-requirements') {
          showStatus('Новый пароль не соответствует требованиям. Попробуйте более длинный пароль с разными символами.');
        } else if (code === 'auth/email-already-in-use') {
          showStatus('Этот адрес уже используется другим аккаунтом. Введите другой адрес.');
        } else if (code === 'auth/requires-recent-login' || code === 'auth/user-token-expired') {
          showStatus(changingEmail ? 'Для смены почты войдите в SKOS заново.' : 'Для смены пароля войдите в SKOS заново.');
        } else {
          showStatus(authMessages[code] || (changingEmail ? 'Не удалось отправить ссылку. Попробуйте ещё раз.' :
            'Не удалось сменить пароль. Попробуйте ещё раз.'));
        }
      } finally {
        if (active()) {
          setBusy(false);
          if (save.hidden) cancel.focus();
          else if (!current.value) current.focus();
        }
      }
    };
    management.open = false;
    document.body.append(dialog);
    dialog.showModal();
    current.focus();
  }

  async function setup() {
    if (!config?.firebase?.apiKey || !config.ownerUid || !config.viewerUid) {
      tell('Подключение Firebase ещё не настроено.');
      showLogin();
      return;
    }
    const base = 'https://www.gstatic.com/firebasejs/11.10.0/';
    const [appSdk, authSdk, databaseSdk] = await Promise.all([
      import(base+'firebase-app.js'), import(base+'firebase-auth.js'), import(base+'firebase-firestore.js')
    ]);
    const app = appSdk.initializeApp(config.firebase);
    const auth = authSdk.getAuth(app);
    const database = databaseSdk.getFirestore(app);
    firestore = window.makeSkosFirestore(databaseSdk, database, config, () => user?.uid);
    await auth.authStateReady();
    const persistenceModes = [authSdk.browserLocalPersistence,authSdk.browserSessionPersistence,authSdk.inMemoryPersistence];
    for (const mode of persistenceModes.filter(Boolean)) {
      try {
        await authSdk.setPersistence(auth,mode);
        break;
      } catch {}
    }
    const invalidLogin = 'Почта или пароль не подошли. Проверьте адрес, раскладку и Caps Lock. Если пароль забыт, нажмите «Восстановить пароль».';
    const resetSent = 'Если эта почта зарегистрирована в SKOS, на неё придёт письмо со ссылкой для установки нового пароля. Проверьте «Входящие» и «Спам».';
    const authMessages = {
      'auth/invalid-credential': invalidLogin,
      'auth/invalid-login-credentials': invalidLogin,
      'auth/wrong-password': invalidLogin,
      'auth/user-not-found': invalidLogin,
      'auth/invalid-email': 'Проверьте, правильно ли написан адрес почты.',
      'auth/user-disabled': 'Этот аккаунт отключён. Обратитесь к владельцу SKOS.',
      'auth/network-request-failed': 'Не удалось подключиться к службе входа. Проверьте интернет и попробуйте ещё раз.',
      'auth/too-many-requests': 'Слишком много попыток. Подождите немного и попробуйте снова.',
      'auth/operation-not-allowed': 'Вход по почте и паролю сейчас отключён. Обратитесь к владельцу SKOS.',
      'auth/unauthorized-domain': 'Служба входа не разрешила этот адрес сайта. Обратитесь к владельцу SKOS.'
    };
    const setAuthBusy = busy => { login.disabled = resetPassword.disabled = busy; };
    form.onsubmit = async event => {
      event.preventDefault();
      if (login.disabled) return;
      setAuthBusy(true);
      tell('Проверяем данные для входа…');
      try {
        await authSdk.signInWithEmailAndPassword(auth,email.value.trim(),password.value);
      } catch (error) {
        tell(authMessages[error?.code] || 'Не удалось войти в SKOS. Попробуйте ещё раз или обратитесь к владельцу.');
      } finally {
        password.value = '';
        setAuthBusy(false);
      }
    };
    resetPassword.onclick = async () => {
      if (resetPassword.disabled || !email.reportValidity()) return;
      setAuthBusy(true);
      tell('Запрашиваем письмо для смены пароля…');
      try {
        await authSdk.sendPasswordResetEmail(auth,email.value.trim());
        tell(resetSent);
      } catch (error) {
        const code = error?.code;
        const status = code === 'auth/user-not-found' || code === 'auth/user-disabled' ? resetSent :
          authMessages[code] || 'Не удалось запросить письмо. Попробуйте позже или обратитесь к владельцу SKOS.';
        tell(status);
      } finally {
        setAuthBusy(false);
      }
    };
    changePassword.onclick = () => openAccountChange(auth, authSdk, authMessages, 'password');
    changeEmail.onclick = () => openAccountChange(auth, authSdk, authMessages, 'email');
    logout.onclick = async () => {
      window.flushLocalSave();
      await authSdk.signOut(auth);
      location.reload();
    };
    authSdk.onAuthStateChanged(auth, async account => {
      const active = ++session;
      clearInterval(timer);
      stopWatching?.();
      stopWatching = undefined;
      pendingVersion = '';
      role = null;
      clearTimeout(saveTimer);
      markedPeriods = {};
      lastSynced = lastBackup = undefined;
      backupAttempt = lastAttempt = 0;
      backupRunning = manualBackupBusy = false;
      saveError = backupError = '';
      pendingSave = needsConflictReview = false;
      showCloudPanel();
      window.skosDotReportStore = undefined;
      window.skosRefreshControl = undefined;
      window.skosDotSummary?.source.reset();
      if (window.db.tab === 'dot-reports') window.renderDotReports?.();
      ownerLatest = null;
      openedArchive = false;
      draftBaseVersion = null;
      applyingOwner = false;
      viewerLatest = viewerArchive = undefined;
      archiveBar.hidden = viewerMode.hidden = true;
      document.getElementById('skos-versions-dialog')?.close();
      document.getElementById('skos-usage-dialog')?.close();
      document.querySelector('.skos-account-dialog')?.close();
      protectLocal = false;
      updating = false;
      savedSignature = '';
      ownerCloudReady = false;
      window.getFolderNames = ownedFolders;
      user = account;
      currentVersion = '';
      startupActions.hidden = true;
      status.hidden = true;
      versions.hidden = usage.hidden = changePassword.hidden = changeEmail.hidden = true;
      cloudPresentation();
      window.__skosReadOnly = true;
      cloud.disabled = true;
      setAppReady(false);
      setAuthBusy(false);
      if (!account) {
        tell('Введите логин SKOS и пароль.');
        showLogin();
        return;
      }
      tell('Загружаем последнюю облачную версию…');
      try {
        const result = await request('/session');
        if (active !== session) return;
        if (result.role === 'owner' || result.role === 'viewer') {
          role = result.role;
          window.skosDotReportStore = window.makeSkosDotReportStore?.(databaseSdk, database, {
            currentRole: () => active === session ? role : null,
            acceptPayload: payload => {
              const schema = window.skosDotMarketplaceSchema;
              return Boolean(schema?.accountPayload(payload));
            }
          });
          window.skosRefreshControl=window.makeSkosRefreshControl?.(databaseSdk,database,{currentRole:()=>active===session?role:null});
          if (window.db.tab === 'dot-reports') window.renderDotReports?.();
          changePassword.hidden = !account.email;
          if (role==='owner') {
            try {
              const backupDate = localStorage.getItem(backupDateKey());
              if (Number.isFinite(Date.parse(backupDate))) lastBackup = backupDate;
            } catch {}
          }
          if (role === 'viewer') {
            window.applyGuestRestrictions();
            viewerMode.hidden = versions.hidden = false;
            changeEmail.hidden = !account.email;
            versions.textContent = 'История публикаций';
          }
          const pull = role === 'owner' ? refreshOwner : refresh;
          await pull();
          if (active === session) {
            timer = setInterval(async () => { await pull(); if (active===session) void markScheduledBackups(); },60000);
            stopWatching = firestore.watchLatest?.(id => {
              if (active === session && id && id !== (role === 'owner' ? ownerLatest?.id : currentVersion)) pull(id);
            });
          }
        }
        if (active === session) logout.hidden = false;
      } catch (error) {
        if (active !== session) return;
        tell(error?.status === 403 ?
          'Почта и пароль приняты. Для этого аккаунта доступ к SKOS не настроен. Войдите под почтой, которой выдан доступ.' :
          'Вход выполнен. Не удалось проверить доступ к SKOS. Попробуйте ещё раз.');
        showLogin();
      }
    });
    document.addEventListener('visibilitychange',() => { if (!document.hidden) (role === 'owner' ? refreshOwner() : refresh()); });
  }
  setup().catch(() => { tell('Не удалось подключиться к Firebase.'); showLogin(); });
})();

