// Puts the pinned llama.cpp server in engine/<os>-<arch>. Runs before packaging, or by hand for development.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The newest llama.cpp release that still has a build for Intel Macs. Check for mac-x64 before moving to a later one.
const RELEASE = 'b13171';
const LIBRARIES = ['llama-server-impl', 'llama-common', 'llama', 'mtmd', 'ggml', 'ggml-base'];
const macFiles = (...backends) => ['llama-server', ...[...LIBRARIES, 'ggml-cpu', 'ggml-blas', 'ggml-rpc', ...backends].map((name) => (name.endsWith('impl') ? `lib${name}.dylib` : `lib${name}.1.dylib`))];

const TARGETS = {
  'mac-arm64': {
    asset: `llama-${RELEASE}-bin-macos-arm64.tar.gz`,
    sha256: '2aabc6be47f7287c30c734c6af2118a765b8e1db17bde84af3a34c134561d84b',
    files: macFiles('ggml-metal'),
  },
  'mac-x64': {
    asset: `llama-${RELEASE}-bin-macos-x64.tar.gz`,
    sha256: 'bae9cd399cb4d676a85c736edbc7c0ef4e186a5be615efd0b8d17bdaaff04b86',
    files: macFiles(),
  },
  'linux-x64': {
    asset: `llama-${RELEASE}-bin-ubuntu-x64.tar.gz`,
    sha256: '9dfd06783e12d2d03db426fa77497f380acea847b8b3ce1c24b9d6b11b401e9b',
    files: ['llama-server', ...LIBRARIES.map((name) => (name.endsWith('impl') ? `lib${name}.so` : `lib${name}.so.1`)), /^libggml-cpu-.*\.so$/],
  },
  'win-x64': {
    asset: `llama-${RELEASE}-bin-win-cpu-x64.zip`,
    sha256: '5d91f747a77f5418ba825ec7f6b7a51c31fdbada720a51ad6ba3c3982525fbef',
    files: ['llama-server.exe', ...LIBRARIES.map((name) => `${name}.dll`), 'libomp.dll', /^ggml-cpu-.*\.dll$/, 'LICENSE-LLVM-OpenMP'],
    // Not part of every Windows installation, and Microsoft allows shipping them beside the program.
    systemFiles: ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'],
  },
};

// The vector search that the assistant's learning uses, a library that the app loads into its database.
const VECTOR_RELEASE = '1.2.0';
const vector = (platform, sha256, file) => ({ asset: `vector-${platform}-${VECTOR_RELEASE}.tar.gz`, sha256, file });
const VECTORS = {
  'mac-arm64': vector('macos-arm64', '8bbd521a2276f2b7d2c63e582981096bebbd817d1b85534cae7fe09ec426861e', 'vector.dylib'),
  'mac-x64': vector('macos-x86_64', 'd93d477effd07e940fb790919d80952b67065a9bcd9ea0f43f1bed37bffb72b0', 'vector.dylib'),
  'linux-x64': vector('linux-x86_64', 'c83c25788d86422f31939da9438d98ad4cdc14b44ed98cfa27de09e2cc1d34c5', 'vector.so'),
  'win-x64': vector('windows-x86_64', '57de71c7068229a12fc67f3d041fd0c31d3cc1472bc65c3900b84ca1b8e36dce', 'vector.dll'),
};

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OS_NAMES = { darwin: 'mac', win32: 'win', linux: 'linux' };

async function download({ asset, sha256 }, release = `ggml-org/llama.cpp/releases/download/${RELEASE}`) {
  const url = `https://github.com/${release}/${asset}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(300000) });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  const actual = createHash('sha256').update(data).digest('hex');
  if (actual !== sha256) throw new Error(`${asset} has SHA-256 ${actual}, expected ${sha256}`);
  return data;
}

// Git for Windows puts a tar without zip support first in PATH.
const untar = (archive, folder) => execFileSync(process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar', ['-xf', archive, '-C', folder]);

function extract(archive, folder) {
  untar(archive, folder);
  const [only] = readdirSync(folder);
  return only === `llama-${RELEASE}` ? path.join(folder, only) : folder;
}

export async function fetchEngine(name) {
  const target = TARGETS[name];
  if (!target) throw new Error(`There is no assistant engine for ${name}`);
  const destination = path.join(root, 'engine', name);
  const stamp = path.join(destination, 'VERSION');
  const version = `llama.cpp ${RELEASE} ${target.sha256}\nsqlite-vector ${VECTOR_RELEASE} ${VECTORS[name].sha256}\n`;
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === version) return;

  const work = mkdtempSync(path.join(tmpdir(), 'vanikkosh-engine-'));
  const staged = `${destination}.new`;
  try {
    const archive = path.join(work, target.asset);
    writeFileSync(archive, await download(target));
    const unpacked = path.join(work, 'unpacked');
    mkdirSync(unpacked);
    const source = extract(archive, unpacked);
    const names = readdirSync(source);
    const wanted = target.files.flatMap((file) => (file instanceof RegExp ? names.filter((item) => file.test(item)) : [file]));
    rmSync(staged, { recursive: true, force: true });
    mkdirSync(staged, { recursive: true });
    // copyFileSync follows the version links, so each library is one real file.
    for (const file of wanted) copyFileSync(path.join(source, file), path.join(staged, file));
    if (process.platform === 'win32') for (const file of target.systemFiles ?? []) copyFileSync(path.join(process.env.SystemRoot, 'System32', file), path.join(staged, file));
    else if (target.systemFiles) console.warn(`${name}: built outside Windows, so ${target.systemFiles.join(', ')} are not included`);
    const library = VECTORS[name];
    writeFileSync(path.join(work, library.asset), await download(library, `sqliteai/sqlite-vector/releases/download/${VECTOR_RELEASE}`));
    const vectors = path.join(work, 'vector');
    mkdirSync(vectors);
    untar(path.join(work, library.asset), vectors);
    copyFileSync(path.join(vectors, library.file), path.join(staged, library.file));
    copyFileSync(path.join(root, 'scripts', 'engine-licenses.txt'), path.join(staged, 'LICENSES.txt'));
    if (!name.startsWith('win')) chmodSync(path.join(staged, 'llama-server'), 0o755);
    writeFileSync(path.join(staged, 'VERSION'), version);
    rmSync(destination, { recursive: true, force: true });
    renameSync(staged, destination);
    console.log(`Assistant engine ${RELEASE} is in ${destination}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
    rmSync(staged, { recursive: true, force: true });
  }
}

// electron-builder calls this once for every system and processor it packages.
export default async function beforePack({ electronPlatformName, arch }) {
  const { Arch } = await import('electron-builder');
  await fetchEngine(`${OS_NAMES[electronPlatformName]}-${Arch[arch]}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await fetchEngine(process.argv[2] ?? `${OS_NAMES[process.platform]}-${process.arch}`);
