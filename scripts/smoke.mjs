// Starts a packaged app, from dist/ or from a given path, and fails unless it opens its database, shows a page and has a working assistant engine.
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';

const { EMBED_MODEL, MODEL } = createRequire(import.meta.url)('../electron/model.js');

const PORT = 9339;
const MINUTE = 60000;
// The heading proves the page rendered, and the list proves it can read the database.
const PAGE_WORKS = "Boolean(document.querySelector('h1')) && UserAPI.parties.list().then(Array.isArray)";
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
const DEBTOR = 'Meera Textiles';
const DEBT_PAISE = 4821735;
const DEBT = '48,217.35';

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    // A folder that keeps the model between runs, because it is a large download.
    assistant: { type: 'string' },
    // Needs India as the region on macOS and Windows. Linux takes it from --lang.
    dates: { type: 'boolean' },
  },
});

async function until(what, limitMs, attempt) {
  const end = Date.now() + limitMs;
  while (Date.now() < end) {
    const result = await attempt();
    if (result) return result;
    await sleep(500);
  }
  throw new Error(`Gave up waiting for ${what}`);
}

async function connect() {
  const targets = await fetch(`http://127.0.0.1:${PORT}/json`).then((response) => response.json(), () => []);
  const page = targets.find(({ type }) => type === 'page');
  if (!page) return null;
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  const waiting = new Map();
  let lastId = 0;
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    const settle = waiting.get(id);
    waiting.delete(id);
    // Events of the page have no id.
    if (typeof settle === 'function') settle({ result, error });
  };
  socket.onclose = () => waiting.forEach((settle) => settle({ error: { message: 'The app closed the connection' } }));
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('The app refused the connection'));
  });

  async function send(method, params = {}) {
    const id = ++lastId;
    const { result, error } = await new Promise((resolve) => {
      waiting.set(id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    });
    if (error) throw new Error(`${method}: ${error.message}`);
    return result;
  }

  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  const call = (method, input) => evaluate(`UserAPI.${method}(${input === undefined ? '' : JSON.stringify(input)})`);
  return { send, evaluate, call };
}

// React only notices a value that is set the way the browser sets it.
const fill = (selector, position, value) => `(() => {
  const box = document.querySelectorAll('${selector}')[${position}];
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value').set.call(box, '${value}');
  box.dispatchEvent(new Event('${selector}' === 'form select' ? 'change' : 'input', { bubbles: true }));
})()`;

// Saved through the form, because the order of day and month in a date box depends on the computer.
async function checkDates({ send, evaluate, call }, { partyId, productId }) {
  await evaluate("document.querySelector('nav a[href=\"/form\"]').click()");
  await until('the entry form', MINUTE, () => evaluate("document.querySelectorAll('form select').length === 2"));
  await evaluate(fill('form select', 0, partyId));
  await evaluate(fill('form select', 1, productId));
  await evaluate(fill('form input[type=number]', 0, 7));
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const typed = "document.querySelector('form input[type=date]')";
  const today = await evaluate(`${typed}.value`);
  // Keys are lost while a window is still opening, so the first try can leave the date as it was.
  await until('the typed date', MINUTE, async () => {
    await evaluate(`${typed}.blur(); ${typed}.focus()`);
    for (const key of '05042026') {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, text: key });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key });
    }
    return (await evaluate(`${typed}.value`)) !== today;
  });
  await evaluate("document.querySelector('form').requestSubmit()");
  const saved = await until('the entry to be saved', MINUTE, async () => (await call('entries.list')).rows.find(({ items }) => items[0].quantity === 7));
  if (saved.orderDate !== '2026-04-05') throw new Error(`05/04/2026 typed in a date box was saved as ${saved.orderDate}, not as 5 April 2026`);
  console.log('A typed date is saved as day, month, year');
}

async function setUpBusiness({ evaluate, call }) {
  const press = (title, label) =>
    until(`"${title}"`, MINUTE, () =>
      evaluate(`(() => {
        const button = [...document.querySelectorAll('button')].find(({ textContent }) => textContent.trim() === '${label}');
        if (document.querySelector('h1')?.textContent !== '${title}' || !button || button.disabled) return false;
        button.click();
        return true;
      })()`),
    );
  await until('the setup page', MINUTE, () => evaluate("Boolean(document.querySelector('[name=businessName]'))"));
  await evaluate(fill('[name=businessName]', 0, 'Shree Stores'));
  await press('Set up your business', 'Continue');
  await press('Are you registered for GST?', 'Continue');
  await press('How do customers pay you?', 'Continue');
  await press('Your ledger is ready', 'Go to Home');
  await until('the dashboard', MINUTE, () => evaluate("Boolean(document.querySelector('nav a'))"));
  const { businessName, setup } = await call('settings.get');
  if (businessName !== 'Shree Stores' || setup !== 'done') throw new Error('The setup was not saved');
  console.log('The first setup works');
}

async function seed({ call }) {
  const party = await call('parties.save', { name: DEBTOR });
  const product = await call('products.save', { name: 'Cotton cloth', unit: 'm', unitPricePaise: DEBT_PAISE });
  await call('entries.save', { type: 'sale', partyId: party.id, items: [{ productId: product.id, quantity: 1, unitPricePaise: DEBT_PAISE }], orderDate: '2026-01-10' });
  return { partyId: party.id, productId: product.id };
}

async function checkAssistant({ call }, userData) {
  const files = [
    [path.join(options.assistant, MODEL.file), path.join(userData, 'models', MODEL.file)],
    [path.join(options.assistant, EMBED_MODEL.file), path.join(userData, 'models', 'learning', EMBED_MODEL.file)],
  ];
  for (const [cached, modelFile] of files) {
    if (!existsSync(cached)) continue;
    // As an unfinished download, so the app still checks the hash itself.
    mkdirSync(path.dirname(modelFile), { recursive: true });
    copyFileSync(cached, `${modelFile}.part`);
  }
  await call('model.download');
  await until('the models', 20 * MINUTE, async () => {
    const { state, error, learning } = await call('model.status');
    if (error || learning?.error) throw new Error(`Model: ${error ?? learning.error}`);
    // The app only offers the second model when its vector library loads.
    if (state === 'ready' && !learning) throw new Error('The vector library does not load');
    return state === 'ready' && learning.state === 'ready';
  });
  for (const [cached, modelFile] of files) {
    if (existsSync(cached)) continue;
    mkdirSync(options.assistant, { recursive: true });
    copyFileSync(modelFile, cached);
  }

  const asked = Date.now();
  const answer = await call('assistant.ask', { messages: [{ role: 'user', content: `How much does ${DEBTOR} owe me?` }] });
  console.log(`The assistant answered in ${Math.round((Date.now() - asked) / 1000)} s:`, JSON.stringify(answer));
  if (!JSON.stringify(answer).includes(DEBT)) throw new Error(`The answer does not have the ledger figure ${DEBT}`);

  const bills = async () => (await call('entries.list')).count;
  const before = await bills();
  const words = `Make a bill for ${DEBTOR}, 3 Cotton cloth at 200`;
  const { card, reply, request } = await call('assistant.ask', { messages: [{ role: 'user', content: words }] });
  if (card?.kind !== 'bill' || card.draft.totalPaise !== 60000) throw new Error(`The assistant did not prepare the bill: ${reply}`);
  if ((await bills()) !== before) throw new Error('The assistant saved a bill before the owner clicked');
  await call('entries.create', card.draft);
  if ((await bills()) !== before + 1) throw new Error('The bill from the assistant was not saved');
  console.log('The assistant prepared a bill, and it was saved');

  await call('learning.remember', { words, request });
  const ledger = new DatabaseSync(path.join(userData, 'vyapar.sqlite3'), { readOnly: true });
  const learnt = ledger.prepare('select words, length(vector) as bytes from learnt_requests').all();
  ledger.close();
  if (learnt.length !== 1 || learnt[0].bytes !== 3072) throw new Error(`The request was not learnt: ${JSON.stringify(learnt)}`);
  const again = await call('assistant.ask', { messages: [{ role: 'user', content: `Make a bill for ${DEBTOR}, 4 Cotton cloth at 200` }] });
  if (again.card?.draft?.totalPaise !== 80000) throw new Error(`The assistant did not prepare the bill after learning: ${again.reply}`);
  console.log('The assistant learnt the request, and used it');
}

const [folder, file] = LAYOUTS[process.platform];
const executable = path.resolve(positionals[0] ?? path.join('dist', folder, file));
if (!existsSync(executable)) throw new Error(`${executable} is missing. Found: ${readdirSync(path.dirname(path.dirname(executable))).join(', ')}`);
execFileSync(path.join(path.dirname(executable), ENGINES[process.platform]), ['--version'], { stdio: 'inherit', timeout: MINUTE });

const userData = mkdtempSync(path.join(tmpdir(), 'vyapar-smoke-'));
// Only an installed app has the rights that the Linux sandbox needs.
const sandbox = process.platform === 'linux' && !positionals[0] ? ['--no-sandbox'] : [];
const app = spawn(executable, [`--user-data-dir=${userData}`, `--remote-debugging-port=${PORT}`, ...sandbox, '--lang=en-IN'], { stdio: 'inherit' });
const exited = new Promise((resolve) => app.once('exit', resolve));
let page;
try {
  // The first start on the Intel runner of GitHub can take more than a minute.
  page = await until('the app to start', 4 * MINUTE, async () => {
    if (app.exitCode !== null) throw new Error(`The app stopped with code ${app.exitCode}`);
    const connection = existsSync(path.join(userData, 'vyapar.sqlite3')) && (await connect().catch(() => null));
    return connection && (await connection.evaluate(PAGE_WORKS).catch(() => false)) && connection;
  });
  await setUpBusiness(page);
  const ids = await seed(page);
  if (options.assistant) await checkAssistant(page, userData);
  if (options.dates) await checkDates(page, ids);
} finally {
  // On Windows a kill gives the app no chance to stop its engine, which would keep the model file open.
  if (process.platform === 'win32') page?.evaluate('window.close()').catch(() => {});
  else app.kill();
  if ((await Promise.race([exited, sleep(15000, 'still running', { ref: false })])) === 'still running') app.kill('SIGKILL');
  await exited;
  rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
console.log(`${executable} works`);
