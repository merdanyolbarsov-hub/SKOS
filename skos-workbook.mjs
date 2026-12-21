import {getExcelLibrary} from './marketplace-excel.mjs';
import {marketplaceMarket,marketplaceOrderScheme,normalizeMarketplaceOrderCache,marketplaceOrgResolver} from './marketplace-operations.mjs';
import {summaryDatedFinancials} from './summary-dated-finance.mjs';


const markets = {WB:'Wildberries',OZON:'Ozon',YM:'Яндекс Маркет'};
const registered = new Set([
  'Общая сводка','Организации','Маркетплейсы','Заказы','Выкупы','Отмены','Возвраты','Причины возвратов',
  'Остатки товаров','Товары в пути','Цены и скидки','Комиссии','Логистика','Реклама','Себестоимость','Прибыль',
  'Налоги','ДДС','Зарплаты','Расходы','Выплаты','Задолженности','Архивные организации'
]);
const month = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value || '') ? value : '';
const day = value => {
  const match = /^(\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))(?:$|[T ])/.exec(value || '');
  if (!match) return '';
  const d = new Date(match[1]+'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===match[1] ? match[1] : '';
};
const endOfMonth = p => new Date(Date.UTC(+p.slice(0,4),+p.slice(5,7),0)).toISOString().slice(0,10);
const list = value => Array.isArray(value) ? value : [];
const number = value => {
  if (typeof value!=='string' && typeof value!=='number') return null;
  const normalized = String(value).trim().replace(/[\s\u200e\u200f]/gu,'').replace(/^−/u,'-').replace(',','.');
  return /^[+-]?\d+(?:\.\d+)?$/.test(normalized) && Number.isFinite(+normalized) ? +normalized : null;
};
const exactText = value => typeof value==='string' ? value.trim().slice(0,32767) : '';
const redact = value => typeof value!=='string' ? value : value
  .replace(/\bBearer\s+\S+/gi,'[скрыто]')
  .replace(/\b(?:eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|AIza[A-Za-z0-9_-]{30,}|gh[pousr]_[A-Za-z0-9_]{20,}|ya29\.[A-Za-z0-9._-]+)\b/g,'[скрыто]')
  .replace(/\b(?:api[-_ ]?key|access[-_ ]?token|secret|password)\s*[:=]\s*\S+/gi,'[скрыто]');
const cell = value => typeof value==='string' ? (redact(exactText(value)) || null) : number(value);
const formal = value => String(value ?? '').normalize('NFC').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const mark = (value, partial) => value==null ? 'Нет данных' : partial ? 'Неполные данные' : 'Есть данные';
const observed = fact => Number.isFinite(fact?.value) && (fact.value!==0 || !fact.partial) ? fact.value : null;

function scopeFor(selection={},today) {
  if (!day(today)) throw new Error('В SKOS не определена текущая дата.');
  const year = /^\d{4}$/.test(selection.year) ? selection.year : 'ALL';
  const mo = /^(0[1-9]|1[0-2])$/.test(selection.month) ? selection.month : 'ALL';
  const explicit = selection.from!=null || selection.through!=null;
  const from = explicit ? day(selection.from) : year==='ALL' ? '2020-01-01' : year+'-'+(mo==='ALL' ? '01' : mo)+'-01';
  const through = [today, explicit ? day(selection.through) : year==='ALL' ? today : endOfMonth(year+'-'+(mo==='ALL' ? '12' : mo))].sort()[0];
  if (!from || !through || from<'2020-01-01' || through<from) throw new Error('Выберите корректный период для Excel.');
  const market = marketplaceMarket(selection.market || 'ALL');
  const scheme = marketplaceOrderScheme(selection.scheme || 'ALL');
  const marketScope = market==='ALL' && scheme==='ALL';
  const matchDay = value => {
    const dt=day(value);
    return Boolean(dt && dt>=from && dt<=through && (explicit || (year==='ALL' || dt.startsWith(year+'-')) &&
      (mo==='ALL' || dt.slice(5,7)===mo)));
  };
  const full = value=>Boolean(month(value) && matchDay(value+'-01') && matchDay(endOfMonth(value)));
  const matchesRange = (a,b)=>Boolean(day(a) && day(b) && a<=b && matchDay(a) && matchDay(b) &&
    (explicit || mo==='ALL' || a.slice(0,7)===b.slice(0,7)));
  const monthMatch=value=>Boolean(month(value) && value>=from.slice(0,7) && value<=through.slice(0,7) &&
    (explicit || (year==='ALL' || value.startsWith(year+'-')) && (mo==='ALL' || value.slice(5)===mo)));
  return {from,through,year:explicit?'ALL':year,month:explicit?'ALL':mo,market,scheme,marketScope,matchDay,full,matchesRange,monthMatch};
}

function ownership(db,archiveApi,selection) {
  const rows=list(db.orgs);
  const known = typeof archiveApi?.groups==='function' ? archiveApi.groups(db) : rows.map(row=>({
    key:row.id || row.name,name:row.name,ids:[row.id],aliases:[row.name,row.dirLabel],isArchived:Boolean(row.arch)
  }));
  const archived = typeof archiveApi?.archived==='function' ? archiveApi.archived(db) : known.filter(row=>row.isArchived);
  const archivedKeys = new Set(archived.map(row=>row.key));
  const ownerKeys = new Map();
  for (const row of known) for (const owner of [row.key,row.name,...(row.ids || []),...(row.aliases || [])].map(formal).filter(Boolean)) {
    if (!ownerKeys.has(owner)) ownerKeys.set(owner,row.key);
    else if (ownerKeys.get(owner)!==row.key) ownerKeys.set(owner,null);
  }
  const groupMap = new Map(known.map(row=>[row.key,row]));
  const archiveRules = archiveApi?.predicate?.(db);
  const ownerKey = owner => ownerKeys.get(formal(owner)) || known.find(row=>archiveRules?.matches?.(owner,row.key))?.key;
  const canonical = owner => groupMap.get(ownerKey(owner));
  const selected = selection.org && selection.org!=='ALL' ? ownerKey(selection.org) : null;
  if (selection.org && selection.org!=='ALL' && !selected) throw new Error('Организация не найдена в справочнике.');
  const scope = known.filter(row=>Boolean(selection.archive)===archivedKeys.has(row.key) && (!selected || row.key===selected));
  const enabled = new Set(scope.map(row=>row.key));
  const has = owner => enabled.has(ownerKey(owner));
  const currentLabel = owner => canonical(owner)?.name || null;
  return {scope,archived,has,currentLabel,organizationScoped:Boolean(selected) || Boolean(selection.archive)};
}

const statusHead = ['Дата заказа','Организация','Площадка','Кабинет','Количество, шт.','Цена покупателя, ₽','Полнота'];
const financeHead = ['С','По','Организация','Площадка','Схема','Сумма, ₽','Основание','Полнота'];
const noteRows = rows => rows.length===1 ? [...rows,['Нет подтверждённых данных по выбранным фильтрам']] : rows;
const fromCents = v => Number.isSafeInteger(v) ? v/100 : null;

export function makeWorkbookSheets(input) {
  const {db={},today,selection={},archiveApi,orders=[],finance=[],accounts=[],taxPayments=[],orderNotes=[]} = input;
  const scope = scopeFor(selection,today);
  const owners = ownership(db,archiveApi,selection);
  const sheets = new Map();
  const start = (key,columns) => (sheets.set(key,[columns]),sheets.get(key));
  const ps = start('Общая сводка',['Показатель','Значение']);
  ps.push(['Дата начала',scope.from],['Дата окончания',scope.through],['Организации',owners.scope.map(row=>row.name).join(' · ') || null],
    ['Площадка',markets[scope.market] || 'Все'],['Схема',scope.scheme==='ALL' ? 'Все' : scope.scheme],
    ['Режим',selection.archive ? 'Архивные организации' : 'Действующие организации'],
    ['Пустые ячейки','Источник не подтвердил значение; не считайте пустые ячейки нулём.'],
    ['Заказы и статусы','Дата оформления заказа. Не путать с датой выкупа, отмены, или денежной операции.'],
    ['Снимки остатков','Включены только известные снимки внутри периода. Остатки прошлых дней не восстанавливаются по текущему остатку.'],
    ['Финансовые суммы','Полные месяцы взяты из реестра; в неполных месяцах только сверенные датированные строки. Месячные суммы не делятся пропорционально дням.'],
    ['Операции организации','Если площадка или схема выбраны, корпоративные журналы без разбивки по площадке не выгружаются. Атрибуция к конкретной организации выполняется только по явной связи.'],
    ['Архив','В текущей выгрузке архивный лист содержит только перечень, без операций. Для операций откройте выгрузку из архива.']);
  for (const note of new Set(orderNotes.filter(Boolean))) ps.push(['Покрытие заказов',note]);
  for (const [label,key] of [['Заказы','orders'],['Выкупы','boughtUnits'],['Отмены до отгрузки','cancelledBeforeDispatch'],
    ['Возвраты после выкупа','returnedAfterBuyout']]) {
    const selected = orders.filter(row=>owners.has(row.org) && scope.matchDay(row.date) &&
      (scope.market==='ALL' || marketplaceMarket(row.market)===scope.market));
    const known=selected.map(row=>observed(row.totals?.[key])).filter(Number.isFinite);
    // Daily cabinet-level order counts may refer to a cross-cabinet order. Do not
    // sum orders to claim unique counts; detail remains in the Orders sheet.
    if (key!=='orders') ps.push([label+' · сумма по доступным строкам, шт.',known.length ? known.reduce((a,b)=>a+b,0) : null]);
  }
  const organizations=start('Организации',['Организация','Статус']);
  for (const row of owners.scope) organizations.push([row.name,selection.archive ? 'Архив' : 'Действующая']);
  const archive=start('Архивные организации',['Организация','Статус']);
  for (const row of owners.archived) {
    if (!selection.archive || owners.has(row.key)) archive.push([row.name,'Архив']);
  }
  const marketplace=start('Маркетплейсы',['Площадка','Организация','Кабинет','Начало','Окончание','Статус записи']);
  const wantMarket = value=>Boolean(markets[marketplaceMarket(value)] && (scope.market==='ALL' || marketplaceMarket(value)===scope.market));
  for (const row of list(input.connections)) {
    if (!owners.has(row.org) || !wantMarket(row.market) || (month(row.start) && row.start>scope.through.slice(0,7)) ||
        (month(row.end) && row.end<scope.from.slice(0,7))) continue;
    marketplace.push([markets[marketplaceMarket(row.market)],owners.currentLabel(row.org),row.label || null,month(row.start),month(row.end),
      row.archived ? 'Архивный кабинет' : 'Зарегистрирован']);
  }

  const orderSheet=start('Заказы',['Дата заказа','Организация','Площадка','Кабинет','Заказы в кабинете','Товаров, шт.','Полнота']);
  const buyout=start('Выкупы',statusHead);
  const cancel=start('Отмены',[...statusHead,'Основание']);
  const returns=start('Возвраты',statusHead);
  const reasons=start('Причины возвратов',['С','По','Организация','Площадка','Артикул','Причина','Количество, шт.','Основание']);
  const stock=start('Остатки товаров',['Дата снимка','Организация','Площадка','Кабинет','Склад','Артикул','SKU','Размер','Количество, шт.']);
  const transit=start('Товары в пути',['Дата снимка','Организация','Площадка','Кабинет','Склад','Артикул','SKU','Размер','К клиенту, шт.','Возврат, шт.']);
  const prices=start('Цены и скидки',['Дата заказа','Организация','Площадка','Кабинет','Сумма по цене продавца, ₽',
    'Сумма по цене покупателя, ₽','Разница, ₽','Полнота']);
  const orderCheck=(row,field) => observed(row.totals?.[field]);
  for (const row of orders) {
    if (!owners.has(row.org) || !wantMarket(row.market) || !scope.matchDay(row.date)) continue;
    const prefix=[row.date,owners.currentLabel(row.org),markets[marketplaceMarket(row.market)],String(row.store ?? '')];
    const rowMark = (...fields)=>mark(fields.some(key=>orderCheck(row,key)!=null) ? 1 : null,
      fields.some(key=>orderCheck(row,key)==null || row.totals[key]?.partial));
    const add=(sheet,fields,extra=[])=>{
      const values=fields.map(key=>orderCheck(row,key));
      if (values.some(value=>value!=null)) sheet.push([...prefix,...values,rowMark(...fields),...extra]);
    };
    add(orderSheet,['orders','orderedUnits']);
    add(buyout,['boughtUnits','boughtBuyerRub']);
    add(cancel,['cancelledBeforeDispatch','cancelledBeforeDispatchBuyerRub'],['Подтверждённая отмена до отгрузки']);
    add(returns,['returnedAfterBuyout','returnedAfterBuyoutBuyerRub']);
    add(prices,['orderedSellerRub','orderedBuyerRub','marketplaceDiscountRub']);
  }
  for (const account of accounts) {
    if (!owners.has(account.org) || !wantMarket(account.market)) continue;
    const header=[owners.currentLabel(account.org),markets[marketplaceMarket(account.market)],String(account.store ?? '')];
    if (scope.scheme!=='FBS' && account.fboApplicable!==false && scope.matchDay(account.stockDay)) {
      for (const row of list(account.stock)) {
        const common=[account.stockDay,...header,row.warehouse,row.art ?? row.sku,String(row.sku ?? ''),row.size];
        const quantity=number(row.qty), to=number(row.inWayToClient), back=number(row.inWayFromClient ?? (marketplaceMarket(account.market)==='WB' ? row.way : null));
        if (quantity!=null && (!row.transitByCabinet || row.warehouse)) stock.push([...common,quantity]);
        if ((to!=null || back!=null) && (!row.transitByCabinet || !row.warehouse)) transit.push([...common,to,back]);
      }
    }
    const seen = new Set();
    for (const row of list(account.orders)) {
      if (!scope.matchDay(row.date) || (scope.scheme!=='ALL' && marketplaceOrderScheme(row.scheme)!==scope.scheme)) continue;
      const cancellation=exactText(row.recon?.cancelReason);
      if (cancellation) {
        const dedup=[row.date,row.id,row.recon?.orderId,row.sku,cancellation].join('|');
        if (!seen.has(dedup)) {
          seen.add(dedup);
          cancel.push([row.date,...header,null,null,'Причина из API',cancellation]);
        }
      }
      // Return quantities and reason coverage are reconciled on the finance
      // source below. Do not duplicate them using raw API order-line copies.
    }
  }

  const ledger = {
    commission:start('Комиссии',financeHead), logistics:start('Логистика',financeHead), advertising:start('Реклама',financeHead),
    cost:start('Себестоимость',financeHead), netProfit:start('Прибыль',financeHead), expectedPayout:start('Выплаты',financeHead)
  };
  for (const row of finance) {
    const matchOrg=owners.has(row.org);
    if (!matchOrg || !wantMarket(row.market) || !scope.matchesRange(row.from,row.through)) continue;
    const prefix=[row.from,row.through,owners.currentLabel(row.org),markets[marketplaceMarket(row.market)],row.scheme || null];
    const basis=row.basis || 'Реестр';
    for (const [field,sheet] of Object.entries(ledger)) {
      const val=number(row.metric?.[field]);
      const partial=Boolean(row.metric?.fieldPartial?.[field]);
      if (val!=null && (val!==0 || !partial)) sheet.push([...prefix,val,basis,mark(val,partial)]);
    }
    for (const reason of list(row.reasons)) {
      const qty=number(reason.qty ?? reason.quantity);
      if (reason.reason && qty>0) reasons.push([row.from,row.through,prefix[2],prefix[3],reason.art,reason.reason,qty,basis]);
    }
  }

  const tax=start('Налоги',['Начало','Конец','Организация','Вид','Основание','Сумма, ₽']);
  const dds=start('ДДС',['Дата','Организация','Счёт/Касса','Статья','Валюта','Сумма']);
  const payroll=start('Зарплаты',['Дата','Организация','Сотрудник','Операция','Валюта','Сумма']);
  const expenses=start('Расходы',['Начало','Конец','Организация','Статья','Валюта','Сумма']);
  const debts=start('Задолженности',['Дата','Организация','Категория','Вид','Валюта','Сумма']);
  if (scope.marketScope) {
    const cash=new Map(list(db.cashWallets).map(row=>[row.id,row]));
    const walletOwner = wallet => owners.currentLabel(wallet) ? wallet : cash.get(wallet)?.org ?? cash.get(wallet)?.orgId ?? cash.get(wallet)?.owner;
    const permitUnassigned = !owners.organizationScoped && !selection.archive;
    const who = value=>owners.has(value) ? owners.currentLabel(value) :
      (!value && permitUnassigned ? 'Не распределено' : null);
    const orgsByStaff=new Map(list(db.erp?.staffList).map(row=>[row.name,row.org ?? row.orgId]));
    const contractorOrg=new Map(list(db.erp?.contractors).map(row=>[row.name,row.org ?? row.orgId]));
    for (const row of list(db.dds)) {
      const date=day(input.ddsDate?.(row) || row.date);
      const owner=who(row.org || row.orgId || walletOwner(row.wal));
      const amount=number(row.amt);
      if (owner && scope.matchDay(date) && amount!=null) dds.push([date,owner,
        cash.get(row.wal)?.name || owners.currentLabel(row.wal),row.cat,row.cur || cash.get(row.wal)?.cur || (owners.has(row.wal) ? 'RUB' : null),amount]);
    }
    for (const row of list(db.erp?.payrollOps)) {
      const owner=who(row.org || orgsByStaff.get(row.emp) || walletOwner(row.walletId));
      if (owner && scope.matchDay(row.date) && number(row.amt)!=null) payroll.push([day(row.date),owner,row.emp,row.kind,row.cur,number(row.amt)]);
    }
    for (const row of list(db.expenses)) {
      const period=month(row.per ?? row.yr+'-'+String(row.mo ?? '').padStart(2,'0'));
      const owner=who(row.org);
      if (owner && scope.full(period) && number(row.amt)!=null) expenses.push([period+'-01',endOfMonth(period),owner,row.cat,row.cur,number(row.amt)]);
    }
    for (const row of list(db.taxes)) {
      const per=month(row.per);
      const q = /^[1-4]$/.test(String(row.kv ?? '')) ? +row.kv : null;
      const first=per || (q && /^\d{4}$/.test(row.yr) ? row.yr+'-'+String((q-1)*3+1).padStart(2,'0') : null);
      const last=per || (first ? row.yr+'-'+String(q*3).padStart(2,'0') : null);
      const owner=who(row.org);
      if (owner && first && scope.matchesRange(first+'-01',endOfMonth(last))) {
        const amount=number(per ? row.mSum ?? row.amt : row.amt);
        if (amount!=null) tax.push([first+'-01',endOfMonth(last),owner,row.type,'Начислено',amount]);
      }
    }
    for (const row of taxPayments) {
      const owner=who(row.org || walletOwner(row.wallet));
      if (owner && scope.matchDay(row.date) && Number.isSafeInteger(row.cents)) {
        tax.push([day(row.date),day(row.date),owner,'Налоговые движения ДДС','Оплата (возврат со знаком минус)',-row.cents/100]);
      }
    }
    for (const row of list(db.erp?.taxDebts)) {
      const owner=who(row.org);
      const date=day(row.date) || (/^\d{4}$/.test(String(row.yr ?? '')) ? row.yr+'-01-01' : '2026-01-01');
      const amount=number(row.debt ?? row.amt ?? row.amount ?? row.balance ?? row.sum);
      if (owner && scope.matchDay(date) && amount!=null) debts.push([date,owner,'Налоговое входящее сальдо',row.tax,'RUB',amount]);
    }
    for (const row of list(db.erp?.contractorOps)) {
      const owner=who(row.org || contractorOrg.get(row.ctr));
      const amount=number(row.amt);
      if (owner && scope.matchDay(row.date) && amount!=null) debts.push([day(row.date),owner,'Операция взаиморасчётов (не сальдо)',row.kind,row.cur,amount]);
    }
  }
  if (registered.size!==sheets.size || [...registered].some(key=>!sheets.has(key))) throw new Error('Неполный состав XLSX.');
  return new Map([...registered].map(sheet=>[sheet,noteRows(sheets.get(sheet)).map(row=>row.map(cell))]));
}

export function makeWorkbook(XLSX,sheets) {
  const book=XLSX.utils.book_new();
  for (const [label,rows] of sheets) {
    if (rows.length>1048576) throw new Error('В листе «'+label+'» слишком много строк. Сократите период выгрузки.');
    const sheet=XLSX.utils.aoa_to_sheet(rows);
    sheet['!cols']=rows[0].map(label=>({wch:Math.max(15,Math.min(36,label.length+4))}));
    XLSX.utils.book_append_sheet(book,sheet,label);
  }
  return book;
}

function readScope(app,opts) {
  const filter = id=>app.document?.getElementById(id)?.value || 'ALL';
  const dateOverride = ['from','through','year','month'].some(key=>Object.hasOwn(opts,key));
  const range = dateOverride ? {} : app.skosSummaryPeriod?.view?.range;
  return {year:filter('f-yr'),month:filter('f-mo'),org:opts.archive ? 'ALL' : filter('f-org'),market:filter('f-mp'),
    scheme:filter('market-scheme'),...(range || {}),...opts};
}

function financeSources(app,db,scope,owners,archiveMode) {
  const quant = app.skosReportQuantities;
  const reportPeriod=app.reportPeriod || (row=>row.per || row.yr+'-'+row.mo);
  const links=new Map();
  for (const item of list(db.itemSales)) {
    const id = quant?.reportId(item);
    if (!id) continue;
    if (!links.has(id)) links.set(id,[]);
    links.get(id).push(item);
  }
  const ordinaryReports=list(db.reports).filter(row=>scope.monthMatch(reportPeriod(row)) && owners.has(row.org));
  const canonical=archiveMode ? ordinaryReports.map(report=>({report})) : list(app.summarySoldGoodsReports?.())
    .filter(row=>row?.report && scope.monthMatch(reportPeriod(row.report)) && owners.has(row.report.org));
  // Accept monthly totals only when the whole source month is within selection.
  // Read the same market/month registry as the dashboard, not summed raw lines.
  const sourceRows = new Map(), reasonRows = [], slices = new Map();
  for (const {report,sales} of canonical) {
    const p = reportPeriod(report), market=marketplaceMarket(report.mp);
    if (!markets[market] || (scope.market!=='ALL' && market!==scope.market)) continue;
    const scheme=marketplaceOrderScheme(report.scheme);
    if (scope.scheme!=='ALL' && scope.scheme!==scheme) continue;
    const org=owners.currentLabel(report.org);
    if (!org) continue;
    if (scope.full(p)) sourceRows.set(JSON.stringify([p,org,market]),{p,org,market});
    const rows = links.get(String(report.id)) || [];
    if (!quant || !p) continue;
    if (!scope.full(p) && !archiveMode && sales && rows.length) {
      const from=scope.from>p+'-01' ? scope.from : p+'-01';
      const through=scope.through<endOfMonth(p) ? scope.through : endOfMonth(p);
      const key=JSON.stringify([from,through,org,market,scope.scheme]);
      if (!slices.has(key)) slices.set(key,{from,through,org,market,scheme:scope.scheme,entries:[]});
      const quantity=quant.readReport(report,rows);
      slices.get(key).entries.push({items:rows,through:day(report.financeThrough),
        partial:Boolean(report.partialDetails?.length || report.apiEdited),registry:Boolean(app.isPriorityFinanceRegistryReport?.(report)),
        totals:{period:p,netRevenue:fromCents(sales.net),grossSales:fromCents(sales.gross),returns:fromCents(sales.returned),
          marketplaceExpenses:sales.feesIncomplete ? null : fromCents(sales.fees),logistics:fromCents(sales.log),
          advertising:fromCents(sales.ads),commission:fromCents(sales.commission),marketplaceServiceGroup:fromCents(sales.commissionServices),
          expectedPayout:fromCents(sales.payout),sold:quantity.sold,returned:quantity.returned,
          soldPartial:quantity.soldPartial,returnedPartial:quantity.returnedPartial,expenseSign:sales.expenseSign}});
    }
    if (scope.full(p) && !archiveMode) {
      const byReason=quant.returnReasons.forReport(report,rows);
      if (byReason.length) reasonRows.push({from:p+'-01',through:endOfMonth(p),org,market,scheme,
        basis:'Причины из финотчёта (по месяцу)',reasons:byReason});
    } else {
      const opDay = value=>day(app.marketplaceFinanceScope?.localDay?.(value) || value);
      for (const item of rows) {
        const d=opDay(item.operationDate);
        if (!scope.matchDay(d)) continue;
        const byReason=quant.returnReasons.forItem(item);
        if (!byReason.length) continue;
        reasonRows.push({from:d,through:d,org,market,scheme,basis:archiveMode ?
          'Датированная строка архива (без сверки перекрытий)' : 'Датированная строка финотчёта',
          reasons:byReason.map(reason=>({...reason,art:item.art}))});
      }
    }
  }
  const finance=[];
  const readers=new Map();
  for (const {entries,...slice} of slices.values()) {
    const result = summaryDatedFinancials(entries,slice,{companyCosts:false,coverageMissing:true});
    // These are market-level, dated records; do not present incomplete
    // allocations or hypothetical payout/profit as actual accounting.
    finance.push({...slice,metric:{commission:result.commission,logistics:result.logistics,advertising:result.advertising,
      fieldPartial:result.fieldPartial},basis:'Сверенные датированные строки; неполное покрытие'});
  }
  const sources = [...sourceRows.values()];
  for (const {p,org,market} of sources) {
    const [year,mo]=p.split('-');
    const fullScope={org,market,scheme:scope.scheme,year,month:mo,mode:db.mode || 'FULL',...(archiveMode ? {includeArchived:true} : {})};
    const id=JSON.stringify([org,market]);
    if (!readers.has(id)) readers.set(id,(archiveMode ? app.createExecutiveFinanceReader : app.createSummaryFinanceReader)?.(fullScope));
    const data=readers.get(id)?.(fullScope);
    if (!data || (!data.stats?.reports?.length && data.coverage?.empty)) continue;
    const base=app.skosSummaryPeriod?.summaryFinancials?.(data.metric,data.coverage,
      {value:data.metric?.expectedPayout,partial:data.metric?.payoutPartial}) || data.metric;
    if (!base) continue;
    finance.push({from:p+'-01',through:endOfMonth(p),org,market,scheme:scope.scheme==='ALL' ? null : scope.scheme,
      basis:archiveMode ? 'Реестр архива (полный месяц)' : 'Реестр сводки (полный месяц)',metric:base});
  }
  return [...finance,...reasonRows];
}

export async function exportSkosWorkbook(app,opts={},load=getExcelLibrary) {
  const db=app.db;
  if (!db || app.canViewSkosCloud?.()===false) throw new Error('Откройте сеанс SKOS, чтобы скачать отчёт.');
  const selection=readScope(app,opts);
  const today=app.today();
  const scope=scopeFor(selection,today);
  const archiveApi=app.skosOrganizationArchive;
  const owner=ownership(db,archiveApi,selection);
  const groups=owner.scope;
  const marketFilter=scope.market;
  const accounts=Object.values(normalizeMarketplaceOrderCache(db.erp?.marketplaceApi?.accounts || {},
    marketplaceOrgResolver(list(db.orgs)),{recoverSeparateDates:true}));
  // Use one query per scoped legal entity. A query with org ALL includes closed
  // entities in legacy cache; it also makes cross-scope coverage misleading.
  const evidence=groups.map(group=>app.marketplaceOrderReconciliation?.({year:scope.year,month:scope.month,
    org:group.name,market:marketFilter,scheme:scope.scheme,from:scope.from,through:scope.through,includeRows:true,
    summaryRead:!selection.archive})).filter(Boolean);
  const orders=evidence.flatMap(row=>list(row.rows));
  const notes=[...new Set(evidence.flatMap(row=>list(row.coverage?.notes)))];
  const sheets=makeWorkbookSheets({db,today,selection,archiveApi,orders,accounts,orderNotes:notes,
    finance:financeSources(app,db,scope,owner,Boolean(selection.archive)),connections:app.marketplaceFinanceConnections?.(),
    taxPayments:app.recordedTaxCashMovements?.(),ddsDate:app.ddsOperationDate});
  const XLSX=await load();
  const book=makeWorkbook(XLSX,sheets);
  const file='SKOS-'+(selection.archive ? 'архив-' : '')+scope.from+'_'+scope.through+'.xlsx';
  XLSX.writeFile(book,file,{compression:true,bookType:'xlsx'});
  return {file,sheetCount:book.SheetNames.length};
}

if (typeof window!=='undefined') {
  window.skosExportWorkbook = async (options={})=>{
    try {
      return await exportSkosWorkbook(window,options);
    } catch (error) {
      window.showToastProgress?.('Excel: '+(error instanceof Error ? error.message : 'не удалось создать файл.'),5000);
      return null;
    }
  };
}
