(() => {
  'use strict';

  function count(value,signed=false) {
    if (typeof value!=='number' && typeof value!=='string') return null;
    const text = String(value).replace(/[\s\u200e\u200f]/gu,'').replace(/^−/u,'-');
    if (!/^[+-]?\d+(?:[.,]0+)?$/u.test(text)) return null;
    const number = Number(text.replace(',','.'));
    return Number.isSafeInteger(number) && (signed || number>=0) ? number || 0 : null;
  }

  function reportId(row) {
    for (const id of [row?.repId,row?.rId,row?.reportId]) {
      if (typeof id==='string' && id.trim()) return id.trim();
      if (Number.isSafeInteger(id)) return String(id);
    }
    return '';
  }

  function money(value) {
    if (typeof value!=='number' && typeof value!=='string') return null;
    const text = String(value).replace(/[\s\u200e\u200f]/gu,'').replace(/^−/u,'-').replace(',','.');
    if (!/^[+-]?\d+(?:\.\d+)?$/u.test(text)) return null;
    return Number(text);
  }

  function readItem(item) {
    if (!item || item.missingQuantity) return {sold:null,returned:null,net:null};
    const rawReturned = count(item.rQty ?? item.rq ?? item.retQty,true);
    const returned = rawReturned==null ? null : Math.abs(rawReturned);
    const legacyNet = item.sQty==null ? count(item.sold ?? item.q ?? item.qty,true) : null;
    const sold = count(item.sQty) ?? (legacyNet!=null && returned!=null ? count(legacyNet+returned) : null);
    if (sold===0 && returned===0 && item.missingQuantity!==false && money(item.rev)) {
      return {sold:null,returned:null,net:null};
    }
    const net = sold!=null && returned!=null ? sold-returned : sold==null && item.sQty==null ? legacyNet : null;
    return {sold,returned,net};
  }

  function readHeader(report,{grossSales,returns}={}) {
    if (!report) return {sold:null,returned:null,net:null,soldPartial:true,returnedPartial:true,netPartial:true};
    const statistics = report.mp==='YM' ? report.ymPdfProof?.statistics : null;
    const documents = report.mp==='YM' ? report.ymDocuments : report.marketDocumentAmounts;
    const returnedMoney = returns ?? money(documents?.returns ?? report.realizationReturns ?? report.ret);
    const netMoney = money(documents?.revenue ?? report.realizationNet) ??
      ((money(report.rev) ?? 0)-(money(documents?.compensation) ?? 0));
    const grossMoney = grossSales ?? money(documents?.grossSales ?? report.realizationGross ?? report.grossSales) ??
      (netMoney+Math.abs(returnedMoney ?? 0));
    const proofSold = count(statistics?.sold), proofReturned = count(statistics?.returned);
    const rawReturned = count(report.rQty,true);
    const headerSold = count(report.sQty);
    const headerReturned = rawReturned==null ? null : Math.abs(rawReturned);
    const soldPartial = proofSold==null && Boolean(report.partialDetails?.includes('sQty'));
    const returnedPartial = proofReturned==null && Boolean(report.partialDetails?.includes('rQty'));
    const sold = proofSold ?? (headerSold===0 && (grossMoney>0 || soldPartial) ? null : headerSold);
    const returned = proofReturned ?? (headerReturned===0 && (returnedMoney || returnedPartial) ? null : headerReturned);
    const netPartial = sold==null || returned==null || soldPartial || returnedPartial;
    return {sold,returned,net:netPartial ? null : sold-returned,
      soldPartial:sold==null || soldPartial,returnedPartial:returned==null || returnedPartial,netPartial};
  }

  function combine(rows,missing=false) {
    return Object.fromEntries(['sold','returned','net'].flatMap(field=>{
      const known = rows.filter(row=>Number.isSafeInteger(row[field]));
      const value = known.reduce((sum,row)=>sum+row[field],0);
      return [[field,known.length && Number.isSafeInteger(value) ? value : null],
        [field+'Partial',missing || !known.length || known.length!==rows.length || known.some(row=>row[field+'Partial'])]];
    }));
  }

  function readReport(report,linkedItems=[],{matchItem,fullReport=!matchItem,grossSales,returns}={}) {
    const id = report?.id==null ? '' : String(report.id).trim();
    const rows = linkedItems.filter(item=>(!id || !reportId(item) || reportId(item)===id) &&
      (!matchItem || matchItem(item)));
    const detail = combine(rows.map(readItem));
    if (!fullReport || !report) return {...detail,source:rows.length ? 'items' : ''};

    const header = readHeader(report,{grossSales,returns});
    const sources = new Set();
    const result = {};
    for (const field of ['sold','returned']) {
      const key = field+'Partial';
      const fromReport = header[field]!=null && (detail[field]==null || !header[key] && header[field]>=detail[field]);
      const conflict = detail[field]!=null && header[field]!=null && !header[key] && header[field]<detail[field];
      const evidence = fromReport ? header : detail;
      if (evidence[field]!=null) sources.add(fromReport ? 'report' : 'items');
      result[field] = evidence[field];
      result[key] = evidence[key] || conflict || Boolean(!fromReport && report.partialDetails?.includes(field==='sold' ? 'sQty' : 'rQty'));
    }
    result.netPartial = result.soldPartial || result.returnedPartial;
    result.net = result.netPartial ? detail.net : result.sold-result.returned;
    result.source = sources.size>1 ? 'mixed' : [...sources][0] || '';
    return result;
  }

  const untoldReason = 'Причина не указана в отчёте';
  const reasonText = value=>typeof value==='string' ? value.normalize('NFC').replace(/\s+/gu,' ').trim() : '';
  const reasonKey = value=>reasonText(value).toLocaleLowerCase('ru');
  const unknownReasons = new Set([reasonKey(untoldReason),'—','-','0','unknown','n/a','na',
    'нет данных','не указано','не указана','неизвестно','без причины']);

  function reasonBuckets(rows) {
    const groups = new Map();
    for (const row of rows) {
      const reason = reasonText(row?.reason), units = count(row?.quantity ?? row?.qty);
      if (!reason || !units) continue;
      const key = reasonKey(reason);
      const known = groups.get(key);
      if (known) known.quantity += units;
      else groups.set(key,{reason,quantity:units});
    }
    return [...groups.values()];
  }

  function completeReasons(rows,returned) {
    returned = count(returned);
    if (!returned) return [];
    const explicit = reasonBuckets(rows).filter(row=>!unknownReasons.has(reasonKey(row.reason)));
    const covered = explicit.reduce((sum,row)=>sum+row.quantity,0);
    const verified = covered<=returned ? explicit : [];
    const unmatched = covered<=returned ? returned-covered : returned;
    verified.sort((a,b)=>b.quantity-a.quantity || a.reason.localeCompare(b.reason,'ru'));
    if (unmatched) verified.push({reason:untoldReason,quantity:unmatched});
    return verified.map(row=>({...row,share:row.quantity*100/returned}));
  }

  function reasonsForItem(item,returned=readItem(item).returned) {
    if (!item) return completeReasons([],returned);
    const details = Array.isArray(item.returnReasons) && item.returnReasons.length ? item.returnReasons :
      [{reason:item.returnReason,quantity:returned}];
    return completeReasons(details,returned);
  }

  function combineReasons(groups) {
    const rows = groups.flat();
    const returned = rows.reduce((sum,row)=>sum+(count(row?.quantity) ?? 0),0);
    return completeReasons(rows,returned);
  }

  function reasonsForReport(report,linkedItems=[],{fullReport=true,returned,grossSales,returns}={}) {
    if (returned===undefined) ({returned} = readReport(report,linkedItems,{fullReport,grossSales,returns}));
    returned = count(returned);
    if (!returned) return [];
    const id = report?.id==null ? '' : String(report.id).trim();
    const items = linkedItems.filter(item=>!id || !reportId(item) || reportId(item)===id);
    const known = rows=>rows.filter(row=>reasonKey(row.reason)!==reasonKey(untoldReason));
    const header = fullReport ? known(reasonsForItem(report,returned)) : [];
    const detail = known(combineReasons(items.map(item=>reasonsForItem(item))));
    const units = rows=>rows.reduce((sum,row)=>sum+row.quantity,0);
    const detailUnits = units(detail);
    const recorded = detailUnits>units(header) && detailUnits<=returned ? detail : header;
    return completeReasons(recorded,returned);
  }

  const returnReasons = Object.freeze({forItem:reasonsForItem,forReport:reasonsForReport,combine:combineReasons,
    unreported:untoldReason});
  const api = Object.freeze({reportId,readItem,readHeader,readReport,combine,returnReasons});
  globalThis.skosReportQuantities = api;
  if (typeof module==='object' && module.exports) module.exports = api;
})();
