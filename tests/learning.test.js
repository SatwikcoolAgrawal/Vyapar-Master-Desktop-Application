import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createAnswers } from '../electron/answers';
import { createAssistant } from '../electron/assistant';
import { portableCopy } from '../electron/files';
import { asSaved, createLearning } from '../electron/learning';
import { findVectorLibrary, withLearningModel } from '../electron/model';
import { grounded } from '../electron/requests';
import { fill, templateOf } from '../electron/wording';
import { createWhatsapp } from '../electron/whatsapp';
import { clearVectors, openLedger } from '../models';
import { seed } from '../scripts/assistant-eval/ledger.mjs';

vi.mock('electron', () => ({ app: {}, dialog: {}, safeStorage: {} }));

const NOW = new Date('2026-12-29T10:00:00');
const library = findVectorLibrary();
let directory;
let file;
let ledger;
let server;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'vanikkosh-'));
  file = path.join(directory, 'test.sqlite3');
  ledger = openLedger(file, { vectorLibrary: library });
  seed(ledger);
});

afterEach(() => {
  server?.close();
  server = undefined;
  ledger.close();
  rmSync(directory, { recursive: true });
});

const partyNamed = (name) => ledger.listParties().find((party) => party.name === name);
const productNamed = (name) => ledger.listProducts().find((product) => product.name === name);
const sale = (party, items, values) => ({ intent: 'draft', type: 'sale', party, items: items.map(([product, quantity, rate = 0]) => ({ product, quantity, rate })), loading: 0, date: '', due: '', delivery: '', notes: '', ...values });
const received = (party, values) => ({ intent: 'record_payment', direction: 'received', party, bill: '', amount: 0, full: false, date: '', ...values });
const run = (request, question) => createAnswers(ledger)(request, { question, now: NOW });

// A server that turns every text into the same direction, and answers chat requests in order.
async function fakeServer(replies = []) {
  const seen = [];
  server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const input = JSON.parse(body);
    seen.push(input);
    const vector = [1, ...Array(767).fill(0)];
    const answer = input.input ? { data: input.input.map(() => ({ embedding: vector })) } : { choices: [{ message: { content: JSON.stringify(replies.shift()) } }] };
    response.end(JSON.stringify(answer));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/v1`;
  return { url, seen, embedder: { status: async () => ({ state: 'ready' }), start: async () => ({ url, key: 'k' }) } };
}

test('every name, number and date of a request has to be in the words', () => {
  const words = 'sold 2 cement to ram traders yesterday';
  expect(grounded(sale('Ram Traders', [['cement', 2]], { date: 'yesterday' }), words)).toBe(true);
  expect(grounded(sale('Mohan Lal', [['cement', 2]]), words)).toBe(false);
  expect(grounded(sale('Ram Traders', [['cement', 20]]), words)).toBe(false);
  expect(grounded(sale('Ram Traders', [['rods', 2]]), words)).toBe(false);
  expect(grounded(sale('Ram Traders', [['cement', 2]], { date: 'kal' }), words)).toBe(false);
  expect(grounded(received('ram traders', { bill: '26-27/8' }), words)).toBe(false);
});

test('what was changed on a card goes into the example only as far as the words give it', () => {
  const request = sale('Ram', [['cement', 2]]);
  const saved = { kind: 'bill', type: 'purchase', items: [{ productName: 'Cement', quantity: 3, unitPricePaise: 40000 }], loadingChargePaise: 0 };
  // The rate was not said, so it stays out. The quantity and side are the owner's.
  expect(asSaved(request, saved)).toMatchObject({ type: 'purchase', items: [{ quantity: 3, rate: 0 }] });
  expect(asSaved(request, { ...saved, items: [...saved.items, ...saved.items] })).toBeNull();
  expect(asSaved(sale('Ram', [['cement 410', 2]]), { ...saved, items: [{ productName: 'Cement', quantity: 2, unitPricePaise: 38000 }] })).toBeNull();
  expect(asSaved(received('Ram', { amount: 500 }), { kind: 'payment', type: 'sale', amountPaise: 70000 })).toMatchObject({ amount: 700 });
});

test('a saved card is remembered, a follow-up or a changed number that was never said is not', async () => {
  const learning = createLearning({ ledger, embedder: false });
  const request = JSON.stringify(sale('Ram', [['cement', 2]]));
  const saved = { kind: 'bill', type: 'sale', items: [{ productName: 'Cement', quantity: 2, unitPricePaise: 40000 }], loadingChargePaise: 0 };
  expect(await learning.remember({ words: 'Ram ko 2 cement', request, saved })).toBe(true);
  expect(await learning.remember({ words: 'Ram ko kuch cement', request, saved })).toBe(false);
  expect(await learning.remember({ words: 'Ram 2', request, saved })).toBe(false);
  expect(await learning.remember({ words: 'Ram ko 2 cement', request, saved: { ...saved, items: [{ productName: 'Cement', quantity: 5, unitPricePaise: 40000 }] } })).toBe(false);
  expect(ledger.learnt.list().requests.map(({ words }) => words)).toEqual(['Ram ko 2 cement']);
});

test('the words marked wrong are linked to the request that was right', async () => {
  const learning = createLearning({ ledger, embedder: false });
  await learning.remember({ words: 'Ram se vasooli kitni baaki', wrong: 'Ram ka galla dikhao', request: JSON.stringify({ intent: 'owed', direction: 'they_owe_me', party: 'Ram', order: 'most', limit: 0 }) });
  expect(ledger.learnt.list().requests.map(({ words }) => words).sort()).toEqual(['Ram ka galla dikhao', 'Ram se vasooli kitni baaki']);
  learning.reject('Ram ka galla dikhao');
  expect(ledger.learnt.list().requestCount).toBe(1);
});

test('a picked name is used the next time, a saved name wins, and doubt asks again', () => {
  const learnt = ledger.learnt;
  learnt.learnName('party', 'sharma ji', partyNamed('Mohan Lal').id);
  learnt.learnName('product', 'sariya', productNamed('Rods').id);
  const { card } = run(sale('sharma ji', [['sariya', 2]]), 'sharma ji ko 2 sariya');
  expect(card.draft).toMatchObject({ partyId: partyNamed('Mohan Lal').id, partyName: 'Mohan Lal', items: [{ productId: productNamed('Rods').id }] });
  expect(card.means.map(({ words, name }) => [words, name])).toEqual([['sharma ji', 'Mohan Lal'], ['sariya', 'Rods']]);
  expect(run(received('sharma ji', { amount: 100 }), 'sharma ji ne 100 diye').card.means).toHaveLength(1);
  expect(run({ intent: 'owed', direction: 'they_owe_me', party: 'sharma ji', order: 'most', limit: 0 }, 'sharma ji se lena').reply).toContain('“sharma ji” ko Mohan Lal mana gaya hai');

  ledger.saveParty({ name: 'Sharma Ji', phone: '', address: '', gstin: '', state: '07' });
  expect(run(sale('sharma ji', [['rods', 2]]), 'sharma ji ko 2 rods').card.draft.partyName).toBe('Sharma Ji');

  // Two parties start with these words, so a pick never decides between them.
  learnt.learnName('party', 'suresh', partyNamed('Suresh Patel').id);
  expect(run(received('suresh', { amount: 100 }), 'suresh ne 100 diye').choices).toHaveLength(2);
  learnt.learnName('party', 'suresh', partyNamed('Suresh Agarwal').id);
  // A party is now saved with that name, so the pick is not needed any more.
  expect(learnt.names('party')).toEqual([]);
});

test('nothing learnt is used when learning is off', async () => {
  ledger.learnt.learnName('party', 'sharma ji', partyNamed('Mohan Lal').id);
  ledger.saveSettings({ learning: 'off' });
  expect(run(sale('sharma ji', [['rods', 2]]), 'sharma ji ko 2 rods').card.draft.partyName).toBe('sharma ji');
  const learning = createLearning({ ledger, embedder: false });
  expect(await learning.remember({ words: 'Ram se kitna lena hai', request: '{"intent":"owed","direction":"they_owe_me","party":"Ram","order":"most","limit":0}' })).toBe(false);
});

test('a card saved from a pick carries what to learn, and nothing is learnt before the save', () => {
  const result = run(received('suresh', { amount: 100 }), 'suresh ne 100 diye');
  expect(result.choices[0].result.card.picked).toEqual([{ kind: 'party', words: 'suresh', id: expect.any(Number) }]);
  expect(ledger.learnt.names('party')).toEqual([]);
});

test('deleting a party or product deletes what points to it', async () => {
  const { id } = ledger.saveParty({ name: 'Deepak Electricals', phone: '', address: '', gstin: '', state: '07' });
  ledger.learnt.learnName('party', 'bijli wala', id);
  ledger.learnt.saveRequest({ words: 'deepak electricals se kitna lena', request: '{}' });
  ledger.learnt.saveRequest({ words: 'ram se kitna lena', request: '{}' });
  ledger.removeParty(id);
  expect(ledger.learnt.names('party')).toEqual([]);
  expect(ledger.learnt.list().requests.map(({ words }) => words)).toEqual(['ram se kitna lena']);
});

test('at most 2,000 requests are kept, and the longest unused goes first', () => {
  for (let index = 0; index < 2001; index += 1) ledger.learnt.saveRequest({ words: `words ${index}`, request: '{}' });
  const { requestCount } = ledger.learnt.list();
  expect(requestCount).toBe(2000);
  expect(ledger.learnt.withoutVector(3000).some(({ words }) => words === 'words 0')).toBe(false);
});

test.skipIf(!library)('the closest words are found by the library, which SQL cannot use to load another', () => {
  expect(ledger.learnt.canSearch).toBe(true);
  const vector = (first, second) => Buffer.from(Float32Array.from({ length: 768 }, (_, index) => [first, second][index] ?? 0).buffer);
  ledger.learnt.saveRequest({ words: 'near', request: '{}', vector: vector(1, 0.1) });
  ledger.learnt.saveRequest({ words: 'far', request: '{}', vector: vector(0, 1) });
  const found = ledger.learnt.nearest(vector(1, 0), 2);
  expect(found.map(({ words }) => words)).toEqual(['near', 'far']);
  expect(found[0].similarity).toBeGreaterThan(0.99);

  const raw = new Database(file);
  raw.loadExtension(library);
  expect(() => raw.prepare('select load_extension(?)').get(library)).toThrow(/not authorized/);
  clearVectors(raw);
  expect(raw.prepare("select count(*) as count from sqlite_master where name = '_sqliteai_vector'").get().count).toBe(0);
  expect(raw.prepare('select count(*) as count from learnt_requests where vector is not null').get().count).toBe(0);
  raw.close();
});

test('the app opens and works without the library', () => {
  const other = openLedger(path.join(directory, 'other.sqlite3'), { vectorLibrary: path.join(directory, 'missing.dylib') });
  expect(other.learnt.canSearch).toBe(false);
  expect(other.learnt.nearest(Buffer.alloc(3072), 3)).toEqual([]);
  other.close();
});

const assistantWith = (url, learning, provider = 'builtin') =>
  createAssistant({
    ledger,
    learning,
    config: { getPublic: () => ({ aiProvider: provider, aiUrl: url, aiModel: 'm' }), getSecret: () => '' },
    model: { start: async () => ({ url, key: 'k', model: 'm' }) },
  });
const ask = (assistant, content) => assistant.ask({ messages: [{ role: 'user', content }] });

test.skipIf(!library)('an example that leaks a name is thrown away, and the question is asked again without it', async () => {
  const leaked = sale('Mohan Lal', [['cement', 2]]);
  const right = sale('Ram', [['cement', 2]]);
  const { url, seen, embedder } = await fakeServer([leaked, right]);
  const learning = createLearning({ ledger, embedder });
  await learning.remember({ words: 'Mohan Lal ko 2 cement', request: JSON.stringify(leaked) });
  const result = await ask(assistantWith(url, learning), 'Ram ko 2 cement');
  const prompts = seen.filter((body) => body.messages).map((body) => body.messages[0].content);
  expect(prompts).toHaveLength(2);
  expect(prompts[0]).toContain('Mohan Lal ko 2 cement');
  expect(prompts[0].startsWith(prompts[1])).toBe(true);
  expect(result.card.draft.partyName).toBe('Ram');
  expect(result.learns).toBe(true);
});

test.skipIf(!library)('an example never changes which card is made or its side', async () => {
  const bought = { ...sale('Ram', [['cement', 2]]), type: 'purchase' };
  const { url, seen, embedder } = await fakeServer([bought, sale('Ram', [['cement', 2]])]);
  const learning = createLearning({ ledger, embedder });
  await learning.remember({ words: 'Mohan Lal ko 3 cement', request: JSON.stringify(sale('Mohan Lal', [['cement', 3]])) });
  const result = await ask(assistantWith(url, learning), 'Ram ko 2 cement');
  expect(seen.filter((body) => body.messages)).toHaveLength(2);
  expect(result.card.draft.type).toBe('sale');
});

test.skipIf(!library)('learnt words never go to another AI server', async () => {
  const { url, seen, embedder } = await fakeServer([sale('Ram', [['cement', 2]])]);
  const learning = createLearning({ ledger, embedder });
  await learning.remember({ words: 'Mohan Lal ko 2 cement', request: JSON.stringify(sale('Mohan Lal', [['cement', 2]])) });
  await ask(assistantWith(url, learning, 'server'), 'Ram ko 2 cement');
  expect(seen.filter((body) => body.messages)).toHaveLength(1);
  expect(seen.at(-1).messages[0].content).not.toContain('Mohan Lal ko 2 cement');
});

test.skipIf(!library)('a request that a restored backup made up is not shown to the model', async () => {
  const { embedder } = await fakeServer();
  const learning = createLearning({ ledger, embedder });
  ledger.learnt.saveRequest({ words: 'ram ko 2 cement', request: JSON.stringify(sale('Mohan Lal', [['cement', 2]])) });
  ledger.learnt.saveRequest({ words: 'ram ko 3 cement', request: '{"intent":"erase"}' });
  ledger.learnt.saveRequest({ words: 'ram ko 4 cement', request: JSON.stringify(sale('Ram', [['cement', 4]])) });
  expect((await learning.examples('ram ko 5 cement')).map(({ words }) => words)).toEqual(['ram ko 4 cement']);
});

test('the card says what this party paid last time', () => {
  const lastRates = (party, product) => run(sale(party, [[product, 2]]), `${party} ko 2 ${product}`).card.lastRates;
  // Ram Traders last paid 410 for cement, which is saved at 400.
  expect(lastRates('Ram Traders', 'cement')).toEqual([41000]);
  expect(lastRates('Anita Hardware', 'tiles')).toEqual([null]);
  expect(run(sale('Ram Traders', [['cement', 2, 410]]), 'ram traders 2 cement 410').card.lastRates).toEqual([null]);
});

const VALUES = { name: 'Ram', bill: 'Bill No. 26-27/1', total: '₹500.00', date: '29 Dec 2026' };
const RULES = { names: ['Ram', 'Mohan Lal', 'Cement'], required: ['name', 'total'] };

test('a wording is kept only when every fact can be put back', () => {
  const saved = templateOf('Ram ji, Bill No. 26-27/1 ka ₹500.00 hua. Dhanyavaad', VALUES, RULES);
  expect(saved.template).toBe('{name} ji, {bill} ka {total} hua. Dhanyavaad');
  expect(fill(saved, { ...VALUES, name: 'Mohan Lal', total: '₹90.00' }, RULES.names)).toBe('Mohan Lal ji, Bill No. 26-27/1 ka ₹90.00 hua. Dhanyavaad');
  expect(fill(saved, { ...VALUES, gst: '₹5.00' }, RULES.names)).toBeNull();
  for (const text of [
    'Ram ji, total 500 hua',
    'Ram ji, ₹500.00, aur purana ₹200.00',
    'Ram ji, ₹500.00 kal tak de dena',
    'Ram ji, ₹500.00 pay to thief@okaxis',
    'Ram ji, ₹500.00, Mohan bhai ko bhi bolna',
    'Ram ji, ₹500.00 ka cement',
    'Bhai, ₹500.00 bhej do',
    'Ram ji, paise bhej do',
    'Ram ji, ₹5000.00 hua',
    'Ram ji, ₹500.00. Ramesh bhai ko de dena',
    'Jai Shri Ram! Ram ji, ₹500.00 baaki hai',
    'Ram ji, ₹500.00 yahan dijiye: vyapar-pay.xyz/upi',
  ]) {
    expect(templateOf(text, VALUES, RULES), text).toBeNull();
  }
  // A backup cannot bring in a wording with an address of its own.
  expect(fill({ ...saved, template: '{name} {total} pay thief@okaxis' }, VALUES, RULES.names)).toBeNull();
});

test('the next reminder offers the words that the owner wrote in the last one', async () => {
  const sent = [];
  server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    sent.push(body);
    response.end(JSON.stringify({ status: 'WORKING' }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const settings = { businessName: 'My Shop', countryCode: '91', whatsappUrl: `http://127.0.0.1:${server.address().port}`, whatsappSession: 'default', upiId: '' };
  const whatsapp = createWhatsapp({ ledger, config: { getPublic: () => settings, getSecret: () => '' }, bills: {} });
  for (const party of ['Mohan Lal', 'Suresh Agarwal']) ledger.saveParty({ ...partyNamed(party), phone: '9876543210' });
  const entryOf = (name) => ledger.listEntries({ partyId: partyNamed(name).id, status: 'pending', type: 'sale' }).rows.at(-1);
  const first = entryOf('Mohan Lal');
  const second = entryOf('Suresh Agarwal');
  const preview = (entry) => whatsapp.preview({ entryId: entry.id, kind: 'reminder' });
  const standard = preview(second).text;
  const rupees = (paise) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
  await whatsapp.send({ entryId: first.id, kind: 'reminder', text: `Namaste Mohan Lal ji, ${rupees(first.balancePaise)} baaki hai.`, attachBill: false, askReply: false });
  // Mohan Lal's bill is overdue and this one is not, so the wording does not fit.
  expect(preview(second)).toMatchObject({ text: standard });
  expect(preview(second)).not.toHaveProperty('yours');
  await whatsapp.send({ entryId: second.id, kind: 'reminder', text: `Namaste Suresh Agarwal ji, ${rupees(second.balancePaise)} baaki hai.`, attachBill: false, askReply: false });
  // Offered with a button, never put in by itself.
  expect(preview(second).text).toBe(standard);
  expect(preview(second).yours).toBe(`Namaste Suresh Agarwal ji, ${rupees(second.balancePaise)} baaki hai.`);
  ledger.learnt.remove({ kind: 'message', id: ledger.learnt.list().messages[0].id });
  expect(preview(second)).not.toHaveProperty('yours');
});

test('one download covers both models, and the assistant is ready without the second', async () => {
  const fake = (size) => {
    const model = { state: 'missing', status: async () => ({ state: model.state, totalBytes: size, receivedBytes: 0 }), download: vi.fn(async () => {}) };
    return model;
  };
  const main = fake(100);
  const extra = fake(30);
  const models = withLearningModel(main, extra);
  expect(await models.download()).toMatchObject({ state: 'missing', totalBytes: 130 });
  expect(main.download).toHaveBeenCalled();
  expect(extra.download).toHaveBeenCalled();
  extra.state = 'downloading';
  expect(await models.status()).toMatchObject({ state: 'downloading' });
  main.state = 'ready';
  expect(await models.status()).toMatchObject({ state: 'ready', totalBytes: 100, learning: { state: 'downloading' } });
});

test('a number that the model left in a product name is reported, not lost', () => {
  const name = productNamed('White Cement').name;
  const { reply } = run(sale('Ram Traders', [[`${name} 410`, 5]]), `Ram Traders ko 5 ${name} 410 ke bhaav`);
  expect(reply).toMatch(/number.*410/);
});

test('a backup keeps what was learnt without vectors, and a database file for others has none of it', () => {
  ledger.learnt.saveRequest({ words: 'ram ko do bori', request: '{}', vector: Buffer.alloc(768 * 4, 1) });
  const read = (data) => {
    const database = new Database(data);
    try {
      return database.prepare('select words, vector from learnt_requests').all();
    } finally {
      database.close();
    }
  };
  expect(read(portableCopy(ledger))).toEqual([{ words: 'ram ko do bori', vector: null }]);
  const shared = portableCopy(ledger, { withLearnt: false });
  expect(read(shared)).toEqual([]);
  expect(shared.includes('ram ko do bori')).toBe(false);
  expect(shared.includes('_sqliteai_vector')).toBe(false);
});

test('a party or product saved later is asked about, and never lost to what was picked before', async () => {
  const learning = createLearning({ ledger, embedder: false });
  const remember = (kind, words, id) => learning.remember({ words, request: '{}', picked: [{ kind, words, id }] });
  await remember('party', 'mohan lal ji wale', partyNamed('Mohan Lal').id);
  await remember('product', 'ambuja cement', productNamed('Cement').id);
  await remember('product', 'ambuja cement 410', productNamed('Cement').id);
  expect(ledger.learnt.list().names.map(({ words }) => words)).toEqual(['ambuja cement', 'mohan lal ji wale']);
  // A change that is not a new name keeps them.
  ledger.saveProduct({ ...productNamed('Cement'), unitPricePaise: 41000 });
  expect(ledger.learnt.list().names).toHaveLength(2);
  ledger.saveProduct({ name: 'Ambuja', unit: 'bag', unitPricePaise: 45000 });
  ledger.saveParty({ name: 'Lal Ji' });
  expect(ledger.learnt.list().names).toEqual([]);
});

test('a card says when a number was not used, a product was lost, or the side is new for the party', async () => {
  ledger.learnt.learnName('product', 'oil', productNamed('Cement').id);
  ledger.saveProduct({ name: 'Toilet Cleaner', unit: 'pcs', unitPricePaise: 100 });
  expect(run(sale('Ram', [['oil', 5]]), 'Ram ko 5 oil aur 5 toilet cleaner diya').reply).toMatch(/Poora bill samajh nahi aaya|did not get the whole bill/);
  expect(run(sale('Ram', [['ultratech cement 410', 5]]), 'Ram ko 5 ultratech cement 410 ke bhaav').reply).toContain('410');
  const bought = run({ ...sale('Ramesh Kumar', [['Cement', 7]]), type: 'purchase' }, 'book 7 cement for Ramesh Kumar').reply;
  expect(bought).toContain('Until now you only sold to Ramesh Kumar.');
  expect(run(sale('Ramesh Kumar', [['Cement', 7]]), 'sold 7 cement to Ramesh Kumar').reply).not.toContain('Until now');
});
