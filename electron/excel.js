const { z, party, product, entry, payment } = require('../models/validation');
const { billTotals, financialYear, isInterstate, STATES } = require('../models/bill.mjs');
const { NO_RESULT, writeXlsx } = require('./xlsx');

const MAX_BILLS = 5000;
const MAX_ROWS = 50000;
const MAX_LISTED = 200;

const rupees = (paise) => paise / 100;
const TYPES = { sale: 'Sale', purchase: 'Purchase' };
const dayFirst = (date) => date.split('-').reverse().join('-');

function allEntries(ledger, filter) {
  const limit = 200;
  const rows = [];
  for (let offset = 0; ; offset += limit) {
    const page = ledger.listEntries({ ...filter, limit, offset }).rows;
    rows.push(...page);
    if (page.length < limit) return rows;
  }
}

// One list of columns per sheet, used to write the export and the template and to read them back.
// kind says how a cell is read. A column without a key is only information and is not read.
const column = (key, title, kind = 'text', options = {}) => ({ key, title, kind, ...options });
const info = (title, type = 'text') => ({ title, type });
const SHEETS = {
  Parties: [
    column('name', 'Name', 'text', { width: 30, required: true }),
    column('phone', 'Phone'),
    column('address', 'Address', 'text', { width: 30 }),
    column('gstin', 'GSTIN', 'text', { width: 18 }),
    column('state', 'State', 'state', { width: 18 }),
    info('They owe you', 'money'),
    info('You owe them', 'money'),
  ],
  Products: [
    column('name', 'Name', 'text', { width: 30, required: true }),
    column('unit', 'Unit'),
    column('unitPricePaise', 'Rate', 'money', { required: true }),
    column('hsn', 'HSN'),
    column('gstRateBp', 'GST %', 'percent'),
  ],
  Bills: [
    column('ref', 'Ref', 'text', { width: 8, required: true }),
    column('type', 'Type', 'type', { required: true }),
    column('billNo', 'Bill No'),
    column('orderDate', 'Date', 'date', { required: true }),
    column('partyName', 'Party', 'text', { width: 30, required: true }),
    column('supplyState', 'State', 'state', { width: 18 }),
    column('productName', 'Product', 'text', { width: 30, required: true }),
    column('quantity', 'Quantity', 'number', { required: true }),
    column('unit', 'Unit'),
    column('unitPricePaise', 'Rate', 'money', { required: true }),
    column('gstRateBp', 'GST %', 'percent'),
    column('loadingChargePaise', 'Loading Charge', 'money'),
    column('dueDate', 'Due Date', 'date'),
    column('dispatchDate', 'Dispatch Date', 'date'),
    column('deliveryLocation', 'Delivery Location'),
    column('contactName', 'Contact Name'),
    column('contactPhone', 'Contact Phone'),
    column('notes', 'Notes', 'text', { width: 30 }),
    column('hsn', 'HSN'),
    info('Taxable Value', 'money'),
    info('CGST', 'money'),
    info('SGST or UTGST', 'money'),
    info('IGST', 'money'),
    column('totalPaise', 'Total', 'money'),
    info('Paid', 'money'),
    info('Balance', 'money'),
  ],
  Payments: [
    column('ref', 'Ref', 'text', { width: 8, required: true }),
    column('partyName', 'Party', 'text', { width: 30 }),
    column('billNo', 'Bill No'),
    column('paidOn', 'Paid On', 'date', { required: true }),
    column('amountPaise', 'Amount', 'money', { required: true }),
    column('method', 'Method'),
    column('note', 'Note', 'text', { width: 30 }),
  ],
};

const TYPE_OF_KIND = { money: 'money', number: 'number', percent: 'number', date: 'date' };
const sheetOf = (name, rows) => ({
  name,
  columns: SHEETS[name].map(({ title, width, type, kind }) => ({ title, width, type: type ?? TYPE_OF_KIND[kind] ?? 'text' })),
  rows: rows.map((values) => SHEETS[name].map(({ key, title }) => values[key ?? title] ?? '')),
});

function billRows(bill) {
  const shared = {
    ref: String(bill.id),
    type: TYPES[bill.type],
    billNo: bill.billNo,
    orderDate: bill.orderDate,
    partyName: bill.partyName,
    supplyState: STATES[bill.supplyState] ?? '',
    dueDate: bill.dueDate,
    dispatchDate: bill.dispatchDate,
    deliveryLocation: bill.deliveryLocation,
    contactName: bill.contactName,
    contactPhone: bill.contactPhone,
    notes: bill.notes,
  };
  // Amounts for the whole bill are only on its first line, so adding up a column never counts a bill twice.
  const whole = { loadingChargePaise: rupees(bill.loadingChargePaise), totalPaise: rupees(bill.totalPaise), Paid: rupees(bill.paidPaise), Balance: rupees(bill.balancePaise) };
  return bill.items.map((item, index) => ({
    ...shared,
    ...(index === 0 && whole),
    productName: item.productName,
    quantity: item.quantity,
    unit: item.unit,
    unitPricePaise: rupees(item.unitPricePaise),
    gstRateBp: item.gstRateBp / 100,
    hsn: item.hsn,
    'Taxable Value': rupees(item.taxablePaise),
    CGST: bill.interstate ? 0 : rupees(item.taxPaise / 2),
    'SGST or UTGST': bill.interstate ? 0 : rupees(item.taxPaise / 2),
    IGST: bill.interstate ? rupees(item.taxPaise) : 0,
  }));
}

function exportWorkbook(ledger) {
  const bills = allEntries(ledger).reverse();
  const byId = new Map(bills.map((bill) => [bill.id, bill]));
  const parties = ledger.listParties().map((row) => ({ ...row, state: STATES[row.state] ?? '', 'They owe you': rupees(row.receivablePaise), 'You owe them': rupees(row.payablePaise) }));
  const products = ledger.listProducts().map((row) => ({ ...row, unitPricePaise: rupees(row.unitPricePaise), gstRateBp: row.gstRateBp / 100 }));
  const payments = ledger.listPayments().map((row) => {
    const bill = byId.get(row.entryId);
    return { ...row, ref: String(row.entryId), partyName: bill.partyName, billNo: bill.billNo, amountPaise: rupees(row.amountPaise) };
  });
  const data = writeXlsx([sheetOf('Parties', parties), sheetOf('Products', products), sheetOf('Bills', bills.flatMap(billRows)), sheetOf('Payments', payments)]);
  return { data, count: bills.length };
}

const EXAMPLE = 'Example:';
const HOW_TO = 'How to fill';
const INSTRUCTIONS = [
  'Fill the sheets you need and leave the others empty. Do not rename the sheets or the column titles.',
  'The rows that start with "Example:" show how to fill. They are never added, and you can delete them.',
  'Dates: day-month-year, for example 05-04-2026. Money: rupees, for example 1250.50.',
  'Parties: customers and suppliers. Products: what you sell or buy, with the rate for one unit.',
  'Bills: one row for each product on a bill. Give all rows of one bill the same Ref, for example 1, 2, 3.',
  'Type is Sale or Purchase. Fill Date, Party, Bill No and Loading Charge on the first row of a bill.',
  'A sale without a Bill No gets the next number. GST % is a number such as 5 or 18.',
  'Payments: money received or paid for a bill. Ref is the Ref of that bill. Method is cash, upi, bank, cheque or other.',
  'In the app, choose "Import from Excel". You see everything that will be added before anything is saved.',
];

function templateWorkbook() {
  const example = { name: `${EXAMPLE} Ram Traders`, productName: `${EXAMPLE} Cement`, partyName: `${EXAMPLE} Ram Traders` };
  return writeXlsx([
    { name: HOW_TO, columns: [{ title: 'Instructions', width: 110 }], rows: INSTRUCTIONS.map((line) => [line]) },
    sheetOf('Parties', [{ name: example.name, phone: '9876543210', address: 'Main Road, Jaipur' }]),
    sheetOf('Products', [{ name: example.productName, unit: 'bag', unitPricePaise: 350, gstRateBp: 0 }]),
    sheetOf('Bills', [{ ref: '1', type: 'Sale', orderDate: '2026-04-05', partyName: example.partyName, productName: example.productName, quantity: 10, unit: 'bag', unitPricePaise: 350 }]),
    sheetOf('Payments', [{ ref: '1', partyName: example.partyName, paidOn: '2026-04-10', amountPaise: 500, method: 'cash' }]),
  ]);
}

const fold = (text) => String(text).trim().toLowerCase();
const STATE_BY_NAME = new Map(Object.entries(STATES).flatMap(([code, name]) => [[fold(name), code], [code, code]]));
const FORMULA_ERROR = /^#(DIV\/0!|N\/A|NAME\?|NULL!|NUM!|REF!|VALUE!|SPILL!|CALC!)$/;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

class CellError extends Error {}

function toNumber(value) {
  const text = typeof value === 'number' ? value : String(value).replace(/[₹,\s]|^rs\.?/gi, '');
  const number = Number(text);
  if (text === '' || !Number.isFinite(number)) throw new CellError('is not a number');
  return number;
}

// Hundredths as a whole number. Anything finer is refused and never rounded away.
function hundredths(number) {
  const value = Math.round(number * 100);
  if (Math.abs(number * 100 - value) > 1e-4) throw new CellError('has more than 2 digits after the point');
  return value;
}

function toDate(value, excelDate) {
  if (typeof value === 'number') return excelDate(value);
  const text = String(value).trim();
  const iso = /^\d{4}-\d\d-\d\d$/.exec(text);
  const indian = /^(\d{1,2})[-/. ](\d{1,2}|[A-Za-z]{3})[-/. ](\d{4})$/.exec(text);
  let result = iso?.[0];
  if (indian) {
    const month = Number(indian[2]) || MONTHS.indexOf(indian[2].toLowerCase()) + 1;
    result = `${indian[3]}-${String(month).padStart(2, '0')}-${indian[1].padStart(2, '0')}`;
  }
  if (!result || !z.iso.date().safeParse(result).success) throw new CellError('is not a date. Type it as day-month-year, for example 05-04-2026');
  return result;
}

const READERS = {
  text: (value) => String(value).trim(),
  number: toNumber,
  money: (value) => hundredths(toNumber(value)),
  // 18 means 18%, which is 1800 basis points.
  percent: (value) => hundredths(toNumber(String(value).replace('%', ''))),
  date: toDate,
  state: (value) => {
    const code = STATE_BY_NAME.get(fold(value).padStart(2, '0'));
    if (!code) throw new CellError('is not a state from the list');
    return code;
  },
  type: (value) => {
    const type = Object.keys(TYPES).find((key) => key === fold(value));
    if (!type) throw new CellError('must be Sale or Purchase');
    return type;
  },
};

// Turns the sheets into typed records. A record with a problem is marked bad and is not saved.
function readBook({ sheets, toDate: excelDate }) {
  const problems = [];
  const book = Object.fromEntries(Object.keys(SHEETS).map((name) => [name, []]));
  const found = new Set();
  for (const { name, rows } of sheets) {
    const sheet = Object.keys(SHEETS).find((key) => fold(key) === fold(name));
    const report = (row, title, message) => problems.push({ sheet: name, row, column: title, message });
    if (!sheet) {
      if (fold(name) !== fold(HOW_TO) && rows.length) report(1, '', 'This sheet is not read. Name it Parties, Products, Bills or Payments, or remove it.');
      continue;
    }
    if (found.has(sheet)) report(1, '', 'There are two sheets with this name');
    found.add(sheet);
    if (!rows.length) continue;
    const [header, ...data] = rows;
    if (data.length > MAX_ROWS) {
      report(header.number, '', `This sheet has more than ${MAX_ROWS} rows. Split the file into smaller files.`);
      continue;
    }
    const columns = header.cells.map((title) => SHEETS[sheet].find((item) => fold(item.title) === fold(title)));
    columns.forEach((item, index) => {
      if (!item && header.cells[index] !== '') report(header.number, String(header.cells[index]), 'This column is not one the app reads. Remove it or correct its title.');
      if (item && columns.indexOf(item) !== index) report(header.number, item.title, 'This column is there twice');
    });
    const missing = SHEETS[sheet].filter((item) => item.required && !columns.includes(item));
    missing.forEach((item) => report(header.number, item.title, 'This column is missing'));
    if (missing.length) continue;
    for (const { number, cells } of data) {
      const record = { sheet: name, row: number, values: {}, bad: false };
      cells.forEach((value, index) => {
        const item = columns[index];
        if (!item?.key || String(value).trim() === '') return;
        try {
          if (value === NO_RESULT) throw new CellError('is a formula without a result. Open the file in Excel, save it and choose it again');
          if (typeof value === 'boolean' || FORMULA_ERROR.test(value)) throw new CellError('has a formula error or a true/false value');
          record.values[item.key] = READERS[item.kind](value, excelDate);
        } catch (error) {
          if (!(error instanceof CellError)) throw error;
          record.bad = true;
          report(number, item.title, `"${String(value).slice(0, 40)}" ${error.message}`);
        }
      });
      if (Object.keys(record.values).length || record.bad) book[sheet].push(record);
    }
  }
  if (!found.size) problems.push({ sheet: '', row: 1, column: '', message: 'There is no sheet named Parties, Products or Bills in this file. Start from the template.' });
  return { ...book, problems };
}

// The rows of one bill share a Ref. The details of the bill are taken from its first row.
function groupBills(records, report) {
  const bills = new Map();
  for (const record of records) {
    const { ref } = record.values;
    if (!ref) {
      if (!record.bad) report(record, 'Ref', 'Give the rows of each bill the same Ref, for example 1');
      continue;
    }
    const bill = bills.get(ref);
    if (!bill) {
      bills.set(ref, { ref, first: record, lines: [record], bad: record.bad });
      continue;
    }
    bill.lines.push(record);
    bill.bad ||= record.bad;
    for (const { key, title } of SHEETS.Bills) {
      const value = record.values[key];
      if (['type', 'billNo', 'orderDate', 'partyName', 'supplyState', 'loadingChargePaise', 'dueDate'].includes(key) && value !== undefined && value !== bill.first.values[key]) {
        report(record, title, `This differs from the first row of bill ${ref} (row ${bill.first.row})`);
        bill.bad = true;
      }
    }
  }
  return bills;
}

const itemsKey = (items) => items.map((item) => `${fold(item.productName)}|${item.quantity}|${item.unitPricePaise}`).sort().join('\n');

// Saves every record that is not in the ledger yet. Must run inside ledger.transaction, which the caller rolls back to only look.
function importInto(ledger, book) {
  const added = [];
  const skipped = [];
  const problems = [...book.problems];
  const report = (record, title, message) => problems.push({ sheet: record.sheet, row: record.row, column: title, message });
  const note = (list, record, what, why) => list.push({ sheet: record.sheet, row: record.row, what, ...(why && { why }) });
  const titleOf = (sheet, key) => SHEETS[sheet].find((item) => item.key === key)?.title ?? '';

  const check = (schema, input, record, sheet) => {
    const result = schema.safeParse(input);
    if (result.success) return result.data;
    const [{ path, message }] = result.error.issues;
    const line = path[0] === 'items' && typeof path[1] === 'number' ? record.lines[path[1]] : record;
    report(line.first ?? line, titleOf(sheet, path.at(-1)), message);
    return null;
  };

  // Thrown when the problem is already in the list.
  const REPORTED = Symbol('reported');

  // One record is saved whole or not at all, and its problem is listed with the others.
  const attempt = (record, save) => {
    const marks = [added.length, skipped.length];
    try {
      return ledger.transaction(save);
    } catch (error) {
      // After a full disk or a read error SQLite may have ended the whole import, so the next row would be saved for good.
      const code = error.code ?? error.cause?.code;
      if (/^SQLITE_(?!CONSTRAINT)/.test(code)) throw new Error('The import stopped and nothing was saved. Check that the disk has space, then try again.', { cause: error });
      [added.length, skipped.length] = marks;
      if (error !== REPORTED) report(record, '', error.message);
      return null;
    }
  };

  const named = (list) => new Map(list.map((row) => [fold(row.name), row]));
  const parties = named(ledger.listParties());
  const products = named(ledger.listProducts());
  // Taken before anything is added, so only what was in the ledger counts as already there.
  const existing = allEntries(ledger);
  const taken = new Set();
  const paymentsOf = Map.groupBy(ledger.listPayments(), (row) => row.entryId);

  function addNamed(known, save, record, values, label) {
    const row = save(values);
    known.set(fold(row.name), row);
    note(added, record, `${label} ${row.name}`);
    return row;
  }

  for (const [sheet, known, schema, save, label] of [
    ['Parties', parties, party, ledger.saveParty, 'Party'],
    ['Products', products, product, ledger.saveProduct, 'Product'],
  ]) {
    for (const record of book[sheet]) {
      const { name = '' } = record.values;
      if (record.bad) continue;
      if (name.startsWith(EXAMPLE)) note(skipped, record, name, 'the example row');
      else if (known.has(fold(name))) note(skipped, record, `${label} ${name}`, 'already in the ledger, left as it is');
      else {
        const values = check(schema, record.values, record, sheet);
        if (values) attempt(record, () => addNamed(known, save, record, values, label));
      }
    }
  }

  const bills = groupBills(book.Bills, report);
  if (bills.size > MAX_BILLS) {
    problems.push({ sheet: 'Bills', row: 1, column: '', message: `One file can have ${MAX_BILLS} bills at most. Split it into smaller files.` });
    return { added, skipped, problems };
  }
  const businessState = ledger.getSettings().businessState ?? '';

  function findExisting({ type, billNo = '', orderDate, partyName }, items, totalPaise) {
    const same = (row) => row.type === type && fold(row.partyName) === fold(partyName) && row.totalPaise === totalPaise && row.orderDate === orderDate;
    const free = existing.filter((row) => !taken.has(row.id));
    const year = (number, date) => /^(\d\d-\d\d)\/\d+$/.exec(number)?.[1] ?? financialYear(date);
    const numbered = billNo && free.filter((row) => row.type === type && row.billNo === billNo && year(row.billNo, row.orderDate) === year(billNo, orderDate) && (type === 'sale' || fold(row.partyName) === fold(partyName)));
    if (numbered) {
      const match = numbered.find(same);
      if (match) return { match };
      return numbered.length ? { clash: `Bill number ${billNo} is already in the ledger with a different party, date or amount` } : {};
    }
    return { match: free.find((row) => same(row) && itemsKey(row.items) === itemsKey(items)) };
  }

  const toPay = new Map();
  // Numbered sales go first, so a sale without a number is never given a number that a later row holds.
  // shortcut: 5,000 bills without numbers block the app for about 20 seconds; move to a worker if that bites.
  const ordered = [...bills.values()].sort((a, b) => !a.first.values.billNo - !b.first.values.billNo);
  for (const bill of ordered) {
    const { first, lines } = bill;
    const values = first.values;
    if (values.partyName?.startsWith(EXAMPLE)) {
      note(skipped, first, `Bill ${bill.ref}`, 'the example row');
      toPay.set(bill.ref, null);
      continue;
    }
    const absent = ['type', 'orderDate', 'partyName'].find((key) => values[key] === undefined);
    const gap = lines.flatMap((line) => ['productName', 'quantity', 'unitPricePaise'].filter((key) => line.values[key] === undefined).map((key) => [line, key]))[0];
    if (!bill.bad && (absent || gap)) {
      const [line, key] = absent ? [first, absent] : gap;
      report(line, titleOf('Bills', key), 'This cell is empty');
      bill.bad = true;
    }
    if (bill.bad) {
      toPay.set(bill.ref, null);
      continue;
    }
    const items = lines.map((line) => ({ gstRateBp: 0, ...line.values }));
    const loadingChargePaise = values.loadingChargePaise ?? 0;
    const interstate = isInterstate(businessState, values.supplyState || parties.get(fold(values.partyName))?.state || businessState);
    const totalPaise = values.totalPaise ?? billTotals({ items, loadingChargePaise, interstate }).totalPaise;
    const label = `${TYPES[values.type]} ${values.billNo || `(Ref ${bill.ref})`}, ${values.partyName}, ${dayFirst(values.orderDate)}`;
    const { match, clash } = findExisting(values, items, totalPaise);
    if (clash) {
      report(first, 'Bill No', clash);
      toPay.set(bill.ref, null);
      continue;
    }
    if (match) {
      taken.add(match.id);
      note(skipped, first, label, 'already in the ledger');
      toPay.set(bill.ref, { id: match.id, partyName: match.partyName, billNo: match.billNo, known: [...(paymentsOf.get(match.id) ?? [])] });
      continue;
    }
    const saved = attempt(first, () => {
      const found = parties.get(fold(values.partyName));
      const partyInput = found ? null : check(party, { name: values.partyName }, first, 'Parties');
      if (!found && !partyInput) throw REPORTED;
      const partyId = (found ?? addNamed(parties, ledger.saveParty, first, partyInput, 'Party')).id;
      const rows = lines.map((line, index) => {
        const item = items[index];
        let row = products.get(fold(item.productName));
        if (!row) {
          const input = check(product, { name: item.productName, unit: item.unit, unitPricePaise: item.unitPricePaise, gstRateBp: item.gstRateBp, hsn: item.hsn }, line, 'Products');
          if (!input) throw REPORTED;
          row = addNamed(products, ledger.saveProduct, line, input, 'Product');
        } else if (item.unit && fold(item.unit) !== fold(row.unit)) {
          throw new Error(`Row ${line.row}: ${row.name} is counted in ${row.unit} in the ledger, not in ${item.unit}`);
        }
        return { productId: row.id, quantity: item.quantity, unitPricePaise: item.unitPricePaise, gstRateBp: item.gstRateBp };
      });
      const input = check(entry, { ...values, partyId, items: rows, loadingChargePaise }, { ...first, lines }, 'Bills');
      if (!input) throw REPORTED;
      const row = ledger.saveEntry(input);
      if (row.totalPaise !== totalPaise) {
        throw new Error(`The total in the file is ${rupees(totalPaise)}, but the products, loading charge and GST add up to ${rupees(row.totalPaise)}`);
      }
      note(added, first, `${label}, ₹${rupees(row.totalPaise)}${input.type === 'sale' && !input.billNo ? `, gets number ${row.billNo}` : ''}`);
      return row;
    });
    // The party and products of a bill that failed were rolled back with it.
    if (!saved) {
      for (const [known, list] of [[parties, ledger.listParties()], [products, ledger.listProducts()]]) {
        known.clear();
        for (const row of list) known.set(fold(row.name), row);
      }
    }
    toPay.set(bill.ref, saved && { id: saved.id, partyName: saved.partyName, billNo: saved.billNo, known: [] });
  }

  for (const record of book.Payments) {
    const { ref, partyName, billNo, ...values } = record.values;
    if (record.bad) continue;
    if (!toPay.has(ref)) {
      report(record, 'Ref', 'No bill on the Bills sheet has this Ref');
      continue;
    }
    const bill = toPay.get(ref);
    if (partyName?.startsWith(EXAMPLE)) note(skipped, record, `Payment for bill ${ref}`, 'the example row');
    // A bill with a problem already has its own message.
    if (!bill || partyName?.startsWith(EXAMPLE)) continue;
    if (partyName && fold(partyName) !== fold(bill.partyName)) {
      report(record, 'Party', `Bill ${ref} belongs to another party`);
      continue;
    }
    const input = check(payment, { ...values, method: values.method ? fold(values.method) : undefined, entryId: bill.id }, record, 'Payments');
    if (!input) continue;
    const what = `Payment of ₹${rupees(input.amountPaise)} on ${dayFirst(input.paidOn)}, ${bill.partyName}`;
    const at = bill.known.findIndex((row) => row.paidOn === input.paidOn && row.amountPaise === input.amountPaise && row.method === input.method);
    if (at >= 0) {
      bill.known.splice(at, 1);
      note(skipped, record, what, 'already in the ledger');
    } else {
      attempt(record, () => {
        ledger.addPayment(input);
        note(added, record, what);
      });
    }
  }
  return { added, skipped, problems };
}

const LOOK_ONLY = Symbol('look only');

// What importing would do. Nothing stays in the ledger.
function previewImport(ledger, book) {
  let result;
  try {
    ledger.transaction(() => {
      result = importInto(ledger, book);
      throw LOOK_ONLY;
    });
  } catch (error) {
    if (error !== LOOK_ONLY) throw error;
  }
  return result;
}

// All or nothing, and only if it still does exactly what was shown.
function commitImport(ledger, book, shown) {
  return ledger.transaction(() => {
    const result = importInto(ledger, book);
    if (result.problems.length || JSON.stringify(result) !== JSON.stringify(shown)) {
      throw new Error('Nothing was added, because the ledger changed after the file was checked. Choose the file again.');
    }
    return result;
  });
}

const summarise = ({ added, skipped, problems }) => ({
  addedCount: added.length,
  skippedCount: skipped.length,
  problemCount: problems.length,
  added: added.slice(0, MAX_LISTED),
  skipped: skipped.slice(0, MAX_LISTED),
  problems: problems.slice(0, MAX_LISTED),
});

module.exports = { allEntries, exportWorkbook, templateWorkbook, readBook, previewImport, commitImport, summarise };
