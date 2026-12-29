import { expect, test, vi } from 'vitest';
import { billHtml, previewHtml } from '../electron/bills';
import { createDesign, look as lookSchema, sampleBill } from '../electron/design';
import { COLUMNS, DEFAULT_DESIGN, SECTIONS, TEMPLATES, readable, textOn } from '../models/design.mjs';

vi.mock('electron', () => ({ app: {}, BrowserWindow: {}, dialog: {}, nativeImage: {}, session: {} }));

const LOGO = 'data:image/png;base64,iVBORw0KGgo=';
const shop = { businessName: 'Shree', businessAddress: 'Ajmer', businessPhone: '', businessGstin: '08ABCDE1234F1Z0', businessState: '08', gstScheme: 'regular', upiId: 'shree@bank' };
const { entry: taxed, business } = sampleBill(shop);
const { entry: untaxed } = sampleBill({ ...shop, businessGstin: '' });
const hideAll = (list) => list.map((item) => ({ ...item, show: false }));
const bare = { ...DEFAULT_DESIGN, sections: hideAll(DEFAULT_DESIGN.sections), columns: hideAll(DEFAULT_DESIGN.columns) };
const body = (html) => html.slice(html.indexOf('<body '));
const print = (entry, design, logo = '') => body(billHtml(entry, business, { design, logo }));

function setup(answer) {
  let stored = {};
  const ledger = { getSettings: () => stored, saveSettings: (values) => (stored = { ...stored, ...values }) };
  const askJson = vi.fn(async () => answer);
  return { service: createDesign({ ledger, config: { getPublic: () => shop }, askJson }), askJson, store: (values) => (stored = values) };
}

test('a design survives saving, and a damaged one falls back to the standard design', () => {
  const { service, store } = setup();
  const design = { ...DEFAULT_DESIGN, ...TEMPLATES.bold.look };
  expect(service.save({ design, logo: LOGO })).toEqual({ design, logo: LOGO });
  for (const billDesign of ['', '{', '{}', 'null', '[]', '{"sections":5,"columns":[null],"texts":null}']) {
    store({ billDesign, billLogo: 'https://evil.example/x.png' });
    expect(service.get()).toEqual({ design: DEFAULT_DESIGN, logo: '' });
  }
  for (const [key, value] of [['font', 'x'], ['accent', 'red;}body{']]) {
    store({ billDesign: JSON.stringify({ ...design, [key]: value }) });
    expect(service.get().design).toEqual({ ...design, [key]: DEFAULT_DESIGN[key] });
  }
});

test('a design from another version keeps everything this version knows', () => {
  const { service, store } = setup();
  const texts = { ...DEFAULT_DESIGN.texts, text1: { title: 'Terms', text: 'No returns.' } };
  const [first, ...others] = [...DEFAULT_DESIGN.sections].reverse();
  store({ billDesign: JSON.stringify({ ...DEFAULT_DESIGN, texts, stamp: true, sections: [...others, others[0], { id: 'map', show: true }] }) });
  const { design } = service.get();
  expect(design).toEqual({ ...DEFAULT_DESIGN, texts, sections: [...others, first] });
  expect(lookSchema.safeParse({ design, logo: '' }).success).toBe(true);
});

test('only complete designs with a PNG logo are accepted', () => {
  const accepts = (change, logo = '') => lookSchema.safeParse({ design: { ...DEFAULT_DESIGN, ...change }, logo }).success;
  expect(accepts({}, LOGO)).toBe(true);
  expect(accepts({ sections: DEFAULT_DESIGN.sections.slice(1) })).toBe(false);
  expect(accepts({ columns: [...DEFAULT_DESIGN.columns.slice(1), DEFAULT_DESIGN.columns[1]] })).toBe(false);
  expect(accepts({ footer: 'Pay {balence}' })).toBe(false);
  expect(accepts({}, 'data:image/svg+xml;base64,AAAA')).toBe(false);
  expect(accepts({}, `${LOGO}" onerror="a()`)).toBe(false);
});

test('a tax invoice keeps what GST rules ask for, whatever the design hides', () => {
  const html = print(taxed, bare);
  for (const part of ['GSTIN', 'Patel Construction', 'HSN 2523', '40 bag', '₹380.00', '18%', 'Taxable value', 'CGST', '₹42,297.74', 'Authorised signatory', 'reverse charge']) expect(html).toContain(part);
  expect(html).not.toMatch(/Balance due|Payments received|Pay to/);
  const plain = print(untaxed, bare);
  expect(plain).toContain('Red Bricks');
  expect(plain).not.toMatch(/380\.00|40 bag|signatory|GST/);
});

test('columns and sections follow the chosen order and headings', () => {
  const columns = DEFAULT_DESIGN.columns.map((column) => ({ ...column, show: true, label: column.id === 'item' ? 'Goods' : column.label })).reverse();
  const html = print(taxed, { ...DEFAULT_DESIGN, columns, sections: [...DEFAULT_DESIGN.sections].reverse() });
  expect(html.indexOf('>Amount<')).toBeLessThan(html.indexOf('>Goods<'));
  expect(html).not.toContain('<small>HSN');
  const long = DEFAULT_DESIGN.columns.map((column) => ({ ...column, label: 'Abcdefghijklmnop' }));
  expect(print(taxed, { ...DEFAULT_DESIGN, columns: long })).toContain('>Abcdefghij\u00ADklmnop<');
  expect(html.indexOf('Balance due')).toBeLessThan(html.indexOf('Bill to'));
  expect(html.match(/<div class="foot">/g)).toHaveLength(2);
});

test('own texts are filled in, escaped, and left out of orders to suppliers', () => {
  const texts = { ...DEFAULT_DESIGN.texts, text1: { title: '<b>', text: 'Dear {party}, pay {balance} by {due_date}\n<img src=x>' } };
  const design = { ...DEFAULT_DESIGN, texts, footer: '{business} <i>' };
  const html = print(taxed, design);
  expect(html).toContain('<h2>&lt;b&gt;</h2><p>Dear Patel Construction, pay ₹32,297.74 by 05 Jan 2027\n&lt;img src=x&gt;</p>');
  expect(print({ ...taxed, type: 'purchase' }, design)).not.toContain('Dear Patel');
  expect(body(previewHtml(taxed, business, { design, logo: '' }))).toContain('Shree &lt;i&gt; · Page 1');
});

test('a line is left out when the bill has nothing to fill in', () => {
  const texts = { ...DEFAULT_DESIGN.texts, text1: { title: 'Dear {party}', text: 'Thank you.\nPlease pay {balance} by {due_date}.\nTotal {total}' } };
  const design = { ...DEFAULT_DESIGN, texts, footer: 'Pay {balance}' };
  expect(print(taxed, design)).toContain('<h2>Dear Patel Construction</h2><p>Thank you.\nPlease pay ₹32,297.74 by 05 Jan 2027.\nTotal ₹42,297.74</p>');
  expect(print({ ...taxed, balancePaise: 0 }, design)).toContain('<p>Thank you.\nTotal ₹42,297.74</p>');
  expect(print({ ...taxed, dueDate: null }, design)).not.toMatch(/Please pay/);
  expect(lookSchema.safeParse({ design: { ...design, texts: { ...texts, text2: { title: '{x}', text: '' } } }, logo: '' }).success).toBe(false);
});

test.each(['left', 'center', 'right', 'bottom', 'watermark'])('the logo is printed once at %s', (logoPlace) => {
  expect(print(taxed, { ...DEFAULT_DESIGN, logoPlace }, LOGO).match(/<img /g)).toHaveLength(1);
  expect(print(taxed, { ...DEFAULT_DESIGN, logoPlace })).not.toContain('<img');
});

test('words stay readable on any colour', () => {
  expect([textOn('#7E1621'), textOn('#F2A71B')]).toEqual(['#FFFFFF', '#000000']);
  expect([readable('#7E1621'), readable('#F2A71B')]).toEqual(['#7E1621', '#000000']);
});

test('the assistant can only make changes from the list, and says what it did', async () => {
  const changes = [
    { set: 'color', to: '#14532D' },
    { set: 'logoPlace', to: 'center' },
    { set: 'section', name: 'totals', show: false },
    { set: 'section', name: 'signature', show: false },
    { set: 'move_section', name: 'signature', to: 'before', other: 'payments_received' },
    { set: 'move_column', name: 'amount', to: 'first', other: null },
    { set: 'text', place: 'terms', title: 'Terms', text: 'No returns.' },
  ];
  const { service, askJson } = setup({ changes });
  const { design, done } = await service.suggest({ design: DEFAULT_DESIGN, request: 'x' });
  expect(lookSchema.safeParse({ design, logo: '' }).success).toBe(true);
  expect(design).toMatchObject({ accent: '#14532D', logoPlace: 'center' });
  expect(design.sections.find(({ id }) => id === 'totals').show).toBe(true);
  const order = design.sections.map(({ id }) => id);
  expect(order.indexOf('signature')).toBe(order.indexOf('payments') - 1);
  expect(design.columns[0].id).toBe('amount');
  expect(done).toHaveLength(changes.length);
  expect(done.join()).toMatch(/Totals cannot be hidden.*Tax invoices will still show it/);
  expect(JSON.stringify(askJson.mock.calls)).not.toMatch(/Shree|shree@bank|08ABCDE/);
});

test.each([
  [{ changes: [] }, 'not something the design can change'],
  [{ changes: [{ set: 'total', to: 5 }] }, 'Ask in other words'],
  [{ changes: [{ set: 'footer', text: 'Hi {customer}' }] }, 'Ask in other words'],
  [{ changes: [{ set: 'text', place: 'note', title: 'Hi {customer}', text: 'x' }] }, 'Ask in other words'],
  [null, 'Ask in other words'],
])('an unusable answer %j changes nothing', async (answer, message) => {
  await expect(setup(answer).service.suggest({ design: DEFAULT_DESIGN, request: 'x' })).rejects.toThrow(message);
});

test('the standard design names every section and column once', () => {
  expect(DEFAULT_DESIGN.sections.map(({ id }) => id).sort()).toEqual(Object.keys(SECTIONS).sort());
  expect(DEFAULT_DESIGN.columns.map(({ id }) => id).sort()).toEqual(Object.keys(COLUMNS).sort());
});
