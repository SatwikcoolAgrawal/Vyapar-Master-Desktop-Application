// @vitest-environment node
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { expect, test } from 'vitest';
import { NO_RESULT, readXlsx, writeXlsx } from '../electron/xlsx';

const sheet = {
  name: 'Sales: April/May',
  heading: ['Sales register', 'Shree Balaji Traders'],
  columns: [{ title: 'Date', type: 'date' }, { title: 'Party', width: 30 }, { title: 'Quantity', type: 'number' }, { title: 'Total', type: 'money' }],
  rows: [
    ['2026-04-01', 'Verma & Sons <Delhi>', 2.5, 1234.5],
    ['2026-12-29', '=HYPERLINK("http://x")', null, 0],
    { cells: ['', 'Total', '', 1234.5], bold: true },
  ],
};

test('a written workbook reads back the same', () => {
  const { sheets, toDate } = readXlsx(writeXlsx([sheet, { ...sheet, name: 'हिसाब' }]));
  expect(sheets.map(({ name }) => name)).toEqual(['Sales  April May', 'हिसाब']);
  const rows = sheets[0].rows;
  expect(rows.map(({ number }) => number)).toEqual([1, 2, 4, 5, 6, 7]);
  expect(rows[2].cells).toEqual(['Date', 'Party', 'Quantity', 'Total']);
  expect(rows[3].cells.slice(1)).toEqual(['Verma & Sons <Delhi>', 2.5, 1234.5]);
  expect([rows[3], rows[4]].map(({ cells }) => toDate(cells[0]))).toEqual(['2026-04-01', '2026-12-29']);
  expect(rows[4].cells).toEqual([expect.any(Number), '=HYPERLINK("http://x")', '', 0]);
});

test('text never becomes a formula, and signs that Excel refuses are left out', () => {
  const xml = strFromU8(unzipSync(writeXlsx([{ ...sheet, rows: [['', 'a\u0000b\uD800c', 1, 1]] }]))['xl/worksheets/sheet1.xml']);
  expect(xml).not.toContain('<f>');
  expect(xml).toContain('abc');
});

const workbook = (sheetXml, { strings = '', properties = '' } = {}) =>
  zipSync({
    'xl/workbook.xml': strToU8(`<x:workbook>${properties}<x:sheets><x:sheet name="A &amp; B" r:id="rId7"/></x:sheets></x:workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Target="/xl/worksheets/s.xml" Id="rId7"/></Relationships>'),
    'xl/worksheets/s.xml': strToU8(sheetXml),
    'xl/sharedStrings.xml': strToU8(strings),
  });

test('files from other programs are read', () => {
  const strings = '<sst><si><t>Ram</t></si><si><r><t>Two </t></r><r><rPr/><t>parts</t></r><rPh><t>x</t></rPh></si></sst>';
  const { sheets, toDate } = readXlsx(workbook('<worksheet><sheetData><row r="3"><c r="B3" t="s"><v>1</v></c><c t="s" r="A3"><v>0</v></c><c r="D3"><f>1+1</f><v>2</v></c><c r="E3" t="e"><v>#DIV/0!</v></c></row><row><c><v>1</v></c></row></sheetData></worksheet>', { strings, properties: '<workbookPr date1904="1"/>' }));
  expect(sheets).toEqual([{ name: 'A & B', rows: [{ number: 3, cells: ['Ram', 'Two parts', '', 2, '#DIV/0!'] }, { number: 4, cells: [1] }] }]);
  expect(toDate(0)).toBe('1904-01-01');
});

test('a damaged, huge or hostile file is refused or stays harmless', () => {
  expect(() => readXlsx(Buffer.from('not a zip'))).toThrow('not a working Excel file');
  expect(() => readXlsx(zipSync({ 'a.txt': strToU8('x') }))).toThrow('not a working Excel file');
  expect(() => readXlsx(new Uint8Array(11 * 1024 * 1024))).toThrow('too large');
  expect(() => readXlsx(workbook('0'.repeat(61 * 1024 * 1024)))).toThrow('too large');
  const { sheets } = readXlsx(workbook('<!DOCTYPE a [<!ENTITY e "boom">]><sheetData><row><c r="XFD1"><v>1</v></c><c r="A1" t="str"><v>&e;</v></c></row></sheetData>'));
  expect(sheets[0].rows).toEqual([{ number: 1, cells: ['&e;'] }]);
  const started = performance.now();
  readXlsx(workbook('<c '.repeat(3e6)));
  expect(performance.now() - started).toBeLessThan(3000);
});

test('very long names in a crafted file do not freeze the reader, and a formula without a result is seen', () => {
  const long = 'a'.repeat(400000);
  const files = unzipSync(writeXlsx([{ name: 'Bills', columns: [{ title: 'A', width: 9 }], rows: [] }]));
  files['xl/worksheets/sheet1.xml'] = strToU8(`<worksheet><sheetData><row r="1" ${long}><c r="A1"><f>50*2</f></c></row></sheetData><${long} ${long}></worksheet>`);
  const started = Date.now();
  expect(readXlsx(Buffer.from(zipSync(files))).sheets[0].rows).toEqual([{ number: 1, cells: [NO_RESULT] }]);
  expect(Date.now() - started).toBeLessThan(2000);
  const read = (cell) => {
    files['xl/worksheets/sheet1.xml'] = strToU8(`<worksheet><sheetData><row r="1">${cell}</row></sheetData></worksheet>`);
    return readXlsx(Buffer.from(zipSync(files))).sheets[0].rows[0]?.cells;
  };
  expect(read('<c r="A1" t="str"><f>A2</f></c>')).toEqual([NO_RESULT]);
  expect(read('<c r="A1" t="str"><f>A2</f><v></v></c><c r="B1"><v>1</v></c>')).toEqual(['', 1]);
  expect(read('<c r="A1" t="inlineStr"><is><t><![CDATA[Verma & <Sons>]]></t></is></c>')).toEqual(['Verma & <Sons>']);
  const again = Date.now();
  expect(() => read('<![CDATA['.repeat(400000))).toThrow('not a working Excel file');
  expect(Date.now() - again).toBeLessThan(2000);
});
