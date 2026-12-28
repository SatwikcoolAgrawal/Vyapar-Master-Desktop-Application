import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { assertVyaparDatabase, toCsv } from '../electron/files';
import { openLedger } from '../models';

vi.mock('electron', () => ({ app: {}, dialog: {} }));

let directory;
beforeAll(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'vyapar-files-'));
});
afterAll(() => rmSync(directory, { recursive: true }));

test('csv escapes quotes and stops spreadsheet formulas', () => {
  const row = {
    id: 7, type: 'sale', orderDate: '2026-01-10', partyName: '=HYPERLINK("http://x")', partyPhone: '+91 98', productName: 'Tile, 2"',
    quantity: 2, unit: 'kg', unitPricePaise: 10050, loadingChargePaise: 0, totalPaise: 20100, paidPaise: 0, balancePaise: 20100,
    dueDate: null, status: 'unpaid', notes: 'a\nb',
  };
  const [, line] = toCsv([row]).split('\r\n');
  expect(line).toBe(`7,"sale","2026-01-10","'=HYPERLINK(""http://x"")","'+91 98","Tile, 2""",2,"kg",100.5,0,201,0,201,"","unpaid","a\nb"`);
});

test('only a real backup can be restored', async () => {
  const ledger = openLedger(path.join(directory, 'live.sqlite3'));
  const backup = path.join(directory, 'backup.sqlite3');
  await ledger.backupTo(backup);
  ledger.close();
  expect(() => assertVyaparDatabase(backup)).not.toThrow();
  const junk = path.join(directory, 'junk.sqlite3');
  writeFileSync(junk, 'not a database');
  expect(() => assertVyaparDatabase(junk)).toThrow('not a Vyapar Master backup');
  expect(() => assertVyaparDatabase(path.join(directory, 'missing.sqlite3'))).toThrow('not a Vyapar Master backup');
});
