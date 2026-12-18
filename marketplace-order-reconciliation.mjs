import {accountKey,marketplaceAccountInScope,marketplaceMarket,marketplaceOrderScheme,shiftDays,startDate}
  from './marketplace-operations.mjs?v=20261218-buyout-scope';
import './report-quantities.js?v=20261222-return-reasons';

const fields = ['orders','orderedUnits','orderedSellerRub','orderedBuyerRub','marketplaceDiscountRub',
  'cancelledBeforeDispatch','notRedeemed','returnedAfterBuyout','boughtUnits','netUnits',
  'inProgressUnits','recentOpenUnits','netBuyerRub','netSellerRub','netDiscountRub',
  'cancelledBeforeDispatchBuyerRub','notRedeemedBuyerRub','returnedAfterBuyoutBuyerRub',
  'boughtBuyerRub','inProgressBuyerRub','recentOpenBuyerRub'];
const moneyMetrics = fields.map(field=>field.endsWith('Rub'));
const estimateMetrics = fields.map(field=>['netBuyerRub','netSellerRub','netDiscountRub','boughtBuyerRub',
  'returnedAfterBuyoutBuyerRub'].includes(field));
const validQty = (value,maximum)=>Number.isSafeInteger(value) && value>=0 && value<=maximum;
const known = value=>Number.isSafeInteger(value);
const cents = value=>{
  if (typeof value!=='number' || !Number.isFinite(value)) return null;
  const amount = Math.round(value*100);
  return known(amount) && Math.abs(amount-value*100)<0.000001 ? amount : null;
};
const difference = (first,second)=>known(first) && known(second) && Number.isSafeInteger(first-second) ? first-second : null;
const minimumMetrics = fields.map(field=>['boughtUnits','notRedeemed','returnedAfterBuyout','boughtBuyerRub',
  'notRedeemedBuyerRub','returnedAfterBuyoutBuyerRub'].includes(field));
const stageForMoney = {
  orderedBuyerRub:'orderedUnits',netBuyerRub:'netUnits',netSellerRub:'netUnits',netDiscountRub:'netUnits',
  cancelledBeforeDispatchBuyerRub:'cancelledBeforeDispatch',notRedeemedBuyerRub:'notRedeemed',
  returnedAfterBuyoutBuyerRub:'returnedAfterBuyout',boughtBuyerRub:'boughtUnits',
  inProgressBuyerRub:'inProgressUnits',recentOpenBuyerRub:'recentOpenUnits'
};
const stageIndices = fields.map(field=>fields.indexOf(stageForMoney[field]));
const outcomes = ['cancelledBeforeDispatch','inProgressUnits','netUnits','notRedeemed','returnedAfterBuyout'];

const notes = {
  unavailable:'Часть показателей отсутствует в данных кабинетов или в ранее загруженной истории.',
  incomplete:'Загружены данные за часть выбранных месяцев по кабинетам.',
  period:'Заказы сгруппированы по датам в API заказа или отправления. Период финансового отчёта определяется по дате операции.',
  ozon:'В Ozon дата строки означает начало обработки отправления. Цена покупателя доступна в данных FBS, а перечень FBO её не содержит.',
  amounts:'Выкуп по ценам заказов Ozon рассчитан для подтверждённых выкупленных единиц за вычетом сопоставленных возвратов. Это оценка по ценам заказа.',
  schemes:'У части заказов нет схемы поставки, поэтому их невозможно отнести к выбранной схеме.',
  dedup:'Считаются заказы покупателей. Несколько товарных строк или отправлений одного заказа учитываются один раз.',
  wb:'Цена покупателя WB до выкупа учитывает скидки без скидки WB Кошелька. Цена при выкупе взята из операций продаж и возвратов.',
  discount:'Скидка площадки рассчитана по позициям, где API передал обе цены в рублях. В данных Яндекс Маркета нет отдельной суммы такой скидки.',
};

function inPeriod(date,{year,month,from,through}) {
  return date>=from && date<=through && (year==='ALL' || date.slice(0,4)===year) &&
    (month==='ALL' || date.slice(5,7)===month);
}

function ordersInPeriod(orders,period,orderMonths) {
  let index = orderMonths?.get(orders);
  if (index?.length!==orders.length) {
    const unique = new Map();
    for (const order of orders) {
      const line = order.id && order.sku ? JSON.stringify([order.id,order.sku,order.line || '']) : order;
      if (order.ordered!=null || unique.get(line)?.ordered==null) unique.set(line,order);
    }
    const rows = [...unique.values()];
    const months = new Map();
    for (const order of rows) {
      const month = typeof order.date==='string' ? order.date.slice(0,7) : '';
      if (!month) continue;
      if (!months.has(month)) months.set(month,[]);
      months.get(month).push(order);
    }
    index = {length:orders.length,rows,months};
    orderMonths?.set(orders,index);
  }
  if (period.month==='ALL') return index.rows;
  if (period.year!=='ALL') return index.months.get(period.year+'-'+period.month) || [];
  return [...index.months].flatMap(([month,rows])=>month.endsWith('-'+period.month) ? rows : []);
}

function wbFactsInPeriod(months,period) {
  const facts = new Map();
  const from = period.from.slice(0,7), through = period.through.slice(0,7);
  for (const [month,record] of Object.entries(months || {})) {
    if (/^\d{4}-\d{2}$/.test(month) && (month<from || month>through ||
        (period.year!=='ALL' && !month.startsWith(period.year+'-')) ||
        (period.month!=='ALL' && !month.endsWith('-'+period.month)))) continue;
    for (const fact of record.facts || []) {
      if (inPeriod(fact.date,period)) facts.set(wbIdentity(fact),fact);
    }
  }
  return facts;
}

const wbIdentity = row=>JSON.stringify([row.id,row.date]);

function wbStates(order,fact) {
  const operations = Array.isArray(order.wbOps) ? order.wbOps : [];
  const sales = operations.filter(([id])=>id.startsWith('S'));
  const returns = operations.filter(([id])=>id.startsWith('R'));
  const open = fact?.open===order.ordered && !sales.length && !returns.length && !fact.sold && !fact.refused;
  const sold = sales.length>0 ? sales.length : open ? 0 : fact?.sold;
  const returned = returns.length>0 ? returns.length : open ? 0 : fact?.returned;
  const refundKnown = validQty(returned,sold);
  const bought = validQty(sold,order.ordered) && (!refundableConflict(fact,sales,returns)) ? sold : null;
  const netUnits = bought!=null && refundKnown ? bought-returned : null;
  const operationPrice = (row,index)=>row[index] ?? (index===5 ? cents(row[2]) : null);
  const netAmount = index=>{
    if (!netUnits) return netUnits===0 ? 0 : null;
    if (sales.length!==bought || returns.length!==returned ||
        !operations.every(row=>known(operationPrice(row,index)))) return null;
    const amount = rows=>rows.reduce((total,row)=>total+operationPrice(row,index),0);
    return amount(sales)-amount(returns);
  };
  const readOutcome = value=>validQty(value,order.ordered) ? value : null;
  const operationsAmount = (lines,count)=>count===0 ? 0 : lines.length===count && lines.every(row=>known(operationPrice(row,5))) ?
    lines.reduce((total,row)=>total+operationPrice(row,5),0) : null;
  return {boughtUnits:bought,returnedAfterBuyout:refundKnown ? returned : null,netUnits,
    notRedeemed:bought>0 || open ? 0 : readOutcome(fact?.refused),
    cancelledBeforeDispatch:bought>0 || open || fact?.refused===1 ? 0 : readOutcome(fact?.preDispatch),
    inProgressUnits:open ? order.ordered : bought>0 || fact?.sold===0 ? 0 : readOutcome(fact?.open),
    boughtBuyerRub:operationsAmount(sales,bought),returnedAfterBuyoutBuyerRub:operationsAmount(returns,refundKnown ? returned : null),
    netSellerRub:netAmount(4),netBuyerRub:netAmount(5)};
}

function refundableConflict(fact,sales,returns) {
  return fact?.sold===0 && sales.length>0 || fact?.returned===0 && returns.length>0;
}

function amountAtOrderPrice(amount,count,quantity,allowSplit) {
  if (!validQty(count,quantity)) return null;
  if (count===0) return 0;
  if (!known(amount)) return null;
  if (count===quantity) return amount;
  return allowSplit && amount%quantity===0 ? amount/quantity*count : null;
}

function ozonStates(order) {
  const evidence = order.ozonFunnel;
  const recon = order.recon;
  const qty = order.ordered;
  const sameLine = evidence?.ordered===qty && evidence.sold===order.sold;
  const partial = sameLine && validQty(evidence.partial,qty) ? evidence.partial : null;
  const returned = sameLine && validQty(evidence.refunded,qty) ? evidence.refunded : null;
  const refused = sameLine && validQty(evidence.refused,qty) ? evidence.refused : null;
  const confirmedRefused = sameLine && validQty(evidence.confirmedRefused,qty) ? evidence.confirmedRefused : null;
  const delivered = recon?.status==='delivered' || order.sold===qty;
  const open = !delivered && recon?.open===qty && !refused && !confirmedRefused && !returned && !order.sold;
  const preDispatch = recon?.preDispatch ?? (delivered || open || refused===qty ? 0 : null);
  const bought = delivered && partial!=null ? qty-partial : open || preDispatch===qty || refused===qty ? 0 : null;
  const refundKnown = validQty(returned,bought) ? returned : bought===0 ? 0 : null;
  const netUnits = bought!=null && refundKnown!=null ? bought-refundKnown : null;
  const buyerPrice = count=>amountAtOrderPrice(recon?.buyer,count,qty,true);
  return {estimated:true,boughtUnits:bought,returnedAfterBuyout:refundKnown,netUnits,
    cancelledBeforeDispatch:preDispatch,
    notRedeemed:open || preDispatch===qty ? 0 : refused ?? confirmedRefused,
    statusesPartial:confirmedRefused!=null && refused==null,
    inProgressUnits:open ? qty : delivered || recon?.open===0 ? 0 : null,
    boughtBuyerRub:buyerPrice(bought),returnedAfterBuyoutBuyerRub:buyerPrice(refundKnown),
    netSellerRub:amountAtOrderPrice(recon?.seller,netUnits,qty,true),netBuyerRub:buyerPrice(netUnits)};
}

function ymStates(order) {
  const recon = order.recon;
  const qty = order.ordered;
  const open = recon?.open===qty && !recon.bought && !recon.returned && !recon.refused;
  const bought = open ? 0 : recon?.bought ?? order.sold;
  const returned = open ? 0 : recon?.returned ?? order.returned;
  const settled = open || !recon?.statusPartial;
  const buyerPrice = count=>amountAtOrderPrice(recon?.buyer ?? cents(order.orderedRub),count,qty,false);
  const netUnits = settled && validQty(bought,qty) && validQty(returned,bought) ? bought-returned : null;
  return {boughtUnits:bought,returnedAfterBuyout:returned,netUnits,
    cancelledBeforeDispatch:open ? 0 : recon?.preDispatch ?? null,
    notRedeemed:open || recon?.preDispatch===qty ? 0 : recon?.refused ?? order.refused,
    inProgressUnits:recon?.open ?? null,netSellerRub:netUnits===0 ? 0 : null,
    netBuyerRub:recon?.netBuyer ?? buyerPrice(netUnits),
    boughtBuyerRub:buyerPrice(bought),returnedAfterBuyoutBuyerRub:buyerPrice(returned),
    statusesPartial:!open && recon?.statusPartial};
}

function sourceFacts(account,order,fact,freshFrom) {
  const recon = order.recon;
  const stages = account.market==='WB' ? wbStates(order,fact) : account.market==='OZON' ? ozonStates(order) : ymStates(order);
  const orderedSellerRub = account.market==='OZON' && recon?.buyer==null ? null : recon?.seller ?? null;
  const orderedBuyerRub = recon?.buyer ?? (account.market!=='OZON' ? cents(order.orderedRub) : null);
  const recentOpenUnits = order.date<freshFrom ? 0 : stages.inProgressUnits;
  const buyerPrice = count=>amountAtOrderPrice(orderedBuyerRub,count,order.ordered,account.market==='OZON');
  return {...stages,orderedUnits:order.ordered,orderedSellerRub,orderedBuyerRub,
    marketplaceDiscountRub:difference(orderedSellerRub,orderedBuyerRub),
    recentOpenUnits,inProgressBuyerRub:buyerPrice(stages.inProgressUnits),recentOpenBuyerRub:buyerPrice(recentOpenUnits),
    cancelledBeforeDispatchBuyerRub:buyerPrice(stages.cancelledBeforeDispatch),
    notRedeemedBuyerRub:buyerPrice(stages.notRedeemed),
    netDiscountRub:difference(stages.netSellerRub,stages.netBuyerRub),
    orderId:recon?.orderId || (account.market==='YM' ? order.id : '')};
}

function bucket() {
  return {sums:new Array(fields.length),incomplete:new Array(fields.length),ids:new Set()};
}

function record(target,facts) {
  for (let i=1;i<fields.length;i++) {
    const value = facts[fields[i]];
    if (!known(value)) {
      target.incomplete[i] = true;
      continue;
    }
    const total = (target.sums[i] ?? 0)+value;
    target.sums[i] = known(total) ? total : NaN;
    if (!known(total)) target.incomplete[i] = true;
    if (facts.estimated && value!==0 && estimateMetrics[i] || facts.statusesPartial && minimumMetrics[i]) {
      target.incomplete[i] = true;
    }
  }
}

function outcomePartition(ordered,read) {
  let sum = 0, missing = false;
  for (const outcome of outcomes) {
    const count = read(outcome);
    if (count==null) missing = true;
    else {
      if (!validQty(count,ordered)) return {conflict:true,complete:false};
      sum += count;
    }
  }
  return {conflict:sum>ordered,complete:!missing && sum===ordered};
}

export function calculateHonestBuyout(totals,verifiedPeriod = true) {
  const unavailable = {value:null,partial:true,eligibleUnits:null,netUnits:null};
  const {orderedUnits,cancelledBeforeDispatch,inProgressUnits,netUnits} = totals;
  const facts = [orderedUnits,cancelledBeforeDispatch,inProgressUnits,netUnits];
  if (!verifiedPeriod || facts.some(fact=>!known(fact?.value) || fact.value<0 || fact.partial)) {
    return unavailable;
  }
  const partition = outcomePartition(orderedUnits.value,key=>totals[key]?.value);
  if (partition.conflict) return unavailable;
  const eligible = orderedUnits.value-cancelledBeforeDispatch.value-inProgressUnits.value;
  if (eligible<netUnits.value) return unavailable;
  return {value:eligible>0 ? netUnits.value/eligible*100 : null,partial:false,eligibleUnits:eligible,netUnits:netUnits.value};
}

function putOrder(target,id) {
  if (id) target.ids.add(id);
  else target.incomplete[0] = true;
}

function metrics(target,periodIncomplete,knownZero,schemesIncomplete = false,assignedOrders = false) {
  const fallback = knownZero ? 0 : null;
  const count = target.ids.size || (target.incomplete[0] ? null : assignedOrders && !periodIncomplete && !schemesIncomplete ? 0 : fallback);
  return Object.fromEntries(fields.map((field,i)=>{
    const value = i===0 ? count : target.sums[i] ?? fallback;
    const partial = periodIncomplete || schemesIncomplete || Boolean(target.incomplete[i]);
    const stageIndex = stageIndices[i];
    const noConfirmedMoney = value===0 && partial && stageIndex>=0 && target.sums[stageIndex]!==0;
    return [field,{value:known(value) && !noConfirmedMoney ? moneyMetrics[i] ? value/100 : value : null,partial}];
  }));
}

function selectedBounds(scope,today) {
  const selectedYear = scope.year && scope.year!=='ALL' ? String(scope.year) : 'ALL';
  const selectedMonth = scope.month && scope.month!=='ALL' ? String(scope.month).padStart(2,'0') : 'ALL';
  const first = selectedYear==='ALL' ? startDate : selectedYear+'-'+(selectedMonth==='ALL' ? '01' : selectedMonth)+'-01';
  const last = selectedYear==='ALL' ? today :
    new Date(Date.UTC(Number(selectedYear),selectedMonth==='ALL' ? 12 : Number(selectedMonth),0)).toISOString().slice(0,10);
  return {...scope,year:selectedYear,month:selectedMonth,from:scope.from>first ? scope.from : first,
    through:[today,last,scope.through || today].sort()[0]};
}

function orderView(period,{total=0,missing=0},assignOrders=false,finance=false) {
  return {period,total,missing,assignOrders,across:bucket(),groups:new Map(),count:0,schemesIncomplete:false,
    usedEstimates:false,conflict:false,completeObserved:true,observedEligible:0,observedNet:0,
    observedBuyerCents:0,observedBuyerPartial:false,hasObservedBuyerPrice:false,
    financeItems:finance ? new Map() : null,financeReasons:finance ? new Map() : null};
}

function recordViewOrder(view,account,key,date,facts,orderId,partition,order,matched) {
  const {across,groups,period} = view;
  const classified = partition.complete && !facts.statusesPartial;
  view.conflict ||= partition.conflict;
  view.completeObserved &&= classified;
  if (classified) {
    view.observedEligible += facts.orderedUnits-facts.cancelledBeforeDispatch-facts.inProgressUnits;
    view.observedNet += facts.netUnits;
    if (known(facts.netBuyerRub)) {
      const total = view.observedBuyerCents+facts.netBuyerRub;
      view.observedBuyerCents = known(total) ? total : NaN;
      view.hasObservedBuyerPrice ||= facts.netUnits>0;
      view.observedBuyerPartial ||= facts.estimated===true && facts.netBuyerRub!==0;
    } else view.observedBuyerPartial = true;
  }
  record(across,facts);
  const returned = facts.returnedAfterBuyout;
  const attributedReturn = !partition.conflict && known(returned) && returned>0;
  if (view.financeItems && (facts.netUnits!==0 || attributedReturn)) {
    const product = {market:account.market,org:account.org,marketplaceShop:key,month:date.slice(0,7),sku:order.sku,art:order.art,
      bc:order.bc ?? order.barcode,name:order.title ?? order.name,model:order.model};
    const id = JSON.stringify(Object.values(product));
    if (facts.netUnits!==0) {
      const item = view.financeItems.get(id) ?? {...product,quantity:0,partial:false};
      if (known(facts.netUnits)) item.quantity += facts.netUnits;
      else item.partial = true;
      view.financeItems.set(id,item);
    }
    if (attributedReturn && (order.returnReason || order.returnReasons?.length || matched?.returnReason)) {
      const reasons = globalThis.skosReportQuantities.returnReasons;
      const evidence = matched?.returnReason && matched.returned===returned && !order.returnReasons?.length ?
        {...order,returnReason:matched.returnReason} : order;
      for (const {reason,quantity} of reasons.forItem(evidence,returned)) {
        if (reason===reasons.unreported) continue;
        const reasonId = JSON.stringify([id,reason]);
        const item = view.financeReasons.get(reasonId) ?? {...product,reason,qty:0};
        item.qty += quantity;
        view.financeReasons.set(reasonId,item);
      }
    }
  }
  if (!view.assignOrders || !orderId) putOrder(across,orderId);
  if (period.includeRows!==false) {
    const groupKey = JSON.stringify([date,key]);
    if (!groups.has(groupKey)) groups.set(groupKey,{date,market:account.market,org:account.org,store:account.store,values:bucket()});
    const group = groups.get(groupKey).values;
    record(group,facts);
    putOrder(group,orderId);
  }
  view.usedEstimates ||= facts.estimated && facts.netBuyerRub!==0 && known(facts.netBuyerRub);
  view.count++;
}

function finishOrderView(view,markets) {
  const {period,across,groups,count,schemesIncomplete,usedEstimates,conflict,completeObserved,observedEligible,
    observedNet,observedBuyerCents,observedBuyerPartial,hasObservedBuyerPrice,total,missing,assignOrders} = view;
  const incomplete = missing>0;
  const knownZero = count===0 && total>0 && !incomplete && !schemesIncomplete;
  const totals = metrics(across,incomplete,knownZero,schemesIncomplete,assignOrders && Boolean(count));
  const coverage = {total,missing,schemeIncomplete:schemesIncomplete,estimated:usedEstimates,complete:total>0 && !incomplete && !schemesIncomplete &&
    Object.values(totals).every(value=>value.value!=null && !value.partial),
    comparisonPartial:usedEstimates || incomplete || totals.netBuyerRub.value==null || totals.netBuyerRub.partial,
    notes:[notes.period,notes.dedup,
      ...(markets.has('OZON') ? [notes.ozon] : []),...(markets.has('WB') ? [notes.wb] : []),
      ...(markets.has('YM') ? [notes.discount] : []),...(usedEstimates ? [notes.amounts] : []),
      ...(incomplete ? [notes.incomplete] : []),...(schemesIncomplete ? [notes.schemes] : []),
      ...(!total || Object.values(totals).some(value=>value.value==null || value.partial) ? [notes.unavailable] : [])]};
  const rows = [...groups.values()].sort((a,b)=>a.date.localeCompare(b.date))
    .map(({values,...row})=>({...row,totals:metrics(values,false,false)}));
  const priceNote = [
    ...(markets.has('WB') ? [notes.wb] : []),...(markets.has('OZON') ? [notes.ozon] : []),
    ...(usedEstimates ? [notes.amounts] : []),
    ...(markets.has('YM') ? [notes.discount] : [])
  ].join(' ');
  const useObserved = period.month==='ALL' && incomplete && !schemesIncomplete && count>0 && completeObserved;
  const rateFacts = useObserved ? metrics(across,false,false) : totals;
  const honestBuyoutRate = calculateHonestBuyout(rateFacts,total>0 && !conflict);
  if (useObserved) {
    honestBuyoutRate.partial = true;
    if (honestBuyoutRate.value===0) honestBuyoutRate.value = null;
  }
  const observedCountsKnown = known(observedEligible) && known(observedNet);
  const observedMoneyKnown = observedCountsKnown && observedEligible>0 && known(observedBuyerCents) &&
    (observedNet===0 || hasObservedBuyerPrice);
  const verifiedZero = total>0 && !incomplete && !schemesIncomplete && completeObserved;
  // A zero from only the fully classified rows doesn't establish zero buyouts for the whole filter.
  const observedBuyoutRate = {value:observedCountsKnown && observedEligible>0 && (observedNet>0 || verifiedZero) ?
    observedNet/observedEligible*100 : null,
    partial:true,eligibleUnits:observedCountsKnown ? observedEligible : null,netUnits:observedCountsKnown ? observedNet : null,
    netBuyerRub:{value:observedMoneyKnown ? observedBuyerCents/100 : null,partial:!observedMoneyKnown || observedBuyerPartial}};
  return {from:period.from,through:period.through,basis:'order-date',rows,totals,coverage,priceNote,
    honestBuyoutRate,observedBuyoutRate,...(assignOrders && {orderCountBasis:'first-admitted-date'}),
    ...(view.financeItems && {financeActivity:count ? [...view.financeItems.values()] : null,
      financeReturnReasons:[...view.financeReasons.values()]})};
}

export function reconcileMarketplaceOrders(accounts,scope,today,ranges = {},orderMonths) {
  const finance = Array.isArray(ranges.financeCoverage);
  const coverageByMarket = new Map();
  for (const rule of ranges.financeCoverage || []) {
    if (!coverageByMarket.has(rule.market)) coverageByMarket.set(rule.market,[]);
    coverageByMarket.get(rule.market).push(rule);
  }
  const main = orderView(selectedBounds(scope,today),ranges,false,finance);
  const partitions = new Map();
  for (const {key,from,through,year,month,includeRows=false,total,missing} of ranges.partitions || []) {
    if (typeof key!=='string' || !key) continue;
    const period = selectedBounds({...scope,year,month,from,through,includeRows},today);
    const parent = main.period;
    const assignOrders = key===period.year+'-'+period.month && /^\d{4}-\d{2}$/.test(key) &&
      period.from>=parent.from && period.through<=parent.through &&
      (parent.year==='ALL' || parent.year===period.year) && (parent.month==='ALL' || parent.month===period.month);
    partitions.set(key,orderView(period,{total,missing},assignOrders,finance));
  }
  const views = [main,...partitions.values()];
  const scan = partitions.size ? {year:'ALL',month:'ALL',from:views.map(({period})=>period.from).sort()[0],
    through:views.map(({period})=>period.through).sort().at(-1)} : main.period;
  const dateViews = new Map(), firstOrderDates = new Map();
  const assignsOrders = views.some(view=>view.assignOrders);
  const selectedForDate = date=>{
    if (!dateViews.has(date)) {
      const valid = typeof date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
        Number.isFinite(Date.parse(date)) && new Date(date+'T00:00:00Z').toISOString().slice(0,10)===date;
      dateViews.set(date,valid ? views.filter(({period})=>inPeriod(date,period)) : []);
    }
    return dateViews.get(date);
  };
  const freshFrom = shiftDays(today,-13);
  const scheme = marketplaceOrderScheme(scope.scheme || 'ALL');
  const selected = accounts.map(account=>{
    const market = marketplaceMarket(account.market);
    return market===account.market ? account : {...account,market};
  }).filter(account=>marketplaceAccountInScope(account,scope));
  for (const account of selected) {
    const booked = (coverageByMarket.get(account.market) || []).filter(rule=>marketplaceAccountInScope(account,rule) &&
      (rule.store==null || String(account.store || '')===rule.store));
    const scoped = ordersInPeriod(account.orders || [],scan,orderMonths).filter(order=>validQty(order.ordered,Number.MAX_SAFE_INTEGER) &&
      order.ordered>0 && order.recon?.status!=='cancelled_from_split_pending' && selectedForDate(order.date).length);
    const key = accountKey(account);
    const wbFacts = account.market==='WB' ? wbFactsInPeriod(account.wbStatusMonths,scan) : null;
    const wbIds = new Map();
    if (wbFacts?.size) for (const row of scoped) {
      const identity = wbIdentity(row);
      wbIds.set(identity,(wbIds.get(identity) || 0)+1);
    }
    for (const order of scoped) {
      const date = order.date, targets = selectedForDate(date);
      const orderScheme = marketplaceOrderScheme(order.scheme);
      const identity = wbFacts?.size ? wbIdentity(order) : '';
      const fact = wbFacts?.get(identity);
      const factScheme = marketplaceOrderScheme(fact?.scheme);
      const matched = fact && !fact.conflict && wbIds.get(identity)===1 &&
        (!factScheme || !orderScheme || factScheme===orderScheme) ? fact : null;
      const inferred = account.market==='YM' &&
        (marketplaceOrderScheme(account.syncedMonths?.[date.slice(0,7)]?.orderScheme) || (account.fboApplicable ? 'FBO' : ''));
      const resolvedScheme = orderScheme || (matched && factScheme) || inferred;
      if (booked.some(rule=>date>=rule.from && date<=rule.through && (!rule.scheme || rule.scheme==='ALL' ||
          !resolvedScheme || rule.scheme===resolvedScheme))) continue;
      if (scheme!=='ALL' && scheme!==resolvedScheme) {
        if (!resolvedScheme) for (const view of targets) view.schemesIncomplete = true;
        continue;
      }
      const facts = sourceFacts(account,order,matched,freshFrom);
      const rawId = facts.orderId;
      const normalizedId = typeof rawId==='string' ? rawId.trim() : Number.isSafeInteger(rawId) ? String(rawId) : '';
      const orderId = normalizedId && JSON.stringify([key,normalizedId]);
      const outcome = outcomePartition(facts.orderedUnits,field=>facts[field]);
      for (const view of targets) recordViewOrder(view,account,key,date,facts,orderId,outcome,order,matched);
      // Monthly order counts are additive. Line quantities and amounts stay on their own dates.
      if (assignsOrders && orderId && targets.includes(main)) {
        const first = firstOrderDates.get(orderId);
        if (!first || date<first) firstOrderDates.set(orderId,date);
      }
    }
  }
  for (const [orderId,date] of firstOrderDates) {
    for (const view of selectedForDate(date)) if (view.assignOrders) putOrder(view.across,orderId);
  }
  if (!main.total || main.missing || main.schemesIncomplete || main.across.incomplete[0]) {
    for (const view of partitions.values()) if (view.assignOrders && view.count) view.across.incomplete[0] = true;
  }
  const markets = new Set(selected.map(account=>account.market));
  const result = finishOrderView(main,markets);
  return partitions.size ? {...result,partitions:Object.fromEntries([...partitions].map(([key,view])=>[key,finishOrderView(view,markets)]))} : result;
}
