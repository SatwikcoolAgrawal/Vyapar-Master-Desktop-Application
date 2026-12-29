import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createOutbox } from '../electron/outbox';
import { createWhatsapp } from '../electron/whatsapp';
import { openLedger } from '../models';
import { entry as entrySchema } from '../models/validation';

vi.mock('electron', () => ({ app: {}, BrowserWindow: {}, dialog: {}, session: {} }));

let directory;
let ledger;
let sale;
let copy;
let desktop;
let showInFolder;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'vyapar-'));
  ledger = openLedger(path.join(directory, 'test.sqlite3'));
  const party = ledger.saveParty({ name: 'Ram Traders', phone: '98765 43210', address: '' });
  const product = ledger.saveProduct({ name: 'Feruza', unit: 'kg', unitPricePaise: 10000 });
  sale = ledger.saveEntry(entrySchema.parse({ type: 'sale', partyId: party.id, items: [{ productId: product.id, quantity: 1, unitPricePaise: 10000 }], orderDate: '2026-01-10' }));
  copy = vi.fn(async () => {});
  showInFolder = vi.fn();
  desktop = { hasApp: vi.fn(() => true), openUrl: vi.fn(async () => {}), copyText: vi.fn(async () => {}) };
});

afterEach(() => {
  ledger.close();
  rmSync(directory, { recursive: true });
});

const outboxFolder = () => path.join(directory, 'outbox');
const create = (platform = 'darwin') => {
  const outbox = createOutbox({ directory: outboxFolder(), showInFolder, copy });
  const config = { getPublic: () => ({ businessName: 'Shree Stores', countryCode: '91', whatsappUrl: '' }), getSecret: () => '' };
  const bills = { render: vi.fn(async () => ({ fileName: 'Bill-1.pdf', data: Buffer.from('%PDF-test') })) };
  return createWhatsapp({ ledger, config, bills, outbox, desktop, platform });
};
const message = (change) => ({ entryId: sale.id, kind: 'bill', text: 'Total: ₹100 & more\nThank you #1', attachBill: true, ...change });

test.each([
  [true, 'whatsapp://send?phone=919876543210&text='],
  [false, 'https://wa.me/919876543210?text='],
])('the chat opens with the whole message filled in (app installed: %s)', async (hasApp, start) => {
  desktop.hasApp.mockReturnValue(hasApp);
  const whatsapp = create();
  expect(whatsapp.preview({ entryId: sale.id, kind: 'bill' }).direct).toBe(true);
  expect(await whatsapp.open(message())).toEqual({ hasApp, textFilled: true, pdf: 'copied' });
  const [url] = desktop.openUrl.mock.calls[0];
  expect(url.startsWith(start)).toBe(true);
  expect(new URL(url).searchParams.get('text')).toBe(message().text);
  const file = path.join(outboxFolder(), 'Bill-1.pdf');
  expect(copy).toHaveBeenCalledWith(file);
  expect(readFileSync(file, 'utf8')).toBe('%PDF-test');
  whatsapp.showPdf();
  expect(showInFolder).toHaveBeenCalledWith(file);
});

test('a message too long for a Windows address is copied instead, and the PDF is left to drag', async () => {
  const text = 'नमस्ते '.repeat(60);
  expect(await create('win32').open(message({ text }))).toEqual({ hasApp: true, textFilled: false, pdf: 'saved' });
  expect(desktop.copyText).toHaveBeenCalledWith(text);
  expect(copy).not.toHaveBeenCalled();
  expect(desktop.openUrl).toHaveBeenCalledWith('whatsapp://send?phone=919876543210');
  expect((await create('darwin').open(message({ text }))).textFilled).toBe(true);
});

test('a PDF that cannot be copied can still be shown', async () => {
  copy.mockRejectedValue(new Error('no clipboard'));
  expect((await create().open(message())).pdf).toBe('saved');
});

test('only the PDF in use stays on the disk', async () => {
  const whatsapp = create();
  await whatsapp.open(message());
  expect(readdirSync(outboxFolder())).toEqual(['Bill-1.pdf']);
  expect((await whatsapp.open(message({ attachBill: false }))).pdf).toBe(null);
  expect(existsSync(outboxFolder())).toBe(false);
  expect(() => whatsapp.showPdf()).toThrow(/not ready any more/);
});
