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
})();
