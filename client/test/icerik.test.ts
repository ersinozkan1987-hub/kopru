import { describe, expect, it, vi } from 'vitest';
import { IcerikSema, ONIZLEME_UST } from '@sydv/shared';

// mesajlasma.ts Electron'u (net, safeStorage) içe aktarır; burada yalnızca saf yardımcı sınanır.
vi.mock('electron', () => ({ app: {}, net: {}, safeStorage: {} }));
const { guvenliDosyaAdi, internettenGeldi } = await import('../src/main/mesajlasma');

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

  it('dosyanın fotoğraf önizlemesi yalnızca sınırı aşmayan bir JPEG olabilir; önizlemesiz dosya eskisi gibi geçerlidir', () => {
    const dosya = { dosya_id: '00000000-0000-4000-8000-000000000002', ad: 'ev.jpg', boyut: 10, anahtar: 'QUJD', sha256: 'a'.repeat(64) };
    const jpeg = `/9j/${'A'.repeat(200)}==`;
    expect(IcerikSema.parse({ ...temel, tur: 'dosya', dosya: { ...dosya, onizleme: jpeg } })).toMatchObject({ dosya: { onizleme: jpeg } });
    expect(IcerikSema.parse({ ...temel, tur: 'dosya', dosya })).not.toHaveProperty('dosya.onizleme');
    // PNG, sınırı aşan, base64 olmayan ya da yazı olmayan önizleme: mesaj işlenmeden atılır.
    for (const onizleme of ['iVBORw0KGgoAAAANSUhEUg==', `/9j/${'A'.repeat(ONIZLEME_UST)}`, '/9j/<svg onload=x>', 5])
      expect(IcerikSema.safeParse({ ...temel, tur: 'dosya', dosya: { ...dosya, onizleme } }).success).toBe(false);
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

  it('yazının yönünü çeviren ve görünmeyen karakterleri atar: ad ekranda göründüğü gibidir', () => {
    // "rapor" + sağdan sola çevirme + "fdp.exe" ekranda "raporexe.pdf" görünür; asıl uzantı .exe'dir.
    expect(guvenliDosyaAdi('rapor\u202efdp.exe')).toBe('raporfdp.exe');
    expect(guvenliDosyaAdi('a\u200b\u2066b\u2069\ufeff.txt\u200e')).toBe('ab.txt');
    expect(guvenliDosyaAdi('satır\nsonu\x00.txt')).toBe('satırsonu.txt');
    const dosya = { dosya_id: '00000000-0000-4000-8000-000000000002', boyut: 10, anahtar: 'QUJD', sha256: 'a'.repeat(64) };
    const gelen = IcerikSema.parse({ ...temel, tur: 'dosya', dosya: { ...dosya, ad: 'rapor\u202efdp.exe' } });
    expect(gelen).toMatchObject({ dosya: { ad: 'raporfdp.exe' }, mesaj_id: temel.mesaj_id });
    // Yalnızca görünmez karakterden oluşan ad geçersizdir.
    expect(IcerikSema.safeParse({ ...temel, tur: 'dosya', dosya: { ...dosya, ad: '\u202e\u200b' } }).success).toBe(false);
  });

  it.runIf(process.platform === 'win32')('kaydedilen dosya Windows’un "internetten geldi" işaretini taşır', async () => {
    const { mkdtemp, readFile, rm, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dizin = await mkdtemp(join(tmpdir(), 'sydv-isaret-'));
    const yol = join(dizin, 'gelen.docm');
    await writeFile(yol, 'içerik');
    await internettenGeldi(yol);
    expect(await readFile(`${yol}:Zone.Identifier`, 'utf8')).toBe('[ZoneTransfer]\r\nZoneId=3\r\n');
    expect(await readFile(yol, 'utf8')).toBe('içerik');
    // Yazılamayan yer (olmayan dosya) hata vermez: kaydetme işi işaret yüzünden başarısız sayılmaz.
    await expect(internettenGeldi(join(dizin, 'yok', 'x.txt'))).resolves.toBeUndefined();
    await rm(dizin, { recursive: true, force: true });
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
