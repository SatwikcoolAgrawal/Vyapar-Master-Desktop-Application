const { contextBridge, ipcRenderer } = require('electron');

const METHODS = {
  parties: ['list', 'statement', 'save', 'remove'],
  products: ['list', 'save', 'remove'],
  entries: ['list', 'get', 'save', 'preview', 'create', 'remove'],
  payments: ['add', 'split', 'settle', 'remove'],
  reports: ['dashboard', 'analytics'],
  accounts: ['view', 'savePdf', 'saveExcel', 'saveReturn', 'answer'],
  files: ['exportCsv', 'backup', 'chooseBackup', 'restore', 'databaseCopy', 'exportExcel', 'saveTemplate', 'chooseImport', 'importExcel', 'exportTally'],
  settings: ['get', 'save'],
  bills: ['save'],
  design: ['get', 'save', 'chooseLogo', 'preview', 'saveSample', 'suggest'],
  whatsapp: ['status', 'preview', 'send', 'open', 'deliver', 'addPdf', 'link', 'page', 'place', 'isLinked', 'unlink'],
  assistant: ['ask', 'prepare'],
  learning: ['remember', 'reject', 'forgetName', 'list', 'remove', 'forget'],
  model: ['status', 'download', 'cancel', 'remove'],
  updates: ['status', 'install', 'openPage'],
  app: ['info', 'report'],
};

const call = (channel) => async (payload) => {
  const result = await ipcRenderer.invoke(channel, payload);
  if (!result.ok) throw new Error(result.error);
  return result.data;
};

const api = Object.fromEntries(
  Object.entries(METHODS).map(([group, names]) => [group, Object.fromEntries(names.map((name) => [name, call(`${group}:${name}`)]))]),
);

contextBridge.exposeInMainWorld('UserAPI', api);
