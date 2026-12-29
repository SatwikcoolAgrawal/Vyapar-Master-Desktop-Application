import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { bringOldData } from '../electron/oldName';
import { openLedger } from '../models';

let root;
let old;
let now;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'vanikkosh-'));
  old = path.join(root, 'vyapar-master');
  now = path.join(root, 'vanikkosh');
  mkdirSync(path.join(old, 'models'), { recursive: true });
  writeFileSync(path.join(old, 'models', 'model.gguf'), 'model');
  writeFileSync(path.join(old, 'SingletonCookie'), 'lock');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function oldLedger(...names) {
  const ledger = openLedger(path.join(old, 'vyapar.sqlite3'));
  names.forEach((name) => ledger.saveParty({ name }));
  return ledger;
}

function names() {
  const database = new Database(path.join(now, 'vanikkosh.sqlite3'), { readonly: true });
  const found = database.prepare('select name from parties order by name').pluck().all();
  database.close();
  return found;
}

test('the ledger and everything beside it move to the new folder, also when the new folder already exists', () => {
  oldLedger('Meera Textiles', 'Ram Traders').close();
  mkdirSync(now);
  writeFileSync(path.join(now, 'SingletonCookie'), 'new lock');
  expect(bringOldData(old, now)).toBe(true);
  expect(names()).toEqual(['Meera Textiles', 'Ram Traders']);
  expect(readFileSync(path.join(now, 'models', 'model.gguf'), 'utf8')).toBe('model');
  expect(readFileSync(path.join(now, 'SingletonCookie'), 'utf8')).toBe('new lock');
  expect(readdirSync(old)).toEqual(['SingletonCookie']);
  expect(bringOldData(old, now)).toBe(false);
});

test('changes that a crash left beside the old ledger are not lost', () => {
  const ledger = oldLedger('Ram Traders');
  const crashed = ['', '-wal'].map((suffix) => [suffix, readFileSync(path.join(old, `vyapar.sqlite3${suffix}`))]);
  ledger.close();
  crashed.forEach(([suffix, data]) => writeFileSync(path.join(old, `vyapar.sqlite3${suffix}`), data));
  bringOldData(old, now);
  expect(names()).toEqual(['Ram Traders']);
});

test('nothing moves while the old app is open', () => {
  const ledger = oldLedger('Ram Traders');
  expect(() => bringOldData(old, now)).toThrow('is still open');
  expect(existsSync(now)).toBe(false);
  expect(existsSync(path.join(old, 'models', 'model.gguf'))).toBe(true);
  ledger.close();
  expect(bringOldData(old, now)).toBe(true);
});

test('a ledger that already exists under the new name is never replaced', () => {
  oldLedger('Old party').close();
  mkdirSync(now);
  const ledger = openLedger(path.join(now, 'vanikkosh.sqlite3'));
  ledger.saveParty({ name: 'New party' });
  ledger.close();
  expect(bringOldData(old, now)).toBe(false);
  expect(names()).toEqual(['New party']);
  expect(existsSync(path.join(old, 'vyapar.sqlite3'))).toBe(true);
});
