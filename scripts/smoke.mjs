// Starts each packaged app that this computer can run and fails unless it opens its database and shows a page.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const dist = process.argv[2] ?? 'dist';
const PORT = 9339;
const LAYOUTS = {
  darwin: [process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'vyapar-master.app/Contents/MacOS/vyapar-master'],
  win32: ['win-unpacked', 'vyapar-master.exe'],
  linux: ['linux-unpacked', 'vyapar-master'],
};

async function pageReady() {
  const targets = await fetch(`http://127.0.0.1:${PORT}/json`).then((response) => response.json(), () => []);
  return targets.some(({ type, title }) => type === 'page' && title === 'Vyapar Master');
}

const executable = path.join(dist, ...LAYOUTS[process.platform]);
if (!existsSync(executable)) throw new Error(`${executable} is missing. Found: ${readdirSync(dist).join(', ')}`);

const userData = mkdtempSync(path.join(tmpdir(), 'vyapar-smoke-'));
const app = spawn(executable, [`--user-data-dir=${userData}`, `--remote-debugging-port=${PORT}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { stdio: 'inherit' });
const exited = new Promise((resolve) => app.once('exit', resolve));
let ready = false;
for (let attempt = 0; attempt < 60 && !ready && app.exitCode === null; attempt += 1) {
  await sleep(500);
  ready = existsSync(path.join(userData, 'vyapar.sqlite3')) && (await pageReady());
}
app.kill();
await exited;
rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
if (!ready) throw new Error('The packaged app did not start');
console.log(`${executable} starts`);
