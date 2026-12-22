(() => {
  'use strict';

  const type = 'skos-dot-marketplace';
  const version = 1;
  const historyDays = 90;
  const markets = new Set(['WB','OZON','YM']);
  const schemes = new Set(['FBO','FBS']);
  const pilot = Object.freeze({mp:'OZON',orgId:'o7',org:'ООО «Скос»'});
  const shops = Object.freeze({'3382282':'ООО «СКОС»','189791':'MSKOS FASHION','721932':'KEMOFF'});
  const shopId = row=>row?.mp==='OZON' ? (row.shop || (inPilot(row) ? '3382282' : '')) : '';
  const accountPayload = payload=>Array.isArray(payload?.rows) && payload.rows.length>0 && payload.rows.every(row=>Object.hasOwn(shops,shopId(row)) && (shopId(row)!=='3382282' || inPilot(row))) && !payload.rows.some((row,i)=>payload.rows.slice(0,i).some(other=>shopId(other)===shopId(row) && (!other.scheme || !row.scheme || other.scheme===row.scheme)));
  const fields = ['orders','orderedUnits','orderedSellerRub','incomeAdjustments','orderedBuyerRub','rev','ret','com','log','adv','cogs','pay','sQty','rQty',
    'storage','other','tax','operatingExpenses','taxPaid','penalties','payoutAdjustments','receivedPayout'];
  const quantities = new Set(['orders','orderedUnits','sQty','rQty']);
  const nonnegativeMoney = new Set(['orderedBuyerRub','orderedSellerRub','rev','ret','taxPaid','receivedPayout']);
  const object = value => Object.prototype.toString.call(value)==='[object Object]';
  const only = (value,keys) => object(value) && Object.keys(value).every(key=>keys.includes(key));
  const label = value => typeof value==='string' ? value.normalize('NFC').trim().replace(/\s+/gu,' ') : '';
  const orgKey = value => label(value.replace(/[«»„“”"]/gu,'')).toLocaleLowerCase('ru');
  const inPilot = (row,org=pilot.org) => row?.mp===pilot.mp && typeof row.org==='string' &&
    Boolean(org) && orgKey(row.org)===orgKey(org);
  const pilotPayload = (payload,org) => Array.isArray(payload?.rows) && payload.rows.length>0 && payload.rows.every(row=>inPilot(row,org));
  const compare = (a,b) => a===b ? 0 : a<b ? -1 : 1;
  const fail = message => { throw Object.assign(new Error(message),{status:400,code:'dot-report-payload'}); };
  const validDay = date => typeof date==='string' && /^\d{4}-\d{2}-\d{2}$/u.test(date) &&
    date.slice(0,4)!=='0000' && new Date(date+'T00:00:00Z').toJSON()?.slice(0,10)===date;

  function normalizeReasonRows(rows,returned,at) {
    if (!Array.isArray(rows)) fail(at+'причины возврата должны быть списком.');
    if (rows.length && !returned) fail(at+'для причин возврата укажите количество возвратов rQty.');
    const reasons = new Map();
    let total = 0;
    for (const row of rows) {
      if (!only(row,['reason','qty']) || !label(row.reason) || !Number.isSafeInteger(row.qty) || row.qty<=0) {
        fail(at+'в каждой причине возврата нужны текст и целое положительное количество qty.');
      }
      const reason = label(row.reason);
      total += row.qty;
      if (!Number.isSafeInteger(total) || total>returned) fail(at+'сумма количества по причинам превышает rQty.');
      reasons.set(reason,(reasons.get(reason) || 0)+row.qty);
    }
    return [...reasons].sort(([a],[b])=>compare(a,b)).map(([reason,qty])=>({reason,qty}));
  }

  const flowStages = ['assembly','dispatch','transit','pickup','delivered','cancelled','other'];
  function normalizeFlow(flow,values,at) {
    const timestamp = value => typeof value==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) && Number.isFinite(Date.parse(value));
    const cents = n=>Math.round(n*100);
    const money = n=>Number.isFinite(n) && n>=0 && Number.isSafeInteger(cents(n)) && n===cents(n)/100;
    const fact = input=>{
      if (!only(input,['qty','sellerRub','buyerRub']) || !Number.isSafeInteger(input.qty) || input.qty<0 || !money(input.sellerRub) || !money(input.buyerRub)) fail(at+'неверная стадия заказа.');
      return {qty:input.qty,sellerRub:input.sellerRub,buyerRub:input.buyerRub};
    };
    if (!only(flow,['statusAsOf','financeAsOf','stages','netBuyout','moneyReturn']) || !timestamp(flow.statusAsOf) || !timestamp(flow.financeAsOf) || !only(flow.stages,flowStages) || Object.keys(flow.stages).length!==flowStages.length) fail(at+'неверные данные процесса продажи.');
    const stages = Object.fromEntries(flowStages.map(key=>[key,fact(flow.stages[key])]));
    const all = Object.values(stages);
    if (all.reduce((sum,row)=>sum+row.qty,0)!==values.orderedUnits || all.reduce((sum,row)=>sum+cents(row.sellerRub),0)!==cents(values.orderedSellerRub)) fail(at+'сумма стадий должна совпадать с заказами.');
    const netBuyout=fact(flow.netBuyout),moneyReturn=fact(flow.moneyReturn);
    if (netBuyout.qty+moneyReturn.qty>values.orderedUnits) fail(at+'выкуп и возвраты превышают исходную группу.');
    return {statusAsOf:flow.statusAsOf,financeAsOf:flow.financeAsOf,stages,netBuyout,moneyReturn};
  }

  function normalize(input) {
    const envelope = Array.isArray(input) ? {rows:input} : input;
    if (!only(envelope,['version','rows']) || (Object.hasOwn(envelope,'version') && envelope.version!==version) ||
        !Array.isArray(envelope.rows) || !envelope.rows.length) fail('Укажите непустой список строк DOT версии 1.');
    const scopes = new Map();
    const rows = Array.from(envelope.rows,(row,index)=>{
      const at = 'Строка '+(index+1)+' · ';
      if (!only(row,['mp','org','shop','scheme','values','returnReasons','orderFlow'])) fail(at+'неизвестные поля отчёта.');
      const {mp,scheme} = row;
      const org = label(row.org), writtenShop = label(row.shop);
      const shop = mp!=='WB' && /^\d+$/u.test(writtenShop) ? writtenShop.replace(/^0+(?=\d)/u,'') : writtenShop;
      if (!markets.has(mp) || !org || !orgKey(org)) fail(at+'укажите площадку WB, OZON или YM и юрлицо.');
      if (Object.hasOwn(row,'shop') && !shop) fail(at+'идентификатор кабинета shop должен быть непустым текстом.');
      if (Object.hasOwn(row,'scheme') && !schemes.has(scheme)) fail(at+'схема поставки должна быть FBO или FBS.');
      if (!only(row.values,fields) || !Object.keys(row.values).length) fail(at+'укажите известные числовые показатели в values.');
      const values = {};
      for (const key of fields) {
        if (!Object.hasOwn(row.values,key)) continue;
        const value = row.values[key];
        if (!Number.isFinite(value)) fail(at+key+' должен быть числом.');
        if (quantities.has(key)) {
          if (!Number.isSafeInteger(value) || value<0) fail(at+key+' должен быть целым неотрицательным числом.');
        } else {
          const cents = Math.round(value*100);
          if (!Number.isSafeInteger(cents) || value!==cents/100 || (nonnegativeMoney.has(key) && value<0)) {
            fail(at+key+' должен быть суммой в рублях с точностью до копеек.'+(nonnegativeMoney.has(key) ? ' Сумма должна быть неотрицательной.' : ''));
          }
        }
        values[key] = value || 0;
      }
      const returnReasons = Object.hasOwn(row,'returnReasons') ? normalizeReasonRows(row.returnReasons,values.rQty,at) : [];
      const key = JSON.stringify([mp,orgKey(org)]);
      const previous = scopes.get(key) || [];
      if (previous.some(other=>(!other.shop || !shop || other.shop===shop) &&
          (!other.scheme || !scheme || other.scheme===scheme))) fail(at+'площадка, юрлицо, кабинет и схема пересекаются с другой строкой.');
      previous.push({shop,scheme});
      scopes.set(key,previous);
      const orderFlow = Object.hasOwn(row,'orderFlow') ? normalizeFlow(row.orderFlow,values,at) : null;
      return {mp,org,...(shop && {shop}),...(scheme && {scheme}),values,...(returnReasons.length && {returnReasons}),...(orderFlow && {orderFlow})};
    });
    rows.sort((a,b)=>compare(a.mp,b.mp) || compare(a.org,b.org) || compare(a.shop || '',b.shop || '') ||
      compare(a.scheme || '',b.scheme || ''));
    return {version,rows};
  }

  function normalizeHistory(input,today,{normalizeOrg} = {}) {
    if (!validDay(today)) fail('Укажите текущую дату по Москве для загрузки истории.');
    if (!only(input,['version','reports']) || input.version!==version || !Array.isArray(input.reports) ||
        !input.reports.length || input.reports.length>historyDays) {
      fail('Передайте от 1 до 90 дневных отчётов в списке reports версии 1.');
    }
    const midnight = Date.parse(today+'T00:00:00Z');
    const dayBefore = days=>new Date(midnight-days*86400000).toISOString().slice(0,10);
    const first = dayBefore(historyDays), last = dayBefore(1);
    const dates = new Set();
    const reports = [];
    for (const report of input.reports) {
      if (!only(report,['date','rows']) || !validDay(report.date)) fail('В каждом дневном отчёте укажите дату ГГГГ-ММ-ДД.');
      const {date} = report;
      if (date<first || date>last) fail('Дата '+date+' вне периода '+first+' — '+last+' по Москве.');
      if (dates.has(date)) fail('Дата '+date+' повторяется. Соберите данные за этот день в одном отчёте.');
      dates.add(date);
      try {
        let {rows} = normalize({rows:report.rows});
        if (typeof normalizeOrg==='function') {
          ({rows} = normalize({rows:rows.map(row=>({...row,org:normalizeOrg(row.org,row.mp)}))}));
        }
        reports.push({date,rows});
      } catch (error) {
        if (error?.code==='dot-report-payload') fail('Отчёт за '+date+' · '+error.message);
        throw error;
      }
    }
    return {version,reports:reports.sort((a,b)=>compare(a.date,b.date))};
  }

  function encode(input) {
    return JSON.stringify({type,...normalize(input)});
  }

  function decode(body) {
    if (typeof body!=='string' || !body.trimStart().startsWith('{')) return null;
    try {
      const parsed = JSON.parse(body);
      if (!only(parsed,['type','version','rows']) || parsed.type!==type || parsed.version!==version) return null;
      return normalize({version:parsed.version,rows:parsed.rows});
    } catch {
      return null;
    }
  }

  const schema = Object.freeze({normalize,normalizeHistory,encode,decode,pilot,inPilot,pilotPayload,shops,shopId,accountPayload});
  globalThis.skosDotMarketplaceSchema = schema;
  if (typeof module==='object' && module.exports) module.exports = schema;
})();
