import {unzipSync} from './vendor/fflate-0.8.2.mjs';

const archiveLimit = 128 * 1024 * 1024;
const documentLimit = 24 * 1024 * 1024;
export const isMarketplaceDocument = name => /\.(?:pdf|docx?)$/i.test(name);
const isReportFile = name => /\.(?:zip|xlsx?|csv)$/i.test(name) || isMarketplaceDocument(name);

function entryName(name) {
  const basename = name.split(/[\\/]/).at(-1);
  if (!/[\u0080-\u00ff]/u.test(basename) || /[^\u0000-\u00ff]/u.test(basename)) return basename;
  const bytes = Uint8Array.from(basename, letter => letter.charCodeAt(0));
  try {
    return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  } catch {
    const decoded = new TextDecoder('ibm866').decode(bytes);
    return /[а-яё]{3}/iu.test(decoded) && !/[\u2500-\u259f]/u.test(decoded) ? decoded : basename;
  }
}

export async function expandMarketplaceFiles(files) {
  const expanded = [], warnings = [];
  let totalBytes = 0, totalEntries = 0;
  const expand = async (file,depth) => {
    if (!/\.zip$/i.test(file.name)) {
      expanded.push(file);
      return;
    }
    try {
      if (depth > 1) throw new Error('Слишком много вложенных архивов. Добавьте внутренний ZIP отдельно.');
      if (file.size > archiveLimit) throw new Error('Архив больше 128 МБ. Разделите файлы на несколько архивов.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('Не удалось открыть ZIP. Скачайте архив заново.');
      const entries = Object.entries(unzipSync(bytes,{filter:entry => {
        if (!isReportFile(entry.name) || /(?:^|[\\/])(?:__MACOSX[\\/]|\._|~\$)/.test(entry.name)) return false;
        totalBytes += Math.max(entry.size,entry.originalSize);
        if (++totalEntries > 200 || totalBytes > archiveLimit) throw new Error('В архивах больше 200 файлов или 128 МБ после распаковки. Загрузите меньшую подборку.');
        return true;
      }}));
      if (!entries.length) throw new Error('В архиве нет отчётов Excel, CSV, PDF или Word.');
      for (const [name,content] of entries) {
        const extracted = new File([content],entryName(name));
        extracted.archiveName = file.name;
        await expand(extracted,depth + 1);
      }
    } catch (error) {
      const hint = /invalid zip|compression|unexpected|data|length/i.test(error.message)
        ? 'Не удалось открыть ZIP. Скачайте архив заново или добавьте файлы отдельно.' : error.message;
      warnings.push(`${file.name} — ${hint}`);
    }
  };
  for (const file of files) await expand(file,0);
  return {files:expanded,warnings};
}

async function readPdfLines(file) {
  const {getDocument,GlobalWorkerOptions} = await import('./vendor/pdfjs-6.5.438/pdf.min.mjs');
  GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs-6.5.438/pdf.worker.min.mjs',import.meta.url).href;
  const task = getDocument({data:await file.arrayBuffer(),disableFontFace:true,useWasm:false,enableXfa:false,isEvalSupported:false});
  try {
    const pdf = await task.promise;
    const lines = [];
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const {items} = await page.getTextContent();
      const fragments = items.filter(item => item.str?.trim()).map(item => ({
        text:item.str.trim(),x:item.transform[4],y:item.transform[5],width:item.width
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
    if (!lines.length) throw new Error('В PDF нет текстового слоя. Введите итог вручную или загрузите документ с текстом.');
    return lines;
  } finally {
    await task.destroy();
  }
}

async function readWordLines(file) {
  if (/\.doc$/i.test(file.name)) throw new Error('Для старого Word .doc сохраните копию в .docx или PDF либо введите итог вручную.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let totalBytes = 0;
  const entries = unzipSync(bytes,{filter:entry => {
    if (!/^word\/(?:document|header\d+|footer\d+)\.xml$/.test(entry.name)) return false;
    totalBytes += Math.max(entry.originalSize,entry.size);
    if (totalBytes > documentLimit) throw new Error('Текст Word слишком большой. Загрузите нужные страницы отдельно.');
    return true;
  }});
  if (!entries['word/document.xml']) throw new Error('В Word нет читаемого текста. Загрузите .docx или PDF.');
  const lines = [];
  function inTableRow(node) {
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      if (parent.localName === 'tr') return true;
    }
    return false;
  }
  for (const content of Object.values(entries)) {
    const xml = new DOMParser().parseFromString(new TextDecoder().decode(content),'application/xml');
    if (xml.querySelector('parsererror')) throw new Error('Не удалось прочитать Word. Скачайте документ заново.');
    const namespace = xml.documentElement.namespaceURI;
    const elements = (root,tag) => [...root.getElementsByTagNameNS(namespace,tag)];
    const paragraph = node => elements(node,'t').map(text => text.textContent).join('').trim();
    for (const node of elements(xml,'*')) {
      if (node.localName === 'tr') {
        const cells = [...node.children].filter(child => child.localName === 'tc');
        lines.push(cells.map(cell => elements(cell,'p').map(paragraph).filter(Boolean).join(' ')).join('  ').trim());
      } else if (node.localName === 'p' && !inTableRow(node)) {
        lines.push(paragraph(node));
      }
    }
  }
  const text = lines.filter(Boolean);
  if (!text.length) throw new Error('В Word нет читаемого текста. Введите итог вручную или добавьте документ с текстом.');
  return text;
}

export async function readMarketplaceDocumentLines(file) {
  if (file.size > documentLimit) throw new Error('Документ больше 24 МБ. Загрузите нужные страницы отдельно.');
  return /\.pdf$/i.test(file.name) ? readPdfLines(file) : readWordLines(file);
}
