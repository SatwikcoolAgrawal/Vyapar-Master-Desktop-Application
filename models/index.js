const path = require('path');
const Database = require('better-sqlite3');
const { drizzle } = require('drizzle-orm/better-sqlite3');
const { migrate } = require('drizzle-orm/better-sqlite3/migrator');
const schema = require('./schema');
const { createAccounts } = require('./accounts');
const { createLedger } = require('./ledger');
const { clearVectors, createLearnt } = require('./learnt');

function openLedger(file, { vectorLibrary } = {}) {
  const sqlite = new Database(file);
  sqlite.pragma('journal_mode = WAL');
  // Deleted words and records are overwritten, not only marked as free.
  sqlite.pragma('secure_delete = ON');
  const db = drizzle(sqlite, { schema });
  try {
    // Rebuilding a table drops the old one, which would delete the payments that point to it while keys are enforced.
    sqlite.pragma('foreign_keys = OFF');
    migrate(db, { migrationsFolder: path.join(__dirname, 'migrations') });
    if (sqlite.pragma('foreign_key_check').length) throw new Error('Some records point to missing records');
    sqlite.pragma('foreign_keys = ON');
  } catch (error) {
    sqlite.close();
    throw error;
  }
  const learnt = createLearnt(db, sqlite, vectorLibrary);
  return {
    ...createLedger(db, learnt),
    learnt,
    accounts: createAccounts(db),
    backupTo: (target) => sqlite.backup(target),
    serialize: () => sqlite.serialize(),
    transaction: (run) => sqlite.transaction(run)(),
    close: () => sqlite.close(),
  };
}

module.exports = { openLedger, clearVectors };
