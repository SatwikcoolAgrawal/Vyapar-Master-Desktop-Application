const fs = require('fs');
const path = require('path');
const { app, dialog } = require('electron');
const { STATES, stateTaxName } = require('../models/bill.mjs');
const { day, escapeHtml, money, printPdf } = require('./bills');
const { isoDate } = require('./periods');
const { writeXlsx } = require('./xlsx');

const METHODS = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', cheque: 'Cheque', other: 'Other' };
const BASIS = 'Made only from the bills and payments in Vyapar Master. Expenses, stock, cash and loans are not in it, so it is not a balance sheet and shows no profit.';
const ROWS_ON_SCREEN = 50;

const text = (title, width) => ({ title, width });
const date = (title) => ({ title, type: 'date', width: 13 });
const number = (title) => ({ title, type: 'number', width: 11 });
const amount = (title) => ({ title, type: 'money', width: 15 });

const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
const bold = (cells) => ({ cells, bold: true });
const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const stateName = (code) => STATES[code] ?? '';
const withTotal = (rows, total) => (rows.length ? [...rows, bold(total)] : []);

function registerPart(name, rows, { hasGst, business }) {
  const isSale = name === 'Sales register';
  const party = text(isSale ? 'Customer' : 'Supplier', 28);
  if (!hasGst) {
    const goods = (row) => row.totalPaise - row.loadingPaise;
    return {
      name,
      columns: [date('Date'), text('Bill number', 16), party, amount('Amount'), amount('Loading charge'), amount('Total')],
      rows: withTotal(
        rows.map((row) => [row.date, row.number, row.party, goods(row), row.loadingPaise, row.totalPaise]),
        ['', 'Total', '', sum(rows, 'totalPaise') - sum(rows, 'loadingPaise'), sum(rows, 'loadingPaise'), sum(rows, 'totalPaise')],
      ),
    };
  }
  const keys = ['taxablePaise', 'cgstPaise', 'sgstPaise', 'igstPaise', 'totalPaise', 'loadingPaise'];
  return {
    name,
    note: 'Taxable value and the taxes add up to the total. The loading charge is already in the taxable value.',
    columns: [
      date('Date'), text('Bill number', 16), party, text('GSTIN', 18), text(isSale ? 'Place of supply' : 'Supplied from', 18),
      amount('Taxable value'), amount('CGST'), amount(stateTaxName(business.state)), amount('IGST'), amount('Total'), amount('Loading charge'),
    ],
    rows: withTotal(
      rows.map((row) => [row.date, row.number, row.party, row.gstin, stateName(row.supplyState), ...keys.map((key) => row[key])]),
      ['', 'Total', '', '', '', ...keys.map((key) => sum(rows, key))],
    ),
  };
}

function paymentsPart(name, rows) {
  return {
    name,
    columns: [date('Date'), text(name === 'Payments received' ? 'Customer' : 'Supplier', 28), text('For bill', 16), text('Method', 14), text('Note', 28), amount('Amount')],
    rows: withTotal(
      rows.map((row) => [row.date, row.party, row.number, METHODS[row.method] ?? row.method, row.note, row.amountPaise]),
      ['', 'Total', '', '', '', sum(rows, 'amountPaise')],
    ),
  };
}

const ledgerLine = { sale: 'Sale', purchase: 'Purchase', payment: 'Payment' };
const BALANCE_NOTE = 'A balance without a minus is money the party owes you. A balance with a minus is money you owe the party.';

const balancesPart = (ledgers) => ({
  name: 'Balance of each party',
  note: BALANCE_NOTE,
  columns: [text('Party', 30), amount('Opening balance'), amount('Debit'), amount('Credit'), amount('Closing balance')],
  rows: withTotal(
    ledgers.map((row) => [row.party, row.openingPaise, row.debitPaise, row.creditPaise, row.closingPaise]),
    ['Total', ...['openingPaise', 'debitPaise', 'creditPaise', 'closingPaise'].map((key) => sum(ledgers, key))],
  ),
});

const ledgersPart = (ledgers, { from, to }) => ({
  name: 'Party ledgers',
  note: `${BALANCE_NOTE} Debit: goods you sold and money you paid. Credit: goods you bought and money you received.`,
  columns: [text('Party', 30), date('Date'), text('Entry', 22), text('Bill number', 16), amount('Debit'), amount('Credit'), amount('Balance')],
  rows: ledgers.flatMap(({ party, openingPaise, debitPaise, creditPaise, closingPaise, lines }) => [
    bold([party, from, 'Opening balance', '', '', '', openingPaise]),
    ...lines.map((line) => [
      party, line.date, line.kind === 'payment' ? `Payment, ${METHODS[line.method] ?? line.method}` : ledgerLine[line.kind], line.number, line.debitPaise || '', line.creditPaise || '', line.balancePaise,
    ]),
    bold([party, to, 'Closing balance', '', debitPaise, creditPaise, closingPaise]),
  ]),
});

const TAXES = ['taxablePaise', 'cgstPaise', 'sgstPaise', 'igstPaise'];
const taxColumns = ({ state }) => [amount('Taxable value'), amount('CGST'), amount(stateTaxName(state)), amount('IGST')];
const kindOf = (type, hasGstin) => `${type === 'sale' ? 'Customers' : 'Suppliers'} ${hasGstin ? 'with' : 'without'} a GSTIN`;
const percent = (rateBp) => `${rateBp / 100}%`;

const ratePart = (type, all, business) => {
  const rows = all.filter((row) => row.type === type);
  return {
    name: type === 'sale' ? 'GST on sales by rate' : 'GST on purchases by rate',
    note: type === 'sale' ? '' : 'This is the GST written on the bills of your suppliers. Your accountant decides how much of it you can use.',
    columns: [text(type === 'sale' ? 'Sold to' : 'Bought from', 28), text('GST rate', 10), ...taxColumns(business)],
    rows: withTotal(
      rows.map((row) => [kindOf(type, row.hasGstin), percent(row.gstRateBp), ...TAXES.map((key) => row[key])]),
      ['Total', '', ...TAXES.map((key) => sum(rows, key))],
    ),
  };
};

const hsnPart = (type, all, business) => {
  const rows = all.filter((row) => row.type === type);
  return {
    name: type === 'sale' ? 'GST on sales by HSN code' : 'GST on purchases by HSN',
    columns: [text(type === 'sale' ? 'Sold to' : 'Bought from', 28), text('HSN code', 11), text('Unit', 9), number('Quantity'), text('GST rate', 10), ...taxColumns(business)],
    rows: withTotal(
      rows.map((row) => [kindOf(type, row.hasGstin), row.hsn || 'No code', row.unit, row.quantity, percent(row.gstRateBp), ...TAXES.map((key) => row[key])]),
      ['Total', '', '', '', '', ...TAXES.map((key) => sum(rows, key))],
    ),
  };
};

function owedPart(type, all, { to }) {
  const rows = all.filter((row) => row.type === type);
  // Money paid for a bill that is dated after the period. Most shops never have it.
  const hasAdvance = rows.some((row) => row.advancePaise);
  const cells = (ages, advance, total) => [...ages, ...(hasAdvance ? [advance] : []), total];
  return {
    name: type === 'sale' ? 'What customers owe you' : 'What you owe suppliers',
    note: `As on ${day(to)}. The days count from the due date, or from the bill date when the bill has no due date.${hasAdvance ? ' Paid early is money for bills dated after this day.' : ''}`,
    columns: [text(type === 'sale' ? 'Customer' : 'Supplier', 28), ...['Not due', '1 to 30 days', '31 to 60 days', '61 to 90 days', 'Over 90 days', ...(hasAdvance ? ['Paid early'] : []), 'Total'].map(amount)],
    rows: withTotal(
      rows.map((row) => [row.party, ...cells(row.agesPaise, row.advancePaise, row.totalPaise)]),
      ['Total', ...cells([0, 1, 2, 3, 4].map((index) => rows.reduce((total, row) => total + row.agesPaise[index], 0)), sum(rows, 'advancePaise'), sum(rows, 'totalPaise'))],
    ),
  };
}

const MONTH_KEYS = ['salePaise', 'purchasePaise', 'receivedPaise', 'paidPaise'];
const monthsPart = (months) => ({
  name: 'Month by month',
  columns: [text('Month', 18), amount('Sales'), amount('Purchases'), amount('Money received'), amount('Money paid')],
  rows: withTotal(
    months.map((row) => [monthName.format(new Date(`${row.month}-01T00:00:00Z`)), ...MONTH_KEYS.map((key) => row[key])]),
    ['Total', ...MONTH_KEYS.map((key) => sum(months, key))],
  ),
});

const missingPart = (gaps) => ({
  name: 'Missing bill numbers',
  note: 'Numbers of sale bills that are not in the app, because the bill was deleted or the number was skipped.',
  columns: [text('From', 18), text('To', 18), number('How many')],
  rows: gaps.map(({ first, last, count }) => [first, last, count]),
});

// Every table once. The screen, the PDF and the Excel file all show these, so they can never differ.
function partsOf(accounts) {
  const { period, business, hasGst, sales, purchases, payments, ledgers, gstByRate, gstByHsn, owed, months, missingNumbers } = accounts;
  return [
    monthsPart(months),
    registerPart('Sales register', sales, accounts),
    registerPart('Purchase register', purchases, accounts),
    paymentsPart('Payments received', payments.filter(({ type }) => type === 'sale')),
    paymentsPart('Payments made', payments.filter(({ type }) => type === 'purchase')),
    owedPart('sale', owed, period),
    owedPart('purchase', owed, period),
    balancesPart(ledgers),
    ledgersPart(ledgers, period),
    ...(hasGst ? ['sale', 'purchase'].flatMap((type) => [ratePart(type, gstByRate, business), hsnPart(type, gstByHsn, business)]) : []),
    missingPart(missingNumbers),
  ];
}

const owedTotal = (owed, type) => sum(owed.filter((row) => row.type === type), 'totalPaise');

const summaryOf = ({ sales, purchases, payments, owed }) => ({
  salePaise: sum(sales, 'totalPaise'),
  saleCount: sales.length,
  purchasePaise: sum(purchases, 'totalPaise'),
  purchaseCount: purchases.length,
  receivedPaise: sum(payments.filter(({ type }) => type === 'sale'), 'amountPaise'),
  paidPaise: sum(payments.filter(({ type }) => type === 'purchase'), 'amountPaise'),
  receivablePaise: owedTotal(owed, 'sale'),
  payablePaise: owedTotal(owed, 'purchase'),
});

const periodLine = ({ from, to }) => `${day(from)} to ${day(to)}`;

const toRupees = (columns) => (row) => {
  const cells = (row.cells ?? row).map((value, index) => (columns[index].type === 'money' && value !== '' ? value / 100 : value));
  return row.bold ? bold(cells) : cells;
};

function workbookOf(accounts) {
  const { business, period, hasGst } = accounts;
  const about = [business.name, hasGst && business.gstin && `GSTIN ${business.gstin}`, periodLine(period), BASIS].filter(Boolean);
  return writeXlsx(partsOf(accounts).map(({ name, note, columns, rows }) => ({ name, heading: [name, ...about, ...(note ? [note] : [])], columns, rows: rows.map(toRupees(columns)) })));
}

const PRINTED = { money, date: day, number: (value) => value.toLocaleString('en-IN', { maximumFractionDigits: 3 }) };
const isAmount = ({ type }) => type === 'money' || type === 'number';
const printed = (value, { type }) => (value === '' ? '' : escapeHtml((PRINTED[type] ?? String)(value)));

function partHtml({ name, note, columns, rows }) {
  const align = columns.map((column) => (isAmount(column) ? ' class="amount"' : ''));
  const wide = sum(columns, 'width');
  const head = columns.map(({ title, width }, index) => `<th${align[index]} style="width:${((width / wide) * 100).toFixed(2)}%">${escapeHtml(title)}</th>`).join('');
  const body = rows.map((row) => `<tr${row.bold ? ' class="total"' : ''}>${(row.cells ?? row).map((value, index) => `<td${align[index]}>${printed(value, columns[index])}</td>`).join('')}</tr>`).join('\n');
  return `<section><h2>${escapeHtml(name)}</h2>${note ? `<p>${escapeHtml(note)}</p>` : ''}${rows.length ? `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>` : '<p>Nothing in this period.</p>'}</section>`;
}

const FONT = "'Helvetica Neue', 'Segoe UI', Arial, 'Noto Sans', sans-serif";

function accountsHtml(accounts) {
  const { business, period } = accounts;
  return `<!doctype html>
<html lang="en-IN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Accounts</title>
<style>
  @page { size: A4 landscape; margin: 20mm 12mm 15mm; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font: 8.5pt/1.4 ${FONT}; color: #000; font-variant-numeric: lining-nums tabular-nums; overflow-wrap: anywhere; }
  h1 { font-size: 17pt; line-height: 1.2; }
  h2 { font-size: 12pt; margin: 8mm 0 1mm; break-after: avoid; }
  h2 + p { margin-bottom: 2mm; color: #444; break-after: avoid; }
  table { width: 100%; table-layout: fixed; border-collapse: collapse; }
  thead { display: table-header-group; }
  th { text-align: left; vertical-align: bottom; font-weight: 600; border-bottom: 0.75pt solid #000; padding: 1mm 0; overflow-wrap: normal; }
  td { vertical-align: top; border-bottom: 0.35pt solid #ccc; padding: 1mm 0; }
  th + th, td + td { padding-left: 4mm; }
  .amount { text-align: right; }
  td.amount { white-space: nowrap; }
  tr { break-inside: avoid; }
  .total td { font-weight: 700; border-bottom: 0.75pt solid #000; }
</style></head>
<body><h1>Accounts from bills</h1><p>${escapeHtml(business.address)}</p><p>${periodLine(period)}</p><p>${BASIS}</p>
${partsOf(accounts).map(partHtml).join('\n')}
</body></html>`;
}

// The printer repeats this on every page and does not see the styles of the page.
function pageMarks({ business, period, hasGst }) {
  const style = `width:100%;padding:0 12mm;font:8pt ${FONT.replaceAll("'", '')};color:#444;display:flex;justify-content:space-between`;
  const owner = [business.name, hasGst && business.gstin && `GSTIN ${business.gstin}`].filter(Boolean).join(' · ');
  return {
    displayHeaderFooter: true,
    headerTemplate: `<div style="${style}"><span>${escapeHtml(owner)}</span><span>${periodLine(period)}</span></div>`,
    footerTemplate: `<div style="${style}"><span>From bills and payments only</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
  };
}

const FILE_TYPES = { pdf: 'PDF', xlsx: 'Excel', json: 'GST return' };

function createAccountsFiles({ ledger, getWindow, now = () => isoDate(new Date()) }) {
  // A period that is still running ends today, so nothing is shown as late before its time.
  function read({ from, to }) {
    const today = now();
    if (from > today) throw new Error('This period has not started yet. Choose an earlier one.');
    return ledger.accounts.between({ from, to: to > today ? today : to });
  }

  function view(range) {
    const accounts = read(range);
    const parts = partsOf(accounts).map(({ rows, ...part }) => ({ ...part, count: rows.length, rows: rows.slice(0, ROWS_ON_SCREEN) }));
    const gstReturn = ledger.accounts.gstReturn(range, now());
    return {
      period: accounts.period,
      basis: BASIS,
      summary: summaryOf(accounts),
      parts,
      gstReturn: gstReturn && { ...gstReturn, file: undefined, ready: Boolean(gstReturn.file) },
    };
  }

  async function save(name, extension, make) {
    const { canceled, filePath } = await dialog.showSaveDialog(getWindow(), {
      defaultPath: path.join(app.getPath('documents'), `${name}.${extension}`),
      filters: [{ name: FILE_TYPES[extension], extensions: [extension] }],
    });
    if (canceled) return { saved: false };
    await fs.promises.writeFile(filePath, await make());
    return { saved: true, path: filePath };
  }

  function readNamed(range) {
    const accounts = read(range);
    if (!accounts.business.name) throw new Error('Add your business name in Business details first, so it stands on the accounts.');
    return accounts;
  }

  const nameOf = ({ from, to }) => `Accounts-${from}-to-${to}`;

  function savePdf(range) {
    const accounts = readNamed(range);
    return save(nameOf(accounts.period), 'pdf', () => printPdf(accountsHtml(accounts), pageMarks(accounts)));
  }

  function saveExcel(range) {
    const accounts = readNamed(range);
    return save(nameOf(accounts.period), 'xlsx', () => workbookOf(accounts));
  }

  function saveReturn(range) {
    const { file, unavailable } = ledger.accounts.gstReturn(range, now()) ?? { unavailable: 'Add your GSTIN in Business details first.' };
    if (!file) throw new Error(unavailable ?? 'Put the points in the list right first. Then save the file.');
    return save(`GSTR1-${file.gstin}-${file.fp}`, 'json', () => JSON.stringify(file));
  }

  return { view, savePdf, saveExcel, saveReturn, answer: ledger.accounts.answer };
}

module.exports = { accountsHtml, createAccountsFiles, pageMarks, partsOf, workbookOf };
