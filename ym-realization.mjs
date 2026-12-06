const normalize = value => String(value ?? '').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();

function documentMonth(date) {
  const [,month,year] = date.split('.');
  return `${year.length === 2 ? '20' + year : year}-${month.padStart(2,'0')}`;
}

const orderLabels = ['номер заказа','id заказа'];

function movementHeaders(sheet, returning) {
  const movement = returning ? 'возвращенных' : 'доставленных';
  const quantityLabels = returning ? /^(?:возвращено|количество возвращенных товаров)(?: шт)?$/ :
    /^(?:доставлено|количество доставленных товаров)(?: шт)?$/;
  const fullAmount = value => Boolean(value && value.includes(movement) && /без учета скидок|до скидок/.test(value) && !/за (?:1 )?шт/.test(value));
  const headers = sheet.rows.slice(0,30).map(row => row.map(normalize));
  const header = headers.findIndex(row => row.some(value => orderLabels.includes(value)) &&
    row.some(value => quantityLabels.test(value)) && row.some(fullAmount));
  return {header,columns:headers[header],quantityLabels,fullAmount};
}

function sumMovements(sheet, returning) {
  const {header,columns,quantityLabels,fullAmount} = movementHeaders(sheet,returning);
  if (header < 0) throw new Error(`В листе «${sheet.name}» не найдены количество и стоимость до скидок.`);
  const order = columns.findIndex(value => orderLabels.includes(value));
  const quantity = columns.findIndex(value => quantityLabels.test(value));
  const amount = columns.findIndex(fullAmount);
  if (columns.filter(fullAmount).length !== 1) throw new Error(`В листе «${sheet.name}» несколько столбцов стоимости до скидок.`);
  const store = columns.findIndex(value => /^id магазин/.test(value || ''));
  const sku = columns.findIndex(value => /^(?:ваш sku|sku продавца|артикул продавца)$/.test(value || ''));
  const product = columns.findIndex(value => /^(?:название|наименование) товара$/.test(value || ''));
  const date = columns.findIndex(value => /дата (?:приема возврата|выдачи возврата)/.test(value || ''));
  const movements = [];
  let units = 0, cents = 0;
  for (const row of sheet.rows.slice(header + 1)) {
    if (!/^\d+$/.test(row[order] || '')) continue;
    const qty = Number(String(row[quantity] || '').replace(/\s/g,''));
    const value = Number(String(row[amount] || '').replace(/[\s₽]/g,'').replace(',','.'));
    if (!row[quantity] || (qty && !row[amount]) || !Number.isSafeInteger(qty) || qty < 0 || !Number.isFinite(value) || value < 0) {
      throw new Error(`В листе «${sheet.name}» проверьте количество и стоимость заказа №${row[order]}.`);
    }
    units += qty;
    cents += Math.round(value * 100);
    if (returning && qty) movements.push({order:row[order],store:row[store],sku:row[sku],name:row[product],date:row[date],qty,amount:value});
  }
  return {units, amount:cents / 100,movements};
}

export function parseYmRealization(sheets, period) {
  const intro = sheets.flatMap(sheet => sheet.rows.slice(0,12).flat());
  const title = intro.map(text => text?.match(/^отч[её]т по реализации за период\s+(\d{1,2}\.\d{1,2}\.\d{2,4})\s*[-–—]\s*(\d{1,2}\.\d{1,2}\.\d{2,4})/i)).find(Boolean);
  const findSheet = (name,returning) => {
    const named = sheets.find(sheet => normalize(sheet.name) === name);
    if (named || !title) return named;
    const matches = sheets.filter(sheet => movementHeaders(sheet,returning).header >= 0);
    return matches.length === 1 ? matches[0] : undefined;
  };
  const delivered = findSheet('доставленные товары',false);
  const returns = findSheet('возвращенные товары',true);
  if (!delivered && !returns && !title) return null;
  if (!title || !delivered || !returns) throw new Error('Для сверки нужен полный Excel «По реализации» с листами доставок и возвратов.');
  const [year,month] = period.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year,month,0)).getUTCDate();
  if (documentMonth(title[1]) !== period || documentMonth(title[2]) !== period ||
      Number(title[1].split('.')[0]) !== 1 || Number(title[2].split('.')[0]) !== lastDay) {
    throw new Error(`В отчёте «По реализации» период ${title[1]}–${title[2]}. Скачайте его за выбранный месяц.`);
  }
  const contracts = new Set(intro.filter(value => /^номера? договор(?:а|ов) на размещение/i.test(value || ''))
    .flatMap(value => value.match(/\d+\/\d{2}/g) || []));
  if (contracts.size !== 1) throw new Error('Для сверки скачайте отчёт «По реализации» по одному договору на размещение.');
  const shops = [...new Set(intro.filter(value => /^id магазин(?:а|ов)\s*:/i.test(value || '')).flatMap(value => value.match(/\d+/g) || []))];
  const sales = sumMovements(delivered, false), refunds = sumMovements(returns, true);
  return {type:'statistics',label:'Excel «По реализации»',contract:[...contracts][0],shops,returns:refunds.movements,
    statistics:{sold:sales.units,returned:refunds.units,gross:sales.amount,refunds:refunds.amount}};
}
