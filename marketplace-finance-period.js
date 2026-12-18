(() => {
  const monthNames = [
    ['янв','январь','января'], ['фев','февраль','февраля'], ['мар','март','марта'],
    ['апр','апрель','апреля'], ['май','мая'], ['июн','июнь','июня'],
    ['июл','июль','июля'], ['авг','август','августа'], ['сен','сент','сентябрь','сентября'],
    ['окт','октябрь','октября'], ['ноя','ноябрь','ноября'], ['дек','декабрь','декабря']
  ];
  const months = new Map(monthNames.flatMap((names,index)=>names.map(name=>[name,index+1])));
  const text = value=>typeof value==='string' || typeof value==='number' ? String(value).trim() : '';
  const iso = /^(\d{4})([-./])(\d{1,2})(?:\2(\d{1,2})(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?)?$/i;
  const localDate = /^(\d{1,2})([.-])(\d{1,2})\2(\d{4})$/;

  function calendarMonth(year,value,day) {
    if (!/^\d{4}$/.test(year) || Number(year)<1) return '';
    const number = /^\d{1,2}$/.test(value) ? Number(value) : months.get(value.toLowerCase().replace(/\.$/,''));
    if (!(number>=1 && number<=12)) return '';
    if (day!==undefined && (Number(day)<1 || Number(day)>new Date(Date.UTC(Number(year),number,0)).getUTCDate())) return '';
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

  const token = value=>text(value).normalize('NFKC').toUpperCase().replace(/[\s._/-]+/g,'');
  const marketplaces = new Map([
    ['ALL','ALL'],['WB','WB'],['ВБ','WB'],['WILDBERRIES','WB'],['ВАЙЛДБЕРРИЗ','WB'],
    ['OZON','OZON'],['ОЗОН','OZON'],
    ['YM','YM'],['ЯМ','YM'],['ЯНДЕКСМАРКЕТ','YM'],['YANDEXMARKET','YM']
  ]);
  const schemes = new Map([
    ['ALL','ALL'],['FBO','FBO'],['ФБО','FBO'],['FBOFBY','FBO'],
    ['FBS','FBS'],['ФБС','FBS'],['FBY','FBY'],['ФБЯ','FBY']
  ]);
  const legalKey = value=>text(value).normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g,'е')
    .replace(/[«»„“”"]/g,'').replace(/\s+/g,' ').trim();

  function legalEntities(rows) {
    const names = new Set(), ids = new Map(), aliases = new Map();
    const add = (index,key,name)=>{
      if (!key) return;
      if (!index.has(key)) index.set(key,new Set());
      index.get(key).add(name);
    };
    for (const row of rows) {
      const name = text(row?.name);
      if (!name) continue;
      names.add(name);
      add(ids,text(row.id),name);
      add(aliases,legalKey(name),name);
      add(aliases,legalKey(row.dirLabel),name);
    }
    return value=>{
      const name = text(value);
      if (names.has(name)) return name;
      const candidates = ids.get(name) ?? aliases.get(legalKey(name));
      return candidates?.size===1 ? candidates.values().next().value : name;
    };
  }

  globalThis.marketplaceFinanceScope = Object.freeze({
    month:value=>token(value)==='ALL' ? 'ALL' : calendarMonth('2026',text(value)).slice(5) || text(value),
    marketplace:value=>marketplaces.get(token(value)) ?? text(value),
    scheme:value=>schemes.get(token(value)) ?? text(value),
    priorityRegistry:report=>report.source!=='marketplace-api' ||
      Boolean(report.apiEdited || report.ymPdfProof || report.ymShops?.length ||
        report.ymDocuments || report.marketDocumentAmounts),
    legalEntities
  });
})();
