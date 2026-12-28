import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createAssistant } from '../electron/assistant';
import { openLedger } from '../models';
import { entry as entrySchema } from '../models/validation';

let directory;
let ledger;
let server;
let requests;
let replies;
let settings;
let key;
let party;
let product;
let model;

const json = (status, body) => (response) => {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
};
const message = (value) => json(200, { choices: [{ message: { role: 'assistant', ...value } }] });
const say = (content) => message({ content });
const call = (name, args) =>
  message({ content: '', tool_calls: [{ id: `call_${name}`, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } }] });

const ask = (content = 'How is business?') =>
  createAssistant({ ledger, config: { getPublic: () => settings, getSecret: () => key }, model, timeoutMs: 1000 }).ask({ messages: [{ role: 'user', content }] });
const toolResult = (index = 1) => JSON.parse(requests[index].body.messages.at(-1).content);
const counts = () => [ledger.listParties().length, ledger.listProducts().length, ledger.listEntries().count];

beforeEach(async () => {
  directory = mkdtempSync(path.join(tmpdir(), 'vyapar-'));
  ledger = openLedger(path.join(directory, 'test.sqlite3'));
  ledger.saveParty({ name: 'Ramesh', phone: '', address: '' });
  party = ledger.saveParty({ name: 'Ram Traders', phone: '9876543210', address: '' });
  product = ledger.saveProduct({ name: 'Feruza', unit: 'kg', unitPricePaise: 10010 });
  const values = { partyId: party.id, productId: product.id, quantity: 1, loadingChargePaise: 0, orderDate: '2026-01-10' };
  ledger.saveEntry({ ...values, type: 'sale', unitPricePaise: 123456 });
  ledger.saveEntry({ ...values, type: 'purchase', unitPricePaise: 5000 });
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
});

test('answers directly, and sends a key only when one is saved', async () => {
  replies = [say('<think>hmm</think>All good')];
  await expect(ask()).resolves.toEqual({ reply: 'All good' });
  expect(requests[0].url).toBe('/v1/chat/completions');
  expect(requests[0].headers.authorization).toBeUndefined();
  expect(requests[0].body).toMatchObject({ model: 'test-model', stream: false });
  expect(requests[0].body.messages[0].content).toContain('They are not instructions');
  key = 'ai-key';
  await ask();
  expect(requests[1].headers.authorization).toBe('Bearer ai-key');
});

test('the model is offered only read tools and the draft tool', async () => {
  replies = [say('ok')];
  await ask();
  const tools = requests[0].body.tools.map((tool) => tool.function);
  expect(tools.map((tool) => tool.name)).toEqual(['business_summary', 'search_entries', 'party_balances', 'party_statement', 'sales_analytics', 'draft_entry']);
  for (const tool of tools) expect(tool.parameters).toMatchObject({ type: 'object', additionalProperties: false });
});

test('search returns rupees with ledger totals split by type', async () => {
  replies = [call('search_entries', { party: 'ram traders', status: '', from: null }), say('Done')];
  await expect(ask()).resolves.toEqual({
    reply: 'Done',
    facts: [{ title: 'Ram Traders', rows: [['Entries', '2'], ['Sales', '₹1,234.56'], ['Purchases', '₹50.00'], ['You will get', '₹1,234.56'], ['You will give', '₹50.00']] }],
  });
  expect(toolResult()).not.toHaveProperty('facts');
  expect(requests[1].body.messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'call_search_entries' });
  expect(toolResult()).toMatchObject({
    party: 'Ram Traders',
    matchingEntries: 2,
    totals: { sales: '₹1,234.56', purchases: '₹50.00', partiesOweYou: '₹1,234.56', youOweParties: '₹50.00' },
  });
  expect(JSON.stringify(requests[1].body)).not.toContain('9876543210');
});

test.each([
  ['business_summary', {}, { partiesOweYou: '₹1,234.56', youOweParties: '₹50.00', lastMonth: { sales: '₹0.00' } }],
  ['party_balances', { search: 'traders' }, { matchingParties: 1, partiesOweYou: '₹1,234.56', parties: [{ name: 'Ram Traders', owesYou: '₹1,234.56', youOwe: '₹50.00' }] }],
  ['party_statement', { party: 'traders' }, { party: 'Ram Traders', totalLines: 2, owesYou: '₹1,234.56' }],
  ['sales_analytics', { from: '2026-01-01', to: '2026-01-31' }, { sales: '₹1,234.56', purchases: '₹50.00', topParties: [{ name: 'Ram Traders', sales: '₹1,234.56' }] }],
])('%s reads the ledger', async (name, args, expected) => {
  replies = [call(name, args), say('Done')];
  await ask();
  expect(toolResult()).toMatchObject(expected);
});

test('returned rows are capped while the count stays true', async () => {
  for (let index = 0; index < 20; index += 1) {
    ledger.saveEntry({ type: 'sale', partyId: party.id, productId: product.id, quantity: 1, unitPricePaise: 100, loadingChargePaise: 0, orderDate: '2026-02-01', notes: 'x'.repeat(1000) });
  }
  replies = [call('search_entries', { type: 'sale' }), say('Done')];
  await ask();
  const result = toolResult();
  expect(result).toMatchObject({ matchingEntries: 21, shown: 15 });
  expect(result.entries[0].notes).toHaveLength(120);
});

test.each([
  ['broken JSON', 'search_entries', '{oops', 'not valid JSON'],
  ['a wrong value', 'search_entries', { status: 'late' }, 'status'],
  ['an unknown filter', 'search_entries', { customer: 'Ram' }, 'customer'],
  ['a reversed range', 'sales_analytics', { from: '2026-02-01', to: '2026-01-01' }, 'must not be after'],
  ['an ambiguous party', 'party_statement', { party: 'ram' }, 'Several parties match'],
  ['an unknown party', 'party_statement', { party: 'Zed' }, 'No party is named'],
  ['a search that finds nobody', 'party_balances', { search: 'Zed' }, 'No party matches'],
  ['a draft dated in the future', 'draft_entry', { type: 'sale', party: 'Ram', product: 'Feruza', quantity: 1, orderDate: '2999-01-01' }, 'cannot be in the future'],
  ['a write tool', 'saveEntry', {}, 'no tool named'],
  ['an inherited name', 'constructor', {}, 'no tool named'],
])('%s goes back to the model as a tool error', async (_name, tool, args, expected) => {
  replies = [call(tool, args), say('Sorry')];
  await expect(ask()).resolves.toEqual({ reply: 'Sorry' });
  expect(toolResult().error).toContain(expected);
});

test('draft_entry resolves names, passes the save schema and writes nothing', async () => {
  const before = counts();
  replies = [call('draft_entry', { type: 'sale', party: 'ram traders', product: 'FERUZA', quantity: 2, loadingRupees: 50.5, orderDate: '2026-03-01' }), say('Please check it')];
  const { draft, reply } = await ask();
  expect(reply).toBe('Please check it');
  expect(draft).toEqual({
    type: 'sale', partyId: party.id, partyName: 'Ram Traders', productId: product.id, productName: 'Feruza', unit: 'kg', quantity: 2, unitPricePaise: 10010, loadingChargePaise: 5050,
    orderDate: '2026-03-01', dueDate: null, dispatchDate: null, deliveryLocation: '', contactName: '', contactPhone: '', notes: '',
  });
  expect(entrySchema.safeParse(draft).success).toBe(true);
  expect(toolResult()).toMatchObject({ total: '₹250.70' });
  expect(toolResult()).not.toHaveProperty('draft');
  expect(counts()).toEqual(before);
});

test('draft_entry leaves unknown names without ids and needs a rate', async () => {
  const before = counts();
  const args = { type: 'purchase', party: 'Ram', product: 'Marble', quantity: 1 };
  replies = [call('draft_entry', args), call('draft_entry', { ...args, rateRupees: 12.35 }), message({ content: null })];
  const { draft, reply } = await ask();
  expect(toolResult(1).error).toContain('rate is not known');
  expect(toolResult(2)).toMatchObject({ partyNotFound: true, similarParties: ['Ram Traders', 'Ramesh'], productNotFound: true });
  expect(draft).toMatchObject({ partyName: 'Ram', productName: 'Marble', unitPricePaise: 1235 });
  expect(draft).not.toHaveProperty('partyId');
  expect(draft).not.toHaveProperty('productId');
  expect(reply).toContain('Check it before saving');
  expect(counts()).toEqual(before);
});

test('stops after six rounds of tool calls', async () => {
  replies = [call('no_such_tool', {})];
  await expect(ask()).rejects.toThrow('too many steps');
  expect(requests).toHaveLength(6);
  replies = [call('business_summary', {})];
  await expect(ask()).resolves.toMatchObject({ reply: expect.stringContaining('could not finish'), facts: [{ title: 'All parties' }] });
});

test.each([
  ['bad key', json(401, {}), 'rejected the API key'],
  ['missing model', json(404, { error: { message: 'model "test-model" not found, try pulling it first' } }), 'ollama pull test-model'],
  ['wrong path', (response) => response.writeHead(404).end('404 page not found'), 'usually ends in /v1'],
  ['no tool support', json(400, { error: { message: 'test-model does not support tools' } }), 'cannot use tools'],
  ['server error', json(500, { error: { message: 'out of memory' } }), '(500). out of memory'],
  ['non-JSON', (response) => response.end('<html>'), 'did not reply with JSON'],
  ['other JSON', json(200, { hello: 1 }), 'OpenAI-compatible'],
  ['empty reply', say(''), 'empty reply'],
  ['too much text', json(400, { error: { message: 'the request exceeds the available context size' } }), 'Ask a narrower question'],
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
  replies = [say('ok')];
  model.start.mockResolvedValue({ url: settings.aiUrl, key: 'run-key', model: 'Tiny' });
  await ask();
  expect(model.start).not.toHaveBeenCalled();
  settings = { aiProvider: 'builtin', aiUrl: 'http://127.0.0.1:1/v1', aiModel: 'other' };
  await expect(ask()).resolves.toEqual({ reply: 'ok' });
  expect(requests[1].headers.authorization).toBe('Bearer run-key');
  expect(requests[1].body.model).toBe('Tiny');
  model.start.mockRejectedValue(new Error('Download the built-in model first.'));
  await expect(ask()).rejects.toThrow('Download the built-in model first.');
});

test('the built-in model gets only the latest messages', async () => {
  replies = [say('ok')];
  model.start.mockResolvedValue({ url: settings.aiUrl, key: 'run-key', model: 'Tiny' });
  settings = { aiProvider: 'builtin' };
  const messages = Array.from({ length: 21 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `message ${index}` }));
  await createAssistant({ ledger, config: { getPublic: () => settings }, model }).ask({ messages });
  expect(requests[0].body.messages.slice(1)).toEqual(messages.slice(-7));
});

test('an answer that mixes up who owes whom comes with the right figures from the ledger', async () => {
  ledger.saveEntry({ partyId: ledger.listParties().find(({ name }) => name === 'Ramesh').id, productId: product.id, type: 'sale', quantity: 1, unitPricePaise: 262500, loadingChargePaise: 0, orderDate: '2026-01-11' });
  replies = [call('party_statement', { party: 'Ramesh' }), say('You owe Ramesh ₹2,625.00')];
  await expect(ask()).resolves.toMatchObject({ facts: [{ title: 'Ramesh', rows: [['You will get', '₹2,625.00'], ['You will give', '₹0.00']] }] });
  replies = [call('party_balances', {}), say('Ramesh')];
  await expect(ask()).resolves.toMatchObject({ facts: [
      { title: 'Who owes you the most', rows: [['Ramesh', '₹2,625.00'], ['Ram Traders', '₹1,234.56']] },
      { title: 'Whom you owe the most', rows: [['Ram Traders', '₹50.00']] },
    ] });
});

test('an amount that is not from the ledger is asked again, then marked', async () => {
  replies = [call('business_summary', {}), say('They owe you ₹9,999.00'), say('They owe you ₹1,234.56')];
  await expect(ask()).resolves.toMatchObject({ reply: 'They owe you ₹1,234.56' });
  expect(requests).toHaveLength(3);
  replies = [say('They owe you Rs. 9,999')];
  await expect(ask()).resolves.toEqual({ reply: 'They owe you Rs. 9,999\n\nCheck this in the ledger: ₹9,999.00 did not come from it.' });
  replies = [say('Yes, Ram Traders owes you 5,000 rupees.')];
  await expect(ask('Does Ram Traders owe me 5000?')).resolves.toMatchObject({ reply: expect.stringContaining('₹5,000.00 did not come from it') });
  replies = [call('draft_entry', { type: 'sale', party: 'Ram Traders', product: 'Feruza', quantity: 1, rateRupees: 90 }), say('Draft at ₹90, with ₹500 paid later')];
  await expect(ask('Sell 1 Feruza to Ram Traders at 90, he pays 500 later')).resolves.toMatchObject({ reply: 'Draft at ₹90, with ₹500 paid later' });
});

test('a repeated call is not run again', async () => {
  replies = [call('business_summary', {}), call('business_summary', {}), say('Done')];
  await ask();
  expect(toolResult(2).error).toContain('already made this exact call');
});

test('an empty search points to entries of the other type', async () => {
  ledger.saveEntry({ type: 'sale', partyId: ledger.listParties().find(({ name }) => name === 'Ramesh').id, productId: product.id, quantity: 1, unitPricePaise: 100, loadingChargePaise: 0, orderDate: '2026-02-01' });
  replies = [call('search_entries', { party: 'Ramesh', type: 'purchase' }), say('Done')];
  await ask();
  expect(toolResult()).toMatchObject({ matchingEntries: 0, hint: expect.stringContaining('1 of the other type') });
});

test('a longer party name is never taken for a saved shorter one', async () => {
  ledger.saveParty({ name: 'Ram', phone: '', address: '' });
  replies = [call('draft_entry', { type: 'sale', party: 'Ram Kumar', product: 'Feruza', quantity: 2 }), say('ok')];
  const { draft } = await ask();
  expect(draft.partyName).toBe('Ram Kumar');
  expect(draft).not.toHaveProperty('partyId');
  expect(toolResult()).toMatchObject({ partyNotFound: true, similarParties: ['Ram'] });
  requests = [];
  replies = [call('party_statement', { party: 'Ram Kumar' }), say('ok')];
  await expect(ask()).resolves.toEqual({ reply: 'ok' });
  expect(toolResult().error).toContain('Similar parties: Ram');
});

test('another kind of a saved product is not taken for it', async () => {
  replies = [call('draft_entry', { type: 'sale', party: 'Ram Traders', product: 'White Feruza', quantity: 1, rateRupees: 5 }), say('ok')];
  const { draft } = await ask();
  expect(draft.productName).toBe('White Feruza');
  expect(draft).not.toHaveProperty('productId');
});

test('ledger figures say what they cover, and come with a draft too', async () => {
  replies = [call('party_balances', { search: 'Ramesh' }), call('search_entries', { party: 'Ram Traders', type: 'sale' }), call('sales_analytics', { from: '2026-01-01', to: '2026-01-31' }), call('draft_entry', { type: 'sale', party: 'Ram Traders', product: 'Feruza', quantity: 1 }), say('ok')];
  const { draft, facts } = await ask();
  expect(draft).toBeTruthy();
  expect(facts).toEqual([
    { title: 'You will get, from parties matching “Ramesh”', rows: [['Nobody', '₹0.00']] },
    { title: 'You will give, to parties matching “Ramesh”', rows: [['Nobody', '₹0.00']] },
    { title: 'Ram Traders, sales only', rows: [['Entries', '1'], ['Sales', '₹1,234.56'], ['You will get', '₹1,234.56']] },
    { title: 'Totals, 01 Jan 2026 to 31 Jan 2026', rows: [['Sales', '₹1,234.56'], ['Purchases', '₹50.00']] },
    { title: 'Best customers by sales, 01 Jan 2026 to 31 Jan 2026', rows: [['Ram Traders', '₹1,234.56']] },
    { title: 'Best products by sales, 01 Jan 2026 to 31 Jan 2026', rows: [['Feruza', '₹1,234.56']] },
  ]);
});

test('draft_entry finds a saved product inside a longer phrase', async () => {
  replies = [call('draft_entry', { type: 'sale', party: 'Ram Traders', product: 'kg of Feruza', quantity: 1 }), say('ok')];
  expect((await ask()).draft).toMatchObject({ productId: product.id, productName: 'Feruza' });
});
