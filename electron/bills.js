const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, dialog, session } = require('electron');
const { STATES, stateTaxName } = require('../models/bill.mjs');
const { COLUMNS, DEFAULT_DESIGN, SECTIONS, TEXT_IDS, fillText, readable, textOn } = require('../models/design.mjs');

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

const FONTS = {
  sans: "'Helvetica Neue', 'Segoe UI', Arial, 'Noto Sans', sans-serif",
  serif: "Georgia, 'Times New Roman', 'Noto Serif', serif",
  typewriter: "'Courier New', Courier, 'Noto Sans Mono', monospace",
};
const TEXT_SCALE = { small: 0.9, normal: 1, large: 1.12 };
const SPACE_SCALE = { compact: 0.7, normal: 1, roomy: 1.3 };
const LOGO_MM = { small: 14, medium: 22, large: 34 };
const PAPERS = {
  A4: { width: 210, height: 297, top: 16, side: 17, scale: 1 },
  A5: { width: 148, height: 210, top: 11, side: 10, scale: 0.78 },
};

function styleOf(design) {
  const paper = PAPERS[design.paper];
  const variables = {
    accent: design.accent,
    'accent-text': readable(design.accent),
    'on-accent': textOn(design.accent),
    text: TEXT_SCALE[design.size] * paper.scale,
    gap: SPACE_SCALE[design.spacing] * paper.scale,
    wide: paper.scale,
    logo: `${LOGO_MM[design.logoSize] * paper.scale}mm`,
  };
  return `
  :root { ${Object.entries(variables).map(([name, value]) => `--${name}: ${value};`).join(' ')} }
  @page { size: ${design.paper}; margin: ${paper.top}mm ${paper.side}mm; }
  body { font-family: ${FONTS[design.font]}; }
${STYLE}`;
}

const STYLE = `
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; }
  body { font-size: calc(10pt * var(--text)); line-height: 1.45; color: #000; font-variant-numeric: lining-nums tabular-nums; overflow-wrap: anywhere; }
  .top { display: flex; justify-content: space-between; align-items: flex-end; gap: calc(12mm * var(--wide)); padding-bottom: calc(5mm * var(--gap)); }
  .header-line .top { border-bottom: 2.5pt solid var(--accent); }
  .header-box .top { border: 1.25pt solid var(--accent); padding: calc(5mm * var(--gap)); }
  .header-band .top { background: var(--accent); color: var(--on-accent); padding: calc(6mm * var(--gap)); }
  .brand { display: flex; align-items: center; gap: calc(5mm * var(--wide)); }
  .logo { display: block; flex: none; max-height: var(--logo); max-width: calc(var(--logo) * 2.5); object-fit: contain; }
  .logo-center { margin: 0 auto calc(4mm * var(--gap)); }
  .logo-bottom { margin: calc(6mm * var(--gap)) auto 0; }
  .title .logo { margin: 0 0 calc(3mm * var(--gap)) auto; }
  .watermark { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; opacity: 0.08; z-index: -1; }
  .watermark img { width: 60%; max-height: 60%; object-fit: contain; }
  h1 { font-size: calc(21pt * var(--text)); line-height: 1.15; font-weight: 700; letter-spacing: -0.01em; }
  .top p { max-width: 105mm; }
  h1 + p { margin-top: calc(2mm * var(--gap)); }
  .title { flex: none; text-align: right; }
  .title strong { display: block; font-size: calc(15pt * var(--text)); line-height: 1.2; color: var(--accent-text); }
  .header-band .title strong { color: inherit; }
  h2 { font-size: calc(8.5pt * var(--text)); font-weight: 600; margin-bottom: 1mm; color: #444; }
  .parties { display: grid; grid-template-columns: 1fr 1fr calc(48mm * var(--text)); gap: calc(8mm * var(--wide)); margin: calc(7mm * var(--gap)) 0 calc(8mm * var(--gap)); }
  .name { font-size: calc(11.5pt * var(--text)); font-weight: 600; line-height: 1.3; }
  .dates div { display: flex; justify-content: space-between; gap: 4mm; }
  dt { color: #444; }
  dd { text-align: right; white-space: nowrap; }
  table { width: 100%; border-collapse: collapse; }
  th { white-space: nowrap; font-size: calc(8.5pt * var(--text)); font-weight: 600; color: #444; text-align: left; padding: 0 0 1.5mm; border-bottom: 0.75pt solid #000; }
  td { padding: calc(2.5mm * var(--gap)) 0; vertical-align: top; }
  th + th, td + td { padding-left: calc(6mm * var(--wide)); }
  .number { text-align: right; }
  .items th { white-space: normal; overflow-wrap: normal; vertical-align: bottom; }
  td.number { white-space: nowrap; }
  tr { break-inside: avoid; }
  .items .item { width: 100%; }
  .items td { border-bottom: 0.5pt solid #bbb; }
  .items td.item { font-weight: 600; }
  .items small { display: block; font-size: calc(8.5pt * var(--text)); font-weight: 400; color: #444; }
  .items-grid th, .items-grid td, .items-striped th, .items-striped td, .head-filled th, .head-filled td { padding-left: calc(2.5mm * var(--wide)); padding-right: calc(2.5mm * var(--wide)); }
  .items-grid th, .items-grid td { border: 0.75pt solid #777; }
  .items-grid th, .head-filled th { padding-top: 1.5mm; }
  .items-striped td { border-bottom: 0; }
  .items-striped tbody tr:nth-child(odd) { background: #F1F2F4; }
  .items-plain td { border-bottom: 0; }
  .head-filled th { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
  .tax { margin-top: calc(5mm * var(--gap)); }
  .tax td { padding-top: calc(1.5mm * var(--gap)); padding-bottom: calc(1.5mm * var(--gap)); border-bottom: 0.5pt solid #ddd; }
  .composition { padding-top: 3mm; font-weight: 600; }
  .foot { margin-top: calc(6mm * var(--gap)); display: flex; justify-content: space-between; align-items: flex-end; gap: calc(12mm * var(--wide)); break-inside: avoid; }
  .foot > div { min-width: 0; }
  .foot > div > * + * { margin-top: calc(2.5mm * var(--gap)); }
  .foot > p { flex: none; max-width: 50%; min-width: calc(50mm * var(--wide)); text-align: right; }
  .foot span { display: block; margin-top: 10mm; }
  .extra { margin-top: calc(5mm * var(--gap)); }
  .extra p { white-space: pre-line; }
  .summary { display: grid; grid-template-columns: 1fr calc(78mm * var(--wide)); gap: calc(12mm * var(--wide)); margin-top: calc(5mm * var(--gap)); break-inside: avoid; }
  .totals { display: grid; grid-template-columns: auto auto; }
  .totals dd, .totals dt { padding: 0.5mm 0; }
  .totals .strong { font-size: calc(12pt * var(--text)); font-weight: 700; color: #000; border-top: 0.75pt solid #000; padding-top: 2mm; margin-top: 1mm; }
  .payments { margin-top: calc(6mm * var(--gap)); }
  .payments td { padding-top: calc(2mm * var(--gap)); padding-bottom: calc(2mm * var(--gap)); border-bottom: 0.5pt solid #ddd; }
  .balance { display: flex; justify-content: space-between; align-items: baseline; gap: 8mm; margin-top: calc(7mm * var(--gap)); padding: calc(3mm * var(--gap)) 0; border-top: 1.25pt solid var(--accent); border-bottom: 1.25pt solid var(--accent); break-inside: avoid; }
  .balance span { font-size: calc(11.5pt * var(--text)); font-weight: 600; }
  .balance strong { font-size: calc(16pt * var(--text)); line-height: 1.2; white-space: nowrap; }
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

// A tax invoice must show these by law (rule 46 of the CGST Rules), so a design cannot hide them there.
const visible = (list, rules, isTaxInvoice) => list.filter(({ id, show }) => show || rules[id].always || (isTaxInvoice && rules[id].taxInvoice));

const CELLS = {
  number: (_item, index) => String(index + 1),
  hsn: (item) => escapeHtml(item.hsn),
  quantity: (item) => escapeHtml(quantityOf(item)),
  rate: (item) => money(item.unitPricePaise),
  gst: (item) => percent(item.gstRateBp),
  tax: (item) => money(item.taxPaise),
  amount: (item) => money(item.amountPaise),
};

// A long word in a heading may break, or it would push the Amount column off the page.
const breakable = (label) => label.replace(/\S{10}(?=\S)/gu, '$&\u00AD');

function itemsHtml({ type, items, taxPaise }, design) {
  const columns = visible(design.columns, COLUMNS, type === 'sale' && taxPaise > 0).filter(({ id }) => (id !== 'gst' && id !== 'tax') || taxPaise);
  const ownHsn = columns.some(({ id }) => id === 'hsn');
  const itemCell = (item) => `<td class="item">${escapeHtml(item.productName)}${item.hsn && !ownHsn ? `<small>HSN ${escapeHtml(item.hsn)}</small>` : ''}</td>`;
  const cell = (item, index) => ({ id }) => (id === 'item' ? itemCell(item) : `<td class="number">${CELLS[id](item, index)}</td>`);
  const rows = items.map((item, index) => `<tr>${columns.map(cell(item, index)).join('')}</tr>`).join('');
  const headings = columns.map(({ id, label }) => `<th class="${id === 'item' ? 'item' : 'number'}">${escapeHtml(breakable(label))}</th>`).join('');
  return `<table class="items items-${design.tableStyle} head-${design.tableHead}"><thead><tr>${headings}</tr></thead><tbody>${rows}</tbody></table>`;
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

function partiesHtml(entry) {
  const { type, taxPaise, issued } = entry;
  const placeOfSupply = type === 'sale' && taxPaise ? stateOf(entry.supplyState) : '';
  return `<div class="parties">
  ${block(type === 'sale' ? 'Bill to' : 'Supplier', issued.partyName, [issued.partyAddress || entry.partyAddress, phoneLine(entry.partyPhone), gstinLine(issued.partyGstin), placeOfSupply && `Place of supply: ${placeOfSupply}`])}
  ${deliveryHtml(entry)}
  ${datesHtml(entry)}
</div>`;
}

function totalsHtml(entry) {
  const { taxPaise, loadingChargePaise, totalPaise } = entry;
  const totals = [['Amount', goodsOf(entry)], ['Loading charge', loadingChargePaise], ...(taxPaise ? taxAmounts(taxPaise, entry) : [])];
  return `<div class="summary">
  <section><h2>Total in words</h2><p>${amountInWords(totalPaise)}</p></section>
  <dl class="totals">
    ${totals.map(([label, paise]) => `<dt>${label}</dt><dd>${money(paise)}</dd>`).join('\n    ')}
    <dt class="strong">Total</dt><dd class="strong">${money(totalPaise)}</dd>
  </dl>
</div>`;
}

const textHtml = ({ title, text }, values) => {
  const filled = fillText(text, values).trim();
  const heading = fillText(title, values);
  return filled && `<section class="extra">${heading ? `<h2>${escapeHtml(heading)}</h2>` : ''}<p>${escapeHtml(filled)}</p></section>`;
};

function sectionsHtml(entry, business, design, values) {
  const { type, taxPaise, issued } = entry;
  const isSale = type === 'sale';
  const render = {
    parties: () => partiesHtml(entry),
    items: () => itemsHtml(entry, design),
    totals: () => totalsHtml(entry),
    tax: () => taxHtml(entry),
    payments: () => paymentsHtml(entry),
    balance: () => balanceHtml(entry),
    pay: () => payToHtml(entry, business),
    // The texts are written for customers, so an order to a supplier leaves them out.
    ...Object.fromEntries(TEXT_IDS.map((id) => [id, () => (isSale ? textHtml(design.texts[id], values) : '')])),
  };
  const registered = isSale && issued.businessGstin;
  const parts = visible(design.sections, SECTIONS, registered)
    .map(({ id }) => ({ id, html: render[id]?.() }))
    .filter(({ id, html }) => html || (id === 'signature' && registered));
  const charge = registered && taxPaise ? '<p>Tax payable on reverse charge: No</p>' : '';
  const isSmall = ({ id }) => id === 'pay' || TEXT_IDS.includes(id);
  const html = [];
  for (let index = 0; index < parts.length; index += 1) {
    if (!isSmall(parts[index]) && parts[index].id !== 'signature') {
      html.push(parts[index].html);
      continue;
    }
    // The signature stands beside the small sections above it, which saves a page on most bills.
    let end = index;
    while (end < parts.length && isSmall(parts[end])) end += 1;
    const signed = parts[end]?.id === 'signature';
    const left = parts.slice(index, end).map((part) => part.html).join('');
    if (signed) html.push(`<div class="foot"><div>${left}${charge}</div><p>For ${escapeHtml(values.business)}<span>Authorised signatory</span></p></div>`);
    else html.push(`<div class="foot"><div>${left}</div></div>`);
    index = signed ? end : end - 1;
  }
  return html.join('\n');
}

function valuesOf(entry, business) {
  return {
    party: entry.issued.partyName,
    business: entry.issued.businessName || business.businessName,
    bill_number: numberOf(entry),
    total: money(entry.totalPaise),
    balance: entry.balancePaise > 0 ? money(entry.balancePaise) : '',
    due_date: entry.balancePaise > 0 && entry.dueDate ? day(entry.dueDate) : '',
    upi: business.upiId,
  };
}

const footerText = (entry, business, { footer }) => (entry.type === 'sale' ? escapeHtml(fillText(footer, valuesOf(entry, business)).trim()) : '');

// Notes are left out on purpose: they are the owner's private remarks and this document goes to the party.
function billHtml(entry, business, { design = DEFAULT_DESIGN, logo = '' } = {}, extra = '') {
  const { type, taxPaise, issued } = entry;
  // A bill made before the profile was filled in still needs a name on it. A GSTIN is never added later.
  const [businessName, businessAddress, businessPhone] = ['businessName', 'businessAddress', 'businessPhone'].map((key) => issued[key] || business[key]);
  const kind = kindOf(entry);
  const composition = type === 'sale' && issued.gstScheme === 'composition' && issued.businessGstin;
  const image = (place) => (logo && design.logoPlace === place ? `<img class="logo logo-${place}" src="${logo}" alt="">` : '');
  return `<!doctype html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>${kind} No. ${escapeHtml(numberOf(entry))}</title>
<style>${styleOf(design)}</style>
</head>
<body class="header-${design.header}">
${logo && design.logoPlace === 'watermark' ? `<div class="watermark"><img src="${logo}" alt=""></div>` : ''}${image('center')}
<header class="top">
  <div class="brand">${image('left')}<div>${businessName ? `<h1>${escapeHtml(businessName)}</h1>` : ''}${lines([businessAddress, phoneLine(businessPhone), gstinLine(issued.businessGstin)])}</div></div>
  <div class="title">${image('right')}<strong>${kind}</strong>No. ${escapeHtml(numberOf(entry))}${type === 'sale' && taxPaise ? '<br>Original for recipient' : ''}</div>
</header>${composition ? '\n<p class="composition">Composition taxable person, not eligible to collect tax on supplies</p>' : ''}
${sectionsHtml(entry, business, design, { ...valuesOf(entry, business), business: businessName })}
${image('bottom')}
${extra}
</body>
</html>`;
}

// On screen the page has no printer margins, so the preview draws the paper itself.
function previewHtml(entry, business, look) {
  const { design } = look;
  const paper = PAPERS[design.paper];
  const footer = [footerText(entry, business, design), design.pageNumbers && 'Page 1'].filter(Boolean).join(' · ');
  const extra = `<style>
  html { background: #fff; }
  body { position: relative; width: ${paper.width}mm; min-height: ${paper.height}mm; padding: ${paper.top}mm ${paper.side}mm; }
  .watermark { position: absolute; height: ${paper.height}mm; }
  .page-foot { position: absolute; bottom: 5mm; left: ${paper.side}mm; right: ${paper.side}mm; text-align: center; font-size: calc(8pt * var(--wide)); color: #444; }
</style>${footer ? `<p class="page-foot">${footer}</p>` : ''}`;
  return billHtml(entry, business, look, extra);
}

function requireBusinessName({ businessName }) {
  if (!businessName) throw new Error('Add your business name in Business details first, so the party knows who this is from.');
}

// The printer repeats this on every page. It has its own styles because the page's styles do not reach it.
function pageFooter(entry, business, design) {
  const text = footerText(entry, business, design);
  if (!text && !design.pageNumbers) return {};
  const numbers = design.pageNumbers ? 'Page <span class="pageNumber"></span> of <span class="totalPages"></span>' : '';
  const style = `width:100%;padding:0 ${PAPERS[design.paper].side}mm;text-align:center;font:${8 * PAPERS[design.paper].scale}pt ${FONTS[design.font].replaceAll("'", '')};color:#444`;
  return { displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: `<div style="${style}">${[text, numbers].filter(Boolean).join(' · ')}</div>` };
}

const PRINT_SCHEME = 'vyapar-print';
const pages = new Map();
let lastPage = 0;

// Pages come from memory, because an address with the page in it stops working at 2 MB and accounts can be larger.
function printSession() {
  // No "persist:" prefix, so this session lives in memory and shares nothing with the app window.
  const isolated = session.fromPartition('bill');
  if (isolated.protocol.isProtocolHandled(PRINT_SCHEME)) return isolated;
  isolated.protocol.handle(PRINT_SCHEME, ({ url }) => new Response(pages.get(url), { headers: { 'content-type': 'text/html; charset=utf-8' } }));
  isolated.webRequest.onBeforeRequest(({ url }, callback) => callback({ cancel: !url.startsWith('data:') && !pages.has(url) }));
  return isolated;
}

async function printPdf(html, options) {
  const url = `${PRINT_SCHEME}:page-${++lastPage}`;
  const window = new BrowserWindow({
    show: false,
    webPreferences: { session: printSession(), sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, devTools: false },
  });
  pages.set(url, html);
  try {
    await window.loadURL(url);
    return await window.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, ...options });
  } finally {
    pages.delete(url);
    window.destroy();
  }
}

const pdfOf = (entry, business, look) => printPdf(billHtml(entry, business, look), pageFooter(entry, business, look.design));

function createBills({ ledger, config, getLook, getWindow }) {
  async function render(entryId) {
    const entry = ledger.getEntry(entryId);
    const business = config.getPublic();
    requireBusinessName(business);
    return { fileName: fileNameOf(entry), data: await pdfOf(entry, business, getLook()) };
  }

  const save = async (entryId) => savePdf(await render(entryId), getWindow());

  return { render, save };
}

async function savePdf({ fileName, data }, window) {
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    defaultPath: path.join(app.getPath('documents'), fileName),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (canceled) return { saved: false };
  await fs.promises.writeFile(filePath, data);
  return { saved: true, path: filePath };
}

module.exports = { amountInWords, billHtml, createBills, day, escapeHtml, fileNameOf, money, pdfOf, previewHtml, printPdf, quantityOf, requireBusinessName, savePdf, titleOf };
