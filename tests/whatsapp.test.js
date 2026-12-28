import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createWhatsapp, normalisePhone } from '../electron/whatsapp';
import { openLedger } from '../models';

let directory;
let ledger;
let server;
let requests;
let sendReply;
let sessionReply;
let settings;
let whatsapp;
let sale;

const json = (response, status, body) => {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
};
const sends = () => requests.filter((request) => request.url === '/api/sendText');

beforeEach(async () => {
  directory = mkdtempSync(path.join(tmpdir(), 'vyapar-'));
  ledger = openLedger(path.join(directory, 'test.sqlite3'));
  const party = ledger.saveParty({ name: 'Ram Traders', phone: '098765-43210', address: '' });
  const product = ledger.saveProduct({ name: 'Feruza', unit: 'kg', unitPricePaise: 10010 });
  sale = ledger.saveEntry({
    type: 'sale', partyId: party.id, productId: product.id, quantity: 2.5, unitPricePaise: 10010, loadingChargePaise: 500, orderDate: '2026-01-10', dueDate: '2026-01-20',
  });
  requests = [];
  sessionReply = (response) => json(response, 200, { name: 'shop', status: 'WORKING' });
  sendReply = (response) => json(response, 201, { id: 'x' });
  server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    requests.push({ method: request.method, url: request.url, headers: request.headers, body: body && JSON.parse(body) });
    if (request.url === '/api/sessions/shop') sessionReply(response);
    else sendReply(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  settings = { businessName: 'Shree Stores', countryCode: '91', whatsappUrl: `http://127.0.0.1:${server.address().port}`, whatsappSession: 'shop' };
  whatsapp = createWhatsapp({ ledger, config: { getPublic: () => settings, getSecret: () => 'waha-key' }, timeoutMs: 500 });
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

test('bill and reminder carry the ledger figures', () => {
  ledger.addPayment({ entryId: sale.id, amountPaise: 5525, paidOn: '2026-01-12', method: 'cash', note: '' });
  const bill = whatsapp.preview({ entryId: sale.id, kind: 'bill' });
  expect(bill.to).toBe('+919876543210');
  for (const part of ['Shree Stores', `Bill No. ${sale.id}`, '10 Jan 2026', 'Feruza', '2.5 kg', '₹100.10', '₹5.00', '₹255.25', '₹55.25', '₹200.00']) {
    expect(bill.text).toContain(part);
  }
  const reminder = whatsapp.preview({ entryId: sale.id, kind: 'reminder' });
  expect(reminder.text).toContain('₹200.00 is pending');
  expect(reminder.text).toContain('Due date: 20 Jan 2026');
});

test('a reminder needs a sale with a balance, and every message needs a clear number', () => {
  const purchase = ledger.saveEntry({ type: 'purchase', partyId: sale.partyId, productId: sale.productId, quantity: 1, unitPricePaise: 100, loadingChargePaise: 0, orderDate: '2026-01-10' });
  expect(() => whatsapp.preview({ entryId: purchase.id, kind: 'reminder' })).toThrow('only be sent for a sale');
  ledger.addPayment({ entryId: sale.id, amountPaise: sale.totalPaise, paidOn: '2026-01-12', method: 'cash', note: '' });
  expect(() => whatsapp.preview({ entryId: sale.id, kind: 'reminder' })).toThrow('fully paid');
  ledger.saveParty({ id: sale.partyId, name: 'Ram Traders', phone: '12345678', address: '' });
  expect(() => whatsapp.preview({ entryId: sale.id, kind: 'bill' })).toThrow('not a clear mobile number');
  ledger.saveParty({ id: sale.partyId, name: 'Ram Traders', phone: '', address: '' });
  expect(() => whatsapp.preview({ entryId: sale.id, kind: 'bill' })).toThrow('no phone number');
});

test('send posts the chat id, session, text and key', async () => {
  await expect(whatsapp.send({ entryId: sale.id, text: 'Hello' })).resolves.toEqual({ to: '+919876543210' });
  expect(sends()).toHaveLength(1);
  expect(sends()[0]).toMatchObject({
    method: 'POST',
    headers: { 'x-api-key': 'waha-key', 'content-type': 'application/json' },
    body: { session: 'shop', chatId: '919876543210@c.us', text: 'Hello' },
  });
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
  await expect(whatsapp.send({ entryId: sale.id, text: 'Hello' })).rejects.toThrow(message);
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
  await expect(whatsapp.send({ entryId: sale.id, text: 'Hello' })).rejects.toThrow(message);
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
  await expect(whatsapp.send({ entryId: sale.id, text: 'Hello' })).rejects.toThrow('not set up');
});
