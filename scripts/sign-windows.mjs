// electron-builder calls this for each Windows program and for the installer. Without the eSigner secrets everything stays unsigned.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const VERSION = '1.3.2';
const ARCHIVE = `https://github.com/SSLcom/CodeSignTool/releases/download/v${VERSION}/CodeSignTool-v${VERSION}-windows.zip`;
const SHA256 = '4afc32e8b7f79bbe1de7e4e7049aaad4e0f754357613b9bbec0e3052f06fd36b';
const SECRETS = ['ES_USERNAME', 'ES_PASSWORD', 'ES_CREDENTIAL_ID', 'ES_TOTP_SECRET', 'ES_PUBLISHER_NAME'];
const STATUS = '(Get-AuthenticodeSignature -LiteralPath $env:SIGNED_FILE).Status.ToString()';

let tool;

async function install() {
  const response = await fetch(ARCHIVE, { signal: AbortSignal.timeout(300000) });
  if (!response.ok) throw new Error(`${ARCHIVE} returned ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  const actual = createHash('sha256').update(data).digest('hex');
  if (actual !== SHA256) throw new Error(`CodeSignTool has SHA-256 ${actual}, expected ${SHA256}`);
  const folder = mkdtempSync(path.join(tmpdir(), 'codesigntool-'));
  const archive = path.join(folder, 'tool.zip');
  writeFileSync(archive, data);
  execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', archive, '-C', folder]);
  return folder;
}

export default async function sign({ path: file }) {
  // Microsoft signs the Store package itself.
  if (file.endsWith('.appx')) return;
  const missing = SECRETS.filter((name) => !process.env[name]);
  if (missing.length === SECRETS.length) return;
  if (missing.length) throw new Error(`Windows signing also needs ${missing.join(', ')}`);

  tool ??= install();
  const folder = await tool;
  const { ES_USERNAME, ES_PASSWORD, ES_CREDENTIAL_ID, ES_TOTP_SECRET } = process.env;
  spawnSync(
    path.join(folder, 'jdk-11.0.2', 'bin', 'java.exe'),
    [
      ...['-jar', path.join(folder, 'jar', `code_sign_tool-${VERSION}.jar`), 'sign'],
      ...[`-username=${ES_USERNAME}`, `-password=${ES_PASSWORD}`, `-credential_id=${ES_CREDENTIAL_ID}`, `-totp_secret=${ES_TOTP_SECRET}`],
      ...[`-input_file_path=${file}`, '-override=true'],
    ],
    { cwd: folder, env: { ...process.env, CODE_SIGN_TOOL_PATH: folder }, stdio: 'inherit', timeout: 300000 },
  );
  // The tool can report an error and still exit with 0, so only the signature itself counts.
  const status = execFileSync('powershell.exe', ['-NoProfile', '-Command', STATUS], { encoding: 'utf8', env: { ...process.env, SIGNED_FILE: file } }).trim();
  if (status !== 'Valid') throw new Error(`${path.basename(file)} is not signed (${status})`);
}
