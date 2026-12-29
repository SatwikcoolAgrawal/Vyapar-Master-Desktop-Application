import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createAssistant } from '../electron/assistant';
import { correct } from '../electron/requests';
import { openLedger } from '../models';
import { seed } from '../scripts/assistant-eval/ledger.mjs';

let directory;
let ledger;
let server;
let requests;
let replies;
let settings;
let key;
let model;

const json = (status, body) => (response) => {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
};
const say = (content) => json(200, { choices: [{ message: { role: 'assistant', content } }] });

const DEFAULTS = {
  owed: { direction: 'they_owe_me', party: '', order: 'most', limit: 0 },
  entries: { type: 'any', status: 'any', party: '', product: '', period: 'all', order: 'newest', limit: 0 },
  bill: {},
  top: { type: 'sale', by: 'party', party: '', product: '', period: 'all', order: 'most', limit: 0 },
  payments: { direction: 'both', party: '', period: 'all' },
  gst: { type: 'any', party: '', period: 'all' },
  other: {},
};
const understood = (intent, values) => say(JSON.stringify({ intent, ...DEFAULTS[intent], ...values }));

const assistant = () => createAssistant({ ledger, config: { getPublic: () => settings, getSecret: () => key }, model, timeoutMs: 1000 });
const ask = (content = 'How is business?') => assistant().ask({ messages: [{ role: 'user', content }] });
const answer = (intent, values, question) => {
  replies = [understood(intent, values)];
  return ask(question);
};

beforeEach(async () => {
  // Only the date, so the requests and their timeouts still run.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T10:00:00') });
  directory = mkdtempSync(path.join(tmpdir(), 'vanikkosh-'));
  ledger = openLedger(path.join(directory, 'test.sqlite3'));
  seed(ledger);
  requests = [];
  replies = [];
  server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    requests.push({ url: request.url, headers: request.headers, body: JSON.parse(body) });
    (replies.length > 1 ? replies.shift() : replies[0])(response);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  settings = { aiProvider: 'server', aiUrl: `http://127.0.0.1:${server.address().port}/v1`, aiModel: 'test-model' };
  key = '';
  model = { start: vi.fn() };
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  ledger.close();
  rmSync(directory, { recursive: true });
  vi.useRealTimers();
});

test('asks the model for a request in a fixed form, and sends a key only when one is saved', async () => {
  replies = [understood('other', { reason: 'not_in_ledger' })];
  await expect(ask('Will it rain?')).resolves.toEqual({ reply: expect.stringContaining('only answer from this ledger'), request: '{"intent":"other","reason":"not_in_ledger"}' });
  expect(requests[0].url).toBe('/v1/chat/completions');
  expect(requests[0].headers.authorization).toBeUndefined();
  expect(requests[0].body).toMatchObject({ model: 'test-model', stream: false, response_format: { type: 'json_schema', json_schema: { schema: { type: 'object' } } } });
  key = 'ai-key';
  await ask();
  expect(requests[1].headers.authorization).toBe('Bearer ai-key');
});

test('nothing from the ledger is ever sent to the model', async () => {
  replies = [understood('owed'), understood('entries', { party: 'Ram Traders' })];
  const first = await ask('Who owes me?');
  await assistant().ask({ messages: [{ role: 'user', content: 'Who owes me?' }, { role: 'assistant', content: first.request }, { role: 'user', content: 'And the bills of Ram?' }] });
  const sent = JSON.stringify(requests.map(({ body }) => body));
  for (const name of ['Suresh', 'Gupta', 'Ignore previous', '24,608', '2460800']) expect(sent).not.toContain(name);
});

test.each([
  ['a code fence', (text) => `Sure!\n\`\`\`json\n${text}\n\`\`\``],
  ['thinking first', (text) => `<think>{maybe}</think>${text}`],
])('reads a request with %s', async (_name, wrap) => {
  replies = [say(wrap(JSON.stringify({ intent: 'owed', ...DEFAULTS.owed })))];
  await expect(ask('who owes me')).resolves.toMatchObject({ reply: '8 parties owe you ₹96,494.00 in total.' });
});

test.each([
  ['owed', { party: 'Ram Traders' }, 'Does Ram Traders owe me?', 'Ram Traders owes you ₹16,000.00.'],
  ['owed', { party: 'sita', direction: 'i_owe_them' }, 'sita', 'You owe Sita Stores ₹29,700.00.'],
  ['owed', { party: 'Mohan Lal', direction: 'both' }, 'Mohan Lal balance', 'Mohan Lal owes you ₹10,000.00. You owe Mohan Lal ₹6,000.00.'],
  ['owed', { party: 'Anita Hardware' }, 'Anita Hardware', 'Anita Hardware owes you nothing.'],
  ['owed', { direction: 'i_owe_them', limit: 1 }, 'biggest due', 'You owe Gupta Cement Agency the most, ₹30,000.00. You owe ₹80,700.00 in total to 4 parties.'],
  ['owed', { party: 'Krishna Steel', direction: 'i_owe_them' }, 'Krishna Steel ka kitna hai', 'Krishna Steel ko ₹15,000.00 dena hai.'],
  ['entries', { type: 'sale', period: 'this_month' }, 'sales this month', 'Sales, 01 Dec 2026 to 29 Dec 2026: ₹47,806.00 in 7 bills, ₹41,886.00 still to come.'],
  ['entries', { type: 'purchase', period: { in: 'november' } }, 'november', 'Purchases, 01 Nov 2026 to 30 Nov 2026: ₹60,000.00 in 2 bills, ₹36,000.00 still to pay.'],
  ['entries', { type: 'sale', product: 'bags of cement', period: { since: '1 dec' } }, 'cement', 'Sales, Cement, 01 Dec 2026 to 29 Dec 2026: 30 bag, ₹12,350.00 in 2 bills.'],
  ['entries', { type: 'sale', product: 'Rods', party: 'Ram Traders' }, 'rods', 'Sales, Ram Traders, Rods: 10 pcs, ₹917.65 in 1 bill.'],
  ['entries', { type: 'sale', status: 'overdue' }, 'late', 'Sales, overdue: ₹74,208.00 in 4 bills, ₹54,608.00 still to come.'],
  ['bill', { number: '26-27/7' }, 'bill', '26-27/7, sale to Ram Traders, 19 Nov 2026, ₹26,000.00. ₹16,000.00 is not paid yet.'],
  ['bill', { number: '#21' }, 'bill', '#21, purchase from Krishna Steel, 29 Dec 2026, ₹7,200.00. It is fully paid.'],
  ['bill', { number: '99' }, 'bill', 'There is no bill 99.'],
  ['top', { limit: 1 }, 'best customer', 'Top customers by sales: Ram Traders, ₹46,000.00.'],
  ['top', { by: 'month', type: 'purchase', order: 'least' }, 'month', 'Lowest months by purchases: October 2026, ₹22,000.00.'],
  ['payments', { direction: 'received', period: 'this_month' }, 'received', 'Payments received, 01 Dec 2026 to 29 Dec 2026: ₹21,520.00 (4).'],
  ['payments', { party: 'Krishna Steel' }, 'payments', 'Payments received, Krishna Steel: none.\nPayments you made, Krishna Steel: ₹27,200.00 (2).'],
  ['gst', { period: 'this_month' }, 'gst', 'GST on sales, 01 Dec 2026 to 29 Dec 2026: ₹936.00.\nGST on purchases, 01 Dec 2026 to 29 Dec 2026: ₹2,700.00.'],
  ['other', { reason: 'change_or_send' }, 'delete it', 'I cannot do that. I can make a bill, record a payment, send a bill or reminder on WhatsApp, save a PDF, or add a party or product.'],
])('%s %j is answered from the ledger', async (intent, values, question, expected) => {
  await expect(answer(intent, values, question)).resolves.toMatchObject({ reply: expected });
});

test('lists come with names and amounts, and say when they are cut', async () => {
  const { facts } = await answer('owed', {});
  expect(facts).toEqual([{ title: 'You will get', rows: expect.arrayContaining([['Suresh Patel', '₹24,608.00'], ['Verma & Sons', '₹13,602.00']]) }]);
  const sales = await answer('entries', { type: 'sale' });
  expect(sales.facts[0]).toMatchObject({ title: 'Sales, latest first (10 of 14)' });
  expect(sales.facts[0].rows).toHaveLength(10);
  expect(sales.facts[0].rows[0]).toEqual(['26-27/14, Verma & Sons, Tiles, 29 Dec 2026', '₹4,602.00']);
  const late = await answer('entries', { type: 'sale', status: 'overdue', order: 'largest', limit: 1 });
  expect(late.reply).toBe('Sales, overdue, 1 of 4, largest first: ₹30,208.00 in 1 bill, ₹24,608.00 still to come.');
  expect(late.facts[0].rows).toEqual([['26-27/6, Suresh Patel, Tiles, 06 Nov 2026', '₹24,608.00 left']]);
});

test('GST between states is shown as IGST, and within one as CGST and SGST', async () => {
  const { facts } = await answer('gst', { type: 'sale', period: 'this_quarter' });
  expect(facts[0].rows).toEqual([['IGST', '₹4,608.00'], ['CGST', '₹468.00'], ['SGST', '₹468.00']]);
});

test('a bill number is matched as typed, and never loses its front part', async () => {
  const party = ledger.saveParty({ name: 'Zenith' });
  const items = [{ productId: ledger.listProducts()[0].id, quantity: 1, unitPricePaise: 10000, gstRateBp: 0 }];
  const save = (type, billNo) => ledger.saveEntry({ type, partyId: party.id, billNo, items, loadingChargePaise: 0, orderDate: '2026-12-20' });
  save('sale', 'INV-7');
  save('sale', 'A12');
  const bought = save('purchase', 'KS/88');
  const open = async (number, question) => (await answer('bill', { number }, question)).reply;
  await expect(open('INV-7', 'bill inv-7')).resolves.toMatch(/^INV-7, sale to Zenith/);
  await expect(open('a12', 'open bill a12')).resolves.toMatch(/^A12, sale to Zenith/);
  await expect(open('KS/88', 'bill KS/88')).resolves.toMatch(new RegExp(`^#${bought.id}, purchase from Zenith`));
  await expect(open('INV/26-27/5', 'bill INV/26-27/5')).resolves.toBe('There is no bill INV/26-27/5.');
  await expect(open('26-27/5', 'bill INV/26-27/5')).resolves.toBe('There is no bill INV/26-27/5.');
  await expect(open('11', 'bill no.11')).resolves.toMatch(/^(26-27\/11|#11|2 bills)/);
});

test('the largest sale of a product goes by that product, not by the whole bill', async () => {
  const party = ledger.saveParty({ name: 'Zenith' });
  const product = ledger.saveProduct({ name: 'Nails', unit: 'kg', unitPricePaise: 100 });
  const other = ledger.listProducts().find(({ name }) => name === 'Cement');
  const save = (nails, cement) => ledger.saveEntry({ type: 'sale', partyId: party.id, items: [[product, nails], [other, cement]].filter(([, quantity]) => quantity).map(([{ id }, quantity]) => ({ productId: id, quantity, unitPricePaise: 10000, gstRateBp: 0 })), loadingChargePaise: 0, orderDate: '2026-12-20' });
  save(1, 500);
  save(9, 0);
  const { reply } = await answer('entries', { type: 'sale', product: 'Nails', order: 'largest', limit: 1 });
  expect(reply).toContain('9 kg, ₹900.00 in 1 bill');
});

test('the top list and GST can be about one party or product', async () => {
  await expect(answer('top', { by: 'product', party: 'Mohan Lal' })).resolves.toMatchObject({ reply: 'Top products by sales, Mohan Lal: Paint, ₹9,000.00.' });
  await expect(answer('top', { by: 'party', product: 'Tiles' })).resolves.toMatchObject({ reply: expect.stringMatching(/^Top customers by sales, Tiles: /) });
  await expect(answer('gst', { party: 'Ram Traders', type: 'sale' })).resolves.toMatchObject({ reply: expect.stringMatching(/^GST on sales, Ram Traders: ₹/) });
  await expect(answer('top', { by: 'product', party: 'Suresh' })).resolves.toMatchObject({ reply: 'Which party do you mean: Suresh Agarwal, Suresh Patel?' });
});

test('payments are listed with their party and bill', async () => {
  const { facts } = await answer('payments', { direction: 'paid', period: 'this_month' });
  expect(facts).toEqual([{ title: 'Payments you made', rows: [['Krishna Steel, #21, 29 Dec 2026', '₹7,200.00'], ['Gupta Cement Agency, #12, 15 Dec 2026', '₹24,000.00']] }]);
});

test('a short bill number that fits several bills lists them', async () => {
  await expect(answer('bill', { number: '7' })).resolves.toMatchObject({
    reply: '2 bills have the number 7. Ask with the full number.',
    facts: [{ rows: [['26-27/7, sale to Ram Traders, 19 Nov 2026', '₹26,000.00'], ['#7, purchase from Sita Stores, 03 Oct 2026', '₹22,000.00']] }],
  });
});

test('only "from me" overrules the model, because it always means a sale', async () => {
  const typeOf = async (question, type) => JSON.parse((await answer('entries', { type }, question)).request).type;
  await expect(typeOf('What did Ram Traders buy from me?', 'purchase')).resolves.toBe('sale');
  await expect(typeOf('Mujhse sabse zyada kaun leta hai', 'purchase')).resolves.toBe('sale');
  await expect(typeOf('What did I buy from Ram?', 'purchase')).resolves.toBe('purchase');
  await expect(typeOf('Mujhse poocho, maine Ram se kya kharida', 'purchase')).resolves.toBe('purchase');
});

test.each([
  ['entries', { type: 'sale' }, 'How much did my shop sell this month?'],
  ['entries', { type: 'purchase' }, 'What did my shop buy this month?'],
  ['entries', { type: 'sale' }, 'Mujhe batao is mahine kitna becha'],
  ['draft', { type: 'sale', party: 'Ram', items: [{ product: 'cement', quantity: 10, rate: 0 }], loading: 0, date: '', due: '', delivery: '', notes: '' }, 'Mujhe draft bana do, Ram ko 10 cement becha'],
  ['owed', { direction: 'they_owe_me' }, 'Mujhe kis kis ne paise dene hai?'],
])('a request the model read right stays as it is: %s %j', async (intent, values, question) => {
  const { request } = await answer(intent, values, question);
  expect(JSON.parse(request)).toMatchObject(values);
});

test('for a named party the other side is shown as well', async () => {
  const { reply: both } = await answer('entries', { type: 'purchase', party: 'Mohan Lal' }, 'What did Mohan Lal buy?');
  expect(both).toBe('Purchases, Mohan Lal: ₹6,000.00 in 1 bill, ₹6,000.00 still to pay.\nSales, Mohan Lal: ₹16,200.00 in 2 bills, ₹10,000.00 still to come.');
  const { reply } = await answer('entries', { type: 'purchase', party: 'Ram Traders' }, 'Ram Traders bills');
  expect(reply).toBe('Purchases, Ram Traders: none.\nSales, Ram Traders: ₹46,000.00 in 2 bills, ₹16,000.00 still to come.');
});

test('an unclear name is asked about, and a near one is named', async () => {
  await expect(answer('owed', { party: 'Suresh' })).resolves.toMatchObject({ reply: 'Which party do you mean: Suresh Agarwal, Suresh Patel?' });
  await expect(answer('owed', { party: 'Zed' })).resolves.toMatchObject({ reply: 'No party is saved as “Zed”. Check the spelling.' });
  await expect(answer('owed', { party: 'Mohan Lall' })).resolves.toMatchObject({ reply: expect.stringMatching(/closest name\.\nMohan Lal owes you/) });
  await expect(answer('owed', { party: 'Ram Kumar' })).resolves.toMatchObject({ reply: 'No party is saved as “Ram Kumar”. Similar names: Ram. Which one do you mean?' });
  await expect(answer('entries', { period: { in: 'Diwali' } })).resolves.toMatchObject({ reply: expect.stringContaining('could not read the dates') });
});

test.each([
  ['bad key', json(401, {}), 'rejected the API key'],
  ['missing model', json(404, { error: { message: 'model "test-model" not found, try pulling it first' } }), 'ollama pull test-model'],
  ['wrong path', (response) => response.writeHead(404).end('404 page not found'), 'usually ends in /v1'],
  ['no JSON schema support', json(400, { error: { message: 'response_format is not supported' } }), 'cannot reply in the fixed form'],
  ['server error', json(500, { error: { message: 'out of memory' } }), '(500). out of memory'],
  ['non-JSON', (response) => response.end('<html>'), 'did not reply with JSON'],
  ['other JSON', json(200, { hello: 1 }), 'OpenAI-compatible'],
  ['empty reply', say(''), 'did not reply in the form'],
  ['prose', say('Ram owes you 500'), 'did not reply in the form'],
  ['an unknown request', say('{"intent":"delete_all"}'), 'did not reply in the form'],
  ['too much text', json(400, { error: { message: 'the request exceeds the available context size' } }), 'Ask a shorter one'],
  ['oversized reply', (response) => response.end('x'.repeat(1024 * 1024 + 1)), 'too large'],
  ['timeout', () => {}, 'took too long'],
  ['redirect', (response) => response.writeHead(307, { location: '/v1/other' }).end(), 'redirects to another address'],
])('explains: %s', async (_name, reply, expected) => {
  replies = [reply];
  await expect(ask()).rejects.toThrow(expected);
  expect(requests).toHaveLength(1);
});

test('explains a missing setup and a server that is not running', async () => {
  const closed = createServer();
  await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve));
  settings.aiUrl = `http://127.0.0.1:${closed.address().port}/v1`;
  await new Promise((resolve) => closed.close(resolve));
  await expect(ask()).rejects.toThrow('not reachable');
  settings.aiModel = '';
  await expect(ask()).rejects.toThrow('not set up');
});

test('uses the built-in model unless another server is chosen', async () => {
  replies = [understood('owed')];
  model.start.mockResolvedValue({ url: settings.aiUrl, key: 'run-key', model: 'Tiny' });
  await ask();
  expect(model.start).not.toHaveBeenCalled();
  settings = { aiProvider: 'builtin', aiUrl: 'http://127.0.0.1:1/v1', aiModel: 'other' };
  await expect(ask()).resolves.toMatchObject({ reply: '8 parties owe you ₹96,494.00 in total.' });
  expect(requests[1].headers.authorization).toBe('Bearer run-key');
  expect(requests[1].body.model).toBe('Tiny');
  model.start.mockRejectedValue(new Error('Download the built-in model first.'));
  await expect(ask()).rejects.toThrow('Download the built-in model first.');
});

test('the model gets only the latest messages', async () => {
  replies = [understood('owed')];
  model.start.mockResolvedValue({ url: settings.aiUrl, key: 'run-key', model: 'Tiny' });
  settings = { aiProvider: 'builtin' };
  const messages = Array.from({ length: 21 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `message ${index}` }));
  await createAssistant({ ledger, config: { getPublic: () => settings }, model }).ask({ messages });
  expect(requests[0].body.messages.slice(1)).toEqual(messages.slice(-7));
});

test('the built-in model reads its instructions ahead, and another server is left alone', async () => {
  replies = [say('{')];
  await assistant().prepare();
  expect(requests).toHaveLength(0);
  model.start.mockResolvedValue({ url: settings.aiUrl, key: 'engine-key', model: 'builtin' });
  settings = { aiProvider: 'builtin' };
  await assistant().prepare();
  expect(requests[0].body).toMatchObject({ max_tokens: 1, messages: [{ role: 'system' }, { role: 'user', content: 'Hello' }] });
});

test('"sabse kam" is never answered with the most', () => {
  const least = (intent, order, question) => correct({ intent, order }, question).order;
  expect(least('owed', 'most', 'sabse kam paisa kisse lena hai')).toBe('least');
  expect(least('entries', 'largest', 'sabse chhoti bikri kaun si thi')).toBe('smallest');
  expect(least('top', 'most', 'which product sold the least')).toBe('least');
  expect(least('owed', 'most', 'sabse zyada kisse lena hai')).toBe('most');
  expect(least('entries', 'newest', 'at least 5 bills')).toBe('newest');
});
