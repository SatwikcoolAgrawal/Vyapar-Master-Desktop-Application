const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);

const MAGIC = Buffer.from('VMBACKUP');
const VERSION = 1;
const LOG_N = 17;
const R = 8;
const P = 1;
// magic, version, log2 N, r, p, salt, nonce
const SALT_AT = MAGIC.length + 4;
const NONCE_AT = SALT_AT + 16;
const HEADER_BYTES = NONCE_AT + 12;
const TAG_BYTES = 16;
const MAX_SEALED_BYTES = 512 * 1024 * 1024;
const CANNOT_OPEN = 'The password is wrong, or the file is damaged. Nothing was changed.';

const isProtected = (start) => start.subarray(0, MAGIC.length).equals(MAGIC);

// Normalised, so a password typed on a Mac also opens the file on Windows.
const keyFor = (password, salt, logN) => scrypt(password.normalize('NFC'), salt, 32, { N: 2 ** logN, r: R, p: P, maxmem: 256 * 2 ** logN * R });

async function seal(data, password) {
  if (data.length + HEADER_BYTES + TAG_BYTES > MAX_SEALED_BYTES) throw new Error('The ledger is too large for a protected backup');
  const header = Buffer.concat([MAGIC, Buffer.from([VERSION, LOG_N, R, P]), crypto.randomBytes(16), crypto.randomBytes(12)]);
  const cipher = crypto.createCipheriv('aes-256-gcm', await keyFor(password, header.subarray(SALT_AT, NONCE_AT), LOG_N), header.subarray(NONCE_AT));
  cipher.setAAD(header);
  return Buffer.concat([header, cipher.update(data), cipher.final(), cipher.getAuthTag()]);
}

async function open(sealed, password) {
  if (sealed.length < HEADER_BYTES + TAG_BYTES || sealed.length > MAX_SEALED_BYTES || !isProtected(sealed)) throw new Error(CANNOT_OPEN);
  const header = sealed.subarray(0, HEADER_BYTES);
  const [version, logN, r, p] = header.subarray(MAGIC.length, SALT_AT);
  // The file may be hostile, so its cost values are checked before they can claim gigabytes of memory.
  if (version !== VERSION || logN < LOG_N || logN > LOG_N + 1 || r !== R || p !== P) throw new Error(CANNOT_OPEN);
  const decipher = crypto.createDecipheriv('aes-256-gcm', await keyFor(password, header.subarray(SALT_AT, NONCE_AT), logN), header.subarray(NONCE_AT), { authTagLength: TAG_BYTES });
  decipher.setAAD(header);
  decipher.setAuthTag(sealed.subarray(-TAG_BYTES));
  try {
    return Buffer.concat([decipher.update(sealed.subarray(HEADER_BYTES, -TAG_BYTES)), decipher.final()]);
  } catch (error) {
    throw new Error(CANNOT_OPEN, { cause: error });
  }
}

module.exports = { seal, open, isProtected, CANNOT_OPEN, HEADER_BYTES, MAX_SEALED_BYTES };
