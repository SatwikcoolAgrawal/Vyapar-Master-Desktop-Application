const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const OLD_FOLDER = 'vyapar-master';
const OLD_LEDGER = 'vyapar.sqlite3';
const LEDGER = 'vanikkosh.sqlite3';
// Belong to a running copy of the old app, not to the owner.
const NOT_DATA = /^(Singleton|lockfile$)/;

function closeLedger(file) {
  let database;
  try {
    database = new Database(file, { fileMustExist: true, timeout: 1000 });
    // Brings every change into the one file, and works only while nobody else has the ledger open.
    database.pragma('journal_mode = DELETE');
  } catch (error) {
    if (!/^SQLITE_BUSY/.test(error.code)) throw error;
    throw new Error('Vyapar Master, the old name of this app, is still open. Close it, then open VanikKosh again.', { cause: error });
  } finally {
    database?.close();
  }
}

// The ledger moves last and in one step, so a move that was cut short simply continues at the next start.
function bringOldData(oldFolder, folder) {
  const oldLedger = path.join(oldFolder, OLD_LEDGER);
  const ledger = path.join(folder, LEDGER);
  if (!fs.existsSync(oldLedger) || fs.existsSync(ledger)) return false;
  closeLedger(oldLedger);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  for (const name of fs.readdirSync(oldFolder)) {
    const target = path.join(folder, name);
    if (name === OLD_LEDGER || NOT_DATA.test(name) || fs.existsSync(target)) continue;
    fs.renameSync(path.join(oldFolder, name), target);
  }
  fs.renameSync(oldLedger, ledger);
  return true;
}

module.exports = { bringOldData, LEDGER, OLD_FOLDER };
