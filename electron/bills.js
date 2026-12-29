const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, dialog, session } = require('electron');
const { STATES, stateTaxName } = require('../models/bill.mjs');

const METHODS = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', cheque: 'Cheque', other: 'Other' };
const TITLES = { sale: 'Bill', purchase: 'Purchase order' };

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const quantities = new Intl.NumberFormat('en-IN', { maximumSignificantDigits: 15 });
const dates = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

const money = (paise) => rupees.format(paise / 100);
const day = (date) => dates.format(new Date(`${date}T00:00:00Z`));
const quantityOf = ({ quantity, unit }) => `${quantities.format(quantity)} ${unit}`;
const percent = (rateBp) => `${rateBp / 100}%`;

// A registered seller gives a bill of supply when nothing on it carries GST.
function kindOf({ type, taxPaise, issued }) {
  if (type === 'sale' && taxPaise) return 'Tax invoice';
  return type === 'sale' && issued.businessGstin ? 'Bill of supply' : TITLES[type];
}

const numberOf = ({ type, billNo, id }) => (type === 'sale' && billNo) || String(id);
const titleOf = (entry) => `${kindOf(entry)} No. ${numberOf(entry)}`;
const fileNameOf = (entry) => `${kindOf(entry)}-${numberOf(entry)}.pdf`.replace(/[ /]/g, '-');
const goodsOf = ({ totalPaise, taxPaise, loadingChargePaise }) => totalPaise - taxPaise - loadingChargePaise;

const ONES = [
  '', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = [[1e7, 'crore'], [1e5, 'lakh'], [1e3, 'thousand'], [100, 'hundred']];

function numberInWords(number) {
  if (number < 20) return ONES[number];
  if (number < 100) return [TENS[Math.floor(number / 10)], ONES[number % 10]].filter(Boolean).join('-');
  const [size, name] = SCALES.find(([scale]) => number >= scale);
  return `${numberInWords(Math.floor(number / size))} ${name} ${numberInWords(number % size)}`.trim();
}

function amountInWords(paise) {
  const whole = numberInWords(Math.floor(paise / 100)) || 'zero';
  const rest = paise % 100;
  return `Rupees ${whole}${rest ? ` and ${numberInWords(rest)} paise` : ''} only`;
}

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ENTITIES[character]);

const STYLE = `
  @page { size: A4; margin: 16mm 17mm; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font: 10pt/1.45 'Helvetica Neue', 'Segoe UI', Arial, 'Noto Sans', sans-serif; color: #000; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  header { display: flex; justify-content: space-between; align-items: flex-end; gap: 12mm; padding-bottom: 5mm; border-bottom: 2.5pt solid #7E1621; }
  h1 { font-size: 21pt; line-height: 1.15; font-weight: 700; letter-spacing: -0.01em; }
  header p { max-width: 105mm; }
  h1 + p { margin-top: 2mm; }
  .title { flex: none; text-align: right; }
  .title strong { display: block; font-size: 15pt; line-height: 1.2; color: #7E1621; }
  h2 { font-size: 8.5pt; font-weight: 600; margin-bottom: 1mm; color: #444; }
  .parties { display: grid; grid-template-columns: 1fr 1fr 48mm; gap: 8mm; padding: 7mm 0 8mm; }
  .name { font-size: 11.5pt; font-weight: 600; line-height: 1.3; }
  .dates div { display: flex; justify-content: space-between; gap: 4mm; }
  dt { color: #444; }
  dd { text-align: right; white-space: nowrap; }
  table { width: 100%; border-collapse: collapse; }
  th { white-space: nowrap; font-size: 8.5pt; font-weight: 600; color: #444; text-align: left; padding: 0 0 1.5mm; border-bottom: 0.75pt solid #000; }
  td { padding: 2.5mm 0; vertical-align: top; }
  th + th, td + td { padding-left: 8mm; }
  .number { text-align: right; }
  td.number { white-space: nowrap; }
  tr { break-inside: avoid; }
  .items th:first-child { width: 100%; }
  .items td { padding-top: 2.5mm; padding-bottom: 2.5mm; border-bottom: 0.5pt solid #bbb; }
  .items td:first-child { font-weight: 600; }
  .items small { display: block; font-weight: 400; color: #444; }
  .tax { margin-top: 5mm; }
  .tax td { padding-top: 1.5mm; padding-bottom: 1.5mm; border-bottom: 0.5pt solid #ddd; }
  .foot .charge { margin-top: 2mm; }
  .composition { padding-top: 3mm; font-weight: 600; }
  .foot { margin-top: 6mm; display: flex; justify-content: space-between; align-items: flex-end; gap: 12mm; break-inside: avoid; }
  .foot > p { min-width: 60mm; text-align: right; }
  .foot span { display: block; margin-top: 10mm; }
  .summary { display: grid; grid-template-columns: 1fr 78mm; gap: 12mm; padding-top: 5mm; break-inside: avoid; }
  .totals { display: grid; grid-template-columns: auto auto; }
  .totals dd, .totals dt { padding: 0.5mm 0; }
  .totals .strong { font-size: 12pt; font-weight: 700; color: #000; border-top: 0.75pt solid #000; padding-top: 2mm; margin-top: 1mm; }
  .payments { margin-top: 6mm; }
  .payments td { padding-top: 2mm; padding-bottom: 2mm; border-bottom: 0.5pt solid #ddd; }
  .balance { display: flex; justify-content: space-between; align-items: baseline; gap: 8mm; margin-top: 7mm; padding: 3mm 0; border-top: 1.25pt solid #7E1621; border-bottom: 1.25pt solid #7E1621; break-inside: avoid; }
  .balance span { font-size: 11.5pt; font-weight: 600; }
  .balance strong { font-size: 16pt; line-height: 1.2; white-space: nowrap; }
`;

const lines = (values) => values.filter(Boolean).map((value) => `<p>${escapeHtml(value)}</p>`).join('');
const block = (heading, name, details) =>
  `<section><h2>${heading}</h2>${name ? `<p class="name">${escapeHtml(name)}</p>` : ''}${lines(details)}</section>`;
// Fixed spaces keep a phone number on one line.
const phoneLine = (phone) => phone && `Phone: ${phone}`.replace(/ /g, '\u00a0');

function deliveryHtml({ deliveryLocation, contactName, contactPhone }) {
  if (!deliveryLocation && !contactName && !contactPhone) return '<div></div>';
  return block('Deliver to', '', [deliveryLocation, contactName && `Contact: ${contactName}`, phoneLine(contactPhone)]);
}

function datesHtml({ type, taxPaise, orderDate, dispatchDate, dueDate }) {
  const billDate = taxPaise ? 'Invoice date' : 'Bill date';
  const rows = [[type === 'sale' ? billDate : 'Order', orderDate], ['Dispatch', dispatchDate], ['Payment due', dueDate]].filter(([, date]) => date);
  return `<section class="dates"><h2>Dates</h2><dl>${rows.map(([label, date]) => `<div><dt>${label}</dt><dd>${day(date)}</dd></div>`).join('')}</dl></section>`;
}

function paymentsHtml({ type, payments }) {
  if (!payments.length) return '';
  const rows = payments
    .map(({ paidOn, method, amountPaise }) => `<tr><td>${day(paidOn)}</td><td>${escapeHtml(METHODS[method] ?? method)}</td><td class="number">${money(amountPaise)}</td></tr>`)
    .join('');
  return `<table class="payments"><thead><tr><th>${type === 'sale' ? 'Payments received' : 'Payments made'}</th><th>Method</th><th class="number">Amount</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function balanceHtml({ balancePaise, dueDate }) {
  if (balancePaise <= 0) return '<div class="balance"><span>Balance due</span><strong>Paid in full</strong></div>';
  return `<div class="balance"><span>Balance due${dueDate ? ` by ${day(dueDate)}` : ''}</span><strong>${money(balancePaise)}</strong></div>`;
}

function payToHtml({ type, balancePaise }, { upiId, bankName, bankAccount, bankIfsc }) {
  if (type !== 'sale' || balancePaise <= 0 || (!upiId && !bankAccount)) return '';
  const bank = bankAccount && [bankName, `Account ${bankAccount}`, bankIfsc && `IFSC ${bankIfsc}`].filter(Boolean).join(', ');
  return block('Pay to', '', [upiId && `UPI: ${upiId}`, bank]);
}

const stateOf = (code) => (STATES[code] ? `${STATES[code]} (${code})` : '');
const gstinLine = (gstin) => gstin && `GSTIN: ${gstin}`;

function itemsHtml({ items, taxPaise }) {
  const rows = items
    .map((item) => {
      const name = `${escapeHtml(item.productName)}${item.hsn ? `<small>HSN ${escapeHtml(item.hsn)}</small>` : ''}`;
      const numbers = [escapeHtml(quantityOf(item)), money(item.unitPricePaise), ...(taxPaise ? [percent(item.gstRateBp)] : []), money(item.amountPaise)];
      return `<tr><td>${name}</td>${numbers.map((value) => `<td class="number">${value}</td>`).join('')}</tr>`;
    })
    .join('');
  const headings = ['Quantity', 'Rate', ...(taxPaise ? ['GST'] : []), 'Amount'].map((heading) => `<th class="number">${heading}</th>`).join('');
  return `<table class="items"><thead><tr><th>Item</th>${headings}</tr></thead><tbody>${rows}</tbody></table>`;
}

const taxAmounts = (taxPaise, { interstate, issued }) =>
  interstate ? [['IGST', taxPaise]] : [['CGST', taxPaise / 2], [stateTaxName(issued.businessState), taxPaise / 2]];

function taxHtml(entry) {
  const { items, taxPaise } = entry;
  if (!taxPaise) return '';
  const rates = [...Map.groupBy(items, (item) => item.gstRateBp)].sort(([a], [b]) => a - b);
  const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
  const headings = taxAmounts(0, entry).map(([name]) => `<th class="number">${name}</th>`).join('');
  const rows = rates
    .map(([rateBp, group]) => {
      const amounts = [sum(group, 'taxablePaise'), ...taxAmounts(sum(group, 'taxPaise'), entry).map(([, paise]) => paise)];
      return `<tr><td>${percent(rateBp)}</td>${amounts.map((paise) => `<td class="number">${money(paise)}</td>`).join('')}</tr>`;
    })
    .join('');
  return `<table class="tax"><thead><tr><th>GST rate</th><th class="number">Taxable value, with loading</th>${headings}</tr></thead><tbody>${rows}</tbody></table>`;
}

function footerHtml(entry, business, businessName) {
  const { type, taxPaise, issued } = entry;
  const signed = type === 'sale' && issued.businessGstin;
  const left = `${payToHtml(entry, business)}${signed && taxPaise ? '<p class="charge">Tax payable on reverse charge: No</p>' : ''}`;
  if (!left && !signed) return '';
  return `<div class="foot"><div>${left}</div>${signed ? `<p>For ${escapeHtml(businessName)}<span>Authorised signatory</span></p>` : ''}</div>`;
}

// Notes are left out on purpose: they are the owner's private remarks and this document goes to the party.
function billHtml(entry, business) {
  const { type, taxPaise, loadingChargePaise, issued } = entry;
  // A bill made before the profile was filled in still needs a name on it. A GSTIN is never added later.
  const [businessName, businessAddress, businessPhone] = ['businessName', 'businessAddress', 'businessPhone'].map((key) => issued[key] || business[key]);
  const kind = kindOf(entry);
  const composition = type === 'sale' && issued.gstScheme === 'composition' && issued.businessGstin;
  const totals = [['Amount', goodsOf(entry)], ['Loading charge', loadingChargePaise], ...(taxPaise ? taxAmounts(taxPaise, entry) : [])];
  const placeOfSupply = type === 'sale' && taxPaise ? stateOf(entry.supplyState) : '';
  return `<!doctype html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${kind} No. ${escapeHtml(numberOf(entry))}</title>
<style>${STYLE}</style>
</head>
<body>
<header>
  <div>${businessName ? `<h1>${escapeHtml(businessName)}</h1>` : ''}${lines([businessAddress, phoneLine(businessPhone), gstinLine(issued.businessGstin)])}</div>
  <p class="title"><strong>${kind}</strong>No. ${escapeHtml(numberOf(entry))}${type === 'sale' && taxPaise ? '<br>Original for recipient' : ''}</p>
</header>${composition ? '\n<p class="composition">Composition taxable person, not eligible to collect tax on supplies</p>' : ''}
<div class="parties">
  ${block(entry.type === 'sale' ? 'Bill to' : 'Supplier', issued.partyName, [issued.partyAddress || entry.partyAddress, phoneLine(entry.partyPhone), gstinLine(issued.partyGstin), placeOfSupply && `Place of supply: ${placeOfSupply}`])}
  ${deliveryHtml(entry)}
  ${datesHtml(entry)}
</div>
${itemsHtml(entry)}
<div class="summary">
  <section><h2>Total in words</h2><p>${amountInWords(entry.totalPaise)}</p></section>
  <dl class="totals">
    ${totals.map(([label, paise]) => `<dt>${label}</dt><dd>${money(paise)}</dd>`).join('\n    ')}
    <dt class="strong">Total</dt><dd class="strong">${money(entry.totalPaise)}</dd>
  </dl>
</div>
${taxHtml(entry)}
${paymentsHtml(entry)}
${balanceHtml(entry)}
${footerHtml(entry, business, businessName)}
</body>
</html>`;
}

function requireBusinessName({ businessName }) {
  if (!businessName) throw new Error('Add your business name in Business profile first, so the party knows who this is from.');
}

async function printPdf(html) {
  // No "persist:" prefix, so this session lives in memory and shares nothing with the app window.
  const isolated = session.fromPartition('bill');
  isolated.webRequest.onBeforeRequest(({ url }, callback) => callback({ cancel: !url.startsWith('data:') }));
  const window = new BrowserWindow({
    show: false,
    webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, devTools: false },
  });
  try {
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    return await window.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true });
  } finally {
    window.destroy();
  }
}

function createBills({ ledger, config, getWindow }) {
  async function render(entryId) {
    const entry = ledger.getEntry(entryId);
    const business = config.getPublic();
    requireBusinessName(business);
    return { fileName: fileNameOf(entry), data: await printPdf(billHtml(entry, business)) };
  }

  async function save(entryId) {
    const { fileName, data } = await render(entryId);
    const { canceled, filePath } = await dialog.showSaveDialog(getWindow(), {
      defaultPath: path.join(app.getPath('documents'), fileName),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (canceled) return { saved: false };
    await fs.promises.writeFile(filePath, data);
    return { saved: true, path: filePath };
  }

  return { render, save };
}

module.exports = { amountInWords, billHtml, createBills, day, fileNameOf, money, quantityOf, requireBusinessName, titleOf };
