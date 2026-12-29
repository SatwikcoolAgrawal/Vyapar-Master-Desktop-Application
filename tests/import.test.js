// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { commitImport, exportWorkbook, previewImport, readBook, templateWorkbook } from '../electron/excel';
import { tallyXml } from '../electron/tally';
import { readXlsx, writeXlsx } from '../electron/xlsx';
import { openLedger } from '../models';
import { GST_RATES_BP } from '../models/bill.mjs';

let directory;
let count = 0;
beforeAll(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'vanikkosh-import-'));
});
afterAll(() => rmSync(directory, { recursive: true }));

const BUSINESS = { businessName: 'Shop', businessState: '08', businessGstin: '08AAACR5055K1Z7', gstScheme: 'regular' };
function newLedger(settings = BUSINESS) {
  const ledger = openLedger(path.join(directory, `${count++}.sqlite3`));
  ledger.saveSettings(settings);
  return ledger;
}

// A repeatable stream of numbers, so a failure can be run again.
let seed = 7;
const random = (below) => Math.floor((seed = (seed * 48271) % 2147483647) / 2147483647 * below);
const pick = (list) => list[random(list.length)];

function fill(ledger, bills) {
  const parties = ['Ram', '=HYPERLINK("http://x")', 'Sales', 'Cash', 'शर्मा & <Sons>'].map((name, index) =>
    ledger.saveParty({ name, phone: '', address: index ? 'Road "1"' : '', gstin: '', state: pick(['', '08', '07', '04']) }),
  );
  const products = ['Cement', 'Sand', '-12'].map((name) => ledger.saveProduct({ name, unit: 'bag', unitPricePaise: 100, hsn: '', gstRateBp: 0 }));
  for (let index = 0; index < bills; index += 1) {
    const type = pick(['sale', 'purchase']);
    const orderDate = `2026-0${4 + random(5)}-1${random(10)}`;
    const items = Array.from({ length: 1 + random(3) }, () => ({ productId: pick(products).id, quantity: (1 + random(500)) / 8, unitPricePaise: random(100000), gstRateBp: pick(GST_RATES_BP) }));
    const bill = ledger.saveEntry({
      type, partyId: pick(parties).id, billNo: type === 'purchase' ? pick(['', 'A/1', 'B-2']) + (random(2) ? index : '') : '', supplyState: '', items,
      loadingChargePaise: pick([0, 0, 12345]), orderDate, dueDate: null, dispatchDate: null, deliveryLocation: '', contactName: '', contactPhone: '', notes: pick(['', '=1+1', '00123']),
    });
    if (bill.totalPaise > 1 && random(3)) ledger.addPayment({ entryId: bill.id, amountPaise: 1 + random(bill.totalPaise - 1), paidOn: orderDate, method: pick(['cash', 'upi', 'bank', 'cheque', 'other']), note: '' });
  }
}

const snapshot = (ledger) => {
  const bills = ledger.listEntries({ limit: 200 }).rows;
  return {
    parties: ledger.listParties().map(({ id, ...row }) => row),
    products: ledger.listProducts().map(({ name, unit }) => ({ name, unit })),
    bills: bills.map((bill) => [bill.type, bill.partyName, bill.orderDate, bill.totalPaise, bill.paidPaise, bill.items.length]).sort(),
    payments: ledger.listPayments().map((row) => [row.paidOn, row.amountPaise, row.method]).sort(),
  };
};
const bookOf = (data) => readBook(readXlsx(data));

test('our own export adds nothing to the same ledger, and rebuilds an empty one', () => {
  const ledger = newLedger();
  fill(ledger, 60);
  const { data } = exportWorkbook(ledger);
  const same = previewImport(ledger, bookOf(data));
  expect(same.problems).toEqual([]);
  expect(same.added).toEqual([]);

  const empty = newLedger();
  const shown = previewImport(empty, bookOf(data));
  expect(shown.problems).toEqual([]);
  expect(empty.listParties()).toEqual([]);
  commitImport(empty, bookOf(data), shown);
  expect(snapshot(empty)).toEqual(snapshot(ledger));
  expect(previewImport(empty, bookOf(data)).added).toEqual([]);
});

test('an import that fails half way leaves the ledger unchanged', () => {
  const source = newLedger();
  fill(source, 10);
  const book = bookOf(exportWorkbook(source).data);
  const ledger = newLedger();
  const shown = previewImport(ledger, book);
  const before = snapshot(ledger);
  let saves = 0;
  const failing = { ...ledger, saveEntry: (input) => { if (++saves === 5) throw new Error('disk full'); return ledger.saveEntry(input); } };
  expect(() => commitImport(failing, book, shown)).toThrow('Nothing was added');
  expect(snapshot(ledger)).toEqual(before);
  expect(ledger.getSettings()).toEqual(BUSINESS);
});

const columns = (...titles) => titles.map((title) => ({ title }));
const BILL_TITLES = ['Ref', 'Type', 'Bill No', 'Date', 'Party', 'Product', 'Quantity', 'Unit', 'Rate', 'GST %', 'Loading Charge', 'Total'];
const workbook = (rows, payments = []) =>
  writeXlsx([
    { name: 'Bills', columns: columns(...BILL_TITLES), rows },
    { name: 'Payments', columns: columns('Ref', 'Party', 'Paid On', 'Amount', 'Method'), rows: payments },
  ]);

test('typed cells are read, and bad ones are named by sheet, row and column', () => {
  const ledger = newLedger();
  const good = previewImport(ledger, bookOf(workbook([['1', 'SALE', '', '05/04/2026', 'Ram', 'Cement', '2.5', '', '₹1,200.50', '18%', 10, '']], [['1', '', '6-Apr-2026', 100, 'UPI']])));
  expect(good.problems).toEqual([]);
  expect(good.added.map(({ what }) => what)).toEqual(['Party Ram', 'Product Cement', expect.stringContaining('₹3553.27, gets number 26-27/1'), 'Payment of ₹100 on 06-04-2026, Ram']);

  const bad = previewImport(ledger, bookOf(workbook(
    [
      ['1', 'Sale', '', '31/02/2026', 'Ram', 'Cement', 1, '', 5, '', '', ''],
      ['2', 'Gift', '', '05/04/2026', 'Ram', 'Cement', 'two', '', 1.005, 17, '', ''],
      ['3', 'Sale', '', '05/04/2026', '#REF!', 'Cement', 1, '', 5, '', '', ''],
      ['4', 'Sale', '', '05/04/2026', 'Ram', 'Cement', 1, '', 5, 17, '', ''],
      ['5', 'Sale', '', '05/04/2026', 'Ram', 'Cement', 1, '', 5, '', '', 6],
      ['6', 'Sale', '', '05/04/2026', 'Ram', '', 1, '', 5, '', '', ''],
    ],
    [['9', '', '05/04/2026', 5, 'cash'], ['5', '', '05/04/2026', 0, 'cash']],
  )));
  const where = bad.problems.map(({ row, column }) => `${row} ${column}`);
  expect(where).toEqual(['2 Date', '3 Type', '3 Quantity', '3 Rate', '4 Party', '5 GST %', '6 ', '7 Product', '2 Ref']);
  expect(bad.problems.find(({ row }) => row === 6).message).toContain('add up to 5');
  expect(bad.added).toEqual([]);
});

test('a payment beyond the balance, a column we do not know and a bill number already used are problems', () => {
  const ledger = newLedger();
  const row = (billNo, party, rate) => ['1', 'Sale', billNo, '05/04/2026', party, 'Cement', 1, '', rate, '', '', ''];
  const first = bookOf(workbook([row('A1', 'Ram', 5)]));
  commitImport(ledger, first, previewImport(ledger, first));
  expect(previewImport(ledger, bookOf(workbook([row('A1', 'Shyam', 5)]))).problems[0].message).toContain('A1 is already in the ledger');
  expect(previewImport(ledger, bookOf(workbook([row('A1', 'Ram', 5)], [['1', '', '05/04/2026', 6, '']]))).problems[0].message).toContain('more than the balance');
  const unknown = writeXlsx([{ name: 'Parties', columns: columns('Name', 'Mobile'), rows: [['Ram', 1]] }, { name: 'Sheet1', columns: columns('x'), rows: [] }]);
  expect(bookOf(unknown).problems.map(({ sheet, column }) => `${sheet} ${column}`)).toEqual(['Parties Mobile', 'Sheet1 ']);
});

test('GST on a sale without a GSTIN is refused with what to do', () => {
  const ledger = newLedger({});
  const result = previewImport(ledger, bookOf(workbook([['1', 'Sale', '', '05/04/2026', 'Ram', 'Cement', 1, '', 5, 18, '', '']])));
  expect(result.problems[0].message).toContain('GSTIN');
  expect(result.added).toEqual([]);
});

test('the empty template adds nothing', () => {
  const result = previewImport(newLedger(), bookOf(templateWorkbook()));
  expect(result.problems).toEqual([]);
  expect(result.added).toEqual([]);
  expect(result.skipped).toHaveLength(4);
});

const ledgerAmounts = (voucher) => [...voucher.matchAll(/<ISDEEMEDPOSITIVE>(Yes|No)<\/ISDEEMEDPOSITIVE>(?:<ISPARTYLEDGER>Yes<\/ISPARTYLEDGER>)?<AMOUNT>(-?\d+)\.(\d\d)<\/AMOUNT>/g)].map(([, positive, rupees, paise]) => {
  const value = Number(`${rupees}${paise}`);
  expect(positive).toBe(value < 0 ? 'Yes' : 'No');
  return value;
});

test('every Tally voucher adds up to zero', () => {
  const ledger = newLedger();
  fill(ledger, 150);
  const bills = ledger.listEntries({ limit: 200 }).rows;
  const { data, count: vouchers } = tallyXml({ parties: ledger.listParties(), bills, payments: ledger.listPayments(), from: '2026-04-01', to: '2027-03-31' });
  expect([...data.subarray(0, 2)]).toEqual([0xff, 0xfe]);
  const xml = data.toString('utf16le');
  const found = xml.match(/<VOUCHER .*?<\/VOUCHER>/g);
  expect(found).toHaveLength(vouchers);
  expect(vouchers).toBe(bills.filter((bill) => bill.totalPaise).length + ledger.listPayments().length);
  for (const voucher of found) {
    const amounts = ledgerAmounts(voucher.replace(/<BILLALLOCATIONS\.LIST>.*?<\/BILLALLOCATIONS\.LIST>/g, ''));
    expect(amounts.length).toBeGreaterThan(1);
    expect(amounts.reduce((sum, value) => sum + value, 0)).toBe(0);
  }
  // Every payment refers to a bill-wise name that a bill of the same party created.
  const references = (type) => new Set([...xml.matchAll(new RegExp(`<NAME>([^<]*)</NAME><BILLTYPE>${type}</BILLTYPE>`, 'g'))].map(([, name]) => name));
  for (const name of references('Agst Ref')) expect(references('New Ref')).toContain(name);
  expect(xml).toContain('<LEDGER NAME="Sales (party)"');
  expect(xml).toContain('=HYPERLINK(&quot;http://x&quot;)');
  expect(xml).toContain('शर्मा &amp; &lt;Sons&gt;');
  expect(xml.match(/<LEDGER NAME="Sales"/g)).toHaveLength(1);
});

test.each([
  ['regular', ['-100.00', '-9.00', '-9.00', '118.00']],
  ['composition', ['-118.00', '118.00']],
])('purchase GST is separate only when it can be claimed back (%s)', (gstScheme, amounts) => {
  const ledger = newLedger({ ...BUSINESS, gstScheme });
  const party = ledger.saveParty({ name: 'Ram', phone: '', address: '', gstin: '', state: '' });
  const item = ledger.saveProduct({ name: 'Cement', unit: 'bag', unitPricePaise: 100, hsn: '', gstRateBp: 0 });
  const bill = { type: 'purchase', partyId: party.id, billNo: '', supplyState: '', items: [{ productId: item.id, quantity: 1, unitPricePaise: 10000, gstRateBp: 1800 }], loadingChargePaise: 0, orderDate: '2026-05-01', dueDate: null };
  ledger.saveEntry(bill);
  const xml = tallyXml({ parties: ledger.listParties(), bills: ledger.listEntries({}).rows, payments: [], from: '2026-04-01', to: '2027-03-31' }).data.toString('utf16le');
  const lines = [...xml.matchAll(/<LEDGERENTRIES\.LIST>.*?<AMOUNT>([^<]*)</g)].map(([, amount]) => amount);
  expect(lines.sort()).toEqual(amounts.sort());
});

test('only bills and payments inside the period become vouchers', () => {
  const ledger = newLedger();
  fill(ledger, 30);
  const input = { parties: ledger.listParties(), bills: ledger.listEntries({ limit: 200 }).rows, payments: ledger.listPayments() };
  const { data } = tallyXml({ ...input, from: '2026-05-01', to: '2026-05-31' });
  const dates = [...data.toString('utf16le').matchAll(/<DATE>(\d{6})/g)].map(([, month]) => month);
  expect(dates.length).toBeGreaterThan(0);
  expect(new Set(dates)).toEqual(new Set(['202605']));
});

test('a full disk during the check stops it instead of going on with the next row', () => {
  const ledger = newLedger();
  const book = bookOf(writeXlsx([{ name: 'Parties', columns: [{ title: 'Name', width: 9 }], rows: [['Ram'], ['Sita'], ['Gita']] }]));
  const saveParty = (input) => {
    if (input.name !== 'Sita') return ledger.saveParty(input);
    throw Object.assign(new Error('Failed query'), { cause: Object.assign(new Error('database or disk is full'), { code: 'SQLITE_FULL' }) });
  };
  expect(() => previewImport({ ...ledger, saveParty }, book)).toThrow('nothing was saved');
  expect(ledger.listParties()).toEqual([]);
});
