import {accountKey, funnel, marketplaceAccountInScope, marketplaceMarket, marketplaceOrderScheme, marketplaceOrgResolver,
  marketNames, normalizeMarketplaceOrderCache, number, reportStock, shiftDays, startDate, sum, tracking, wbTransactionSummary}
  from './marketplace-operations.mjs?v=20261218-summary-saved-orders';
import {createMarketplaceBuyoutLoader,createMarketplaceMonthLoader,isTemporaryMarketplaceError,marketplacePauseUntil,marketplaceWorker,testMarketplaceConnection,testMarketplaceFinance}
  from './marketplace-api.mjs?v=20261222-return-reasons';
import {historyFunnelInputs,planBuyoutHistory,summarizeMarketplaceBuyoutArchive}
  from './marketplace-buyout-history.mjs?v=20261220-operating-profit';
import {reconcileMarketplaceOrders} from './marketplace-order-reconciliation.mjs?v=20261222-return-reasons';
import {defaultMarketplaceMonth,inactiveMarketplaceMonth,isMarketplaceMonth,marketplaceMonthInPeriod,marketplaceOrderCoverage,marketplaceSyncPeriod,ozonFinanceSourceVersion,planMarketplaceFinanceMonths,planMarketplaceMonths,recentStart,syncedMonthRanges,wbAvailableFrom,yandexFinanceSourceVersion,yandexOrderSourceVersion}
  from './marketplace-months.mjs?v=20261220-order-ranges';
import {auditOzonFinanceMonth,loadOzonOrderReturns,ozonBalanceSourceVersion,readOzonBalanceDetails,readOzonFinanceTable}
  from './marketplace-ozon-finance.mjs?v=20261222-return-reasons';
import {createWbStatusLoader,wbFbsArchiveBoundary,wbStatusSourceVersion} from './marketplace-wb-status.mjs?v=20261222-return-reasons';

import {downloadYandexFinanceFile,readWbFinanceMonth,readYandexBusinessCampaigns,readYandexFinanceStatus,readYandexReportIdentity,readYandexReportOrderStores,requestYandexFinanceMonth}
  from './marketplace-finance-sources.mjs?v=20261212-ym-sellers';
import {wbFinanceTable} from './marketplace-finance-tables.mjs?v=20261211-finance';
import {summarizeYandexPayments,yandexPaymentSellers} from './marketplace-yandex-payments.mjs?v=20261220-summary-kernel';
import {yandexServicesTable} from './marketplace-yandex-services.mjs?v=20261220-summary-kernel';
import {planFinanceReportImport,reconcileFinanceReport} from './marketplace-finance-reports.mjs?v=20261220-summary-kernel';
import {buildPayoutReconciliation} from './summary-reconciliation-payouts.mjs?v=20261217-ozon-balance';

import {collectionStart,collectionSize,collectionCandidates,collectionIdentity,approvedCollection,
  startsInCollectionPeriod} from './marketplace-collection-scope.mjs?v=dot-review-2';

const {esc,fmtReportRub:rub} = window;
const select = (field,value,label)=>`<option value="${esc(field)}" ${field===value ? 'selected' : ''}>${esc(label)}</option>`;
const qty = new Intl.NumberFormat('ru-RU');
const decimal = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1});
const percent = new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1});
const display = (n,format)=>n==null ? '—' : format(n);
const integer = n=>qty.format(n);
const fraction = n=>percent.format(n);
const amount = n=>rub(n);
const settingsKey = 'skos_private_marketplace_settings_v1';
const financeIssuesKey = 'skos_marketplace_finance_issues';
const syncResultsKey = 'skos_marketplace_sync_results';
const accessIssuesKey = 'skos_marketplace_access_issues';
let demo = null, demoAbc = null, syncing = false;
let queue = null, queueView = {}, refreshQueueDialog = () => {};
let accessRevision = 0;
const temporaryRetryDelay = 300000;
const marketplaceQueueLock = 'skos-marketplace-sync';
const autoSyncEnabledKey = 'skos_marketplace_auto_sync';
const autoSyncScheduleKey = 'skos_marketplace_auto_schedule_v3';
const autoSyncRetryDelay = 15*60*1000;
let autoStarting = false, marketplaceSettingsBusy = ()=>false;
let buyoutRun = null, buyoutNotice = '', buyoutIssues = [], buyoutStatusScope = '';
const buyoutScopeKey = ({year,month,org,market,shop,scheme}) => JSON.stringify([year,month,org,market,shop,scheme]);
const rollingOrderStart = today=>shiftDays(today,-90);

function automaticSyncEnabled() {
  try { return localStorage.getItem(autoSyncEnabledKey)!=='off'; }
  catch { return false; }
}
function automaticSyncDue() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(autoSyncScheduleKey)); } catch {}
  return saved?.lastApiSyncDate!==window.today() || (saved.retryAt>0 && saved.retryAt<=Date.now());
}
function rememberAutomaticSync(retryAt = 0, day = window.today()) {
  try { localStorage.setItem(autoSyncScheduleKey,JSON.stringify({lastApiSyncDate:day,retryAt})); } catch {}
}
function withMarketplaceQueue(work,onBusy) {
  return navigator.locks ? navigator.locks.request(marketplaceQueueLock,{ifAvailable:true},lock=>
    lock ? work() : onBusy?.()) : work();
}
const requestTiming = {
  read(key) {
    try { return Number(localStorage.getItem('skos_marketplace_timing_'+key)) || 0; }
    catch { return 0; }
  },
  write(key,until) {
    try { localStorage.setItem('skos_marketplace_timing_'+key,String(until)); } catch {}
  }
};
const marketplaceRequestDependencies = {timing:requestTiming,onAccess:recordMarketplaceAccess};
let scopeStock = window.loadViewFilter('marketplace-stock-filters',{});
let scheme = window.loadViewFilter('marketplace-api-scheme','ALL');
if (!['ALL','FBO','FBS'].includes(scheme)) scheme = 'ALL';

function getSettings() {
  try {
    const settings = JSON.parse(localStorage.getItem(settingsKey));
    if (settings && Array.isArray(settings.accounts)) return settings;
  } catch {}
  return {proxy:'',relayKey:'',pause:2000,accounts:[]};
}
const live = ()=>window.db.erp?.marketplaceApi || {};
const canManage = ()=>window.isSkosCloudOwner?.() === true;
const data = ()=>demo && canManage() ? demo : Object.values(nativeMarketplaceAccounts());
const isDemo = ()=>demo && canManage();
const names = ()=>new Map((window.db.orgs || []).map(row=>[row.id,window.directoryRecordView(row).dirLabel || row.name]));
const orgName = id=>names().get(id) || id;
const stockRoot = document.getElementById('tab-fbo');

const managedConnections = settings => {
  const fallback = settings.accounts.map(({token,...account})=>account);
  const configured = window.db.erp?.marketplaceConnections;
  return Array.isArray(configured) ? configured : fallback;
};
const tokenOf = (settings, connection) => settings.accounts.find(row=>accountKey(row)===accountKey(connection))?.token || '';
const marketplaceCabinetId = account=>account.market==='OZON' ? account.client || account.store : account.store;
const marketplaceCabinetIdLabel = {OZON:'Client ID',YM:'Campaign ID'};
const comparableCabinetId = account=>String(marketplaceCabinetId(account) || '').trim().replace(/^0+(?=\d)/,'');
function connectionReadiness(settings,account) {
  if (account.archived) return 'Архивный';
  if (!tokenOf(settings,account)) return 'Добавьте ключ API на этом устройстве';
  if (account.paused) return 'На паузе';
  if (!marketplaceWorker(settings,account.market)) return 'Настройте Worker';
  return '';
}
const activeArchiveOrg = owner=>window.skosOrganizationArchive?.isActive(owner)!==false;
const activeAccounts = settings => managedConnections(settings)
  .filter(row=>!row.archived && !row.paused && activeArchiveOrg(row.org) && tokenOf(settings,row))
  .map(row=>({...row,token:tokenOf(settings,row)}));

function readAccessIssues() {
  try { return JSON.parse(localStorage.getItem(accessIssuesKey)) || {}; }
  catch { return {}; }
}

const sameRelay = (a,b)=>a?.proxy===b?.proxy && a?.relayKey===b?.relayKey;

function recordMarketplaceAccess(account,operation,relay,error) {
  try {
    if (!canManage() || isDemo()) return;
    const key = accountKey(account), all = readAccessIssues(), issues = all[key] || {};
    const previous = issues[operation];
    if (!error && !previous) return;
    const settings = getSettings();
    if (!account.token || account.token!==tokenOf(settings,account)) return;
    if (!sameRelay(relay,marketplaceWorker(settings,account.market)) &&
        !sameRelay(relay,marketplaceWorker(settings,'OZON'))) return;
    if (error) {
      if (previous?.source===error.accessSource && previous.status===error.status) return;
      issues[operation] = {source:error.accessSource,status:error.status};
      all[key] = issues;
    } else {
      delete issues[operation];
      if (!Object.keys(issues).length) delete all[key];
    }
    localStorage.setItem(accessIssuesKey,JSON.stringify(all));
    accessRevision++;
    updateStatus();
    refreshQueueDialog();
  } catch {}
}

function displayAccessIssue(issues) {
  const priority = {worker:0,origin:1,marketplace:2,unknown:3};
  const first = Object.entries(issues || {}).sort(([,a],[,b])=>
    (priority[a.source] ?? 4)-(priority[b.source] ?? 4) || a.status-b.status)[0];
  if (!first) return null;
  const [operation,{source,status}] = first;
  const label = source==='worker' ? 'Ключ Worker отклонён' :
    source==='origin' ? 'Адрес сайта запрещён в Worker' :
    source==='marketplace' && status===401 ? 'Ключ кабинета отклонён' :
    source==='marketplace' && status===403 ? 'Доступ к методу отклонён' : 'Ошибка доступа к API';
  return {label,detail:operation+' · HTTP '+status};
}
function inactiveCabinetMonth(account, today) {
  const key = accountKey(account);
  const api = live();
  const checks = api.financeChecks?.[key];
  if (!checks) return '';
  const period = inactiveMarketplaceMonth(account,checks,api.accounts?.[key],today);
  if (!period) return '';
  const org = window.db.orgs.find(row=>row.id===account.org)?.name;
  const lastReport = (window.db.reports || []).reduce((last,report)=>{
    if (report.org!==org || report.mp!==account.market || (report.marketplaceShop && report.marketplaceShop!==key)) return last;
    const month = window.reportPeriod(report);
    return month>last ? month : last;
  },'');
  return lastReport ? inactiveMarketplaceMonth(account,checks,api.accounts?.[key],today,lastReport) : period;
}

function marketplaceQueueAccounts(accounts, today, selectedMonth) {
  if (selectedMonth) return accounts;
  return accounts.map(account=>{
    const end = inactiveCabinetMonth(account,today);
    return end ? {...account,syncTo:end,inferredInactive:true} : account;
  });
}
const candidatesForCollection = settings => collectionCandidates(managedConnections(settings),
  org=>window.skosOrganizationArchive?.collectionOrgKey(org) || '');
const collectionScope = settings => approvedCollection(candidatesForCollection(settings));
const inCollection = (account,scope) => Boolean(scope?.has(collectionIdentity(account)));

window.marketplaceShopsFor = (org,market,includeArchived = false) => {
  const ids = new Set(window.directoryRows('orgs').filter(row=>row.name===org || row.id===org).map(row=>row.id));
  return managedConnections({accounts:[]}).filter(row=>ids.has(row.org) && row.market===market &&
    (includeArchived || !row.archived)).map(row=>({id:accountKey(row),name:row.name || marketNames[row.market]}));
};

window.refreshMarketplaceShopSelectors = () => {
  for (const prefix of ['up','mn']) {
    const shop = document.getElementById(prefix+'-shop');
    const org = document.getElementById(prefix+'-org').value;
    const market = document.getElementById(prefix+'-mp').value;
    const current = shop.value;
    const choices = window.marketplaceShopsFor(org,market);
    shop.replaceChildren(new Option('Общий отчёт',''),...choices.map(row=>new Option(row.name,row.id)));
    shop.value = choices.some(row=>row.id===current) ? current : '';
    shop.closest('[data-market-shop-field]').hidden = !choices.length;
  }
};
document.addEventListener('change',event=>{
  if (/^(up|mn)-(org|mp)$/.test(event.target.id)) window.refreshMarketplaceShopSelectors();
});

function updateStatus() {
  const status = document.getElementById('skos-api-status');
  if (syncing && canManage()) {
    const text = queue?.rolling ? 'API · обновление' : queueView.compact || 'API · очередь';
    if (status.textContent!==text) status.textContent = text;
    status.title = queueView.detail || queueView.last || '';
    status.className = 'badge '+(window.db.tab==='dash' ? 'badge-blue' : 'badge-amber');
    return;
  }
  status.removeAttribute('title');
  const accounts = Object.values(live().accounts || {});
  const settings = canManage() ? getSettings() : null;
  const configured = settings ? activeAccounts(settings).filter(account=>marketplaceWorker(settings,account.market)) : [];
  const issues = configured.length ? readAccessIssues() : {};
  const errors = isDemo() ? 0 : configured.filter(account=>Object.keys(issues[accountKey(account)] || {}).length).length;
  status.textContent = isDemo() ? 'Демо API' : errors ? 'API · ошибки доступа' : configured.length ? '● API подключено' :
    accounts.length ? 'API · данные из облака' :
    settings && managedConnections(settings).length ? 'API · нужна настройка' : '○ API не настроено';
  if (errors) {
    status.title = 'Ошибки доступа в кабинетах: '+errors+'. Подробности в «API настройки».';
  } else if (settings && accounts.length && !configured.length) {
    status.title = 'Сохранённые данные доступны. Для загрузки истории откройте SKOS в браузере, где настроены ключи API и Worker.';
  }
  status.className = 'badge '+(errors ? 'badge-amber' : configured.length && !isDemo() ? 'badge-green' : 'badge-blue');
}

function displayStockCost(stock,account,date,index) {
  const meta = window.resolveMarketplaceMeta(index,stock.bc || '', stock.art || stock.sku,stock.title,stock.size,
    account.market,date.slice(0,7));
  const color = window.marketVariantValue(meta.col) ||
    window.marketVariantValue(window.canonicalMarketVariant(stock.color,'color'));
  return {art:meta.art,title:meta.modelTitle,color,size:window.marketVariantValue(meta.siz),
    cost:meta.rub ?? (meta.usd || 0) * window.getAccountingRate(date.slice(0,7))};
}

function fboStockValue(accounts,date) {
  if (!accounts.length) return 0;
  if (accounts.some(row=>row?.stockDay!==date || !Array.isArray(row.stock))) return null;
  const index = window.buildSkuIndex(date.slice(0,7));
  let total = 0;
  for (const account of accounts) {
    for (const row of account.stock) {
      if (!row.qty) continue;
      const cost = displayStockCost(row,account,date,index).cost;
      if (!(cost>0) || !Number.isFinite(cost)) return null;
      total += row.qty*cost;
    }
  }
  return total;
}

function fboAccountsFor(date) {
  const {configured,accounts} = readFboAccounts(date);
  const registered = new Map(accounts);
  for (const account of configured) registered.set(accountKey(account),account);
  return [...registered].filter(([key,account])=>!account.archived &&
    marketplaceMonthInPeriod(account,date.slice(0,7)) && account.fboApplicable!==false &&
    accounts.get(key)?.fboApplicable!==false).map(([key])=>accounts.get(key));
}

window.marketplaceStockAsset = date => {
  if (!window.db.erp?.marketplaceStockInAssets) return 0;
  if (date!==window.today()) return window.marketplaceStockAssetHistory(date);
  return fboStockValue(fboAccountsFor(date),date);
};

const hasArchivedOrganizations = ()=>Boolean(window.skosOrganizationArchive?.archived(window.db).length);

window.marketplaceStockAssetHistory = date => {
  if (!window.db.erp?.marketplaceStockInAssets) return 0;
  const saved = live().stockValueMonths?.[date];
  // Old company-wide snapshots do not identify their contributing organizations.
  if (!hasArchivedOrganizations() && Number.isFinite(saved)) return saved;
  return fboStockValue(fboAccountsFor(date),date);
};

function sameDayFboCoverage(date) {
  const accounts = fboAccountsFor(date);
  const snapshots = accounts.filter(account=>account?.stockDay===date && Array.isArray(account.stock));
  const index = snapshots.length ? window.buildSkuIndex(date.slice(0,7)) : null;
  let value = 0, pricedQuantity = 0, snapshotQuantity = 0;
  for (const account of snapshots) {
    for (const item of account.stock) {
      const quantity = Number(item.qty);
      if (!(quantity>0) || !Number.isFinite(quantity)) continue;
      snapshotQuantity += quantity;
      const {cost} = displayStockCost(item,account,date,index);
      if (!(cost>0) || !Number.isFinite(cost)) continue;
      pricedQuantity += quantity;
      value += quantity*cost;
    }
  }
  const partial = snapshots.length!==accounts.length || pricedQuantity!==snapshotQuantity;
  return {value:snapshots.length && (!partial || pricedQuantity) && Number.isFinite(value) ? value : null,
    date,partial,snapshotAccounts:snapshots.length,totalAccounts:accounts.length,pricedQuantity,snapshotQuantity};
}

window.marketplaceStockAssetCoverage = date => {
  if (!window.db.erp?.marketplaceStockInAssets) return null;
  const saved = live().stockValueMonths || {};
  const days = new Set([date,...Object.keys(saved),
    ...Object.values(live().accounts || {}).map(account=>account?.stockDay)]);
  const requested = sameDayFboCoverage(date);
  for (const day of [...days].filter(day=>/^\d{4}-\d{2}-\d{2}$/.test(day) && day<=date).sort().reverse()) {
    if (!hasArchivedOrganizations() && Number.isFinite(saved[day])) {
      return {value:saved[day],date:day,partial:false,snapshotAccounts:null,totalAccounts:null,
        pricedQuantity:null,snapshotQuantity:null};
    }
    const coverage = day===date ? requested : sameDayFboCoverage(day);
    if (coverage.value!=null) return coverage;
  }
  return requested;
};

async function exportExcel(rows,name) {
  const {getExcelLibrary} = await import('./marketplace-excel.mjs?v=20261209-1');
  const {utils,writeFile} = await getExcelLibrary();
  const book = utils.book_new();
  const sheet = utils.aoa_to_sheet(rows);
  sheet['!cols'] = rows[0].map(label=>({wch:Math.max(17,label.length+3)}));
  utils.book_append_sheet(book,sheet,'FBO');
  writeFile(book,name+'.xlsx');
}

function marketplaceIdentity() {
  return (window.db.orgs || []).map(record=>{
    const history = record.directoryHistory;
    return {id:record.id,name:record.name,aliases:[history?.initial?.label,
      ...Object.values(history?.changes || {}).map(row=>row.label),...Object.values(history?.closed || {}).map(row=>row.label)]};
  });
}

let nativeAccountSnapshot;
function nativeMarketplaceAccounts() {
  const source = live().accounts;
  if (!source) return {};
  const identities = marketplaceIdentity(), organizationKey = JSON.stringify(identities);
  if (nativeAccountSnapshot?.source!==source || nativeAccountSnapshot.organizationKey!==organizationKey) {
    nativeAccountSnapshot = {source,organizationKey,accounts:normalizeMarketplaceOrderCache(source,
      marketplaceOrgResolver(identities),{recoverSeparateDates:true})};
  }
  return nativeAccountSnapshot.accounts;
}

function marketScope(scope, resolveOrg = marketplaceOrgResolver(marketplaceIdentity())) {
  return {...scope,scheme:marketplaceOrderScheme(scope.scheme || scheme),org:resolveOrg(scope.org) || 'ALL',
    orgIds:scope.orgIds || resolveOrg.group(scope.org),market:marketplaceMarket(scope.market || 'ALL')};
}

function summaryOrderIdentity(identities,records) {
  const rules = window.skosSummaryMarketplace;
  const native = marketplaceOrgResolver(identities);
  const legal = rules.legalEntities(identities);
  const ids = new Set(identities.map(row=>row.id).filter(Boolean));
  const legalIds = new Map();
  for (const id of ids) {
    const name = legal(id);
    if (!legalIds.has(name)) legalIds.set(name,new Set());
    legalIds.get(name).add(id);
  }
  const fields = (record,key)=>{
    if (!record || typeof record!=='object') return null;
    const stored = rules.shopParts(key) || rules.shopParts(record.marketplaceShop);
    const market = rules.recordMarketplace(record,'market') || stored?.[1];
    if (!market) return null;
    const org = record.org || stored?.[0];
    const rawStore = record.store || stored?.[2] || (market==='OZON' ? record.client ?? record.clientId :
      market==='YM' ? record.campaignId : '');
    const store = String(rawStore || '').trim();
    return {org,market,store:market==='WB' ? store : store.replace(/^0+(?=\d+$)/,'')};
  };
  const cabinets = new Map();
  const cabinet = ({org,market,store})=>accountKey({org:legal(org,market),market,store});
  for (const [key,record] of records) {
    const identity = fields(record,key);
    if (!identity) continue;
    const owner = native(identity.org);
    if (!ids.has(owner)) continue;
    const cabinetKey = cabinet(identity);
    if (!cabinets.has(cabinetKey)) cabinets.set(cabinetKey,new Set());
    cabinets.get(cabinetKey).add(owner);
  }

  const owner = (value,market)=>{
    const name = legal(value,market);
    const direct = native(value);
    const group = legalIds.get(name);
    return ids.has(direct) ? direct : group?.size===1 ? group.values().next().value : name || direct;
  };
  const account = (record,key='')=>{
    const identity = fields(record,key);
    if (!identity) return null;
    let org = owner(identity.org,identity.market);
    if (!org) return null;
    if (!ids.has(org)) {
      const matching = cabinets.get(cabinet(identity));
      if (matching?.size>1) return null;
      if (matching?.size===1) org = matching.values().next().value;
    }
    const {market,store} = identity;
    return org===record.org && market===record.market && store===(record.store || '') ? record : {...record,org,market,store};
  };
  const scope = requested=>{
    const market = rules.normalizeMarketplace(requested.market || 'ALL') || marketplaceMarket(requested.market);
    const name = legal(requested.org,market);
    const direct = native(requested.org);
    const exactId = ids.has(direct) && String(direct)===String(requested.org);
    const group = exactId ? undefined : legalIds.get(name);
    const org = (group?.size>1 ? name : owner(requested.org,market)) || 'ALL';
    const orgIds = requested.orgIds?.map(id=>owner(id,market)) || (group?.size>1 ? [...group] : undefined);
    const shopParts = rules.shopParts(requested.shop);
    const shop = shopParts && account({org:shopParts[0],market:shopParts[1],store:shopParts[2]},requested.shop);
    return {...requested,market,org,orgIds,shop:shop ? accountKey(shop) : requested.shop,
      scheme:marketplaceOrderScheme(requested.scheme || scheme)};
  };
  return {account,scope};
}

function summaryOrderAccounts(entries,identity) {
  return Object.fromEntries(Object.entries(entries || {}).flatMap(([key,record])=>{
    const account = identity.account(record,key);
    return account ? [[key,account]] : [];
  }));
}

const activeOrganizationAccounts = (entries,allowed)=>Object.fromEntries(
  Object.entries(entries || {}).filter(([,row])=>row && allowed(row.org)));

function readFboAccounts(date,withOrders=false) {
  const saved = live().accounts || {};
  const connections = managedConnections(getSettings());
  const identity = summaryOrderIdentity(marketplaceIdentity(),[
    ...connections.map(record=>['',record]),...Object.entries(saved)
  ]);
  const active = window.skosOrganizationArchive?.predicate(window.db)?.isActive || (()=>true);
  const configured = connections.map(record=>identity.account(record)).filter(row=>row && active(row.org));
  const inputs = activeOrganizationAccounts(summaryOrderAccounts(saved,identity),active);
  const primary = new Map();
  const snapshots = new Map();
  // One cabinet can have a current account key and older labels in the saved cache.
  for (const [storedKey,account] of Object.entries(inputs)) {
    const key = accountKey(account);
    if (!primary.has(key) || key===storedKey) primary.set(key,account);
    if (!Array.isArray(account.stock) || !/^\d{4}-\d{2}-\d{2}$/.test(account.stockDay) || account.stockDay>date) continue;
    if (!snapshots.has(key)) snapshots.set(key,[]);
    snapshots.get(key).push({account,canonical:key===storedKey});
  }
  const orders = withOrders ? normalizeMarketplaceOrderCache(inputs,value=>value,{recoverSeparateDates:true}) : null;
  const accounts = new Map();
  for (const [key,account] of primary) {
    const candidates = (snapshots.get(key) || []).sort((a,b)=>b.account.stockDay.localeCompare(a.account.stockDay) ||
      Number(b.canonical)-Number(a.canonical));
    let snapshot, stock;
    for (const candidate of candidates) {
      const rows = candidate.account.stock.map(row=>({...row,qty:number(typeof row?.qty==='string' ? row.qty.trim() : row?.qty)}));
      if (rows.some(row=>row.qty==null || row.qty<0)) continue;
      snapshot = candidate.account;
      stock = rows;
      break;
    }
    accounts.set(key,{...(orders?.[key] ?? account),stockDay:snapshot?.stockDay,stock,
      fboApplicable:account.fboApplicable ?? snapshot?.fboApplicable});
  }
  return {configured,accounts};
}

function readFinanceIssues() {
  try { return JSON.parse(localStorage.getItem(financeIssuesKey)) || {}; }
  catch { return {}; }
}
function readSyncResults() {
  try { return JSON.parse(localStorage.getItem(syncResultsKey)) || {}; }
  catch { return {}; }
}
function rememberFinanceIssue(key,month,note) {
  try {
    const issues = readFinanceIssues();
    const id = key+'/'+month;
    if (note) issues[id] = note;
    else delete issues[id];
    localStorage.setItem(financeIssuesKey,JSON.stringify(issues));
  } catch {}
}

window.marketplaceFinanceCoverage = ({year,month,org,market},reports)=>{
  const today = window.today().slice(0,7);
  const monthly = year!=='ALL' && month!=='ALL';
  const selected = year+'-'+month;
  if (monthly && (!isMarketplaceMonth(selected) || selected>today)) return [];
  const inScope = period=>isMarketplaceMonth(period) && period<=today &&
    (year==='ALL' || period.slice(0,4)===year) && (month==='ALL' || period.slice(5)===month);
  const orgId = marketScope({org}).org;
  const issues = canManage() ? readFinanceIssues() : {};
  const checks = live().financeChecks || {};
  const connections = managedConnections(getSettings());
  const accounts = connections.filter(account=>
    (orgId==='ALL' || account.org===orgId) && (market==='ALL' || account.market===market));
  return accounts.flatMap(account=>{
    const key = accountKey(account), org = window.db.orgs.find(org=>org.id===account.org)?.name;
    const saved = checks[key] || {};
    const inactiveThrough = inactiveCabinetMonth(account,window.today());
    const periods = monthly ? [selected] : Object.keys(saved).filter(period=>inScope(period) &&
      (saved[period]?.payments || saved[period]?.state==='review'));
    return periods.flatMap(period=>{
      const payments = saved[period]?.payments;
      const review = saved[period]?.state==='review' ? saved[period].payout : null;
      const expected = marketplaceMonthInPeriod(account,period) && (!inactiveThrough || period<=inactiveThrough);
      if ((!expected || account.archived) && !payments && !review) return [];
      const unique = connections.filter(row=>row.org===account.org && row.market===account.market &&
        marketplaceMonthInPeriod(row,period)).length===1;
      const same = reports.filter(report=>report.org===org && report.mp===account.market && window.reportPeriod(report)===period &&
        (report.marketplaceShop===key || (unique && expected && !report.marketplaceShop)));
      const payoutKnown = same.length>0 && same.every(report=>report.expectedPayout!=null &&
        String(report.expectedPayout).trim() && !report.partialDetails?.includes('expectedPayout'));
      if (payoutKnown && !issues[key+'/'+period] && !payments && !review) return [];
      const note = issues[key+'/'+period] || (review ?
        'В учёте '+amount(review.saved/100)+', по API '+amount(review.api/100)+' · требуется сверка.' :
        payoutKnown ? 'Сумма к выплате подтверждена.' :
        saved[period]?.empty ? 'Площадка сообщила об отсутствии операций в финансовом отчёте.' : account.paused ? 'Кабинет на паузе.' :
        same.length ? 'Сумма к выплате в реестре требует подтверждения.' : 'Финансовая детализация ещё не сохранена в реестре.');
      return [{period,label:queueLabel({account,month:period}),note,payments,review:Boolean(review),
        missing:expected && !payoutKnown && !saved[period]?.empty}];
    });
  }).sort((a,b)=>b.period.localeCompare(a.period));
};

window.marketplaceFinanceConnections = () => {
  const api = live();
  const orgs = new Map((window.db.orgs || []).map(org=>[org.id,org.name]));
  const lastReports = new Map();
  for (const report of window.db.reports || []) {
    const key = report.marketplaceShop;
    const month = window.reportPeriod(report);
    if (key && isMarketplaceMonth(month) && month>(lastReports.get(key) || '')) lastReports.set(key,month);
  }
  return managedConnections(getSettings()).flatMap(account=>{
    const org = orgs.get(account.org);
    if (!org) return [];
    const key = accountKey(account);
    const {start,end} = marketplaceSyncPeriod(account);
    const checks = api.financeChecks?.[key] || {};
    const lastKnown = [lastReports.get(key),api.accounts?.[key]?.through?.slice(0,7),...Object.keys(checks)]
      .filter(isMarketplaceMonth).sort().at(-1);
    return [{key,org,label:account.name || org,market:account.market,start,end:end || (account.archived ? lastKnown : inactiveCabinetMonth(account,window.today())),
      archived:Boolean(account.archived),checks}];
  });
};

const refusalStage = 2;
const refusalText = confirmed => confirmed>0 ? integer(confirmed)+' подтверждено' : 'Нет данных API';
const coverageDisplay = (value,format,partial) => value==null ? '—' : format(value)+(partial ? ' *' : '');
const stageDisplay = (report,index,field,value,format,partial) =>
  coverageDisplay(value ?? report.available[index][field], format,partial || value==null);
const shownShare = (share,incomplete)=>{
  if (!share) return null;
  const value = share.minimum ? Math.floor(share.value*1000+Number.EPSILON)/1000 : share.value;
  return (share.minimum ? '≥ ' : '')+fraction(value)+(incomplete || share.partial ? ' *' : '');
};
const summarizeOrderStages = report => report.stages.slice(0,4).map(([,value,rub,share,rubShare],index)=>{
  const partial = index<=1 ? report.orderPeriodIncomplete : report.outcomePeriodIncomplete;
  return {
    value:index===refusalStage && value==null && (report.count || report.confirmedRefusals) ?
      refusalText(report.confirmedRefusals) : stageDisplay(report,index,0,value,integer,partial),
    share:shownShare(share,partial),rub:stageDisplay(report,index,1,rub,amount,partial),rubShare:shownShare(rubShare,partial)
  };
});

let funnelSnapshot, funnelScopes = new Map();

function scopedFunnel(scope,showWbTransactions = false) {
  const accounts = data(), test = isDemo(), today = window.today();
  const resolveOrg = marketplaceOrgResolver(marketplaceIdentity());
  const cached = nativeMarketplaceAccounts();
  const connections = test ? [] : marketplaceQueueAccounts(managedConnections(getSettings()),today)
    .map(row=>canonicalSummaryOrderAccount(row,resolveOrg));
  const archives = !test && window.db.erp?.marketplaceBuyoutHistory;
  const connectionPeriods = JSON.stringify(connections.map(account=>[accountKey(account),account.syncFrom,account.syncTo,account.archived]));
  const snapshot = [today,test,archives,connectionPeriods,...accounts.flatMap(account=>[
    account,account.orders,account.orders?.length,account.syncedMonths,account.ozonReturnMonths,
    account.wbStatusMonths,...Object.values(account.wbStatusMonths || {}).flatMap(month=>[month.facts,month.facts?.length])
  ])];
  if (!funnelSnapshot || funnelSnapshot.length!==snapshot.length || snapshot.some((item,index)=>item!==funnelSnapshot[index])) {
    funnelSnapshot = snapshot;
    funnelScopes = new Map();
  }
  const key = JSON.stringify([scope.year,scope.month,scope.org,scope.orgIds,scope.market,scope.scheme,scope.shop,showWbTransactions]);
  if (funnelScopes.has(key)) return funnelScopes.get(key);
  const result = funnel(accounts,scope);
  const coverage = test ? {total:0,missing:0} : marketplaceOrderCoverage(connections,cached,scope,today);
  const wb = !test && scope.market==='WB' && (showWbTransactions || !result.count) ? wbTransactionSummary(accounts,scope) : null;
  const incompletePeriod = Boolean(coverage.missing || result.schemeIncomplete);
  if (!result.count && !result.confirmedRefusals && coverage.total && !incompletePeriod && !wb?.unlinked && !wb?.unspecified) {
    result.stages = result.stages.map(([label])=>[label,0,0,null,null]);
  }
  const history = archives && historyFunnelInputs(cached,archives,scope);
  const outcomes = history && historyFunnelInputs(cached,archives,scope,true);
  const inspect = inputs => {
    if (!inputs) return {result,coverage,incomplete:incompletePeriod};
    const history = funnel(Object.values(inputs),scope);
    const historyCoverage = marketplaceOrderCoverage(connections,inputs,scope,today);
    const incomplete = Boolean(historyCoverage.missing || history.schemeIncomplete);
    if (!history.count && !history.confirmedRefusals && historyCoverage.total && !incomplete && !wb?.unlinked && !wb?.unspecified) {
      history.stages = history.stages.map(([label])=>[label,0,0,null,null]);
    }
    return {result:history,coverage:historyCoverage,incomplete};
  };
  const orders = inspect(history);
  const fulfillment = inspect(outcomes);
  const summary = {...result,coverage:orders.coverage,wb,count:Math.max(orders.result.count,fulfillment.result.count),
    usesHistory:Boolean(history), fulfillmentCoverage:fulfillment.coverage,
    orderPeriodIncomplete:orders.incomplete, outcomePeriodIncomplete:fulfillment.incomplete,
    schemeIncomplete:orders.result.schemeIncomplete || fulfillment.result.schemeIncomplete,
    confirmedRefusals:fulfillment.result.confirmedRefusals,
    stages:[...orders.result.stages.slice(0,2),...fulfillment.result.stages.slice(2)],
    available:[...orders.result.available.slice(0,2),...fulfillment.result.available.slice(2)]};
  if (funnelScopes.size>=96) funnelScopes.delete(funnelScopes.keys().next().value);
  funnelScopes.set(key,summary);
  return summary;
}

window.marketplaceOrderSummary = scope => summarizeOrderStages(scopedFunnel(marketScope(scope)));

let reconciliationSnapshot, reconciliationInputs;
const orderReconciliationScopes = new Map(), orderTotalScopes = new Map();
const summaryOrderReconciliationScopes = new Map();

window.marketplaceOrderReconciliation = scope => {
  const today = window.today(), api = live(), cached = api.accounts || {};
  const accounts = Object.values(cached);
  const connections = marketplaceQueueAccounts(managedConnections(getSettings()),today);
  const periods = connections.map(account=>[accountKey(account),account.syncFrom,account.syncTo,account.archived,
    account.mp,account.marketplace,account.platform,account.source,account.marketplaceShop,account.client,account.clientId,account.campaignId]);
  const identities = marketplaceIdentity(), resolveOrg = marketplaceOrgResolver(identities);
  const archiveVersion=JSON.stringify(window.db.erp?.organizationArchiveV1 || {});
  const snapshot = [today,api.revision,window.skosSummaryMarketplace,archiveVersion,JSON.stringify(periods),JSON.stringify(identities),
    ...Object.keys(cached),...accounts.flatMap(account=>[
      account,account.orders,account.orders?.length,account.syncedMonths,account.ozonReturnMonths,account.wbStatusMonths
    ])];
  if (!reconciliationSnapshot || snapshot.length!==reconciliationSnapshot.length ||
      snapshot.some((value,index)=>value!==reconciliationSnapshot[index])) {
    reconciliationSnapshot = snapshot;
    const normalized = normalizeMarketplaceOrderCache(cached,resolveOrg);
    const linked = connections.map(account=>({...account,org:resolveOrg(account.org),market:marketplaceMarket(account.market)}));
    reconciliationInputs = {normalized,linked,accounts:Object.values(normalized),orderMonths:new WeakMap()};
    orderReconciliationScopes.clear();
    orderTotalScopes.clear();
    summaryOrderReconciliationScopes.clear();
  }
  const useSummary = scope.summaryHistory || scope.summaryRead;
  if (useSummary && window.skosSummaryMarketplace && !reconciliationInputs.summary) {
    const identity = summaryOrderIdentity(identities,[...connections.map(record=>['',record]),...Object.entries(cached)]);
    const active = window.skosOrganizationArchive?.predicate(window.db)?.isActive || (()=>true);
    reconciliationInputs.summary = {identity,linked:connections.map(record=>identity.account(record)).filter(row=>row && active(row.org)),
      accounts:normalizeMarketplaceOrderCache(activeOrganizationAccounts(summaryOrderAccounts(cached,identity),active),
        value=>value,{recoverSeparateDates:true})};
  }
  const summary = useSummary && reconciliationInputs.summary;
  const resolved = summary ? summary.identity.scope(scope) : marketScope(scope,resolveOrg);
  const requested = {...resolved,year:String(scope.year || 'ALL'),
    month:scope.month && scope.month!=='ALL' ? String(scope.month).padStart(2,'0') : 'ALL'};
  const totalsOnly = requested.includeRows===false;
  const partitions = (Array.isArray(scope.partitions) ? scope.partitions : []).map(({key,from,through,year,month,includeRows=false})=>
    ({key,from,through,year:String(year || 'ALL'),month:month && month!=='ALL' ? String(month).padStart(2,'0') : 'ALL',includeRows}));
  const orderRules = rules=>summary && Array.isArray(rules) ? rules.map(rule=>{
    const owner = summary.identity.scope({org:rule.org,market:rule.market,scheme:rule.scheme});
    return {...rule,org:owner.org,orgIds:owner.orgIds};
  }) : undefined;
  const financeCoverage = orderRules(scope.financeCoverage);
  const expectedOrderScopes = orderRules(scope.expectedOrderScopes);
  const cache = useSummary ? summaryOrderReconciliationScopes : totalsOnly ? orderTotalScopes : orderReconciliationScopes;
  const limit = totalsOnly ? 64 : 12;
  const key = JSON.stringify([requested.year,requested.month,requested.org,requested.orgIds,requested.market,requested.scheme,
    requested.shop,requested.from,requested.through,totalsOnly,partitions,financeCoverage,expectedOrderScopes]);
  if (!cache.has(key)) {
    const {normalized,linked,orderMonths} = reconciliationInputs;
    const scoped = summary ? summary.accounts : useSummary ? (reconciliationInputs.summaryNormalized ||=
      normalizeMarketplaceOrderCache(cached,resolveOrg,{recoverSeparateDates:true})) : normalized;
    const connections = summary ? summary.linked : linked;
    const accounts = useSummary ? Object.values(scoped) : reconciliationInputs.accounts;
    const configured = [...accounts,...connections];
    const coverageFor = selected=>{
      const coverage = marketplaceOrderCoverage(connections,scoped,selected,today);
      if (!expectedOrderScopes?.length) return coverage;
      // A financial report may belong to a cabinet with no order history at all.
      const gaps = new Set();
      for (const rule of expectedOrderScopes) {
        const [year,month] = rule.from.split('-');
        if (rule.through<(selected.from || startDate) || rule.from>(selected.through || today) ||
            (selected.year!=='ALL' && year!==selected.year) || (selected.month!=='ALL' && month!==selected.month)) continue;
        if (!configured.some(account=>marketplaceAccountInScope(account,rule) &&
            (rule.store==null || String(account.store || '')===rule.store))) {
          gaps.add(JSON.stringify([rule.org,rule.market,rule.store,year,month]));
        }
      }
      return {total:coverage.total+gaps.size,missing:coverage.missing+gaps.size};
    };
    const coverage = coverageFor(requested);
    const result = reconcileMarketplaceOrders(accounts,requested,today,{...coverage,financeCoverage,partitions:partitions.map(partition=>
      ({...partition,...coverageFor({...requested,...partition})}))},orderMonths);
    if (cache.size>=limit) cache.delete(cache.keys().next().value);
    cache.set(key,result);
  }
  return cache.get(key);
};

window.summaryMarketplaceArchive = request=>{
  if (!request || isDemo()) return null;
  const today = window.today();
  const archives = window.db.erp?.marketplaceBuyoutHistory;
  const connections = marketplaceQueueAccounts(managedConnections(getSettings()),today);
  const identities = marketplaceIdentity();
  if (window.skosSummaryMarketplace) {
    const identity = summaryOrderIdentity(identities,[...connections.map(record=>['',record]),
      ...Object.entries(live().accounts || {}),...Object.entries(archives || {})]);
    const active = window.skosOrganizationArchive?.predicate(window.db)?.isActive || (()=>true);
    const linked = connections.map(record=>identity.account(record)).filter(row=>row && active(row.org));
    return summarizeMarketplaceBuyoutArchive(activeOrganizationAccounts(summaryOrderAccounts(archives,identity),active),identity.scope(request),today,
      {connections:linked.length ? linked : undefined});
  }
  const resolveOrg = marketplaceOrgResolver(identities);
  return summarizeMarketplaceBuyoutArchive(archives,marketScope(request,resolveOrg),today,
    {connections:connections.length ? connections : undefined,resolveOrg});
};

function paintBuyoutHistory() {
  const host = document.querySelector('#skos-market-funnel [data-buyout-status]');
  if (host?.dataset.buyoutStatus===buyoutStatusScope) {
    host.textContent = buyoutNotice;
    host.hidden = !buyoutNotice;
  }
}

async function syncBuyoutHistory(scope,year,{closedOnly = false} = {}) {
  if (buyoutRun || !canManage()) return;
  await withMarketplaceQueue(async ()=>{
    if (buyoutRun || !canManage()) return;
    const base = window.db, today = window.today(), settings = getSettings(), permitted = collectionScope(settings);
    if (!permitted || today<collectionStart) {
      buyoutStatusScope = buyoutScopeKey(scope);
      buyoutNotice = 'Сбор остановлен: проверьте список девяти кабинетов в настройках API.';
      paintBuyoutHistory();
      return;
    }
    const history = base.erp?.marketplaceBuyoutHistory || {};
    const boundaries = new Map(window.marketplaceFinanceConnections().map(row=>[row.key,row.end]));
    const accounts = managedConnections(settings).flatMap(account=>{
      if (!inCollection(account,permitted) || !marketplaceAccountInScope(account,scope)) return [];
      const end = account.syncTo || boundaries.get(accountKey(account));
      return account.archived && !end ? [] : [{...account,...(end && {syncTo:end})}];
    });
    const tasks = planBuyoutHistory(accounts,live().accounts || {},history,year,today,scope.month)
      .filter(task=>startsInCollectionPeriod(task.month) && (!closedOnly || window.db.locked?.[task.month]));
    if (!tasks.length && closedOnly) return;
    buyoutStatusScope = buyoutScopeKey(scope);
    buyoutNotice = '';
    const run = buyoutRun = new AbortController();
    const dependencies = {signal:run.signal,...marketplaceRequestDependencies,rateScope:'buyout-history'};
    const load = createMarketplaceBuyoutLoader(settings,{...dependencies,
      ozonHistoryReturns:async ({account,from,through,orders,partial}) => {
        const period = from.slice(0,7);
        const cached = {orders,syncedMonths:{[period]:{from,through,postingPartial:partial}}};
        const result = await loadOzonOrderReturns(settings,account,period,today,cached,{...dependencies,retries:0});
        return result.facts;
      }});
    const skipped = new Set();
    buyoutIssues = [];
    const updated = {...history};
    const permittedKeys = new Set(accounts.map(accountKey));
    const changes = Object.fromEntries(Object.entries(window.unpublishedMarketplaceHistory?.({...scope,year}) || {})
      .filter(([key,account])=>permittedKeys.has(key) && marketplaceAccountInScope(account,scope,key))
      .map(([key,account])=>[key,{...account,months:Object.fromEntries(Object.entries(account.months || {})
        .filter(([month])=>startsInCollectionPeriod(month)))}])
      .filter(([,account])=>Object.keys(account.months).length));
    let saved = 0, partial = 0, persisted = 0;
    const save = () => {
      if (canManage() && window.db===base && saved>persisted) {
        window.ensureStore().marketplaceBuyoutHistory = {...updated};
        window.save(true);
        persisted = saved;
      }
    };
    try {
      if (window.db.tab==='rep') window.renderRepTab();
      else window.renderDashTab();
      for (const task of tasks) {
        if (run.signal.aborted) break;
        if (!canManage() || window.db!==base) break;
        const {key,account,month} = task;
        if (skipped.has(key)) continue;
        const token = tokenOf(settings,account);
        const label = queueLabel(task);
        const worker = marketplaceWorker(settings,account.market);
        if (!token || !worker) {
          skipped.add(key);
          const missing = [!token && 'API-ключ кабинета',!worker && 'настройки Worker'].filter(Boolean);
          buyoutIssues.push(label+' · На этом устройстве отсутствуют: '+missing.join(', ')+'.');
          continue;
        }
        buyoutNotice = 'История заказов · сохранено '+integer(saved)+' из '+integer(tasks.length)+' · '+label;
        paintBuyoutHistory();
        try {
          const entry = await load({...task,account:{...account,token}});
          if (run.signal.aborted || !canManage() || window.db!==base) break;
          const {org,market,store,syncFrom,syncTo} = account;
          const previous = updated[key]?.months?.[month];
          if (entry.partial && previous && !previous.partial) {
            buyoutIssues.push(label+' · Сохранена более полная история. Новый ответ API неполный.');
            continue;
          }
          updated[key] = {org,market,store:store || '',syncFrom:syncFrom || '',syncTo:syncTo || '',
            months:{...updated[key]?.months,[month]:entry}};
          const {months,...cabinet} = updated[key];
          changes[key] = {...cabinet,months:{...changes[key]?.months,[month]:entry}};
          saved++;
          if (entry.partial) {
            partial++;
            buyoutIssues.push(label+' · площадка вернула неполные данные заказов или выкупов.');
          }
          if (entry.returnsIssue) buyoutIssues.push(label+' · Возвраты Ozon · '+entry.returnsIssue);
          if (saved-persisted>=5) save();
        } catch (error) {
          if (run.signal.aborted) break;
          buyoutIssues.push(label+' · '+error.message);
          if ([401,402,403,429].includes(error.status) || error.workerOperationUnavailable) skipped.add(key);
        }
      }
      if (!canManage() || window.db!==base) throw new Error('Рабочая база обновилась. Продолжите загрузку из текущей версии.');
      save();
      let publication = '';
      if (Object.keys(changes).length) {
        let reason = '';
        const published = await window.syncCloud?.({marketplaceHistory:changes,reportFailure:error=>{reason=error.message;}});
        publication = published ? ' История сохранена в облаке.' : ' История сохранена в браузере.'+(reason ? ' '+reason : '');
      }
      buyoutNotice = (run.signal.aborted ? 'Загрузка остановлена. ' : '')+(tasks.length ?
        'История заказов · сохранено периодов '+integer(saved)+(partial ? ', из них частично '+integer(partial) : '')+
        '. Осталось '+integer(tasks.length-saved)+'.'+publication :
        'По выбранным фильтрам нет доступных периодов для дозагрузки.'+publication);
    } catch (error) {
      save();
      buyoutNotice = error.message;
    } finally {
      buyoutRun = null;
      if (window.db.tab==='rep') window.renderRepTab();
      else if (window.db.tab==='dash') window.renderDashTab();
    }
  },()=>{
    buyoutStatusScope = buyoutScopeKey(scope);
    buyoutIssues = [];
    buyoutNotice = 'Дождитесь завершения синхронизации API.';
    paintBuyoutHistory();
  });
}

function savedOzonAccrual(account,period,connections) {
  const key = accountKey(account);
  const org = window.db.orgs.find(row=>row.id===account.org)?.name;
  const known = connections.filter(row=>row.market==='OZON' && row.org===account.org);
  const unique = known.length===1 && accountKey(known[0])===key;
  const reports = (window.db.reports || []).filter(row=>row.mp==='OZON' && row.org===org &&
    window.reportPeriod(row)===period && (row.marketplaceShop===key || (unique && !row.marketplaceShop)));
  return reports.length && reports.every(row=>row.expectedPayout!=null &&
    String(row.expectedPayout).trim() && !row.partialDetails?.includes('expectedPayout')) ?
    sum(reports,row=>window.reportCents(window.num(row.expectedPayout))) : null;
}

window.marketplacePayoutReconciliation = scope => {
  if (isDemo()) return;
  const selected = marketScope(scope);
  const org = window.db.orgs.find(row=>row.id===selected.org)?.name || scope.org;
  const accounts = nativeMarketplaceAccounts();
  const connections = window.marketplaceFinanceConnections();
  const registered = new Set(connections.map(row=>row.key));
  for (const [key,account] of Object.entries(accounts)) {
    const periods = Object.keys(account.ozonBalanceMonths || {}).filter(isMarketplaceMonth).sort();
    const name = window.db.orgs.find(row=>row.id===account.org)?.name;
    if (account.market==='OZON' && name && periods.length && !registered.has(key)) {
      connections.push({key,market:'OZON',org:name,label:account.name || name,start:periods[0],end:periods.at(-1),archived:true});
    }
  }
  return buildPayoutReconciliation({scope:{...selected,org,scheme:scope.scheme || selected.scheme},
    reports:window.db.reports,connections,accounts,today:window.today(),reportPeriod:window.reportPeriod});
};

window.ozonBalanceNotice = (year,month,org,market) => {
  if (market!=='OZON' || !isMarketplaceMonth(year+'-'+month) || isDemo()) return '';
  const {org:orgId} = marketScope({org});
  const period = year+'-'+month;
  const settings = managedConnections(getSettings());
  const end = window.stockMonthEnd(period);
  const balances = Object.values(nativeMarketplaceAccounts()).filter(account=>account.market==='OZON' &&
    (orgId==='ALL' || orgId===account.org)).flatMap(account=>{
    const balance = account.ozonBalanceMonths?.[period];
    if (!Number.isSafeInteger(balance?.accrued)) return [];
    return [{balance,name:orgName(account.org),reference:balance.through===end && end<window.today() ?
      savedOzonAccrual(account,period,settings) : null}];
  });
  if (!balances.length) return '';
  return '<ul class="section-hint">'+balances.map(({balance,name,reference})=>{
    const breakdown = (balance.details || []).filter(([,value])=>Number.isSafeInteger(value));
    return '<li>'+esc(name)+' · по отчёту «Баланс» Ozon начислено <strong>'+esc(amount(balance.accrued/100))+
      '</strong> · по '+esc(balance.through)+(reference==null ? '' :
        ' · разница с сохранёнными отчётами '+esc(amount((balance.accrued-reference)/100)))+(breakdown.length ?
        '<details><summary>Детализация Ozon</summary><dl class="kpi-breakdown">'+breakdown.map(([label,value])=>
          '<div><dt>'+esc(label)+'</dt><dd>'+esc(amount(value/100))+'</dd></div>').join('')+'</dl></details>' : '')+'</li>';
  }).join('')+'</ul>';
};

window.renderMarketplaceFunnel = (scope, stats, financePartial = false, financeAvailable = false) => {
  const host = document.getElementById('skos-market-funnel');
  if (!host) return;
  const current = marketScope(scope);
  const report = scopedFunnel(current,true);
  const {stages,count,coverage,wb,orderPeriodIncomplete,outcomePeriodIncomplete,schemeIncomplete,usesHistory,fulfillmentCoverage} = report;
  const incompletePeriod = orderPeriodIncomplete || outcomePeriodIncomplete;
  const historyYear = current.year==='ALL' ? window.today().slice(0,4) : current.year;
  const partialRefusals = (count || report.confirmedRefusals) && stages[refusalStage][1]==null;
  const showStages = partialRefusals || stages.some(([,units,value])=>units!=null || value!=null) ||
    report.available.some(metrics=>metrics.some(value=>value!=null));
  const orderStages = summarizeOrderStages(report);
  const buyoutShare = orderStages[1]?.share;
  const buyoutNote = buyoutShare ? (buyoutShare.endsWith('*') ? 'По доступным данным.' : '') : !showStages ? 'История заказов пока не загружена.' :
    stages[0][1]===0 && !orderPeriodIncomplete ? 'Заказов за период нет.' : 'Не хватает сопоставимых данных о заказах и выкупах.';
  const hasMinimum = stages[refusalStage][3]?.minimum;
  const incomplete = count && stages.some(([,units,value])=>units==null || value==null);
  const markedShares = stages.some(([, , ,units,rub])=>units?.partial || rub?.partial);
  const shareCell = (value,partial)=>{
    const label = shownShare(value,partial) || '—';
    const note = value?.minimum ? 'Подтверждённые невыкупы по загруженным заказам' :
      value?.partial ? 'Расчёт по строкам с обеими величинами' : '';
    return note ? '<span title="'+esc(note)+'">'+esc(label)+'</span>' : esc(label);
  };
  const status = isDemo() ? '<span class="badge badge-amber">Тестовый набор</span>' :
    !showStages ? '' :
    coverage.missing ? '<span class="badge badge-amber">Загружены не все месяцы</span>' :
    !count && !report.confirmedRefusals && coverage.total && !incompletePeriod && !wb?.unlinked && !wb?.unspecified ?
      '<span class="badge badge-blue">Заказов за период нет</span>' :
    !count && report.confirmedRefusals ? '<span class="badge badge-amber">Есть подтверждённые невыкупы</span>' :
    !count ? '<span class="badge badge-amber">Нет данных API за период</span>' :
    incomplete || schemeIncomplete ? '<span class="badge badge-amber">Данные API неполные</span>' : '<span class="badge badge-blue">Данные API</span>';
  const scopeKey = buyoutScopeKey(current);
  const showHistoryStatus = scopeKey===buyoutStatusScope;
  host.innerHTML = `<div class="card-header"><h2 class="card-title">Воронка продаж</h2><div class="row-actions">${status}
    ${canManage() && !isDemo() ? `<button type="button" class="btn" data-buyout-history>${buyoutRun ?
      'Остановить загрузку истории' : 'Загрузить историю заказов · '+esc(historyYear+(current.month==='ALL' ? '' : '-'+current.month))}</button>` : ''}</div></div>
    <p class="kpi-sub" data-buyout-status="${esc(scopeKey)}" role="status" ${showHistoryStatus && buyoutNotice ? '' : 'hidden'}>${showHistoryStatus ? esc(buyoutNotice) : ''}</p>
    ${showHistoryStatus && buyoutIssues.length ? `<details><summary>Периоды и кабинеты с замечаниями (${buyoutIssues.length})</summary>
      <ul class="section-hint">${buyoutIssues.map(issue=>'<li>'+esc(issue)+'</li>').join('')}</ul></details>` : ''}
    ${showStages ? `<div class="market-table-scroll"><table><thead><tr><th>Этап</th><th class="num">Штуки</th><th class="num">₽</th>
      <th class="num">Доля, шт.</th><th class="num">Доля, ₽</th></tr></thead>
      <tbody>${stages.map(([label,units,value,unitsPct,rubPct],index)=>{
        const partial = index<=1 ? orderPeriodIncomplete : outcomePeriodIncomplete;
        const stageLabel = index===refusalStage ? (scope.market==='OZON' ? 'Отказы при вручении' : 'Отказы до выкупа') : label;
        return `<tr><th scope="row">${stageLabel}</th><td class="num">${index===refusalStage && partialRefusals ?
          refusalText(report.confirmedRefusals) : stageDisplay(report,index,0,units,integer,partial)}</td>
          <td class="num">${stageDisplay(report,index,1,value,amount,partial)}</td>
          <td class="num">${shareCell(unitsPct,partial)}</td>
          <td class="num">${shareCell(rubPct,partial)}</td></tr>`;
      }).join('')}</tbody>${financeAvailable ? `<tfoot class="market-finance-total"><tr><th scope="row">Чистая выручка по отчётам</th>
        <td></td><td class="num">${coverageDisplay(stats.rev,amount,financePartial)}</td><td colspan="2"></td></tr></tfoot>` : ''}</table></div>` :
      '<p class="section-hint">История заказов по выбранным фильтрам пока не загружена.</p>'}
    ${showStages && usesHistory && fulfillmentCoverage.missing>coverage.missing ? `<p class="section-hint">По заказам загружено ${integer(coverage.total-coverage.missing)} из ${integer(coverage.total)} периодов. История отказов и возвратов загружена частично.</p>` : ''}
    ${showStages && (count || incompletePeriod || partialRefusals) ? `<p class="section-hint">По дате заказа. Доля возвратов — от выкупов.${coverage.missing ?
      ' По кабинетам полностью загружено '+integer(coverage.total-coverage.missing)+' из '+integer(coverage.total)+' месяцев.' : ''}${
      schemeIncomplete ? ' У части заказов схема неизвестна.' : ''}${
      incompletePeriod || markedShares || incomplete ? ' * По доступным данным. Доли рассчитаны по строкам с обеими величинами.' : ''}${
      hasMinimum ? ' Знак ≥ показывает подтверждённый минимум среди загруженных заказов.' : ''}</p>` : ''}
    ${wb?.rows.length ? `<details class="payout-details"><summary>Выкупы и возвраты WB по дате операции</summary>
      <div class="market-table-scroll"><table aria-label="Выкупы и возвраты WB по дате операции">
        <thead><tr><th>Схема</th><th class="num">Выкуплено, шт.</th><th class="num">Выкуплено, ₽</th>
        <th class="num">Возвращено, шт.</th><th class="num">Возвращено, ₽</th></tr></thead>
        <tbody>${wb.rows.map(({label,sold,soldRub,returned,returnedRub})=>
          `<tr><th scope="row">${label}</th><td class="num">${integer(sold)}</td><td class="num">${display(soldRub,amount)}</td>
          <td class="num">${integer(returned)}</td><td class="num">${display(returnedRub,amount)}</td></tr>`).join('')}</tbody>
      </table></div><p class="section-hint">Суммы по оперативной статистике WB.${
        wb.unlinked ? ' Операций без загруженного заказа — '+integer(wb.unlinked)+'. Они учтены в этой таблице.' : ''}</p></details>` : ''}`;
  const historyAction = host.querySelector('[data-buyout-history]');
  if (historyAction) historyAction.onclick = () => {
    if (buyoutRun) buyoutRun.abort();
    else syncBuyoutHistory(current,historyYear);
  };
  updateStatus();
  return {stages:orderStages,buyoutNote};
};
const schemeFilter = document.getElementById('market-scheme');
schemeFilter.value = scheme;
schemeFilter.onchange = () => {
  scheme = schemeFilter.value;
  window.saveViewFilter('marketplace-api-scheme',scheme);
  window.render();
};

function stockTable(rows) {
  return rows.map(row=>{
    const badges = [...row.markets].map(mp=>`<span class="badge badge-blue">${mp==='OZON' ? 'Ozon' : mp==='YM' ? 'ЯМ' : mp}</span>`).join(' ');
    const sizes = [...row.sizes].sort(([a],[b])=>window.compareSkosSizes(a,b)).map(([size,entry])=>{
      const days = entry.complete && entry.demand>0 ? entry.qty/entry.demand : null;
      const badge = entry.qty<5 || days!=null && days<7 ? 'badge-red' : 'badge-blue';
      return `<span class="badge ${badge}" title="${days==null ? 'Нет расчёта запаса в днях' : decimal.format(days)+' дн.'}">${esc(size)} · ${integer(entry.qty)}</span>`;
    }).join(' ');
    return `<tr><th scope="row"><strong>${esc(row.article)}</strong> ${badges}<small>${esc(row.title)} ${esc(row.color)}</small></th>
      <td><div class="market-size-grid">${sizes}</div></td><td class="num">${integer(row.fbo)}</td>
      <td class="num">${row.toClientKnown ? integer(row.toClient) : '—'}</td>
      <td class="num">${row.fromClientKnown ? integer(row.fromClient) : '—'}</td><td class="num">${row.unknownQty ? '—' : rub(row.value)}</td>
      <td class="num">${display(row.days,n=>decimal.format(n))}</td><td><span class="badge ${row.status==='Дефицит'?'badge-red':row.status==='Подсортировка'?'badge-amber':'badge-green'}">${row.status}</span></td></tr>`;
  }).join('');
}

const stockPageSize = 25;
const stockSummary = (title,count) => `<summary><strong>${title}</strong>
  <span class="badge badge-blue" data-fbo-count>${count}</span></summary>`;

function journalCatalogBarcode(catalog,barcode) {
  return catalog.byExact.get(barcode) || catalog.byClean.get(window.normKey(barcode).replace(/^0+/,''));
}

function stockJournalProductLookup(catalog) {
  const accounts = new Map();
  const modelFor = window.directoryModelLookup();
  const remember = (products,key,row) => {
    if (!products.has(key)) products.set(key,row);
    else if (products.get(key)?.art!==row.art) products.set(key,null);
  };
  return ({account,id,sku}) => {
    const productCode = window.normStr(sku);
    if (!productCode) return {article:''};
    if (!accounts.has(account)) {
      const byProduct = new Map(), byOrder = new Map();
      const indexArticle = (row,order) => {
        for (const code of new Set([row.sku,row.bc].map(window.normStr).filter(Boolean))) {
          if (row.art) remember(byProduct,code,row);
          if (order && row.id) remember(byOrder,JSON.stringify([String(row.id),code]),row);
        }
      };
      for (const row of account.orders || []) indexArticle(row,true);
      for (const row of account.stock || []) indexArticle(row,false);
      accounts.set(account,{byProduct,byOrder});
    }
    const {byProduct,byOrder} = accounts.get(account);
    const order = byOrder.get(JSON.stringify([String(id),productCode]));
    const source = order===null ? null : order?.art ? order : byProduct.get(productCode) || order;
    const {market} = account;
    const sellerArticle = window.normStr(source?.art) || (market==='YM' ? productCode : '');
    if (!catalog) return {article:sellerArticle};
    const barcode = market==='WB' ? productCode : '';
    const key = sellerArticle || barcode ? window.marketplaceProductKey(market,barcode,sellerArticle,'') :
      JSON.stringify([market,'sku',account.catalog || account.store || '',account.org,productCode]);
    const linked = catalog.marketLinks[key];
    const meta = (sellerArticle || barcode) &&
      window.resolveMarketplaceMeta(catalog,barcode,sellerArticle,'','',market);
    const model = linked || (meta?.knownFolder ? meta.art : '');
    const article = (model && modelFor(model,catalog.period)?.articleCode) || model || sellerArticle;
    const registerBarcode = /^\d{8,14}$/.test(barcode) && !journalCatalogBarcode(catalog,barcode);
    return {article,sellerArticle,key,model,barcode,registerBarcode,source,
      review:!linked && (registerBarcode || !model)};
  };
}

function openStockJournalProduct(row,product,period) {
  const editable = () => canManage() && window.directoryCanChange(period);
  if (!editable()) return;
  const currentModels = () => window.directoryModels(period)
    .filter(model=>!model.arch && window.canonicalDirectoryModel(model.art)===model.art)
    .sort((a,b)=>window.directoryModelCaption(a).localeCompare(window.directoryModelCaption(b),'ru',{numeric:true}));
  const dialog = document.createElement('dialog');
  dialog.className = 'card report-column-dialog';
  dialog.style.width = 'min(560px, 94vw)';
  dialog.setAttribute('aria-labelledby','fbo-product-dialog-title');
  dialog.innerHTML = `<form><h2 id="fbo-product-dialog-title">Куда добавить товар</h2>
    <p class="section-hint">${esc(marketNames[row.account.market] || row.account.market)} · ${esc(product.sellerArticle || row.sku)}
      ${product.sellerArticle && product.sellerArticle!==row.sku ? ' · '+esc(row.sku) : ''}</p>
    <label for="fbo-product-model">Модель</label><select id="fbo-product-model" name="target" class="select" required>
      <option value="">Выберите модель или создайте новую</option>
      <option value="new">Создать новую модель</option>
      ${currentModels().map(model=>select('model:'+model.art,product.model && 'model:'+product.model,window.directoryModelCaption(model))).join('')}
    </select>
    <div data-new-model hidden><div class="form-grid">
      <label>Артикул модели<input class="input" name="article" value="${esc(product.sellerArticle)}"></label>
      <label>Название модели<input class="input" name="title" value="${esc(product.source?.title || '')}"></label>
    </div></div>
    <p role="status"></p><div class="row-actions"><button type="submit" class="btn btn-primary">Сохранить</button>
      <button type="button" class="btn">Отмена</button></div></form>`;
  const form = dialog.querySelector('form');
  const {target,article,title} = form.elements;
  const status = form.querySelector('[role=status]');
  target.onchange = () => {
    const creating = target.value==='new';
    form.querySelector('[data-new-model]').hidden = !creating;
    article.required = title.required = creating;
    status.textContent = '';
  };
  form.querySelector('[type=button]').onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  const store = window.ensureStore();
  form.onsubmit = event => {
    event.preventDefault();
    if (!editable() || store!==window.ensureStore()) return;
    const creating = target.value==='new';
    const model = creating ? null : currentModels().find(model=>'model:'+model.art===target.value);
    if (!creating && !model) return;
    const key = model?.art || window.normStr(article.value);
    const name = model?.dirLabel || window.normStr(title.value);
    const catalog = window.buildSkuIndex(period);
    const existing = product.barcode && journalCatalogBarcode(catalog,product.barcode);
    const linked = catalog.marketLinks[product.key] || (existing && window.canonicalDirectoryModel(existing.art));
    if (linked && linked!==key) {
      status.textContent = 'Товар уже связан с другой моделью. Обновите раздел.';
      return;
    }
    if (creating && !window.createDirectoryModel(key,name,period)) {
      status.textContent = 'Укажите название и свободный артикул модели.';
      return;
    }
    store.marketArticleLinks = {...store.marketArticleLinks,[product.key]:key};
    if (product.registerBarcode && !existing) {
      const cost = window.directoryModelCost(key,period);
      window.db.skus.push({id:'sku-mp-'+product.barcode,bc:product.barcode,art:key,name,
        col:product.source?.color || '—',siz:product.source?.size || '—',usd:0,isNew:!(cost>0),marketplaceSince:period});
    }
    window.save(true);
    dialog.close();
    window.renderMarketplaceStock();
    window.showToastProgress('Товар добавлен к модели '+key,3000);
  };
  document.body.append(dialog);
  dialog.showModal();
}

function renderStockJournal(section,rows,findProduct,period) {
  const kind = section.dataset.fboPanel;
  const waiting = kind==='returns';
  section.hidden = !rows.length;
  if (!rows.length) return;
  section.querySelector('[data-fbo-count]').textContent = waiting ? integer(sum(rows,row=>row.qty))+' шт.' : integer(rows.length);
  const body = section.querySelector('tbody');
  window.paginateRows(section.querySelector('[data-fbo-pages]'),rows,page=>{
    const products = page.map(findProduct);
    const editable = canManage() && window.directoryCanChange(period);
    body.innerHTML = page.map((row,index)=>{
      const date = (waiting ? row.at : row.date).slice(0,10).split('-').reverse().join('.');
      const basis = row.method==='fifo' ? (row.source==='sale' ? 'По продаже FBO' : 'По приросту остатков') : '';
      const movement = row.stage==='received' ? (basis ? 'Поступление на FBO по расчёту' : 'Принято на склад FBO') : 'Передано в доставку FBS';
      const {article,review} = products[index];
      return `<tr><td class="fbo-journal-date">${esc(date)}</td>
        <td>${esc(marketNames[row.account.market] || row.account.market)}<small>${esc(orgName(row.account.org))}</small></td>
        <td class="fbo-posting">${esc(row.id)}</td>
        <td title="${esc(article ? 'Код товара '+row.sku : 'Артикул не найден · код товара '+row.sku)}">${esc(article || '—')}
          ${editable && review ? `<small><button type="button" class="btn" data-fbo-product="${index}">Куда добавить</button></small>` : ''}</td>
        <td class="num">${integer(row.qty)}</td>
        ${waiting ? '' : `<td>${movement}<small>${esc(row.from)} → ${esc(row.to)}${basis ? ' · '+basis : ''}</small></td>`}</tr>`;
    }).join('');
    for (const button of body.querySelectorAll('[data-fbo-product]')) {
      const index = Number(button.dataset.fboProduct);
      button.onclick = () => openStockJournalProduct(page[index],products[index],period);
    }
  },stockPageSize);
}

window.renderMarketplaceStock = () => {
  updateStatus();
  const date = isDemo() ? '2026-12-08' : window.today();
  const {configured,accounts:cached} = isDemo() ? {configured:[],accounts:new Map()} : readFboAccounts(date,true);
  const hidden = new Set(configured.filter(row=>row.archived).map(accountKey));
  const accounts = isDemo() ? data() : [...cached.values()].filter(row=>scopeStock.archived || !row.archived && !hidden.has(accountKey(row)));
  const criteria = {market:'ALL',org:'ALL',warehouse:'ALL',query:'',...scopeStock};
  const scoped = accounts.filter(a=>(criteria.market==='ALL' || a.market===criteria.market) &&
    (criteria.org==='ALL' || a.org===criteria.org));
  const snapshots = scoped.filter(a=>a.fboApplicable!==false && a.stockDay && a.stockDay<=date && Array.isArray(a.stock));
  const days = [...new Set(snapshots.map(a=>a.stockDay))].sort();
  const last = days.at(-1);
  const fresh = new Set(snapshots.filter(account=>account.stockDay===date).map(accountKey));
  const missing = configured.filter(a=>
    (!a.archived || criteria.archived) && marketplaceMonthInPeriod(a,date.slice(0,7)) && !fresh.has(accountKey(a)) &&
    a.fboApplicable!==false && cached.get(accountKey(a))?.fboApplicable!==false &&
    (criteria.market==='ALL' || a.market===criteria.market) && (criteria.org==='ALL' || a.org===criteria.org));
  const partial = !isDemo() && (missing.length>0 || days.some(day=>day!==date));
  const listName = isDemo() ? 'Тестовые остатки' : days.length>1 ? 'Снимки · '+days[0]+' — '+last :
    last ? 'Снимок · '+last : 'Остатки FBO ещё не загружены';
  const warehouses = new Set(snapshots.flatMap(a=>a.stock.map(row=>row.warehouse)).filter(Boolean));
  if (!warehouses.has(criteria.warehouse)) criteria.warehouse='ALL';
  const warehouseLabel = warehouses.size ? 'Все' : last ? 'Нет складов в снимке' : 'Снимок ещё не загружен';
  const orgOptions=[...names()];
  const openPanels = new Set([...stockRoot.querySelectorAll('[data-fbo-panel][open]')].map(panel=>panel.dataset.fboPanel));
  const stockJournal = (kind,title,note) => `<details class="card fbo-panel" data-fbo-panel="${kind}" ${openPanels.has(kind) ? 'open' : ''}>
    ${stockSummary(title,'')}<p class="section-hint">${note}</p><div data-fbo-pages></div>
    <div class="market-table-scroll"><table aria-label="${title}"><thead><tr><th>Дата</th><th>Площадка и юрлицо</th>
      <th>Отправление</th><th>Артикул</th><th class="num">Шт.</th>${kind==='moves' ? '<th>Движение</th>' : ''}
    </tr></thead><tbody></tbody></table></div></details>`;
  stockRoot.innerHTML = `<section class="card">
    <div class="card-header"><h1 class="card-title">Остатки на МП (FBO)</h1><span class="badge ${isDemo() || partial ? 'badge-amber' : 'badge-blue'}">${esc(listName)}</span></div>
    <div class="form-grid" data-fbo-filters>
      <label>Площадка<select class="select" name="market">${select('ALL',criteria.market,'Все')}${Object.entries(marketNames).map(([key,label])=>select(key,criteria.market,label)).join('')}</select></label>
      <label>Юрлицо<select class="select" name="org">${select('ALL',criteria.org,'Все')}${orgOptions.map(([key,label])=>select(key,criteria.org,label)).join('')}</select></label>
      <label>Склад МП<select class="select" name="warehouse" ${warehouses.size ? '' : 'disabled'}>${select('ALL',criteria.warehouse,warehouseLabel)}${[...warehouses].sort().map(key=>select(key,criteria.warehouse,key)).join('')}</select></label>
      <label>Найти товар<input class="input" type="search" name="query" value="${esc(criteria.query)}" placeholder="Артикул, название или ШК"></label>
      <button type="button" class="btn" data-fbo-export>Экспорт в Excel</button>
      <label><input type="checkbox" name="archived" ${criteria.archived ? 'checked' : ''}> Показывать архивные</label>
    </div>${partial ? '<p class="section-hint">* Данные по последним доступным снимкам.'+
      (missing.length ? ' Нет свежего снимка: '+missing.map(account=>esc(marketNames[account.market]+' / '+orgName(account.org))).join(', ')+'.' : '')+'</p>' : ''}</section>
    <div class="kpi-grid" data-fbo-kpi></div>
    <details class="card fbo-panel" data-fbo-panel="stock" ${openPanels.has('stock') ? 'open' : ''}>
      ${stockSummary('Остатки по артикулам и размерам','0')}<div data-fbo-pages></div>
      <div class="market-table-scroll"><table aria-label="Остатки по артикулам и размерам"><thead><tr><th>Артикул и цвет</th><th>Размеры · шт.</th><th class="num">FBO · шт.</th>
        <th class="num">К клиенту · шт.</th><th class="num">Возврат в пути · шт.</th><th class="num">Себестоимость</th><th class="num">Хватит на · дн.</th><th>Статус</th></tr></thead><tbody data-fbo-rows></tbody></table></div>
      <p class="section-hint" data-fbo-note></p></details>
    ${stockJournal('returns','Возвраты FBS, ожидающие приёмки','Самые давние возвраты показаны первыми.')}
    ${stockJournal('moves','Отправки и приёмка FBS','У одного отправления могут быть две записи — передача в доставку и поступление на FBO.')}`;
  const index = isDemo() ? null : window.buildSkuIndex(date.slice(0,7));
  const findMeta = (row,account)=>isDemo() ? row : displayStockCost(row,account,date,index);
  const form = stockRoot.querySelector('[data-fbo-filters]');
  const button = form.querySelector('[data-fbo-export]');
  const stockPanel = stockRoot.querySelector('[data-fbo-panel="stock"]');
  let output;
  function renderRows() {
    output = reportStock(snapshots,criteria,date,findMeta);
    const {rows,details} = output;
    const fbo = sum(rows,row=>row.fbo);
    const transit = (value,known) => rows.length && rows.every(row=>row[known]) ?
      integer(sum(rows,row=>row[value]))+' шт.' : '—';
    const valuation = rows.length && !rows.some(row=>row.unknownQty>0);
    const hasDemand = rows.some(row=>row.days!=null);
    const splits = Object.entries(marketNames).filter(([key])=>details.some(row=>row.account.market===key))
      .map(([key,label])=>label+' '+integer(sum(details.filter(row=>row.account.market===key),row=>row.stock.qty))).join(' · ');
    const kpi = [
      ['Всего на FBO',details.length ? integer(fbo)+' шт.' : '—',splits],
      ['В пути к клиенту',transit('toClient','toClientKnown'),''],
      ['Возвраты в пути на склад',transit('fromClient','fromClientKnown'),''],
      ['Себестоимость FBO',valuation ? rub(sum(rows,row=>row.value)) : '—',''],
      ['Дефицитные размеры',hasDemand ? integer(sum(rows,row=>row.deficient)) : '—','']
    ];
    stockRoot.querySelector('[data-fbo-kpi]').innerHTML = kpi.map(([name,value,hint])=>`<div class="kpi-card"><div class="kpi-heading">${name}</div>
      <div class="kpi-val">${value}${value!=='—' && partial ? ' *' : ''}</div>${hint?`<div class="kpi-sub">${hint}</div>`:''}</div>`).join('');
    stockPanel.querySelector('[data-fbo-count]').textContent = integer(rows.length);
    const table = stockPanel.querySelector('[data-fbo-rows]');
    window.paginateRows(stockPanel.querySelector('[data-fbo-pages]'),rows,page => {
      const empty = last ? 'Остатки по выбранным фильтрам отсутствуют.' : 'Текущие остатки появятся после синхронизации текущего месяца.';
      table.innerHTML = stockTable(page) || `<tr><td colspan="8">${empty}</td></tr>`;
    },stockPageSize);
    const note = stockPanel.querySelector('[data-fbo-note]');
    note.textContent = !rows.length ? '' : !hasDemand ? 'Для запаса в днях нужна полная история чистых продаж за 30 дней.' :
      'Запас в днях рассчитан по чистым продажам FBO за последние 30 дней.';
    button.disabled = !details.length;
  }
  form.addEventListener('change',event=>{
    const {name,value} = event.target;
    if (!['market','org','warehouse','archived'].includes(name)) return;
    scopeStock = {...criteria,[name]:name==='archived' ? event.target.checked : value};
    window.saveViewFilter('marketplace-stock-filters',scopeStock);
    window.renderMarketplaceStock();
  });
  form.querySelector('[name=query]').addEventListener('input',event=>{
    criteria.query = event.target.value;
    scopeStock = {...criteria};
    window.saveViewFilter('marketplace-stock-filters',scopeStock);
    if (criteria.query.trim()) stockPanel.open = true;
    renderRows();
  });
  button.onclick = async () => {
    const rows = [['Площадка','Юрлицо','Склад','Артикул','Название','ШК','SKU','Цвет','Размер','FBO, шт.','К клиенту, шт.','Возврат в пути, шт.','Себестоимость, ₽'],
      ...output.details.map(({account,stock,article,title,size,color,value,toClient,fromClient})=>
        [account.market,orgName(account.org),stock.warehouse || (stock.transitByCabinet ? 'В пути · все склады' : ''),
          article,title,stock.bc || '',stock.sku,color,size,stock.qty,toClient,fromClient,value])];
    button.disabled = true;
    try { await exportExcel(rows,'SKOS Остатки FBO '+date); }
    catch { window.showToastProgress('Не получилось выгрузить Excel.',3500); }
    finally { button.disabled = !output.details.length; }
  };
  renderRows();
  const waiting = scoped.flatMap(account=>(account.fbsReturnBuffer || []).map(row=>({...row,account})))
    .sort((a,b)=>a.at.localeCompare(b.at));
  const movements = scoped.flatMap(account=>tracking(account.orders || [],account.fboTransfers,isDemo() ? undefined : account.through)
    .map(row=>({...row,account}))).sort((a,b)=>b.date.localeCompare(a.date));
  const findProduct = stockJournalProductLookup(index);
  const period = date.slice(0,7);
  renderStockJournal(stockRoot.querySelector('[data-fbo-panel="returns"]'),waiting,findProduct,period);
  renderStockJournal(stockRoot.querySelector('[data-fbo-panel="moves"]'),movements,findProduct,period);
  if(!isDemo()) window.mountVerifiedStock?.(stockRoot,'fbo');
};

function sampleData() {
  const owner = window.db.orgs[0];
  const org = owner?.id || 'demo';
  const today = '2026-12-08';
  const variants = [
    {sku:'SKOS-DEMO-M',art:'SKOS-DEMO',title:'Тестовая модель',color:'Графит',size:'M',cost:620},
    {sku:'SKOS-DEMO-S',art:'SKOS-DEMO',title:'Тестовая модель',color:'Графит',size:'S',cost:620},
    {sku:'SKOS-DEMO-L',art:'SKOS-DEMO',title:'Тестовая модель',color:'Графит',size:'L',cost:620},
    {sku:'SKOS-DEMO-B-M',art:'SKOS-DEMO',title:'Тестовая модель',color:'Бежевый',size:'M',cost:620},
    {sku:'SKOS-DEMO-B-S',art:'SKOS-DEMO',title:'Тестовая модель',color:'Бежевый',size:'S',cost:620},
    {sku:'SKOS-DEMO-2-S',art:'SKOS-DEMO-2',title:'Тестовая модель 2',color:'Синий',size:'S',cost:510}
  ];
  const generate = market=>Array.from({length:12},(_,i)=>{
    if (i===1 || i===6) return [];
    const month = String(i+1).padStart(2,'0');
    const date = `2026-${month}-01`;
    const toFbo = {id:market+'-FBS-'+i,sku:variants[0].sku,scheme:'FBS',date,ordered:10,orderedRub:15000,
      sold:8,soldRub:12000,refused:2,returned:1,returnedRub:1500,shippedAt:shiftDays(date,1),
      fboReceivedAt:shiftDays(date,4),fboReceivedQty:2,soldDate:shiftDays(date,2),returnedDate:shiftDays(date,5)};
    return [toFbo,...variants.map(({sku},index)=>{
      const qty = index < 2 ? 8-index : (2 + (i * index) % 8);
      const returned = index===0 && i%3===0 ? 1 : 0;
      const placed = shiftDays(date,4);
      return {id:market+'-FBO-'+i+'-'+index,sku,scheme:'FBO',date:placed,ordered:qty,orderedRub:qty*1500,
        sold:qty,soldRub:qty*1500,refused:0,returned,returnedRub:returned*1500,soldDate:shiftDays(date,5),
        returnedDate:returned ? shiftDays(date,6) : ''};
    })];
  }).flat();
  const accounts = Object.entries(marketNames).map(([market,name],i)=>({
    org,market,store:'demo',since:startDate,through:today,stockDay:today,returnCoverage:true,
    orders:generate(market),
    stock:variants.map((variant,j)=>({...variant,qty:j===0 ? 1 : 6+i,warehouse:name+' · пример',
      inWayToClient:2+i+j,inWayFromClient:j===0 ? 2 : j%2}))
  }));
  const bySku = new Map(variants.map(variant=>[variant.sku,variant]));
  const items = accounts.flatMap(({market,orders})=>orders.map(order=>{
    const variant = bySku.get(order.sku);
    const qty = order.sold-order.returned;
    return {per:order.date.slice(0,7),org:owner?.name || 'Демо',mp:market,
      art:variant.art,folderArt:variant.art,name:variant.title,bc:variant.sku,color:variant.color,size:variant.size,
      sQty:order.sold,rQty:order.returned,rev:order.soldRub-order.returnedRub,cogs:qty*variant.cost,
      fee:qty*210,hasCost:true,source:'marketplace-csv'};
  }));
  return {accounts,items};
}

window.marketplaceAbcDemo = () => isDemo() ? demoAbc : null;

function storeSettings(settings) {
  const previous = getSettings();
  localStorage.setItem(settingsKey,JSON.stringify(settings));
  const all = readAccessIssues();
  let changed = false;
  for (const account of previous.accounts) {
    const key = accountKey(account);
    if (!all[key]) continue;
    if (tokenOf(settings,account)===account.token &&
        sameRelay(marketplaceWorker(previous,account.market),marketplaceWorker(settings,account.market)) &&
        sameRelay(marketplaceWorker(previous,'OZON'),marketplaceWorker(settings,'OZON'))) continue;
    delete all[key];
    changed = true;
  }
  if (changed) {
    try { localStorage.setItem(accessIssuesKey,JSON.stringify(all)); } catch {}
    accessRevision++;
  }
}

const queueLabel = ({account,month}) =>
  marketNames[account.market]+' / '+orgName(account.org)+(account.name ? ' · '+account.name : '')+' · '+month;
function setQueueView(view) {
  queueView = {...queueView,...view};
  updateStatus();
  refreshQueueDialog();
}
function waitForCloudRetry(ms,signal) {
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted();
    const timer = setTimeout(()=>{
      signal.removeEventListener('abort',cancel);
      resolve();
    },ms);
    const cancel = ()=>{
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener('abort',cancel,{once:true});
  });
}
function waitForMarketplaceRetry(run,task,until) {
  const signal = run.controller.signal;
  run.waiting = true;
  setQueueView({compact:task.dailyOrder ? 'API · заказы · пауза' : run.rolling ? 'API · повтор' : 'API · повтор · '+task.month,
    detail:'Ждём разрешённого повтора API · '+(task.dailyOrder ? dailyOrderLabel(task) : queueLabel(task)),
    until,nextMonth:task.dailyOrder ? task.from : task.month});
  const ticker = setInterval(()=>refreshQueueDialog(),1000);
  return waitForCloudRetry(Math.min(2147483647,Math.max(0,until-Date.now())),signal).finally(()=>{
    clearInterval(ticker);
    run.waiting = false;
  });
}
function monthlyApiPatch(baseline, accounts, settings, connections, task, today) {
  const stockValueMonths = {...baseline.stockValueMonths};
  const inPeriod = account=>marketplaceMonthInPeriod(account,task.month);
  const allCurrent = task.month===today.slice(0,7) && settings.accounts.filter(inPeriod).every(account=>{
    const entry = accounts[accountKey(account)];
    return entry?.syncedMonths?.[task.month]?.checked===today || (entry?.dailyOrderCheck?.date===today &&
      entry.dailyOrderCheck.ranges.includes(dailyOrderRangeKey({from:today,through:today})));
  });
  const wbStockReady = settings.accounts.filter(account=>account.market==='WB' && inPeriod(account)).every(account=>
    accounts[accountKey(account)]?.stockDay===today);
  if (allCurrent && wbStockReady && window.db.erp?.marketplaceStockInAssets && today===window.stockMonthEnd(task.month)) {
    const resolveOrg = marketplaceOrgResolver(marketplaceIdentity());
    const normalized = normalizeMarketplaceOrderCache(accounts,resolveOrg);
    const registered = new Map(Object.entries(normalized));
    for (const account of connections.map(row=>canonicalSummaryOrderAccount(row,resolveOrg))) registered.set(accountKey(account),account);
    const stockAccounts = [...registered].filter(([key,account])=>!account.archived &&
      inPeriod(account) && normalized[key]?.fboApplicable!==false).map(([key])=>normalized[key]);
    const value = fboStockValue(stockAccounts,today);
    if (Number.isFinite(value)) stockValueMonths[today] = value;
  }
  return {...baseline,accounts,stockValueMonths,revision:crypto.randomUUID()};
}

function ozonMonthWork(task,cached,today,forceBalance = false) {
  if (task.account.market!=='OZON') return {};
  const {month,through} = task;
  const returns = cached?.ozonReturnMonths?.[month], balance = cached?.ozonBalanceMonths?.[month];
  const postingsRecovered = returns?.postingPartial && !cached?.syncedMonths?.[month]?.postingPartial;
  const recent = month>=recentStart(today).slice(0,7);
  return {
    returns:!window.db.locked?.[month] && (!returns || postingsRecovered || (recent && returns.checked!==today)),
    balance:!balance || balance.through<through || (recent && balance.checked!==today) ||
      (forceBalance && balance.sourceVersion!==ozonBalanceSourceVersion)
  };
}

const yandexFinanceJobKey = (account,month,kind)=>
  'skos_ym_'+(kind==='orders' ? 'finance' : kind)+':'+JSON.stringify([accountKey(account),account.business,month]);

async function loadYandexFinanceFile(config,account,month,today,dependencies,kind) {
  const {signal,onProgress} = dependencies;
  const key = yandexFinanceJobKey(account,month,kind);
  let job;
  try { job = JSON.parse(localStorage.getItem(key)); } catch {}
  const day = month===today.slice(0,7) ? today : month;
  if (!job?.reportId || job.day!==day || Date.now()-job.requested>24*60*60*1000) {
    const {reportId} = await requestYandexFinanceMonth(config,account,month,today,dependencies,
      {orders:kind==='orders',services:kind==='services',allStores:kind==='sellers'});
    job = {reportId,day,requested:Date.now()};
    localStorage.setItem(key,JSON.stringify(job));
  }
  for (let attempt=0; attempt<24; attempt++) {
    let status;
    try { status = await readYandexFinanceStatus(config,account,job.reportId,dependencies); }
    catch (error) {
      if (error.status===404 || error.reportFailed) localStorage.removeItem(key);
      throw error;
    }
    if (status.state==='empty') {
      localStorage.removeItem(key);
      return null;
    }
    if (status.state==='ready') return downloadYandexFinanceFile(status,{signal});
    const report = {orders:'по заказам',services:'по стоимости услуг',payments:'по платежам',sellers:'по платежам всех магазинов'}[kind];
    onProgress('Яндекс Маркет формирует отчёт '+report);
    await waitForCloudRetry(5000,signal);
  }
  throw Object.assign(new Error('Яндекс Маркет ещё формирует отчёт. Очередь продолжит проверку готовности.'),{temporary:true});
}

async function loadFinanceReport(config,account,month,today,signal,onProgress) {
  const dependencies = {...marketplaceRequestDependencies,signal,onProgress,rateScope:'finance'};
  if (account.market==='WB') {
    const {rows} = await readWbFinanceMonth(config,account,month,today,dependencies);
    return rows.length ? window.parseMarketplaceFinanceReport(account,month,[wbFinanceTable(rows)]) : null;
  }
  if (account.market==='OZON') {
    const cached = live().accounts?.[accountKey(account)];
    const table = await readOzonFinanceTable(config,account,month,today,dependencies,cached);
    return table ? window.parseMarketplaceFinanceReport(account,month,[table]) : null;
  }
  const bytes = await loadYandexFinanceFile(config,account,month,today,dependencies,'orders');
  let identity;
  const getIdentity = ()=>identity ||= readYandexReportIdentity(config,account,dependencies);
  return bytes ? window.parseMarketplaceFinanceReport(account,month,bytes,{
    business:String(account.business),
    identity:getIdentity,
    services:async()=>{
      onProgress('Загружаем отдельный отчёт по стоимости услуг');
      const serviceBytes = await loadYandexFinanceFile(config,account,month,today,dependencies,'services');
      const {readMarketplaceWorkbook} = await import('./marketplace-excel.mjs?v=20261205-ozon');
      const sheets = serviceBytes ? await readMarketplaceWorkbook(serviceBytes,'По стоимости услуг.xlsx') : null;
      return yandexServicesTable(sheets,account,month+'-01', [today,window.stockMonthEnd(month)].sort()[0],
        sheets && await getIdentity());
    },
    orders:(orderNumbers,orderDates)=>{
      onProgress('Сверяем магазин по номерам заказов');
      return readYandexReportOrderStores(config,account,month,today,orderNumbers,
        live().accounts?.[accountKey(account)]?.orders,dependencies,orderDates);
    }
  }) : null;
}

async function loadYandexPayments(config,account,month,today,signal,onProgress) {
  const dependencies = {...marketplaceRequestDependencies,signal,onProgress,rateScope:'finance'};
  const bytes = await loadYandexFinanceFile(config,account,month,today,dependencies,'payments');
  if (!bytes) return null;
  const {readMarketplaceWorkbook} = await import('./marketplace-excel.mjs?v=20261205-ozon');
  const sheets = await readMarketplaceWorkbook(bytes,'Отчёт о платежах.xlsx');
  const identity = await readYandexReportIdentity(config,account,dependencies);
  const end = window.stockMonthEnd(month);
  return summarizeYandexPayments(sheets,account,month+'-01',today<end ? today : end,identity);
}

function dailyOrderLabel(task) {
  const date = value=>value.split('-').reverse().join('.');
  const {account,from,through} = task;
  return marketNames[account.market]+' / '+orgName(account.org)+(account.name ? ' · '+account.name : '')+
    ' · заказы '+date(from)+(from===through ? '' : ' — '+date(through));
}

const dailyOrderRangeKey = ({from,through})=>from+'/'+through;

function planDailyOrderTasks(accounts,cache,today,force) {
  const yesterday = shiftDays(today,-1), historyEnd = shiftDays(today,-2);
  const tasks = [];
  for (const account of accounts) {
    const key = accountKey(account), saved = cache[key];
    const {start,end} = marketplaceSyncPeriod(account);
    const lower = account.market==='WB' ? wbAvailableFrom(today) : rollingOrderStart(today);
    const from = [start+'-01',startDate,lower,collectionStart].sort().at(-1);
    const through = end ? [window.stockMonthEnd(end),today].sort()[0] : today;
    if (from>through) continue;
    const add = (first,last,priority)=>{
      const month = first.slice(0,7);
      const checked = saved?.dailyOrderCheck?.date===today &&
        saved.dailyOrderCheck.ranges.includes(dailyOrderRangeKey({from:first,through:last}));
      if (force || !checked) tasks.push({account,month,from:first,through:last,priority,dailyOrder:true});
    };
    for (const [day,priority] of [[today,0],[yesterday,1]]) {
      if (day>=from && day<=through) add(day,day,priority);
    }
    const historyThrough = through<historyEnd ? through : historyEnd;
    if (account.market==='WB') {
      // WB's per-date feed takes two paced requests. Historical dates with verified coverage are reusable.
      const scope = {year:'ALL',month:'ALL',market:'WB',scheme:'ALL'};
      for (let day=historyThrough;day>=from;day=shiftDays(day,-1)) {
        const coverage = marketplaceOrderCoverage([account],saved ? {[key]:saved} : {},{...scope,from:day,through:day},today);
        if (coverage.missing) add(day,day,3);
      }
    } else {
      for (let first=from;first<=historyThrough;) {
        const endOfMonth = window.stockMonthEnd(first.slice(0,7));
        add(first,endOfMonth<historyThrough ? endOfMonth : historyThrough,2);
        first = shiftDays(endOfMonth,1);
      }
    }
  }
  return tasks.sort((a,b)=>a.priority-b.priority || Number(a.account.market==='WB')-Number(b.account.market==='WB') ||
    b.through.localeCompare(a.through));
}

async function syncMarketplaceMonths(settings,selectedMonth,{
  automatic = false,onlyAccount,rolling = false,orderScope,skipFinance = false
} = {}) {
  const syncDay = window.today(), scope = collectionScope(settings);
  if (!scope || syncDay<collectionStart || (selectedMonth && !startsInCollectionPeriod(selectedMonth))) return;
  const selected = account=>(!onlyAccount || accountKey(account)===onlyAccount) && (!orderScope ||
    marketplaceAccountInScope(account,orderScope));
  const rollingMonth = rollingOrderStart(syncDay).slice(0,7);
  const selectedPeriod = month=>startsInCollectionPeriod(month) && (!rolling || month>=rollingMonth);
  const connections = managedConnections(settings).filter(account=>inCollection(account,scope) && selected(account));
  const resolveOrg = rolling && marketplaceOrgResolver(marketplaceIdentity());
  const readyAccounts = rolling ?
    readySummaryOrderAccounts(settings,resolveOrg,orderScope || {}) :
    activeAccounts(settings).filter(account=>inCollection(account,scope) && !connectionReadiness(settings,account));
  const accounts = readyAccounts.filter(selected);
  if (!accounts.length || syncing) return;
  const run = queue = {controller:new AbortController(),rolling,scope:orderScope};
  const {signal} = run.controller;
  const config = {...settings,accounts:readyAccounts};
  const isClosed = month=>Boolean(window.db.locked?.[month]);
  const wbStatuses = createWbStatusLoader(config,{signal,...marketplaceRequestDependencies});
  const retrying = new Map(), retried = new Set(), refreshed = new Set();
  const failed = new Map(), extraIssues = new Map(), attemptedSupplements = new Set(), attemptedStock = new Set();
  const savedByAccount = new Map();
  let runError = '';
  let retryAt = 0;
  const defer = (until = 0)=>{
    retryAt = Math.min(retryAt || Infinity,Math.max(Date.now()+autoSyncRetryDelay,until));
  };
  let done = 0, orderWindows = 0, financeDone = 0, financeEmpty = 0, financeMatched = 0, financeReplaced = 0, financeReview = 0;
  let stockUpdates = 0, statusUpdates = 0, ozonUpdates = 0, paymentUpdates = 0, localOnly = false;
  let lastSaved;
  syncing = true;
  queueView = {};
  setQueueView({detail:rolling ? 'Проверяем историю заказов с '+rollingOrderStart(syncDay)+' по '+syncDay+'…' : 'Проверяем сохранённые месяцы…'});
  const isWbStatusNeeded = (task,cached,today,key)=>{
    if (attemptedSupplements.has(key) || window.db.locked?.[task.month] ||
        !wbStatuses.canLoad(task.account,task.through,today)) return false;
    const saved = cached?.wbStatusMonths?.[task.month];
    return !saved || saved.sourceVersion!==wbStatusSourceVersion || !saved.sources?.includes('fbs') ||
      (task.through>=wbFbsArchiveBoundary(today) && saved.checked!==today);
  };
  const isWbStockNeeded = (task,cached,today,key)=>task.month===today.slice(0,7) && cached?.stockDay!==today &&
    !attemptedStock.has(key);
  let dailyTasks;
  const dailyKey = task=>JSON.stringify([accountKey(task.account),task.from,task.through]);
  const stockMonth = syncDay.slice(0,7);
  function dailySupplementTasks() {
    if (skipFinance || isClosed(stockMonth)) return [];
    return accounts.flatMap(account=>{
      const key = accountKey(account), cached = live().accounts?.[key];
      if (!cached || failed.has(key) || !marketplaceMonthInPeriod(account,stockMonth)) return [];
      const task = {account,month:stockMonth,from:stockMonth+'-01',through:syncDay,onlySupplement:true};
      const attempt = key+'/'+stockMonth;
      if (account.market==='WB' && isWbStatusNeeded(task,cached,syncDay,attempt)) {
        return [{...task,dailySupplement:'status'}];
      }
      if (!attemptedStock.has(attempt) && cached.stockDay!==syncDay && cached.fboApplicable!==false) {
        return [{...task,dailySupplement:'stock',onlyStock:true}];
      }
      return [];
    });
  }
  function nextTask() {
    const today = window.today();
    const candidates = marketplaceQueueAccounts(accounts.filter(account=>!failed.has(accountKey(account))),today,selectedMonth);
    let tasks;
    if (rolling) {
      dailyTasks ||= planDailyOrderTasks(accounts,
        normalizeMarketplaceOrderCache(live().accounts || {},resolveOrg,{recoverSeparateDates:true}),syncDay,!automatic);
      const remaining = dailyTasks.filter(task=>!failed.has(accountKey(task.account)) && !refreshed.has(dailyKey(task)));
      tasks = [...remaining.filter(task=>task.priority<2),...dailySupplementTasks(),...remaining.filter(task=>task.priority>=2)];
    } else tasks = planMarketplaceMonths(candidates,live().accounts || {},today,(task,cached)=>{
        const key = accountKey(task.account)+'/'+task.month;
        if (task.account.market==='WB') return isWbStatusNeeded(task,cached,today,key) || isWbStockNeeded(task,cached,today,key);
        if (attemptedSupplements.has(key)) return false;
        const work = ozonMonthWork(task,cached,today,Boolean(selectedMonth));
        return work.returns || work.balance;
      },{month:selectedMonth,refreshed,isClosed,prioritizeCurrent:!selectedMonth}).filter(task=>selectedPeriod(task.month));
    const considered = new Set();
    let next;
    for (const task of tasks) {
      const key = accountKey(task.account);
      if (considered.has(key)) continue;
      considered.add(key);
      const until = Math.max(retrying.get(key)?.until || 0,marketplacePauseUntil(requestTiming,task.account.market));
      if (until<=Date.now()) return {task,until:0};
      if (!next || until<next.until) next = {task,until};
    }
    return next;
  }
  const persist = async checkpoint=>{
    const marker = checkpoint.info;
    const result = (marker.empty ? 'Нет операций в загруженных данных API · ' : 'Готово: ')+marker.label;
    const localNotice = 'В браузере сохранено: '+marker.label;
    let failure;
    const publish = () => {
      signal.throwIfAborted();
      failure = null;
      setQueueView({compact:marker.ordersOnly ? 'API · заказы · облако' : rolling ? 'API · облако' : 'API · облако · '+marker.month,
        detail:'Отправляем в облако · '+marker.label,until:0});
      return window.publishSkosMarketplaceCheckpoint(checkpoint,reason=>{failure = reason;});
    };
    let status = await publish();
    for (const seconds of [10,30]) {
      if (status!=='pending' || !failure?.retryable) break;
      setQueueView({last:localNotice,detail:failure.message+' Повтор отправки через '+seconds+' сек.'});
      await waitForCloudRetry(seconds*1000,signal);
      status = await publish();
    }
    if (status==='pending') {
      setQueueView({last:localNotice});
      throw new Error((failure?.message || 'Облако пока не подтвердило отправку.')+
          ' При следующем запуске очередь продолжит с сохранённого периода.');
    }
    demo = null;
    demoAbc = null;
    localOnly = status==='local';
    lastSaved = marker;
    if (marker.account) {
      const saved = savedByAccount.get(marker.account) || {operations:0,finance:0,other:0};
      if (marker.financeOnly) {
        if (marker.financeState!=='payments-only') saved.finance++;
        if (marker.paymentsUpdated) saved.payments = (saved.payments || 0)+1;
      }
      else if (marker.stockOnly || marker.statusOnly || marker.supplementOnly) saved.other++;
      else saved.operations++;
      savedByAccount.set(marker.account,saved);
    }
    if (marker.financeOnly) {
      if (marker.paymentsUpdated) paymentUpdates++;
      if (marker.financeState==='matched') financeMatched++;
      else if (marker.financeState==='replaced') financeReplaced++;
      else if (marker.financeState==='review') financeReview++;
      else if (marker.empty) financeEmpty++;
      else if (!['unverified','payments-only'].includes(marker.financeState)) financeDone++;
    } else if (marker.ordersOnly) orderWindows++;
    else if (marker.stockOnly) stockUpdates++;
    else if (marker.statusOnly) statusUpdates++;
    else if (marker.supplementOnly) ozonUpdates++;
    else done++;
    setQueueView({last:result+(localOnly ? ' · сохранено в браузере' : ' · сохранено в облаке')});
  };
  try {
    const prepared = await window.readSkosMarketplaceCheckpoint();
    signal.throwIfAborted();
    if (prepared) await persist(prepared);
    const loadDailyOrders = rolling && createMarketplaceMonthLoader(config,{...marketplaceRequestDependencies,signal,ordersOnly:true});
    async function syncDailySupplement(task,loadMonth) {
      const {account,month,dailySupplement} = task, key = accountKey(account), attempt = key+'/'+month;
      const stockOnly = dailySupplement==='stock';
      if (isClosed(month)) return;
      const attempted = stockOnly ? attemptedStock : attemptedSupplements;
      const retryKey = attempt+'/daily-'+dailySupplement;
      attempted.add(attempt);
      const retrySupplement = errors=>{
        const temporary = errors.filter(isTemporaryMarketplaceError);
        if (!temporary.length) return false;
        const until = Math.max(0,...temporary.map(issue=>issue.retryAt || 0));
        if (retried.has(retryKey)) {
          defer(until);
          return false;
        }
        retried.add(retryKey);
        attempted.delete(attempt);
        retrying.set(key,{until:Math.max(Date.now()+temporaryRetryDelay,until)});
        return true;
      };
      const base = window.db, baseline = live(), revision = baseline.revision ?? null;
      const label = (stockOnly ? 'Остатки FBO' : 'Статусы WB')+' · '+marketNames[account.market]+' / '+orgName(account.org);
      const progress = message=>setQueueView({compact:'API · '+(stockOnly ? 'остатки FBO' : 'статусы WB'),detail:message+' · '+label,until:0});
      progress('Загружаем');
      let next = baseline.accounts;
      try {
        if (stockOnly) {
          next = await loadMonth(next,task,syncDay,progress);
        } else {
          const result = await wbStatuses.load(account,task,syncDay,next[key].wbStatusMonths,progress);
          if (result.issues.length) {
            if (!result.updated && retrySupplement(result.issues)) return;
            extraIssues.set(attempt+'/statuses',label+' · '+result.issues.map(issue=>issue.message).join(' / '));
            const temporary = result.issues.filter(isTemporaryMarketplaceError);
            if (temporary.length) defer(Math.max(0,...temporary.map(issue=>issue.retryAt || 0)));
          }
          if (result.updated) next = {...next,[key]:{...next[key],wbStatusMonths:result.months}};
        }
      } catch (error) {
        signal.throwIfAborted();
        if (retrySupplement([error])) return;
        retrying.delete(key);
        extraIssues.set(attempt+(stockOnly ? '/stock' : '/statuses'),label+' · '+error.message);
        return;
      }
      retrying.delete(key);
      signal.throwIfAborted();
      if (next===baseline.accounts || isClosed(month)) return;
      if (!canManage() || window.db!==base || (live().revision ?? null)!==revision) {
        throw new Error('База изменилась во время загрузки. Откройте текущую версию и запустите очередь снова.');
      }
      try {
        const patch = monthlyApiPatch(baseline,next,config,managedConnections(settings),task,syncDay);
        const checkpoint = await window.saveSkosMarketplaceCheckpoint(patch,revision,{month,account:key,label,
          stockOnly,statusOnly:!stockOnly});
        await persist(checkpoint);
      } catch (error) {
        if (!error.marketplaceMonthClosed) throw error;
      }
    }
    async function syncDailyOrderTask(task) {
      const {account,month,from,through} = task, key = accountKey(account), attempt = dailyKey(task);
      const today = syncDay, base = window.db, baseline = live(), revision = baseline.revision ?? null;
      const label = dailyOrderLabel(task);
      setQueueView({compact:'API · заказы',detail:'Загружаем · '+label,until:0});
      let next;
      try {
        const saved = baseline.accounts || {};
        const related = Object.fromEntries(Object.entries(saved).filter(([id,row])=>id===key ||
          accountKey(canonicalSummaryOrderAccount(row,resolveOrg))===key));
        const hasAliases = Object.keys(related).some(id=>id!==key);
        const cached = hasAliases ? {...saved,[key]:normalizeMarketplaceOrderCache(related,resolveOrg,{recoverSeparateDates:true})[key]} : saved;
        next = await loadDailyOrders(cached,task,today,(from,through)=>{
          const interval = through && through!==from ? from+' — '+through : from;
          setQueueView({detail:'Загружаем · '+label+(interval ? ' · '+interval : '')});
        });
      } catch (error) {
        signal.throwIfAborted();
        if (isTemporaryMarketplaceError(error) && !retried.has(attempt)) {
          retried.add(attempt);
          retrying.set(key,{until:Math.max(Date.now()+temporaryRetryDelay,error.retryAt || 0)});
          setQueueView({error:'Отложено до повтора · '+label+' · '+error.message});
          return;
        }
        refreshed.add(attempt);
        retrying.delete(key);
        const note = label+' · '+error.message;
        if ([401,403].includes(error.status) || error.workerOperationUnavailable) failed.set(key,note);
        else extraIssues.set(key+'/'+month+'/orders/'+from,note);
        if (isTemporaryMarketplaceError(error)) defer(error.retryAt);
        setQueueView({error:'Ошибка · '+note});
        return;
      }
      if (retrying.delete(key)) setQueueView({error:''});
      const entry = next[key], observed = entry.lastOrderRequest;
      const issues = observed?.postingIssues || [];
      if (issues.length) extraIssues.set(key+'/'+month+'/orders/'+from,label+' · '+issues.join(' / '));
      if (observed && !observed.postingPartial) {
        const ranges = entry.dailyOrderCheck?.date===today ? entry.dailyOrderCheck.ranges : [];
        entry.dailyOrderCheck = {date:today,ranges:[...new Set([...ranges,dailyOrderRangeKey(task)])]};
      }
      const monthEnd = window.stockMonthEnd(month);
      const returnTask = {...task,through:monthEnd<today ? monthEnd : today};
      const returnKey = key+'/'+month+'/daily-returns';
      if (!attemptedSupplements.has(returnKey) && summaryOzonReturnsNeeded(returnTask,entry,today,rollingOrderStart(today))) {
        attemptedSupplements.add(returnKey);
        try {
          setQueueView({detail:'Обновляем возвраты · '+label});
          const result = await loadOzonOrderReturns(config,account,month,today,entry,{...marketplaceRequestDependencies,signal});
          entry.orders = result.facts;
          entry.ozonReturnMonths = {...entry.ozonReturnMonths,[month]:{...result.summary,checked:today}};
        } catch (error) {
          signal.throwIfAborted();
          extraIssues.set(returnKey,'Возвраты Ozon · '+label+' · '+error.message);
          if (isTemporaryMarketplaceError(error)) defer(error.retryAt);
        }
      }
      signal.throwIfAborted();
      if (!canManage() || window.db!==base || (live().revision ?? null)!==revision) {
        throw new Error('База изменилась во время загрузки заказов. Откройте текущую версию и запустите очередь снова.');
      }
      const patch = {...baseline,accounts:next,revision:crypto.randomUUID()};
      const checkpoint = await window.saveSkosMarketplaceCheckpoint(patch,revision,{month,account:key,from,through,
        label,ordersOnly:true});
      await persist(checkpoint);
      refreshed.add(attempt);
    }
    const financeToday = syncDay;
    const financeTasks = skipFinance ? [] : planMarketplaceFinanceMonths(accounts,live().financeChecks || {},financeToday,selectedMonth,{automatic,isClosed})
      .filter(task=>selectedPeriod(task.month));
    const financeAttempts = new Set(), financeBlocked = new Set(), financeRetries = new Map();
    function nextFinancePlan() {
      let next;
      for (const task of financeTasks) {
        const {account,month} = task, key = accountKey(account), attempt = key+'/'+month;
        if (financeAttempts.has(attempt) || financeBlocked.has(key) || isClosed(month)) continue;
        const inactiveThrough = selectedMonth ? '' : inactiveCabinetMonth(account,financeToday);
        const check = live().financeChecks?.[key]?.[month];
        if (inactiveThrough && (month>inactiveThrough || (check?.empty && check.checked>window.stockMonthEnd(month) &&
            (account.market!=='YM' || check.sourceVersion===yandexFinanceSourceVersion)))) continue;
        const until = Math.max(marketplacePauseUntil(requestTiming,account.market,'finance'),financeRetries.get(attempt) || 0);
        if (until<=Date.now()) return {task,until:0};
        if (!next || until<next.until) next = {task,until};
      }
      return next;
    }
    async function syncFinanceTask({account,month}) {
      signal.throwIfAborted();
      const key = accountKey(account), attempt = key+'/'+month;
      financeAttempts.add(attempt);
      const baseline = live(), revision = baseline.revision ?? null, base = window.db;
      const label = queueLabel({account,month})+' · финансовый отчёт';
      const rawOrgName = id=>base.orgs.find(row=>row.id===id)?.name;
      const org = rawOrgName(account.org);
      const shops = managedConnections(settings).filter(row=>row.market===account.market && rawOrgName(row.org)===org &&
        marketplaceMonthInPeriod(row,month));
      const scope = planFinanceReportImport(base,account,org,month,{
        allowReplacement:month<financeToday.slice(0,7),
        unscoped:shops.length===1 && accountKey(shops[0])===key,
        auditProtected:true
      });
      if (scope.blocked) {
        rememberFinanceIssue(key,month,scope.reason);
        extraIssues.set(key+'/'+month+'/finance',label+' · '+scope.reason);
        return;
      }
      const previous = window.skosClone(scope.previous);
      setQueueView({compact:rolling ? 'API · финансы' : 'API · '+month,detail:'Загружаем · '+label,until:0});
      let finance, sourceIssue = '', oldReportRejected = false;
      const progress = message=>setQueueView({detail:label+' · '+message});
      try {
        finance = await loadFinanceReport(config,account,month,financeToday,signal,progress);
        if (finance?.report) finance.report.financeThrough = [financeToday,window.stockMonthEnd(month)].sort()[0];
      } catch (error) {
        signal.throwIfAborted();
        if (isClosed(month)) return;
        if (isTemporaryMarketplaceError(error) && !financeRetries.has(attempt)) {
          financeAttempts.delete(attempt);
          financeRetries.set(attempt,Math.max(Date.now()+temporaryRetryDelay,error.retryAt || 0));
          setQueueView({last:'Отложено до автоматического повтора · '+label+' · '+error.message});
          return;
        }
        if (isTemporaryMarketplaceError(error)) defer(error.retryAt);
        const disconnected = [401,403].includes(error.status) || error.message.includes('опубликована ли версия Worker');
        if (disconnected) financeBlocked.add(key);
        sourceIssue = error.message;
        oldReportRejected = Boolean(error.olderOrderReportRejected);
        rememberFinanceIssue(key,month,sourceIssue);
        extraIssues.set(attempt+'/finance',label+' · '+sourceIssue);
        if (account.market!=='YM' || disconnected || isTemporaryMarketplaceError(error)) return;
      }
      if (isClosed(month)) return;
      const previousCheck = baseline.financeChecks?.[key]?.[month] || {};
      let payments = previousCheck.payments;
      const expected = finance?.report?.expectedPayout;
      const hasCompletePayout = expected!=null && !finance.report.partialDetails?.includes('expectedPayout');
      if (account.market==='YM' && !hasCompletePayout && (!payments || payments.checked!==financeToday ||
          previousCheck.sourceVersion!==yandexFinanceSourceVersion)) {
        try {
          progress('Загружаем отдельный отчёт о платежах');
          const result = await loadYandexPayments(config,account,month,financeToday,signal,progress);
          if (result && (!result.partial || !payments || payments.partial || payments.through<result.through)) {
            payments = {...result,checked:financeToday};
          }
          if (result?.partial) {
            const excluded = [[result.partial.undated,'без даты'],[result.partial.withoutId,'без ID транзакции'],
              [result.partial.unknownType,'с неизвестным типом']].filter(([count])=>count>0);
            const note = 'Отчёт о платежах частичный. Исключены строки '+excluded.map(([count,label])=>label+' — '+count).join(', ')+'.';
            sourceIssue = [sourceIssue,note].filter(Boolean).join(' · ');
            rememberFinanceIssue(key,month,sourceIssue);
            extraIssues.set(attempt+'/finance',label+' · '+sourceIssue);
          }
        } catch (error) {
          signal.throwIfAborted();
          if (isClosed(month)) return;
          if (isTemporaryMarketplaceError(error)) defer(error.retryAt);
          sourceIssue = [sourceIssue,'Отчёт о платежах: '+error.message].filter(Boolean).join(' · ');
          rememberFinanceIssue(key,month,sourceIssue);
          extraIssues.set(attempt+'/finance',label+' · '+sourceIssue);
        }
      }
      if (isClosed(month) || (!finance && sourceIssue && payments===previousCheck.payments)) return;
      if (!canManage() || window.db!==base || (live().revision ?? null)!==revision) {
        throw new Error('База изменилась во время загрузки финансового отчёта. Повторите из текущей версии.');
      }
      const reconciled = !finance && payments ? {finance:null,state:'payments-only'} :
        reconcileFinanceReport(finance,previous,{auditOnly:scope.auditOnly});
      const {state} = reconciled;
      const empty = state==='empty';
      const paymentsUpdated = Boolean(payments && payments!==previousCheck.payments);
      const retryOn = oldReportRejected && state==='payments-only' && payments.through===window.stockMonthEnd(month)
        ? shiftDays(financeToday,7) : '';
      if (paymentsUpdated && sourceIssue) {
        const note = sourceIssue+(payments.partial ? ' Сохранена подтверждённая часть отчёта о платежах.' :
          ' Отдельный отчёт о платежах получен.');
        rememberFinanceIssue(key,month,note);
        extraIssues.set(attempt+'/finance',label+' · '+note);
      }
      const descriptions = {
        matched:' · сумма к выплате совпала',
        replaced:' · прежний отчёт заменён после сверки суммы к выплате',
        unverified:' · недостаточно данных о сумме к выплате для замены',
        'payments-only':' · сохранён отдельно отчёт о платежах'
      };
      if (state==='review') {
        descriptions.review = ' · сумма к выплате в учёте '+amount(reconciled.payout.saved/100)+
          ', по API '+amount(reconciled.payout.api/100)+' · требуется сверка связанных документов или партий';
      }
      if (state==='unverified' || state==='review') extraIssues.set(attempt+'/finance',label+descriptions[state]);
      const report = finance?.report;
      const realizationConfirmed = !report?.partialDetails?.some(field=>['rev','ret','realizationNet'].includes(field));
      const reconciliation = account.market==='OZON' && state==='matched' && hasCompletePayout &&
        realizationConfirmed && Number.isFinite(report?.realizationNet) && {
          expectedCents:window.reportCents(expected),realization:report.realizationNet,
          ...(Number.isFinite(report.reverseLogistics) && !report.partialDetails?.includes('reverseLogistics') &&
            {reverseLogistics:report.reverseLogistics})
        };
      const financeChecks = {...baseline.financeChecks,[key]:{...baseline.financeChecks?.[key],
        [month]:{checked:sourceIssue && (!finance || !payments) ? '' : financeToday,empty,state,
          ...(account.market==='YM' && {sourceVersion:yandexFinanceSourceVersion}),
          ...(account.market==='OZON' && {sourceVersion:ozonFinanceSourceVersion}),
          ...(retryOn && {retryOn}),
          ...(reconciliation && {reconciliation}),
          ...(payments && {payments}),...(reconciled.payout && {payout:reconciled.payout})}}};
      const patch = {...baseline,financeChecks,revision:crypto.randomUUID()};
      let checkpoint;
      try {
        checkpoint = await window.saveSkosMarketplaceCheckpoint(patch,revision,
          {month,account:key,label:label+(descriptions[state] || ''),financeOnly:true,financeState:state,empty,paymentsUpdated},reconciled.finance);
      } catch (error) {
        if (error.marketplaceMonthClosed) return;
        if (!error.financeConflict) throw error;
        rememberFinanceIssue(key,month,error.message);
        extraIssues.set(key+'/'+month+'/finance',label+' · '+error.message);
        return;
      }
      await persist(checkpoint);
      if (!sourceIssue) rememberFinanceIssue(key,month,'');
      if (account.market==='YM') {
        if (!sourceIssue || finance) {
          localStorage.removeItem(yandexFinanceJobKey(account,month,'orders'));
          localStorage.removeItem(yandexFinanceJobKey(account,month,'services'));
        }
        if (payments?.checked===financeToday) localStorage.removeItem(yandexFinanceJobKey(account,month,'payments'));
      }
    }
    let preferFinance = true;
    const loadMonth = createMarketplaceMonthLoader(config,{signal,...marketplaceRequestDependencies});
    while (!signal.aborted && canManage()) {
      const nextTaskPlan = nextTask();
      const operationsReady = nextTaskPlan && nextTaskPlan.until<=Date.now();
      const readyTask = operationsReady && nextTaskPlan.task;
      const currentOrdersReady = !selectedMonth && readyTask && !readyTask.onlySupplement &&
        (rolling ? readyTask.priority<2 : readyTask.month===window.today().slice(0,7));
      const financePlan = !currentOrdersReady && (preferFinance || !operationsReady) ? nextFinancePlan() : null;
      if (financePlan && financePlan.until<=Date.now()) {
        await syncFinanceTask(financePlan.task);
        preferFinance = false;
        continue;
      }
      if (!operationsReady) {
        const pending = financePlan && (!nextTaskPlan || financePlan.until<nextTaskPlan.until) ? financePlan : nextTaskPlan;
        if (!pending) break;
        await waitForMarketplaceRetry(run,pending.task,pending.until);
        continue;
      }
      const {task} = nextTaskPlan;
      preferFinance = true;
      if (rolling) {
        if (task.dailySupplement) await syncDailySupplement(task,loadMonth);
        else await syncDailyOrderTask(task);
        continue;
      }
      const key = accountKey(task.account), attempt = key+'/'+task.month;
      const baseline = live(), today = window.today(), base = window.db;
      const wbStatusTask = task.account.market==='WB' && task.onlySupplement &&
        isWbStatusNeeded(task,baseline.accounts?.[key],today,attempt);
      const wbStockTask = task.account.market==='WB' && task.onlySupplement && !wbStatusTask;
      const attemptKey = wbStockTask ? attempt+'/stock' : attempt;
      const label = queueLabel(task);
      const revision = baseline.revision ?? null;
      setQueueView({compact:'API · '+task.month,detail:'Загружаем · '+label,until:0});
      let next, range = '';
      try {
        next = task.onlySupplement && !wbStockTask ? {...baseline.accounts,[key]:{org:task.account.org,
          market:task.account.market,store:task.account.store || '',orders:[],...baseline.accounts?.[key]}} :
          await loadMonth(baseline.accounts || {},task,today,(from,through)=>{
          range = from+(through && through!==from ? ' — '+through : '');
          setQueueView({detail:'Загружаем · '+label+' · '+range});
        });
      } catch (error) {
        if (signal.aborted) break;
        if (isClosed(task.month)) continue;
        const note = label+(range && !error.message.includes(range) ? ' · '+range : '')+' · '+error.message;
        if (isTemporaryMarketplaceError(error) && !retried.has(attemptKey)) {
          retried.add(attemptKey);
          retrying.set(key,{until:Math.max(Date.now()+temporaryRetryDelay,error.retryAt || 0),note});
          setQueueView({error:'Отложено до повтора · '+note});
          continue;
        }
        retrying.delete(key);
        if (wbStockTask) {
          attemptedWbStock.add(attempt);
          extraIssues.set(attemptKey,'Остатки WB · '+note);
          setQueueView({error:'Остатки WB · '+error.message});
          continue;
        }
        failed.set(key,note);
        if (isTemporaryMarketplaceError(error)) defer(error.retryAt);
        setQueueView({error:'Ошибка · '+note});
        continue;
      }
      if (isClosed(task.month)) continue;
      if (retrying.delete(key)) {
        const pending = [...retrying.values()].at(-1);
        setQueueView({error:pending ? 'Отложено до повтора · '+pending.note : ''});
      }
      const work = ozonMonthWork(task,next[key],today,Boolean(selectedMonth));
      const synced = next[key].syncedMonths?.[task.month];
      if (!task.onlySupplement && task.account.market==='OZON') {
        if (synced?.postingIssues?.length) {
          extraIssues.set(attempt+'/postings','Отправления · '+label+' · '+synced.postingIssues.join(' / '));
        } else extraIssues.delete(attempt+'/postings');
        if (synced?.stockIssue) {
          extraIssues.set(attempt+'/ozon-stock','Остатки Ozon · '+label+' · '+synced.stockIssue);
        } else extraIssues.delete(attempt+'/ozon-stock');
      }
      let updatedSupplement = Boolean(wbStockTask);
      if (wbStockTask) extraIssues.delete(attemptKey);
      if (wbStatusTask) {
        setQueueView({detail:'Загружаем статусы WB · '+label});
        const result = await wbStatuses.load(task.account,task,today,next[key].wbStatusMonths,
          progress=>setQueueView({detail:progress+' · '+label}));
        if (result.updated && !window.db.locked?.[task.month]) {
          next[key].wbStatusMonths = result.months;
          updatedSupplement = true;
        }
        if (result.issues.length) {
          const note = 'Статусы WB · '+label+' · '+result.issues.map(error=>error.message).join(' / ');
          const retryable = result.issues.filter(isTemporaryMarketplaceError);
          const statusAttempt = attempt+'/statuses';
          if (!result.updated && retryable.length && !retried.has(statusAttempt)) {
            retried.add(statusAttempt);
            retrying.set(key,{until:Math.max(Date.now()+temporaryRetryDelay,...retryable.map(error=>error.retryAt || 0)),note});
            setQueueView({error:'Отложено до повтора · '+note});
            continue;
          }
          if (retryable.length) defer(Math.max(...retryable.map(error=>error.retryAt || 0)));
          extraIssues.set(statusAttempt,note);
        }
      }
      if (work.returns && !isClosed(task.month)) {
        try {
          setQueueView({detail:'Обновляем возвраты · '+label});
          const result = await loadOzonOrderReturns(config,task.account,task.month,today,next[key],
            {...marketplaceRequestDependencies,signal});
          if (!window.db.locked?.[task.month]) {
            next[key].orders = result.facts;
            next[key].ozonReturnMonths = {...next[key].ozonReturnMonths,[task.month]:{...result.summary,checked:today}};
            updatedSupplement = true;
          }
          extraIssues.delete(attempt+'/returns');
        } catch (error) {
          if (signal.aborted) break;
          if (isTemporaryMarketplaceError(error)) defer(error.retryAt);
          extraIssues.set(attempt+'/returns','Возвраты · '+label+' · '+error.message);
        }
      }
      if (work.balance && !isClosed(task.month)) {
        try {
          setQueueView({detail:'Загружаем начисления · '+label});
          const result = await readOzonBalanceDetails(config,task.account,task.month,today,{...marketplaceRequestDependencies,signal});
          next[key].ozonBalanceMonths = {...next[key].ozonBalanceMonths,[task.month]:{...result,through:task.through,checked:today}};
          updatedSupplement = true;
          extraIssues.delete(attempt+'/balance');
        } catch (error) {
          if (signal.aborted) break;
          if (isTemporaryMarketplaceError(error)) defer(error.retryAt);
          extraIssues.set(attempt+'/balance','Начисления · '+label+' · '+error.message);
        }
      }
      if (task.account.market!=='WB' || wbStatusTask) attemptedSupplements.add(attempt);
      if (wbStockTask) attemptedStock.add(attempt);
      if (signal.aborted) break;
      if (isClosed(task.month)) continue;
      if (!canManage() || window.db!==base || (live().revision ?? null)!==revision) {
        throw new Error('База изменилась во время загрузки. Откройте текущую версию и запустите очередь снова.');
      }
      if (task.onlySupplement && !updatedSupplement) continue;
      const patch = monthlyApiPatch(baseline,next,config,managedConnections(settings),task,today);
      const failedSources = [
        ['postings','отправления Ozon'],
        ['ozon-stock','остатки Ozon'],
        ['returns','возвраты Ozon'],
        ['balance','начисления Ozon'],
        ['statuses','статусы WB'],
        ['stock','остатки WB']
      ].filter(([source])=>extraIssues.has(attempt+'/'+source)).map(([,name])=>name);
      const hasFinanceIssue = extraIssues.has(attempt+'/finance');
      const returns = next[key].ozonReturnMonths?.[task.month];
      const unknownReturnType = returns?.unclassified || returns?.unmatched;
      const note = [
        failedSources.length ? 'требуется проверка: '+failedSources.join(', ') : '',
        unknownReturnType ? 'для части операций API не подтвердил тип возврата' : '',
        hasFinanceIssue ? 'финансовый отчёт требует проверки' : ''
      ].filter(Boolean).map(message=>' · '+message).join('');
      const empty = !task.onlySupplement && next[key].syncedMonths?.[task.month]?.empty &&
        !failedSources.length && !unknownReturnType &&
        (task.account.market!=='OZON' || next[key].ozonBalanceMonths?.[task.month]?.accrued===0);
      const supplementOnly = Boolean(task.onlySupplement && task.account.market==='OZON');
      const sourceLabel = wbStockTask ? ' · остатки WB' : wbStatusTask ? ' · статусы WB' : supplementOnly ?
        ' · возвраты и начисления Ozon' : ' · операции';
      let checkpoint;
      try {
        checkpoint = await window.saveSkosMarketplaceCheckpoint(patch,revision,{month:task.month,account:key,
          label:label+sourceLabel+note,empty:Boolean(empty),stockOnly:Boolean(wbStockTask),
          statusOnly:Boolean(wbStatusTask),supplementOnly});
      } catch (error) {
        if (error.marketplaceMonthClosed) continue;
        throw error;
      }
      await persist(checkpoint);
      if (!task.onlySupplement) refreshed.add(key);
    }
    const noWork = rolling ? 'Доступные заказы за последние 90 дней уже проверены.' : selectedMonth
      ? isClosed(selectedMonth) ? 'Месяц '+selectedMonth+' закрыт. Для загрузки исправления откройте этот месяц.'
        : 'За '+selectedMonth+' нет доступных данных для загрузки. Проверьте периоды активных кабинетов и глубину истории API.'
      : 'Доступные данные в периодах активных кабинетов уже проверены. Для повторной загрузки выберите месяц.';
    const issues = [...failed.values(),...extraIssues.values()];
    const lastPeriod = lastSaved?.account && lastSaved.account+'/'+lastSaved.month+'/';
    const highlightedIssue = (lastPeriod && [...extraIssues].find(([id])=>id.startsWith(lastPeriod))?.[1]) || issues[0] || '';
    const complete = [
      financeDone ? 'Финансовых отчётов загружено: '+financeDone+'.' : '',
      financeEmpty ? 'Финансовых периодов без операций: '+financeEmpty+'.' : '',
      financeMatched ? 'Отчётов с совпадающей суммой: '+financeMatched+'.' : '',
      financeReplaced ? 'Отчётов заменено после сверки: '+financeReplaced+'.' : '',
      financeReview ? 'Отчётов с расхождением для сверки: '+financeReview+'.' : '',
      paymentUpdates ? 'Отчётов о платежах Маркета: '+paymentUpdates+'.' : '',
      orderWindows ? 'Сохранено интервалов заказов по кабинетам: '+orderWindows+'.' : '',
      done ? 'Месяцев с обновлёнными операциями по кабинетам: '+done+'.' : '',
      stockUpdates ? 'Обновлено складских отчётов WB: '+stockUpdates+'.' : '',
      statusUpdates ? 'Обновлено месяцев со статусами WB: '+statusUpdates+'.' : '',
      ozonUpdates ? 'Месяцев с обновлением возвратов или начислений Ozon: '+ozonUpdates+'.' : '',
      issues.length>1 ? 'Все замечания доступны в строках кабинетов.' : ''
    ].filter(Boolean).join(' ');
    const detail = signal.aborted ? 'Очередь остановлена.' : complete || (extraIssues.size ? '' : noWork);
    setQueueView({detail:detail+(localOnly ? ' Первая публикация доступна по кнопке «Облако».' : ''),
      issue:signal.aborted ? '' : highlightedIssue});
  } catch (error) {
    if (!signal.aborted) defer();
    runError = signal.aborted ? '' : error.message;
    setQueueView({detail:signal.aborted ? 'Очередь остановлена.' : runError});
  } finally {
    try {
      const results = readSyncResults();
      for (const account of connections) {
        const key = accountKey(account);
        const skipped = connectionReadiness(settings,account);
        const issues = [failed.get(key),...Array.from(extraIssues).filter(([attempt])=>attempt.startsWith(key+'/'))
          .map(([,message])=>message),...(!skipped && runError ? [runError] : [])].filter(Boolean);
        results[key] = {day:syncDay,month:selectedMonth || '',saved:savedByAccount.get(key),
          ...(skipped && {skipped}),issues,stopped:signal.aborted};
      }
      localStorage.setItem(syncResultsKey,JSON.stringify(results));
    } catch {}
    if (rolling && !orderScope && canManage()) {
      rememberAutomaticSync(signal.aborted ? Date.now()+autoSyncRetryDelay : retryAt,syncDay);
    }
    syncing = false;
    queue = null;
    setQueueView({compact:'',until:0,nextMonth:''});
    if (canManage() && window.db.tab==='dash') window.renderDashTab?.();
  }
}

async function checkAutomaticSync() {
  const ready = ()=>canManage() && !isDemo() && !syncing && !pendingSummaryOrderSync && !marketplaceSettingsBusy() &&
    navigator.onLine!==false && automaticSyncEnabled() && automaticSyncDue();
  if (autoStarting || !ready()) return;
  const settings = getSettings();
  if (!readySummaryOrderAccounts(settings,marketplaceOrgResolver(marketplaceIdentity()),{}).length) return;
  autoStarting = true;
  let started = false;
  try {
    await withMarketplaceQueue(()=>{
      if (!ready()) return;
      started = true;
      return syncMarketplaceMonths(settings,undefined,{automatic:true,rolling:true});
    });
  } catch {
    rememberAutomaticSync(Date.now()+autoSyncRetryDelay);
  } finally {
    autoStarting = false;
    if (started && window.db.tab==='dash') window.renderDashTab?.();
  }
}

const canonicalSummaryOrderAccount = (account,resolveOrg)=>({...account,org:resolveOrg(account.org),
  market:marketplaceMarket(account.market)});

const summaryISODate = value=>/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;

window.summaryOrderHistoryScope = request=>{
  if (!request) return null;
  const today = window.today();
  const yearValue = String(request.year || 'ALL');
  const year = /^\d{4}$/.test(yearValue) ? yearValue : 'ALL';
  const monthValue = String(request.month || 'ALL').padStart(2,'0');
  const month = /^(0[1-9]|1[0-2])$/.test(monthValue) ? monthValue : 'ALL';
  const selectedMonth = month==='ALL' ? '01' : month;
  const from = request.from || (year==='ALL' ? startDate : year+'-'+selectedMonth+'-01');
  const end = request.through || (year==='ALL' ? today : window.stockMonthEnd(year+'-'+(month==='ALL' ? '12' : month)));
  const through = end>today ? today : end;
  if (![from,end].every(summaryISODate) || (from>through && !request.includeToday)) return null;
  return {...request,year,month,from,through,includeToday:Boolean(request.includeToday)};
};

function readySummaryOrderAccounts(settings,resolveOrg,scope) {
  const permitted = collectionScope(settings);
  if (!permitted) return [];
  const accounts = new Map();
  for (const configured of managedConnections(settings)) {
    if (configured.archived || configured.paused || !inCollection(configured,permitted)) continue;
    const account = canonicalSummaryOrderAccount(configured,resolveOrg);
    const key = accountKey(account);
    if (!marketplaceAccountInScope(account,scope,key) || !marketplaceWorker(settings,account.market)) continue;
    let token = tokenOf(settings,configured);
    if (!token) {
      const tokens = new Set(settings.accounts.filter(item=>item.token &&
        accountKey(canonicalSummaryOrderAccount(item,resolveOrg))===key &&
        ['client','business'].every(field=>!item[field] || !account[field] || String(item[field])===String(account[field])))
        .map(item=>item.token));
      if (tokens.size===1) [token] = tokens;
    }
    if (token && (!accounts.has(key) || accountKey(configured)===key)) accounts.set(key,{...account,token});
  }
  return [...accounts.values()];
}

function summaryOzonReturnsNeeded(task,account,today,earliest) {
  const {month,through} = task, start = month+'-01';
  if (task.account.market!=='OZON' || start<earliest) return false;
  const coverage = syncedMonthRanges(account)[month];
  if (!coverage?.from || !coverage.through || coverage.empty || coverage.postingPartial ||
      coverage.from>start || coverage.through<through) return false;
  const returns = account.ozonReturnMonths?.[month];
  return !returns || returns.postingPartial || (month>=recentStart(today).slice(0,7) && returns.checked!==today);
}

let pendingSummaryOrderSync, summaryOrderStatus = '';

function includesRollingDate(selection,today) {
  if (!selection) return false;
  const earliest = marketplaceMarket(selection.market)==='WB' ? wbAvailableFrom(today) : rollingOrderStart(today);
  const from = [selection.from,earliest,startDate,collectionStart].sort().at(-1);
  for (let start=from.slice(0,7)+'-01';start<=selection.through;) {
    const month = start.slice(0,7);
    const end = window.stockMonthEnd(month);
    if (end>=from && (selection.year==='ALL' || month.slice(0,4)===selection.year) &&
        (selection.month==='ALL' || month.slice(5)===selection.month)) return true;
    start = shiftDays(end,1);
  }
  return false;
}

window.summaryOrderHistoryStatus = request=>{
  const selection = window.summaryOrderHistoryScope(request);
  const canLoadSelection = includesRollingDate(selection,window.today());
  const loading = Boolean(queue?.rolling || autoStarting || pendingSummaryOrderSync);
  const text = !selection ? '' : !canLoadSelection ? 'За этот период показана сохранённая история заказов.' :
    loading ? (queue?.rolling ? queueView.detail : '') || 'Запускаем ежедневное обновление заказов…' :
    navigator.onLine===false ? 'Нет подключения к сети. Показаны сохранённые заказы.' : summaryOrderStatus;
  return {loading,text,canLoadSelection};
};

window.refreshSummaryOrderHistory = request=>{
  if (!request) return '';
  if (request.force && canManage() && !isDemo() && navigator.onLine!==false && !pendingSummaryOrderSync) {
    const base = window.db, selection = marketScope({...request,scheme:'ALL'});
    const settings = getSettings(), resolveOrg = marketplaceOrgResolver(marketplaceIdentity());
    if (!readySummaryOrderAccounts(settings,resolveOrg,selection).length) {
      summaryOrderStatus = 'Для выбранных кабинетов нет готового подключения API в этом браузере.';
    } else if (queue?.rolling && !queue.scope) {
      return window.summaryOrderHistoryStatus(request).text;
    } else if (!navigator.locks && syncing) {
      summaryOrderStatus = 'API занят другой загрузкой. Повторите после её завершения.';
    } else {
      summaryOrderStatus = '';
      const run = ()=>{
        if (canManage() && window.db===base) {
          return syncMarketplaceMonths(getSettings(),undefined,{rolling:true,orderScope:selection,skipFinance:true});
        }
      };
      const controller = new AbortController();
      const promise = Promise.resolve().then(()=>navigator.locks ?
        navigator.locks.request(marketplaceQueueLock,{signal:controller.signal},run) : run());
      pendingSummaryOrderSync = controller;
      promise.catch(()=>{
        if (!controller.signal.aborted) summaryOrderStatus='Не удалось запустить загрузку заказов.';
      }).finally(()=>{
        if (pendingSummaryOrderSync===controller) pendingSummaryOrderSync = undefined;
        if (window.db===base && window.db.tab==='dash') window.renderDashTab?.();
      });
    }
  } else if (!request.force && !pendingSummaryOrderSync) {
    checkAutomaticSync();
  }
  return window.summaryOrderHistoryStatus(request).text;
};

// Summary and Settings share the daily queue. Changing Summary filters does not start historical import jobs.
window.refreshSummaryMarketplace = ()=>checkAutomaticSync();

function openSettings(startSync = false) {
  if (!canManage() || document.getElementById('skos-api-dialog')) return;
  const settings = getSettings();
  const dialog = document.createElement('dialog');
  dialog.className = 'card market-api-dialog';
  dialog.id = 'skos-api-dialog';
  const workerKeyField = (id,label,value) => `<div>
    <label for="${id}">${esc(label)}</label>
    <div class="worker-key-control">
      <input id="${id}" type="password" class="input" name="relayKey" autocomplete="off" spellcheck="false" value="${esc(value)}">
      <button type="button" class="btn" data-worker-key-toggle="${esc(label)}" aria-controls="${id}" aria-label="Показать ${esc(label)}">Показать</button>
    </div>
  </div>`;
  dialog.innerHTML = `<header class="market-api-toolbar">
      <div class="card-header"><h2>Настройки API</h2><button type="button" class="btn" data-close>Закрыть</button></div>
      <div class="market-api-toolbar-actions">
        <p data-ready-count class="section-hint"></p>
        <div class="row-actions">
          <button type="button" class="btn" data-new-connection>Добавить кабинет</button>
          <button class="btn btn-primary" type="button" data-sync>Синхронизировать 9 кабинетов</button>
        </div>
      </div>
    </header>
    <details data-collection-scope>
      <summary class="btn">Кабинеты для сбора с 01.12.2026</summary>
      <div data-collection-scope-cabinets></div>
    </details>
    <details data-worker-settings>
      <summary class="btn">Настройки Worker</summary>
      <form data-relay class="form-grid" autocomplete="off">
      <label>Адрес общего Worker<input type="url" class="input" name="skos-worker-url" autocomplete="off" value="${esc(settings.proxy)}" placeholder="https://…workers.dev"></label>
      ${workerKeyField('skos-worker-key-ozon','Ключ общего Worker',settings.relayKey)}
      <label>Пауза между запросами, мс<input class="input" type="number" min="2000" max="60000" step="100" name="pause" value="${esc(settings.pause)}"></label>
      <button class="btn" type="submit">Сохранить Worker</button>
      </form>
      <details>
      <summary class="btn">Отдельные Worker для WB и Яндекс Маркета</summary>
      ${['WB','YM'].map(market=>`<form data-market-relay="${market}" class="form-grid" autocomplete="off">
        <label>Адрес Worker ${marketNames[market]}<input type="url" class="input" name="proxy" autocomplete="off" value="${esc(settings.workers?.[market]?.proxy || '')}" placeholder="https://…workers.dev"></label>
        ${workerKeyField('skos-worker-key-'+market.toLowerCase(),'Ключ Worker '+marketNames[market],settings.workers?.[market]?.relayKey || '')}
        <button class="btn" type="submit">Сохранить Worker ${marketNames[market]}</button>
      </form>`).join('')}
      <p class="section-hint">Площадки без отдельного адреса используют общий Worker.</p>
      </details>
    </details>
    <div class="market-api-tabs">
      <div class="row-actions">
        <button type="button" class="btn" data-connection-tab="current" aria-pressed="true">Кабинеты</button>
        <button type="button" class="btn" data-connection-tab="archive" aria-pressed="false">Архив</button>
      </div>
      <select class="select" data-market-filter aria-label="Маркетплейс">
        <option value="ALL">Все площадки</option>
        ${Object.entries(marketNames).map(([id,label])=>select(id,'ALL',label)).join('')}
      </select>
    </div>
    <form data-market-account class="form-grid" hidden>
      <label>Юрлицо<select class="select" name="org" id="api-org" required></select></label>
      <button type="button" class="btn" data-quick-org aria-label="Добавить юрлицо в справочник">+ Юрлицо</button>
      <label>Площадка<select class="select" name="market">${window.directoryMarketplaces().map(([id,name])=>select(id,'WB',name)).join('')}</select></label>
      <label>Название магазина<input class="input" name="shopName" required maxlength="100" autocomplete="off"></label>
      <label data-client hidden>Client ID Ozon<input class="input" name="client" inputmode="numeric"></label>
      <label data-business hidden>ID бизнеса ЯМ<input class="input" name="business" inputmode="numeric"></label>
      <label data-store hidden>ID магазина ЯМ (Campaign ID)<input class="input" name="store" inputmode="numeric"></label>
      <label>Ключ API<input type="password" class="input" name="token" autocomplete="off"></label>
      <p class="section-hint" data-token-note></p>
      <details data-account-period>
        <summary>Период кабинета</summary>
        <label>С<input type="month" class="input" name="syncFrom" min="${defaultMarketplaceMonth}" value="${defaultMarketplaceMonth}"></label>
        <label>По<input type="month" class="input" name="syncTo" min="${defaultMarketplaceMonth}"></label>
      </details>
      <div data-cabinet-feedback hidden>
        <p role="alert" data-cabinet-error></p>
        <button class="btn" type="button" data-cabinet-match hidden>Открыть кабинет</button>
      </div>
      <div class="row-actions">
        <button class="btn btn-primary" type="submit">Сохранить кабинет</button>
        <button class="btn" type="button" data-cancel-connection>Отмена</button>
      </div>
      <details>
        <summary>Проверка ключа</summary>
        <button class="btn" type="button" data-test-connection>Проверить соединение</button>
      </details>
    </form>
    <div data-accounts></div>
    <div data-queue-progress hidden>
      <p data-queue-last></p>
      <p data-queue-detail role="status"></p>
      <p data-queue-issue hidden></p>
      <p data-queue-error class="text-red" hidden></p>
      <p data-queue-countdown hidden></p>
      <div class="row-actions" data-queue-controls hidden>
        <button class="btn btn-danger" type="button" data-queue-stop>Остановить очередь</button>
      </div>
    </div>
    <p role="status" data-api-notice style="white-space:pre-line"></p>
    <label><input type="checkbox" data-auto-sync> Обновлять данные ежедневно, пока SKOS открыт</label>
    <details data-advanced-sync>
      <summary class="btn">Дополнительно</summary>
      <label data-stock-accounting><input type="checkbox"> Включать сверенные остатки FBO в активы. Склад РФ учитывается отдельно.</label>
      <div class="row-actions">
        <label>Месяц повторной загрузки <input type="month" class="input" data-sync-month min="${defaultMarketplaceMonth}" max="${window.today().slice(0,7)}" value="${recentStart(window.today()).slice(0,7)}"></label>
        <button class="btn" type="button" data-refresh-month>Загрузить выбранный месяц повторно</button>
      </div>
      <p class="section-hint" data-wb-period hidden>Статистика заказов и продаж WB доступна с ${wbAvailableFrom(window.today())}. Финансовые отчёты и архив FBS используют свои периоды API.</p>
      <div class="row-actions">
        <button class="btn" type="button" data-demo>Загрузить тестовые данные 2026</button>
        <button class="btn" type="button" data-clean-demo>Очистить тестовые данные</button>
        <button class="btn btn-danger" type="button" data-clear-old-reports>Очистить старые отчёты МП (старт с 2026 по API)</button>
      </div>
    </details>
    <button type="button" class="btn" data-copy-ozon-audit hidden>Скопировать сверку по дням</button>`;
  const by = selector=>dialog.querySelector(selector);
  const status = by('[data-api-notice]');
  const relay = by('[data-relay]');
  const workerSettings = by('[data-worker-settings]');
  workerSettings.open = !marketplaceWorker(settings,'OZON');
  const cabinet = by('[data-market-account]');
  const cabinetFeedback = by('[data-cabinet-feedback]');
  const cabinetError = by('[data-cabinet-error]');
  const cabinetMatchButton = by('[data-cabinet-match]');
  const saveCabinetButton = cabinet.querySelector('button[type="submit"]');
  dialog.querySelectorAll('[data-worker-key-toggle]').forEach(button=>{
    const input = by('#'+button.getAttribute('aria-controls'));
    button.onclick = () => {
      const showing = input.type==='password';
      input.type = showing ? 'text' : 'password';
      const action = showing ? 'Скрыть' : 'Показать';
      button.textContent = action;
      button.setAttribute('aria-label',action+' '+button.dataset.workerKeyToggle);
    };
  });
  const autoFlag = by('[data-auto-sync]');
  autoFlag.checked = automaticSyncEnabled();
  autoFlag.onchange = ()=>{
    localStorage.setItem(autoSyncEnabledKey,autoFlag.checked ? 'on' : 'off');
    if (autoFlag.checked) localStorage.removeItem(autoSyncScheduleKey);
  };
  const stockFlag = by('[data-stock-accounting] input');
  stockFlag.checked = Boolean(window.db.erp?.marketplaceStockInAssets);
  const copyAudit = by('[data-copy-ozon-audit]');
  const tell = message => {
    status.textContent = message;
    copyAudit.hidden = true;
  };
  const offerAuditCopy = (label,content,filename) => {
    copyAudit.textContent = label;
    copyAudit.hidden = false;
    copyAudit.onclick = async ()=>{
      try {
        await navigator.clipboard.writeText(content);
        copyAudit.textContent = 'Сверка скопирована';
      } catch {
        window.skosDownload(new Blob([content],{type:'text/plain;charset=utf-8'}),filename);
      }
    };
  };
  function saveSettings(next = settings) {
    try { storeSettings(next); Object.assign(settings,next); updateStatus(); return true; }
    catch { tell('Браузер не сохранил настройки.'); return false; }
  }
  let editing = null, view = 'current', pendingCheck = false, startingQueue = false, setupInProgress = false, auditController = null;
  const marketFilter = by('[data-market-filter]');
  const setScopeNotice = 'Для сбора нужен один кабинет WB, Ozon и Яндекс Маркета на каждое из трёх юрлиц (всего 9). Сбор не запущен.';
  function renderCollectionScope() {
    const host = by('[data-collection-scope-cabinets]');
    const candidates = candidatesForCollection(settings);
    const approved = approvedCollection(candidates);
    const hint = document.createElement('p');
    hint.className = 'section-hint';
    hint.textContent = approved ?
      'Определены автоматически: '+collectionSize+' кабинетов. Если автообновление включено, SKOS может запускать сбор, пока открыт.' :
      setScopeNotice;
    const list = document.createElement('ul');
    for (const account of candidates.values()) {
      const row = document.createElement('li');
      const issue = connectionReadiness(settings,account);
      row.textContent = [orgName(account.org),marketNames[account.market],marketplaceCabinetId(account),
        issue || 'Настроен'].filter(Boolean).join(' · ');
      list.append(row);
    }
    host.replaceChildren(hint,list);
  }
  const expandedMarkets = {current:new Set(),archive:new Set()};
  const cabinetPlural = new Intl.PluralRules('ru');
  marketFilter.onchange = ()=>renderAccounts(marketFilter.value);
  marketplaceSettingsBusy = ()=>pendingCheck || startingQueue || setupInProgress ||
    (dialog.contains(document.activeElement) && Boolean(document.activeElement?.closest('form')));
  let financePeriod = [recentStart(window.today()).slice(0,7),collectionStart.slice(0,7)].sort().at(-1);
  const updateOrg = selected => {
    const orgs = window.directoryRows('orgs',window.today()).filter(row=>!row.arch);
    const field = cabinet.elements.org;
    field.replaceChildren(...orgs.map(row=>new Option(row.dirLabel,row.id)));
    if (selected && !orgs.some(row=>row.id===selected)) field.add(new Option(orgName(selected),selected));
    if (selected) field.value = selected;
  };
  const updateFields = () => {
    const market = cabinet.elements.market.value;
    by('[data-client]').hidden = market!=='OZON';
    by('[data-store]').hidden = market!=='YM';
    by('[data-business]').hidden = market!=='YM';
    const note = by('[data-token-note]');
    note.textContent = {
      WB:'Для WB нужны категории «Финансы», «Статистика», «Аналитика» и «Маркетплейс».',
      OZON:'Используйте Client ID и ключ этого кабинета с ролью Admin read only.',
      YM:'В Яндекс Маркете выберите доступ «Просмотр всех данных».'
    }[market] || '';
    note.hidden = !note.textContent;
    for (const identity of ['org','market','client','business','store']) cabinet.elements[identity].disabled = Boolean(editing);
    by('[data-quick-org]').disabled = Boolean(editing);
  };
  function showCabinetFeedback(message = '',match) {
    cabinetError.textContent = message;
    cabinetFeedback.hidden = !message;
    cabinetMatchButton.hidden = !match;
    cabinetMatchButton.onclick = null;
    if (!match) return;
    cabinetMatchButton.textContent = match.archived ? 'Показать в архиве' : 'Показать кабинет';
    cabinetMatchButton.onclick = ()=>{
      view = match.archived ? 'archive' : 'current';
      if (marketFilter.value!=='ALL') marketFilter.value = match.market;
      renderAccounts(match.market);
      const key = accountKey(match);
      const card = [...dialog.querySelectorAll('.market-connection')].find(row=>row.dataset.connection===key);
      if (!card) return;
      card.tabIndex = -1;
      card.focus({preventScroll:true});
      card.scrollIntoView({block:'center'});
    };
  }
  function editConnection(account) {
    setupInProgress = true;
    editing = account || null;
    cabinet.reset();
    showCabinetFeedback();
    updateOrg(account?.org);
    for (const field of ['market','client','business','store']) {
      if (account?.[field]) cabinet.elements[field].value = account[field];
    }
    cabinet.elements.shopName.value = account?.name || '';
    const {start,end} = marketplaceSyncPeriod(account || {});
    cabinet.elements.syncFrom.value = start;
    cabinet.elements.syncTo.value = end;
    cabinet.elements.token.placeholder = tokenOf(settings,account || {}) ? 'Оставьте пустым, чтобы сохранить ключ' : 'Введите ключ API';
    by('[data-account-period]').open = false;
    updateFields();
    cabinet.hidden = false;
    cabinet.scrollIntoView({block:'nearest'});
    cabinet.elements.shopName.focus();
  }
  function saveConnections(rows) {
    window.db.erp.marketplaceConnections = rows;
    window.save(true);
    updateStatus();
    window.refreshMarketplaceShopSelectors?.();
    window.render();
    renderAccounts();
  }
  cabinet.elements.market.onchange = updateFields;
  cabinet.addEventListener('input',()=>showCabinetFeedback());
  by('[data-new-connection]').onclick = ()=>editConnection();
  by('[data-cancel-connection]').onclick = ()=>{cabinet.hidden = true; editing = null; setupInProgress = false;};
  by('[data-quick-org]').onclick = ()=>window.addDirectoryOrganization?.(orgId=>updateOrg(orgId),window.today());
  by('[data-close]').onclick = ()=>dialog.close();
  dialog.onclose = ()=>{
    marketplaceSettingsBusy = ()=>false;
    auditController?.abort();
    if (refreshQueueDialog===paintQueue) refreshQueueDialog = ()=>{};
    dialog.remove();
  };
  const renderAccounts = openMarket => {
    renderCollectionScope();
    for (const tab of dialog.querySelectorAll('[data-connection-tab]')) tab.setAttribute('aria-pressed',String(tab.dataset.connectionTab===view));
    const host = by('[data-accounts]');
    for (const group of host.children) {
      const expanded = expandedMarkets[host.dataset.view];
      if (group.open) expanded.add(group.dataset.marketGroup);
      else expanded.delete(group.dataset.marketGroup);
    }
    host.dataset.view = view;
    if (Object.hasOwn(marketNames,openMarket)) expandedMarkets[view].add(openMarket);
    const entries = managedConnections(settings);
    const opened = new Map([...host.querySelectorAll('.market-connection')].map(row=>[row.dataset.connection,
      [...row.querySelectorAll('details[open]')].map(details=>details.className)]));
    const rows = entries.filter(account=>Boolean(account.archived)===(view==='archive') &&
      (marketFilter.value==='ALL' || account.market===marketFilter.value))
      .sort((a,b)=>orgName(a.org).localeCompare(orgName(b.org),'ru') || a.name?.localeCompare(b.name || '','ru') || 0);
    const results = readSyncResults();
    const accessIssues = readAccessIssues();
    const confirmedAccounts = collectionScope(settings);
    const cards = rows.map(account=>{
      const row = document.createElement('div');
      row.className = 'market-connection';
      row.dataset.market = account.market;
      row.dataset.connection = accountKey(account);
      const main = document.createElement('div');
      main.className = 'market-connection-main';
      const info = document.createElement('div');
      info.className = 'market-connection-info';
      const label = document.createElement('strong');
      label.textContent = account.name || orgName(account.org);
      const metadata = document.createElement('small');
      const org = orgName(account.org);
      const id = marketplaceCabinetId(account), idLabel = marketplaceCabinetIdLabel[account.market];
      metadata.textContent = [org!==label.textContent ? org : '',id && idLabel ? idLabel+' '+id : ''].filter(Boolean).join(' · ');
      const status = document.createElement('span');
      const result = results[accountKey(account)];
      const blocked = connectionReadiness(settings,account);
      const accessIssue = !blocked && displayAccessIssue(accessIssues[accountKey(account)]);
      const inactiveThrough = !blocked && inactiveCabinetMonth(account,window.today());
      const warning = !blocked && result?.issues?.length;
      row.toggleAttribute('data-needs-attention',!account.archived &&
        Boolean(accessIssue || inactiveThrough || result?.issues?.length || (blocked && !account.paused)));
      status.className = 'badge '+(accessIssue ? 'badge-red' : blocked || warning || inactiveThrough ? 'badge-amber' : 'badge-blue');
      status.textContent = blocked || accessIssue?.label ||
        (inactiveThrough ? '3 месяца без операций' : warning ? 'Есть замечания' : 'Настроен');
      if (accessIssue) status.title = accessIssue.detail;
      const period = document.createElement('small');
      const {start,end} = marketplaceSyncPeriod(account);
      if (start!==defaultMarketplaceMonth || end) period.textContent = 'С '+start+(end ? ' по '+end : '');
      if (inactiveThrough) period.textContent = 'API подтвердил 3 пустых месяца по '+inactiveThrough+
        '. Новые месяцы приостановлены.';
      const actions = document.createElement('div');
      actions.className = 'row-actions';
      const addAction = (title,action,host = actions)=>{
        const button = document.createElement('button');
        button.className = 'btn';
        button.type = 'button';
        button.textContent = title;
        button.disabled = syncing || pendingCheck;
        button.onclick = () => { if (canManage() && !syncing && !pendingCheck) action(); };
        host.append(button);
      };
      const change = patch=>saveConnections(entries.map(entry=>entry===account ? {...entry,...patch}:entry));
      if (!account.archived) {
        addAction('Редактировать',()=>editConnection(account));
        if (inactiveThrough) addAction('Проверить текущий месяц',()=>
          startQueue(window.today().slice(0,7),accountKey(account)));
        if (!account.paused && inCollection(account,confirmedAccounts) && tokenOf(settings,account)) {
          const diagnostics = document.createElement('details');
          diagnostics.className = 'market-connection-diagnostics';
          diagnostics.open = opened.get(row.dataset.connection)?.includes(diagnostics.className) || false;
          const summary = document.createElement('summary');
          summary.textContent = 'Диагностика API';
          const periodLabel = document.createElement('label');
          const period = document.createElement('input');
          period.type = 'month';
          period.className = 'input';
          period.dataset.financePeriod = '';
          period.min = collectionStart.slice(0,7);
          period.max = window.today().slice(0,7);
          period.value = financePeriod;
          period.oninput = ()=>{financePeriod = period.value;};
          periodLabel.append('Месяц проверки',period);
          const buttons = document.createElement('div');
          buttons.className = 'row-actions';
          diagnostics.append(summary,periodLabel,buttons);
          row.append(diagnostics);
          addAction('Проверить доступ '+(account.market==='WB' ? 'WB' : marketNames[account.market]),
            ()=>verifyConnection({...account,token:tokenOf(settings,account)}),buttons);
          addAction('Проверить финансовый API',()=>verifyAccountFinance(account),buttons);
          if (account.market==='YM') addAction('Сверить магазины и ИНН',()=>verifyYandexSellers(account),buttons);
          if (account.market==='OZON') {
            addAction('Сверить месяц Ozon',()=>auditOzonAccount(account),buttons);
            addAction('Проверить итог по балансу Ozon',()=>verifyAccountFinance(account,true),buttons);
            addAction('Обновить возвраты Ozon',()=>syncOzonAccountReturns(account),buttons);
          }
        }
        addAction(account.paused ? 'Активировать' : 'Пауза',()=>{
          if (account.paused && !tokenOf(settings,account)) return tell('Добавьте ключ API перед активацией.');
          change({paused:!account.paused});
        });
        addAction('В архив',()=>{
          if (!confirm('Закрыть магазин? Синхронизация остановится. История останется в отчётах.')) return;
          if (editing===account) { cabinet.hidden = true; editing = null; }
          change({archived:true});
          tell('Магазин в архиве.');
        });
      } else addAction('Восстановить',()=>change({archived:false,paused:!tokenOf(settings,account)}));
      info.append(label);
      if (metadata.textContent) info.append(metadata);
      if (period.textContent) info.append(period);
      main.append(info,status,actions);
      row.prepend(main);
      if (result && !account.archived) {
        const details = document.createElement('details');
        details.className = 'market-connection-result';
        details.open = opened.get(row.dataset.connection)?.includes(details.className) || false;
        const title = document.createElement('summary');
        const {day,month,saved,issues = [],skipped,stopped} = result;
        const state = skipped ? 'пропущен' : stopped ? 'остановлено' : issues.length ? 'есть замечания' :
          saved ? 'обновлено' : 'данные уже проверены';
        title.textContent = day.split('-').reverse().join('.')+(month ? ' · месяц '+month : '')+' · '+state;
        details.append(title);
        if (saved) {
          const totals = document.createElement('p');
          totals.textContent = 'Месяцев с обновлёнными операциями: '+saved.operations+
            '. Финансовых периодов проверено: '+saved.finance+'.'+
            (saved.payments ? ' Отчётов о платежах сохранено: '+saved.payments+'.' : '')+
            ' Дополнительных обновлений: '+saved.other+'.';
          details.append(totals);
        }
        if (skipped || issues.length) {
          const list = document.createElement('ul');
          const prefix = queueLabel({account,month:''});
          for (const message of skipped ? [skipped,...issues] : issues) {
            const item = document.createElement('li');
            item.textContent = message.replace(prefix,'');
            list.append(item);
          }
          details.append(list);
        }
        if (saved || skipped || issues.length) row.append(details);
        else {
          const note = document.createElement('small');
          note.className = 'market-connection-result';
          note.textContent = title.textContent;
          row.append(note);
        }
      }
      return row;
    });
    host.replaceChildren(...Object.entries(marketNames).flatMap(([market,name])=>{
      const accounts = cards.filter(card=>card.dataset.market===market);
      if (!accounts.length) return [];
      const group = document.createElement('details');
      group.className = 'market-account-group';
      group.dataset.marketGroup = market;
      group.open = expandedMarkets[view].has(market);
      const header = document.createElement('summary');
      const heading = document.createElement('span');
      heading.className = 'market-account-heading';
      const title = document.createElement('strong');
      title.textContent = name;
      const count = document.createElement('small');
      const noun = {one:'кабинет',few:'кабинета',many:'кабинетов'}[cabinetPlural.select(accounts.length)] || 'кабинета';
      count.textContent = accounts.length+' '+noun;
      heading.append(title,count);
      header.append(heading);
      const attention = accounts.filter(card=>card.hasAttribute('data-needs-attention')).length;
      if (attention) {
        const notice = document.createElement('span');
        notice.className = 'badge badge-amber';
        notice.textContent = 'С замечаниями '+attention;
        header.append(notice);
      }
      const list = document.createElement('div');
      list.className = 'market-account-cards';
      list.append(...accounts);
      group.append(header,list);
      return [group];
    }));
    if (!rows.length) host.textContent = marketFilter.value!=='ALL' ? 'У этой площадки здесь нет кабинетов.' :
      view==='archive' ? 'Архивных кабинетов нет.' : 'Кабинеты пока не добавлены.';
    const current = entries.filter(account=>!account.archived);
    const configured = current.filter(account=>!connectionReadiness(settings,account));
    const errors = configured.filter(account=>displayAccessIssue(accessIssues[accountKey(account)])).length;
    by('[data-ready-count]').textContent = current.length ?
      'Настроено кабинетов: '+configured.length+' из '+current.length+(errors ? ' · Ошибки доступа: '+errors : '') :
      'Кабинетов пока нет';
    by('[data-sync]').disabled = syncing || startingQueue || pendingCheck;
    saveCabinetButton.disabled = by('[data-sync]').disabled;
    by('[data-refresh-month]').disabled = by('[data-sync]').disabled;
    by('[data-clean-demo]').disabled = !isDemo();
    by('[data-clear-old-reports]').disabled = syncing || pendingCheck;
    by('[data-wb-period]').hidden = !entries.some(row=>row.market==='WB' && !row.archived);
  };
  async function verifyAccountFinance(account,checkBalance = false) {
    if (!inCollection(account,collectionScope(settings))) return tell(setScopeNotice);
    if (!startsInCollectionPeriod(financePeriod)) return tell('Данные до 01.12.2026 доступны только из сохранённой истории.');
    if (startingQueue || !marketplaceWorker(settings,account.market)) {
      tell('Сначала сохраните адрес и ключ Worker для площадки.');
      return;
    }
    const period = financePeriod;
    pendingCheck = true;
    renderAccounts();
    tell(marketNames[account.market]+(checkBalance ? ' · Запрашиваем отчёт «Баланс»…' : ' · Проверяем финансовый API…'));
    try {
      const selected = {...account,token:tokenOf(settings,account)}, today = window.today();
      const check = () => checkBalance ?
        readOzonBalanceDetails(settings,selected,period,today,{...marketplaceRequestDependencies}) :
        testMarketplaceFinance(settings,selected,period,today,{...marketplaceRequestDependencies});
      const result = navigator.locks ? await navigator.locks.request(marketplaceQueueLock,{ifAvailable:true},lock=>{
        if (!lock) throw new Error('Дождитесь завершения загрузки в другой вкладке.');
        return check();
      }) : await check();
      if (checkBalance) {
        const heading = 'Ozon · '+orgName(account.org)+' · '+period+' · Начислено по отчёту «Баланс» '+amount(result.accrued/100)+
          '. Выплачено за период '+(result.paid==null ? '—' : amount(result.paid/100))+'.';
        const lines = result.details.map(([label,value])=>label+' · '+(value==null ? '—' : amount(value/100)));
        tell(heading+' '+lines.slice(0,4).join(' · ')+'.');
        offerAuditCopy('Скопировать детализацию баланса',[heading,...lines].join('\n'),'Ozon-'+period+'-баланс.txt');
      } else {
        tell(marketNames[account.market]+' · '+period+' · '+result+' Проверка доступа не сохраняет финансовый отчёт в реестре.');
      }
    } catch (error) { tell(error.message); }
    finally {
      pendingCheck = false;
      if (dialog.open) renderAccounts();
    }
  }
  async function verifyYandexSellers(account) {
    if (!inCollection(account,collectionScope(settings))) return tell(setScopeNotice);
    if (!startsInCollectionPeriod(financePeriod)) return tell('Данные до 01.12.2026 доступны только из сохранённой истории.');
    if (startingQueue || !marketplaceWorker(settings,account.market)) {
      tell('Сохраните адрес и ключ Worker для Яндекс Маркета.');
      return;
    }
    const selected = {...account,token:tokenOf(settings,account)}, period = financePeriod, today = window.today();
    const controller = auditController = new AbortController();
    const {signal} = controller;
    const dependencies = {...marketplaceRequestDependencies,signal,rateScope:'finance'};
    pendingCheck = true;
    renderAccounts();
    tell('Запрашиваем список магазинов Яндекс Маркета…');
    status.scrollIntoView({block:'nearest'});
    const lookup = async ()=>{
      const lines = ['Бизнес-аккаунт '+account.business+' · магазины из API'];
      try {
        const campaigns = await readYandexBusinessCampaigns(settings,selected,dependencies);
        for (const [id,shop] of campaigns) lines.push((shop.domain || 'Магазин')+' · Campaign ID '+id);
        if (!campaigns.size) lines.push('API не вернул список магазинов для этого бизнеса.');
      } catch (error) {
        signal.throwIfAborted();
        lines.push(error.message);
      }
      const onProgress = message=>tell([...lines,'',message].join('\n'));
      onProgress('Запрашиваем отчёт по платежам всех магазинов за '+period+'…');
      try {
        const bytes = await loadYandexFinanceFile(settings,selected,period,today,{...dependencies,onProgress},'sellers');
        lines.push('', 'Магазины, ИНН и договоры в платежах за '+period);
        if (bytes) {
          const {readMarketplaceWorkbook} = await import('./marketplace-excel.mjs?v=20261205-ozon');
          const sheets = await readMarketplaceWorkbook(bytes,'Отчёт о платежах.xlsx');
          const {sellers,unconfirmed} = yandexPaymentSellers(sheets,selected,period+'-01',[today,window.stockMonthEnd(period)].sort()[0]);
          for (const seller of sellers) lines.push((seller.name || 'Магазин')+' · ID в отчёте '+seller.id+' · ИНН '+seller.inn+
            (seller.contract ? ' · договор '+seller.contract : '')+' · даты платежей '+seller.first+' — '+seller.last);
          if (!sellers.length) lines.push('В отчёте нет строк с подтверждёнными магазином и ИНН.');
          if (unconfirmed) lines.push('Строк без даты, магазина или ИНН — '+unconfirmed+'.');
        } else lines.push('Маркет сообщил об отсутствии платежей за этот месяц.');
      } catch (error) {
        signal.throwIfAborted();
        lines.push('Сверка ИНН за '+period+' · '+error.message);
      }
      return lines.join('\n');
    };
    try {
      const result = navigator.locks ? await navigator.locks.request(marketplaceQueueLock,{ifAvailable:true},lock=>{
        if (!lock) throw new Error('Дождитесь завершения загрузки в другой вкладке.');
        return lookup();
      }) : await lookup();
      signal.throwIfAborted();
      tell(result);
    } catch (error) {
      if (!signal.aborted) tell(error.message);
    } finally {
      if (auditController===controller) auditController = null;
      pendingCheck = false;
      if (dialog.open) renderAccounts();
    }
  }
  async function auditOzonAccount(account) {
    if (!inCollection(account,collectionScope(settings))) return tell(setScopeNotice);
    if (!startsInCollectionPeriod(financePeriod)) return tell('Данные до 01.12.2026 доступны только из сохранённой истории.');
    if (startingQueue || !marketplaceWorker(settings,account.market)) {
      tell('Сначала сохраните адрес и ключ Worker для Ozon.');
      return;
    }
    const period = financePeriod;
    const key = accountKey(account), today = window.today();
    const prefix = 'Ozon · '+orgName(account.org)+' · '+period+' · ';
    const controller = auditController = new AbortController();
    pendingCheck = true;
    renderAccounts();
    tell(prefix+'начинаем сверку. Оставьте окно открытым до результата.');
    try {
      const run = ()=>auditOzonFinanceMonth(settings,{...account,token:tokenOf(settings,account)},period,today,
        live().accounts?.[key]?.orders || [],{
          ...marketplaceRequestDependencies,signal:controller.signal,
          onProgress:step=>tell(prefix+step+'. Оставьте окно открытым.')
        });
      const result = navigator.locks ? await navigator.locks.request(marketplaceQueueLock,{ifAvailable:true},lock=>{
        if (!lock) throw new Error('Дождитесь окончания другой синхронизации.');
        return run();
      }) : await run();
      controller.signal.throwIfAborted();
      const ref = period<today.slice(0,7) ? savedOzonAccrual(account,period,managedConnections(settings)) : null;
      const cents = value=>amount(value/100);
      const linked = result.returns;
      const reference = ref==null ? 'Сопоставимой суммы к выплате в сохранённых отчётах нет.' :
        'Сохранённые отчёты '+cents(ref)+'. Разница с API '+cents(result.net-ref)+'.';
      const balance = result.balanceAccrued==null ? ' Сверка с балансом Ozon не получена.' :
        ' По отчёту «Баланс» Ozon начислено '+cents(result.balanceAccrued)+
        '. Разница с детализацией '+cents(result.net-result.balanceAccrued)+'.';
      const returns = !linked ? 'Возвраты загружены не полностью. '+result.returnsError :
        'Возвраты по загруженным заказам выбранного месяца (по '+today+'): после выкупа '+integer(linked.refunded)+
        ' шт., подтверждённые невыкупы '+integer(linked.refused)+' шт. по '+integer(linked.orders)+
        ' отправлениям. Прочие отмены '+integer(linked.cancelled)+' шт. С типом, требующим проверки, '+integer(linked.unclassified)+
        ' шт.; строк без однозначной позиции '+integer(linked.unmatched)+', вне выборки '+integer(linked.otherPeriods)+'.';
      tell(prefix+'начисления по '+result.through+
        '. Проверено дней '+integer(result.days)+', строк '+integer(result.accruals)+
        '. Начисления '+cents(result.credits)+', списания '+cents(result.debits)+', итог API '+cents(result.net)+'. '+
        reference+balance+' '+returns+' Результат сверки. Записи в ОПиУ и воронке сохранены в прежнем виде.');
      const dailyText = [prefix+'дневные итоги начислений',...result.daily.map(row=>
        [row.date,integer(row.rows),cents(row.net)].join(' · '))].join('\n');
      offerAuditCopy('Скопировать сверку по дням',dailyText,'Ozon-'+period+'-по-дням.txt');
    } catch (error) {
      if (!controller.signal.aborted) tell(prefix+error.message);
    } finally {
      auditController = null;
      pendingCheck = false;
      if (dialog.open) renderAccounts();
    }
  }
  async function syncOzonAccountReturns(account) {
    if (!inCollection(account,collectionScope(settings))) return tell(setScopeNotice);
    if (!startsInCollectionPeriod(financePeriod)) return tell('Данные до 01.12.2026 доступны только из сохранённой истории.');
    if (startingQueue || !marketplaceWorker(settings,account.market)) {
      tell('Сначала сохраните адрес и ключ Worker для Ozon.');
      return;
    }
    const period = financePeriod;
    if (window.db.locked?.[period]) {
      tell('Месяц '+period+' закрыт. Для проверки данных доступна сверка без записи.');
      return;
    }
    const key = accountKey(account), today = window.today();
    const prefix = 'Ozon · '+orgName(account.org)+' · '+period+' · ';
    const controller = auditController = new AbortController();
    pendingCheck = true;
    renderAccounts();
    tell(prefix+'загружаем возвраты по заказам месяца…');
    try {
      const run = async () => {
        const pending = await window.readSkosMarketplaceCheckpoint();
        if (pending && await window.publishSkosMarketplaceCheckpoint(pending)==='pending') {
          throw new Error('Сначала завершите публикацию сохранённой синхронизации.');
        }
        const baseline = live(), revision = baseline.revision ?? null;
        const cached = baseline.accounts?.[key];
        const result = await loadOzonOrderReturns(settings,{...account,token:tokenOf(settings,account)},period,today,cached,
          {...marketplaceRequestDependencies,signal:controller.signal});
        controller.signal.throwIfAborted();
        if (!canManage() || (live().revision ?? null)!==revision) {
          throw new Error('Данные API изменились во время загрузки. Повторите обновление.');
        }
        if (window.db.locked?.[period]) throw new Error('Месяц закрыли во время загрузки. Возвраты не сохранены.');
        const updated = {...cached,orders:result.facts,
          ozonReturnMonths:{...cached.ozonReturnMonths,[period]:{...result.summary,checked:today}}};
        const patch = {...baseline,accounts:{...baseline.accounts,[key]:updated},revision:crypto.randomUUID()};
        const checkpoint = await window.saveSkosMarketplaceCheckpoint(patch,revision,{month:period,
          label:prefix+'возвраты Ozon',empty:false});
        const saved = await window.publishSkosMarketplaceCheckpoint(checkpoint);
        return {...result.summary,saved};
      };
      const result = navigator.locks ? await navigator.locks.request(marketplaceQueueLock,{ifAvailable:true},lock=>{
        if (!lock) throw new Error('Дождитесь окончания другой синхронизации.');
        return run();
      }) : await run();
      demo = null;
      demoAbc = null;
      window.render();
      const saved = result.saved==='published' ? 'Сохранено в облаке.' :
        result.saved==='pending' ? 'Сохранено в браузере. Для публикации запустите обновление ещё раз.' : 'Сохранено в браузере.';
      tell(prefix+'подтверждено возвратов после выкупа '+integer(result.refunded)+' шт., невыкупов '+integer(result.refused)+
        ' шт., прочих отмен '+integer(result.cancelled)+' шт.; ещё требуют классификации '+integer(result.unclassified)+' шт. '+saved);
    } catch (error) {
      if (!controller.signal.aborted) tell(prefix+error.message);
    } finally {
      auditController = null;
      pendingCheck = false;
      if (dialog.open) renderAccounts();
    }
  }
  let wasSyncing, lastAccessRevision;
  const putText = (selector,text) => {
    const element = by(selector);
    if (element.textContent!==text) element.textContent = text;
  };
  function paintQueue() {
    if (wasSyncing!==syncing || lastAccessRevision!==accessRevision) {
      wasSyncing = syncing;
      lastAccessRevision = accessRevision;
      renderAccounts();
    }
    const {last = '',detail = '',error = '',issue = '',until,nextMonth} = queueView;
    by('[data-queue-progress]').hidden = !syncing && !detail && !last && !issue;
    putText('[data-queue-last]',last);
    putText('[data-queue-detail]',detail);
    putText('[data-queue-issue]',issue);
    by('[data-queue-issue]').hidden = !issue;
    putText('[data-queue-error]',error);
    by('[data-queue-error]').hidden = !error || !syncing;
    const waiting = Boolean(queue?.waiting);
    const seconds = waiting ? Math.max(0,Math.ceil((until-Date.now())/1000)) : 0;
    const clock = [Math.floor(seconds/60),seconds%60].map(value=>String(value).padStart(2,'0')).join(':');
    by('[data-queue-countdown]').hidden = !waiting;
    putText('[data-queue-countdown]',waiting ? 'Автоматический повтор API ('+nextMonth+'): '+clock : '');
    by('[data-queue-controls]').hidden = !syncing;
    by('[data-queue-stop]').disabled = Boolean(queue?.controller.signal.aborted);
  }
  refreshQueueDialog = paintQueue;
  paintQueue();
  by('[data-queue-stop]').onclick = ()=>{
    if (!queue) return;
    queue.controller.abort();
    setQueueView({compact:'API · остановка',detail:'Останавливаем очередь…'});
  };
  for (const tab of dialog.querySelectorAll('[data-connection-tab]')) tab.onclick = ()=>{
    view = tab.dataset.connectionTab;
    cabinet.hidden = true;
    editing = null;
    setupInProgress = false;
    renderAccounts();
  };
  renderAccounts();
  relay.onsubmit = event => {
    event.preventDefault();
    if (!canManage() || syncing || pendingCheck || startingQueue) return;
    const proxy = relay.elements.namedItem('skos-worker-url').value.trim();
    const relayKey = relay.elements.relayKey.value.trim();
    if (!marketplaceWorker({proxy,relayKey},'OZON')) return tell('Укажите HTTPS-адрес Worker и его ключ.');
    const next = {...settings,proxy,relayKey,pause:Number(relay.elements.pause.value) || 2000};
    if (saveSettings(next)) {
      workerSettings.open = false;
      renderAccounts();
      tell('Общий Worker сохранён.');
    }
  };
  dialog.querySelectorAll('[data-market-relay]').forEach(form=>{
    form.onsubmit = event => {
      event.preventDefault();
      if (!canManage() || syncing || pendingCheck || startingQueue) return;
      const market = form.dataset.marketRelay;
      const proxy = form.elements.proxy.value.trim(), relayKey = form.elements.relayKey.value.trim();
      const workers = {...settings.workers};
      if (proxy || relayKey) {
        workers[market] = {proxy,relayKey};
        if (!marketplaceWorker({...settings,workers},market)) return tell('Укажите HTTPS-адрес и ключ Worker для '+marketNames[market]+'.');
      } else delete workers[market];
      if (saveSettings({...settings,workers})) {
        renderAccounts();
        tell(proxy ? 'Настройки Worker '+marketNames[market]+' сохранены.' : marketNames[market]+' использует общий Worker.');
      }
    };
  });
  function formAccount() {
    const get = name=>cabinet.elements[name].value.trim();
    const market = get('market'), client = market==='OZON' ? get('client') : '', business = market==='YM' ? get('business') : '';
    const store = market==='YM' ? get('store') : client;
    const numeric = value=>/^\d{1,15}$/.test(value) && Number(value)>0;
    if (market==='OZON' && !numeric(client) || market==='YM' && (!numeric(business) || !numeric(store))) {
      throw new Error('Проверьте цифровые ID кабинета.');
    }
    const syncFrom = get('syncFrom') || defaultMarketplaceMonth;
    const syncTo = get('syncTo');
    if (!isMarketplaceMonth(syncFrom) || syncTo && (!isMarketplaceMonth(syncTo) || syncTo<syncFrom)) {
      throw new Error('Укажите период в формате ГГГГ-ММ, начиная с '+defaultMarketplaceMonth+'. Месяц окончания должен быть не раньше начала.');
    }
    const account = {org:get('org'),name:get('shopName'),market,client,business,store,syncFrom,syncTo};
    if (!account.org || !account.name || !Object.hasOwn(marketNames,market)) throw new Error('Выберите юрлицо и укажите название магазина.');
    return {account,token:get('token') || tokenOf(settings,account)};
  }
  cabinet.onsubmit = event => {
    event.preventDefault();
    if (!canManage() || syncing || startingQueue || pendingCheck) return;
    showCabinetFeedback();
    try {
      const entries = managedConnections(settings);
      const {account,token} = formAccount();
      const key = accountKey(account);
      if (!editing) {
        const id = comparableCabinetId(account);
        const match = entries.find(row=>accountKey(row)===key ||
          (id && row.market===account.market && id===comparableCabinetId(row)));
        if (match) {
          const org = orgName(match.org);
          const owner = match.name && match.name!==org ? '«'+match.name+'» ('+org+')' : '«'+org+'»';
          const subject = id ? marketplaceCabinetIdLabel[account.market]+' '+(marketplaceCabinetId(match) || id) : marketNames[account.market];
          showCabinetFeedback(subject+' уже привязан к кабинету '+owner+(match.archived ? ' в архиве.' : '.'),match);
          return;
        }
      }
      if (!window.directoryRows('orgs',window.today()).some(row=>row.id===account.org && !row.arch) && !editing) throw new Error('Юрлицо недоступно в справочнике.');
      if (!token) throw new Error('Введите ключ API для этого кабинета.');
      const next = {...account,archived:!!editing?.archived,paused:Boolean(editing?.paused && tokenOf(settings,editing))};
      const saved = settings.accounts.filter(item=>accountKey(item)!==key).concat({...account,token});
      if (!saveSettings({...settings,accounts:saved})) return;
      saveConnections(entries.filter(row=>accountKey(row)!==key).concat(next));
      cabinet.elements.token.value='';
      cabinet.hidden = true;
      editing = null;
      setupInProgress = false;
      view = 'current';
      if (marketFilter.value!=='ALL') marketFilter.value = account.market;
      renderAccounts(account.market);
      tell(next.paused ? 'Кабинет сохранён на паузе.' : 'Кабинет сохранён. Можно добавить следующий или запустить синхронизацию.');
    } catch (error) { showCabinetFeedback(error.message); }
  };
  async function verifyConnection(account) {
    if (!inCollection(account,collectionScope(settings))) return tell(setScopeNotice);
    if (!canManage() || syncing || pendingCheck) return;
    const button = by('[data-test-connection]');
    try {
      if (!marketplaceWorker(settings,account.market) || !account.token) {
        throw new Error('Сохраните адрес и ключ Worker для площадки и введите ключ кабинета.');
      }
      if (account.archived) throw new Error('Восстановите кабинет для проверки.');
      pendingCheck = true;
      button.disabled = true;
      renderAccounts();
      tell('Проверяем доступ к кабинету…');
      status.scrollIntoView({block:'nearest'});
      const checkConnection = ()=>testMarketplaceConnection(settings,account,window.today(),{...marketplaceRequestDependencies,
        onProgress:label=>tell('Проверяем доступ '+marketNames[account.market]+' · '+label+'…')});
      let notice;
      if (navigator.locks) {
        notice = await navigator.locks.request(marketplaceQueueLock,{ifAvailable:true},lock=>{
          if (!lock) throw new Error('Дождитесь завершения загрузки в другой вкладке и повторите проверку.');
          return checkConnection();
        });
      } else notice = await checkConnection();
      tell(notice || 'Соединение подтверждено.');
    } catch (error) { tell(error.message); }
    finally {
      pendingCheck = false;
      button.disabled = false;
      renderAccounts();
    }
  }
  by('[data-test-connection]').onclick = () => {
    if (!canManage() || syncing || pendingCheck) return;
    try {
      const {account,token} = formAccount();
      return verifyConnection({...account,token,archived:editing?.archived});
    } catch (error) { tell(error.message); }
  };
  stockFlag.onchange = () => {
    if (!canManage() || syncing) { stockFlag.checked = Boolean(window.db.erp?.marketplaceStockInAssets); return; }
    window.db.erp.marketplaceStockInAssets = stockFlag.checked;
    window.save(true);
    window.render();
    tell('Настройка сохранена в черновике.');
  };
  by('[data-demo]').onclick = () => {
    if (!canManage() || syncing) return;
    const sample = sampleData();
    demo = sample.accounts;
    demoAbc = {items:sample.items};
    document.getElementById('f-yr').value = '2026';
    document.getElementById('f-mo').value = 'ALL';
    document.getElementById('f-org').value = 'ALL';
    document.getElementById('f-mp').value = 'ALL';
    updateStatus();
    window.tab('dash');
    window.render();
    dialog.close();
    window.showToastProgress('Показаны тестовые данные 2026.',3500);
  };
  by('[data-clear-old-reports]').onclick = async event => {
    if (!canManage() || syncing || pendingCheck) return;
    const button = event.currentTarget;
    button.disabled = true;
    try { await window.clearMarketplaceReportsSinceJanuary(true,true); }
    finally { button.disabled = false; }
  };
  by('[data-clean-demo]').onclick = () => {
    if (!canManage()) return;
    demo = null;
    demoAbc = null;
    updateStatus();
    renderAccounts();
    window.render();
    tell('Тестовый набор очищен.');
  };
  async function startQueue(selectedMonth,onlyAccount) {
    if (!canManage() || syncing || startingQueue || pendingCheck) return;
    const approved = collectionScope(settings);
    if (!approved) { by('[data-collection-scope]').open = true; return tell(setScopeNotice); }
    if (selectedMonth && !startsInCollectionPeriod(selectedMonth)) return tell('Сбор начинается с 01.12.2026.');
    if (selectedMonth && window.db.locked?.[selectedMonth]) {
      return tell('Месяц '+selectedMonth+' закрыт. Для загрузки исправления откройте этот месяц.');
    }
    if (!cabinet.hidden) return tell('Сначала сохраните кабинет или закройте его форму.');
    const connections = managedConnections(settings).filter(account=>inCollection(account,approved) &&
      (!onlyAccount || accountKey(account)===onlyAccount));
    if (!connections.length) {
      return tell('Этот кабинет не входит в согласованный список.');
    }
    if (!connections.some(account=>!connectionReadiness(settings,account))) {
      const needsWorker = connections.some(account=>connectionReadiness(settings,account)==='Настройте Worker');
      if (needsWorker) workerSettings.open = true;
      return tell(needsWorker ? 'Укажите адрес и ключ общего Worker, затем запустите синхронизацию.' :
        'Кабинеты пока не готовы. Причина указана рядом с каждым кабинетом.');
    }
    startingQueue = true;
    setupInProgress = false;
    renderAccounts();
    tell('');
    try {
      await withMarketplaceQueue(()=>syncMarketplaceMonths(settings,selectedMonth,{onlyAccount,rolling:!selectedMonth}),
        ()=>tell('Очередь уже запущена в другой вкладке браузера.'));
    } catch {
      tell('Не удалось запустить очередь. Повторите попытку.');
    } finally {
      startingQueue = false;
      if (dialog.open) renderAccounts();
    }
  }
  by('[data-sync]').onclick = () => startQueue();
  by('[data-refresh-month]').onclick = () => {
    const month = by('[data-sync-month]').value;
    if (!isMarketplaceMonth(month) || month>window.today().slice(0,7)) {
      return tell('Выберите прошедший или текущий месяц.');
    }
    return startQueue(month);
  };
  document.body.append(dialog);
  dialog.showModal();
  if (startSync) by('[data-sync]').click();
}
document.getElementById('skos-api-settings').addEventListener('click',()=>openSettings());
document.getElementById('report-api-sync').addEventListener('click',()=>openSettings(true));
document.addEventListener('skos-section-change',updateStatus);
document.addEventListener('skos-cloud-role-change',()=>{
  if (!canManage()) {
    queue?.controller.abort();
    pendingSummaryOrderSync?.abort();
    summaryOrderStatus = '';
  }
  else checkAutomaticSync();
  updateStatus();
});

document.addEventListener('visibilitychange',checkAutomaticSync);
window.addEventListener('online',checkAutomaticSync);
setInterval(checkAutomaticSync,60000);
checkAutomaticSync();
if (window.db.tab==='dash' && window.skosSummaryReconciliation) window.renderDashTab?.();
if (window.db.tab==='balance') window.renderBalanceTab?.();
