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
let web;
let showInFolder;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'vanikkosh-'));
  ledger = openLedger(path.join(directory, 'test.sqlite3'));
  const party = ledger.saveParty({ name: 'Ram Traders', phone: '98765 43210', address: '' });
  const product = ledger.saveProduct({ name: 'Feruza', unit: 'kg', unitPricePaise: 10000 });
  sale = ledger.saveEntry(entrySchema.parse({ type: 'sale', partyId: party.id, items: [{ productId: product.id, quantity: 1, unitPricePaise: 10000 }], orderDate: '2026-01-10' }));
  copy = vi.fn(async () => {});
  showInFolder = vi.fn();
  web = { open: vi.fn(), paste: vi.fn(async () => {}) };
});

afterEach(() => {
  ledger.close();
  rmSync(directory, { recursive: true });
});

const outboxFolder = () => path.join(directory, 'outbox');
const create = () => {
  const outbox = createOutbox({ directory: outboxFolder(), showInFolder, copy });
  const config = { getPublic: () => ({ businessName: 'Shree Stores', countryCode: '91', whatsappUrl: '' }), getSecret: () => '' };
  const bills = { render: vi.fn(async () => ({ fileName: 'Bill-1.pdf', data: Buffer.from('%PDF-test') })) };
  return createWhatsapp({ ledger, config, bills, outbox, web });
};
const message = (change) => ({ entryId: sale.id, kind: 'bill', text: 'Total: ₹100 & more\nThank you #1', attachBill: true, ...change });

test('the chat opens with the message, and the PDF is copied only when it is added', async () => {
  const whatsapp = create();
  expect(whatsapp.preview({ entryId: sale.id, kind: 'bill' }).direct).toBe(true);
  await whatsapp.open(message());
  expect(web.open).toHaveBeenCalledWith({ number: '919876543210', text: message().text, pdf: { fileName: 'Bill-1.pdf', data: Buffer.from('%PDF-test') } });
  expect(copy).not.toHaveBeenCalled();
  expect(await whatsapp.addPdf()).toEqual({ added: true });
  const file = path.join(outboxFolder(), 'Bill-1.pdf');
  expect(copy).toHaveBeenCalledWith(file);
  expect(readFileSync(file, 'utf8')).toBe('%PDF-test');
  expect(web.paste).toHaveBeenCalledOnce();
});

test('a PDF that cannot be copied is shown in its folder, and nothing is pasted', async () => {
  copy.mockRejectedValue(new Error('no clipboard'));
  const whatsapp = create();
  await whatsapp.open(message());
  expect(await whatsapp.addPdf()).toEqual({ added: false });
  expect(showInFolder).toHaveBeenCalledWith(path.join(outboxFolder(), 'Bill-1.pdf'));
  expect(web.paste).not.toHaveBeenCalled();
});

test('only the PDF in use stays on the disk', async () => {
  const whatsapp = create();
  await whatsapp.open(message());
  expect(readdirSync(outboxFolder())).toEqual(['Bill-1.pdf']);
  await whatsapp.open(message({ attachBill: false }));
  expect(existsSync(outboxFolder())).toBe(false);
  await expect(whatsapp.addPdf()).rejects.toThrow(/not ready any more/);
});
