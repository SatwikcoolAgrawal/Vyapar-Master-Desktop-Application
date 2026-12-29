const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, WebContentsView, dialog, session, shell } = require('electron');
const { openLedger } = require('../models');
const { createConfig } = require('./config');
const { createAccountsFiles } = require('./accounts');
const { createFiles } = require('./files');
const { createBills } = require('./bills');
const { createDesign } = require('./design');
const { createModel, findVectorLibrary, withLearningModel, EMBED_ARGUMENTS, EMBED_MODEL } = require('./model');
const { createLearning } = require('./learning');
const { createOutbox } = require('./outbox');
const { createWhatsapp } = require('./whatsapp');
const { PARTITION, createWhatsappWeb, isWhatsappUrl } = require('./whatsappWeb');
const { createAssistant } = require('./assistant');
const { createUpdates } = require('./updates');
const { bringOldData, LEDGER, OLD_FOLDER } = require('./oldName');
const { registerIpc } = require('./ipc');

const REPORT_PAGE = 'https://github.com/SatwikcoolAgrawal/VanikKosh/issues/new';
const DEV_SERVER = 'http://127.0.0.1:5173';
const isDev = !app.isPackaged && process.argv.includes('--dev');
const indexFile = path.join(__dirname, '../build/index.html');
const indexUrl = pathToFileURL(indexFile).href;

const fromStore = Boolean(process.windowsStore);

const isTrustedUrl = (url) => (isDev ? new URL(url).origin === DEV_SERVER : url.split(/[?#]/)[0] === indexUrl);

let mainWindow = null;
let installingUpdate = false;

function createMainWindow() {
  mainWindow = new BrowserWindow({
    title: 'VanikKosh',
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
    const isWhatsapp = contents.session === session.fromPartition(PARTITION);
    contents.on('will-navigate', (event, url) => {
      if (!(isWhatsapp ? isWhatsappUrl(url) : isTrustedUrl(url))) event.preventDefault();
    });
    contents.on('will-prevent-unload', (event) => {
      if (isWhatsapp) {
        event.preventDefault();
        return;
      }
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

// The updater starts the installer before it quits the app, so the window must agree to close first.
function closeForUpdate() {
  const window = mainWindow;
  installingUpdate = true;
  return new Promise((resolve) => {
    window.once('closed', () => resolve(true));
    // Runs after the handler above, which prevents the event only when the user chose to leave.
    window.webContents.once('will-prevent-unload', (event) => {
      if (event.defaultPrevented) return;
      installingUpdate = false;
      resolve(false);
    });
    window.close();
  });
}

function start() {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  const databaseFile = path.join(app.getPath('userData'), LEDGER);
  const ledger = openLedger(databaseFile, { vectorLibrary: findVectorLibrary() });
  const config = createConfig(ledger);
  const model = createModel({ directory: path.join(app.getPath('userData'), 'models') });
  // Without the vector library the second model is of no use, so it is not offered.
  const embedder = ledger.learnt.canSearch && createModel({ directory: path.join(app.getPath('userData'), 'models', 'learning'), model: EMBED_MODEL, extraArguments: EMBED_ARGUMENTS });
  const models = embedder ? withLearningModel(model, embedder) : model;
  const learning = createLearning({ ledger, embedder });
  const assistant = createAssistant({ ledger, config, model, learning });
  const design = createDesign({ ledger, config, askJson: assistant.askJson, getWindow: () => mainWindow });
  const bills = createBills({ ledger, config, getLook: design.get, getWindow: () => mainWindow });
  const updates = createUpdates({
    version: app.getVersion(),
    config,
    fromStore,
    updater: process.platform === 'darwin' || fromStore ? null : require('electron-updater').autoUpdater,
    openExternal: shell.openExternal,
    prepare: async () => {
      await ledger.backupTo(`${databaseFile}.before-update-${app.getVersion()}.sqlite3`);
      if (!(await closeForUpdate())) return false;
      // Windows cannot replace the engine's files while it runs.
      models.stop();
      return true;
    },
    reopen: () => {
      installingUpdate = false;
      createMainWindow();
    },
  });
  const outbox = createOutbox({ directory: path.join(app.getPath('userData'), 'outbox'), showInFolder: (file) => shell.showItemInFolder(file) });
  const linkedFile = path.join(app.getPath('userData'), 'whatsapp-linked');
  const whatsappWeb = createWhatsappWeb({
    getSession: (partition) => session.fromPartition(partition),
    createView: (webPreferences) => new WebContentsView({ webPreferences }),
    getWindow: () => mainWindow,
    // Kept outside the ledger, because a backup opened on another computer is not linked there.
    linkedMark: {
      get: () => fs.existsSync(linkedFile),
      set: (linked) => (linked ? fs.writeFileSync(linkedFile, '') : fs.rmSync(linkedFile, { force: true })),
    },
  });
  const whatsapp = createWhatsapp({
    ledger,
    config,
    bills,
    outbox,
    web: whatsappWeb,
  });
  registerIpc(
    {
      ledger,
      config,
      accounts: createAccountsFiles({ ledger, getWindow: () => mainWindow }),
      files: createFiles({ ledger, databaseFile, getWindow: () => mainWindow }),
      whatsapp,
      whatsappWeb,
      assistant,
      bills,
      design,
      learning,
      model: models,
      updates,
      report: () => shell.openExternal(REPORT_PAGE),
    },
    isTrustedUrl,
  );
  app.on('will-quit', () => {
    models.stop();
    outbox.clear();
    ledger.close();
  });
  createMainWindow();
  if (app.isPackaged) updates.start();
  app.on('activate', () => {
    if (!mainWindow) createMainWindow();
  });
}

const ownFolder = app.commandLine.hasSwitch('user-data-dir');
// Development runs must never open the installed app's real ledger.
if (!app.isPackaged && !ownFolder) app.setPath('userData', `${app.getPath('userData')}-dev`);

// Windows deletes the usual folder of a Store app together with the app, and the ledger must outlive it.
if (fromStore) app.setPath('userData', path.join(app.getPath('home'), 'vanikkosh'));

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
    if (process.platform !== 'darwin' && !installingUpdate) app.quit();
  });
  let moveProblem = null;
  try {
    // Before Chromium opens its files, because those move too.
    if (!fromStore && !ownFolder) bringOldData(path.join(app.getPath('appData'), app.isPackaged ? OLD_FOLDER : `${OLD_FOLDER}-dev`), app.getPath('userData'));
  } catch (error) {
    moveProblem = error;
  }
  app
    .whenReady()
    .then(() => {
      if (moveProblem) throw moveProblem;
      return start();
    })
    .catch((error) => {
      console.error('Startup failed:', error);
      dialog.showErrorBox('VanikKosh could not start', error.message);
      app.exit(1);
    });
}
