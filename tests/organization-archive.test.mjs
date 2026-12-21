import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import archive from '../organization-archive.js';

function fixture() {
  return {
    orgs:[
      {id:'o1',name:'ИП Закрытый',directoryHistory:{initial:{label:'ИП Старое имя'}}},
      {id:'o2',name:'ИП Джуманиязова Мавлюда'},
      {id:'o3',name:'ИП Джуманиязова Мавлюда'},
      {id:'o5',name:'ИП Тыррыков Курбан'},
      {id:'o7',name:'ООО «СКОС»'}
    ],
    cashWallets:[{id:'c1',name:'Общая касса'}],
    erp:{ marketplaceConnections:[{org:'o1',market:'WB'},{org:'o7',market:'OZON'}] },
    reports:[{id:'r-a',org:'o1',rev:504},{id:'r-b',org:'o7',rev:23}],
    itemSales:[{repId:'r-a',art:'archived'},{repId:'r-b',art:'active'}],
    dds:[{wal:'o1',amt:52},{wal:'o2',amt:33}]
  };
}
test('default organization archive groups bank accounts and handles authorized spelling aliases',()=>{
  const db=fixture();
  const status=archive.predicate(db);
  assert.deepEqual(archive.archived(db).map(row=>row.ids),[['o1']]);
  assert.deepEqual(archive.groups(db).find(row=>row.ids.includes('o2')).ids,['o2','o3']);
  for (const owner of ['o2','o3','o5','o7','ИП Тырррыков Курбан','ООО "СКОС"']) assert.equal(status.isCollectionOrg(owner),true);
  assert.equal(status.isActive('ИП Старое имя'),false);
  assert.equal(status.isActive('o1'),false);
  assert.equal(status.isCollectionOrg(''),false);
  assert.equal(status.visible('c1'),true);
  assert.equal(status.visible(''),true);
  assert.equal(status.visible('ИП не определён'),false);
});
test('archive and restore change only metadata; a restored outside org remains outside the allowed marketplace cohort',()=>{
  const db=fixture(), before=structuredClone(db), [archived]=archive.archived(db);
  assert.equal(archive.update(db,archived.key,false),true);
  assert.equal(archive.isActive('o1',db),true);
  assert.equal(archive.isCollectionOrg('o1',db),false);
  assert.equal(archive.visible('o1',db),true);
  const mavluda=archive.groups(db).find(row=>row.ids.includes('o2'));
  assert.equal(archive.update(db,mavluda.key,true),true);
  assert.equal(archive.visible('o3',db),false);
  assert.equal(archive.isCollectionOrg('o2',db),false);
  assert.equal(archive.update(db,mavluda.key,false),true);
  assert.equal(archive.isCollectionOrg('o2',db),true);
  assert.equal(archive.update(db,'inexistent',false),false);
  delete db.erp.organizationArchiveV1;
  assert.deepEqual(db,before);
});
test('archive history never drops records or mixes other organizations and includes linked item sales',()=>{
  const db=fixture(), before=structuredClone(db);
  const history=Object.fromEntries(archive.organizationHistory(db,archive.archived(db)[0].key));
  assert.deepEqual(history['Отчёты площадок'].map(row=>row.id),['r-a']);
  assert.deepEqual(history['Продажи'].map(row=>row.art),['archived']);
  assert.deepEqual(history['ДДС'].map(row=>row.amt),[52]);
  assert.deepEqual(db,before);
});
test('summary archive entry opens history and a confirmed restore without mutating report data',()=>{
  class Node {
    constructor(tag){this.tagName=tag;this.children=[];this.handlers={};this.style={};}
    append(...items){this.children.push(...items);}
    replaceChildren(...items){this.children=items;}
    addEventListener(name,fn){this.handlers[name]=fn;}
    setAttribute(){}
    showModal(){this.open=true;}
    close(){this.open=false;}
    click(){this.handlers.click?.();}
  }
  const doc = {body:new Node('body'),filter:new Node('select'),events:{},createElement:t=>new Node(t),
    addEventListener(event,fn){this.events[event]=fn;},getElementById(id){return id==='f-org' ? this.filter : null;}};
  doc.filter.parentElement=new Node('div');
  const db=fixture(), reports=structuredClone(db.reports);
  let saved=0,renders=0;
  const window={document:doc,db,confirm:()=>true,save:()=>saved++,render:()=>renders++};
  runInNewContext(readFileSync(new URL('../organization-archive.js',import.meta.url),'utf8'),{window});
  doc.events.DOMContentLoaded();
  const [dialog]=doc.body.children;
  doc.filter.parentElement.children[0].click();
  assert.equal(dialog.open,true);
  const list=dialog.children[2], detail=dialog.children[3];
  const [label,view,download,restore]=list.children[0].children;
  assert.equal(label.textContent,'ИП Закрытый');
  assert.equal(download.textContent,'Скачать Excel');
  view.click();
  assert.equal(detail.children[0].textContent,'ИП Закрытый');
  assert.equal(detail.children[1].children[0].textContent,'Отчёты площадок · 1');
  restore.click();
  assert.equal(saved,1);
  assert.equal(renders,1);
  assert.deepEqual(db.reports,reports);
  assert.equal(window.skosOrganizationArchive.isActive('o1'),true);
  assert.equal(window.skosOrganizationArchive.isCollectionOrg('o1'),false);
});
