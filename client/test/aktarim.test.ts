import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { IcerikSema } from '@sydv/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Gecmis, GecmisPaketSema, type DepoKayit, type GecmisPaketi } from '../src/main/gecmis';
import { hazir, paketCoz, paketSifrele, yerelAnahtarUret } from '../src/main/kripto';

let dizin = '';
beforeAll(async () => {
  await hazir;
  dizin = await mkdtemp(join(tmpdir(), 'sydv-aktarim-'));
});
afterAll(() => rm(dizin, { recursive: true, force: true }));

const z = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString();

describe('geçmiş aktarım paketi', () => {
  it('şifrelenip çözülür; yanlış anahtar ve değiştirilmiş paket reddedilir', () => {
    const veri = Buffer.from('gizli geçmiş '.repeat(1000));
    const { anahtar, sifreli } = paketSifrele(veri);
    expect(sifreli.includes(Buffer.from('gizli'))).toBe(false);
    expect(paketCoz(sifreli, anahtar).equals(veri)).toBe(true);
    expect(() => paketCoz(sifreli, paketSifrele(veri).anahtar)).toThrow();
    const bozuk = Buffer.from(sifreli);
    bozuk[bozuk.length - 1]! ^= 1;
    expect(() => paketCoz(bozuk, anahtar)).toThrow();
  });

  it('eski cihazdaki geçmiş yeni cihaza eksiksiz geçer; gönderilmemişler alınmaz, olan mesaj yeniden yazılmaz', async () => {
    const eski = new Gecmis(join(dizin, 'eski'), yerelAnahtarUret());
    const yeni = new Gecmis(join(dizin, 'yeni'), yerelAnahtarUret());
    await eski.kaydet(7, { mesaj_id: 'a', yon: 'gelen', zaman: z(1), durum: 'gonderildi', metin: 'Merhaba' });
    await eski.kaydet(7, { mesaj_id: 'b', yon: 'giden', zaman: z(2), durum: 'gonderildi', metin: 'Selam' });
    await eski.durum(7, 'b', 'okundu');
    await eski.ifade(7, 'a', 'ben', '👍', z(3));
    await eski.duzenle(7, 'b', 'giden', 'Selamlar', z(3));
    await eski.kaydet(7, { mesaj_id: 'c', yon: 'giden', zaman: z(4), durum: 'gonderiliyor', metin: 'Yolda' });
    const dosyali: DepoKayit = {
      mesaj_id: 'd',
      yon: 'gelen',
      zaman: z(5),
      durum: 'gonderildi',
      gonderen: 9,
      dosya: { dosya_id: 'x', ad: 'a.pdf', boyut: 3 },
      dosya_gizli: { anahtar: 'k', sha256: 's' },
    };
    await eski.kaydet(-4, dosyali);

    const paket: GecmisPaketi = { surum: 1, sohbetler: [] };
    for (const id of await eski.sohbetIdleri()) paket.sohbetler.push({ id, kayitlar: await eski.aktarilacak(id) });
    const { anahtar, sifreli } = paketSifrele(gzipSync(Buffer.from(JSON.stringify(paket))));
    const gelen = GecmisPaketSema.parse(JSON.parse(gunzipSync(paketCoz(sifreli, anahtar)).toString('utf8'))) as unknown as GecmisPaketi;

    // Yeni cihazda bu arada canlı gelen bir mesaj var: aktarım onu ezmez.
    await yeni.kaydet(7, { mesaj_id: 'b', yon: 'giden', zaman: z(2), durum: 'teslim', metin: 'Canlı gelen' });
    let sayi = 0;
    for (const s of gelen.sohbetler) for (const k of s.kayitlar) if (await yeni.kaydet(s.id, k)) sayi++;
    expect(sayi).toBe(2);
    expect((await yeni.liste(7)).map((m) => [m.mesaj_id, m.metin, m.durum, m.ifadeler])).toEqual([
      ['a', 'Merhaba', 'gonderildi', { ben: '👍' }],
      ['b', 'Canlı gelen', 'teslim', undefined],
    ]);
    // Dosya anahtarı da geçer (dosya sunucuda duruyorsa yeni cihaz indirebilir); yeni cihazda yeniden gönderilecek mesaj oluşmaz.
    expect(await yeni.bul(-4, 'd')).toEqual(dosyali);
    expect(await yeni.gonderilmeyenler()).toEqual([]);
    // Diskten yeniden okununca da aynı.
    const tekrar = new Gecmis(join(dizin, 'yeni'), (yeni as unknown as { anahtar: string }).anahtar);
    expect((await tekrar.liste(7)).map((m) => m.mesaj_id)).toEqual(['a', 'b']);
  });

  it('biçimi bozuk paket ve içerik reddedilir', () => {
    expect(GecmisPaketSema.safeParse({ surum: 2, sohbetler: [] }).success).toBe(false);
    expect(GecmisPaketSema.safeParse({ surum: 1, sohbetler: [{ id: 0, kayitlar: [] }] }).success).toBe(false);
    expect(GecmisPaketSema.safeParse({ surum: 1, sohbetler: [{ id: 3, kayitlar: [{ mesaj_id: 'a', yon: 'yan', zaman: z(1), durum: 'okundu' }] }] }).success).toBe(false);
    const ortak = { mesaj_id: '00000000-0000-4000-8000-000000000001', gonderen_kullanici_id: 1, sohbet_kullanici_id: 1, zaman: z(1) };
    const dosya = { dosya_id: '00000000-0000-4000-8000-000000000002', anahtar: 'k' };
    expect(IcerikSema.safeParse({ ...ortak, tur: 'gecmis', hedef_cihaz_id: 5, dosya }).success).toBe(true);
    expect(IcerikSema.safeParse({ ...ortak, tur: 'gecmis', hedef_cihaz_id: 5, dosya: { ...dosya, dosya_id: '../x' } }).success).toBe(false);
  });
});
