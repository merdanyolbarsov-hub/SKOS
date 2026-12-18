import assert from 'node:assert/strict';
import {test} from 'node:test';
import quantities from '../report-quantities.js';

test('item evidence keeps exact quantities, including legacy net units and signed returns',()=>{
  assert.deepEqual(quantities.readItem({sQty:' 12,0 ',rQty:'−2'}),{sold:12,returned:2,net:10});
  assert.deepEqual(quantities.readItem({qty:10,rq:2}),{sold:12,returned:2,net:10});
  assert.deepEqual(quantities.readItem({sQty:12}),{sold:12,returned:null,net:null});
  assert.deepEqual(quantities.readItem({qty:10}),{sold:null,returned:null,net:10});
  assert.deepEqual(quantities.readItem({sQty:0,rQty:0,rev:100}),{sold:null,returned:null,net:null});
  assert.deepEqual(quantities.readItem({sQty:0,rQty:0,rev:100,missingQuantity:false}),{sold:0,returned:0,net:0});
  assert.deepEqual(quantities.readItem({sQty:0,rQty:0,missingQuantity:true}),{sold:null,returned:null,net:null});
});

test('whole report counts include manual evidence without distributing totals across items or double counting',()=>{
  const report = {id:'report',source:'manual',sQty:25,rQty:5,rev:1000,ret:200};
  const lines = [
    {repId:' report ',art:'A',sQty:10,rQty:3},
    {rId:'report',art:'B',sQty:8,rQty:1},
    {reportId:'another',art:'A',sQty:90,rQty:26}
  ];
  assert.deepEqual(quantities.readReport(report,lines),{
    sold:25,returned:5,net:20,soldPartial:false,returnedPartial:false,netPartial:false,source:'report'
  });
  assert.deepEqual(quantities.readReport(report,lines,{matchItem:item=>item.art==='A'}),{
    sold:10,returned:3,net:7,soldPartial:false,returnedPartial:false,netPartial:false,source:'items'
  });
});

test('proof of individual fields stays visible when the report does not establish a full cohort',()=>{
  const report = {id:7,sQty:0,rQty:0,rev:250,ret:50,partialDetails:['sQty','rQty']};
  const lines = [{repId:7,sQty:4,rQty:1},{repId:'7',sQty:0,rQty:0,missingQuantity:true}];
  assert.deepEqual(quantities.readReport(report,lines),{
    sold:4,returned:1,net:3,soldPartial:true,returnedPartial:true,netPartial:true,source:'items'
  });
  assert.deepEqual(quantities.readReport({...report,source:'manual',sQty:9,partialDetails:[]}),{
    sold:9,returned:null,net:null,soldPartial:false,returnedPartial:true,netPartial:true,source:'report'
  });
  assert.deepEqual(quantities.readReport({source:'manual',sQty:0,rQty:0,rev:0,ret:0}),{
    sold:0,returned:0,net:0,soldPartial:false,returnedPartial:false,netPartial:false,source:'report'
  });
});

test('return reasons account for the same units as the report without duplicating the details',()=>{
  const {forItem,forReport,combine} = quantities.returnReasons;
  const report = {id:'report',sQty:25,rQty:8,
    returnReasons:[{reason:' Брак ',qty:3},{reason:'Не подошёл размер',qty:2}]};
  const items = [
    {repId:'report',rQty:2,returnReason:'брак'},
    {repId:'report',rQty:1,cancelReason:'Отказ при вручении'},
    {repId:'another',rQty:99,returnReason:'Другое'}
  ];
  const unknown = 'Причина не указана в отчёте';
  assert.deepEqual(forReport(report,items),[
    {reason:'Брак',quantity:3,share:37.5},
    {reason:'Не подошёл размер',quantity:2,share:25},
    {reason:unknown,quantity:3,share:37.5}
  ]);
  assert.deepEqual(forReport(report,items,{fullReport:false,returned:3}),[
    {reason:'брак',quantity:2,share:2*100/3},
    {reason:unknown,quantity:1,share:100/3}
  ]);
  assert.deepEqual(combine([forReport(report,items),forItem({returnReason:'брак'},2)]),[
    {reason:'Брак',quantity:5,share:50},
    {reason:'Не подошёл размер',quantity:2,share:20},
    {reason:unknown,quantity:3,share:30}
  ]);
});

test('invalid or unproven detail never invents a reason or converts an order cancellation into a return',()=>{
  const {forItem,forReport} = quantities.returnReasons;
  const unknown = 'Причина не указана в отчёте';
  assert.deepEqual(forItem({cancelReason:'Отказ при вручении',cancelQuantity:4}),[]);
  assert.deepEqual(forItem({returnReason:'Брак',missingQuantity:true,rQty:0}),[]);
  assert.deepEqual(forReport({rQty:5,returnReason:'Брак'},[],{returned:null}),[]);
  assert.deepEqual(forItem({rQty:2,returnReasons:[{reason:'Брак',qty:3}]}),[
    {reason:unknown,quantity:2,share:100}
  ]);
  assert.deepEqual(forItem({returnReason:'Брак'},'1 000'),[{reason:'Брак',quantity:1000,share:100}]);
  assert.deepEqual(forReport({rQty:2},[{rQty:2,returnReason:'Не подошёл размер'}]),[
    {reason:'Не подошёл размер',quantity:2,share:100}
  ]);
});
