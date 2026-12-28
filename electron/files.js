const fs = require('fs');
const path = require('path');
const { app, dialog } = require('electron');
const Database = require('better-sqlite3');

const COLUMNS = [
  ['Bill No', (row) => row.id],
  ['Type', (row) => row.type],
  ['Order Date', (row) => row.orderDate],
  ['Party', (row) => row.partyName],
  ['Phone', (row) => row.partyPhone],
  ['Product', (row) => row.productName],
  ['Quantity', (row) => row.quantity],
  ['Unit', (row) => row.unit],
  ['Rate', (row) => row.unitPricePaise / 100],
  ['Loading Charge', (row) => row.loadingChargePaise / 100],
  ['Total', (row) => row.totalPaise / 100],
  ['Paid', (row) => row.paidPaise / 100],
  ['Balance', (row) => row.balancePaise / 100],
  ['Due Date', (row) => row.dueDate ?? ''],
  ['Status', (row) => row.status],
  ['Notes', (row) => row.notes],
];

function csvCell(value) {
  if (typeof value === 'number') return String(value);
  // A leading quote stops Excel from running text such as "=HYPERLINK(...)" as a formula.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function toCsv(rows) {
  const lines = [COLUMNS.map(([title]) => title), ...rows.map((row) => COLUMNS.map(([, read]) => read(row)))];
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

function assertVyaparDatabase(file) {
  let candidate;
  try {
    candidate = new Database(file, { readonly: true, fileMustExist: true });
    const healthy = candidate.pragma('integrity_check', { simple: true }) === 'ok';
    const tables = candidate
      .prepare("select count(*) as found from sqlite_master where type = 'table' and name in ('entries', 'parties', 'products', 'payments', 'settings', '__drizzle_migrations')")
      .get();
    if (!healthy || tables.found !== 6) throw new Error('missing tables');
  } catch (error) {
    throw new Error('This file is not a Vyapar Master backup', { cause: error });
  } finally {
    candidate?.close();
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
    assertVyaparDatabase(source);
    await ledger.backupTo(`${databaseFile}.before-restore-${stamp()}.sqlite3`);
    // Copied beside the live file first, so a failed copy cannot leave a half-written ledger.
    const staged = `${databaseFile}.restoring`;
    await fs.promises.copyFile(source, staged);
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

module.exports = { createFiles, toCsv, assertVyaparDatabase };
