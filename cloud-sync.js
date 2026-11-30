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
  const status = document.createElement('p');
  status.id = 'skos-cloud-status';
  status.setAttribute('role','status');
  status.hidden = true;
  cloud.closest('.topbar').after(status);
  const logout = document.createElement('button');
  const ownedFolders = window.getFolderNames;
  logout.className = 'btn';
  logout.type = 'button';
  logout.hidden = true;
  cloud.before(logout);
  logout.textContent = 'Выйти';
  cloud.disabled = true;

  let ownerLatest, ownerCloudReady, protectLocal = false;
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
    if (document.getElementById('nav-unit')?.classList.contains('active')) window.renderUnitTab();
    else window.tab(window.db.tab || 'dash');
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
    document.getElementById('ro-css')?.remove();
    if (latest) apply(latest.snapshot, !protectLocal);
    else if (draft) apply(draft, !protectLocal);
    if (!protectLocal && latest) window.flushLocalSave();
    cloud.disabled = false;
    startupActions.hidden = true;
    logout.hidden = false;
    if (gate.open) gate.close();
    setAppReady(true);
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

  async function refresh(versionId = '') {
    if (role !== 'viewer') return;
    if (updating) {
      if (versionId && versionId !== currentVersion) pendingVersion = versionId;
      return;
    }
    const active = session;
    updating = true;
    try {
      const latest = await request('/latest');
      if (active !== session) return;
      if (!latest) { showCloudWaiting('Вход выполнен. Владелец ещё не опубликовал базу.'); return; }
      if (latest.id !== currentVersion) {
        const version = await request('/version/' + encodeURIComponent(latest.title));
        if (active !== session) return;
        apply(version.snapshot, false);
        currentVersion = latest.id;
      }
      tell('Облако · ' + format(latest.date) + ' · ' + countsText(capture()));
      if (gate.open) gate.close();
      startupActions.hidden = true;
      setAppReady(true);
    } catch (error) {
      if (active !== session) return;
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
    const label = cloud.textContent;
    cloud.textContent = 'Облако · отправка…';
    cloud.setAttribute('aria-busy','true');
    tell('Публикуем базу. Читатель пока видит предыдущую версию.');
    let notice;
    try {
      window.flushLocalSave();
      const snapshot = window.skosClone(capture());
      const previous = ownerLatest?.snapshot;
      if (previous && ((!snapshot.data.dds.length && previous.data.dds.length) ||
          (!snapshot.data.reports.length && previous.data.reports.length) || (!hasRecords(snapshot) && hasRecords(previous)))) {
        throw Object.assign(new Error('Журналы ДДС или отчётов МП опустели. Откройте «Справочники → Облако и настройки», чтобы проверить версии.'), {status:409});
      }
      const baseline = await signature(snapshot);
      const result = await request('/publish',{snapshot, expected:ownerLatest?.id || null});
      saveBaseline(baseline);
      ownerLatest = {...result,snapshot};
      notice = 'База опубликована ' + format(result.date) + ' · ' + countsText(snapshot);
    } catch (error) {
      notice = error.status === 409 ? error.message :
        error.status === 413 ? 'База превышает размер одной публикации.' :
        error.status === 403 ? 'Облако отклонило публикацию. Проверьте вход владельца.' : 'Облако не подтвердило публикацию. Черновик сохранён в браузере.';
    } finally {
      publishing = false;
      cloud.textContent = label;
      cloud.removeAttribute('aria-busy');
      cloud.disabled = role !== 'owner' || window.__skosReadOnly;
    }
    tell(notice);
    window.showToastProgress(notice, 3500);
  };

  async function refreshOwner(versionId = '', forced = false) {
    if (role !== 'owner' || publishing || updating || (versionId && versionId === ownerLatest?.id)) return;
    const active = session;
    updating = true;
    try {
      const latest = await fetchOwnerLatest();
      if (active !== session || (ownerCloudReady && !forced && latest?.id === ownerLatest?.id)) return;
      let draft;
      if (window.__skosReadOnly) {
        try {
          const saved = JSON.parse(localStorage.getItem(window._CFG.KEY));
          if (saved) draft = capture(saved, ownedFolders());
        } catch {}
      } else {
        draft = window.skosClone(capture());
        if (!forced && await signature(draft) !== baselineSignature()) {
          if (active === session) tell('Есть новая версия облака и несохранённые в облаке изменения. Откройте «Справочники → Облако и настройки».');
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
  window.openSkosVersions = async () => {
    if (role !== 'owner' || publishing || updating) return;
    const active = session;
    try {
      const [cloudVersions,localDrafts] = await Promise.allSettled([request('/history'), draftStore()]);
      const versions = cloudVersions.status === 'fulfilled' ? cloudVersions.value : [];
      const cached = localDrafts.status === 'fulfilled' ? localDrafts.value : [];
      if (active !== session) return;
      const local = cached.filter(row => row.id.startsWith(user.uid + ':'));
      if (protectLocal) {
        try {
          const raw = JSON.parse(localStorage.getItem(window._CFG.KEY));
          if (raw) local.unshift({id:'protected', date:new Date().toISOString(), snapshot:capture(raw,ownedFolders())});
        } catch {}
      }
      if (active !== session) return;
      if (!versions.length && !local.length) {
        tell(cloudVersions.status === 'rejected' ? 'Не удалось получить историю облака.' : 'Сохранённых версий пока нет.');
        return;
      }
      const dialog = document.createElement('dialog');
      dialog.className = 'card report-column-dialog';
      dialog.innerHTML = '<h2>Версии базы SKOS</h2><select class="select" aria-label="Версия"></select><p role="status"></p><div class="row-actions"><button type="button" class="btn">Сравнить по записям</button><button type="button" class="btn">Скачать копию</button><button type="button" class="btn btn-primary">Открыть для редактирования</button><button type="button" class="btn">Закрыть</button></div>';
      const select = dialog.querySelector('select');
      for (const title of versions) {
        const date = title.slice(7,24).replace(/^(....)(..)(..)(..)(..)(..)(...)$/, '$1-$2-$3T$4:$5:$6.$7Z');
        select.add(new Option(format(date) + (title===ownerLatest?.id ? ' · опубликована' : ''),title));
      }
      for (const row of local) select.add(new Option('Черновик этого браузера · ' + format(row.date),row.id));
      const [inspect, download, restore, close] = dialog.querySelectorAll('button');
      const versionStatus = dialog.querySelector('[role=status]');
      close.onclick = () => dialog.close();
      dialog.onclose = () => dialog.remove();
      const act = async action => {
        inspect.disabled = download.disabled = restore.disabled = select.disabled = true;
        const title = select.value;
        try {
          const {snapshot} = local.find(row=>row.id === title) || await request('/version/' + encodeURIComponent(title));
          if (active !== session || !dialog.open) return;
          if (action === 'inspect') {
            versionStatus.textContent = 'Выбранная версия · ' + countsText(snapshot) + ' / Открытая база · ' + countsText(capture());
          } else if (action === 'download') {
            window.skosDownload(new Blob([JSON.stringify(snapshot)],{type:'application/json;charset=utf-8'}), 'SKOS-' + title.replace(':','-') + '.json');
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
        finally { inspect.disabled = download.disabled = restore.disabled = select.disabled = false; }
      };
      inspect.onclick = () => act('inspect');
      download.onclick = () => act('download');
      restore.onclick = () => act('restore');
      document.body.append(dialog);
      dialog.showModal();
    } catch { tell('Не удалось получить историю облака.'); }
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
      protectLocal = false;
      updating = false;
      savedSignature = '';
      ownerCloudReady = false;
      window.getFolderNames = ownedFolders;
      user = account;
      currentVersion = '';
      startupActions.hidden = true;
      status.hidden = true;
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
          if (role === 'viewer') window.applyGuestRestrictions();
          const pull = role === 'owner' ? refreshOwner : refresh;
          await pull();
          if (active === session) {
            timer = setInterval(() => pull(),15000);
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
