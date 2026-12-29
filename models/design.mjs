const option = (label, values) => ({ label, values });

export const OPTIONS = {
  font: option('Font', { sans: 'Clean', serif: 'Traditional', typewriter: 'Typewriter' }),
  size: option('Text size', { small: 'Small', normal: 'Normal', large: 'Large' }),
  spacing: option('Spacing', { compact: 'Compact', normal: 'Normal', roomy: 'Roomy' }),
  paper: option('Paper', { A4: 'A4', A5: 'A5, half size' }),
  header: option('Top of the bill', { line: 'Line below', band: 'Filled with colour', box: 'Box around', plain: 'Plain' }),
  logoPlace: option('Logo place', { left: 'Left, beside the name', center: 'Centre, above the name', right: 'Right, above the bill number', bottom: 'Bottom of the bill', watermark: 'Faint, behind the bill' }),
  logoSize: option('Logo size', { small: 'Small', medium: 'Medium', large: 'Large' }),
  tableStyle: option('Table lines', { lines: 'Lines between rows', grid: 'Full grid', striped: 'Shaded rows', plain: 'No lines' }),
  tableHead: option('Table heading', { plain: 'Plain', filled: 'Filled with colour' }),
};

export const SECTIONS = {
  parties: { label: 'Party, delivery and dates', always: true },
  items: { label: 'Items', always: true },
  totals: { label: 'Totals', always: true },
  tax: { label: 'GST by rate', taxInvoice: true },
  payments: { label: 'Payments received' },
  balance: { label: 'Balance due' },
  pay: { label: 'How to pay you' },
  text1: { label: 'Text 1' },
  text2: { label: 'Text 2' },
  text3: { label: 'Text 3' },
  signature: { label: 'Signature', taxInvoice: true },
};

export const COLUMNS = {
  number: { label: 'Line number' },
  item: { label: 'Item', always: true },
  hsn: { label: 'HSN in its own column' },
  quantity: { label: 'Quantity', taxInvoice: true },
  rate: { label: 'Rate', taxInvoice: true },
  gst: { label: 'GST rate', taxInvoice: true },
  tax: { label: 'GST amount' },
  amount: { label: 'Amount', always: true },
};

// What a user can write in curly brackets, and what the bill puts there.
export const PLACEHOLDERS = {
  party: 'Party name',
  business: 'Your business name',
  bill_number: 'Bill number',
  total: 'Total',
  balance: 'Balance due',
  due_date: 'Due date',
  upi: 'Your UPI ID',
};

export const TEXT_IDS = ['text1', 'text2', 'text3'];
export const MAX_TEXT = 1000;
export const MAX_FOOTER = 160;
// About 300 KB as a picture.
export const MAX_LOGO_LENGTH = 410000;

const shown = (ids, hidden = []) => ids.map((id) => ({ id, show: !hidden.includes(id) }));

export const DEFAULT_DESIGN = {
  accent: '#7E1621',
  font: 'sans',
  size: 'normal',
  spacing: 'normal',
  paper: 'A4',
  header: 'line',
  logoPlace: 'left',
  logoSize: 'medium',
  tableStyle: 'lines',
  tableHead: 'plain',
  sections: shown(Object.keys(SECTIONS)),
  columns: [
    { id: 'number', label: 'No.', show: false },
    { id: 'item', label: 'Item', show: true },
    { id: 'hsn', label: 'HSN', show: false },
    { id: 'quantity', label: 'Quantity', show: true },
    { id: 'rate', label: 'Rate', show: true },
    { id: 'gst', label: 'GST', show: true },
    { id: 'tax', label: 'GST amount', show: false },
    { id: 'amount', label: 'Amount', show: true },
  ],
  texts: {
    text1: { title: 'Terms and conditions', text: '' },
    text2: { title: 'Note', text: '' },
    text3: { title: '', text: '' },
  },
  footer: '',
  pageNumbers: true,
};

// A template changes only the look, so texts, columns and the order of sections stay as the user made them.
export const TEMPLATES = {
  ledger: { label: 'Ledger', look: { accent: '#7E1621', font: 'sans', header: 'line', tableStyle: 'lines', tableHead: 'plain', spacing: 'normal' } },
  bold: { label: 'Bold', look: { accent: '#0F4C5C', font: 'sans', header: 'band', tableStyle: 'striped', tableHead: 'filled', spacing: 'normal' } },
  traditional: { label: 'Traditional', look: { accent: '#1F2A44', font: 'serif', header: 'box', tableStyle: 'grid', tableHead: 'plain', spacing: 'compact' } },
  simple: { label: 'Simple', look: { accent: '#15181E', font: 'sans', header: 'plain', tableStyle: 'plain', tableHead: 'plain', spacing: 'roomy' } },
};

const channel = (value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

function luminance(hex) {
  const [red, green, blue] = [1, 3, 5].map((start) => channel(parseInt(hex.slice(start, start + 2), 16) / 255));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

export const textOn = (accent) => (contrast(luminance(accent), 1) >= 4.5 ? '#FFFFFF' : '#000000');
// A light colour is fine for lines and fills, but words in it could not be read on white paper.
export const readable = (accent) => (contrast(luminance(accent), 1) >= 4.5 ? accent : '#000000');

const WORD = /\{([a-z_]+)\}/g;
const isEmpty = (key, values) => Object.hasOwn(PLACEHOLDERS, key) && !values[key];

// A line about something this bill does not have is left out, so a paid bill never asks for money.
export const fillText = (text, values) =>
  text
    .split('\n')
    .filter((line) => ![...line.matchAll(WORD)].some(([, key]) => isEmpty(key, values)))
    .map((line) => line.replace(WORD, (match, key) => values[key] ?? match))
    .join('\n');

export const unknownPlaceholders = (text) => [...text.matchAll(/\{([^{}\n]*)\}/g)].map(([match, key]) => (Object.hasOwn(PLACEHOLDERS, key) ? null : match)).filter(Boolean);

export function move(list, id, step) {
  const from = list.findIndex((item) => item.id === id);
  const to = Math.min(Math.max(from + step, 0), list.length - 1);
  return list.toSpliced(from, 1).toSpliced(to, 0, list[from]);
}

export const change = (list, id, values) => list.map((item) => (item.id === id ? { ...item, ...values } : item));
