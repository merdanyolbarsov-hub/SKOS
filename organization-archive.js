(function (root) {
  'use strict';
  const compact = value => String(value ?? '').normalize('NFC').toLocaleLowerCase('ru').replace(/ё/g,'е')
    .replace(/[\s\p{P}\p{S}]/gu,'');
  const tyrrykov = compact('ИП Тыррыков Курбан');
  const alias = value => {
    const key = compact(value);
    return key===compact('ИП Тырррыков Курбан') ? tyrrykov : key;
  };
  const initiallyActive = new Set(['ООО Скос','ИП Джуманиязова Мавлюда','ИП Тыррыков Курбан'].map(alias));
  const records = (db = root.db) => Array.isArray(db?.orgs) ? db.orgs : [];
  function groups(db = root.db) {
    const rows = new Map();
    for (const record of records(db)) {
      if (!record?.name) continue;
      const key = alias(record.name);
      if (!key) continue;
      if (!rows.has(key)) rows.set(key,{key,name:record.name,ids:[],aliases:new Set([key])});
      const group = rows.get(key);
      if (record.id) group.ids.push(String(record.id));
      for (const label of [record.id,record.dirLabel,record.directoryHistory?.initial?.label,
        ...Object.values(record.directoryHistory?.changes || {}).map(row=>row?.label),
        ...Object.values(record.directoryHistory?.closed || {}).map(row=>row?.label)]) {
        const key = alias(label);
        if (key) group.aliases.add(key);
      }
    }
    return [...rows.values()];
  }
  function isArchived(group,db=root.db) {
    const saved=db?.erp?.organizationArchiveV1;
    return saved && Object.hasOwn(saved,group.key) && typeof saved[group.key]==='boolean' ?
      saved[group.key] : !initiallyActive.has(group.key);
  }
  function predicate(db=root.db) {
    const lookup=new Map();
    for (const group of groups(db)) {
      for (const name of group.aliases) {
        if (!lookup.has(name)) lookup.set(name,group);
        else if (lookup.get(name)!==group) lookup.set(name,null);
      }
    }
    const groupFor = value=>lookup.get(alias(value));
    const wallets=Array.isArray(db?.cashWallets) ? db.cashWallets : [];
    const sharedWallets = new Set([...wallets.map(row=>alias(row?.id)), 'payrollrub','payrollusd']);
    return {
      isActive(value) {
        const group=groupFor(value);
        return group ? !isArchived(group,db) : initiallyActive.has(alias(value));
      },
      isCollectionOrg(value) {
        const group=groupFor(value);
        return group ? initiallyActive.has(group.key) && !isArchived(group,db) : initiallyActive.has(alias(value));
      },
      visible(value) {
        const key=alias(value);
        if (!key || key==='all' || sharedWallets.has(key)) return true; // do not discard genuinely unassigned shared rows
        const group=groupFor(value);
        return group ? !isArchived(group,db) : initiallyActive.has(key);
      },
      matches(value,key) { return groupFor(value)?.key===key; }
    };
  }
  function update(db,key,archived) {
    if (!db || typeof archived!=='boolean' || !groups(db).some(group=>group.key===key)) return false;
    db.erp ||= {};
    db.erp.organizationArchiveV1 = Object.assign(Object.create(null),db.erp.organizationArchiveV1,{[key]:archived});
    return true;
  }
  const sources=[
    ['Отчёты площадок','reports'],['Продажи','itemSales'],['ДДС','dds'],['Налоги','taxes'],['Расходы','expenses'],
    ['Персонал','erp.staffList'],['Зарплаты','erp.payrollOps'],['Налоговые задолженности','erp.taxDebts'],
    ['Основные средства','erp.osList'],['Оптовые операции','erp.contractorOps']
  ];
  function organizationHistory(db,key) {
    const rule=predicate(db), group=groups(db).find(row=>row.key===key);
    if (!group) return [];
    const linkedReports=new Set((Array.isArray(db.reports) ? db.reports : []).filter(row=>rule.matches(row?.org,key))
      .map(row=>String(row?.id ?? '').trim()).filter(Boolean));
    return sources.map(([label,path])=>{
      const list=path.split('.').reduce((value,field)=>value?.[field],db);
      return [label,(Array.isArray(list) ? list : []).filter(row=>{
        if (!row || typeof row!=='object') return false;
        const owner=row.org || row.organization || row.organizationId || row.wal || row.walletId;
        if (owner) return rule.matches(owner,key);
        return path==='itemSales' && linkedReports.has(String(row.repId ?? row.rId ?? row.reportId ?? row.rid ?? '').trim());
      })];
    });
  }
  // An explicit column allowlist keeps credentials and nested fields out of archive exports.
  const columns = ['id','date','per','period','org','organization','wal','mp','scheme','art','bc','name','type','cat','amt',
    'amount','rub','cur','qty','rQty','sQty','rev','ret','commission','logistics','advertising','cogs','expectedPayout','reportId'];
  function cellValue(value) { return ['number','string','boolean'].includes(typeof value) ? value : undefined; }
  async function download(db,key,name) {
    const {getExcelLibrary}=await import('./marketplace-excel.mjs?v=20261209-1');
    const {utils,writeFile}=await getExcelLibrary(), workbook=utils.book_new();
    utils.book_append_sheet(workbook,utils.aoa_to_sheet([['Юрлицо','Статус'],[name,'Архив']]),'Организация');
    for (const [label,rows] of organizationHistory(db,key)) {
      const fields=columns.filter(field=>rows.some(row=>cellValue(row[field])!==undefined));
      if (!fields.length) continue;
      utils.book_append_sheet(workbook,utils.aoa_to_sheet([fields,...rows.map(row=>fields.map(field=>cellValue(row[field])))]),label);
    }
    writeFile(workbook,'SKOS-архив-'+name.replace(/[^\p{L}\p{N}]+/gu,'-')+'.xlsx');
  }
  function collectionOrgKey(owner,db=root.db) {
    const test=predicate(db);
    if (!test.isCollectionOrg(owner)) return '';
    return groups(db).find(group=>test.matches(owner,group.key))?.key || alias(owner);
  }
  const api = {predicate,groups,collectionOrgKey,archived:(db=root.db)=>groups(db).filter(group=>isArchived(group,db)),organizationHistory,update,
    isActive:(owner,db=root.db)=>predicate(db).isActive(owner),
    isCollectionOrg:(owner,db=root.db)=>predicate(db).isCollectionOrg(owner),visible:(owner,db=root.db)=>predicate(db).visible(owner)};
  root.skosOrganizationArchive = api;
  if (typeof module!=='undefined') module.exports=api;
  if (!root.document) return;
  const make=(tag,text,className)=>{
    const node=root.document.createElement(tag);
    if (text) node.textContent=text;
    if (className) node.className=className;
    return node;
  };
  const button=(label,action)=>{
    const control=make('button',label,'btn');
    control.type='button';
    control.addEventListener('click',action);
    return control;
  };
  function install() {
    const doc=root.document, filter=doc.getElementById('f-org');
    if (!filter || doc.getElementById('organization-archive-open')) return;
    const dialog=make('dialog','', 'card');
    dialog.style.width='min(44rem, calc(100vw - 2rem))';
    dialog.style.maxHeight='min(80vh, 48rem)';
    dialog.style.overflow='auto';
    dialog.setAttribute('aria-labelledby','organization-archive-title');
    const title=make('h2','Архив организаций');
    title.id='organization-archive-title';
    const list=make('div'), detail=make('section'), status=make('p');
    status.setAttribute('role','status');
    dialog.append(title,make('p','История сохраняется. Архивные организации не попадают в текущую сводку и сбор заказов.'),
      list,detail,status,button('Закрыть',()=>dialog.close()));
    doc.body.append(dialog);
    function save(group,archived) {
      if (root.__skosReadOnly || !root.confirm((archived?'Перенести в архив: ':'Восстановить: ')+group.name+'? История сохранится.')) return;
      if (!update(root.db,group.key,archived)) return;
      root.save?.(true);
      root.fillAllSelects?.('dash');
      root.render?.();
      refresh();
    }
    function showHistory(group) {
      detail.replaceChildren(make('h3',group.name));
      const data=organizationHistory(root.db,group.key);
      for (const [kind,rows] of data) {
        if (!rows.length) continue;
        const section=make('details');
        section.append(make('summary',kind+' · '+rows.length));
        const recent=[...rows].sort((a,b)=>String(b.date || b.per || b.period || '').localeCompare(String(a.date || a.per || a.period || '')));
        const facts=make('ul');
        let shown=0;
        const more=button('Показать ещё',()=>addPage());
        function addPage() {
          for (const row of recent.slice(shown,shown+50)) {
            facts.append(make('li',[row.date || row.per || row.period,row.mp || row.type || row.cat,row.art || row.name,
              row.amt ?? row.amount ?? row.rev ?? row.qty].filter(value=>cellValue(value)!==undefined).join(' · ') || 'Запись без кратких полей'));
          }
          shown += 50;
          more.hidden=shown>=recent.length;
        }
        addPage();
        section.append(facts,more);
        detail.append(section);
      }
      if (!data.some(([,rows])=>rows.length)) detail.append(make('p','Связанных записей в доступных журналах не найдено.'));
    }
    function refresh() {
      list.replaceChildren();detail.replaceChildren();status.textContent='';
      const db=root.db, archived=api.archived(db);
      if (!archived.length) list.append(make('p','Архив пуст.'));
      for (const group of archived) {
        const line=make('div','','row-actions'), label=make('strong',group.name);
        line.append(label,button('Посмотреть историю',()=>showHistory(group)),button('Скачать Excel',async()=>{
          try {
            if (root.skosExportWorkbook) await root.skosExportWorkbook({archive:true,org:group.name,year:'ALL',month:'ALL',market:'ALL',scheme:'ALL'});
            else await download(root.db,group.key,group.name);
          }
          catch { status.textContent='Не удалось подготовить Excel. Попробуйте ещё раз.'; }
        }));
        if (!root.__skosReadOnly) line.append(button('Восстановить',()=>save(group,false)));
        list.append(line);
      }
      if (!root.__skosReadOnly) {
        const controls=make('details');
        controls.append(make('summary','Активные организации'));
        for (const group of groups(db).filter(group=>!isArchived(group,db))) {
          const line=make('div','','row-actions');
          line.append(make('span',group.name),button('Перенести в архив',()=>save(group,true)));
          controls.append(line);
        }
        list.append(controls);
      }
    }
    const open=button('Архив',()=>{refresh();dialog.showModal();});
    open.id='organization-archive-open';
    filter.parentElement.append(open);
  }
  root.document.addEventListener('DOMContentLoaded',install,{once:true});
})(typeof window==='undefined' ? globalThis : window);
