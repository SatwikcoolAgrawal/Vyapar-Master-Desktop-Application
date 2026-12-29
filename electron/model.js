const { execFile, execFileSync, spawn } = require('child_process');
const { createHash, randomBytes } = require('crypto');
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');

const MODEL = {
  name: 'Qwen3.5 4B',
  file: 'Qwen3.5-4B-Q4_K_S.gguf',
  url: 'https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/Qwen3.5-4B-Q4_K_S.gguf',
  size: 2590430368,
  sha256: '27caeb0e4b999d92ce0a9fdbdd1a7ba5112908d9de125645883732274be2ea77',
};

// Turns words into numbers, so that earlier requests can be found by what they mean.
const EMBED_MODEL = {
  name: 'EmbeddingGemma 2',
  file: 'embeddinggemma-2-Q8_0.gguf',
  url: 'https://huggingface.co/ggml-org/embeddinggemma-2-GGUF/resolve/6ea3e3a309d12a4779cfda98b8c19800d2d5da71/embeddinggemma-2-Q8_0.gguf',
  size: 309855456,
  sha256: '2188ac1deca4b77dffefd603c2776a9d76d9d74ec01841392982ebb840b09135',
};
const EMBED_ARGUMENTS = ['--embeddings', '--ctx-size', '2048', '--ubatch-size', '2048'];

const EXECUTABLE = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
const OS_NAMES = { darwin: 'mac', win32: 'win', linux: 'linux' };
const ENGINE_FOLDERS = [
  path.join(process.resourcesPath ?? '', 'engine'),
  path.join(__dirname, '../engine', `${OS_NAMES[process.platform]}-${process.arch}`),
];
const SPARE_BYTES = 500 * 1024 * 1024;
const LISTENING = /listening on (http:\/\/127\.0\.0\.1:\d+)/;
const UNSUPPORTED = 'The built-in assistant cannot run on this computer.';

const findInEngine = (name) => ENGINE_FOLDERS.map((folder) => path.join(folder, name)).find((file) => fs.existsSync(file));
const findEngine = () => findInEngine(EXECUTABLE);
const findVectorLibrary = () => findInEngine(`vector.${{ darwin: 'dylib', win32: 'dll', linux: 'so' }[process.platform]}`);

// LLAMA_ variables set on this computer could turn on the engine's file and shell tools.
const engineEnv = (extra) => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(LLAMA|GGML|HF)_/i.test(name))),
  ...extra,
});

const engineArguments = (modelFile, extra) => [
  ...['--model', modelFile],
  ...['--host', '127.0.0.1', '--port', '0'],
  ...['--ctx-size', '8192', '--parallel', '1', '--cache-ram', '0'],
  ...['--reasoning', 'off', '--sleep-idle-seconds', '300'],
  ...['--temp', '0', '--predict', '1024'],
  ...['--offline', '--no-ui', '--no-slots'],
  ...extra,
];

async function hashFile(file, signal) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file, { signal })) hash.update(chunk);
  return hash.digest('hex');
}

function commandOf(pid) {
  const [program, ...list] = process.platform === 'win32' ? ['tasklist', '/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'] : ['ps', '-ww', '-o', 'command=', '-p', String(pid)];
  try {
    return execFileSync(program, list, { encoding: 'utf8', timeout: 10000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return '';
  }
}

const sizeOf = (file) => fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;

function createModel({ directory, model = MODEL, engine = findEngine(), stallMs = 60000, startMs = 180000, extraArguments = [] }) {
  const modelFile = path.join(directory, model.file);
  const partFile = `${modelFile}.part`;
  const pidFile = path.join(directory, 'engine.pid');
  let supported = null;
  let transfer = null;
  let downloadError = null;
  let server = null;
  let child = null;

  // A crash or a forced quit leaves the engine running, and it holds gigabytes of memory.
  function stopLeftover() {
    if (!fs.existsSync(pidFile)) return;
    const pid = Number(fs.readFileSync(pidFile, 'utf8'));
    // The number may belong to another program by now.
    const isOurs = pid > 1 && commandOf(pid).includes(process.platform === 'win32' ? EXECUTABLE : modelFile);
    if (isOurs) process.kill(pid, 'SIGKILL');
    fs.rmSync(pidFile, { force: true });
  }

  // Running it once finds a missing system library before the user downloads gigabytes.
  function canRun() {
    supported ??= engine
      ? promisify(execFile)(engine, ['--version'], { timeout: 60000, windowsHide: true, env: engineEnv() }).then(
          () => true,
          (error) => {
            console.error('The assistant engine does not run:', error.code ?? error.signal);
            return false;
          },
        )
      : Promise.resolve(false);
    return supported;
  }

  const isDownloaded = () => sizeOf(modelFile) === model.size;

  async function status() {
    const base = { name: model.name, totalBytes: model.size, receivedBytes: 0 };
    if (!(await canRun())) return { ...base, state: 'unsupported', error: UNSUPPORTED };
    if (transfer) return { ...base, state: 'downloading', receivedBytes: transfer.received };
    if (isDownloaded()) return { ...base, state: 'ready', receivedBytes: model.size };
    return { ...base, state: 'missing', receivedBytes: sizeOf(partFile), ...(downloadError && { error: downloadError }) };
  }

  async function assertSpace(needed) {
    const { bavail, bsize } = await fs.promises.statfs(directory);
    if (bavail * bsize >= needed + SPARE_BYTES) return;
    throw new Error(`Not enough free disk space. The download needs ${((needed + SPARE_BYTES) / 1e9).toFixed(1)} GB free.`);
  }

  async function receive(task) {
    const { signal } = task.controller;
    if (sizeOf(partFile) > model.size) fs.rmSync(partFile);
    const existing = sizeOf(partFile);
    task.received = existing;
    await assertSpace(model.size - existing);
    if (existing === model.size) return;
    const stalled = setTimeout(() => task.controller.abort(new Error('The download stopped. Check the internet connection and try again.')), stallMs);
    try {
      const response = await fetch(model.url, { signal, headers: existing ? { Range: `bytes=${existing}-` } : {} });
      if (!response.ok) throw new Error(`The download server returned an error (${response.status}). Try again later.`);
      const resumed = response.status === 206;
      if (!resumed) task.received = 0;
      const file = await fs.promises.open(partFile, resumed ? 'a' : 'w');
      try {
        for await (const chunk of response.body) {
          stalled.refresh();
          task.received += chunk.length;
          if (task.received > model.size) break;
          await file.write(chunk);
        }
      } finally {
        await file.close();
      }
    } finally {
      clearTimeout(stalled);
    }
  }

  async function fetchModel(task) {
    const { signal } = task.controller;
    await fs.promises.mkdir(directory, { recursive: true });
    await receive(task);
    if ((await hashFile(partFile, signal)) !== model.sha256) {
      fs.rmSync(partFile);
      throw new Error('The downloaded file is damaged. Try again.');
    }
    signal.throwIfAborted();
    fs.renameSync(partFile, modelFile);
    // Models of earlier versions of the app are of no use any more.
    for (const file of fs.readdirSync(directory)) if (/\.gguf(\.part)?$/.test(file) && file !== model.file) fs.rmSync(path.join(directory, file), { force: true });
  }

  const describe = (error, { signal }) => {
    if (signal.aborted) return signal.reason.message;
    if (error instanceof TypeError) return 'The download failed. Check the internet connection and try again. It continues where it stopped.';
    return error.message;
  };

  async function download() {
    if (transfer || isDownloaded() || !(await canRun())) return status();
    // Checked again because the engine check above can let a second click in.
    if (transfer) return status();
    const task = { controller: new AbortController(), received: 0 };
    transfer = task;
    downloadError = null;
    task.finished = fetchModel(task)
      .catch((error) => {
        downloadError = describe(error, task.controller);
        console.error('Model download failed:', downloadError);
      })
      .finally(() => {
        transfer = null;
      });
    return status();
  }

  async function cancel() {
    if (transfer) {
      const { controller, finished } = transfer;
      controller.abort(new Error('cancelled'));
      await finished;
      downloadError = null;
    }
    if (!isDownloaded()) fs.rmSync(partFile, { force: true });
    return status();
  }

  function stop() {
    transfer?.controller.abort(new Error('The download was interrupted. It continues where it stopped.'));
    child?.kill('SIGKILL');
  }

  async function remove() {
    await cancel();
    const running = child;
    stop();
    // Windows cannot delete the model while the engine still has it open.
    if (running && running.exitCode === null && running.signalCode === null) await new Promise((resolve) => running.once('close', resolve));
    await fs.promises.rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    return status();
  }

  function launch() {
    const key = randomBytes(32).toString('hex');
    const started = spawn(engine, engineArguments(modelFile, extraArguments), { env: engineEnv({ LLAMA_API_KEY: key }), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    child = started;
    if (started.pid) fs.writeFileSync(pidFile, String(started.pid));
    // app.exit() during a restore skips the quit events, and the engine must not outlive the app.
    const killOnExit = () => started.kill('SIGKILL');
    process.once('exit', killOnExit);

    return new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => started.kill('SIGKILL'), startMs);
      const read = (chunk) => {
        if (output === null) return;
        output = (output + chunk).slice(-4000);
        const address = output.match(LISTENING);
        if (!address) return;
        // The engine prints its address only once the model is loaded.
        clearTimeout(timer);
        output = null;
        resolve({ url: `${address[1]}/v1`, key, model: model.name });
      };
      started.stdout.on('data', read);
      started.stderr.on('data', read);
      const ended = (reason) => {
        clearTimeout(timer);
        process.removeListener('exit', killOnExit);
        if (child === started) {
          child = null;
          server = null;
          fs.rmSync(pidFile, { force: true });
        }
        if (output !== null) console.error(`The assistant engine did not start (${reason}):`, output);
        reject(new Error('The built-in assistant could not start. Close other apps to free memory and try again.'));
      };
      started.once('error', (error) => ended(error.code));
      started.once('close', (code, signal) => ended(signal ?? code));
    });
  }

  async function launchChecked() {
    try {
      return await launch();
    } catch (error) {
      const actual = await hashFile(modelFile).catch(() => null);
      if (actual === null || actual === model.sha256) throw error;
      fs.rmSync(modelFile, { force: true });
      throw new Error('The model file was damaged and has been deleted. Open the Assistant page again to download it.');
    }
  }

  async function start() {
    if (server) return server;
    if (!(await canRun())) throw new Error(`${UNSUPPORTED} Choose another server in Settings.`);
    if (!isDownloaded()) throw new Error('Download the built-in model first. Open the Assistant page to start.');
    server ??= launchChecked();
    return server;
  }

  stopLeftover();
  return { status, download, cancel, remove, start, stop };
}

// The window sees one download for both models. The assistant is ready without the second one.
function withLearningModel(main, extra) {
  async function status() {
    const [first, second] = await Promise.all([main.status(), extra.status()]);
    if (first.state === 'unsupported') return first;
    if (first.state === 'ready') return { ...first, learning: second };
    const busy = [first, second].some(({ state }) => state === 'downloading');
    return {
      ...first,
      state: busy ? 'downloading' : first.state,
      totalBytes: first.totalBytes + second.totalBytes,
      receivedBytes: first.receivedBytes + second.receivedBytes,
      learning: second,
    };
  }

  const both = async (action) => {
    await Promise.all([action(extra), action(main)]);
    return status();
  };

  return {
    status,
    download: () => both((model) => model.download()),
    cancel: () => both((model) => model.cancel()),
    // The second model is inside the folder of the first, so its engine has to be gone before that folder is deleted.
    async remove() {
      await extra.remove();
      await main.remove();
      return status();
    },
    stop() {
      main.stop();
      extra.stop();
    },
  };
}

module.exports = { createModel, findVectorLibrary, withLearningModel, EMBED_ARGUMENTS, EMBED_MODEL, MODEL };
