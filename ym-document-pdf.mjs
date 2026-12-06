const months = [
  'январ(?:ь|я|е)', 'феврал(?:ь|я|е)', 'март(?:а|е)?', 'апрел(?:ь|я|е)', 'ма[йяе]', 'июн(?:ь|я|е)',
  'июл(?:ь|я|е)', 'август(?:а|е)?', 'сентябр(?:ь|я|е)', 'октябр(?:ь|я|е)', 'ноябр(?:ь|я|е)', 'декабр(?:ь|я|е)'
];
const monthPattern = '(' + months.join('|') + ')';
const datedMonth = new RegExp(`${monthPattern} (20\\d{2})(?!\\d)`, 'gu');
const agentMonth = new RegExp(`отчетный период[^\\p{L}\\d]{0,8}${monthPattern} (20\\d{2})(?!\\d)`, 'u');
const statisticsMonth = new RegExp(`за период с \\d{1,2} по \\d{1,2} ${monthPattern} (20\\d{2})(?!\\d)`, 'u');
const serviceMonth = new RegExp(`(?:^| )за ${monthPattern} (20\\d{2})(?!\\d)`, 'gu');
const expensePatterns = [
  ['log', /^(?:доставка\b|доставка |услуга по обработке в сортировочном|обработка (?:заказов )?в (?:сц|пвз)|организация забора)/u],
  ['commission', /^(?:размещение товарных предложений|размещение товаров на витрине)/u],
  ['ads', /^(?:буст продаж|услуги по продвижению|размещение баннеров|полки )/u],
  ['storage', /^(?:хранение|платное хранение)/u],
  ['penalties', /^штраф/u]
];

const tidy = value => value.toLowerCase().replace(/ё/g,'е').replace(/\s+/gu,' ').trim();
const numericMonth = value => String(value).padStart(2,'0');
const periodFromWords = match => match[2] + '-' + numericMonth(months.findIndex(pattern => new RegExp(`^(?:${pattern})$`,'u').test(match[1])) + 1);
const wholeWords = value => tidy(value).replace(/[^\p{L}\d]+/gu,' ').trim();

function matchesSeller(text, org) {
  const name = wholeWords(org).replace(/^(?:ип|ооо|ао|пао|зао)\s+/u,'');
  if (!name) return false;
  const words = ' ' + wholeWords(text) + ' ';
  if (words.includes(' ' + name + ' ')) return true;
  // A shortened given name can differ from the spelling in the legal name.
  return name.endsWith(' курбан') && words.includes(' ' + name.replace(/ курбан$/u,' гурбангулы') + ' ');
}

function lastAmount(text) {
  const matches = [...text.matchAll(/(?:^|[^\d])([+−-]?(?:\d{1,3}(?: \d{3})+|\d+)[.,]\d{2})(?!\d)/gu)];
  const raw = matches.at(-1)?.[1];
  if (!raw) return null;
  const value = Number(raw.replace(/ /g,'').replace(',','.').replace('−','-'));
  return Number.isSafeInteger(Math.round(value * 100)) ? value : null;
}

function totalFromRow(lines, marker) {
  const matches = lines.flatMap((line,index) => {
    const found = marker.exec(line);
    if (!found) return [];
    const neighbors = [lines[index - 1],lines[index + 1]].filter(value => value && /^[+−-]?\d[\d .,хx]*$/u.test(value));
    const amount = lastAmount(line.slice(found.index + found[0].length)) ?? (neighbors.length === 1 ? lastAmount(neighbors[0]) : null);
    return amount == null ? [] : [amount];
  });
  return matches.length === 1 ? matches[0] : null;
}

function actPeriod(lines, text) {
  const billedPeriods = new Set([...text.matchAll(serviceMonth)].map(periodFromWords));
  if (billedPeriods.size) return billedPeriods.size === 1 ? [...billedPeriods][0] : null;
  const headingIndex = lines.findIndex(line => /акт об оказании услуг|акт об оказанных услугах|универсальный передаточный документ|счет-фактура №/u.test(line));
  if (headingIndex < 0) return null;
  const date = lines.slice(headingIndex,headingIndex + 4).join(' ').split('основание:')[0];
  const wordDates = [...date.matchAll(datedMonth)];
  if (wordDates.length === 1) return periodFromWords(wordDates[0]);
  const numeric = date.match(/\bот \d{1,2}[.]([01]\d)[.](20\d{2})/u);
  return numeric ? numeric[2] + '-' + numeric[1] : null;
}

function statisticsRow(lines, section, marker) {
  const start = lines.findIndex(line => section.test(tidy(line)));
  if (start < 0) return {};
  for (const line of lines.slice(start + 1)) {
    const text = tidy(line);
    if (/^\d+[.] /u.test(text)) break;
    if (!marker.test(text)) continue;
    const columns = line.trim().split(/\s{2,}/u);
    const index = columns.findIndex(cell => /^\d+(?:[ \u00a0\u202f]\d{3})*$/u.test(cell));
    if (index < 0) return {};
    const quantity = Number(columns[index].replace(/\s/gu,''));
    const money = columns.slice(index + 1).map(cell => lastAmount(tidy(cell)));
    // The four columns are individuals and businesses, each before and after discounts.
    const amount = money.length === 4 && money.every(value => value != null && value >= 0)
      ? (Math.round(money[0] * 100) + Math.round(money[2] * 100)) / 100 : null;
    return {quantity, amount};
  }
  return {};
}

function readStatistics(lines, period) {
  const start = lines.findIndex(line => /сводный отчет по данным статистики/u.test(tidy(line)));
  if (start < 0) return null;
  const section = lines.slice(start);
  const month = section.map(tidy).join(' ').match(statisticsMonth);
  if (!month || periodFromWords(month) !== period) return null;
  const sold = statisticsRow(section,/^2[.] товары, доставленные/u,/^отгружено товаров/u);
  const returned = statisticsRow(section,/^4[.] возвращенные товары/u,/^возвращено/u);
  if (sold.quantity == null || returned.quantity == null) return null;
  return {sold:sold.quantity, returned:returned.quantity,
    ...(sold.amount == null ? {} : {gross:sold.amount}), ...(returned.amount == null ? {} : {refunds:returned.amount})};
}

export function parseYmDocument(lines, {period,org}) {
  const normalized = lines.map(tidy).filter(Boolean);
  const text = normalized.join(' ');
  if (!/яндекс[. ]?маркет/u.test(text)) throw new Error('Документ Яндекс Маркета не распознан.');
  const agent = /отчет об исполнении поручения/u.test(text);
  const act = /акт об оказании услуг|акт об оказанных услугах/u.test(text);
  const upd = /универсальный передаточный документ/u.test(text);
  const statistics = !(agent || act || upd) && /сводный отчет по данным статистики/u.test(text);
  if (!(agent || act || upd || statistics)) throw new Error('Загрузите акт, УПД, отчёт агента или сводный отчёт по статистике.');
  const month = agent ? text.match(agentMonth) : statistics ? text.match(statisticsMonth) : null;
  const documentPeriod = agent || statistics ? (month && periodFromWords(month)) : actPeriod(normalized,text);
  if (!documentPeriod) throw new Error('Не удалось определить месяц документа. Введите суммы из него вручную.');
  if (documentPeriod !== period) throw new Error(`В документе месяц ${documentPeriod}, а выбран ${period}.`);
  if (!matchesSeller(text,org)) throw new Error('Не удалось подтвердить, что документ относится к этому аккаунту. Проверьте юрлицо.');
  const contract = text.match(/(?:по договору(?: на оказание)?|договор на оказание)[^№]{0,120}№\s*([\d]+\/\d{2})/u)?.[1];
  const salesStatistics = readStatistics(lines, period);
  if (statistics) return {type:'statistics',label:'Сводный отчёт по статистике',contract,statistics:salesStatistics};
  if (agent) {
    const expectedPayout = totalFromRow(normalized,/подлежит перечислению исполнителем на счет заказчика/u);
    const compensation = totalFromRow(normalized,/компенсации исполнителя в адрес заказчика по претензиям(?: в рамках договора)?/u);
    if (expectedPayout == null) throw new Error('Не нашлась сумма «Подлежит перечислению». Введите её из отчёта агента.');
    return {type:'agent',label:'Отчёт агента',contract,values:{expectedPayout,...(compensation == null ? {} : {compensation})}};
  }
  const fees = totalFromRow(normalized,act ? /всего по акту|итого комплекс услуг маркетплейса/u : /всего к оплате/u);
  if (fees == null || fees < 0) throw new Error('Не нашёлся итог услуг. Введите его из акта или УПД.');
  const values = {fees};
  const servicesEnd = normalized.findIndex(line => /сводный отчет по данным статистики/u.test(line));
  const serviceLines = servicesEnd < 0 ? normalized : normalized.slice(0,servicesEnd);
  for (const [index,line] of serviceLines.entries()) {
    const description = line.replace(/^\d+ /u,'');
    const category = expensePatterns.find(([,pattern]) => pattern.test(description));
    if (!category) continue;
    const next = serviceLines[index + 1] || '';
    const amount = lastAmount(line) ?? (/^\d+ +---/u.test(next) ? lastAmount(next) : null);
    if (amount != null && amount >= 0) values[category[0]] = Math.round(((values[category[0]] || 0) + amount) * 100)/100;
  }
  const detail = Object.entries(values).filter(([field]) => field !== 'fees');
  if (detail.reduce((total,[,amount]) => total + Math.round(amount * 100),0) > Math.round(fees * 100)) {
    return {type:'fees',label:act ? 'Акт' : 'УПД',contract,values:{fees},statistics:salesStatistics};
  }
  return {type:'fees',label:act ? 'Акт' : 'УПД',contract,values,statistics:salesStatistics};
}

export async function extractYmPdfs(file) {
  if (!/\.zip$/i.test(file.name)) return [file];
  const {unzipSync} = await import('./vendor/fflate-0.8.2.mjs');
  let bytes = 0, count = 0;
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {filter:entry => {
    if (!/\.pdf$/i.test(entry.name)) return false;
    bytes += entry.originalSize;
    if (++count > 24 || bytes > 64 * 1024 * 1024) throw new Error('Архив слишком большой. Выберите нужные PDF отдельно.');
    return true;
  }});
  if (!count) throw new Error('В архиве нет PDF закрывающих документов.');
  return Object.entries(entries).map(([name,content]) => new File([content],name.split(/[\\/]/).at(-1),{type:'application/pdf'}));
}

export async function readYmDocument(file, selection) {
  const {getDocument,GlobalWorkerOptions} = await import('./vendor/pdfjs-6.5.438/pdf.min.mjs');
  GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs-6.5.438/pdf.worker.min.mjs',import.meta.url).href;
  const task = getDocument({data:await file.arrayBuffer(), disableFontFace:true, useWasm:false, enableXfa:false, isEvalSupported:false});
  try {
    const pdf = await task.promise;
    const lines = [];
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const {items} = await page.getTextContent();
      const fragments = items.filter(item => item.str?.trim()).map(item => ({
        text:item.str.trim(), x:item.transform[4], y:item.transform[5], width:item.width
      })).sort((a,b) => b.y - a.y || a.x - b.x);
      let row = [];
      const appendRow = () => {
        row.sort((a,b) => a.x - b.x);
        let right = 0, line = '';
        for (const piece of row) {
          line += (line ? (piece.x - right > 8 ? '  ' : ' ') : '') + piece.text;
          right = piece.x + piece.width;
        }
        if (line) lines.push(line);
        row = [];
      };
      for (const piece of fragments) {
        if (row.length && row[0].y - piece.y > 2.2) appendRow();
        row.push(piece);
      }
      appendRow();
      page.cleanup();
    }
    return parseYmDocument(lines,selection);
  } finally {
    await task.destroy();
  }
}
