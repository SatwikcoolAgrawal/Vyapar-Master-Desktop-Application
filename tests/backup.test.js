// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createFiles, portableCopy, stageProtected, writeProtectedBackup } from '../electron/files';
import { cloudFolder, writeSafely } from '../electron/savePath';
import { open, seal } from '../electron/vault';
import { openLedger } from '../models';

vi.mock('electron', () => ({ app: {}, dialog: {}, safeStorage: {} }));

const PASSWORD = 'long enough पासवर्ड';
const CANNOT = 'The password is wrong, or the file is damaged';
let directory;
let ledger;
const at = (name) => path.join(directory, name);

beforeAll(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'vanikkosh-backup-'));
  ledger = openLedger(at('live.sqlite3'));
  ledger.saveParty({ name: 'Ram Secretname', phone: '', address: '', gstin: '', state: '' });
  // Saved twice, so an older key value is left in the file's free space.
  ledger.saveSettings({ aiApiKey: 'SECRETKEY-old'.repeat(400) });
  ledger.saveSettings({ aiApiKey: 'SECRETKEY-new', whatsappApiKey: 'SECRETKEY-wa', whatsappUrl: 'https://secret-server.example', businessName: 'Shop' });
});
afterAll(() => {
  ledger.close();
  rmSync(directory, { recursive: true });
});

const hasSecrets = (data) => ['SECRETKEY', 'secret-server'].some((word) => data.includes(word));

test('the portable copy holds the ledger and no key or server address, not even in unused space', () => {
  const plain = portableCopy(ledger);
  expect(hasSecrets(plain)).toBe(false);
  writeFileSync(at('plain.sqlite3'), plain);
  const database = new Database(at('plain.sqlite3'), { readonly: true });
  expect(database.prepare('select name from parties').pluck().all()).toEqual(['Ram Secretname']);
  expect(database.prepare('select key from settings').pluck().all()).toEqual(['businessName']);
  database.close();
  expect(ledger.getSettings().aiApiKey).toBe('SECRETKEY-new');
});

test('a protected backup is saved, checked and restored, and nothing readable is in any file beside it', { timeout: 30000 }, async () => {
  const folder = at('out');
  mkdirSync(folder);
  const target = path.join(folder, 'b.vmbackup');
  await writeProtectedBackup(target, ledger, PASSWORD);
  expect(readdirSync(folder)).toEqual(['b.vmbackup']);
  const sealed = readFileSync(target);
  expect(hasSecrets(sealed)).toBe(false);
  expect(sealed.includes('Secretname')).toBe(false);
  expect(sealed.includes('SQLite format')).toBe(false);
  expect(hasSecrets(await open(sealed, PASSWORD))).toBe(false);

  const staged = at('staged.sqlite3');
  await stageProtected(target, PASSWORD, staged, { whatsappUrl: 'https://mine.example' });
  const copy = openLedger(staged);
  expect(copy.listParties().map(({ name }) => name)).toEqual(['Ram Secretname']);
  expect(copy.getSettings()).toEqual({ businessName: 'Shop', whatsappUrl: 'https://mine.example' });
  copy.close();

  rmSync(staged);
  await expect(stageProtected(target, `${PASSWORD}!`, staged, {})).rejects.toThrow(CANNOT);
  expect(existsSync(staged)).toBe(false);
});

test('one changed byte anywhere, a cut file or a longer file does not open', async () => {
  const sealed = await seal(Buffer.from('a ledger '.repeat(20)), PASSWORD);
  const header = 40;
  const places = [...Array(header).keys(), header, header + 1, sealed.length >> 1, ...Array.from({ length: 16 }, (_, index) => sealed.length - 1 - index)];
  for (const place of places) {
    const changed = Buffer.from(sealed);
    changed[place] ^= 1;
    await expect(open(changed, PASSWORD), `byte ${place}`).rejects.toThrow(CANNOT);
  }
  for (const cut of [0, 7, header, header + 16, sealed.length - 1]) await expect(open(sealed.subarray(0, cut), PASSWORD)).rejects.toThrow(CANNOT);
  await expect(open(Buffer.concat([sealed, Buffer.from([0])]), PASSWORD)).rejects.toThrow(CANNOT);
  expect((await open(sealed, PASSWORD)).toString()).toBe('a ledger '.repeat(20));
}, 60000);

test('huge cost values are refused before any memory is claimed', async () => {
  const sealed = await seal(Buffer.from('x'), PASSWORD);
  const started = performance.now();
  for (const [place, value] of [[9, 40], [9, 255], [9, 0], [10, 255], [11, 255]]) {
    const changed = Buffer.from(sealed);
    changed[place] = value;
    await expect(open(changed, PASSWORD)).rejects.toThrow(CANNOT);
  }
  expect(performance.now() - started).toBeLessThan(200);
});

test('two backups of one ledger differ, and the same password typed in another Unicode form opens them', async () => {
  const data = Buffer.from('same');
  const [first, second] = [await seal(data, 'café password'), await seal(data, 'café password')];
  expect(first.equals(second)).toBe(false);
  expect(await open(first, 'cafe\u0301 password')).toEqual(data);
});

test('a save that fails its check keeps the older file and leaves nothing behind', async () => {
  const folder = at('keep');
  mkdirSync(folder);
  const target = path.join(folder, 'file');
  await writeSafely(target, 'old');
  await expect(writeSafely(target, 'new', () => Promise.reject(new Error('bad')))).rejects.toThrow('was not saved');
  expect(readFileSync(target, 'utf8')).toBe('old');
  expect(readdirSync(folder)).toEqual(['file']);
  await expect(writeSafely(path.join(folder, 'no', 'file'), 'x')).rejects.toThrow('was not saved');
});

test.each([
  ['/Users/a/Library/Mobile Documents/com~apple~CloudDocs/x', 'iCloud Drive'],
  ['/Users/a/Library/CloudStorage/OneDrive-Personal', 'OneDrive'],
  ['/Users/a/Library/CloudStorage/GoogleDrive-a@b.com/My Drive', 'Google Drive'],
  ['/Users/a/Library/CloudStorage/Box-Box', 'an online storage service'],
  ['C:\\Users\\a\\OneDrive - Shop\\Documents', 'OneDrive'],
  ['C:\\Users\\a\\Dropbox\\books', 'Dropbox'],
  ['G:\\My Drive', 'Google Drive'],
  ['C:\\Users\\a\\iCloudDrive', 'iCloud Drive'],
  ['C:\\Users\\a\\Acme Dropbox\\Ram', 'Dropbox'],
  ['G:\\Shared drives\\Shop', 'Google Drive'],
  ['G:\\मेरी ड्राइव', 'Google Drive'],
  ['/Users/a/Box/books', 'Box'],
  ['/Users/a/MEGA', 'MEGA'],
  ['/Users/a/pCloud Drive', 'pCloud'],
  ['/Users/a/Nextcloud/books', 'Nextcloud'],
  ['/Users/a/Box files', null],
  ['/Users/a/Documents', 'iCloud Drive'],
  ['/Users/a/desktop/books', 'iCloud Drive'],
  ['/Users/a/Downloads', null],
  ['/Volumes/PENDRIVE', null],
  ['/Users/a/DocumentsOld', null],
])('cloud folder: %s', (folder, service) => {
  expect(cloudFolder(folder, { home: '/Users/a', platform: 'darwin', env: {}, exists: () => true })).toBe(service);
});

test('Documents is an ordinary folder without iCloud Drive', () => {
  expect(cloudFolder('/Users/a/Documents', { home: '/Users/a', platform: 'darwin', env: {}, exists: () => false })).toBe(null);
});

test('files are never chosen or restored without the owner picking them', async () => {
  const files = createFiles({ ledger, databaseFile: at('live.sqlite3'), getWindow: () => null });
  await expect(files.restore({ password: '' })).rejects.toThrow('Choose the backup file again');
  await expect(files.importExcel()).rejects.toThrow('Choose the Excel file again');
});
