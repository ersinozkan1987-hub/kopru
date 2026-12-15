import { resolve } from 'node:path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';

const shared = { '@sydv/shared': resolve(import.meta.dirname, '../shared/src/index.ts') };
const sunucu = JSON.stringify(process.env.SUNUCU_ADRESI ?? 'https://mesaj.ersinozkan.com');

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@sydv/shared', 'zod'] })],
    resolve: { alias: shared },
    define: { __SUNUCU__: sunucu },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } },
  },
  renderer: {
    resolve: { alias: shared },
    plugins: [
      react(),
      {
        // Geliştirmede sıcak yenileme ws://localhost ister; yayınlanan sürümün CSP'sinde bu izin bulunmaz.
        name: 'csp-yayin',
        apply: 'build',
        transformIndexHtml: (html: string) => html.replace(' ws://localhost:*', ''),
      },
    ],
  },
});
