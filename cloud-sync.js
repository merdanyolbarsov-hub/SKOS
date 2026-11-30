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
  const history = document.createElement('button');
  const ownedFolders = window.getFolderNames;
  const working = document.createElement('button');
  const returnToLatest = document.createElement('button');
  for (const button of [logout, history, returnToLatest, working]) {
    button.className = 'btn';
    button.type = 'button';
    button.hidden = true;
    cloud.before(button);
  }
  logout.textContent = 'Выйти';
  history.textContent = 'Версии облака';
  working.textContent = 'Локальный черновик';
  cloud.disabled = true;

  let ownerWork, ownerLatest, ownerCloudReady;
  let user, role, timer, stopWatching, currentVersion, archivedVersion, session = 0, updating = false, publishing = false;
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
    try { return localStorage.getItem(signatureKey) || savedSignature; } catch { return savedSignature; }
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
    const {erp, ...data} = payload.data;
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
    window.getFolderNames = () => payload.folderNames || {};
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
  function ownerMode(editable) {
    if (editable) {
      window.__skosReadOnly = false;
      document.getElementById('ro-css')?.remove();
    } else window.applyGuestRestrictions();
    cloud.disabled = !editable || !ownerCloudReady || publishing;
    working.hidden = editable || !ownerWork;
  }
  function showOwnerLatest() {
    archivedVersion = '';
    returnToLatest.textContent = 'Обновить из облака';
    returnToLatest.hidden = false;
    if (ownerWork) {
      ownerMode(false);
      apply(ownerLatest.snapshot,false);
      tell('Облако · ' + format(ownerLatest.date) + ' · ' + countsText(ownerLatest.snapshot) + '. Локальный черновик доступен отдельно.');
    } else if (ownerLatest) {
      ownerMode(true);
      apply(ownerLatest.snapshot,true);
      window.flushLocalSave();
      tell('Облако · ' + format(ownerLatest.date) + ' · ' + countsText(ownerLatest.snapshot));
    }
  }
  function openOwnerDraft() {
    if (role !== 'owner' || !ownerWork || publishing) return;
    const draft = ownerWork;
    ownerWork = null;
    archivedVersion = '';
    ownerMode(true);
    apply(draft,true);
    window.flushLocalSave();
    returnToLatest.textContent = 'Открыть последнюю облачную версию';
    returnToLatest.hidden = false;
    tell('Локальный черновик · ' + countsText(draft) + '. Для публикации нажмите «Облако».');
  }
  working.onclick = openOwnerDraft;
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
      if (path === '/publish') return await firestore.publish(body);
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
  retryCloud.onclick = () => role === 'owner' ? returnToLatest.click() : refresh();
  exitStartup.onclick = () => logout.click();

  async function refresh(versionId = '') {
    if (role !== 'viewer' || archivedVersion) return;
    if (updating) {
      if (versionId && versionId !== currentVersion) pendingVersion = versionId;
      return;
    }
    const active = session;
    updating = true;
    try {
      const latest = await request('/latest');
      if (active !== session || archivedVersion) return;
      if (!latest) { showCloudWaiting('Вход выполнен. Владелец ещё не опубликовал базу.'); return; }
      if (latest.id !== currentVersion) {
        const version = await request('/version/' + encodeURIComponent(latest.title));
        if (active !== session || archivedVersion) return;
        apply(version.snapshot, false);
        currentVersion = latest.id;
      }
      tell('Облако · ' + format(latest.date) + ' · ' + countsText(capture()));
      if (gate.open) gate.close();
      startupActions.hidden = true;
      setAppReady(true);
      returnToLatest.textContent = 'Обновить из облака';
      returnToLatest.hidden = false;
      returnToLatest.disabled = false;
    } catch (error) {
      if (active !== session || archivedVersion) return;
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
      updating = false;
      returnToLatest.disabled = false;
      const queued = pendingVersion;
      pendingVersion = '';
      if (queued && queued !== currentVersion) refresh(queued);
    }
  }

  window.syncCloud = async () => {
    if (role !== 'owner' || window.__skosReadOnly || !ownerCloudReady || publishing || returnToLatest.disabled) return;
    if (navigator.onLine === false) {
      window.showToastProgress('Нет сети. Черновик остался на этом устройстве.', 3500);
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
      if (!hasRecords(snapshot)) {
        const latest = await fetchOwnerLatest();
        if (latest && hasRecords(latest.snapshot)) {
          throw Object.assign(new Error('Локальная база пустая.'), {status:409});
        }
      }
      const baseline = await signature(snapshot);
      const result = await request('/publish',snapshot);
      saveBaseline(baseline);
      ownerLatest = {...result,snapshot};
      returnToLatest.textContent = 'Обновить из облака';
      returnToLatest.hidden = false;
      notice = 'База опубликована ' + format(result.date) + ' · ' + countsText(snapshot);
    } catch (error) {
      notice = error.status === 409 ? 'Локальная база пустая. Загруженная версия остаётся в облаке. Нажмите «Обновить из облака».' :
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

  returnToLatest.onclick = async () => {
    if (role === 'owner') {
      if (publishing || returnToLatest.disabled) return;
      const active = session;
      returnToLatest.disabled = true;
      cloud.disabled = true;
      try {
        const latest = await fetchOwnerLatest();
        if (active !== session) return;
        ownerCloudReady = true;
        if (!latest) {
          if (!startup.hidden) {
            ownerMode(true);
            if (gate.open) gate.close();
            startupActions.hidden = true;
            logout.hidden = false;
            setAppReady(true);
            await rememberBaseline(active);
            if (active !== session) return;
          }
          if (!window.__skosReadOnly) cloud.disabled = false;
          tell('Сохранённых версий в облаке пока нет.');
          return;
        }
        if (!window.__skosReadOnly) {
          window.flushLocalSave();
          const draft = window.skosClone(capture());
          const hash = await signature(draft);
          if (active !== session) return;
          const cloudHash = await signature(latest.snapshot);
          if (active !== session) return;
          ownerWork = hash === baselineSignature() || hash === cloudHash ? null : draft;
        }
        ownerLatest = latest;
        showOwnerLatest();
        if (!ownerWork) await rememberBaseline(active);
        if (active !== session) return;
        if (gate.open) gate.close();
        startupActions.hidden = true;
        logout.hidden = false;
        setAppReady(true);
      } catch {
        if (active === session) tell('Не удалось загрузить последнюю версию. Открытые данные сохранены.');
      } finally {
        if (active === session) {
          returnToLatest.disabled = false;
          cloud.disabled = window.__skosReadOnly || !ownerCloudReady;
        }
      }
      return;
    }
    archivedVersion = '';
    returnToLatest.disabled = true;
    refresh();
  };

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

  history.onclick = async () => {
    const active = session;
    const viewer = role === 'viewer';
    if (publishing) return;
    history.disabled = true;
    try {
      const versions = await request('/history');
      if (active !== session) return;
      if (!versions.length) { tell('Сохранённых версий пока нет.'); return; }
      const dialog = document.createElement('dialog');
      dialog.style.cssText = gate.style.cssText;
      dialog.innerHTML = '<h2>Версии облака</h2><select class="select" aria-label="Версия"></select><p role="status"></p><button type="button" class="btn btn-primary">Открыть для просмотра</button> <button type="button" class="btn" data-download>Скачать JSON</button> <button type="button" class="btn">Закрыть</button>';
      const select = dialog.querySelector('select');
      for (const title of versions) {
        const date = title.slice(7,24).replace(/^(....)(..)(..)(..)(..)(..)(...)$/, '$1-$2-$3T$4:$5:$6.$7Z');
        select.add(new Option(format(date) + (title===(ownerLatest?.id || currentVersion)?' · текущая':''),title));
      }
      const [open, download, close] = dialog.querySelectorAll('button');
      download.hidden = viewer;
      close.onclick = () => dialog.close();
      dialog.onclose = () => dialog.remove();
      const viewVersion = async shouldDownload => {
        open.disabled = download.disabled = true;
        const title = select.value;
        const previousArchive = archivedVersion;
        if (!shouldDownload && viewer) archivedVersion = title;
        try {
          const {snapshot, date} = await request('/version/' + encodeURIComponent(title));
          if (active !== session) return;
          if (!shouldDownload) {
            if (!viewer && !window.__skosReadOnly) {
              window.flushLocalSave();
              const draft = window.skosClone(capture());
              const hash = await signature(draft);
              if (active !== session) return;
              ownerWork = ownerLatest && hash === baselineSignature() ? null : draft;
            }
            archivedVersion = title;
            if (!viewer) ownerMode(false);
            apply(snapshot, false);
            if (viewer) currentVersion = title;
            tell('Архив облака · ' + format(date) + ' · ' + countsText(snapshot));
            returnToLatest.textContent = 'Архив ' + format(date) + ' · к последней версии';
            returnToLatest.hidden = false;
            dialog.close();
            return;
          }
          window.skosDownload(new Blob([JSON.stringify(snapshot)],{type:'application/json;charset=utf-8'}), title + '.json');
        } catch {
          if (active !== session) return;
          if (viewer) archivedVersion = previousArchive;
          dialog.querySelector('[role=status]').textContent = 'Не удалось открыть версию.';
        } finally { open.disabled = download.disabled = false; }
      };
      open.onclick = () => viewVersion(false);
      download.onclick = () => viewVersion(true);
      document.body.append(dialog);
      dialog.showModal();
    } catch { tell('Не удалось получить историю облака.'); }
    finally { history.disabled = false; }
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
      ownerLatest = ownerWork = null;
      savedSignature = '';
      ownerCloudReady = false;
      working.hidden = true;
      window.getFolderNames = ownedFolders;
      user = account;
      currentVersion = '';
      archivedVersion = '';
      returnToLatest.hidden = true;
      returnToLatest.disabled = false;
      startupActions.hidden = true;
      status.hidden = true;
      window.__skosReadOnly = true;
      cloud.disabled = true;
      history.hidden = true;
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
        if (result.role === 'owner') {
          let local;
          try { local = JSON.parse(localStorage.getItem(window._CFG.KEY)); } catch {}
          const draft = local && capture(local,ownedFolders());
          try {
            const latest = await fetchOwnerLatest();
            if (active !== session) return;
            ownerCloudReady = true;
            if (latest) {
              ownerLatest = latest;
              if (draft) {
                const [localSignature, cloudSignature] = await Promise.all([signature(draft),signature(latest.snapshot)]);
                if (localSignature !== cloudSignature && localSignature !== baselineSignature()) ownerWork = draft;
              }
              if (active !== session) return;
            }
          } catch {
            if (active !== session) return;
            ownerLatest = null;
            ownerCloudReady = false;
          }
          role = 'owner';
          history.hidden = false;
          if (!ownerCloudReady && !draft) {
            showCloudWaiting('Вход владельца выполнен. Не удалось прочитать облачную базу. Попробуйте обновить.');
            return;
          }
          if (ownerLatest) {
            if (ownerWork && (hasRecords(ownerWork) || !hasRecords(ownerLatest.snapshot))) openOwnerDraft();
            else {
              showOwnerLatest();
              if (!ownerWork) await rememberBaseline(active);
              if (active !== session) return;
            }
          } else {
            ownerMode(true);
            if (draft) apply(draft,true);
            else await rememberBaseline(active);
            if (active !== session) return;
            returnToLatest.textContent = 'Обновить из облака';
            returnToLatest.hidden = false;
            tell(ownerCloudReady ? 'Сохранённых версий в облаке пока нет.' :
              'Открыта локальная база. Нажмите «Обновить из облака», чтобы повторить проверку.');
          }
          window.tab('dash');
          history.hidden = false;
          if (gate.open) gate.close();
          setAppReady(true);
        } else if (result.role === 'viewer') {
          role = 'viewer';
          window.applyGuestRestrictions();
          history.hidden = false;
          await refresh();
          if (active === session) {
            timer = setInterval(refresh,10000);
            stopWatching = firestore.watchLatest?.(id => {
              if (active === session && id !== currentVersion) refresh(id);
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
    document.addEventListener('visibilitychange',() => { if (!document.hidden) refresh(); });
  }
  setup().catch(() => { tell('Не удалось подключиться к Firebase.'); showLogin(); });
})();
