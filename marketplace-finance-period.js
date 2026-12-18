(() => {
  const monthNames = [
    ['янв','январь','января'], ['фев','февраль','февраля'], ['мар','март','марта'],
    ['апр','апрель','апреля'], ['май','мая'], ['июн','июнь','июня'],
    ['июл','июль','июля'], ['авг','август','августа'], ['сен','сент','сентябрь','сентября'],
    ['окт','октябрь','октября'], ['ноя','ноябрь','ноября'], ['дек','декабрь','декабря']
  ];
  const months = new Map(monthNames.flatMap((names,index)=>names.map(name=>[name,index+1])));
  const text = value=>typeof value==='string' || typeof value==='number' ? String(value).trim() : '';
  const writtenTime = '(?:[T ](?:[01]?\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d(?:\\.\\d+)?)?(?: ?(?:Z|[+-](?:[01]\\d|2[0-3]):?[0-5]\\d))?)?';
  const iso = new RegExp('^(\\d{4})([-./])(\\d{1,2})(?:\\2(\\d{1,2})'+writtenTime+')?$','i');
  const localDate = new RegExp('^(\\d{1,2})([.-])(\\d{1,2})\\2(\\d{4})'+writtenTime+'$','i');

  function monthLength(year,month) {
    if (month===2) return year%4===0 && (year%100!==0 || year%400===0) ? 29 : 28;
    return [4,6,9,11].includes(month) ? 30 : 31;
  }

  function calendarMonth(year,value,day) {
    if (!/^\d{4}$/.test(year) || Number(year)<1) return '';
    const number = /^\d{1,2}$/.test(value) ? Number(value) : months.get(value.toLowerCase().replace(/\.$/,''));
    if (!(number>=1 && number<=12)) return '';
    if (day!==undefined && (Number(day)<1 || Number(day)>monthLength(Number(year),number))) return '';
    return year+'-'+String(number).padStart(2,'0');
  }

  function writtenMonth(value) {
    const written = text(value);
    const yearFirst = iso.exec(written);
    if (yearFirst) return calendarMonth(yearFirst[1],yearFirst[3],yearFirst[4]);
    const date = localDate.exec(written);
    if (date) return calendarMonth(date[4],date[3],date[1]);
    const monthFirst = /^(\d{1,2})[.\/-](\d{4})$/.exec(written) || /^([а-я]+\.?)\s+(\d{4})(?:\s*г\.?)?$/iu.exec(written);
    if (monthFirst) return calendarMonth(monthFirst[2],monthFirst[1]);
    const named = /^(\d{4})\s+([а-я]+\.?)$/iu.exec(written);
    return named ? calendarMonth(named[1],named[2]) : '';
  }

  globalThis.marketplaceFinanceReportPeriod = row=>writtenMonth(row?.per) || writtenMonth(row?.period) ||
    calendarMonth(text(row?.yr ?? row?.year),text(row?.mo ?? row?.month));

  function localDay(value) {
    const written = text(value);
    const yearFirst = iso.exec(written);
    const dayFirst = yearFirst ? null : localDate.exec(written);
    if (!dayFirst && !yearFirst?.[4]) return '';
    const [year,month,day] = yearFirst ? [yearFirst[1],yearFirst[3],yearFirst[4]] : [dayFirst[4],dayFirst[3],dayFirst[1]];
    const period = calendarMonth(year,month,day);
    return period ? period+'-'+day.padStart(2,'0') : '';
  }

  function localRange(value) {
    const from = localDay(value?.from), through = localDay(value?.through);
    return from && through && from<=through ? {from,through} : null;
  }

  const token = value=>text(value).normalize('NFKC').toUpperCase().replace(/[\s._/-]+/g,'');
  const marketplaces = new Map([
    ['ALL','ALL'],['WB','WB'],['ВБ','WB'],['WILDBERRIES','WB'],['ВАЙЛДБЕРРИЗ','WB'],
    ['OZON','OZON'],['ОЗОН','OZON'],
    ['YM','YM'],['ЯМ','YM'],['ЯНДЕКСМАРКЕТ','YM'],['YANDEXMARKET','YM']
  ]);
  const schemes = new Map([
    ['ALL','ALL'],['FBO','FBO'],['ФБО','FBO'],['FBOFBY','FBO'],['ФБОФБЯ','FBO'],
    ['FBS','FBS'],['ФБС','FBS'],['FBY','FBY'],['ФБЯ','FBY']
  ]);
  const officialNameKey = value=>text(value).normalize('NFKC').toLocaleLowerCase('ru')
    .replace(/[«»„“”"‹›]/g,'').replace(/\s+/g,' ').trim();
  const legalKey = value=>officialNameKey(value).replace(/ё/g,'е');
  const addAlias = (index,key,owner)=>{
    if (!key) return;
    if (!index.has(key)) index.set(key,new Set());
    index.get(key).add(owner);
  };

  function legalEntities(rows) {
    const names = new Set(), ids = new Map(), aliases = new Map();
    for (const row of rows) {
      const name = text(row?.name);
      if (!name) continue;
      names.add(name);
      addAlias(ids,text(row.id),name);
      addAlias(aliases,legalKey(name),name);
      addAlias(aliases,legalKey(row.dirLabel),name);
    }
    return value=>{
      const name = text(value);
      if (names.has(name)) return name;
      const candidates = ids.get(name) ?? aliases.get(legalKey(name));
      return candidates?.size===1 ? candidates.values().next().value : name;
    };
  }

  function aggregateLegalEntities(rows) {
    const names = new Map(), ids = new Map(), aliases = new Map(), foldedAliases = new Map();
    for (const row of rows) {
      const owner = officialNameKey(row?.name);
      if (!owner) continue;
      if (!names.has(owner)) names.set(owner,text(row.name));
      addAlias(ids,text(row.id),owner);
      const otherNames = Array.isArray(row.aliases) ? row.aliases : [];
      for (const alias of [row.name,row.dirLabel,...otherNames]) {
        addAlias(aliases,officialNameKey(alias),owner);
        addAlias(foldedAliases,legalKey(alias),owner);
      }
    }
    const unambiguous = (candidates,value)=>candidates?.size===1 ? names.get(candidates.values().next().value) : value;
    return value=>{
      const name = text(value), key = officialNameKey(name);
      if (ids.has(name)) return unambiguous(ids.get(name),name);
      return names.get(key) ?? unambiguous(aliases.get(key) ?? foldedAliases.get(legalKey(name)),name);
    };
  }

  const scheme = value=>schemes.get(token(value)) ?? text(value);

  globalThis.marketplaceFinanceScope = Object.freeze({
    month:value=>token(value)==='ALL' ? 'ALL' : calendarMonth('2026',text(value)).slice(5) || text(value),
    marketplace:value=>marketplaces.get(token(value)) ?? text(value),
    scheme,
    fulfillment:value=>{
      const selected = scheme(value);
      return selected==='FBY' ? 'FBO' : selected;
    },
    localDay,
    range:localRange,
    priorityRegistry:report=>report.source!=='marketplace-api' ||
      Boolean(report.apiEdited || report.ymPdfProof || report.ymShops?.length ||
        report.ymDocuments || report.marketDocumentAmounts),
    legalEntities,
    aggregateLegalEntities
  });
})();
