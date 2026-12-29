import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createWhatsappWeb, engineOnly, isWhatsappUrl } from '../electron/whatsappWeb';

let page;
let contents;
let session;
let linked;
let window;
let web;

const newWindow = () => ({ isDestroyed: () => false, webContents: { getZoomFactor: () => 2 }, contentView: { addChildView: vi.fn(), removeChildView: vi.fn() } });

beforeEach(() => {
  vi.useFakeTimers();
  page = { ready: false, login: false, code: '' };
  contents = Object.assign(new EventEmitter(), {
    loadURL: vi.fn(async () => {}),
    executeJavaScript: vi.fn(async () => page),
    setZoomFactor: vi.fn(),
    focus: vi.fn(),
    paste: vi.fn(),
    close: vi.fn(),
  });
  session = { getUserAgent: () => 'x', setUserAgent: vi.fn(), setPermissionRequestHandler: vi.fn(), clearStorageData: vi.fn(async () => {}) };
  linked = false;
  window = newWindow();
  web = createWhatsappWeb({
    getSession: () => session,
    createView: () => ({ webContents: contents, setBounds: vi.fn() }),
    getWindow: () => window,
    linkedMark: { get: () => linked, set: (value) => (linked = value) },
  });
});

afterEach(() => vi.useRealTimers());

test('the browser name has only the engine, and only WhatsApp itself is allowed', () => {
  expect(engineOnly('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) vyapar-master/1.2.0 Chrome/156.0.1 Electron/45.8.2 Safari/537.36')).toBe(
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.1 Safari/537.36',
  );
  expect(isWhatsappUrl('https://web.whatsapp.com/login/')).toBe(true);
  for (const url of ['https://web.whatsapp.com.evil.in/', 'http://web.whatsapp.com/', 'file:///etc/hosts', 'nonsense']) expect(isWhatsappUrl(url)).toBe(false);
});

test('linking goes from the code to the chat, and is remembered', async () => {
  expect(await web.state()).toEqual({ state: 'closed' });
  web.open({ number: '919876543210', text: '₹100 & more\n#1' });
  const url = new URL(contents.loadURL.mock.calls[0][0]);
  expect([url.searchParams.get('phone'), url.searchParams.get('text')]).toEqual(['919876543210', '₹100 & more\n#1']);
  expect(await web.state()).toEqual({ state: 'loading' });
  page = { login: true, code: 'data:image/png;base64,AAAA' };
  expect(await web.state()).toEqual({ state: 'code', code: page.code });
  expect(linked).toBe(false);
  page = { ready: true };
  expect(await web.state()).toEqual({ state: 'ready' });
  expect(linked).toBe(true);
  await web.unlink();
  expect(session.clearStorageData).toHaveBeenCalledOnce();
  expect(linked).toBe(false);
  expect(await web.state()).toEqual({ state: 'closed' });
});

test('the code is found on the first page of WhatsApp too, where Settings opens it', async () => {
  web.open();
  page = { ready: false, login: false, code: 'data:image/png;base64,AAAA' };
  expect((await web.state()).state).toBe('code');
});

test('after the scan it says linking, and shows the page of WhatsApp only when that takes too long', async () => {
  web.open();
  page = { login: true, code: 'data:image/png;base64,AAAA' };
  vi.advanceTimersByTime(50000);
  await web.state();
  page = { login: true, code: '' };
  vi.advanceTimersByTime(30000);
  expect((await web.state()).state).toBe('linking');
  vi.advanceTimersByTime(31000);
  expect((await web.state()).state).toBe('page');
});

test('a message is handed over once, even when send is called twice', async () => {
  await expect(web.send()).rejects.toThrow(/not ready any more/);
  web.open({ number: '919876543210', text: '🙏', pdf: null });
  expect(await web.send()).toEqual({ sent: false, left: 'message' });
  await expect(web.send()).rejects.toThrow(/not ready any more/);
});

test('anything that is not a code is answered on the page of WhatsApp', async () => {
  web.open();
  page = { login: true, code: 'javascript:alert(1)' };
  expect((await web.state()).state).toBe('loading');
  vi.advanceTimersByTime(9000);
  expect((await web.state()).state).toBe('page');
});

test('a code that is no longer renewed is asked for again', async () => {
  web.open();
  page = { login: true, code: 'data:image/png;base64,AAAA' };
  await web.state();
  vi.advanceTimersByTime(60000);
  await web.state();
  expect(contents.loadURL).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(31000);
  await web.state();
  expect(contents.loadURL).toHaveBeenCalledTimes(2);
});

test('no internet is told apart from a page that moves on', async () => {
  web.open();
  contents.emit('did-fail-load', {}, -3, '', '', true);
  expect((await web.state()).state).toBe('loading');
  contents.emit('did-fail-load', {}, -106, '', '', true);
  expect((await web.state()).state).toBe('offline');
});

test('the chat follows its place, moves to a new window, and closes after a while', () => {
  web.open();
  web.place({ x: 1, y: 2, width: 300, height: 200 });
  web.place({ x: 1, y: 2, width: 310, height: 200 });
  expect(window.contentView.addChildView).toHaveBeenCalledOnce();
  window = newWindow();
  web.place({ x: 1, y: 2, width: 300, height: 200 });
  expect(window.contentView.addChildView).toHaveBeenCalledOnce();
  web.place(null);
  expect(window.contentView.removeChildView).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(9 * 60000);
  expect(contents.close).not.toHaveBeenCalled();
  vi.advanceTimersByTime(61000);
  expect(contents.close).toHaveBeenCalledOnce();
});
