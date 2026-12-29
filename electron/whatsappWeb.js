const { deliver } = require('./whatsappPage');

const HOME = 'https://web.whatsapp.com/';
const PARTITION = 'persist:whatsapp';
const CODE = /^data:image\/png;base64,[\w+/=]+$/;
// Narrower than this, WhatsApp cuts off the chat.
const FULL_WIDTH = 900;

const SECOND = 1000;
const LINK_WAIT = 8 * SECOND;
const PAGE_WAIT = 25 * SECOND;
const SYNC_WAIT = 60 * SECOND;
const CODE_LIFE = 90 * SECOND;
const IDLE = 10 * 60 * SECOND;

const PROBE = `({
  ready: Boolean(document.querySelector('#side')),
  login: location.pathname.startsWith('/login'),
  code: document.querySelector('canvas')?.toDataURL('image/png') ?? '',
})`;
const FOCUS_MESSAGE = `document.querySelector('footer [contenteditable="true"]')?.focus()`;

const isWhatsappUrl = (url) => URL.canParse(url) && new URL(url).origin === new URL(HOME).origin;

// WhatsApp turns away browsers that it does not know, so only the engine's own name is sent.
const engineOnly = (userAgent) => userAgent.replace(/ (?!AppleWebKit|Chrome|Safari)[\w.-]+\/[\d.]+/g, '');

// WhatsApp's own web page. It works out of sight, and is drawn inside the app window only when the owner has to do something there.
function createWhatsappWeb({ getSession, createView, getWindow, linkedMark }) {
  let view = null;
  let host = null;
  let failed = false;
  let startedAt = 0;
  let code = { image: '', since: 0 };
  let idle = null;
  let pending = null;

  function hide() {
    if (view && host && !host.isDestroyed()) host.contentView.removeChildView(view);
    host = null;
  }

  function close() {
    clearTimeout(idle);
    if (!view) return;
    hide();
    view.webContents.close();
    view = null;
  }

  function create() {
    const session = getSession(PARTITION);
    session.setUserAgent(engineOnly(session.getUserAgent()));
    session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    // Without backgroundThrottling the code stays fresh while the page itself is not on screen.
    view = createView({ session, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false });
    view.webContents.on('did-fail-load', (_event, errorCode, _text, _url, isMainFrame) => {
      // -3 only means that the page moved on to another address.
      if (isMainFrame && errorCode !== -3) failed = true;
    });
  }

  function load(url) {
    clearTimeout(idle);
    if (!view) create();
    failed = false;
    startedAt = Date.now();
    code = { image: '', since: 0 };
    // Failures arrive in did-fail-load, and the promise can stay open for as long as the page is busy.
    view.webContents.loadURL(url).catch(() => {});
  }

  const addressOf = ({ number, text }) => `${HOME}send?phone=${number}&text=${encodeURIComponent(text)}`;

  function open(message = null) {
    pending = message;
    load(message ? addressOf(message) : HOME);
  }

  async function send() {
    const message = pending;
    if (!message || !view) throw new Error('This message is not ready any more. Click Send on WhatsApp again.');
    // Taken off the list first, so a second call can never send it again.
    pending = null;
    const { webContents } = view;
    try {
      return await deliver({ run: (script) => webContents.executeJavaScript(script), reload: () => load(addressOf(message)), message });
    } catch (error) {
      console.error('WhatsApp stopped while sending:', error.message);
      return { sent: false, left: 'check message' };
    }
  }

  function codeState(image) {
    const now = Date.now();
    startedAt = now;
    if (image !== code.image) code = { image, since: now };
    // WhatsApp stops renewing the code after a while and waits for a click that the owner cannot see.
    else if (now - code.since > CODE_LIFE) load(pending ? addressOf(pending) : HOME);
    return { state: 'code', code: image };
  }

  async function state() {
    if (!view) return { state: 'closed' };
    if (failed) return { state: 'offline' };
    const waited = Date.now() - startedAt;
    // The page cannot answer while it moves to another address.
    const page = await view.webContents.executeJavaScript(PROBE).catch(() => ({}));
    if (page.ready) {
      linkedMark.set(true);
      return { state: 'ready' };
    }
    // The code can be on the first page too, so its address does not tell.
    if (CODE.test(page.code)) {
      linkedMark.set(false);
      return codeState(page.code);
    }
    // The code is gone once the phone has read it, and WhatsApp then takes a while to load the chats.
    if (code.image) return { state: waited > SYNC_WAIT ? 'page' : 'linking' };
    // Something other than the code, such as a passkey question, has to be answered on WhatsApp's own page.
    return { state: waited > (page.login ? LINK_WAIT : PAGE_WAIT) ? 'page' : 'loading' };
  }

  function place(area) {
    clearTimeout(idle);
    if (!area) {
      hide();
      // Kept for a while, so a message or PDF that was just sent can finish uploading.
      idle = setTimeout(close, IDLE);
      return;
    }
    const window = getWindow();
    if (!view || !window) return;
    const zoom = window.webContents.getZoomFactor();
    const [x, y, width, height] = [area.x, area.y, area.width, area.height].map((value) => Math.round(value * zoom));
    // On a Mac the window can be closed and opened again while the chat lives on.
    if (host !== window) window.contentView.addChildView(view);
    host = window;
    view.setBounds({ x, y, width, height });
    view.webContents.setZoomFactor(Math.min(1, width / FULL_WIDTH));
  }

  async function paste() {
    if (!view) throw new Error('WhatsApp is closed. Click Send on WhatsApp again.');
    view.webContents.focus();
    await view.webContents.executeJavaScript(FOCUS_MESSAGE);
    view.webContents.paste();
  }

  async function unlink() {
    close();
    await getSession(PARTITION).clearStorageData();
    linkedMark.set(false);
  }

  return { open, send, state, place, paste, unlink, close, isLinked: linkedMark.get };
}

module.exports = { PARTITION, createWhatsappWeb, engineOnly, isWhatsappUrl };
