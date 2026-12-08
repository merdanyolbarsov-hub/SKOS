let library;

export async function getExcelLibrary() {
  if (!library) {
    library = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('./vendor/sheetjs-0.20.3/xlsx.full.min.js?v=xml-string-decoding', import.meta.url).href;
      script.onload = () => window.XLSX?.read ? resolve(window.XLSX) : reject();
      script.onerror = () => reject();
      document.head.append(script);
    }).catch(() => {
      library = null;
      throw new Error('Не удалось загрузить обработчик Excel. Обновите страницу и попробуйте ещё раз.');
    });
  }
  return library;
}

export async function readMarketplaceWorkbook(buffer, name) {
  const {read, SSF} = await getExcelLibrary();
  const bytes = new Uint8Array(buffer);
  const validType = /\.xlsx$/i.test(name)
    ? bytes[0] === 0x50 && bytes[1] === 0x4b
    : bytes[0] === 0xd0 && bytes[1] === 0xcf;
  let workbook;
  try {
    if (validType) workbook = read(bytes, {type:'array', dense:true, cellNF:true});
  } catch {
    // The next check handles damaged, encrypted and mislabeled files the same way.
  }
  if (!workbook?.SheetNames.length) {
    throw new Error('Не удалось открыть Excel. Скачайте файл заново. Если площадка выдала ZIP, извлеките из него Excel.');
  }

  const date1904 = workbook.Workbook?.WBProps?.date1904;
  const asText = cell => {
    if (cell?.t === 'n') {
      if (typeof cell.z === 'string' && SSF.is_date(cell.z)) {
        return SSF.format(cell.v % 1 ? 'yyyy-mm-dd hh:mm:ss' : 'yyyy-mm-dd', cell.v, {date1904});
      }
      if (/^0\d+$/.test(cell.w || '')) return cell.w;
    }
    if (cell?.t === 'e') return cell.w || '#ОШИБКА';
    return String(cell?.v ?? '').trim();
  };
  return workbook.SheetNames.flatMap((name, index) => {
    const data = workbook.Sheets[name]?.['!data'];
    if (!data?.length || workbook.Workbook?.Sheets?.[index]?.Hidden) return [];
    return [{name, rows:data.map(row => row?.map(asText) || []).filter(row => row.some(Boolean))}];
  });
}
