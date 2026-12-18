import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

// Gerçek program testleri (npm run test:program): derlenmiş Electron programını açıp arayüzden sürer.
// Pencere açtıkları ve yavaş oldukları için olağan `npm test`e girmezler.
export default defineConfig({
  resolve: { alias: { '@sydv/shared': resolve(import.meta.dirname, '../shared/src/index.ts') } },
  test: {
    include: ['program-test/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    // expect.poll varsayılan olarak 1 saniye bekler. İki program ve sunucu aynı makinede çalışırken bir mesajın karşı
    // pencereye yansıması CI'da (bu bilgisayarın yarı hızında) bunu aşabiliyor; ilk kırılan test sonrakileri de
    // düşürüyor (testler aynı pencereleri sırayla kullanır). Koşul sağlanınca beklenmez: geçen testler yavaşlamaz.
    expect: { poll: { timeout: 5_000 } },
  },
});
