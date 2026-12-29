import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createWhatsapp, normalisePhone } from '../electron/whatsapp';
import { openLedger } from '../models';
import { entry as entrySchema, party as partySchema, product as productSchema } from '../models/validation';

vi.mock('electron', () => ({ app: {}, BrowserWindow: {}, dialog: {}, session: {} }));

let directory;
let ledger;
let server;
let requests;
let sendReply;
let sessionReply;
let settings;
let whatsapp;
let sale;
let product;
let bills;

const json = (response, status, body) => {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
};
const sends = () => requests.filter((request) => request.method === 'POST');
const outgoing = (change) => ({ entryId: sale.id, kind: 'bill', text: 'Hello', attachBill: false, askReply: false, ...change });

beforeEach(async () => {
  directory = mkdtempSync(path.join(tmpdir(), 'vanikkosh-'));
  ledger = openLedger(path.join(directory, 'test.sqlite3'));
  const party = ledger.saveParty({ name: 'Ram Traders', phone: '098765-43210', address: '' });
  product = ledger.saveProduct({ name: 'Feruza', unit: 'kg', unitPricePaise: 10010 });
  sale = ledger.saveEntry(
    entrySchema.parse({ type: 'sale', partyId: party.id, items: [{ productId: product.id, quantity: 2.5, unitPricePaise: 10010 }], loadingChargePaise: 500, orderDate: '2026-01-10', dueDate: '2026-01-20' }),
  );
  requests = [];
  sessionReply = (response) => json(response, 200, { name: 'shop', status: 'WORKING' });
  sendReply = (response) => json(response, 201, { id: 'x' });
  server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    requests.push({ method: request.method, url: request.url, headers: request.headers, body: body && JSON.parse(body) });
    if (request.url === '/api/sessions/shop') sessionReply(response);
    else sendReply(response, request.url);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  settings = { businessName: 'Shree Stores', countryCode: '91', whatsappUrl: `http://127.0.0.1:${server.address().port}`, whatsappSession: 'shop' };
  bills = { render: vi.fn(async () => ({ fileName: 'Bill-1.pdf', data: Buffer.from('%PDF-test') })) };
  whatsapp = createWhatsapp({ ledger, bills, config: { getPublic: () => settings, getSecret: () => 'waha-key' }, timeoutMs: 1500 });
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  ledger.close();
  rmSync(directory, { recursive: true });
});

test.each([
  ['9876543210', '91', '919876543210'],
  ['98765 43210', '91', '919876543210'],
  ['098765-43210', '91', '919876543210'],
  ['+91 98765 43210', '91', '919876543210'],
  ['919876543210', '91', '919876543210'],
  ['9198765432', '91', '919198765432'],
  ['+971 50 123 4567', '91', '971501234567'],
  ['+971 50 123 4567', '971', '971501234567'],
  ['212 555 1234', '1', '12125551234'],
  ['+91 98765 43210', '1', '919876543210'],
  ['+9876543210', '91', null],
  ['+91 98765 4321', '91', null],
  ['+91 098765 43210', '91', null],
  ['98765 4321', '91', null],
  ['98765432101', '91', null],
  ['9876543210 9876543211', '91', null],
  ['011 2345 6789', '91', null],
  ['971501234567', '91', null],
  ['050 123 4567', '971', null],
  ['6581234567', '65', null],
  ['', '91', null],
])('phone %j with country code %s becomes %s', (phone, countryCode, expected) => {
  expect(normalisePhone(phone, countryCode)).toBe(expected);
});

test('the UPI ID is on unpaid bills and reminders only', () => {
  settings.upiId = 'shree@bank';
  const text = (kind) => whatsapp.preview({ entryId: sale.id, kind }).text;
  expect([text('bill'), text('reminder')].every((value) => value.includes('Pay by UPI: shree@bank'))).toBe(true);
  ledger.addPayment({ entryId: sale.id, amountPaise: sale.totalPaise, paidOn: '2026-01-12', method: 'cash', note: '' });
  expect(text('bill')).not.toContain('UPI');
});

test('bill and reminder carry the ledger figures', () => {
  ledger.addPayment({ entryId: sale.id, amountPaise: 5525, paidOn: '2026-01-12', method: 'cash', note: '' });
  const bill = whatsapp.preview({ entryId: sale.id, kind: 'bill' });
  expect(bill.to).toBe('+919876543210');
  expect(bill.fileName).toBe('Bill-25-26-1.pdf');
  expect(bill.text).toBe(
    [
      '*Shree Stores*', '*Bill No. 25-26/1* dated 10 Jan 2026', '', 'Dear Ram Traders, here are your bill details.', '',
      '*Feruza*', '2.5 kg × ₹100.10 = ₹250.25', 'Loading charge: ₹5.00', '',
      '*Total: ₹255.25*', 'Paid: ₹55.25', '*Balance due: ₹200.00*', 'Due date: 20 Jan 2026', '', 'Thank you for your business.',
    ].join('\n'),
  );
  const reminder = whatsapp.preview({ entryId: sale.id, kind: 'reminder' });
  expect(reminder.text).toContain(`*₹200.00* is pending on Bill No. 25-26/1 dated 10 Jan 2026.`);
  expect(reminder.text).toMatch(/(It was due on|Due date:) 20 Jan 2026/);
});

const purchaseFrom = (partyId, productId, { quantity = 1, unitPricePaise = 100, ...change } = {}) =>
  ledger.saveEntry(entrySchema.parse({ type: 'purchase', partyId, items: [{ productId, quantity, unitPricePaise }], orderDate: '2026-01-10', ...change }));

test('a purchase order says where to deliver', () => {
  const order = purchaseFrom(sale.partyId, product.id, { deliveryLocation: 'Plot 22', contactName: 'Suresh', contactPhone: '98280 11223', dispatchDate: '2026-01-12' });
  const { text, fileName } = whatsapp.preview({ entryId: order.id, kind: 'bill' });
  expect(fileName).toBe(`Purchase-order-${order.id}.pdf`);
  expect(text).toContain(`*Purchase order No. ${order.id}* dated 10 Jan 2026`);
  expect(text).toContain('Dispatch date: 12 Jan 2026\nDeliver to: Plot 22\nContact: Suresh, 98280 11223');
});

test('names cannot restyle the message, add lines or reveal notes', () => {
  const lineCount = whatsapp.preview({ entryId: sale.id, kind: 'bill' }).text.split('\n').length;
  ledger.saveParty({ id: sale.partyId, name: 'Ram*\n\n*Paid* _in_ ~full~ `x`\u2028\u202eT', phone: '9876543210', address: '' });
  settings.businessName = 'Shree*\nStores_';
  const { text } = whatsapp.preview({ entryId: sale.id, kind: 'bill' });
  expect(text.split('\n')).toHaveLength(lineCount);
  expect(text).toContain('*Shree Stores*');
  expect(text).toContain('Dear Ram Paid in full x T, here');
});

test('the longest possible message fits the caption limit', () => {
  const wide = '😀'.repeat(60);
  settings.businessName = wide;
  const party = ledger.saveParty(partySchema.parse({ name: wide, phone: '9876543210', gstin: '27AAPFU0939F1ZV' }));
  const long = ledger.saveProduct(productSchema.parse({ name: wide, unit: 'u'.repeat(20), unitPricePaise: 1 }));
  const line = { productId: long.id, quantity: 999999.123456789, unitPricePaise: 9e5, gstRateBp: 4000 };
  const order = purchaseFrom(party.id, long.id, {
    items: Array(60).fill(line), loadingChargePaise: 1e13, dueDate: '2026-01-20', dispatchDate: '2026-01-20', deliveryLocation: 'd'.repeat(300), contactName: wide, contactPhone: '+91 98765 43210 1234', notes: 'secret',
  });
  ledger.addPayment({ entryId: order.id, amountPaise: 1e13, paidOn: '2026-01-12', method: 'cash', note: '' });
  settings.upiId = `${'u'.repeat(45)}@bank`;
  const bill = ledger.saveEntry(
    entrySchema.parse({ type: 'sale', partyId: party.id, items: Array(60).fill({ ...line, gstRateBp: 0 }), loadingChargePaise: 1e13, dueDate: '2026-01-20', dispatchDate: '2026-01-20', orderDate: '2026-01-10', billNo: 'B'.repeat(16) }),
  );
  ledger.addPayment({ entryId: bill.id, amountPaise: 1e13, paidOn: '2026-01-12', method: 'cash', note: '' });
  const sold = whatsapp.preview({ entryId: bill.id, kind: 'bill' }).text;
  expect(sold).toContain(`Pay by UPI: ${settings.upiId}`);
  expect(sold.length).toBeLessThanOrEqual(1000);
  const { text } = whatsapp.preview({ entryId: order.id, kind: 'bill' });
  expect(text).not.toContain('UPI');
  expect(text.length).toBeLessThanOrEqual(1000);
  expect(text.isWellFormed()).toBe(true);
  expect(text).not.toContain('secret');
});

test('a long bill lists its first products and says how many more there are', () => {
  const items = Array.from({ length: 12 }, () => ({ productId: product.id, quantity: 1, unitPricePaise: 10010 }));
  const { text } = whatsapp.preview({ entryId: purchaseFrom(sale.partyId, product.id, { items }).id, kind: 'bill' });
  const shown = text.match(/^\*Feruza\*$/gm).length;
  expect(shown).toBeGreaterThan(3);
  expect(text).toContain(`and ${12 - shown} more products\n`);
});

test('a reminder needs a sale with a balance, and every message needs a clear number', () => {
  const purchase = purchaseFrom(sale.partyId, product.id);
  expect(() => whatsapp.preview({ entryId: purchase.id, kind: 'reminder' })).toThrow('only be sent for a sale');
  ledger.addPayment({ entryId: sale.id, amountPaise: sale.totalPaise, paidOn: '2026-01-12', method: 'cash', note: '' });
  expect(() => whatsapp.preview({ entryId: sale.id, kind: 'reminder' })).toThrow('fully paid');
  ledger.saveParty({ id: sale.partyId, name: 'Ram Traders', phone: '12345678', address: '' });
  expect(() => whatsapp.preview({ entryId: sale.id, kind: 'bill' })).toThrow('not a clear mobile number');
  ledger.saveParty({ id: sale.partyId, name: 'Ram Traders', phone: '', address: '' });
  expect(() => whatsapp.preview({ entryId: sale.id, kind: 'bill' })).toThrow('no phone number');
});

test('send posts the chat id, session, text and key', async () => {
  await expect(whatsapp.send(outgoing())).resolves.toEqual({ to: '+919876543210' });
  expect(sends()).toHaveLength(1);
  expect(sends()[0]).toMatchObject({
    method: 'POST',
    headers: { 'x-api-key': 'waha-key', 'content-type': 'application/json' },
    body: { session: 'shop', chatId: '919876543210@c.us', text: 'Hello' },
  });
});

test('the bill goes first as a PDF with the caption, then the poll', async () => {
  await expect(whatsapp.send(outgoing({ attachBill: true, askReply: true }))).resolves.toEqual({ to: '+919876543210' });
  expect(bills.render).toHaveBeenCalledExactlyOnceWith(sale.id);
  const chat = { session: 'shop', chatId: '919876543210@c.us' };
  expect(sends().map(({ url, body }) => [url, body])).toEqual([
    ['/api/sendFile', { ...chat, caption: 'Hello', file: { mimetype: 'application/pdf', filename: 'Bill-1.pdf', data: Buffer.from('%PDF-test').toString('base64') } }],
    [
      '/api/sendPoll',
      { ...chat, poll: { name: 'Bill No. 25-26/1: did you receive it?', options: ['Received, thank you', 'Query about this bill', 'Please call me'], multipleAnswers: false } },
    ],
  ]);
});

test('the poll shown in the preview is the poll that is sent, for every kind', async () => {
  const order = purchaseFrom(sale.partyId, product.id);
  const cases = [
    [order.id, order.id, 'bill', ['Confirmed', 'Need a change', 'Please call me']],
    [sale.id, '25-26/1', 'reminder', ['Paid already', 'Will pay soon', 'Please call me']],
  ];
  for (const [entryId, number, kind, options] of cases) {
    const { poll } = whatsapp.preview({ entryId, kind });
    expect(poll.options).toEqual(options);
    expect(poll.name).toContain(`No. ${number}`);
    await whatsapp.send(outgoing({ entryId, kind, askReply: true }));
    expect(sends().at(-1).body.poll).toEqual({ ...poll, multipleAnswers: false });
  }
});

test.each([
  ['an error', (response) => json(response, 500, { message: 'boom' }), 'could not send the one-tap question (500). boom'],
  ['a timeout', () => {}, 'did not confirm the one-tap question'],
])('a poll that fails with %s is a warning, because the bill has gone', async (_name, reply, reason) => {
  sendReply = (response, url) => (url === '/api/sendPoll' ? reply(response) : json(response, 201, {}));
  const { warning } = await whatsapp.send(outgoing({ attachBill: true, askReply: true }));
  expect(warning).toContain('The document was sent, so do not send it again.');
  expect(warning).toContain(reason);
  expect(sends().map(({ url }) => url)).toEqual(['/api/sendFile', '/api/sendPoll']);
});

test('no poll follows a bill that failed, and nothing is sent when the PDF fails', async () => {
  sendReply = (response) => json(response, 500, { message: 'boom' });
  await expect(whatsapp.send(outgoing({ attachBill: true, askReply: true }))).rejects.toThrow('could not send the document (500)');
  expect(sends()).toHaveLength(1);
  bills.render.mockRejectedValue(new Error('no PDF'));
  await expect(whatsapp.send(outgoing({ attachBill: true, askReply: true }))).rejects.toThrow('no PDF');
  expect(sends()).toHaveLength(1);
});

test('a reminder for a bill that is now paid is not sent', async () => {
  ledger.addPayment({ entryId: sale.id, amountPaise: sale.totalPaise, paidOn: '2026-01-12', method: 'cash', note: '' });
  await expect(whatsapp.send(outgoing({ kind: 'reminder' }))).rejects.toThrow('fully paid');
  expect(requests).toHaveLength(0);
});

test.each([
  ['error 463', (response) => json(response, 500, { exception: { message: 'server returned error 463' } }), 'new contacts'],
  ['error 475', (response) => json(response, 500, { message: 'error 475' }), 'message limit'],
  ['a 463 only in the echoed text', (response) => json(response, 500, { message: 'boom', request: { body: 'Rs 463' } }), 'boom The message may still have been delivered'],
  ['a timeout', () => {}, 'may still have been delivered'],
  ['a dropped connection', (response) => response.destroy(), 'may still have been delivered'],
  ['a redirect', (response) => response.writeHead(307, { location: '/elsewhere' }).end(), 'redirects to another address'],
])('send reports %s and never retries', async (_name, reply, message) => {
  sendReply = reply;
  await expect(whatsapp.send(outgoing())).rejects.toThrow(message);
  expect(requests).toHaveLength(2);
});

test.each([
  ['STOPPED', 'start it'],
  ['STARTING', 'Wait'],
  ['SCAN_QR_CODE', '/dashboard and scan the QR code'],
  ['PASSKEY_REQUIRED', 'passkey'],
  ['PASSKEY_CONFIRMATION_REQUIRED', 'confirm a code'],
  ['FAILED', 'restart the session'],
  ['constructor', 'reports the status constructor'],
])('session status %s is explained and blocks sending', async (status, message) => {
  sessionReply = (response) => json(response, 200, { status });
  await expect(whatsapp.status()).resolves.toMatchObject({ configured: true, status, message: expect.stringContaining(message) });
  await expect(whatsapp.send(outgoing())).rejects.toThrow(message);
  expect(sends()).toHaveLength(0);
});

test.each([
  ['bad key', (response) => json(response, 401, {}), 'rejected the API key'],
  ['missing session', (response) => json(response, 404, {}), 'no session named "shop"'],
  ['another server', (response) => response.end('<html>'), 'did not reply like WAHA'],
  ['redirect', (response) => response.writeHead(302, { location: 'http://127.0.0.1:9/' }).end(), 'redirects to another address'],
  ['timeout', () => {}, 'did not answer'],
])('status explains: %s', async (_name, reply, message) => {
  sessionReply = reply;
  await expect(whatsapp.status()).rejects.toThrow(message);
});

test('status explains a missing address and a server that is not running', async () => {
  const closed = createServer();
  await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve));
  settings.whatsappUrl = `http://127.0.0.1:${closed.address().port}`;
  await new Promise((resolve) => closed.close(resolve));
  await expect(whatsapp.status()).rejects.toThrow('not reachable');
  settings.whatsappUrl = '';
  await expect(whatsapp.status()).resolves.toMatchObject({ configured: false });
  await expect(whatsapp.send(outgoing())).rejects.toThrow('WAHA address');
});

test('a bill needs a business name first', () => {
  settings.businessName = '';
  expect(() => whatsapp.preview({ entryId: sale.id, kind: 'bill' })).toThrow('Add your business name');
});
