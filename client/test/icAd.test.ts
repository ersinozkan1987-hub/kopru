import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

/*
 * Programın iç adı "SYDV Mesaj"dır; kullanıcının gördüğü ad "Köprü". İç ad bir etiket değildir, yoldur:
 * - package.json'daki ad veri klasörünün adıdır (%APPDATA%\SYDV Mesaj): hesap, anahtarlar ve yazışma geçmişi orada
 *   durur. Değişirse kurulu programlar güncellemeden sonra boş bir klasöre bakar, sıfırdan kurulmuş gibi açılır.
 * - electron-builder.yml'deki ad exe'nin ve kurulum klasörünün adıdır: Windows başlangıç kaydı, güncelleme penceresi
 *   (guncelleme-penceresi/Pencere.cs) ve görev çubuğuna sabitlenmiş kısayollar bu ada bağlıdır.
 * Görünen ad değişecekse yeri burası değildir: electron-builder.yml'deki açıklamaya bakın.
 */
it('iç ad değişmez: kurulu programların hesabı ve geçmişi bu adı taşıyan klasördedir', () => {
  const kok = resolve(import.meta.dirname, '..');
  expect(JSON.parse(readFileSync(resolve(kok, 'package.json'), 'utf8')).productName).toBe('SYDV Mesaj');
  expect(readFileSync(resolve(kok, 'electron-builder.yml'), 'utf8')).toMatch(/^productName: SYDV Mesaj\r?$/m);
});
