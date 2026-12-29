import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createModel } from '../electron/model';

const CONTENT = Buffer.from('0123456789'.repeat(1000));
const FAKE_ENGINE = `#!${process.execPath}
const fs = require('fs');
if (process.argv.includes('--version')) process.exit(0);
fs.appendFileSync(__dirname + '/starts.jsonl', JSON.stringify({ pid: process.pid, args: process.argv.slice(2), env: process.env }) + '\\n');
if (fs.existsSync(__dirname + '/broken')) process.exit(1);
const server = require('http').createServer((request, response) => {
  const allowed = request.headers.authorization === 'Bearer ' + process.env.LLAMA_API_KEY;
  response.writeHead(allowed ? 200 : 401).end();
});
server.listen(0, '127.0.0.1', () => console.error('srv: listening on http://127.0.0.1:' + server.address().port));
`;

let directory;
let models;
let host;
let requests;
let respond;
let model;
let created;

const make = (options = {}) => {
  const item = createModel({ directory: models, model, engine: path.join(directory, 'engine'), stallMs: 2000, startMs: 5000, ...options });
  created.push(item);
  return item;
};
const file = () => path.join(models, model.file);
const saveModel = () => {
  mkdirSync(models, { recursive: true });
  writeFileSync(file(), CONTENT);
};
const savePart = (length) => {
  mkdirSync(models, { recursive: true });
  writeFileSync(`${file()}.part`, CONTENT.subarray(0, length));
};
const starts = () => readFileSync(path.join(directory, 'starts.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const isAlive = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const settled = (item) => vi.waitFor(async () => {
  const status = await item.status();
  expect(status.state).not.toBe('downloading');
  return status;
}, 5000);

const sendFile = (request, response) => {
  const from = Number(request.headers.range?.match(/\d+/)[0] ?? 0);
  response.writeHead(from ? 206 : 200).end(CONTENT.subarray(from));
};

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  directory = mkdtempSync(path.join(tmpdir(), 'vanikkosh-model-'));
  models = path.join(directory, 'models');
  writeFileSync(path.join(directory, 'engine'), FAKE_ENGINE, { mode: 0o755 });
  requests = [];
  created = [];
  respond = sendFile;
  host = createServer((request, response) => {
    requests.push(request);
    respond(request, response);
  });
  await new Promise((resolve) => host.listen(0, '127.0.0.1', resolve));
  model = { name: 'Tiny', file: 'tiny.gguf', url: `http://127.0.0.1:${host.address().port}/tiny.gguf`, size: CONTENT.length, sha256: createHash('sha256').update(CONTENT).digest('hex') };
});

afterEach(async () => {
  for (const item of created) item.stop();
  host.closeAllConnections();
  await new Promise((resolve) => host.close(resolve));
  rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  vi.restoreAllMocks();
});

test('downloads once, checks the file and reports ready', async () => {
  const item = make();
  await expect(item.status()).resolves.toEqual({ state: 'missing', name: 'Tiny', receivedBytes: 0, totalBytes: CONTENT.length });
  const [first] = await Promise.all([item.download(), item.download()]);
  expect(first.state).toBe('downloading');
  await expect(settled(item)).resolves.toMatchObject({ state: 'ready', receivedBytes: CONTENT.length });
  expect(requests).toHaveLength(1);
  expect(readFileSync(file())).toEqual(CONTENT);
  expect(existsSync(`${file()}.part`)).toBe(false);
});

test('a new model replaces the one of an earlier version only once it is complete', async () => {
  mkdirSync(models, { recursive: true });
  const old = ['old.gguf', 'older.gguf.part'].map((name) => path.join(models, name));
  for (const item of old) writeFileSync(item, 'old');
  respond = (request, response) => response.writeHead(503).end();
  const item = make();
  await item.download();
  await settled(item);
  expect(old.every((name) => existsSync(name))).toBe(true);
  respond = sendFile;
  await item.download();
  await expect(settled(item)).resolves.toMatchObject({ state: 'ready' });
  expect(old.some((name) => existsSync(name))).toBe(false);
});

test('continues a partial download', async () => {
  savePart(4000);
  const item = make();
  await expect(item.status()).resolves.toMatchObject({ state: 'missing', receivedBytes: 4000 });
  await item.download();
  await expect(settled(item)).resolves.toMatchObject({ state: 'ready' });
  expect(requests[0].headers.range).toBe('bytes=4000-');
  expect(readFileSync(file())).toEqual(CONTENT);
});

test('starts again when the host ignores the range', async () => {
  savePart(4000);
  respond = (request, response) => response.writeHead(200).end(CONTENT);
  const item = make();
  await item.download();
  await expect(settled(item)).resolves.toMatchObject({ state: 'ready' });
  expect(readFileSync(file())).toEqual(CONTENT);
});

test('keeps what arrived when the connection breaks', async () => {
  respond = (request, response) => {
    response.writeHead(200);
    response.write(CONTENT.subarray(0, 3000), () => setTimeout(() => response.destroy(), 50));
  };
  const item = make();
  await item.download();
  await expect(settled(item)).resolves.toMatchObject({ state: 'missing', receivedBytes: 3000, error: expect.stringContaining('internet connection') });
});

test.each([
  ['a damaged file', (request, response) => response.writeHead(200).end(Buffer.alloc(CONTENT.length)), 'damaged'],
  ['a longer file', (request, response) => response.writeHead(200).end(Buffer.alloc(CONTENT.length * 2)), 'damaged'],
  ['a server error', (request, response) => response.writeHead(503).end(), '(503)'],
])('refuses %s', async (_name, reply, expected) => {
  respond = reply;
  const item = make();
  await item.download();
  await expect(settled(item)).resolves.toMatchObject({ state: 'missing', receivedBytes: 0, error: expect.stringContaining(expected) });
  expect(existsSync(file())).toBe(false);
});

test('gives up on a silent host', async () => {
  respond = () => {};
  const item = make({ stallMs: 100 });
  await item.download();
  await expect(settled(item)).resolves.toMatchObject({ state: 'missing', error: expect.stringContaining('The download stopped') });
});

test('checks the free disk space before downloading', async () => {
  const { bavail, bsize } = statfsSync(directory);
  model.size = bavail * bsize;
  const item = make();
  await item.download();
  await expect(settled(item)).resolves.toMatchObject({ state: 'missing', error: expect.stringContaining('Not enough free disk space') });
  expect(requests).toHaveLength(0);
});

test('cancel stops the download and deletes the partial file', async () => {
  respond = (request, response) => response.writeHead(200).write(CONTENT.subarray(0, 3000));
  const item = make();
  await item.download();
  await vi.waitFor(async () => expect((await item.status()).receivedBytes).toBe(3000));
  await expect(item.cancel()).resolves.toEqual({ state: 'missing', name: 'Tiny', receivedBytes: 0, totalBytes: CONTENT.length });
  expect(existsSync(`${file()}.part`)).toBe(false);
});

test('an engine that cannot run is reported before any download', async () => {
  writeFileSync(path.join(directory, 'engine'), '#!/bin/sh\nexit 1\n');
  for (const item of [make(), make({ engine: null }), make({ engine: path.join(directory, 'none') })]) {
    await expect(item.download()).resolves.toMatchObject({ state: 'unsupported', error: expect.stringContaining('cannot run on this computer') });
    await expect(item.start()).rejects.toThrow('Choose another server');
  }
  expect(requests).toHaveLength(0);
});

test('starts one private engine and reuses it', async () => {
  saveModel();
  vi.stubEnv('LLAMA_ARG_TOOLS', 'all');
  const item = make();
  const [first, second] = await Promise.all([item.start(), item.start()]);
  expect(second).toBe(first);
  expect(first).toMatchObject({ url: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/v1$/), model: 'Tiny' });
  expect((await fetch(first.url)).status).toBe(401);
  expect((await fetch(first.url, { headers: { Authorization: `Bearer ${first.key}` } })).status).toBe(200);
  const [{ args, env, pid }, ...others] = starts();
  expect(others).toEqual([]);
  expect(args).toEqual(expect.arrayContaining([file(), '127.0.0.1']));
  expect(args.join(' ')).not.toContain(first.key);
  expect(env).not.toHaveProperty('LLAMA_ARG_TOOLS');
  item.stop();
  await vi.waitFor(() => expect(isAlive(pid)).toBe(false));
  vi.unstubAllEnvs();
});

test('starts a new engine after a crash', async () => {
  saveModel();
  const item = make();
  const first = await item.start();
  process.kill(starts()[0].pid, 'SIGKILL');
  await vi.waitFor(async () => expect((await item.start()).key).not.toBe(first.key));
  expect(starts()).toHaveLength(2);
});

test('explains an engine that stops while starting, and tries again next time', async () => {
  saveModel();
  writeFileSync(path.join(directory, 'broken'), '');
  const item = make();
  await expect(item.start()).rejects.toThrow('could not start');
  rmSync(path.join(directory, 'broken'));
  await expect(item.start()).resolves.toMatchObject({ model: 'Tiny' });
});

test('a damaged model file of the right size is deleted when the engine fails', async () => {
  saveModel();
  writeFileSync(file(), Buffer.alloc(CONTENT.length));
  writeFileSync(path.join(directory, 'broken'), '');
  const item = make();
  await expect(item.start()).rejects.toThrow('was damaged and has been deleted');
  expect(await item.status()).toMatchObject({ state: 'missing' });
});

test.skipIf(process.platform === 'win32')('an engine left behind by a crash is stopped, but no other program is', async () => {
  saveModel();
  const crashed = make();
  await crashed.start();
  const [{ pid }] = starts();
  make();
  await vi.waitFor(() => expect(isAlive(pid)).toBe(false), 5000);
  writeFileSync(path.join(models, 'engine.pid'), String(process.pid));
  make();
  expect(existsSync(path.join(models, 'engine.pid'))).toBe(false);
});

test('remove stops the engine and deletes the model', async () => {
  saveModel();
  const item = make();
  await item.start();
  await expect(item.remove()).resolves.toMatchObject({ state: 'missing', receivedBytes: 0 });
  expect(isAlive(starts()[0].pid)).toBe(false);
  expect(existsSync(models)).toBe(false);
  await expect(item.start()).rejects.toThrow('Download the built-in model first');
});
