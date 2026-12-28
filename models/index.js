const path = require('path');
const Database = require('better-sqlite3');
const { drizzle } = require('drizzle-orm/better-sqlite3');
const { migrate } = require('drizzle-orm/better-sqlite3/migrator');
const schema = require('./schema');
const { createLedger } = require('./ledger');

function openLedger(file) {
  const sqlite = new Database(file);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite, { schema });
  try {
    migrate(db, { migrationsFolder: path.join(__dirname, 'migrations') });
  } catch (error) {
    sqlite.close();
    throw error;
  }
  return {
    ...createLedger(db),
    backupTo: (target) => sqlite.backup(target),
    close: () => sqlite.close(),
  };
}

module.exports = { openLedger };
