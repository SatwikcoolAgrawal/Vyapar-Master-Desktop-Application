import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createWhatsapp } from '../electron/whatsapp';
import { openLedger } from '../models';
import { entry as entrySchema, party as partySchema, product as productSchema } from '../models/validation';

vi.mock('electron', () => ({ app: {}, BrowserWindow: {}, dialog: {}, session: {} }));

const { WAHA_URL, WAHA_API_KEY, WAHA_DOCS_USER, WAHA_DOCS_PASSWORD } = process.env;
const SESSION = 'default';

// The published types become strict: a field the app sends under a wrong name must fail, and a missing one must not be filled in.
function strictSchemas(spec) {
  const text = JSON.stringify(spec.components.schemas).replaceAll('#/components/schemas/', '#/$defs/');
  const $defs = JSON.parse(text, (key, value) => {
    if (key === 'default' || key === 'example') return undefined;
    // WAHA publishes this yes or no field as an object.
    if (key === 'multipleAnswers') return { type: 'boolean' };
    return value?.properties ? { ...value, additionalProperties: false } : value;
  });
  return (route) => {
    const name = spec.paths[route].post.requestBody.content['application/json'].schema.$ref.split('/').at(-1);
    return z.fromJSONSchema({ ...$defs[name], $defs });
  };
}

// Runs only with WAHA_URL, against a real WAHA server. Nothing is delivered, because no phone is linked to it.
describe.skipIf(!WAHA_URL)('the real WAHA server', () => {
  let directory;
  let ledger;
  let sale;

  const connect = (key = WAHA_API_KEY, session = SESSION) =>
    createWhatsapp({
      ledger,
      bills: { render: async () => ({ fileName: 'Bill-1.pdf', data: Buffer.from('%PDF-test') }) },
      config: { getPublic: () => ({ businessName: 'Shree Stores', countryCode: '91', whatsappUrl: WAHA_URL, whatsappSession: session }), getSecret: () => key },
    });
  const manage = async (method, route, body) => {
    const headers = { 'X-Api-Key': WAHA_API_KEY, 'Content-Type': 'application/json' };
    const response = await fetch(`${WAHA_URL}${route}`, { method, headers, body: body && JSON.stringify(body) });
    if (!response.ok) throw new Error(`${method} ${route} returned ${response.status}: ${await response.text()}`);
  };

  beforeAll(async () => {
    directory = mkdtempSync(path.join(tmpdir(), 'vanikkosh-'));
    ledger = openLedger(path.join(directory, 'test.sqlite3'));
    const party = ledger.saveParty(partySchema.parse({ name: 'Ram Traders', phone: '9876543210' }));
    const product = ledger.saveProduct(productSchema.parse({ name: 'Feruza', unit: 'kg', unitPricePaise: 10010 }));
    sale = ledger.saveEntry(
      entrySchema.parse({ type: 'sale', partyId: party.id, items: [{ productId: product.id, quantity: 2, unitPricePaise: 10010 }], orderDate: '2026-01-10' }),
    );
    await vi.waitFor(() => fetch(WAHA_URL), { timeout: 120000, interval: 1000 });
    await manage('POST', '/api/sessions', { name: SESSION, start: false });
  }, 130000);

  afterAll(() => {
    ledger?.close();
    rmSync(directory, { recursive: true });
  });

  test('a wrong key, a missing session and a stopped session are told apart', async () => {
    await expect(connect('not-the-key').status()).rejects.toThrow('WAHA rejected the API key');
    await expect(connect(WAHA_API_KEY, 'missing').status()).rejects.toThrow('WAHA has no session named "missing"');
    expect(await connect().status()).toMatchObject({ status: 'STOPPED', message: expect.stringContaining('is stopped') });
    await expect(connect().send({ entryId: sale.id, kind: 'bill', text: 'Hello', attachBill: false, askReply: false })).rejects.toThrow('is stopped');
  });

  test('every message has the shape that WAHA publishes, and reaches the check for a linked phone', async () => {
    const authorization = `Basic ${btoa(`${WAHA_DOCS_USER}:${WAHA_DOCS_PASSWORD}`)}`;
    const spec = await fetch(`${WAHA_URL}/-json`, { headers: { authorization } }).then((response) => response.json());
    const schemaFor = strictSchemas(spec);
    const posts = [];
    const realFetch = globalThis.fetch;
    // Only the answers are changed, so that the app goes on to send. Each message still goes to WAHA.
    vi.stubGlobal('fetch', async (url, options) => {
      if (options.method !== 'POST') return Response.json({ status: 'WORKING' });
      const response = await realFetch(url, options);
      posts.push({ route: new URL(url).pathname, body: JSON.parse(options.body), status: response.status, reply: await response.json() });
      return Response.json({}, { status: 201 });
    });
    try {
      for (const attachBill of [false, true]) await connect().send({ entryId: sale.id, kind: 'bill', text: 'Hello', attachBill, askReply: attachBill });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(posts.map(({ route }) => route)).toEqual(['/api/sendText', '/api/sendFile', '/api/sendPoll']);
    for (const { route, body, status, reply } of posts) {
      expect(schemaFor(route).safeParse(body).error?.issues, route).toBeUndefined();
      expect({ route, status, reply }).toMatchObject({ route, status: 422, reply: { error: expect.stringContaining('Session status is not as expected') } });
    }
  }, 60000);

  test('a started session asks for the QR code', async () => {
    await manage('POST', `/api/sessions/${SESSION}/start`);
    const status = await vi.waitFor(
      async () => {
        const current = await connect().status();
        expect(current.status).toBe('SCAN_QR_CODE');
        return current;
      },
      { timeout: 180000, interval: 2000 },
    );
    expect(status.message).toContain('scan the QR code');
  }, 190000);
});
