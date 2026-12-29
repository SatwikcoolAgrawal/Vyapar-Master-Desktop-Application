const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');

const run = promisify(execFile);
const LIMITS = { timeout: 10000, windowsHide: true };

// Electron's clipboard cannot hold a file, so the system's own tools put it there.
const COPY = {
  darwin: (file) => run('/usr/bin/osascript', ['-e', 'on run {pdf}', '-e', 'set the clipboard to POSIX file pdf', '-e', 'end run', file], LIMITS),
  win32: (file) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -LiteralPath $env:VYAPAR_FILE'], { ...LIMITS, env: { ...process.env, VYAPAR_FILE: file } }),
};

// Holds the one PDF that is on its way to WhatsApp, because a pasted file must exist on disk.
function createOutbox({ directory, showInFolder, copy = COPY[process.platform] }) {
  let current = null;

  function clear() {
    current = null;
    fs.rmSync(directory, { recursive: true, force: true });
  }

  function put({ fileName, data }) {
    clear();
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const file = path.join(directory, fileName);
    fs.writeFileSync(file, data, { mode: 0o600 });
    current = file;
  }

  async function copyFile() {
    if (!copy) return false;
    try {
      await copy(current);
      return true;
    } catch (error) {
      console.error('The PDF was not copied:', error.message);
      return false;
    }
  }

  function show() {
    if (!current) throw new Error('This PDF is not ready any more. Click Send on WhatsApp again.');
    showInFolder(current);
  }

  clear();
  return { put, copyFile, show, clear };
}

module.exports = { createOutbox };
