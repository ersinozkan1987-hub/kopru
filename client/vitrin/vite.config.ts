import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Yalnızca kılavuz ekran görüntüleri için: npx vite --config vitrin/vite.config.ts (client klasöründe).
export default defineConfig({
  root: resolve(import.meta.dirname, '..'),
  plugins: [react()],
  resolve: { alias: { '@sydv/shared': resolve(import.meta.dirname, '../../shared/src/index.ts') } },
  server: { port: 8770, strictPort: true },
});
