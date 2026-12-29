const { strFromU8, strToU8, unzipSync, zipSync } = require('fflate');

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_XML_BYTES = 60 * 1024 * 1024;
const MAX_COLUMNS = 100;
const DAY_MS = 86400000;
const NOT_EXCEL = 'This is not a working Excel file. Save it as .xlsx and try again.';

const escapeXml = (text) =>
  String(text)
    // XML has no way to write these characters, and Excel refuses a file that contains them.
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const columnName = (index) => (index < 26 ? '' : columnName(Math.floor(index / 26) - 1)) + String.fromCharCode(65 + (index % 26));
const serialOf = (isoDate) => Date.parse(`${isoDate}T00:00:00Z`) / DAY_MS + 25569;

// The order is the order of cellXfs in STYLES.
const STYLE = { text: 0, number: 1, money: 2, date: 3 };
const BOLD = 4;
const HEADER = 8;
const TITLE = 9;

const FORMATS = [0, 0, 4, 164];
const cellFormat = (font, format, extra = '') => `<xf numFmtId="${format}" fontId="${font}" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"${extra}/>`;
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\-mmm\\-yyyy"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="10">${[0, 1].flatMap((font) => FORMATS.map((format) => cellFormat(font, format))).join('')}${cellFormat(1, 0)}${cellFormat(2, 0)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function cellXml(value, reference, type, bold) {
  if (value === null || value === undefined || value === '') return '';
  const isNumber = type !== 'text' && (type === 'date' || typeof value === 'number');
  const style = (isNumber ? STYLE[type] : STYLE.text) + (bold ? BOLD : 0);
  if (isNumber) return `<c r="${reference}" s="${style}"><v>${type === 'date' ? serialOf(value) : value}</v></c>`;
  return textXml(value, reference, style);
}

// Written as text, so Excel never runs a name such as "=HYPERLINK(...)" as a formula.
const textXml = (value, reference, style) => `<c r="${reference}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;

function sheetXml({ heading = [], columns, rows }) {
  const lines = [
    ...heading.map((text, index) => (number) => textXml(text, `A${number}`, index ? STYLE.text : TITLE)),
    ...(heading.length ? [() => ''] : []),
    (number) => columns.map(({ title }, index) => textXml(title, `${columnName(index)}${number}`, HEADER)).join(''),
    ...rows.map((row) => (number) => {
      const { cells, bold } = Array.isArray(row) ? { cells: row } : row;
      return cells.map((value, index) => cellXml(value, `${columnName(index)}${number}`, columns[index].type ?? 'text', bold)).join('');
    }),
  ];
  const headerRow = lines.length - rows.length;
  const widths = columns.map(({ width = 14 }, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths}</cols><sheetData>${lines.map((line, index) => `<row r="${index + 1}">${line(index + 1)}</row>`).join('')}</sheetData></worksheet>`;
}

// Excel allows 31 characters in a sheet name, without these signs.
const sheetName = (name) => escapeXml(name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));

// sheets: [{ name, heading: ['Title', 'More lines'], columns: [{ title, width, type: 'text' | 'number' | 'money' | 'date' }], rows: [[...] or { cells, bold }] }]
// Money is in rupees and dates are ISO dates.
function writeXlsx(sheets) {
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map(({ name }, index) => `<sheet name="${sheetName(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': STYLES,
    ...Object.fromEntries(sheets.map((sheet, index) => [`xl/worksheets/sheet${index + 1}.xml`, sheetXml(sheet)])),
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(xml)]))));
}

const CDATA = '<![CDATA[';
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (text) =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w{2,4}));/gi, (all, hex, decimal, name) => {
    if (name) return ENTITIES[name] ?? all;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

const attributesOf = (text) => Object.fromEntries([...text.matchAll(/(?<![\w:])([\w:]{1,60})\s{0,9}=\s{0,9}(?:"([^"]*)"|'([^']*)')/g)].map(([, name, double, single]) => [name.split(':').at(-1), unescapeXml(double ?? single)]));

// Turned into ordinary text first. A search by pattern would start again at every one that is not closed.
function withoutCdata(xml) {
  const parts = [];
  let from = 0;
  for (let at = xml.indexOf(CDATA); at >= 0; at = xml.indexOf(CDATA, from)) {
    const end = xml.indexOf(']]>', at);
    if (end < 0) throw new Error(NOT_EXCEL);
    parts.push(xml.slice(from, at), escapeXml(xml.slice(at + CDATA.length, end)));
    from = end + 3;
  }
  return parts.length ? parts.join('') + xml.slice(from) : xml;
}

// One pass over the tags, so a crafted file cannot make it slow. Entities that a file defines itself are never expanded.
function readXml(xml, { open = () => {}, text = () => {}, close = () => {} }) {
  for (const [, slash, name, attributes, empty, content] of withoutCdata(xml).matchAll(/<(\/?)(?:[\w-]{1,60}:)?([\w-]{1,60})(?![\w-])([^<>]*?)(\/?)>|([^<]+)/g)) {
    if (content !== undefined) text(unescapeXml(content));
    else if (slash) close(name);
    else {
      open(name, attributes);
      if (empty) close(name);
    }
  }
}

function readStrings(xml) {
  const strings = [];
  let inside = false;
  let phonetic = false;
  readXml(xml, {
    open: (name) => {
      if (name === 'si') strings.push('');
      if (name === 'rPh') phonetic = true;
      inside = name === 't';
    },
    text: (value) => {
      if (inside && !phonetic && strings.length) strings[strings.length - 1] += value;
    },
    close: (name) => {
      inside = false;
      if (name === 'rPh') phonetic = false;
    },
  });
  return strings;
}

const columnIndex = (reference) => [...(reference.match(/^[A-Z]{1,3}/)?.[0] ?? '')].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;

function readCell(type, value, strings) {
  if (type === 's') return strings[Number(value)] ?? '';
  if (type === 'b') return value === '1';
  // A formula that failed, such as #DIV/0!, is passed on as text so the owner sees it.
  if (type === 'str' || type === 'inlineStr' || type === 'e' || type === 'd') return value;
  return value === '' ? '' : Number(value);
}

// Excel stores the result of a formula. Files made by other programs may not, and an empty cell would hide that.
const NO_RESULT = '#NO RESULT';

function readRows(xml, strings) {
  const rows = [];
  let row = null;
  let cell = null;
  let inside = false;
  readXml(xml, {
    open: (name, attributes) => {
      if (name === 'row') {
        row = { number: Number(attributesOf(attributes).r) || (rows.at(-1)?.number ?? 0) + 1, cells: [] };
        rows.push(row);
      } else if (name === 'c' && row) {
        const { r = '', t } = attributesOf(attributes);
        cell = { index: r ? columnIndex(r) : row.cells.length, type: t, value: '' };
      } else if (name === 'f' && cell) cell.formula = true;
      inside = name === 'v' || name === 't';
      if (inside && cell) cell.hasValue = true;
    },
    text: (value) => {
      if (inside && cell) cell.value += value;
    },
    close: (name) => {
      inside = false;
      if (name !== 'c' || !cell) return;
      if (cell.index >= 0 && cell.index < MAX_COLUMNS) row.cells[cell.index] = cell.formula && (!cell.hasValue || (cell.value === '' && cell.type !== 'str')) ? NO_RESULT : readCell(cell.type, cell.value, strings);
      cell = null;
    },
  });
  return rows.map(({ number, cells }) => ({ number, cells: Array.from(cells, (value) => value ?? '') })).filter(({ cells }) => cells.some((value) => value !== ''));
}

function unpack(data) {
  let total = 0;
  const files = unzipSync(data, {
    filter: ({ name, originalSize }) => {
      if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(name)) return false;
      total += originalSize;
      if (total > MAX_XML_BYTES) throw new Error('This Excel file is too large. Split it into smaller files.');
      return true;
    },
  });
  return Object.fromEntries(Object.entries(files).map(([name, content]) => [name, strFromU8(content)]));
}

// Gives { sheets: [{ name, rows: [{ number, cells }] }], toDate }. Excel stores a date as a number of days, which toDate turns into an ISO date.
function readXlsx(data) {
  if (data.length > MAX_FILE_BYTES) throw new Error('This Excel file is too large. Split it into smaller files.');
  let files;
  try {
    files = unpack(data);
  } catch (error) {
    if (/too large/.test(error.message)) throw error;
    throw new Error(NOT_EXCEL, { cause: error });
  }
  if (!files['xl/workbook.xml'] || !files['xl/_rels/workbook.xml.rels']) throw new Error(NOT_EXCEL);
  const targets = {};
  readXml(files['xl/_rels/workbook.xml.rels'], {
    open: (name, attributes) => {
      if (name !== 'Relationship') return;
      const { Id, Target = '' } = attributesOf(attributes);
      targets[Id] = Target.startsWith('/') ? Target.slice(1) : `xl/${Target}`;
    },
  });
  const strings = readStrings(files['xl/sharedStrings.xml'] ?? '');
  const sheets = [];
  let firstDay = 25569;
  readXml(files['xl/workbook.xml'], {
    open: (name, attributes) => {
      const values = attributesOf(attributes);
      // Workbooks from old Macs count the days from 1904.
      if (name === 'workbookPr' && ['1', 'true'].includes(values.date1904)) firstDay = 24107;
      const xml = name === 'sheet' && files[targets[values.id]];
      if (xml) sheets.push({ name: values.name ?? '', rows: readRows(xml, strings) });
    },
  });
  const toDate = (serial) => {
    const time = (Math.floor(serial) - firstDay) * DAY_MS;
    return Math.abs(time) < 8.64e15 ? new Date(time).toISOString().slice(0, 10) : '';
  };
  return { sheets, toDate };
}

module.exports = { NO_RESULT, readXlsx, writeXlsx, escapeXml };
