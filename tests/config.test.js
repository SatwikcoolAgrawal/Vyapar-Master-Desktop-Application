import { expect, test, vi } from 'vitest';
import { createConfig, settingsInput } from '../electron/config';

vi.mock('electron', () => ({ safeStorage: {} }));

const vault = {
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from([...value].reverse().join('')),
  decryptString: (buffer) => [...buffer.toString()].reverse().join(''),
};

function setup() {
  let values = {};
  const ledger = { getSettings: () => values, saveSettings: (next) => (values = { ...values, ...next }) };
  return { config: createConfig(ledger, vault), raw: () => values };
}

test('keys are encrypted, never returned, and dropped when the server changes', () => {
  const { config, raw } = setup();
  const saved = config.save({ aiUrl: 'https://a.example', aiApiKey: 'secret' });
  expect(saved).toMatchObject({ hasAiApiKey: true });
  expect(JSON.stringify(saved)).not.toContain('secret');
  expect(raw().aiApiKey).not.toContain('secret');
  expect(config.getSecret('aiApiKey')).toBe('secret');
  config.save({ aiUrl: 'https://a.example', aiModel: 'm' });
  expect(config.getSecret('aiApiKey')).toBe('secret');
  config.save({ aiUrl: 'https://evil.example' });
  expect(config.getSecret('aiApiKey')).toBe('');
});

test.each([
  ['http://localhost:11434/v1/', true],
  ['http://192.168.1.4:3000', true],
  ['https://api.example.com', true],
  ['http://api.example.com', false],
  ['http://127.0.0.1.evil.com', false],
  ['file:///etc/passwd', false],
  ['https://user:pass@example.com', false],
])('service url %s allowed: %s', (aiUrl, allowed) => {
  expect(settingsInput.safeParse({ aiUrl }).success).toBe(allowed);
});
