"""Browser regression against local SKOS and a synthetic Firestore adapter.
Run: python tools/review-smoke.py (requires Playwright and its Chromium).
Set SKOS_CHROMIUM to a dedicated compatible executable if needed.
All upstream requests are intercepted or blocked; no marketplace or live Firebase calls.
"""
from playwright.sync_api import sync_playwright, expect
from pathlib import Path
import http.server, os, threading
repo=Path(__file__).resolve().parents[1]
class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs): super().__init__(*args,directory=str(repo),**kwargs)
    def log_message(self,*a): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('SKOS_CHROMIUM'),headless=True)
    context=browser.new_context()
    context.add_init_script("localStorage.setItem('skos_marketplace_auto_sync','off')")
    page=context.new_page()
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    origin=f'http://127.0.0.1:{server.server_port}'
    def route(r):
        url=r.request.url
        if url.startswith('https://www.gstatic.com/firebasejs/') and url.endswith('firebase-auth.js'):
            return r.fulfill(content_type='application/javascript',body="""export const getAuth=()=>({authStateReady:()=>Promise.resolve()}); export const setPersistence=()=>Promise.resolve(); export const onAuthStateChanged=(a,cb)=>cb({uid:window.skosCloudConfig.ownerUid,email:'owner@mock.test'});""")
        if url.startswith('https://www.gstatic.com/firebasejs/') and url.endswith('firebase-app.js'):
            return r.fulfill(content_type='application/javascript',body='export const initializeApp=()=>({});')
        if url.startswith('https://www.gstatic.com/firebasejs/') and url.endswith('firebase-firestore.js'):
            return r.fulfill(content_type='application/javascript',body="""export const getFirestore=()=>({}); export const collection=()=>({}); export const doc=()=>({});""")
        if url.startswith(origin+'/cloud-config.js'):
            return r.fulfill(content_type='application/javascript',body="window.skosCloudConfig={ownerUid:'test-owner',viewerUid:'test-viewer',firebase:{apiKey:'test-only'}};")
        if url.startswith(origin+'/cloud-firestore.js'):
            return r.fulfill(content_type='application/javascript',body=(repo/'cloud-firestore.js').read_text()+"""
window.makeSkosFirestore=()=>{
  const snapshot = window.skosClone({schema:1,data:window.db,folderNames:{}});
  delete snapshot.data.tab;
  delete snapshot.data.cloud;
  snapshot.data.erp.marketplaceConnections = ['o7','o2','o5','o1'].flatMap(org=>['WB','OZON','YM'].map((market,i)=>({
    org,market,name:org+' '+market,store:market==='YM'?'700'+org.slice(1):'',
    client:market==='OZON'?'800'+org.slice(1):'',business:market==='YM'?'900'+org.slice(1):''
  })));
  const versions = [{id:'SKOS_V_20261218170000000_aaaaaaaa',title:'SKOS_V_20261218170000000_aaaaaaaa',date:'2026-12-18T17:00:00.000Z',snapshot}];
  const points = new Map();
  window.probe={publish:0,version:()=>versions.at(-1),points};
  const latest = async ()=>versions.at(-1);
  return {session:async()=>({role:'owner'}),latest,watchLatest:()=>()=>{},
    checkpoint:async(kind,period,title)=>{
      const key=kind+'_'+period;
      if (!points.has(key)) points.set(key,{id:key,kind,period,title,date:new Date().toISOString()});
      return points.get(key);
    },points:async()=>Array.from(points.values()),history:async()=>versions.map(v=>v.title),
    version:async title=>versions.find(v=>v.title===title),
    publish:async(value,expected)=>{
      if ((await latest()).id!==expected) throw Object.assign(new Error('Conflict'),{status:409});
      window.probe.publish++;
      const date=new Date().toISOString();
      const id='SKOS_V_'+date.replace(/\\D/g,'')+'_bbbbbbbb';
      const next={id,title:id,date,snapshot:value};
      versions.push(next);
      return next;
    }};
};
""")
        if url.startswith(origin+'/dot-report-store.js'):
            return r.fulfill(content_type='application/javascript',body=(repo/'dot-report-store.js').read_text()+"""
window.makeSkosDotReportStore=()=>({exportStructured:async()=>({status:'exported',rows:[],omittedFreeText:0})});
""")
        if url.startswith(origin+'/'): return r.continue_()
        return r.abort()
    context.route('**/*',route)
    page.goto(origin+'/',wait_until='domcontentloaded')
    panel=page.get_by_role('region',name='Облачное сохранение')
    panel.wait_for(state='visible',timeout=20000)
    assert 'Подключено' in panel.inner_text()

    page.wait_for_function('window.probe.points.size === 3')
    # Exact December 1 date plus legal entity and marketplace filters on the preserved dashboard.
    page.evaluate("() => {\n      const original=window.marketplaceOrderReconciliation;\n      window.marketplaceOrderReconciliation=scope=>{\n        if (!scope.partitions?.length || !scope.partitions.every(p=>/^\\d{4}-\\d{2}-\\d{2}$/.test(p.key))) return original(scope);\n        if (scope.market!=='WB' || !String(scope.org).includes('Скос') && scope.org!=='o7') return {partitions:{}};\n        return {partitions:{'2026-12-01':{totals:{orders:{value:42,partial:false}}}}};\n      };\n    }")
    page.locator('#f-mp').select_option('WB')
    org_select=page.locator('#f-org')
    matching=org_select.locator('option').filter(has_text='Скос')
    assert matching.count() >= 1
    org_select.select_option(matching.first.get_attribute('value'))
    page.locator('#summary-period-button').click()
    period=page.locator('#summary-period-dialog')
    period.locator('input[name=from]').fill('2026-12-01')
    period.locator('input[name=through]').fill('2026-12-01')
    period.get_by_role('button',name='Показать',exact=True).click()
    daily=page.locator('#summary-daily-orders')
    daily.locator('summary').click()
    expect(daily.locator('tbody tr')).to_have_count(1)
    assert '01.12.2026' in daily.locator('tbody tr').inner_text()
    assert '42' in daily.locator('tbody tr').inner_text()
    page.locator('#f-mp').select_option('YM')
    expect(daily.locator('tbody tr')).to_have_count(1)
    expect(daily.locator('tbody tr')).not_to_contain_text('42')
    assert 'Нет сохранённых дневных данных' in daily.get_by_role('status').inner_text()
    assert page.get_by_role('heading',name='Сегодня',exact=True).is_visible()
    page.get_by_role('button',name='Примерный налог',exact=False).click()
    tax=page.get_by_role('dialog',name='Примерный налог')
    tax.wait_for()
    assert 'Налог' in tax.inner_text() or 'налог' in tax.inner_text()
    tax.get_by_role('button',name='Закрыть',exact=True).click()
    page.locator('#organization-archive-open').click()
    arch=page.get_by_role('dialog',name='Архив организаций')
    arch.wait_for()
    assert 'ИП Каримов Артем' in arch.inner_text() and 'ИП Джуманиязова Мавлюда' not in arch.inner_text()
    arch.get_by_role('button',name='Закрыть',exact=True).click()
    page.get_by_role('button',name='API настройки',exact=True).click()
    page.get_by_text('Кабинеты для сбора с 01.12.2026',exact=True).click()
    scope = page.locator('[data-collection-scope-cabinets]')
    assert scope.locator('li').count()==9
    assert 'Определены автоматически: 9 кабинетов' in scope.inner_text()
    assert 'Каримов' not in scope.inner_text()
    assert scope.locator('input').count()==0
    page.get_by_role('dialog').get_by_role('button',name='Закрыть',exact=True).click()
    # Synthetic extra cabinet for an approved organization must block the whole collection.
    page.evaluate("window.db.erp.marketplaceConnections.push({org:'o7',market:'YM',store:'duplicate-shop',business:'another'})")
    page.get_by_role('button',name='API настройки',exact=True).click()
    page.get_by_text('Кабинеты для сбора с 01.12.2026',exact=True).click()
    assert 'Сбор не запущен' in scope.inner_text()
    page.get_by_role('button',name='Синхронизировать 9 кабинетов',exact=True).click()
    assert 'Сбор не запущен' in page.get_by_role('dialog').inner_text()
    page.get_by_role('dialog').get_by_role('button',name='Закрыть',exact=True).click()
    page.evaluate("window.db.erp.marketplaceConnections.pop()")
    with page.expect_download() as downloaded:
        panel.get_by_role('button',name='Скачать Excel',exact=True).click()
    import zipfile
    with zipfile.ZipFile(downloaded.value.path()) as z:
        sheets=[part for part in z.namelist() if part.startswith('xl/worksheets/sheet') and part.endswith('.xml')]
        assert len(sheets)==23, sheets
    assert page.evaluate('window.probe.publish')==0
    assert not errors, errors
    assert page.get_by_role('button',name='Сохранить сейчас').is_enabled()
    page.get_by_role('button',name='Создать резервную копию').click()
    page.wait_for_function('window.probe.points.size === 4')
    page.get_by_role('button',name='История сохранений').click()
    dialog=page.get_by_role('dialog',name='Версии базы SKOS')
    dialog.wait_for()
    dialog.get_by_role('button',name='Состав и размер').click()
    dialog.get_by_role('status').get_by_text('байт JSON',exact=False).wait_for()
    dialog.get_by_role('button',name='Закрыть').click()
    # User cancellation never applies a restore or publishes anything.
    dialogs=[]
    def dismiss(d): dialogs.append(d.message); d.dismiss()
    page.on('dialog',dismiss)
    page.get_by_role('button',name='Восстановить данные').click()
    dialog.wait_for()
    dialog.get_by_role('button',name='Восстановить в браузере').click()
    assert len(dialogs)==1 and 'Перед открытием' in dialogs[0]
    assert page.evaluate('window.probe.publish')==0
    dialog.get_by_role('button',name='Закрыть').click()
    page.remove_listener('dialog',dismiss)
    with page.expect_download() as downloaded:
        page.get_by_role('button',name='Скачать полную резервную копию').click()
    import json
    backup = json.loads(downloaded.value.path().read_text())
    assert backup['schema']==1 and backup['portableBackup']['dot']['status']=='exported'
    page.on('dialog',lambda d:d.accept())
    auto=page.get_by_role('checkbox',name='Автосохранение в Firebase после изменений')
    auto.check()
    # Change a harmless synthetic setting from another tab: page visibility must not gate autosave.
    page.evaluate("""() => {window.tab('help'); window.db.cloudTestMarker='smoke'; window.save(true);}""")
    page.wait_for_function('window.probe.publish===1',timeout=25000)
    assert page.evaluate("window.probe.version().snapshot.data.cloudTestMarker==='smoke'")
    assert not errors, errors
    print('OK: exact-date daily order filters, tax, archive, automatic nine-account scope and duplicate rejection, XLSX (23 sheets), cloud version marks, cancelled restore, safe JSON, autosave without external requests')
    browser.close()
