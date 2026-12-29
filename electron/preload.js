const { contextBridge, ipcRenderer } = require('electron');

const METHODS = {
  parties: ['list', 'statement', 'save', 'remove'],
  products: ['list', 'save', 'remove'],
  entries: ['list', 'get', 'save', 'preview', 'create', 'remove'],
  payments: ['add', 'split', 'settle', 'remove'],
  reports: ['dashboard', 'analytics'],
  files: ['exportCsv', 'backup', 'restore'],
  settings: ['get', 'save'],
  bills: ['save'],
  design: ['get', 'save', 'chooseLogo', 'preview', 'saveSample', 'suggest'],
  whatsapp: ['status', 'preview', 'send'],
  assistant: ['ask', 'prepare'],
  learning: ['remember', 'reject', 'forgetName', 'list', 'remove', 'forget'],
  model: ['status', 'download', 'cancel', 'remove'],
  updates: ['status', 'install', 'openPage'],
  app: ['info'],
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
