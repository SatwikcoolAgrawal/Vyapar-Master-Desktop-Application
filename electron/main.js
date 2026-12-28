const path = require('path');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, dialog, session } = require('electron');
const { openLedger } = require('../models');
const { createConfig } = require('./config');
const { createFiles } = require('./files');
const { createBills } = require('./bills');
const { createModel } = require('./model');
const { createWhatsapp } = require('./whatsapp');
const { createAssistant } = require('./assistant');
const { registerIpc } = require('./ipc');

const DEV_SERVER = 'http://127.0.0.1:5173';
const isDev = !app.isPackaged && process.argv.includes('--dev');
const indexFile = path.join(__dirname, '../build/index.html');
const indexUrl = pathToFileURL(indexFile).href;

const isTrustedUrl = (url) => (isDev ? new URL(url).origin === DEV_SERVER : url.split(/[?#]/)[0] === indexUrl);

let mainWindow = null;

function createMainWindow() {
  mainWindow = new BrowserWindow({
    title: 'Vyapar Master',
    show: false,
    width: 1200,
    height: 760,
    minWidth: 720,
    minHeight: 480,
    backgroundColor: '#7E1621',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#7E1621', height: 40, symbolColor: '#ffffff' },
    webPreferences: {
      devTools: !app.isPackaged,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  if (isDev) mainWindow.loadURL(DEV_SERVER);
  else mainWindow.loadFile(indexFile);
}

function lockDownWebContents() {
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event, url) => {
      if (!isTrustedUrl(url)) event.preventDefault();
    });
    contents.on('will-prevent-unload', (event) => {
      const choice = dialog.showMessageBoxSync(BrowserWindow.fromWebContents(contents), {
        type: 'warning',
        message: 'Leave without saving?',
        detail: 'What you typed on this page is not saved yet and will be lost.',
        buttons: ['Leave', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
      });
      // Here preventDefault means that the page may close.
      if (choice === 0) event.preventDefault();
    });
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });
}

function start() {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  const databaseFile = path.join(app.getPath('userData'), 'vyapar.sqlite3');
  const ledger = openLedger(databaseFile);
  const config = createConfig(ledger);
  const bills = createBills({ ledger, config, getWindow: () => mainWindow });
  const model = createModel({ directory: path.join(app.getPath('userData'), 'models') });
  registerIpc(
    {
      ledger,
      config,
      files: createFiles({ ledger, databaseFile, getWindow: () => mainWindow }),
      whatsapp: createWhatsapp({ ledger, config, bills }),
      assistant: createAssistant({ ledger, config, model }),
      bills,
      model,
    },
    isTrustedUrl,
  );
  app.on('will-quit', () => {
    model.stop();
    ledger.close();
  });
  createMainWindow();
  app.on('activate', () => {
    if (!mainWindow) createMainWindow();
  });
}

// Development runs must never open the installed app's real ledger.
if (!app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', `${app.getPath('userData')}-dev`);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  lockDownWebContents();
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app
    .whenReady()
    .then(start)
    .catch((error) => {
      console.error('Startup failed:', error);
      dialog.showErrorBox('Vyapar Master could not start', error.message);
      app.exit(1);
    });
}
