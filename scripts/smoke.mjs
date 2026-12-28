// Starts each packaged app that this computer can run and fails unless it opens its database, shows a page and has a working assistant engine.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const dist = process.argv[2] ?? 'dist';
const PORT = 9339;
// The menu proves the page rendered, and the list proves it can read the database.
const PAGE_WORKS = "Boolean(document.querySelector('nav a')) && UserAPI.parties.list().then(Array.isArray)";
const LAYOUTS = {
  darwin: [process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'vyapar-master.app/Contents/MacOS/vyapar-master'],
  win32: ['win-unpacked', 'vyapar-master.exe'],
  linux: ['linux-unpacked', 'vyapar-master'],
};
const ENGINES = {
  darwin: '../Resources/engine/llama-server',
  win32: 'resources/engine/llama-server.exe',
  linux: 'resources/engine/llama-server',
};

async function pageReady() {
  const targets = await fetch(`http://127.0.0.1:${PORT}/json`).then((response) => response.json(), () => []);
  const page = targets.find(({ type }) => type === 'page');
  if (!page) return false;
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  const reply = new Promise((resolve) => {
    socket.onmessage = ({ data }) => resolve(JSON.parse(data).result?.result?.value === true);
    socket.onerror = () => resolve(false);
    socket.onclose = () => resolve(false);
  });
  socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: PAGE_WORKS, awaitPromise: true } }));
  const works = await Promise.race([reply, sleep(3000, false)]);
  socket.close();
  return works;
}

const executable = path.join(dist, ...LAYOUTS[process.platform]);
if (!existsSync(executable)) throw new Error(`${executable} is missing. Found: ${readdirSync(dist).join(', ')}`);
execFileSync(path.join(path.dirname(executable), ENGINES[process.platform]), ['--version'], { stdio: 'inherit', timeout: 60000 });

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
console.log(`${executable} and its assistant engine start`);
