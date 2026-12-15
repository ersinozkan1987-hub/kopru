import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@sydv/shared': resolve(import.meta.dirname, '../shared/src/index.ts') } },
  // Kapsam ölçümünde (npm run kapsam) testlerin hiç yüklemediği dosyalar da %0 olarak görünsün diye bütün src sayılır.
  test: { include: ['test/**/*.test.ts'], coverage: { include: ['src/**/*.{ts,tsx}'] } },
});
