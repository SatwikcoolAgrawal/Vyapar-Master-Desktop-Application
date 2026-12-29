const fs = require('fs');
const path = require('path');
const { app, dialog } = require('electron');
const Database = require('better-sqlite3');
const { clearVectors, openLedger } = require('../models');
const { readMigrationFiles } = require('drizzle-orm/migrator');
const { STATES } = require('../models/bill.mjs');
const { CONNECTION_KEYS } = require('./config');
const vault = require('./vault');
const { askSavePath, writeSafely } = require('./savePath');
const { allEntries, exportWorkbook, templateWorkbook, readBook, previewImport, commitImport, summarise } = require('./excel');
const { readXlsx } = require('./xlsx');
const { tallyXml } = require('./tally');

const rupees = (paise) => paise / 100;

const BILL_COLUMNS = [
  ['Bill No', (row) => row.billNo || String(row.id)],
  ['ID', (row) => row.id],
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

const TABLES = ['__drizzle_migrations', 'entries', 'parties', 'payments', 'products', 'settings'];

const MIGRATIONS = path.join(__dirname, '../models/migrations');
const newestVersion = () => Math.max(...readMigrationFiles({ migrationsFolder: MIGRATIONS }).map(({ folderMillis }) => folderMillis));

const NO_SPACE = ['ENOSPC', 'SQLITE_FULL', 'SQLITE_IOERR_SHMSIZE'];
const FULL = 'There is not enough free space on this computer. Nothing was changed. Make some space, then try again.';
const UNREADABLE = /^(ENOENT|EACCES|EPERM|EBUSY|EIO|ENODEV|ENXIO|SQLITE_IOERR.*)$/;

// The message for an error of the disk, or null when the file itself is the problem.
function diskProblem(error) {
  const code = error.code ?? error.cause?.code;
  if (NO_SPACE.includes(code)) return FULL;
  if (UNREADABLE.test(code)) return 'The file cannot be read. Check that the pen drive or folder is still there, then choose the file again.';
  return null;
}

async function readingDisk(run) {
  try {
    return await run();
  } catch (error) {
    const message = diskProblem(error);
    throw message ? new Error(message, { cause: error }) : error;
  }
}

class NewerVersion extends Error {}

const LEARNT_TABLES = ['learnt_requests', 'learnt_names', 'learnt_messages'];

const removeDatabase = (file) => ['', '-wal', '-shm'].forEach((suffix) => fs.rmSync(`${file}${suffix}`, { force: true }));

function checkContents(database) {
  if (database.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('The file is damaged');
  const objects = database.prepare("select type, name from sqlite_master where name not like 'sqlite_%'").all();
  const tables = objects.filter(({ type }) => type === 'table').map(({ name }) => name);
  if (TABLES.some((name) => !tables.includes(name))) throw new Error('Tables are missing');
  if (database.prepare('select max(created_at) from __drizzle_migrations').pluck().get() > newestVersion()) {
    throw new NewerVersion('This backup was made by a newer version of VanikKosh. Update the app, then restore it. Your current ledger was not changed.');
  }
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

// A whole copy of the ledger in memory, without server addresses and keys. Nothing is written to disk.
// Other people get the database file, so the owner's own words are left out of it.
function portableCopy(ledger, { withLearnt = true } = {}) {
  const data = ledger.serialize();
  // A database in memory cannot use a write-ahead log, so its header is switched back to the plain journal.
  data[18] = data[19] = 1;
  const database = new Database(data);
  try {
    database.pragma('temp_store = MEMORY');
    keepConnections(database, {});
    clearVectors(database);
    if (!withLearnt) for (const table of LEARNT_TABLES) database.exec(`delete from ${table}`);
    // Rebuilds the file, so removed keys do not linger in its unused space.
    database.exec('vacuum');
    return database.serialize();
  } finally {
    database.close();
  }
}

async function writeProtectedBackup(target, ledger, password) {
  const plain = portableCopy(ledger);
  // The file takes its name only after it was read back, decrypted and opened as a ledger.
  await writeSafely(target, await vault.seal(plain, password), async (written) => {
    const opened = await vault.open(written, password);
    if (!opened.equals(plain)) throw new Error('The saved file differs from the ledger');
    const database = new Database(opened);
    try {
      checkContents(database);
    } finally {
      database.close();
    }
  });
}

function fileStart(file) {
  const start = Buffer.alloc(vault.HEADER_BYTES);
  const handle = fs.openSync(file, 'r');
  try {
    fs.readSync(handle, start);
  } finally {
    fs.closeSync(handle);
  }
  return start;
}

// The extension counts too, so a protected file with a damaged start still asks for its password and says what is wrong.
const needsPassword = (file) => file.toLowerCase().endsWith('.vmbackup') || vault.isProtected(fileStart(file));

async function stageProtected(source, password, staged, settings) {
  if (fs.statSync(source).size > vault.MAX_SEALED_BYTES) throw new Error(vault.CANNOT_OPEN);
  const plain = await vault.open(await fs.promises.readFile(source), password);
  stageBackup(plain, staged, settings);
}

// Everything runs on a private copy, so the chosen file and the live ledger stay untouched until the copy is proven to work.
function stageBackup(source, staged, settings) {
  // Asked first, because SQLite gives many different errors when the space runs out half way.
  const { bavail, bsize } = fs.statfsSync(path.dirname(staged));
  const bytes = Buffer.isBuffer(source) ? source.length : fs.statSync(source).size;
  if (bavail * bsize < 3 * bytes + 1024 * 1024) throw new Error(FULL);
  removeDatabase(staged);
  try {
    if (Buffer.isBuffer(source)) fs.writeFileSync(staged, source, { mode: 0o600 });
    for (const suffix of Buffer.isBuffer(source) ? [] : ['', '-wal']) {
      if (suffix && !fs.existsSync(`${source}${suffix}`)) continue;
      fs.copyFileSync(`${source}${suffix}`, `${staged}${suffix}`);
      fs.chmodSync(`${staged}${suffix}`, 0o600);
    }
    const database = new Database(staged, { fileMustExist: true });
    try {
      checkContents(database);
      keepConnections(database, settings);
      clearVectors(database);
    } finally {
      database.close();
    }
    const ledger = openLedger(staged);
    try {
      ledger.dashboard();
      ledger.listParties();
      ledger.listProducts();
      ledger.learnt.list();
    } finally {
      ledger.close();
    }
  } catch (error) {
    removeDatabase(staged);
    if (error instanceof NewerVersion) throw error;
    throw new Error(diskProblem(error) ?? 'This file is not a working VanikKosh backup. Your current ledger was not changed.', { cause: error });
  }
}

const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');

function createFiles({ ledger, databaseFile, getWindow }) {
  // What the owner chose stays here, so the window never names a file or sends rows.
  let backupFile = null;
  let checkedImport = null;

  // unprotected: the file has no password, so the owner is asked before it goes into a cloud folder.
  async function save(name, extension, build, { unprotected = true } = {}) {
    const target = await askSavePath(getWindow(), { name, extension, unprotected, avoid: databaseFile });
    if (!target) return { saved: false };
    const { data, count } = build();
    await writeSafely(target, data);
    return { saved: true, path: target, count };
  }

  async function chooseFile(name, extensions) {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), { properties: ['openFile'], filters: [{ name, extensions }] });
    if (canceled) return null;
    if (path.resolve(filePaths[0]) === path.resolve(databaseFile)) throw new Error('Choose a different file, this one is the live database');
    return filePaths[0];
  }

  const exportCsv = (filter) =>
    save('vanikkosh-bills', 'csv', () => {
      const rows = allEntries(ledger, filter);
      return { data: toCsv(rows), count: rows.length };
    });

  async function backup({ password }) {
    const target = await askSavePath(getWindow(), { name: 'vanikkosh-backup', extension: 'vmbackup', unprotected: false, avoid: databaseFile });
    if (!target) return { saved: false };
    await writeProtectedBackup(target, ledger, password);
    return { saved: true, path: target };
  }

  const databaseCopy = () => save('vanikkosh-database', 'sqlite3', () => ({ data: portableCopy(ledger, { withLearnt: false }) }));
  const exportExcel = () => save('vanikkosh-records', 'xlsx', () => exportWorkbook(ledger));
  const saveTemplate = () => save('vanikkosh-import-template', 'xlsx', () => ({ data: templateWorkbook() }), { unprotected: false });

  const exportTally = ({ from, to }) =>
    save('vanikkosh-tally', 'xml', () => {
      const result = tallyXml({ parties: ledger.listParties(), bills: allEntries(ledger), payments: ledger.listPayments(), from, to });
      if (!result.count) throw new Error('There are no bills or payments between these dates');
      return result;
    });

  // A copy that is cut short by a full disk is removed, so it is never taken for a good one.
  async function copyBefore(step) {
    const target = `${databaseFile}.before-${step}-${stamp()}.sqlite3`;
    try {
      await readingDisk(() => ledger.backupTo(target));
    } catch (error) {
      removeDatabase(target);
      throw error;
    }
  }

  async function chooseImport() {
    checkedImport = null;
    const file = await chooseFile('Excel file', ['xlsx']);
    if (!file) return { chosen: false };
    const { size } = await readingDisk(() => fs.promises.stat(file));
    if (size > 10 * 1024 * 1024) throw new Error('This Excel file is too large. Split it into smaller files.');
    const book = readBook(readXlsx(await readingDisk(() => fs.promises.readFile(file))));
    const result = previewImport(ledger, book);
    checkedImport = { book, result };
    return { chosen: true, name: path.basename(file), ...summarise(result) };
  }

  async function importExcel() {
    if (!checkedImport || checkedImport.result.problems.length || !checkedImport.result.added.length) throw new Error('Choose the Excel file again');
    const { book, result } = checkedImport;
    checkedImport = null;
    await copyBefore('import');
    return { count: commitImport(ledger, book, result).added.length };
  }

  async function chooseBackup() {
    backupFile = null;
    const file = await chooseFile('VanikKosh backup', ['vmbackup', 'sqlite3']);
    if (!file) return { chosen: false };
    backupFile = file;
    return { chosen: true, name: path.basename(file), needsPassword: await readingDisk(() => needsPassword(file)) };
  }

  async function restore({ password }) {
    const source = backupFile;
    if (!source) throw new Error('Choose the backup file again');
    const staged = `${databaseFile}.restoring`;
    await readingDisk(async () => {
      if (needsPassword(source)) await stageProtected(source, password, staged, ledger.getSettings());
      else stageBackup(source, staged, ledger.getSettings());
    });
    try {
      await copyBefore('restore');
    } catch (error) {
      removeDatabase(staged);
      throw error;
    }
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

  return { exportCsv, backup, databaseCopy, exportExcel, saveTemplate, chooseImport, importExcel, exportTally, chooseBackup, restore };
}

module.exports = { createFiles, toCsv, stageBackup, portableCopy, writeProtectedBackup, stageProtected };
