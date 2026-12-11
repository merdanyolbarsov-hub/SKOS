export function wbFinanceTable(rows) {
  const columns = [
    ['обоснование для оплаты','sellerOperName','supplierOperName','supplier_oper_name'],
    ['кол-во','quantity'],['вайлдберриз реализовал','retailAmount','retail_amount'],
    ['к перечислению продавцу','forPay','ppvzForPay','ppvz_for_pay'],
    ['артикул поставщика','vendorCode','saName','sa_name'],['баркод','sku','barcode'],['название','title'],['размер','techSize','tsName','ts_name'],
    ['услуги по доставке товара','deliveryService','deliveryRub','delivery_rub'],['хранение','paidStorage','storageFee','storage_fee'],
    ['общая сумма штрафов','penalty'],['удержания','deduction'],['описание операции','bonusTypeName','bonusType','bonus_type'],
    ['компенсация скидки по программе лояльности','cashbackDiscount','cashback_discount'],
    ['стоимость участия в программе лояльности','cashbackCommissionChange','cashback_commission_change'],
    ['сумма баллов удержанных по программе лояльности','cashbackAmount','cashback_amount'],
    ['разовое изменение срока перечисления денежных средств','paymentSchedule','payment_schedule'],
    ['вознаграждение вайлдберриз вв без ндс','vw','ppvzVw','ppvz_vw'],
    ['ндс с вознаграждения вайлдберриз','vwNds','ppvzVwNds','ppvz_vw_nds'],
    ['услуга по обработке товара','paidAcceptance','acceptance'],
    ['srid','srid'],['дата продажи','saleDt','sale_dt']
  ];
  const field = (row,keys)=>keys.map(key=>row[key]).find(value=>value!=null);
  const adjustment = row=>{
    const cost = row.rebillLogisticCost ?? row.rebill_logistic_cost ?? 0;
    const credit = row.additionalPayment ?? row.additional_payment ?? 0;
    const result = Number(cost)-Number(credit);
    if (!Number.isFinite(result)) throw new Error('Некорректная сумма корректировки WB.');
    return result.toFixed(4).replace(/\.?0+$/,'');
  };
  const hasAdjustments = rows.some(row=>row.rebillLogisticCost!=null || row.rebill_logistic_cost!=null ||
    row.additionalPayment!=null || row.additional_payment!=null);
  const headings = columns.filter(([, ...keys],index)=>index<4 || rows.some(row=>field(row,keys)!=null));
  const table = rows.map(row=>{
    const reason = field(row,columns[0].slice(1));
    if (typeof reason!=='string' || !reason.trim() ||
        (['продажа','возврат'].includes(reason.toLowerCase().trim()) &&
          columns.slice(1,4).some(([, ...keys])=>field(row,keys)==null || String(field(row,keys)).trim()===''))) {
      throw new Error('В детализации WB отсутствуют поля финансовой операции.');
    }
    const currency = row.currency ?? row.currencyName ?? row.currency_name;
    if (currency && !['RUB','RUR','₽'].includes(currency)) throw new Error('WB прислал отчёт в валюте, отличной от рубля.');
    const cells = headings.map(([, ...keys])=>String(field(row,keys) ?? ''));
    if (hasAdjustments) cells.push(adjustment(row));
    return cells;
  });
  const labels = headings.map(([label])=>label);
  if (hasAdjustments) labels.push('прочие расходы');
  return [labels,...table];
}
