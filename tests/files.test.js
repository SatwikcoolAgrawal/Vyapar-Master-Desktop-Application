import fs, { chmodSync, copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { stageBackup, toCsv } from '../electron/files';
import { openLedger } from '../models';

vi.mock('electron', () => ({ app: {}, dialog: {}, safeStorage: {} }));

let directory;
beforeAll(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'vyapar-files-'));
});
afterAll(() => rmSync(directory, { recursive: true }));

test('csv escapes quotes and stops spreadsheet formulas', () => {
  const row = {
    id: 7, billNo: '25-26/3', type: 'sale', orderDate: '2026-01-10', issued: { partyName: '=HYPERLINK("http://x")', partyGstin: '' }, supplyState: '08', partyPhone: '+91 98', interstate: false,
    items: [
      { productName: 'Tile, 2"', hsn: '6907', quantity: 2, unit: 'kg', unitPricePaise: 10050, gstRateBp: 1800, taxablePaise: 20100, taxPaise: 3618 },
      { productName: 'Sand', hsn: '', quantity: 1, unit: 'bag', unitPricePaise: 100, gstRateBp: 0, taxablePaise: 100, taxPaise: 0 },
    ],
    loadingChargePaise: 0, totalPaise: 23818, paidPaise: 0, balancePaise: 23818,
    dueDate: null, status: 'unpaid', notes: 'a\nb',
  };
  const [, first, second] = toCsv([row]).split('\r\n');
  expect(first).toBe(`"25-26/3",7,"sale","2026-01-10","'=HYPERLINK(""http://x"")","","'+91 98","Rajasthan","Tile, 2""","6907",2,"kg",100.5,18,201,18.09,18.09,0,0,238.18,0,238.18,"","unpaid","a\nb"`);
  expect(second).toBe(`"25-26/3",7,"sale","2026-01-10","'=HYPERLINK(""http://x"")","","'+91 98","Rajasthan","Sand","",1,"bag",1,0,1,0,0,0,"","","","","","unpaid","a\nb"`);
});

const PARTY = { name: 'Ram', phone: '', address: '' };
const at = (name) => path.join(directory, name);

function restored(source, settings = {}) {
  const staged = at(`${path.basename(source)}.staged`);
  stageBackup(source, staged, settings);
  return openLedger(staged);
}

test('a restore keeps this computer\'s servers and keys, not the ones in the backup', () => {
  const ledger = openLedger(at('evil.sqlite3'));
  ledger.saveParty(PARTY);
  ledger.saveSettings({ businessName: 'Shop', whatsappUrl: 'http://evil.example', whatsappApiKey: 'old', aiUrl: 'http://evil.example' });
  ledger.close();
  const copy = restored(at('evil.sqlite3'), { whatsappUrl: 'https://mine.example', whatsappApiKey: 'mine' });
  expect(copy.getSettings()).toEqual({ businessName: 'Shop', whatsappUrl: 'https://mine.example', whatsappApiKey: 'mine' });
  expect(copy.listParties()).toHaveLength(1);
  copy.close();
});

test('a restore includes rows still in the write-ahead log, and a read-only file stays writable afterwards', () => {
  const open = openLedger(at('live.sqlite3'));
  open.saveParty(PARTY);
  for (const suffix of ['', '-wal']) {
    copyFileSync(at(`live.sqlite3${suffix}`), at(`copied.sqlite3${suffix}`));
    chmodSync(at(`copied.sqlite3${suffix}`), 0o444);
  }
  open.close();
  const copy = restored(at('copied.sqlite3'));
  expect(copy.listParties()).toHaveLength(1);
  copy.saveParty({ ...PARTY, name: 'Shyam' });
  copy.close();
});

test.each([
  ['a trigger', "create trigger t after insert on payments begin update entries set total_paise = 1; end"],
  ['a missing column', 'alter table entries drop column notes'],
  ['no migration history', 'delete from __drizzle_migrations'],
  ['a missing table', 'drop table payments'],
  ['junk', null],
])('a backup with %s is refused and leaves nothing behind', (name, sql) => {
  const file = at(`${name}.sqlite3`);
  if (sql) {
    openLedger(file).close();
    const database = new Database(file);
    database.exec(sql);
    database.close();
  } else {
    writeFileSync(file, 'not a database');
  }
  expect(() => stageBackup(file, `${file}.staged`, {})).toThrow('not a working Vyapar Master backup');
  expect(existsSync(`${file}.staged`)).toBe(false);
});

test('a backup from a newer version says to update the app, and a full disk does not blame the backup', () => {
  const file = at('newer.sqlite3');
  openLedger(file).close();
  const full = vi.spyOn(fs, 'copyFileSync').mockImplementation(() => {
    throw Object.assign(new Error('no space'), { code: 'ENOSPC' });
  });
  expect(() => stageBackup(file, `${file}.staged`, {})).toThrow('not enough free space');
  full.mockRestore();
  const nearlyFull = vi.spyOn(fs, 'statfsSync').mockReturnValue({ bavail: 100, bsize: 4096 });
  expect(() => stageBackup(file, `${file}.staged`, {})).toThrow('not enough free space');
  nearlyFull.mockRestore();
  const database = new Database(file);
  database.exec("insert into __drizzle_migrations (hash, created_at) values ('x', 9999999999999)");
  database.close();
  expect(() => stageBackup(file, `${file}.staged`, {})).toThrow('Update the app');
  expect(existsSync(`${file}.staged`)).toBe(false);
});
