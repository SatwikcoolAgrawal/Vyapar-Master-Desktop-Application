import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createUpdates } from '../electron/updates';

let settings;
let github;
let prepare;
let reopen;
let openExternal;

beforeEach(() => {
  settings = { updateCheck: 'on' };
  github = vi.fn(async () => Response.json({ tag_name: 'v1.10.0' }));
  vi.stubGlobal('fetch', github);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  prepare = vi.fn(async () => true);
  reopen = vi.fn();
  openExternal = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const create = (options) => createUpdates({ version: '1.9.0', config: { getPublic: () => settings }, prepare, reopen, openExternal, ...options });

function fakeUpdater(install = () => {}) {
  const updater = new EventEmitter();
  updater.checkForUpdates = vi.fn(async () => {
    updater.emit('update-downloaded', { version: '1.10.0' });
    return { downloadPromise: Promise.resolve() };
  });
  updater.quitAndInstall = vi.fn(() => install(updater));
  return updater;
}

test.each([
  ['1.9.0', 'v1.10.0', 'available'],
  ['1.10.0', 'v1.10.0', 'none'],
  ['1.11.0', 'v1.10.0', 'none'],
  ['1.10.0-beta.1', 'v1.10.0', 'available'],
  ['1.9.0', 'v1', 'none'],
  ['1.9.0', 'v2.0.0/../../evil', 'none'],
])('version %s with release %s shows "%s"', async (version, tag, state) => {
  github.mockResolvedValue(Response.json({ tag_name: tag }));
  const updates = create({ version });
  await updates.check();
  expect(updates.status().state).toBe(state);
});

test('nothing is asked when the check is turned off, and a failed check stays quiet', async () => {
  const updates = create();
  settings.updateCheck = 'off';
  await updates.check();
  expect(github).not.toHaveBeenCalled();
  settings.updateCheck = 'on';
  github.mockRejectedValue(new TypeError('fetch failed'));
  await updates.check();
  expect(updates.status()).toEqual({ state: 'none' });
});

test('a copy from the Microsoft Store never looks for an update itself', async () => {
  const updates = create({ fromStore: true });
  await updates.check();
  expect(github).not.toHaveBeenCalled();
  expect(updates.status()).toEqual({ state: 'store' });
});

test('the button opens only the release page of this app', () => {
  create().openPage();
  expect(openExternal).toHaveBeenCalledWith('https://github.com/SatwikcoolAgrawal/VanikKosh/releases/latest');
});

test('a downloaded update waits for the user and is not downloaded again', async () => {
  const updater = fakeUpdater();
  const updates = create({ updater });
  await updates.check();
  await updates.check();
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(1);
  expect(updater.autoInstallOnAppQuit).toBe(false);
  expect(updater.quitAndInstall).not.toHaveBeenCalled();
  expect(updates.status()).toEqual({ state: 'ready', version: '1.10.0' });
  await updates.install();
  expect(prepare).toHaveBeenCalledBefore(updater.quitAndInstall);
  expect(reopen).not.toHaveBeenCalled();
});

test('the installer never starts when the user stays on an unsaved page or the backup fails', async () => {
  const updater = fakeUpdater();
  const updates = create({ updater });
  await updates.check();
  prepare.mockResolvedValue(false);
  await updates.install();
  prepare.mockRejectedValue(new Error('disk full'));
  await expect(updates.install()).rejects.toThrow('disk full');
  expect(updater.quitAndInstall).not.toHaveBeenCalled();
});

test('a refused password brings the window back and the user can try again', async () => {
  const updater = fakeUpdater((self) => self.emit('error', new Error('Command pkexec exited with code 126')));
  const updates = create({ updater });
  await updates.check();
  await updates.install();
  expect(reopen).toHaveBeenCalledTimes(1);
  expect(updates.status()).toMatchObject({ state: 'ready', version: '1.10.0', error: expect.stringContaining('not installed') });
});

test('installing without a downloaded update is refused', async () => {
  await expect(create().install()).rejects.toThrow('no update');
});
