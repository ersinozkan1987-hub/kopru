import { describe, expect, it } from 'vitest';
import { SunucuIstekleri } from '../src/main/sunucu';

function kur() {
  const istekler: unknown[][] = [];
  const s = new SunucuIstekleri(() => ({
    istek: async (...a: unknown[]) => (istekler.push(a), { kod: 'ABCD' }) as never,
    ikiliGonder: async (...a: unknown[]) => (istekler.push(a), {}) as never,
    duyuruDosyaYukle: async (_yol: string, ad: string) => `id-${ad}`,
    duyuruDosyaIndir: async () => {},
  }));
  return { s, istekler };
}

describe('sunucu istekleri', () => {
  it('yönetim uçları: vakıf verilirse (Köprü yöneticisi) sorguya eklenir', async () => {
    const { s, istekler } = kur();
    await s.yonetim();
    await s.yonetim(7);
    expect(await s.davetUret(7, true)).toBe('ABCD');
    await s.uyeCikar(3);
    expect(istekler).toEqual([['/api/yonetim'], ['/api/yonetim?vakif=7'], ['/api/davet?vakif=7', 'POST', { mudur: true }], ['/api/uye/3/cikar', 'POST']]);
  });

  it('arama metni adrese kaçışlı yazılır', async () => {
    const { s, istekler } = kur();
    await s.ara('ali & veli');
    expect(istekler).toEqual([['/api/ara?q=ali%20%26%20veli']]);
  });

  it('duyuru: ekler önce yüklenir, kimlikleri duyuruyla gider', async () => {
    const { s, istekler } = kur();
    await s.duyuruYaz('herkes', 'metin', { sabit: true }, ['C:/a/rapor.pdf']);
    expect(istekler).toEqual([['/api/duyuru', 'POST', { hedef: 'herkes', metin: 'metin', sabit: true, dosyalar: ['id-rapor.pdf'] }]]);
  });

  it('oturum kapalıyken çağrı anlaşılır hatayla biter', () => {
    const s = new SunucuIstekleri(() => {
      throw new Error('Sunucuya bağlı değilsiniz');
    });
    expect(() => s.duyurular()).toThrow('Sunucuya bağlı değilsiniz');
  });
});
