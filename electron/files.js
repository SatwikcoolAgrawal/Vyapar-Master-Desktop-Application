const fs = require('fs');
const path = require('path');
const { app, dialog } = require('electron');
const Database = require('better-sqlite3');
const { openLedger } = require('../models');
const { STATES } = require('../models/bill.mjs');
const { CONNECTION_KEYS } = require('./config');

const rupees = (paise) => paise / 100;

const BILL_COLUMNS = [
  ['Bill No', (row) => row.billNo || String(row.id)],
  ['Entry', (row) => row.id],
  ['Type', (row) => row.type],
  ['Order Date', (row) => row.orderDate],
  ['Party', (row) => row.issued.partyName],
  ['GSTIN', (row) => row.issued.partyGstin],
  ['Phone', (row) => row.partyPhone],
  ['State', (row) => STATES[row.supplyState] ?? ''],
];
const ITEM_COLUMNS = [
  ['Product', (item) => item.productName],
  ['HSN', (item) => item.hsn],
  ['Quantity', (item) => item.quantity],
  ['Unit', (item) => item.unit],
  ['Rate', (item) => rupees(item.unitPricePaise)],
  ['GST %', (item) => item.gstRateBp / 100],
  ['Taxable Value', (item) => rupees(item.taxablePaise)],
  ['CGST', (item, row) => (row.interstate ? 0 : rupees(item.taxPaise / 2))],
  ['SGST or UTGST', (item, row) => (row.interstate ? 0 : rupees(item.taxPaise / 2))],
  ['IGST', (item, row) => (row.interstate ? rupees(item.taxPaise) : 0)],
];
const TOTAL_COLUMNS = [
  ['Loading Charge', (row) => rupees(row.loadingChargePaise)],
  ['Total', (row) => rupees(row.totalPaise)],
  ['Paid', (row) => rupees(row.paidPaise)],
  ['Balance', (row) => rupees(row.balancePaise)],
];
const END_COLUMNS = [
  ['Due Date', (row) => row.dueDate ?? ''],
  ['Status', (row) => row.status],
  ['Notes', (row) => row.notes],
];
const COLUMNS = [...BILL_COLUMNS, ...ITEM_COLUMNS, ...TOTAL_COLUMNS, ...END_COLUMNS];

// One line per product. The bill's totals are only on its first line, so adding up a column never counts a bill twice.
const csvRows = (row) =>
  row.items.map((item, index) => [
    ...BILL_COLUMNS.map(([, read]) => read(row)),
    ...ITEM_COLUMNS.map(([, read]) => read(item, row)),
    ...TOTAL_COLUMNS.map(([, read]) => (index ? '' : read(row))),
    ...END_COLUMNS.map(([, read]) => read(row)),
  ]);

function csvCell(value) {
  if (typeof value === 'number') return String(value);
  // A leading quote stops Excel from running text such as "=HYPERLINK(...)" as a formula.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function toCsv(rows) {
  const lines = [COLUMNS.map(([title]) => title), ...rows.flatMap(csvRows)];
  return `\uFEFF${lines.map((line) => line.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

function allEntries(ledger, filter) {
  const limit = 200;
  const rows = [];
  for (let offset = 0; ; offset += limit) {
    const page = ledger.listEntries({ ...filter, limit, offset }).rows;
    rows.push(...page);
    if (page.length < limit) return rows;
  }
}

const TABLES = ['__drizzle_migrations', 'entries', 'parties', 'payments', 'products', 'settings'];

const removeDatabase = (file) => ['', '-wal', '-shm'].forEach((suffix) => fs.rmSync(`${file}${suffix}`, { force: true }));

function checkContents(database) {
  if (database.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('The file is damaged');
  const objects = database.prepare("select type, name from sqlite_master where name not like 'sqlite_%'").all();
  const tables = objects.filter(({ type }) => type === 'table').map(({ name }) => name);
  if (TABLES.some((name) => !tables.includes(name))) throw new Error('Tables are missing');
  // The app creates no triggers or views, so any found here could change amounts behind its back.
  if (objects.some(({ type }) => type === 'trigger' || type === 'view')) throw new Error('The file contains unexpected code');
  if (database.pragma('foreign_key_check').length) throw new Error('Some records point to missing records');
}

// Server addresses and keys stay as they are on this computer, so a backup file can never redirect a saved key or the ledger.
function keepConnections(database, settings) {
  const write = database.prepare('insert into settings (key, value) values (?, ?)');
  database.transaction(() => {
    for (const key of CONNECTION_KEYS) {
      database.prepare('delete from settings where key = ?').run(key);
      if (settings[key] !== undefined) write.run(key, settings[key]);
    }
  })();
}

// Everything runs on a private copy, so the chosen file and the live ledger stay untouched until the copy is proven to work.
function stageBackup(source, staged, settings) {
  removeDatabase(staged);
  try {
    for (const suffix of ['', '-wal']) {
      if (suffix && !fs.existsSync(`${source}${suffix}`)) continue;
      fs.copyFileSync(`${source}${suffix}`, `${staged}${suffix}`);
      fs.chmodSync(`${staged}${suffix}`, 0o600);
    }
    const database = new Database(staged, { fileMustExist: true });
    try {
      checkContents(database);
      keepConnections(database, settings);
    } finally {
      database.close();
    }
    const ledger = openLedger(staged);
    try {
      ledger.dashboard();
      ledger.listParties();
      ledger.listProducts();
    } finally {
      ledger.close();
    }
  } catch (error) {
    removeDatabase(staged);
    throw new Error('This file is not a working Vyapar Master backup. Your current ledger was not changed.', { cause: error });
  }
}

const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');

function createFiles({ ledger, databaseFile, getWindow }) {
  async function askSavePath(name, extension) {
    const { canceled, filePath } = await dialog.showSaveDialog(getWindow(), {
      defaultPath: path.join(app.getPath('documents'), `${name}-${stamp()}.${extension}`),
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
    });
    return canceled ? null : filePath;
  }

  async function exportCsv(filter) {
    const target = await askSavePath('vyapar-entries', 'csv');
    if (!target) return { saved: false };
    const rows = allEntries(ledger, filter);
    await fs.promises.writeFile(target, toCsv(rows));
    return { saved: true, path: target, count: rows.length };
  }

  async function backup() {
    const target = await askSavePath('vyapar-backup', 'sqlite3');
    if (!target) return { saved: false };
    if (path.resolve(target) === path.resolve(databaseFile)) throw new Error('Choose a different file, this one is the live database');
    await ledger.backupTo(target);
    return { saved: true, path: target };
  }

  async function restore() {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), {
      properties: ['openFile'],
      filters: [{ name: 'Vyapar backup', extensions: ['sqlite3'] }],
    });
    if (canceled) return { restored: false };
    const [source] = filePaths;
    if (path.resolve(source) === path.resolve(databaseFile)) throw new Error('Choose a different file, this one is the live database');
    const staged = `${databaseFile}.restoring`;
    stageBackup(source, staged, ledger.getSettings());
    await ledger.backupTo(`${databaseFile}.before-restore-${stamp()}.sqlite3`);
    ledger.close();
    try {
      for (const suffix of ['-wal', '-shm']) fs.rmSync(`${databaseFile}${suffix}`, { force: true });
      fs.renameSync(staged, databaseFile);
    } catch (error) {
      dialog.showErrorBox('The backup could not be restored', `Your current ledger was kept. The app will restart.\n\n${error.message}`);
    }
    app.relaunch();
    app.exit(0);
    return { restored: true };
  }

  return { exportCsv, backup, restore };
}

module.exports = { createFiles, toCsv, stageBackup };
