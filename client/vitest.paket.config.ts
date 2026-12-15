import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

// Paket testleri (npm run test:paket): yayınlanacak paketi (release/win-unpacked) açıp sınar. Paket önceden
// derlenmiş olmalıdır (npm run dist); yayın betiği bunu kurulum dosyasını yüklemeden hemen önce çalıştırır.
export default defineConfig({
  resolve: { alias: { '@sydv/shared': resolve(import.meta.dirname, '../shared/src/index.ts') } },
  test: { include: ['paket-test/**/*.test.ts'], testTimeout: 120_000, hookTimeout: 120_000, fileParallelism: false },
});
