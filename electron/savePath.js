const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, dialog } = require('electron');

const CLOUD_NAMES = [
  [/^OneDrive($| ?-)/i, 'OneDrive'],
  // A business account puts its own name in front, such as "Acme Dropbox".
  [/(^| )Dropbox($| \(|-)/i, 'Dropbox'],
  [/^(Google ?Drive($|-)|My Drive$|मेरी ड्राइव$|Shared drives$)/i, 'Google Drive'],
  [/^iCloud ?Drive$/i, 'iCloud Drive'],
  [/^Box( Sync)?$/i, 'Box'],
  [/^MEGA( ?sync)?$/i, 'MEGA'],
  [/^pCloud ?Drive$/i, 'pCloud'],
  [/^Nextcloud$/i, 'Nextcloud'],
];

const inside = (folder, target) => `${target.toLowerCase()}/`.startsWith(`${folder.toLowerCase().replace(/[\\/]+$/, '')}/`);

function realFolder(folder) {
  try {
    return fs.realpathSync.native(folder);
  } catch {
    return folder;
  }
}

// The name of the service that would copy a file saved in this folder to the internet, or null.
function cloudFolder(folder, { home = os.homedir(), platform = process.platform, env = process.env, exists = fs.existsSync } = {}) {
  const slashed = (value) => value.replaceAll('\\', '/');
  const target = slashed(folder);
  const under = (...parts) => inside(slashed([home, ...parts].join('/')), target);
  if (under('Library', 'Mobile Documents')) return 'iCloud Drive';
  for (const segment of target.split('/')) {
    const found = CLOUD_NAMES.find(([pattern]) => pattern.test(segment));
    if (found) return found[1];
  }
  if ([env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].some((root) => root && inside(slashed(root), target))) return 'OneDrive';
  if (under('Library', 'CloudStorage')) return 'an online storage service';
  // macOS does not say whether iCloud takes Desktop and Documents, so having iCloud Drive at all is enough to ask.
  const icloud = platform === 'darwin' && exists(path.join(home, 'Library/Mobile Documents/com~apple~CloudDocs'));
  return icloud && (under('Documents') || under('Desktop')) ? 'iCloud Drive' : null;
}

const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');

// Gives the chosen path, or null when the owner cancels. A file without a password is never put in a cloud folder unasked.
async function askSavePath(window, { name, extension, fileName = `${name}-${stamp()}.${extension}`, unprotected, avoid }) {
  let folder = app.getPath('downloads');
  for (;;) {
    const { canceled, filePath } = await dialog.showSaveDialog(window, {
      defaultPath: path.join(folder, fileName),
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
    });
    if (canceled || !filePath) return null;
    if (avoid && path.resolve(filePath).toLowerCase().startsWith(path.resolve(avoid).toLowerCase())) {
      throw new Error('Choose a different file, this one is the live database');
    }
    const service = unprotected && cloudFolder(realFolder(path.dirname(filePath)));
    if (!service) return filePath;
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning',
      message: `This folder may be copied to the internet by ${service}`,
      detail: 'This file has no password. Anyone who gets it can read your customers, bills and payments.',
      buttons: ['Choose another folder', 'Save here anyway', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
    });
    if (response === 1) return filePath;
    if (response === 2) return null;
    folder = app.getPath('downloads');
  }
}

// The data goes to a new file beside the target, which takes its name only when it is complete. An older file stays until then.
async function writeSafely(target, data, verify) {
  const part = `${target}.${crypto.randomBytes(6).toString('hex')}.part`;
  try {
    const file = await fs.promises.open(part, 'wx', 0o600);
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    await verify?.(await fs.promises.readFile(part));
    await fs.promises.rename(part, target);
  } catch (error) {
    await fs.promises.rm(part, { force: true });
    throw new Error('The file was not saved. Check that the disk has space and that you may save in that folder, then try again.', { cause: error });
  }
}

module.exports = { askSavePath, writeSafely, cloudFolder };
