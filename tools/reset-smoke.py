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
  const resetBase = window.skosCloudVersions.prepareAccountingReset(snapshot);
  Object.assign(snapshot.data,resetBase.data);
  snapshot.data.dds=[{id:'bank-test',date:'2026-12-01',amt:100,wal:'o7',cat:'Test'}];
  snapshot.data.reports=[{id:'report-test',yr:2026,mo:12,org:'o7',mp:'OZON',rev:100}];
  snapshot.data.erp.payrollOps=[{id:'payroll-test'}];
  snapshot.data.skus=[{id:'sku-test',art:'test',name:'test',usd:5,bc:'1111111111111',col:'Чёрный',siz:'M',src:'',isNew:false,marketplaceSince:{},variantReviewed:false}];
  snapshot.data.erp.inventoryCosts=[{id:'cost-test',product:'test',price:5,qty:1}];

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
    dialogs=[]
    def dismiss(d): dialogs.append(d.message);d.dismiss()
    page.on('dialog',dismiss)
    panel.get_by_role('button',name='Начать учёт с чистого листа').click()
    assert len(dialogs)==1 and 'Начать новый учёт' in dialogs[0],dialogs
    assert page.evaluate('window.probe.publish')==0
    page.remove_listener('dialog',dismiss)
    # Simulate the confirmed full backup already saved before a retry.
    page.evaluate("""async () => {
      const version=window.probe.version(), row={id:'test-owner:backup:2026-12-01T00:00:00Z:known',
        date:'2026-12-01T00:00:00Z',snapshot:version.snapshot,kind:'pre_restore',baseVersion:version.id,requiresReview:true};
      await new Promise((resolve,reject)=>{
        const request=indexedDB.open('skos-local-recovery',1);
        request.onsuccess=()=>{const db=request.result, tx=db.transaction('drafts','readwrite');
          tx.objectStore('drafts').put(row);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};
        request.onerror=()=>reject(request.error);
      });
    }""")
    # Ordinary save must still refuse an emptied DDS journal.
    page.evaluate("window.db.dds=[]; window.save(true)")
    panel.get_by_role('button',name='Сохранить сейчас').click()
    expect(panel.get_by_role('status')).to_contain_text('В черновике опустел журнал ДДС',timeout=20000)
    assert page.evaluate('window.probe.publish')==0
    # Deliberate reset verifies the owner confirmation and exact result.
    page.evaluate("window.db.dds=window.skosClone(window.probe.version().snapshot.data.dds); window.save(true)")
    def approve(d): dialogs.append(d.message);d.accept()
    page.on('dialog',approve)
    if os.getenv('SKOS_TEST_EXTERNAL_CHECKSUM')=='1':
        page.evaluate("""() => {
          const old=IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put=function(...args){
            if (args[0]?.kind==='pre_restore') throw new DOMException('Synthetic full browser storage','QuotaExceededError');
            return old.apply(this,args);
          };
        }""")
        digest=page.evaluate("""async () => {
          const payload=window.probe.version().snapshot;
          const {erp,mode,...data}=payload.data,{dictSub,stkSub,...records}=erp || {};
          const ordered=(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v;
          const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({data:{...data,erp:records},folderNames:payload.folderNames},ordered)));
          return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
        }""")
        # Replace the generic confirm handler only for input dialogs.
        page.remove_listener('dialog',approve)
        wrong=['0'*64]
        def confirm_digest(d):
            dialogs.append(d.message)
            if d.type=='prompt': d.accept(wrong.pop() if wrong else digest)
            else: d.accept()
        page.on('dialog',confirm_digest)
        panel.get_by_role('button',name='Начать учёт с контрольной суммой резерва',exact=True).click()
        expect(panel.get_by_role('status')).to_contain_text('Контрольная сумма полного резерва не совпадает',timeout=15000)
        assert page.evaluate('window.probe.publish')==0
        panel.get_by_role('button',name='Начать учёт с контрольной суммой резерва',exact=True).click()
    elif os.getenv('SKOS_TEST_EXTERNAL_BACKUP')=='1':
        # No successful local backup is allowed in this scenario: only the exact file.
        page.evaluate("""() => {
          const old=IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put=function(...args){
            if (args[0]?.kind==='pre_restore') throw new DOMException('Synthetic full browser storage','QuotaExceededError');
            return old.apply(this,args);
          };
        }""")
        import json
        current=page.evaluate('window.probe.version().snapshot')
        stale=json.loads(json.dumps(current));stale['data']['dds']=[]
        picker=page.locator('[data-backup-reset-input]')
        picker.set_input_files({'name':'wrong.json','mimeType':'application/json','buffer':json.dumps(stale).encode()})
        expect(panel.get_by_role('status')).to_contain_text('Файл не совпадает',timeout=15000)
        assert page.evaluate('window.probe.publish')==0
        picker.set_input_files({'name':'verified.json','mimeType':'application/json','buffer':json.dumps(current).encode()})
    else:
        panel.get_by_role('button',name='Начать учёт с чистого листа').click()
    try: page.wait_for_function('window.probe.publish===1',timeout=15000)
    except Exception:
        print('DIALOGS',dialogs, 'ERRORS',errors,'STATUS',panel.inner_text(),flush=True)
        print(page.evaluate("""() => {
          const old=window.probe.version().snapshot;
          const expected=window.skosCloudVersions.prepareAccountingReset(old);
          const data=window.db;
          const canon=x=>JSON.stringify(x,(_,v)=>v && typeof v==='object' && !Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
          return {top:[...new Set([...Object.keys(expected.data),...Object.keys(data)])].filter(k=>k!=='erp'&&canon(expected.data[k])!==canon(data[k])),
            erp:[...new Set([...Object.keys(expected.data.erp),...Object.keys(data.erp)])].filter(k=>canon(expected.data.erp[k])!==canon(data.erp[k]))};
        }"""))
        raise
    assert page.evaluate("window.probe.version().snapshot.data.dds.length===0")
    assert page.evaluate("window.probe.version().snapshot.data.reports.length===0")
    assert page.evaluate("window.probe.version().snapshot.data.erp.payrollOps.length===0")
    assert page.evaluate("window.probe.version().snapshot.data.skus[0].id==='sku-test'")
    assert page.evaluate("window.probe.version().snapshot.data.erp.inventoryCosts[0].id==='cost-test'")
    # The existing full cloud backup matched; another full copy was not created.
    assert page.evaluate("""async () => await new Promise((resolve,reject)=>{
      const req=indexedDB.open('skos-local-recovery',1);
      req.onsuccess=()=>{const db=req.result, tx=db.transaction('drafts','readonly'), q=tx.objectStore('drafts').getAll();
        tx.oncomplete=()=>{db.close();resolve(q.result.filter(r=>r.kind==='pre_restore'&&r.snapshot?.data?.dds?.[0]?.id==='bank-test').length)};
        tx.onerror=()=>reject(tx.error);};
    })""")==1

    assert not errors,errors
    print('OK: cancellation, ordinary safety guard, intentional reset, preserved catalog and costs; no live calls.')
    browser.close()
