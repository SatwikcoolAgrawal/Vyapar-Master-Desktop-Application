import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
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

const json = (status, body) => (response) => {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
};
const message = (value) => json(200, { choices: [{ message: { role: 'assistant', ...value } }] });
const say = (content) => message({ content });
const call = (name, args) =>
  message({ content: '', tool_calls: [{ id: `call_${name}`, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } }] });

const ask = (content = 'How is business?') =>
  createAssistant({ ledger, config: { getPublic: () => settings, getSecret: () => key }, timeoutMs: 1000 }).ask({ messages: [{ role: 'user', content }] });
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
  settings = { aiUrl: `http://127.0.0.1:${server.address().port}/v1`, aiModel: 'test-model' };
  key = '';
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
  await expect(ask()).resolves.toEqual({ reply: 'Done' });
  expect(requests[1].body.messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'call_search_entries' });
  expect(toolResult()).toMatchObject({
    party: 'Ram Traders',
    matchingEntries: 2,
    totals: { sales: '₹1,234.56', purchases: '₹50.00', receivable: '₹1,234.56', payable: '₹50.00' },
  });
  expect(JSON.stringify(requests[1].body)).not.toContain('9876543210');
});

test.each([
  ['business_summary', {}, { totalReceivable: '₹1,234.56', totalPayable: '₹50.00' }],
  ['party_balances', { search: 'traders' }, { matchingParties: 1, totalReceivable: '₹1,234.56', parties: [{ name: 'Ram Traders' }] }],
  ['party_statement', { party: 'traders' }, { party: 'Ram Traders', totalLines: 2, receivable: '₹1,234.56' }],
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
  replies = [call('business_summary', {})];
  await expect(ask()).rejects.toThrow('too many steps');
  expect(requests).toHaveLength(6);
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
