// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { accountsHtml, createAccountsFiles, pageMarks, partsOf, workbookOf } from '../electron/accounts';
import { readXlsx } from '../electron/xlsx';
import { openLedger } from '../models';
import { numberSeries } from '../models/accounts';
import { isGstin } from '../models/bill.mjs';
import { entry as entrySchema } from '../models/validation';

vi.mock('electron', () => ({ app: {}, BrowserWindow: {}, dialog: {}, session: {} }));

let directory;
let ledger;

const withCheckDigit = (start) => [...'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((digit) => start + digit).find(isGstin);
const HOME = withCheckDigit('08ABCDE1234F1Z');
const GUJARAT = withCheckDigit('24ABCDE1234F1Z');
const RAJASTHAN = withCheckDigit('08PQRSX9876K1Z');
const YEAR = { from: '2026-04-01', to: '2027-03-31' };
const APRIL = { from: '2026-04-01', to: '2026-04-30' };
const LATER = '2027-06-01';

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'vanikkosh-'));
  ledger = openLedger(path.join(directory, 'test.sqlite3'));
});

afterEach(() => {
  ledger.close();
  rmSync(directory, { recursive: true });
});

const register = () => ledger.saveSettings({ businessName: 'Shree', businessGstin: HOME, businessState: '08', gstScheme: 'regular' });
const save = (values) => ledger.saveEntry(entrySchema.parse({ type: 'sale', orderDate: '2026-04-10', ...values }));
const pay = (entryId, amountPaise, paidOn) => ledger.addPayment({ entryId, amountPaise, paidOn, method: 'upi', note: '' });
const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

// The same numbers on every run, so a failure can be repeated.
function randomOf(seed) {
  let state = seed;
  const next = () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
  return { next, int: (min, max) => min + Math.floor(next() * (max - min + 1)), pick: (values) => values[Math.floor(next() * values.length)] };
}

const dayOf = (random, first = '2026-01-01', days = 500) => new Date(Date.parse(first) + random.int(0, days) * 86400000).toISOString().slice(0, 10);

function randomLedger(seed, count) {
  const random = randomOf(seed);
  register();
  const parties = ['Ram & Sons', 'Verma <Delhi>', '=SUM(A1)', 'Surat Traders', 'Walk-in'].map((name, index) => {
    const gstin = [RAJASTHAN, '', '', GUJARAT, ''][index];
    return ledger.saveParty({ name, gstin, state: gstin.slice(0, 2) });
  });
  const products = [['Cement', 'bag', '2523', 1800], ['Rod', 'kg', '7214', 500], ['Rice', 'kg', '1006', 0], ['Bulb', 'pcs', '', 1200], ['Tape', 'm', '3919', 25]].map(([name, unit, hsn, gstRateBp]) =>
    ledger.saveProduct({ name, unit, unitPricePaise: 1, hsn, gstRateBp }));
  for (let index = 0; index < count; index += 1) {
    const items = Array.from({ length: random.int(1, 4) }, () => {
      const product = random.pick(products);
      return { productId: product.id, quantity: random.int(1, 9999) / random.pick([1, 10, 1000]), unitPricePaise: random.int(0, 99999), gstRateBp: product.gstRateBp };
    });
    const orderDate = dayOf(random);
    const bill = save({
      type: random.pick(['sale', 'sale', 'purchase']), partyId: random.pick(parties).id, items, loadingChargePaise: random.pick([0, 0, random.int(1, 50001)]), orderDate,
      supplyState: random.pick(['', '', '24', '27']), dueDate: random.pick([null, orderDate, new Date(Date.parse(orderDate) + 30 * 86400000).toISOString().slice(0, 10)]),
    });
    for (let left = bill.totalPaise, parts = random.int(0, 3); parts > 0 && left > 0; parts -= 1) {
      const amount = random.int(1, left);
      // Sometimes before the bill, as an advance.
      pay(bill.id, amount, dayOf(random, orderDate < '2026-02-01' ? orderDate : new Date(Date.parse(orderDate) - 20 * 86400000).toISOString().slice(0, 10), 120));
      left -= amount;
    }
  }
  return random;
}

const lastDay = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
const TAX = ['cgstPaise', 'sgstPaise', 'igstPaise'];
const AMOUNTS = ['taxablePaise', ...TAX];

function checkSums(range) {
  const accounts = ledger.accounts.between(range);
  const report = ledger.analytics(range);
  for (const [type, rows, total] of [['sale', accounts.sales, report.totals.salePaise], ['purchase', accounts.purchases, report.totals.purchasePaise]]) {
    expect(sum(rows, 'totalPaise')).toBe(total);
    for (const row of rows) expect(sum(AMOUNTS.map((key) => ({ paise: row[key] })), 'paise')).toBe(row.totalPaise);
    const [byRate, byHsn] = [accounts.gstByRate, accounts.gstByHsn].map((groups) => groups.filter((group) => group.type === type));
    for (const key of AMOUNTS) {
      expect(sum(byRate, key)).toBe(sum(rows, key));
      expect(sum(byHsn, key)).toBe(sum(rows, key));
    }
    const gst = report.gst.filter((row) => row.type === type);
    expect(sum(rows, 'cgstPaise') + sum(rows, 'sgstPaise')).toBe(sum(gst, 'localTaxPaise'));
    expect(sum(rows, 'igstPaise')).toBe(sum(gst, 'igstPaise'));
    for (const row of gst) expect(sum(byRate.filter(({ gstRateBp }) => gstRateBp === row.gstRateBp), 'taxablePaise')).toBe(row.taxablePaise);
  }
  for (const { openingPaise, debitPaise, creditPaise, closingPaise, lines } of accounts.ledgers) {
    expect(openingPaise + debitPaise - creditPaise).toBe(closingPaise);
    if (lines.length) expect(lines.at(-1).balancePaise).toBe(closingPaise);
  }
  for (const row of accounts.owed) {
    expect(row.agesPaise.every((paise) => paise >= 0)).toBe(true);
    expect(sum(row.agesPaise.map((paise) => ({ paise })), 'paise') + row.advancePaise).toBe(row.totalPaise);
  }
  const owed = (type) => sum(accounts.owed.filter((row) => row.type === type), 'totalPaise');
  expect(owed('sale') - owed('purchase')).toBe(sum(accounts.ledgers, 'closingPaise'));
  expect(sum(accounts.months, 'salePaise')).toBe(report.totals.salePaise);
  expect(sum(accounts.months, 'purchasePaise')).toBe(report.totals.purchasePaise);
  expect(sum(accounts.months, 'receivedPaise') + sum(accounts.months, 'paidPaise')).toBe(sum(accounts.payments, 'amountPaise'));
  return accounts;
}

test.each([1, 2, 3, 4, 5, 6])('every sum agrees on random ledger %i', (seed) => {
  randomLedger(seed * 7919, 60);
  let closing = null;
  for (const month of ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07']) {
    const { ledgers } = checkSums({ from: `${month}-01`, to: lastDay(month) });
    for (const { id, openingPaise } of ledgers) expect(openingPaise).toBe(closing?.get(id) ?? 0);
    closing = new Map(ledgers.map((row) => [row.id, row.closingPaise]));
  }
  checkSums(YEAR);
  const all = checkSums({ from: '2000-01-01', to: '2099-12-31' });
  for (const { id, receivablePaise, payablePaise } of ledger.listParties()) {
    expect(all.ledgers.find((row) => row.id === id)?.closingPaise ?? 0).toBe(receivablePaise - payablePaise);
    const statement = ledger.partyStatement(id).lines.map(({ date, entryId, balancePaise }) => ({ date, entryId, balancePaise }));
    expect((all.ledgers.find((row) => row.id === id)?.lines ?? []).map(({ date, entryId, balancePaise }) => ({ date, entryId, balancePaise }))).toEqual(statement);
  }
});

const rupee = (amount) => Math.round(amount * 100);

test.each([1, 2, 3, 4])('the return adds up to the sales register on random ledger %i', (seed) => {
  randomLedger(seed * 104729, 80);
  // Everything the owner has to answer or correct first.
  const bulb = ledger.listProducts().find(({ name }) => name === 'Bulb');
  ledger.saveProduct({ ...bulb, hsn: '853952' });
  const [rice] = ledger.listProducts().filter(({ name }) => name === 'Rice');
  ledger.accounts.answer({ key: `zero:${rice.id}`, value: 'expt_amt' });
  for (const range of [APRIL, { from: '2026-04-01', to: '2026-06-30' }, { from: '2026-07-01', to: '2026-09-30' }]) {
    ledger.accounts.answer({ key: `iff:${range.to.slice(5, 7)}2026`, value: 'all_in' });
    const { problems, questions, file, figures } = ledger.accounts.gstReturn(range, LATER);
    expect([problems, questions.filter(({ answer }) => !answer)]).toEqual([[], []]);
    const { sales } = ledger.accounts.between(range);
    const details = [...(file.b2b ?? []), ...(file.b2cl ?? [])].flatMap(({ inv }) => inv.flatMap(({ itms }) => itms.map(({ itm_det }) => itm_det)));
    const nil = file.nil?.inv.reduce((total, row) => total + rupee(row.nil_amt) + rupee(row.expt_amt) + rupee(row.ngsup_amt), 0) ?? 0;
    const tables = [...details, ...(file.b2cs ?? [])];
    const hsn = [...(file.hsn.hsn_b2b ?? []), ...(file.hsn.hsn_b2c ?? [])];
    const inPaise = (rows, key) => rows.reduce((total, row) => total + rupee(row[key] ?? 0), 0);
    expect(inPaise(tables, 'txval') + nil).toBe(sum(sales, 'taxablePaise'));
    expect(inPaise(hsn, 'txval')).toBe(sum(sales, 'taxablePaise'));
    for (const [key, name] of [['camt', 'cgstPaise'], ['samt', 'sgstPaise'], ['iamt', 'igstPaise']]) {
      expect(inPaise(tables, key)).toBe(sum(sales, name));
      expect(inPaise(hsn, key)).toBe(sum(sales, name));
    }
    expect(sum(figures, 'taxablePaise')).toBe(sum(sales, 'taxablePaise'));
    const [{ docs }] = file.doc_issue.doc_det;
    expect(sum(docs, 'net_issue')).toBe(sales.length);
    for (const { from, to, totnum, cancel, net_issue } of docs) {
      expect(totnum).toBe(cancel + net_issue);
      expect(Number(to.split('/')[1]) - Number(from.split('/')[1]) + 1).toBe(totnum);
    }
    const keys = hsn.map((row) => [row.hsn_sc, row.uqc, row.rt].join());
    expect(new Set(keys.slice(0, file.hsn.hsn_b2b?.length ?? 0)).size).toBe(file.hsn.hsn_b2b?.length ?? 0);
  }
});

const oneProduct = (values = {}) => ledger.saveProduct({ name: 'Cement', unit: 'bag', unitPricePaise: 100, hsn: '2523', gstRateBp: 1800, ...values });
const itemOf = (product, unitPricePaise, quantity = 1) => ({ productId: product.id, quantity, unitPricePaise, gstRateBp: product.gstRateBp });

test('balances and ages are as they stood on the last day', () => {
  const party = ledger.saveParty({ name: 'Ram' });
  const product = oneProduct({ gstRateBp: 0 });
  const bill = (orderDate, amount, dueDate = null) => save({ partyId: party.id, orderDate, dueDate, items: [itemOf(product, amount)] });
  const old = bill('2026-01-30', 1000);
  bill('2026-04-30', 200);
  bill('2026-04-01', 40, '2026-05-01');
  bill('2026-04-01', 8, '2026-04-29');
  const later = bill('2026-05-02', 5000);
  pay(old.id, 300, '2026-04-30');
  pay(old.id, 700, '2026-05-01');
  const { owed, ledgers, payments, sales } = ledger.accounts.between(APRIL);
  expect(owed).toEqual([{ type: 'sale', partyId: party.id, party: 'Ram', agesPaise: [240, 8, 0, 700, 0], advancePaise: 0, totalPaise: 948 }]);
  expect(ledgers[0]).toMatchObject({ openingPaise: 1000, debitPaise: 248, creditPaise: 300, closingPaise: 948 });
  expect([payments.length, sales.length]).toEqual([1, 3]);
  // Paid in April for a bill of May.
  pay(later.id, 5000, '2026-04-15');
  expect(ledger.accounts.between(APRIL).owed[0]).toMatchObject({ advancePaise: -5000, totalPaise: -4052 });
  expect(ledger.accounts.between({ from: '2026-05-01', to: '2026-05-31' }).owed[0]).toMatchObject({ agesPaise: [0, 40, 208, 0, 0], advancePaise: 0 });
});

test('an empty period, a shop without GST and a composition shop', () => {
  expect(ledger.accounts.between(APRIL)).toMatchObject({ hasGst: false, sales: [], purchases: [], payments: [], ledgers: [], gstByRate: [], owed: [], missingNumbers: [], months: [{ month: '2026-04', salePaise: 0 }] });
  expect(ledger.accounts.gstReturn(APRIL, LATER)).toBeNull();
  const party = ledger.saveParty({ name: 'Ram' });
  const product = oneProduct();
  save({ type: 'purchase', partyId: party.id, items: [itemOf(product, 10000)] });
  expect(ledger.accounts.between(APRIL)).toMatchObject({ hasGst: false, purchases: [{ taxablePaise: 10000, cgstPaise: 900, sgstPaise: 900, totalPaise: 11800 }] });
  register();
  ledger.saveSettings({ gstScheme: 'composition' });
  save({ partyId: party.id, items: [{ ...itemOf(product, 10000), gstRateBp: 0 }] });
  expect(ledger.accounts.between(APRIL)).toMatchObject({ hasGst: true, sales: [{ cgstPaise: 0, totalPaise: 10000 }] });
  expect(ledger.accounts.gstReturn(APRIL, LATER).unavailable).toContain('composition');
});

test('missing bill numbers belong to the bill after them', () => {
  const party = ledger.saveParty({ name: 'Ram' });
  const product = oneProduct({ gstRateBp: 0 });
  const bills = ['2026-04-01', '2026-04-02', '2026-04-03', '2026-05-01', '2026-05-02'].map((orderDate) => save({ partyId: party.id, orderDate, items: [itemOf(product, 100)] }));
  const missing = (range) => ledger.accounts.between(range).missingNumbers.map(({ first, last, count }) => [first, last, count]);
  expect(missing(YEAR)).toEqual([]);
  ledger.removeEntry(bills[1].id);
  ledger.removeEntry(bills[2].id);
  ledger.removeEntry(bills[4].id);
  expect(missing(APRIL)).toEqual([]);
  expect(missing({ from: '2026-05-01', to: '2026-05-31' })).toEqual([['26-27/2', '26-27/3', 2]]);
  // The number after the last bill waits for the next bill, so that it never counts in two returns.
  expect(missing({ from: '2027-03-01', to: '2027-03-31' })).toEqual([['26-27/5', '26-27/5', 1]]);
  save({ partyId: party.id, orderDate: '2026-06-01', items: [itemOf(product, 100)] });
  expect(missing({ from: '2027-03-01', to: '2027-03-31' })).toEqual([]);
  expect(missing({ from: '2026-06-01', to: '2026-06-30' })).toEqual([['26-27/5', '26-27/5', 1]]);
  ledger.removeEntry(bills[0].id);
  expect(missing({ from: '2026-05-01', to: '2026-05-31' })).toEqual([['26-27/1', '26-27/3', 3]]);
  const sale = (id, billNo, date = '2026-04-01') => ({ id, billNo, billYear: '26-27', date });
  const gaps = numberSeries([sale(1, 'INV009'), sale(2, 'INV012'), sale(3, 'A1'), sale(4, 'NODIGITS'), sale(5, 'A2')]).flat().map(({ gap }) => gap).filter(Boolean);
  expect(gaps).toMatchObject([{ first: 'INV010', last: 'INV011', count: 2 }]);
});

test('the return puts each sale in its own table, in the format of the portal', () => {
  register();
  const [cement, rice] = [oneProduct(), oneProduct({ name: 'Rice', unit: 'katta', hsn: '1006', gstRateBp: 0 })];
  const [local, gujarat, walkIn] = [['Ram', RAJASTHAN], ['Surat', GUJARAT], ['Walk-in', '']].map(([name, gstin]) => ledger.saveParty({ name, gstin, state: gstin.slice(0, 2) }));
  save({ partyId: local.id, items: [itemOf(cement, 1250, 1.5), itemOf(cement, 100), itemOf(rice, 5000, 2)] });
  save({ partyId: gujarat.id, orderDate: '2026-04-30', items: [itemOf(cement, 10000)] });
  save({ partyId: walkIn.id, supplyState: '27', items: [itemOf(cement, 8474576)] });
  save({ partyId: walkIn.id, supplyState: '27', items: [itemOf(cement, 8474577)] });
  save({ partyId: walkIn.id, items: [itemOf(cement, 10000)] });
  const first = ledger.accounts.gstReturn(APRIL, LATER);
  expect(first).toMatchObject({ problems: [], file: null });
  expect(first.questions.map(({ key, answer }) => [key, answer])).toEqual([[`zero:${rice.id}`, ''], ['unit:katta', '']]);
  // An answer that is not one of the choices does not count.
  ledger.accounts.answer({ key: 'unit:katta', value: 'cancelled' });
  ledger.accounts.answer({ key: `zero:${rice.id}`, value: 'nil_amt' });
  expect(ledger.accounts.gstReturn(APRIL, LATER).file).toBeNull();
  ledger.accounts.answer({ key: 'unit:katta', value: 'BAG' });
  expect(ledger.accounts.gstReturn(APRIL, LATER).file).toEqual({
    gstin: HOME,
    fp: '042026',
    b2b: [
      { ctin: RAJASTHAN, inv: [{ inum: '26-27/1', idt: '10-04-2026', val: 123.31, pos: '08', rchrg: 'N', inv_typ: 'R', itms: [{ num: 1, itm_det: { rt: 18, txval: 19.75, camt: 1.78, samt: 1.78 } }] }] },
      { ctin: GUJARAT, inv: [{ inum: '26-27/2', idt: '30-04-2026', val: 118, pos: '24', rchrg: 'N', inv_typ: 'R', itms: [{ num: 1, itm_det: { rt: 18, txval: 100, iamt: 18 } }] }] },
    ],
    b2cl: [{ pos: '27', inv: [{ inum: '26-27/4', idt: '10-04-2026', val: 100000.01, itms: [{ num: 1, itm_det: { rt: 18, txval: 84745.77, iamt: 15254.24 } }] }] }],
    b2cs: [
      { sply_ty: 'INTRA', typ: 'OE', pos: '08', rt: 18, txval: 100, camt: 9, samt: 9 },
      { sply_ty: 'INTER', typ: 'OE', pos: '27', rt: 18, txval: 84745.76, iamt: 15254.24 },
    ],
    nil: { inv: [{ sply_ty: 'INTRAB2B', nil_amt: 100, expt_amt: 0, ngsup_amt: 0 }] },
    hsn: {
      hsn_b2b: [
        { num: 1, hsn_sc: '1006', uqc: 'BAG', qty: 2, rt: 0, txval: 100, iamt: 0, camt: 0, samt: 0 },
        { num: 2, hsn_sc: '2523', uqc: 'BAG', qty: 3.5, rt: 18, txval: 119.75, iamt: 18, camt: 1.78, samt: 1.78 },
      ],
      hsn_b2c: [{ num: 1, hsn_sc: '2523', uqc: 'BAG', qty: 3, rt: 18, txval: 169591.53, iamt: 30508.48, camt: 9, samt: 9 }],
    },
    doc_issue: { doc_det: [{ doc_num: 1, docs: [{ num: 1, from: '26-27/1', to: '26-27/5', totnum: 5, cancel: 0, net_issue: 5 }] }] },
  });
});

test('the return is refused until everything is put right, and nothing is guessed', () => {
  const ram = ledger.saveParty({ name: 'Ram' });
  const cement = oneProduct({ hsn: '' });
  const early = save({ partyId: ram.id, orderDate: '2026-04-02', items: [{ ...itemOf(cement, 100), gstRateBp: 0 }] });
  register();
  const ask = (range = APRIL, today = LATER) => ledger.accounts.gstReturn(range, today);
  expect(ask().questions[0]).toMatchObject({ key: 'unregistered:2026-04-02', links: [{ label: '26-27/1', to: `/form/${early.id}` }] });
  ledger.accounts.answer({ key: 'unregistered:2026-04-02', value: 'left_out' });
  expect(ask()).toMatchObject({ file: null, problems: [{ text: expect.stringContaining('No bills are left') }] });

  // Without a GSTIN of the customer the portal takes the file without HSN codes, and with it the code is needed.
  save({ partyId: ram.id, orderDate: '2026-04-03', items: [itemOf(cement, 10000)] });
  expect(ask().file).toMatchObject({ b2cs: [{ txval: 100 }], doc_issue: { doc_det: [{ docs: [{ from: '26-27/2', to: '26-27/2', totnum: 1 }] }] } });
  expect(ask().file).not.toHaveProperty('hsn');
  expect(ask().notes.join()).toContain('the code of Cement is missing');
  const surat = ledger.saveParty({ name: 'Surat', gstin: GUJARAT, state: '24' });
  const zero = save({ partyId: surat.id, orderDate: '2026-04-04', billNo: '000', items: [itemOf(cement, 10000)] });
  expect(ask()).toMatchObject({ file: null, problems: [{ text: expect.stringContaining('does not accept'), to: `/form/${zero.id}` }, { text: 'Cement has no HSN code. Type it in Products.', to: '/products' }] });
  save({ id: zero.id, partyId: surat.id, orderDate: '2026-04-04', billNo: 'a5', items: [itemOf(cement, 10000)] });
  ledger.saveProduct({ ...cement, hsn: '2523' });
  save({ partyId: surat.id, orderDate: '2026-04-05', billNo: 'A5', items: [itemOf(cement, 10000)] });
  expect(ask().problems).toMatchObject([{ text: expect.stringContaining('same number as bill a5') }]);

  ledger.saveSettings({ businessGstin: RAJASTHAN });
  expect(ask().problems.filter(({ text }) => text.includes('other GST details'))).toHaveLength(3);
  register();
  expect(ask({ from: '2026-04-01', to: '2026-04-29' }).unavailable).toContain('one month or one quarter');
  expect(ask({ from: '2026-05-01', to: '2026-07-31' }).unavailable).toContain('one month or one quarter');
  expect(ask(YEAR).unavailable).toContain('one month or one quarter');
  expect(ask({ from: '2025-04-01', to: '2025-04-30' }).unavailable).toContain('May 2025');
  expect(ask(APRIL, '2026-04-30').unavailable).toContain('not over yet');
  expect(ask({ from: '2026-12-01', to: '2026-12-31' }).unavailable).toContain('nil return');
});

test('cancelled numbers, bills already sent early and large businesses', () => {
  register();
  const surat = ledger.saveParty({ name: 'Surat', gstin: GUJARAT, state: '24' });
  const cement = oneProduct();
  const QUARTER = { from: '2026-04-01', to: '2026-06-30' };
  const bills = ['2026-04-01', '2026-04-02', '2026-05-03', '2026-06-04', '2026-06-05', '2026-06-06'].map((orderDate) => save({ partyId: surat.id, orderDate, items: [itemOf(cement, 10000)] }));
  ledger.removeEntry(bills[1].id);
  ledger.removeEntry(bills[4].id);
  const ask = () => ledger.accounts.gstReturn(QUARTER, LATER);
  expect(ask().questions.map(({ key }) => key)).toEqual(['iff:062026', 'gap:26-27:26-27/2:26-27/2', 'gap:26-27:26-27/5:26-27/5']);
  ledger.accounts.answer({ key: 'gap:26-27:26-27/2:26-27/2', value: 'cancelled' });
  ledger.accounts.answer({ key: 'gap:26-27:26-27/5:26-27/5', value: 'unused' });
  ledger.accounts.answer({ key: 'iff:062026', value: 'iff_sent' });
  expect(ask().file).toMatchObject({
    fp: '062026',
    b2b: [{ inv: [{ inum: '26-27/4' }, { inum: '26-27/6' }] }],
    hsn: { hsn_b2b: [{ qty: 4, txval: 400 }] },
    doc_issue: { doc_det: [{ docs: [{ from: '26-27/1', to: '26-27/4', totnum: 4, cancel: 1, net_issue: 3 }, { from: '26-27/6', to: '26-27/6', totnum: 1 }] }] },
  });
  expect(ask()).toMatchObject({ figures: [{ bills: 2, taxablePaise: 20000 }], notes: [expect.stringContaining('2 bills that you already sent are not in the invoice list'), expect.anything(), expect.stringContaining('do not delete its bills'), expect.anything()] });
  ledger.accounts.answer({ key: 'gap:26-27:26-27/2:26-27/2', value: 'unused' });
  ledger.accounts.answer({ key: 'gap:26-27:26-27/5:26-27/5', value: 'cancelled' });
  ledger.accounts.answer({ key: 'iff:062026', value: 'all_in' });
  expect(ask().file).toMatchObject({
    b2b: [{ inv: [{ inum: '26-27/1' }, { inum: '26-27/3' }, { inum: '26-27/4' }, { inum: '26-27/6' }] }],
    doc_issue: { doc_det: [{ docs: [{ from: '26-27/1', to: '26-27/1', totnum: 1 }, { from: '26-27/3', to: '26-27/6', totnum: 4, cancel: 1, net_issue: 3 }] }] },
  });
  save({ partyId: surat.id, orderDate: '2026-03-01', items: [itemOf(cement, 5e9 + 1)] });
  expect(ask().problems).toMatchObject([{ text: expect.stringContaining('needs 6'), to: '/products' }]);
  ledger.saveProduct({ ...cement, hsn: '252329' });
  expect(ask().file.hsn.hsn_b2b).toMatchObject([{ hsn_sc: '252329' }]);
  // A product that changed to another code does not change the old bills, so the link goes to the bill.
  ledger.saveProduct({ ...cement, hsn: '391910' });
  expect(ask().problems).toMatchObject([bills[0], bills[2], bills[3], bills[5]].map(({ id }) => ({ text: expect.stringContaining('old HSN code 2523'), to: `/form/${id}` })));
});

const partOf = (parts, name) => parts.find((part) => part.name === name);
const filesOf = (today) => createAccountsFiles({ ledger, getWindow: () => null, now: () => today });

test.each([1, 2, 3])('the totals written under each table are the sums of its rows, in ledger %i', (seed) => {
  randomLedger(seed * 31337, 50);
  const parts = partsOf(ledger.accounts.between(YEAR));
  for (const { name, columns, rows } of parts.filter(({ name }) => name !== 'Party ledgers')) {
    for (const row of rows) expect([name, (row.cells ?? row).length]).toEqual([name, columns.length]);
    const total = rows.at(-1)?.cells;
    columns.forEach(({ type }, index) => {
      if (type === 'money' && total) expect([name, rows.slice(0, -1).reduce((paise, row) => paise + row[index], 0)]).toEqual([name, total[index]]);
    });
  }
  for (const { cells, bold } of partOf(parts, 'Party ledgers').rows.filter((row) => row.cells)) expect([bold, cells.length]).toEqual([true, 7]);
});

test('names are only text in the PDF and in Excel, and money keeps its paise', () => {
  register();
  ledger.saveSettings({ businessName: 'A & B <b>' });
  const party = ledger.saveParty({ name: '=SUM(A1) & <script>x</script>' });
  save({ partyId: party.id, orderDate: '2026-04-02', items: [itemOf(oneProduct(), 1005)] });
  const accounts = ledger.accounts.between(APRIL);
  const html = accountsHtml(accounts);
  expect(html).toContain('=SUM(A1) &amp; &lt;script&gt;x&lt;/script&gt;');
  expect(html).not.toContain('<script');
  expect(html).toContain('not a balance sheet');
  const { headerTemplate, footerTemplate } = pageMarks(accounts);
  expect(headerTemplate).toContain(`A &amp; B &lt;b&gt; · GSTIN ${HOME}`);
  expect(footerTemplate).toContain('pageNumber');
  const { sheets } = readXlsx(workbookOf(accounts));
  expect(sheets.map(({ name }) => name)).toEqual(partsOf(accounts).map(({ name }) => name));
  const cells = JSON.stringify(sheets.find(({ name }) => name === 'Sales register'));
  expect(cells).toContain('=SUM(A1) & <script>x</script>');
  expect(cells).toContain('11.85');
});

test('a shop without GST sees no GST, and a period that is still running ends today', () => {
  const party = ledger.saveParty({ name: 'Ram' });
  save({ partyId: party.id, orderDate: '2026-04-02', dueDate: '2026-04-20', loadingChargePaise: 50, items: [itemOf(oneProduct({ gstRateBp: 0 }), 100)] });
  const view = filesOf('2026-04-10').view(YEAR);
  expect(view.gstReturn).toBeNull();
  expect(JSON.stringify(view.parts)).not.toMatch(/GST|HSN|Taxable/);
  expect(view.period).toEqual({ from: '2026-04-01', to: '2026-04-10' });
  expect(partOf(view.parts, 'What customers owe you').rows[0]).toEqual(['Ram', 150, 0, 0, 0, 0, 150]);
  expect(partOf(view.parts, 'Sales register').rows[0]).toEqual(['2026-04-02', '26-27/1', 'Ram', 100, 50, 150]);
  expect(() => filesOf('2026-03-31').view(YEAR)).toThrow('has not started');
  expect(() => filesOf(LATER).savePdf(YEAR)).toThrow('business name');
  expect(() => filesOf(LATER).saveReturn(APRIL)).toThrow('GSTIN');
});

test('the return cannot be saved while something is open', () => {
  register();
  save({ partyId: ledger.saveParty({ name: 'Surat', gstin: GUJARAT, state: '24' }).id, items: [itemOf(oneProduct({ hsn: '' }), 100)] });
  expect(filesOf(LATER).view(APRIL).gstReturn).toMatchObject({ ready: false, problems: [{ to: '/products' }] });
  expect(() => filesOf(LATER).saveReturn(APRIL)).toThrow('right first');
  expect(() => filesOf(LATER).saveReturn(YEAR)).toThrow('one month or one quarter');
});

// Saving thousands of bills one by one takes longer than the accounts of them.
function copyBills(times) {
  const db = new Database(path.join(directory, 'test.sqlite3'));
  const copy = (table, changes) => {
    const names = db.pragma(`table_info(${table})`).map(({ name }) => name);
    const step = db.prepare(`SELECT MAX(id) AS id FROM ${table}`).get().id;
    const bills = db.prepare('SELECT MAX(id) AS id FROM entries').get().id;
    return () => {
      for (let round = 1; round <= times; round += 1) {
        const values = names.map((name) => ({ id: `id + ${step * round}`, ...changes(round, bills) })[name] ?? `"${name}"`);
        db.exec(`INSERT INTO ${table} (${names.map((name) => `"${name}"`)}) SELECT ${values} FROM ${table} WHERE id <= ${step}`);
      }
    };
  };
  const steps = [
    copy('entries', (round) => ({ bill_no: `CASE bill_no WHEN '' THEN '' ELSE bill_no || '-${round}' END` })),
    copy('entry_items', (round, bills) => ({ entry_id: `entry_id + ${bills * round}` })),
    copy('payments', (round, bills) => ({ entry_id: `entry_id + ${bills * round}` })),
  ];
  for (const run of steps) run();
  db.close();
}

test('an old bill with an odd paisa of tax still adds up, and the return asks to save it again', () => {
  register();
  const bill = save({ partyId: ledger.saveParty({ name: 'Ram' }).id, items: [itemOf(oneProduct(), 10000)] });
  const db = new Database(path.join(directory, 'test.sqlite3'));
  db.prepare('UPDATE entry_items SET tax_paise = 1801').run();
  db.prepare('UPDATE entries SET total_paise = 11801').run();
  db.close();
  expect(checkSums(APRIL).sales[0]).toMatchObject({ cgstPaise: 900, sgstPaise: 901, totalPaise: 11801 });
  expect(ledger.accounts.gstReturn(APRIL, LATER)).toMatchObject({ file: null, problems: [{ text: expect.stringContaining('not equal'), to: `/form/${bill.id}` }] });
});

test('5,000 bills are ready in a few seconds', () => {
  randomLedger(4242, 500);
  copyBills(9);
  const started = performance.now();
  const accounts = checkSums(YEAR);
  accountsHtml(accounts);
  workbookOf(accounts);
  ledger.accounts.gstReturn({ from: '2026-04-01', to: '2026-06-30' }, LATER);
  expect(accounts.sales.length + accounts.purchases.length).toBeGreaterThan(2000);
  expect(performance.now() - started).toBeLessThan(5000);
}, 30000);

test('units written as a sign or in Hindi each get their own question, and litres go in as millilitres', () => {
  register();
  const party = ledger.saveParty({ name: 'Ram' });
  const products = [['Pipe', '"'], ['Rice', 'बोरी'], ['Wire', 'बार'], ['Oil', 'litre'], ['Ghee', 'ml']].map(([name, unit]) => oneProduct({ name, unit }));
  save({ partyId: party.id, items: products.map((product) => itemOf(product, 10000, 1.234)) });
  const ask = () => ledger.accounts.gstReturn(APRIL, LATER);
  expect(ask().questions.map(({ key }) => key)).toEqual(['unit:"', 'unit:बोरी', 'unit:बार']);
  for (const [key, value] of [['unit:"', 'NOS'], ['unit:बोरी', 'BAG'], ['unit:बार', 'BDL']]) ledger.accounts.answer({ key, value });
  const { file, notes } = ask();
  expect(file.hsn.hsn_b2c.map(({ uqc, qty }) => [uqc, qty])).toEqual([['BAG', 1.23], ['BDL', 1.23], ['MLT', 1235.23], ['NOS', 1.23]]);
  expect(notes.join()).toContain('Litres are in the file as millilitres');
});

test('numbers made from dates need one answer, and a missing first number can be reported', () => {
  register();
  const party = ledger.saveParty({ name: 'Ram' });
  const items = [itemOf(oneProduct(), 10000)];
  for (const day of ['01', '04', '08', '12', '20']) save({ partyId: party.id, orderDate: `2026-04-${day}`, billNo: `INV202604${day}`, items });
  const own = ['2026-04-02', '2026-04-03'].map((orderDate) => save({ partyId: party.id, orderDate, items }));
  ledger.removeEntry(own[0].id);
  const ask = () => ledger.accounts.gstReturn(APRIL, LATER);
  expect(ask().questions.map(({ key }) => key).sort()).toEqual(['gap:26-27:26-27/1:26-27/1', 'series:042026:26-27:INV']);
  ledger.accounts.answer({ key: 'series:042026:26-27:INV', value: 'each' });
  expect(ask().questions).toHaveLength(6);
  ledger.accounts.answer({ key: 'series:042026:26-27:INV', value: 'unused' });
  ledger.accounts.answer({ key: 'gap:26-27:26-27/1:26-27/1', value: 'cancelled' });
  expect(ask().file.doc_issue.doc_det[0].docs).toContainEqual({ num: expect.any(Number), from: '26-27/1', to: '26-27/2', totnum: 2, cancel: 1, net_issue: 1 });
  ledger.saveSettings({ gstAnswers: 'not json' });
  expect(ask().file).toBeNull();
});

test('a deleted number after the last bill of the year is reported in March', () => {
  register();
  const party = ledger.saveParty({ name: 'Ram' });
  const items = [itemOf(oneProduct(), 10000)];
  save({ partyId: party.id, orderDate: '2027-02-20', items });
  ledger.removeEntry(save({ partyId: party.id, orderDate: '2027-02-21', items }).id);
  save({ partyId: party.id, orderDate: '2027-03-05', billNo: 'X1', items });
  ledger.accounts.answer({ key: 'gap:26-27:26-27/2:26-27/2', value: 'cancelled' });
  const docsOf = (range) => ledger.accounts.gstReturn(range, '2027-05-01').file.doc_issue.doc_det[0].docs;
  expect(docsOf({ from: '2027-02-01', to: '2027-02-28' })).toEqual([{ num: 1, from: '26-27/1', to: '26-27/1', totnum: 1, cancel: 0, net_issue: 1 }]);
  expect(docsOf({ from: '2027-03-01', to: '2027-03-31' })).toEqual([
    { num: 1, from: '26-27/2', to: '26-27/2', totnum: 1, cancel: 1, net_issue: 0 },
    { num: 2, from: 'X1', to: 'X1', totnum: 1, cancel: 0, net_issue: 1 },
  ]);
});
