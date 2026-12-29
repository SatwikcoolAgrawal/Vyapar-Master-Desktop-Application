const { safeStorage } = require('electron');
const { z, gstin, state } = require('../models/validation');

const PRIVATE_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;

// Plain http is only accepted on this computer or the local network, so keys and ledger data never cross the internet unencrypted.
const serviceUrl = z
  .string()
  .trim()
  .max(300)
  .transform((value) => value.replace(/\/+$/, ''))
  .refine((value) => {
    if (!value) return true;
    if (!URL.canParse(value)) return false;
    const { protocol, hostname, username, password } = new URL(value);
    if (username || password) return false;
    return protocol === 'https:' || (protocol === 'http:' && PRIVATE_HOST.test(hostname));
  }, 'Use an https:// address, or http:// for this computer or your local network');

const text = (max) => z.string().trim().max(max);

const settingsInput = z
  .strictObject({
    businessName: text(120),
    businessPhone: text(20),
    businessAddress: text(300),
    businessGstin: gstin.removeDefault(),
    businessState: state.removeDefault(),
    gstScheme: z.enum(['regular', 'composition']),
    upiId: z.string().trim().max(50).regex(/^$|^[\w.-]{2,}@[A-Za-z][A-Za-z0-9.]+$/, 'A UPI ID looks like name@bank'),
    bankName: text(80),
    bankAccount: z.string().trim().regex(/^$|^\d{9,18}$/, 'A bank account number has 9 to 18 digits'),
    bankIfsc: z.string().trim().toUpperCase().regex(/^$|^[A-Z]{4}0[A-Z0-9]{6}$/, 'An IFSC code has 11 characters, for example SBIN0001234'),
    setup: z.enum(['started', 'done']),
    countryCode: z.string().trim().regex(/^\d{1,3}$/, 'Country code must be digits, for example 91'),
    whatsappUrl: serviceUrl,
    whatsappSession: z.string().trim().regex(/^[\w-]{1,60}$/, 'Session name can use letters, digits, - and _'),
    whatsappApiKey: text(500),
    aiProvider: z.enum(['builtin', 'server']),
    aiUrl: serviceUrl,
    aiModel: text(120),
    aiApiKey: text(500),
    updateCheck: z.enum(['on', 'off']),
    learning: z.enum(['on', 'off']),
    textSize: z.enum(['normal', 'large', 'largest']),
  })
  .partial()
  .transform((value) => (value.businessGstin ? { ...value, businessState: value.businessGstin.slice(0, 2) } : value));

const defaults = {
  businessName: '',
  businessPhone: '',
  businessAddress: '',
  businessGstin: '',
  businessState: '',
  gstScheme: 'regular',
  upiId: '',
  bankName: '',
  bankAccount: '',
  bankIfsc: '',
  setup: '',
  countryCode: '91',
  whatsappUrl: '',
  whatsappSession: 'default',
  aiProvider: 'builtin',
  aiUrl: '',
  aiModel: '',
  updateCheck: 'on',
  learning: 'on',
  textSize: 'normal',
};

const SECRET_FOR_URL = { whatsappUrl: 'whatsappApiKey', aiUrl: 'aiApiKey' };
const SECRETS = Object.values(SECRET_FOR_URL);
const CONNECTION_KEYS = [...Object.keys(SECRET_FOR_URL), ...SECRETS, 'whatsappSession', 'aiProvider', 'aiModel', 'updateCheck', 'learning', 'textSize'];

function createConfig(ledger, vault = safeStorage) {
  const stored = () => ({ ...defaults, ...ledger.getSettings() });

  function getPublic() {
    const values = stored();
    const visible = Object.fromEntries(Object.keys(defaults).map((key) => [key, values[key]]));
    return { ...visible, hasWhatsappApiKey: Boolean(values.whatsappApiKey), hasAiApiKey: Boolean(values.aiApiKey) };
  }

  function getSecret(key) {
    const value = stored()[key];
    if (!value) return '';
    try {
      return vault.decryptString(Buffer.from(value, 'base64'));
    } catch (error) {
      throw new Error('The saved API key cannot be read on this computer. Enter it again in Settings.', { cause: error });
    }
  }

  function save(input) {
    const current = stored();
    const next = { ...input };
    for (const [url, secret] of Object.entries(SECRET_FOR_URL)) {
      // A saved key must never follow the URL to a different server.
      if (next[url] !== undefined && next[url] !== current[url] && next[secret] === undefined) next[secret] = '';
    }
    for (const key of SECRETS) {
      if (!next[key]) continue;
      if (!vault.isEncryptionAvailable()) throw new Error('This computer has no secure storage available, so the API key was not saved');
      next[key] = vault.encryptString(next[key]).toString('base64');
    }
    ledger.saveSettings(next);
    return getPublic();
  }

  return { getPublic, getSecret, save };
}

module.exports = { CONNECTION_KEYS, createConfig, settingsInput };
