const schemes = new Set(['FBO','FBS','FBY']);

export function reconciliationCents(amount) {
  if (!['number','string'].includes(typeof amount) || !String(amount).trim()) return null;
  const value = Number(amount), scaled = Math.abs(value)*100;
  const rounded = Math.round(scaled+Number.EPSILON*scaled);
  return Number.isSafeInteger(rounded) ? Math.sign(value)*rounded || 0 : null;
}

export function compareReconciliationAmounts(api,report) {
  const actual = reconciliationCents(api?.value), reference = reconciliationCents(report?.value);
  if (actual==null || reference==null || !Number.isSafeInteger(actual-reference)) return {status:'missing'};
  const delta = actual-reference;
  const deltaPercent = reference ? delta/Math.abs(reference)*100 : null;
  const exceeds = Math.abs(delta)>Math.abs(reference)/100;
  return {delta:delta/100,deltaPercent,status:exceeds ? 'warning' : api.partial || report.partial ? 'partial' : 'ok'};
}

export function summarizeReconciliationReports(rows,coverage = {}) {
  const groups = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.period,row.org,row.market]);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(row);
  }
  let sum = 0, count = 0, fallback = 0, fallbackCount = 0, ambiguous = 0, unavailable = 0;
  const covered = [];
  for (const group of groups.values()) {
    for (const row of group) {
      const overlaps = group.some(other=>other!==row && (!row.shop || !other.shop || row.shop===other.shop) &&
        schemes.has(row.scheme)!==schemes.has(other.scheme));
      if (overlaps) {
        ambiguous++;
        continue;
      }
      const amount = reconciliationCents(row.realization);
      if (amount==null) {
        const legacy = reconciliationCents(row.legacyRevenue);
        if (legacy!=null) { fallback += legacy; fallbackCount++; }
        unavailable++;
        continue;
      }
      sum += amount;
      count++;
      covered.push(row);
    }
  }
  const missing = Boolean(coverage.missing || coverage.schemeUnknown || ambiguous || unavailable);
  const value = count && Number.isSafeInteger(sum) ? sum/100 : coverage.empty && !rows.length ? 0 : null;
  return {value,partial:missing,ambiguous,unavailable,covered,
    legacy:!count && fallbackCount && Number.isSafeInteger(fallback) ? fallback/100 : null,
    schemeUnknown:Boolean(coverage.schemeUnknown),missing:Number(coverage.missing) || 0};
}

const share = (value,total) => Number.isFinite(value) && total>0 ? 100*value/total : null;
const finite = value=>Number.isFinite(value) ? value : null;
const metric = (facts,key)=>{
  const field = facts?.[key];
  return typeof field==='number' ? {value:finite(field),partial:false} :
    {value:finite(field?.value),partial:Boolean(field?.partial)};
};
const row = (label,fact,unit = 'rub',options = {}) => ({label,unit,actual:fact.value,
  status:fact.value==null ? 'missing' : fact.partial ? 'partial' : undefined,...options});

function orderRows(orders) {
  const facts = orders?.totals;
  const total = metric(facts,'orderedUnits'), count = metric(facts,'orders');
  const quantity = (label,key,price,options)=>{
    const fact = metric(facts,key), amount = metric(facts,price);
    return row(label,fact,'qty',{amount:amount.value,amountPartial:amount.partial,
      share:!total.partial && !fact.partial ? share(fact.value,total.value) : null,...options});
  };
  const orderCount = count.value==null ? undefined :
    {value:count.value,unit:'orders',partial:count.partial};
  return {id:'orders',layout:'stairs',title:'Воронка заказов по API',
    description:'По дате заказа или отправления. Суммы в ценах покупателя.',rows:[
      quantity('Заказано','orderedUnits','orderedBuyerRub',{secondary:orderCount}),
      quantity('Отменено до отгрузки','cancelledBeforeDispatch','cancelledBeforeDispatchBuyerRub'),
      quantity('В работе / в пути','inProgressUnits','inProgressBuyerRub'),
      quantity('Из них за последние 14 дней','recentOpenUnits','recentOpenBuyerRub',{detail:true}),
      quantity('Невыкуп после отправки','notRedeemed','notRedeemedBuyerRub'),
      quantity('Выкуплено до возвратов','boughtUnits','boughtBuyerRub'),
      quantity('Возвраты после выкупа','returnedAfterBuyout','returnedAfterBuyoutBuyerRub'),
      quantity('Чистый выкуп','netUnits','netBuyerRub'),
      row('Выкуп по закрытым заказам',metric(orders,'honestBuyoutRate'),'percent',
        {note:'Чистый выкуп ÷ (заказано − отмены до отгрузки − заказы в работе) × 100 %.'})
    ]};
}

function priceRows(orders,market) {
  const facts = orders?.totals;
  const netOwn = metric(facts,'netSellerRub'), netDiscount = metric(facts,'netDiscountRub'), realized = metric(facts,'netBuyerRub');
  const orderPrices = netOwn.value==null || netDiscount.value==null;
  const own = orderPrices ? metric(facts,'orderedSellerRub') : netOwn;
  const discount = orderPrices ? metric(facts,'marketplaceDiscountRub') : netDiscount;
  const buyer = orderPrices ? metric(facts,'orderedBuyerRub') : realized;
  const values = [own,discount,buyer];
  const known = values.filter(fact=>fact.value!=null);
  const status = known.length===0 ? 'missing' : known.length<values.length ||
    values.some(fact=>fact.partial) ? 'partial' : undefined;
  return {id:'prices',title:'Цена продавца и цена реализации',description:orderPrices ?
    'Цены при заказе. Реализация после возвратов показана отдельной строкой.' : 'Суммы по выкупленным товарам за вычетом возвратов.',status,
    rows:[
      row('По цене продавца',own),row(market==='OZON' ? 'Скидки и СПП Ozon' : 'Скидки и СПП',
        {...discount,value:discount.value==null ? null : -discount.value},'rub',
        {share:discount.value==null || own.partial || discount.partial ? null : share(-discount.value,own.value)}),
      ...(orderPrices ? [row('По цене покупателя при заказе',buyer)] : []),
      row('Реальная цена реализации',realized)
    ]};
}

function revenueRows(orders,report) {
  const api = metric(orders?.totals,'netBuyerRub');
  api.partial ||= Boolean(orders?.coverage?.comparisonPartial ?? !orders?.coverage?.complete);
  const {delta,deltaPercent} = compareReconciliationAmounts(api,report);
  return {id:'revenue',layout:'comparison',title:'Продажи после возвратов',
    description:'API по дате заказа или отправления. Финансовые отчёты по дате операции.',rows:[
      {label:'Сумма реализации после возвратов',unit:'rub',actual:api.value,reference:report.value,
        actualLabel:'Чистый выкуп по API',referenceLabel:'Реализация по финотчётам',
        actualPartial:api.partial,referencePartial:report.partial,deltaPartial:api.partial || report.partial,delta,deltaPercent},
      ...(report.legacy==null ? [] : [row('Выручка с корректировками по сохранённым отчётам',{value:report.legacy,partial:true})])
    ]};
}

function payoutRows(payout = {},scope) {
  const totals = payout.totals || {};
  const fromCents = key=>totals[key]==null ? null : finite(totals[key]/100);
  const amount = key=>({value:fromCents(key),partial:payout.coverage?.[key] ?
    payout.coverage[key].complete<payout.coverage[key].expected : Boolean(payout.partial)});
  const expected = amount('expected'), paid = amount('paid');
  const comparison = totals.delta==null ? {status:expected.value!=null && paid.value!=null ? 'partial' : 'missing'} :
    compareReconciliationAmounts(paid,expected);
  return {id:'payouts',title:'Выплаты по отчётам и балансу Ozon',
    description:scope.market==='ALL' ? 'Выплаты Ozon по выбранному юрлицу и периоду.' : 'Данные отчётов и истории баланса Ozon.',
    status:comparison.status,note:payout.notes?.join(' ') || (scope.market==='WB' || scope.market==='YM' ?
      'История баланса Ozon доступна для площадки Ozon.' : 'Есть данные только по подтверждённым операциям.'),rows:[
      row('Чистый выкуп по отчётам',amount('netBuyout')),
      row('Услуги и логистика МП',amount('serviceCosts')),
      row('Из них обратная логистика',amount('reverseLogistics'),'rub',{detail:true}),
      ...(totals.adjustments ? [row('Прочие начисления и корректировки',amount('adjustments'))] : []),
      {label:'Сверка выплаты',unit:'rub',actual:expected.value,reference:paid.value,
        actualLabel:'К перечислению по отчётам',referenceLabel:'Выплачено по балансу Ozon',...comparison,
        delta:comparison.delta==null ? undefined : -comparison.delta,
        deltaPercent:comparison.deltaPercent==null ? undefined : -comparison.deltaPercent}
    ]};
}

function sumFunnelFacts(values,monetary = false) {
  const known = values.filter(fact=>fact.value!=null);
  const total = known.reduce((sum,fact)=>sum+(monetary ? reconciliationCents(fact.value) ?? NaN : fact.value),0);
  const valid = Number.isSafeInteger(total);
  const partial = !valid || known.length!==values.length || known.some(fact=>fact.partial);
  return {value:valid && (total!==0 || !partial) ? total/(monetary ? 100 : 1) : null,partial};
}

export function buildOrderMovement(orders) {
  const totals = orders?.totals;
  const stage = (units,money)=>({qty:metric(totals,units),money:metric(totals,money)});
  const ordered = stage('orderedUnits','orderedBuyerRub');
  const cancellationStages = [stage('cancelledBeforeDispatch','cancelledBeforeDispatchBuyerRub'),
    stage('notRedeemed','notRedeemedBuyerRub'),stage('returnedAfterBuyout','returnedAfterBuyoutBuyerRub')];
  const qty = sumFunnelFacts(cancellationStages.map(stage=>stage.qty));
  const money = sumFunnelFacts(cancellationStages.map(stage=>stage.money),true);
  const cancellationShare = !ordered.qty.partial && qty.value<=ordered.qty.value ? share(qty.value,ordered.qty.value) : null;
  return {ordered,redeemed:stage('netUnits','netBuyerRub'),open:stage('inProgressUnits','inProgressBuyerRub'),
    cancelled:{qty,money,cancellationShare}};
}

function orderStatusDonut(ordered,stages) {
  const outcomes = stages.filter(stage=>stage.id!=='ordered');
  const statusCounts = outcomes.filter(stage=>stage.qty.value!=null);
  if (statusCounts.some(({qty})=>!Number.isSafeInteger(qty.value) || qty.value<0)) return null;
  const reported = statusCounts.reduce((total,stage)=>total+stage.qty.value,0);
  if (!Number.isSafeInteger(ordered.value) || ordered.value<=0 ||
      !Number.isSafeInteger(reported) || reported>ordered.value) return null;
  const parts = statusCounts.filter(stage=>stage.qty.value>0).map(({id,label,qty})=>
    ({id,label,value:qty.value,share:share(qty.value,ordered.value),partial:ordered.partial || qty.partial}));
  return {total:ordered.value,parts,unresolved:ordered.value-reported,
    partial:ordered.partial || outcomes.some(stage=>stage.qty.value==null || stage.qty.partial)};
}

export function buildExecutiveOrderFunnel({orders,finance,coverage} = {}) {
  const {ordered,redeemed,open,cancelled} = buildOrderMovement(orders);
  const stages = [
    {id:'ordered',label:'Заказано',...ordered},
    {id:'redeemed',label:'Выкуплено',...redeemed,
      note:'Выкупленные единицы за вычетом возвратов.'},
    {id:'open',label:'В пути / Ожидает',...open},
    {id:'cancelled',label:'Отмены и возвраты',qty:cancelled.qty,money:cancelled.money,
      note:'Отмены до отгрузки, невыкупы и возвраты после выкупа.'}
  ];
  const report = summarizeReconciliationReports(finance || [],coverage);
  const api = {...redeemed.money};
  api.partial ||= Boolean(orders?.coverage?.comparisonPartial);
  const rate = metric(orders,'honestBuyoutRate');
  const donut = orderStatusDonut(ordered.qty,stages);
  return {title:'Воронка заказов и сверка',rate,donut,
    rows:stages.map(({qty,money,...stage})=>({...stage,qty,money,
      share:(stage.id==='ordered' || donut) ? share(qty.value,ordered.qty.value) : null,
      sharePartial:ordered.qty.partial || qty.partial})),
    report:{value:report.value,partial:report.partial},api};
}

export function buildSummaryReconciliation({orders,finance,coverage,payout,scope = {}}) {
  const report = summarizeReconciliationReports(finance || [],coverage);
  return {sections:[orderRows(orders),priceRows(orders,scope.market),revenueRows(orders,report),payoutRows(payout || {},scope)]};
}
