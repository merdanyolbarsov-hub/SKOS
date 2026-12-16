const rubles = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2});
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
  const net = metric(facts,'netUnits'), netRub = metric(facts,'netBuyerRub');
  const recentOpen = metric(facts,'recentOpenUnits');
  const open = metric(facts,'inProgressUnits');
  const cancelled = metric(facts,'cancelledBeforeDispatch');
  const afterShipment = metric(facts,'notRedeemed'), returned = metric(facts,'returnedAfterBuyout');
  const lostFacts = [cancelled,afterShipment,returned];
  const lost = lostFacts.some(fact=>fact.value!=null) ? {
    value:lostFacts.reduce((sum,fact)=>sum+(fact.value ?? 0),0),
    partial:lostFacts.some(fact=>fact.partial || fact.value==null)
  } : {value:null};
  const complete = Boolean(orders?.coverage?.complete);
  const split = [net,open,lost];
  const mismatch = split.every(fact=>fact.value!=null && !fact.partial) && total.value!=null && !total.partial &&
    split.reduce((sum,fact)=>sum+fact.value,0)!==total.value;
  const quantity = (label,fact,options)=>row(label,fact,'qty',{
    share:!total.partial && !fact.partial ? share(fact.value,total.value) : null,...options});
  const status = mismatch ? 'warning' : total.value==null ? 'missing' : !complete ||
    [count,...split].some(fact=>fact.value==null || fact.partial) ? 'partial' : undefined;
  const notes = [mismatch ? 'Сумма по статусам расходится с заказанным количеством.' : '',
    orders?.coverage?.notes?.join(' ') || (!complete ? 'По части кабинетов, периодов или статусов ещё нужны данные API.' : '')];
  return {id:'orders',title:'Воронка заказов по API',description:'Товары по дате оформления заказа. Доли от заказанных штук.',
    status,note:notes.filter(Boolean).join(' '),rows:[
      quantity('Заказано',total,{secondary:{label:count.partial ? 'Заказы по доступным данным' : 'Заказы',value:count.value,unit:'orders'}}),
      quantity('Выкуплено после возвратов',net,{amount:netRub.value,note:netRub.partial ? 'Сумма по доступным заказам.' : ''}),
      quantity('В пути / ещё не закрыто',open,{note:'У свежих заказов процент выкупа ещё формируется.'}),
      ...(recentOpen.value==null ? [] : [quantity('Свежие незакрытые заказы за 14 дней',recentOpen,{detail:true})]),
      quantity('Отмены и невыкупы',lost),
      quantity('Отмены до отгрузки',cancelled,{detail:true}),
      quantity('Невыкупы после отправки',afterShipment,{detail:true}),
      quantity('Возвраты после выкупа',returned,{detail:true})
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
  const mismatch = known.length===values.length && known.every(fact=>!fact.partial) &&
    reconciliationCents(own.value)-reconciliationCents(discount.value)!==reconciliationCents(buyer.value);
  const status = mismatch ? 'warning' : known.length===0 ? 'missing' : known.length<values.length ||
    values.some(fact=>fact.partial) ? 'partial' : undefined;
  return {id:'prices',title:'Цена продавца и цена реализации',description:orderPrices ?
    'Цены при заказе. Реализация после возвратов показана отдельной строкой.' : 'Суммы по выкупленным товарам за вычетом возвратов.',status,
    note:mismatch ? 'Цена продавца за вычетом скидок расходится со стоимостью реализации в данных API.' :
      orders?.priceNote || (status ? 'Сверка скидок требует сопоставимых цен по одним и тем же товарам.' : ''),rows:[
      row('По цене продавца',own),row(market==='OZON' ? 'Скидки и СПП Ozon' : 'Скидки и СПП',
        {...discount,value:discount.value==null ? null : -discount.value},'rub',
        {share:discount.value==null || own.partial || discount.partial ? null : share(-discount.value,own.value)}),
      ...(orderPrices ? [row('По цене покупателя при заказе',buyer)] : []),
      row('Реальная цена реализации',realized)
    ]};
}

function revenueRows(orders,report,scope) {
  const api = metric(orders?.totals,'netBuyerRub');
  api.partial ||= Boolean(orders?.coverage?.comparisonPartial ?? !orders?.coverage?.complete);
  const comparison = compareReconciliationAmounts(api,report);
  const warning = comparison.status==='warning' ? 'Расхождение с фин. отчётом на '+rubles.format(Math.abs(comparison.delta))+
    ' — проверьте загрузку отчётов FBO/FBS.' : '';
  const notes = [warning,
    report.schemeUnknown ? 'Часть отчётов не содержит разбивки по выбранной схеме.' : '',
    report.missing ? 'В выбранном периоде загружены не все финансовые отчёты.' : '',
    report.ambiguous ? 'Отчёты по всем схемам пересекаются с отдельными отчётами по схемам. Повторяющиеся суммы исключены.' : '',
    report.unavailable ? 'В части сохранённых отчётов сумма реализации не выделена отдельно от корректировок.' : '',
    api.value!=null && api.partial || report.value!=null && report.partial ? 'Сравнение по доступным данным.' : '',
    api.value!=null && report.value!=null && scope.includesCurrentMonth ? 'Текущий месяц ещё открыт для новых операций.' : ''];
  const statusLabel = comparison.status==='warning' && (api.partial || report.partial) ? 'Предварительное расхождение' : undefined;
  return {id:'revenue',title:'Выручка по заказам и финансовым отчётам',status:comparison.status,statusLabel,
    description:'В API заказы отнесены к дате оформления, в финансовых отчётах реализация отнесена к дате операции.',
    note:notes.filter(Boolean).join(' '),rows:[
      {label:'Сумма реализации после возвратов',unit:'rub',actual:api.value,reference:report.value,
        actualLabel:'Чистый выкуп по API',referenceLabel:'По финансовым отчётам',
        ...comparison,statusLabel},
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

export function buildSummaryReconciliation({orders,finance,coverage,payout,scope = {}}) {
  const report = summarizeReconciliationReports(finance || [],coverage);
  return {coverageNote:'Источники сверяются по выбранным фильтрам. Суммы и статусы обновляются после синхронизации API и загрузки отчётов.',
    sections:[orderRows(orders),priceRows(orders,scope.market),revenueRows(orders,report,scope),payoutRows(payout || {},scope)]};
}
