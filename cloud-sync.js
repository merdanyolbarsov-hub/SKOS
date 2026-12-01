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
  gate.innerHTML = '<h2>SKOS Finance</h2><p role="status" style="margin:12px 0">Проверяем доступ…</p><form data-skos-login><label>Логин (почта)<input class="input" type="email" name="email" autocomplete="username" required></label><label>Пароль<input class="input" type="password" name="password" autocomplete="current-password" required></label><button type="submit" class="btn btn-primary" style="margin-top:12px" disabled>Войти</button></form>';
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
  const login = form.querySelector('button');
  const cloud = document.getElementById('skos-cloud-button');
  const management = document.getElementById('skos-management');
  const links = management.querySelector('.management-links');
  const status = document.getElementById('skos-cloud-status');
  const publications = document.getElementById('skos-publications');
  const publicationScroll = publications.querySelector('.publication-scroll');
  const publicationList = document.getElementById('skos-publication-list');
  const publicationStatus = document.getElementById('skos-publication-status');
  const cloudLabel = cloud.querySelector('[data-cloud-label]');
  const viewerMode = document.querySelector('.viewer-mode');
  const archiveBar = document.querySelector('.cloud-archive-bar');
  const archiveDate = archiveBar.querySelector('[data-cloud-archive-date]');
  const liveVersion = archiveBar.querySelector('[data-live-version]');
  const logout = document.createElement('button');
  const ownedFolders = window.getFolderNames;
  logout.className = 'btn';
  logout.type = 'button';
  logout.hidden = true;
  logout.textContent = 'Выйти';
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
  links.append(versions,usage,logout);
  let savedLabelTimer;
  function cloudPresentation(state = '') {
    clearTimeout(savedLabelTimer);
    cloud.dataset.state = state;
    cloudLabel.textContent = ({saving:'Сохраняем…',saved:'Сохранено'})[state] || 'Облако';
    if (state==='saved') savedLabelTimer = setTimeout(cloudPresentation,4500);
  }
  cloud.disabled = true;

  let ownerLatest, ownerCloudReady, viewerLatest, viewerArchive, viewerRevision = 0, protectLocal = false;
  let user, role, timer, stopWatching, currentVersion, session = 0, updating = false, publishing = false;
  const tell = text => {
    message.textContent = text;
    if (!startup.hidden) startupMessage.textContent = text;
    const settings = document.getElementById('skos-cloud-settings');
    if (settings) settings.textContent = text;
    status.textContent = text;
    status.hidden = !role || !text;
    cloud.title = text;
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
    const reset = window.planMarketplaceReportReset({...previous, locked:draft.locked}, previous.locked);
    if (reset.remainingReports.length || JSON.stringify(reset.remainingItems) !== JSON.stringify(draft.itemSales)) return false;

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
    window.fillAllSelects();
    window.onPerChange();
    window.tab(window.db.tab || 'dash');
  }
  function draftStore(action) {
    return new Promise((resolve,reject) => {
      const open = indexedDB.open('skos-local-recovery',1);
      open.onupgradeneeded = () => open.result.createObjectStore('drafts',{keyPath:'id'});
      open.onerror = () => { clearTimeout(timeout); reject(open.error); };
      const timeout = setTimeout(() => reject(new Error('Хранилище черновиков недоступно.')),3000);
      open.onsuccess = () => {
        const database = open.result;
        const transaction = database.transaction('drafts',action ? 'readwrite' : 'readonly');
        const store = transaction.objectStore('drafts');
        const result = action ? store.put(action) : store.getAll();
        transaction.oncomplete = () => { clearTimeout(timeout); database.close(); resolve(result.result); };
        transaction.onerror = transaction.onabort = () => {
          clearTimeout(timeout); database.close(); reject(transaction.error);
        };
      };
    });
  }
  async function archiveLocal(snapshot, key, active) {
    try {
      await draftStore({id:user.uid + ':' + key, date:new Date().toISOString(), snapshot});
      return true;
    } catch {
      if (session === active) protectLocal = true;
      return false;
    }
  }
  async function openOwnerLatest(latest, draft, active) {
    if (draft && latest) {
      const [draftKey, cloudKey] = await Promise.all([signature(draft), signature(latest.snapshot)]);
      if (active !== session) return;
      if (draftKey !== cloudKey && draftKey !== baselineSignature()) await archiveLocal(draft, draftKey, active);
      if (active !== session) return;
    }
    if (!window.__skosReadOnly && draft && await signature(capture()) !== await signature(draft)) {
      if (active === session) tell('Есть новая версия облака. Изменения открытой базы сохранены в этом браузере.');
      return;
    }
    if (active !== session) return;
    ownerLatest = latest;
    ownerCloudReady = true;
    window.__skosReadOnly = false;
    document.body.classList.remove('skos-viewer');
    document.getElementById('usd-rate').readOnly = false;
    if (latest) apply(latest.snapshot, !protectLocal);
    else if (draft) apply(draft, !protectLocal);
    if (!protectLocal && latest) window.flushLocalSave();
    cloud.disabled = false;
    startupActions.hidden = true;
    logout.hidden = false;
    versions.hidden = usage.hidden = false;
    versions.textContent = 'Версии и восстановление';
    if (gate.open) gate.close();
    setAppReady(true);
    showPublications(latest);
    tell(latest ? 'Облако · ' + format(latest.date) + ' · ' + countsText(latest.snapshot) +
      (protectLocal ? '. Локальная копия сохранена отдельно. Публикуйте изменения кнопкой «Облако».' : '') :
      'Сохранённых версий в облаке пока нет. Для первой публикации нажмите «Облако».');
    await rememberBaseline(active);
  }
  const setFolderName = window.setFolderName;
  window.setFolderName = (code,name) => {
    if (protectLocal) window.getFolderNames()[code] = name;
    else setFolderName(code,name);
  };
  const localSave = window.flushLocalSave;
  window.removeEventListener('beforeunload',localSave);
  window.flushLocalSave = () => { if (!protectLocal) localSave(); };
  window.addEventListener('beforeunload',window.flushLocalSave);
  let firestore;
  async function readCloud(operation) {
    let timeout;
    try {
      return await Promise.race([operation, new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Облако отвечает слишком долго.')), 12000);
      })]);
    } finally { clearTimeout(timeout); }
  }
  const newTimeline = () => ({rows:new Map(),latest:'',cursor:undefined,loading:false,failed:false,refreshHead:false});
  let timeline = newTimeline();

  function renderPublicationHistory() {
    const sorted = [...timeline.rows.values()].sort((a,b)=>b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    const entries = sorted.map(({id,date})=>{
      const line = document.createElement('li');
      const time = document.createElement('time');
      const label = document.createElement('span');
      time.dateTime = date;
      time.textContent = format(date);
      label.className = id===timeline.latest ? 'badge badge-green' : 'publication-archive';
      label.textContent = id===timeline.latest ? 'Текущая' : 'Архив';
      line.append(time,label);
      return line;
    });
    publicationList.replaceChildren(...entries);
    publicationStatus.textContent = timeline.loading ? 'Загружаем даты публикаций…' :
      timeline.failed ? 'Облако пока не прислало историю публикаций.' :
      !entries.length ? 'Публикаций пока нет.' : '';
    publicationStatus.hidden = !publicationStatus.textContent;
  }

  async function loadPublicationPage(fromNewest = false) {
    const loaded = timeline;
    if (publications.hidden || !firestore.publicationPage) return;
    if (loaded.loading) {
      if (fromNewest) loaded.refreshHead = true;
      return;
    }
    const cursor = fromNewest ? undefined : loaded.cursor;
    if (cursor===null) return;
    loaded.loading = true;
    loaded.failed = false;
    renderPublicationHistory();
    try {
      const page = await readCloud(firestore.publicationPage(cursor));
      if (loaded!==timeline) return;
      for (const row of page.rows) if (row.date) loaded.rows.set(row.id,row);
      if (!fromNewest || loaded.cursor===undefined) loaded.cursor = page.cursor;
    } catch {
      if (loaded===timeline) loaded.failed = true;
    } finally {
      if (loaded===timeline) {
        loaded.loading = false;
        renderPublicationHistory();
        if (loaded.refreshHead) {
          loaded.refreshHead = false;
          loadPublicationPage(true);
        }
      }
    }
  }

  function showPublications(latest) {
    const published = latest?.id && timeline.latest!==latest.id;
    if (latest?.id && latest.date) {
      timeline.latest = latest.id;
      timeline.rows.set(latest.id,{id:latest.id,date:latest.date});
    }
    publications.hidden = false;
    renderPublicationHistory();
    if (published) loadPublicationPage(true);
    else if (timeline.cursor===undefined) loadPublicationPage();
  }

  publicationScroll.addEventListener('scroll',()=>{
    const {scrollTop,clientHeight,scrollHeight} = publicationScroll;
    if (scrollTop>0 && scrollTop+clientHeight>=scrollHeight-40) loadPublicationPage();
  },{passive:true});

  async function request(path, body) {
    try {
      if (path === '/session') return await firestore.session();
      if (path === '/latest') return await readCloud(firestore.latest());
      if (path === '/history') return await readCloud(firestore.history());
      if (path === '/publish') return await firestore.publish(body.snapshot, body.expected);
      return await readCloud(firestore.version(decodeURIComponent(path.slice('/version/'.length))));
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
      showPublications(viewerLatest);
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
        if (timeline.failed && timeline.cursor===undefined) loadPublicationPage();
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

  window.syncCloud = async () => {
    if (role !== 'owner' || window.__skosReadOnly || !ownerCloudReady || publishing || updating) return;
    if (navigator.onLine === false) {
      window.showToastProgress('Нет сети. Изменения не опубликованы.', 3500);
      return;
    }
    publishing = true;
    cloud.disabled = true;
    cloudPresentation('saving');
    cloud.setAttribute('aria-busy','true');
    tell('Публикуем базу. Читатель пока видит предыдущую версию.');
    const previousVersion = ownerLatest;
    let published = false;
    let notice;
    try {
      window.flushLocalSave();
      const snapshot = window.skosClone(capture());
      const previous = previousVersion?.snapshot;
      if (previous) {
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
      const baseline = await signature(snapshot);
      const result = await request('/publish',{snapshot, expected:previousVersion?.id || null});
      saveBaseline(baseline);
      ownerLatest = {...result,snapshot};
      showPublications(ownerLatest);
      published = true;
      notice = 'База опубликована ' + format(result.date) + ' · ' + countsText(snapshot);
    } catch (error) {
      notice = error.status === 409 ? error.message :
        error.status === 413 ? 'База превышает размер одной публикации.' :
        error.status === 403 ? 'Облако отклонило публикацию. Проверьте вход владельца.' : 'Облако не подтвердило публикацию. Черновик сохранён в браузере.';
    } finally {
      publishing = false;
      cloudPresentation(published ? 'saved' : '');
      cloud.removeAttribute('aria-busy');
      cloud.disabled = role !== 'owner' || window.__skosReadOnly;
    }
    tell(notice);
    window.showToastProgress(notice, 3500);
    if (published) window.openSkosVersions(previousVersion);
  };

  async function refreshOwner(versionId = '', forced = false) {
    if (role !== 'owner' || publishing || updating || (versionId && versionId === ownerLatest?.id)) return;
    const active = session;
    updating = true;
    try {
      const latest = await fetchOwnerLatest();
      if (active !== session) return;
      if (ownerCloudReady && !forced && latest?.id === ownerLatest?.id) {
        if (timeline.failed && timeline.cursor===undefined) loadPublicationPage();
        return;
      }
      let draft;
      if (window.__skosReadOnly) {
        try {
          const saved = JSON.parse(localStorage.getItem(window._CFG.KEY));
          if (saved) draft = capture(saved, ownedFolders());
        } catch {}
      } else {
        draft = window.skosClone(capture());
        if (!forced && await signature(draft) !== baselineSignature()) {
          if (active === session) {
            showPublications(latest);
            tell('Есть новая версия облака и несохранённые в облаке изменения. Откройте «Справочники → Облако и настройки».');
          }
          return;
        }
      }
      if (active !== session) return;
      await openOwnerLatest(latest, draft, active);
    } catch {
      if (active !== session) return;
      if (ownerCloudReady) tell('Связь с облаком прервана. Показана последняя загруженная версия.');
      else showCloudWaiting('Вход владельца выполнен. Облачная база пока недоступна. Повторим загрузку автоматически.');
    } finally {
      if (active === session) updating = false;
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
  window.openSkosVersions = async (previousVersion) => {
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
        <label>Публикация<select class="select" aria-label="Версия"></select></label><p role="status"></p>
        <div class="row-actions"><button type="button" class="btn" data-inspect>Сравнить по записям</button>
        ${canManage ? '<button type="button" class="btn" data-download>Скачать копию</button>' : ''}
        <button type="button" class="btn btn-primary" data-open-version>${canManage?'Открыть для редактирования':'Открыть для просмотра'}</button>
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
      const local = [];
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
      dialog.onclose = () => dialog.remove();
      const act = async action => {
        acting = true;
        updateActions();
        const title = select.value;
        try {
          const existing = known.get(title) || local.find(row=>row.id === title);
          const version = existing?.snapshot ? existing : await request('/version/' + encodeURIComponent(title));
          const {snapshot} = version;
          if (active !== session || !dialog.open) return;
          if (action === 'inspect') {
            versionStatus.textContent = 'Выбранная версия · ' + countsText(snapshot) + ' / Открытая база · ' + countsText(capture());
          } else if (action === 'download') {
            window.skosDownload(new Blob([JSON.stringify(snapshot)],{type:'application/json;charset=utf-8'}), 'SKOS-' + title.replace(':','-') + '.json');
          } else if (!canManage) {
            const latest = await request('/latest');
            if (active !== session || !dialog.open) return;
            if (latest && latest.id!==viewerLatest?.id) viewerLatest = {...latest,counts:''};
            viewerRevision++;
            showViewerVersion(version,version.id!==latest?.id);
            dialog.close();
          } else {
            const current = window.skosClone(capture());
            const key = await signature(current);
            if (active !== session || !dialog.open) return;
            if (!await archiveLocal(current,key,active)) {
              versionStatus.textContent = 'Браузер не сохранил копию открытой базы. Скачайте её через «Бэкап» и освободите место.';
              return;
            }
            if (active !== session || !dialog.open) return;
            apply(snapshot, !protectLocal);
            window.flushLocalSave();
            tell('Открыта выбранная версия · ' + countsText(snapshot) + '. Для публикации нажмите «Облако».');
            dialog.close();
          }
        } catch { versionStatus.textContent = 'Не удалось открыть выбранную версию.'; }
        finally { acting = false; updateActions(); }
      };
      inspect.onclick = () => act('inspect');
      if (download) download.onclick = () => act('download');
      open.onclick = () => act('open');
      updateActions();
      if (!select.options.length) versionStatus.textContent = 'Загружаем историю облака…';
      document.body.append(dialog);
      dialog.showModal();
      const [cloudVersions,localDrafts,latest] = await Promise.allSettled([
        request('/history'), canManage ? draftStore() : Promise.resolve([]), canManage ? Promise.resolve(null) : request('/latest')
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
      if (localDrafts.status === 'fulfilled') local.push(...localDrafts.value.filter(row => row.id.startsWith(user.uid + ':')));
      if (canManage && protectLocal) {
        try {
          const raw = JSON.parse(localStorage.getItem(window._CFG.KEY));
          if (raw) local.unshift({id:'protected', date:new Date().toISOString(), snapshot:capture(raw,ownedFolders())});
        } catch {}
      }
      for (const row of local) select.add(new Option('Черновик этого браузера · ' + format(row.date),row.id));
      updateActions();
      if (versionStatus.textContent === 'Загружаем историю облака…') versionStatus.textContent = '';
      if (cloudVersions.status === 'rejected') versionStatus.textContent = 'Не удалось загрузить полный архив облака.';
      else if (!select.options.length) versionStatus.textContent = 'Сохранённых версий пока нет.';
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
    const {raw,packed,chunks,maxBytes,maxPackedBytes} = size.value;
    const number = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
    const bytes = value => value >= 1024**2 ? number.format(value/(1024**2))+' МиБ' :
      number.format(value/1024)+' КиБ';
    const count = history.status==='fulfilled' ? history.value.length : null;
    const similarCopies = Math.floor(1024**3 / (packed+1024*(chunks+1)));
    const remaining = count===null ? null : Math.max(0,similarCopies-count);
    status.textContent = raw>maxBytes || packed>maxPackedBytes ? 'Черновик превышает лимит одной публикации.' :
      'Черновик укладывается в лимит одной публикации.';
    dialog.querySelector('[data-cloud-usage]').innerHTML = `
      <dl class="cloud-usage-values"><div><dt>Черновик без сжатия</dt><dd>${bytes(raw)} из ${bytes(maxBytes)}</dd></div>
      <div><dt>Размер после сжатия</dt><dd>${bytes(packed)} из ${bytes(maxPackedBytes)}</dd></div>
      <div><dt>Сохранённых публикаций</dt><dd>${count===null?'Недоступно':number.format(count)}</dd></div></dl>
      <p>При таком размере в 1 ГиБ ориентировочно помещается ${number.format(similarCopies)} полных версий SKOS.</p>
      ${remaining!==null ? `<p>Если все версии примерно такого же размера, хватит ещё на ${number.format(remaining)} публикаций.
        При одном сохранении в день это примерно ${number.format(remaining)} дней.</p>` : ''}
      <p class="section-hint">Фактическое место зависит от размеров старых версий, индексов и других данных проекта Firebase.</p>`;
  };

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
    firestore = window.makeSkosFirestore(databaseSdk, databaseSdk.getFirestore(app), config, () => user?.uid);
    await auth.authStateReady();
    const persistenceModes = [authSdk.browserLocalPersistence,authSdk.browserSessionPersistence,authSdk.inMemoryPersistence];
    for (const mode of persistenceModes.filter(Boolean)) {
      try {
        await authSdk.setPersistence(auth,mode);
        break;
      } catch {}
    }
    form.onsubmit = async event => {
      event.preventDefault();
      login.disabled = true;
      try { await authSdk.signInWithEmailAndPassword(auth,form.elements.email.value.trim(),form.elements.password.value); }
      catch { tell('Проверьте логин и пароль или обратитесь к владельцу SKOS.'); }
      finally { form.elements.password.value = ''; login.disabled = false; }
    };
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
      ownerLatest = null;
      viewerLatest = viewerArchive = undefined;
      archiveBar.hidden = viewerMode.hidden = publications.hidden = true;
      timeline = newTimeline();
      publicationList.replaceChildren();
      document.getElementById('skos-versions-dialog')?.close();
      document.getElementById('skos-usage-dialog')?.close();
      protectLocal = false;
      updating = false;
      savedSignature = '';
      ownerCloudReady = false;
      window.getFolderNames = ownedFolders;
      user = account;
      currentVersion = '';
      startupActions.hidden = true;
      status.hidden = true;
      versions.hidden = usage.hidden = true;
      cloudPresentation();
      window.__skosReadOnly = true;
      cloud.disabled = true;
      setAppReady(false);
      login.disabled = false;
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
          if (role === 'viewer') {
            window.applyGuestRestrictions();
            viewerMode.hidden = versions.hidden = false;
            versions.textContent = 'История публикаций';
          }
          const pull = role === 'owner' ? refreshOwner : refresh;
          await pull();
          if (active === session) {
            timer = setInterval(() => pull(),60000);
            stopWatching = firestore.watchLatest?.(id => {
              if (active === session && id && id !== (role === 'owner' ? ownerLatest?.id : currentVersion)) pull(id);
            });
          }
        }
        if (active === session) logout.hidden = false;
      } catch {
        if (active !== session) return;
        tell('Этому аккаунту не выдан доступ к SKOS или сервер недоступен.');
        showLogin();
      }
    });
    document.addEventListener('visibilitychange',() => { if (!document.hidden) (role === 'owner' ? refreshOwner() : refresh()); });
  }
  setup().catch(() => { tell('Не удалось подключиться к Firebase.'); showLogin(); });
})();
