import { describe, expect, it, vi } from 'vitest';
import { IcerikSema } from '@sydv/shared';

// mesajlasma.ts Electron'u (net, safeStorage) içe aktarır; burada yalnızca saf yardımcı sınanır.
vi.mock('electron', () => ({ app: {}, net: {}, safeStorage: {} }));
const { guvenliDosyaAdi } = await import('../src/main/mesajlasma');

const temel = {
  mesaj_id: '00000000-0000-4000-8000-000000000001',
  gonderen_kullanici_id: 2,
  sohbet_kullanici_id: 1,
  zaman: new Date().toISOString(),
};

describe('gelen içerik şeması', () => {
  it('geçerli metin, dosya, okundu ve teslim içeriklerini kabul eder', () => {
    expect(IcerikSema.safeParse({ ...temel, tur: 'metin', metin: 'merhaba' }).success).toBe(true);
    const dosya = { dosya_id: '00000000-0000-4000-8000-000000000002', ad: 'a.pdf', boyut: 10, anahtar: 'QUJD', sha256: 'a'.repeat(64) };
    expect(IcerikSema.safeParse({ ...temel, tur: 'dosya', dosya }).success).toBe(true);
    expect(IcerikSema.safeParse({ ...temel, tur: 'okundu', mesaj_idler: [temel.mesaj_id] }).success).toBe(true);
    expect(IcerikSema.safeParse({ ...temel, tur: 'teslim', mesaj_idler: [temel.mesaj_id] }).success).toBe(true);
  });

  it('yanıtlı metin ve ifade içeriklerini kabul eder', () => {
    const yanit = { mesaj_id: temel.mesaj_id, ozet: 'önceki mesaj', gonderen_kullanici_id: 1 };
    expect(IcerikSema.safeParse({ ...temel, tur: 'metin', metin: 'evet', yanit }).success).toBe(true);
    for (const ifade of ['👍', '❤️', '🙏🏽', '👨‍👩‍👧', ''])
      expect(IcerikSema.safeParse({ ...temel, tur: 'ifade', hedef_mesaj_id: temel.mesaj_id, ifade }).success).toBe(true);
  });

  it('düzenleme içeriği: boş, çok uzun ya da kimliksiz hedef reddedilir', () => {
    const d = (metin: string, hedef_mesaj_id = temel.mesaj_id) => IcerikSema.safeParse({ ...temel, tur: 'duzenle', hedef_mesaj_id, metin }).success;
    expect(d('yeni hali')).toBe(true);
    expect(d('')).toBe(false);
    expect(d('x'.repeat(10_001))).toBe(false);
    expect(d('a', 'x')).toBe(false);
  });

  it('silme içeriği ve "iletildi" işareti', () => {
    const sil = (hedef_mesaj_id?: string) => IcerikSema.safeParse({ ...temel, tur: 'sil', hedef_mesaj_id }).success;
    expect(sil(temel.mesaj_id)).toBe(true);
    expect(sil('x')).toBe(false);
    expect(sil()).toBe(false);
    const dosya = { dosya_id: '00000000-0000-4000-8000-000000000002', ad: 'a.pdf', boyut: 10, anahtar: 'QUJD', sha256: 'a'.repeat(64) };
    expect(IcerikSema.safeParse({ ...temel, tur: 'metin', metin: 'a', iletildi: true }).success).toBe(true);
    expect(IcerikSema.safeParse({ ...temel, tur: 'dosya', dosya, iletildi: true }).success).toBe(true);
    expect(IcerikSema.safeParse({ ...temel, tur: 'metin', metin: 'a', iletildi: 'evet' }).success).toBe(false);
  });

  it('bozuk yanıt ve emoji olmayan ifade reddedilir', () => {
    const yanit = { mesaj_id: temel.mesaj_id, ozet: 'x'.repeat(201), gonderen_kullanici_id: 1 };
    expect(IcerikSema.safeParse({ ...temel, tur: 'metin', metin: 'a', yanit }).success).toBe(false);
    for (const ifade of ['merhaba', 'x', '1', '!!', '<b>', '👍\n', '👍'.repeat(9)])
      expect(IcerikSema.safeParse({ ...temel, tur: 'ifade', hedef_mesaj_id: temel.mesaj_id, ifade }).success, ifade).toBe(false);
    expect(IcerikSema.safeParse({ ...temel, tur: 'ifade', hedef_mesaj_id: 'x', ifade: '👍' }).success).toBe(false);
  });

  it('tanınmayan tür, yanlış tip ve aşırı büyük içerik reddedilir', () => {
    for (const kotu of [
      { ...temel, tur: 'sesli_not' },
      { ...temel, tur: 'metin', metin: 42 },
      { ...temel, tur: 'metin', metin: 'x'.repeat(10_001) },
      { ...temel, tur: 'okundu', mesaj_idler: ['../../etc'] },
      { ...temel, mesaj_id: 'kimlik-degil', tur: 'metin', metin: 'a' },
      { tur: 'metin', metin: 'a' },
      null,
    ])
      expect(IcerikSema.safeParse(kotu).success).toBe(false);
  });
});

describe('güvenli dosya adı', () => {
  it('klasör kısmını, geçersiz karakterleri ve aygıt adlarını temizler', () => {
    expect(guvenliDosyaAdi('rapor.pdf')).toBe('rapor.pdf');
    expect(guvenliDosyaAdi('..\\..\\Windows\\kotu.exe')).toBe('kotu.exe');
    expect(guvenliDosyaAdi('../../kotu.exe')).toBe('kotu.exe');
    expect(guvenliDosyaAdi('C:\\Users\\x\\a.txt')).toBe('a.txt');
    expect(guvenliDosyaAdi('a<b>:c?.txt')).toBe('a_b__c_.txt');
    expect(guvenliDosyaAdi('belge.txt. . ')).toBe('belge.txt');
    expect(guvenliDosyaAdi('CON.txt')).toBe('dosya_CON.txt');
    expect(guvenliDosyaAdi('..')).toBe('dosya_');
  });
});

describe('yeniden bağlanma süresi', () => {
  it('üstel süreyi %50–150 arasında dağıtır', async () => {
    const { yenidenBaglanmaSuresi } = await import('../src/main/ag');
    expect(yenidenBaglanmaSuresi(1000, 0)).toBe(500);
    expect(yenidenBaglanmaSuresi(1000, 0.5)).toBe(1000);
    expect(yenidenBaglanmaSuresi(1000, 0.999)).toBe(1499);
  });

  it('sunucu kapandıysa dönüşü 1–20 saniyeye yayar', async () => {
    const { yenidenBaglanmaSuresi } = await import('../src/main/ag');
    expect(yenidenBaglanmaSuresi(1000, 0, true)).toBe(1000);
    expect(yenidenBaglanmaSuresi(1000, 0.5, true)).toBe(10500);
    expect(yenidenBaglanmaSuresi(1000, 1, true)).toBe(20000);
  });
});
