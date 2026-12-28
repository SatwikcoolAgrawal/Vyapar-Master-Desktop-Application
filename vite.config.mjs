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

export default defineConfig({
  base: './',
  plugins: [react(), contentSecurityPolicy],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  build: { outDir: 'build', chunkSizeWarningLimit: 700 },
  test: { include: ['tests/**/*.test.{js,jsx}'] },
});
