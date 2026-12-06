import {matchesSeller,monthPattern,periodFromWords,tidy,totalFromRow} from './ym-document-pdf.mjs?v=20261206-archives';
import {readMarketplaceDocumentLines} from './marketplace-import-files.mjs?v=20261206-archives';

const heading = value => tidy(value).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const rubles = /₽|\bRUB\b|руб(?:\.|л|(?=\s|$))/iu;
const formatDate = value => `${value[2]}-${value[1].padStart(2,'0')}`;

function documentPeriods(text) {
  const wordMonth = new RegExp(`(?:за(?: отчетный)?(?: период)?|отчетный период)\\s*[:—–-]?\\s*${monthPattern} (20\\d{2})(?!\\d)`,'gu');
  const dateRange = /(?:с |период\s*[:—–-]?\s*)(\d{1,2}\.\d{1,2}\.20\d{2})\s*(?:по|[-–—])\s*(\d{1,2}\.\d{1,2}\.20\d{2})/gu;
  const periods = new Set([...text.matchAll(wordMonth)].map(periodFromWords));
  for (const [,start,end] of text.matchAll(dateRange)) {
    const startDate = start.split('.'), endDate = end.split('.');
    const startPeriod = formatDate(startDate), endPeriod = formatDate(endDate);
    const [year,month] = endPeriod.split('-').map(Number);
    if (startPeriod !== endPeriod || Number(startDate[0]) !== 1 || Number(endDate[0]) !== new Date(Date.UTC(year,month,0)).getUTCDate()) {
      periods.add('неполный месяц');
    } else periods.add(endPeriod);
  }
  return periods;
}

export function parseWbSummary(sheets) {
  const expected = ['отчета','тип отчета','дата начала','дата конца','итого к оплате','валюта'];
  for (const sheet of sheets) {
    const index = sheet.rows.slice(0,80).findIndex(row => expected.every(name => row.map(heading).includes(name)));
    if (index < 0) continue;
    const names = sheet.rows[index].map(heading);
    const id = names.indexOf('отчета'), payout = names.indexOf('итого к оплате'), currency = names.indexOf('валюта');
    return sheet.rows.slice(index+1).flatMap(row => {
      const amount = (row[payout] || '').replace(/[\s₽]/gu,'').replace(',','.');
      if (!/^\d{5,}$/.test(row[id] || '') || !/^-?\d+(?:\.\d{1,2})?$/.test(amount) || !rubles.test(row[currency] || '')) return [];
      return [{kind:'wbWeek',id:row[id],value:Number(amount),label:`WB · отчёт №${row[id]}`}];
    });
  }
  return null;
}

export function parseMarketplaceReference(lines,{market,period,org}) {
  const normalized = lines.map(tidy).filter(Boolean);
  const text = normalized.join(' ');
  if (market === 'WB') {
    if (!/wildberries|вайлдберриз|ооо[ «"]+рвб/u.test(text) || !/отчет (?:\p{L}+ ){0,2}(?:о |об )?реализац/u.test(text)) return null;
    const ids = new Set([...text.matchAll(/(?:отчет[^№]{0,65}|номер отчета\s*)№\s*(\d{5,})/gu)].map(match=>match[1]));
    const value = totalFromRow(normalized,/^итого к (?:оплате|перечислению)(?: продавцу)?(?=\s*(?:[:\d+−-]|$))/u);
    if (value == null || !rubles.test(text)) throw new Error('Не найдена однозначная сумма WB «Итого к оплате» в рублях. Введите её в черновике.');
    if (ids.size === 1) {
      const [id] = ids;
      return [{kind:'wbWeek',id,value,label:`WB · отчёт №${id}`}];
    }
    if (ids.size > 1) throw new Error('В документе несколько номеров отчётов WB. Добавьте печатные формы отдельно или сводный Excel WB.');
    if (!matchesSeller(text,org) || !documentPeriods(text).has(period) || documentPeriods(text).size !== 1) {
      throw new Error('Не удалось подтвердить номер отчёта WB, аккаунт или полный месяц. Введите итог по тем же отчётам вручную.');
    }
    return [{kind:'payout',value,label:'WB · к оплате за месяц'}];
  }
  if (market !== 'OZON' || !/\bozon\b|озон|интернет решения/u.test(text)) return null;
  const reconciliation = /отчет о взаиморасчетах|финансовый отчет/u.test(text);
  const sales = /отчет о реализации товар/u.test(text);
  const services = /акт выполненных работ|акт об оказани[иы] услуг|отчет о перевыставлении услуг/u.test(text);
  if (!(reconciliation || sales || services)) return null;
  const periods = documentPeriods(text);
  if (periods.size !== 1 || !periods.has(period) || !matchesSeller(text,org)) {
    throw new Error('Не подтверждён полный месяц или аккаунт Ozon. Возьмите документ за этот период либо проверьте суммы вручную.');
  }
  if (!rubles.test(text)) throw new Error('В документе Ozon не подтверждены суммы в рублях. Проверьте валюту и введите итог вручную.');
  const value = reconciliation ? totalFromRow(normalized,/^(?:итого|всего) к (?:выплате|перечислению)(?=[:\s]|$)/u) :
    sales ? totalFromRow(normalized,/^(?:всего|итого) к начислению(?=[:\s]|$)/u) :
    totalFromRow(normalized,/^(?:всего к оплате|итого по акту)(?=[:\s]|$)/u);
  if (value == null) throw new Error('Не найден однозначный итог Ozon. Откройте документ и введите нужную сумму вручную.');
  if (reconciliation) return [{kind:'payout',value,label:'Ozon · к выплате за месяц'}];
  return [{kind:'info',value,label:sales ? 'Ozon · начислено за товары по отчёту реализации' : 'Ozon · услуги по этому документу'}];
}

export async function readMarketplaceReference(file,selection) {
  return parseMarketplaceReference(await readMarketplaceDocumentLines(file),selection);
}
