import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const POLICY =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

// Only added to builds, because the Vite dev server needs inline scripts and a websocket.
const contentSecurityPolicy = {
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' }],
};

// The build bundles these packages, so their own licence files do not end up in the app.
const thirdPartyNotices = {
  name: 'third-party-notices',
  apply: 'build',
  generateBundle() {
    // The font comes in through a CSS url, which is not a module.
    const folders = new Set([path.resolve('node_modules/@fontsource-variable/anek-latin')]);
    for (const id of this.getModuleIds()) {
      const [folder] = id.match(/^.*\/node_modules\/(?:@[^/]+\/)?[^/]+/) ?? [];
      if (folder && existsSync(path.join(folder, 'package.json'))) folders.add(folder);
    }
    const notices = [...folders].sort().map((folder) => {
      const { name, version, license } = JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8'));
      const files = readdirSync(folder).filter((file) => /^(licen[cs]e|notice|copying)/i.test(file));
      return [`${name} ${version} (${license})`, ...files.map((file) => readFileSync(path.join(folder, file), 'utf8').trim())].join('\n\n');
    });
    this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-NOTICES.txt', source: `${notices.join(`\n\n${'='.repeat(80)}\n\n`)}\n` });
  },
};

export default defineConfig({
  base: './',
  plugins: [react(), contentSecurityPolicy, thirdPartyNotices],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  build: { outDir: 'build', chunkSizeWarningLimit: 700 },
  // The tests never start Electron, but loading its package would download it, once in every test file.
  test: { include: ['tests/**/*.test.{js,jsx}'], env: { ELECTRON_OVERRIDE_DIST_PATH: 'unused' } },
});
