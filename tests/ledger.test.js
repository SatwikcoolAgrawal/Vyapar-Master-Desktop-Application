import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { openLedger } from '../models';
import { entry as entrySchema, entryFilter } from '../models/validation';

let directory;
let ledger;
let party;
let product;

const entry = (values) =>
  entrySchema.parse({
    type: 'sale',
    partyId: party.id,
    productId: product.id,
    quantity: 2.5,
    unitPricePaise: 10010,
    loadingChargePaise: 500,
    orderDate: '2026-01-10',
    ...values,
  });
const pay = (entryId, amountPaise) => ledger.addPayment({ entryId, amountPaise, paidOn: '2026-01-12', method: 'cash', note: '' });

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'vyapar-'));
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
  expect(() => ledger.removeParty(party.id)).toThrow('has entries');
  expect(() => ledger.removeProduct(product.id)).toThrow('used in entries');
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
