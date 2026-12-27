import { describe, expect, it } from 'vitest';
import { TASLAK_BEKLEME_MS, Taslaklar } from '../src/main/taslak';

describe('yarım yazı ve kendiliğinden kurulan güncelleme', () => {
  it('bir pencerede gönderilmemiş yazı varken beklenir; hepsi boşalınca beklenmez', () => {
    const t = new Taslaklar<string>();
    expect(t.bekletir(0)).toBe(false);
    t.bildir('sohbet', true, 0);
    t.bildir('ana', true, 0);
    t.bildir('sohbet', false, 1);
    expect(t.bekletir(1)).toBe(true);
    t.bildir('ana', false, 2);
    expect(t.bekletir(2)).toBe(false);
  });

  it('unutulan yazı güncellemeyi en çok 3 gün bekletir; yazmak süreyi yeniden başlatır', () => {
    const t = new Taslaklar<string>();
    t.bildir('sohbet', true, 0);
    expect(t.bekletir(TASLAK_BEKLEME_MS - 1)).toBe(true);
    expect(t.bekletir(TASLAK_BEKLEME_MS)).toBe(false);
    t.bildir('sohbet', true, TASLAK_BEKLEME_MS);
    expect(t.bekletir(2 * TASLAK_BEKLEME_MS - 1)).toBe(true);
  });
});
