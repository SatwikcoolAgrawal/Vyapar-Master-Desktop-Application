import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { openLedger } from '../models';
import { billTotals, financialYear, isGstin } from '../models/bill.mjs';
import { entry as entrySchema, entryFilter, party as partySchema } from '../models/validation';

let directory;
let ledger;
let party;
let product;

const entry = ({ quantity = 2.5, unitPricePaise = 10010, ...values } = {}) =>
  entrySchema.parse({
    type: 'sale',
    partyId: party.id,
    items: [{ productId: product.id, quantity, unitPricePaise }],
    loadingChargePaise: 500,
    orderDate: '2026-01-10',
    ...values,
  });
const pay = (entryId, amountPaise) => ledger.addPayment({ entryId, amountPaise, paidOn: '2026-01-12', method: 'cash', note: '' });

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'vanikkosh-'));
  ledger = openLedger(path.join(directory, 'test.sqlite3'));
  // An unused row first, so ids differ between tables and a wrong join cannot pass by luck.
  ledger.saveParty({ name: 'Unused', phone: '', address: '' });
  party = ledger.saveParty({ name: 'Ram 100%', phone: '9876543210', address: '' });
  product = ledger.saveProduct({ name: 'Feruza', unit: 'kg', unitPricePaise: 10010 });
});

afterEach(() => {
  ledger.close();
  rmSync(directory, { recursive: true });
});

test('payments move an entry from unpaid to paid and cannot exceed the balance', () => {
  const saved = ledger.saveEntry(entry());
  expect(saved).toMatchObject({ totalPaise: 25525, paidPaise: 0, balancePaise: 25525, status: 'unpaid' });
  expect(pay(saved.id, 5525)).toMatchObject({ balancePaise: 20000, status: 'partial' });
  expect(() => pay(saved.id, 20001)).toThrow('more than the balance');
  const settled = pay(saved.id, 20000);
  expect(settled).toMatchObject({ balancePaise: 0, status: 'paid' });
  expect(() => ledger.saveEntry(entry({ id: saved.id, quantity: 1 }))).toThrow('already been paid');
  expect(ledger.removePayment(settled.payments[0].id)).toMatchObject({ paidPaise: 20000, status: 'partial' });
});

test('a payment from a party pays the oldest open bills first, all or nothing', () => {
  const details = { partyId: party.id, type: 'sale', paidOn: '2026-01-12', method: 'upi', note: '' };
  const newer = ledger.saveEntry(entry({ orderDate: '2026-01-09' }));
  const older = ledger.saveEntry(entry({ orderDate: '2026-01-05' }));
  ledger.saveEntry(entry({ type: 'purchase' }));
  const parts = [{ entryId: older.id, label: older.label, amountPaise: 25525 }, { entryId: newer.id, label: newer.label, amountPaise: 4475 }];
  expect(ledger.splitPayment({ ...details, amountPaise: 30000 })).toEqual(parts);
  expect(ledger.getEntry(older.id).paidPaise).toBe(0);
  expect(ledger.settle({ ...details, amountPaise: 30000 })).toEqual(parts);
  expect(ledger.getEntry(older.id)).toMatchObject({ status: 'paid', payments: [{ method: 'upi', paidOn: '2026-01-12' }] });
  expect(() => ledger.settle({ ...details, amountPaise: 21051 })).toThrow('more than what is due');
  expect(ledger.getEntry(newer.id).balancePaise).toBe(21050);
  expect(ledger.settle({ ...details, entryId: newer.id, amountPaise: 21050 })).toHaveLength(1);
  expect(() => ledger.settle({ ...details, entryId: newer.id, amountPaise: 1 })).toThrow('more than what is due');
});

test('dashboard, party balances and statement agree', () => {
  const sale = ledger.saveEntry(entry({ dueDate: '2026-01-11' }));
  ledger.saveEntry(entry({ type: 'purchase', quantity: 1, loadingChargePaise: 0 }));
  pay(sale.id, 525);
  expect(ledger.dashboard()).toMatchObject({ receivablePaise: 25000, payablePaise: 10010, overdueCount: 1 });
  expect(ledger.listParties().find((row) => row.id === party.id)).toMatchObject({ receivablePaise: 25000, payablePaise: 10010, entryCount: 2 });
  const { lines } = ledger.partyStatement(party.id);
  expect(lines).toHaveLength(3);
  expect(lines.at(-1).balancePaise).toBe(25000 - 10010);
});

test('filters treat search text literally and page through results', () => {
  for (let day = 1; day <= 3; day += 1) ledger.saveEntry(entry({ orderDate: `2026-02-0${day}` }));
  const find = (filter) => ledger.listEntries(entryFilter.parse(filter));
  expect(find({ search: '100%' }).count).toBe(3);
  expect(find({ search: '%x' }).count).toBe(0);
  expect(find({ search: "' OR 1=1 --" }).count).toBe(0);
  expect(find({ status: 'overdue' }).count).toBe(0);
  ledger.saveEntry(entry({ type: 'purchase', quantity: 1, loadingChargePaise: 0 }));
  expect(find({ limit: 2 })).toMatchObject({ count: 4, salePaise: 25525 * 3, purchasePaise: 10010, receivablePaise: 25525 * 3, payablePaise: 10010 });
  expect(find({ limit: 2, offset: 2 }).rows.map((row) => row.orderDate)).toEqual(['2026-02-01', '2026-01-10']);
});

test('analytics groups by month and ranks sales only', () => {
  ledger.saveEntry(entry({ orderDate: '2026-02-01' }));
  ledger.saveEntry(entry({ orderDate: '2026-03-01' }));
  ledger.saveEntry(entry({ type: 'purchase', orderDate: '2026-03-02' }));
  const report = ledger.analytics({ from: '2026-01-01', to: '2026-12-31' });
  expect(report.monthly.map((row) => row.period)).toEqual(['2026-02', '2026-03']);
  expect(report.topParties).toEqual([{ id: party.id, name: 'Ram 100%', totalPaise: 51050 }]);
  expect(report.topProducts[0].totalPaise).toBe(51050);
});

test('records in use cannot be deleted and duplicates are refused', () => {
  const saved = ledger.saveEntry(entry());
  expect(() => ledger.removeParty(party.id)).toThrow('has bills');
  expect(() => ledger.removeProduct(product.id)).toThrow('used in bills');
  expect(() => ledger.saveParty({ name: 'Ram 100%', phone: '', address: '' })).toThrow('already exists');
  expect(() => ledger.saveEntry(entry({ partyId: 999 }))).toThrow('that exist');
  pay(saved.id, 100);
  expect(ledger.removeEntry(saved.id)).toBe(true);
  expect(ledger.removeParty(party.id)).toBe(true);
});

test('validation rejects bad input', () => {
  expect(() => entry({ quantity: 0 })).toThrow('more than zero');
  expect(() => entry({ dueDate: '2026-01-01' })).toThrow('before the order date');
  expect(() => entry({ orderDate: '2026-02-31' })).toThrow('valid date');
  expect(() => entryFilter.parse({ status: "x' or 1" })).toThrow();
});

test('rounds half a paisa up and refuses a two-digit year', () => {
  expect(ledger.saveEntry(entry({ quantity: 1.005, unitPricePaise: 10100, loadingChargePaise: 0 })).totalPaise).toBe(10151);
  expect(() => entry({ orderDate: '0026-12-10' })).toThrow('Check the year');
});

test('a bill with payments keeps its party and type, and a used product keeps its unit', () => {
  const saved = ledger.saveEntry(entry());
  pay(saved.id, 100);
  const other = ledger.listParties().find((row) => row.name === 'Unused');
  expect(() => ledger.saveEntry(entry({ id: saved.id, partyId: other.id }))).toThrow('has payments');
  expect(() => ledger.saveEntry(entry({ id: saved.id, type: 'purchase' }))).toThrow('has payments');
  expect(ledger.saveEntry(entry({ id: saved.id, notes: 'ok' })).notes).toBe('ok');
  expect(() => ledger.saveProduct({ ...product, unit: 'bag' })).toThrow('unit cannot change');
  expect(ledger.saveProduct({ ...product, unitPricePaise: 5 }).unitPricePaise).toBe(5);
});

const GSTIN = { rajasthan: '08ABCDE1234F1Z', gujarat: '24ABCDE1234F1Z' };
const withCheckDigit = (start) => [...'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((digit) => start + digit).find(isGstin);

test('GSTIN check digits', () => {
  // The example number that the GST portal itself uses.
  expect(isGstin('27AAPFU0939F1ZV')).toBe(true);
  expect(isGstin('27AAPFU0939F1ZW')).toBe(false);
  expect(isGstin('27AAPFU0993F1ZV')).toBe(false);
  expect(isGstin('99AAPFU0939F1ZV')).toBe(false);
  expect(partySchema.parse({ name: 'A', gstin: '27aapfu0939f1zv', state: '08' })).toMatchObject({ gstin: '27AAPFU0939F1ZV', state: '27' });
  expect(() => partySchema.parse({ name: 'A', gstin: '27AAPFU0939F1ZW' })).toThrow('GSTIN is not valid');
});

test('loading is shared over the items and taxed with them, without losing a paisa', () => {
  const items = [[1, 10000, 1800], [1, 10000, 500], [1, 10000, 0]].map(([quantity, unitPricePaise, gstRateBp]) => ({ quantity, unitPricePaise, gstRateBp }));
  const { lines, taxPaise, totalPaise } = billTotals({ items, loadingChargePaise: 1000, interstate: false });
  expect(lines.map((line) => line.taxablePaise)).toEqual([10333, 10334, 10333]);
  expect(lines.map((line) => line.taxPaise)).toEqual([1860, 516, 0]);
  expect(totalPaise).toBe(30000 + 1000 + taxPaise);
  expect(billTotals({ items: [{ quantity: 1, unitPricePaise: 0, gstRateBp: 1800 }], loadingChargePaise: 1000, interstate: true })).toMatchObject({ taxPaise: 180, totalPaise: 1180 });
});

test('one bill holds several products, with CGST and SGST in the state and IGST outside it', () => {
  const cement = ledger.saveProduct({ name: 'Cement', unit: 'bag', unitPricePaise: 40000, hsn: '2523', gstRateBp: 1800 });
  const items = [{ productId: cement.id, quantity: 2, unitPricePaise: 40000, gstRateBp: 1800 }, { productId: product.id, quantity: 1, unitPricePaise: 10000 }];
  expect(() => ledger.saveEntry(entry({ items }))).toThrow('Add your GSTIN');
  ledger.saveSettings({ businessGstin: withCheckDigit(GSTIN.rajasthan), businessState: '08' });
  const local = ledger.saveEntry(entry({ items, loadingChargePaise: 0 }));
  expect(local).toMatchObject({ billNo: '25-26/1', label: '25-26/1', productName: 'Cement + 1 more', interstate: false, taxPaise: 14400, totalPaise: 104400 });
  expect(local.items.map((item) => item.hsn)).toEqual(['2523', '']);

  const outside = ledger.saveParty(partySchema.parse({ name: 'Surat Traders', gstin: withCheckDigit(GSTIN.gujarat) }));
  expect(ledger.saveEntry(entry({ items, partyId: outside.id, loadingChargePaise: 0 }))).toMatchObject({ interstate: true, taxPaise: 14400 });
  const { gst, topProducts, totals } = ledger.analytics({ from: '2026-01-01', to: '2026-12-31' });
  expect(gst).toEqual([
    { type: 'sale', gstRateBp: 0, taxablePaise: 20000, igstPaise: 0, localTaxPaise: 0 },
    { type: 'sale', gstRateBp: 1800, taxablePaise: 160000, igstPaise: 14400, localTaxPaise: 14400 },
  ]);
  expect(topProducts.reduce((sum, row) => sum + row.totalPaise, 0)).toBe(totals.salePaise);

  // A later change to the product must not change a bill that was already given out.
  ledger.saveProduct({ ...cement, hsn: '6810', gstRateBp: 500 });
  expect(ledger.saveEntry(entry({ id: local.id, items, loadingChargePaise: 0 })).items[0]).toMatchObject({ hsn: '2523', gstRateBp: 1800 });
  const find = (search) => ledger.listEntries(entryFilter.parse({ search })).rows.map((row) => row.id);
  expect(find('feruza')).toContain(local.id);
  expect(find('25-26/1')).toEqual([local.id]);
  expect(ledger.removeEntry(local.id)).toBe(true);
});

test('sales are numbered in order within a financial year and never share a number', () => {
  expect([financialYear('2026-03-31'), financialYear('2026-04-01'), financialYear('2000-01-01')]).toEqual(['25-26', '26-27', '99-00']);
  const save = (values) => ledger.saveEntry(entry(values));
  const first = save({ orderDate: '2026-04-02' });
  expect([first.billNo, save({ orderDate: '2026-04-01' }).billNo, save({ orderDate: '2026-03-01' }).billNo]).toEqual(['26-27/1', '26-27/2', '25-26/1']);
  expect(save({ orderDate: '2026-05-01', billNo: '26-27/40' }).billNo).toBe('26-27/40');
  expect(save({ orderDate: '2026-05-01' }).billNo).toBe('26-27/41');
  expect(() => save({ billNo: '26-27/1' })).toThrow('already has the bill number 26-27/1');
  expect(() => save({ id: first.id, billNo: '26-27/2' })).toThrow('already has the bill number');
  // A party may already have the bill that was deleted here.
  ledger.removeEntry(ledger.listEntries(entryFilter.parse({ search: '26-27/41' })).rows[0].id);
  expect(save({ orderDate: '2026-05-01' }).billNo).toBe('26-27/42');
  // Numbers typed by hand can start again each April.
  expect([save({ billNo: 'S1', orderDate: '2026-03-31' }).billNo, save({ billNo: 'S1', orderDate: '2026-04-01' }).billNo]).toEqual(['S1', 'S1']);
  for (const billNo of ['_', '//', 'a b', 'x'.repeat(17), '<b>']) expect(() => entry({ billNo })).toThrow('bill number');
  // Two suppliers can use the same number, and a purchase keeps our own number as its label.
  const purchases = [save({ type: 'purchase', billNo: 'A-7' }), save({ type: 'purchase', billNo: 'A-7' }), save({ type: 'purchase' })];
  expect(purchases.map((row) => [row.billNo, row.label])).toEqual([['A-7', `#${purchases[0].id}`], ['A-7', `#${purchases[1].id}`], ['', `#${purchases[2].id}`]]);
});

test('a ledger from before bills had items keeps every amount and payment', () => {
  const old = path.join(directory, 'old.sqlite3');
  const folder = path.join(directory, 'old-migrations');
  cpSync('models/migrations', folder, { recursive: true });
  const journal = JSON.parse(readFileSync(path.join(folder, 'meta/_journal.json'), 'utf8'));
  writeFileSync(path.join(folder, 'meta/_journal.json'), JSON.stringify({ ...journal, entries: journal.entries.slice(0, 1) }));
  const sqlite = new Database(old);
  sqlite.pragma('foreign_keys = ON');
  migrate(drizzle(sqlite), { migrationsFolder: folder });
  sqlite.exec(`
    insert into parties (id, name) values (4, 'Ram');
    insert into products (id, name, unit) values (6, 'Cement', 'bag');
    insert into entries (id, type, party_id, product_id, quantity, unit_price_paise, loading_charge_paise, total_paise, order_date) values (9, 'sale', 4, 6, 2.5, 10010, 500, 25525, '2026-01-10');
    insert into payments (entry_id, amount_paise, paid_on) values (9, 5525, '2026-01-12');
    insert into entries (id, type, party_id, product_id, quantity, unit_price_paise, total_paise, order_date) values (50, 'sale', 4, 6, 1, 1, 1, '2026-01-10');
    delete from entries where id = 50;
    insert into settings values ('businessName', 'Old Shop');
  `);
  sqlite.close();
  const upgraded = openLedger(old);
  expect(upgraded.getEntry(9)).toMatchObject({
    label: '#9', productName: 'Cement', totalPaise: 25525, paidPaise: 5525, balancePaise: 20000, payments: [{ amountPaise: 5525 }],
    items: [{ productId: 6, quantity: 2.5, unitPricePaise: 10010, amountPaise: 25025, taxablePaise: 25525, taxPaise: 0 }],
  });
  const { id, partyId, items } = upgraded.getEntry(9);
  const resaved = upgraded.saveEntry(entrySchema.parse({ id, type: 'sale', partyId, items, loadingChargePaise: 500, orderDate: '2026-01-10', notes: 'x' }));
  expect(resaved).toMatchObject({ billNo: '', totalPaise: 25525, balancePaise: 20000 });
  expect(upgraded.getEntry(9)).toMatchObject({ outdated: false, issued: { partyName: 'Ram', businessName: 'Old Shop', businessGstin: '' } });
  expect(upgraded.saveEntry(entrySchema.parse({ type: 'purchase', partyId, items, orderDate: '2026-01-10' })).label).toBe('#51');
  expect(() => upgraded.removeProduct(6)).toThrow('used in bills');
  upgraded.close();
});

test('a bill keeps its tax and details when the party or the business changes later', () => {
  ledger.saveSettings({ businessName: 'Shree', businessGstin: withCheckDigit(GSTIN.rajasthan), businessState: '08' });
  const items = [{ productId: product.id, quantity: 1, unitPricePaise: 1250, gstRateBp: 500 }];
  const save = (values) => ledger.saveEntry(entry({ items, loadingChargePaise: 0, ...values }));
  const bill = save();
  expect(bill).toMatchObject({ totalPaise: 1312, interstate: false, supplyState: '08', outdated: false });
  pay(bill.id, 1312);
  ledger.saveParty(partySchema.parse({ id: party.id, name: 'Ram & Sons', gstin: withCheckDigit(GSTIN.gujarat) }));
  ledger.saveSettings({ businessGstin: '', businessState: '24' });
  const noted = save({ id: bill.id, supplyState: bill.supplyState, notes: 'x' });
  expect(noted).toMatchObject({ totalPaise: 1312, interstate: false, status: 'paid', outdated: true, issued: { partyName: 'Ram 100%', partyGstin: '', businessState: '08' } });
  expect(() => save({ id: bill.id, refreshDetails: true })).toThrow('Add your GSTIN');
  ledger.saveSettings({ businessGstin: withCheckDigit(GSTIN.rajasthan), businessState: '08' });
  ledger.saveProduct({ ...product, hsn: '7102' });
  const refreshed = save({ id: bill.id, supplyState: bill.supplyState, refreshDetails: true });
  expect(refreshed).toMatchObject({ totalPaise: 1312, outdated: false, issued: { partyName: 'Ram & Sons' }, items: [{ hsn: '7102' }] });

  // The goods go to another state than the party's own.
  expect(save({ partyId: 1, supplyState: '24' })).toMatchObject({ interstate: true, totalPaise: 1313 });
  ledger.saveSettings({ gstScheme: 'composition' });
  expect(() => save()).toThrow('composition scheme cannot charge GST');
  expect(save({ type: 'purchase', supplyState: '24' })).toMatchObject({ interstate: true });
});

test('a bill switched between sale and purchase does not take the other side\'s number', () => {
  const purchase = ledger.saveEntry(entry({ type: 'purchase', billNo: 'INV/991' }));
  const sale = ledger.saveEntry(entry({ id: purchase.id, billNo: 'INV/991' }));
  expect(sale.billNo).toBe('25-26/1');
  expect(ledger.saveEntry(entry({ id: sale.id, type: 'purchase', billNo: '25-26/1' })).billNo).toBe('');
});

test('a name that differs only in capitals is refused, and an old pair can still be edited', () => {
  const sunil = ledger.saveParty({ name: 'Sunil Shah' });
  expect(() => ledger.saveParty({ name: 'sunil shah' })).toThrow('already exists');
  expect(ledger.saveParty({ id: sunil.id, name: 'SUNIL Shah' }).name).toBe('SUNIL Shah');
  ledger.saveProduct({ name: 'Rod', unit: 'pcs' });
  expect(() => ledger.saveProduct({ name: 'ROD', unit: 'kg' })).toThrow('already exists');
});
