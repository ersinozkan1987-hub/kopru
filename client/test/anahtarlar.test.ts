import type { CihazAnahtari } from '@sydv/shared';
import { describe, expect, it } from 'vitest';
import { AnahtarDefteri, GRUP_ANAHTAR_OMRU_MS, GRUP_HATA_BEKLEME_MS } from '../src/main/anahtarlar';

const BEN = 1;
const cihaz = (kullanici_id: number, cihaz_id: number, kimlik_pub = `pub-${cihaz_id}`): CihazAnahtari => ({ kullanici_id, cihaz_id, kimlik_pub });

/** Sunucunun yayımladığı listeler testte elle değiştirilir; bilgi satırları ve bildirimler kaydedilir. */
function kur() {
  const kimlik = { kullanici_id: BEN, cihaz_id: 10, bilinen: {} as Record<string, Record<string, string>> };
  const sunucu = { kisi: new Map<number, CihazAnahtari[]>(), grup: new Map<number, CihazAnahtari[]>() };
  const olan = { bilgi: [] as [number, string][], bildirim: [] as string[], kayit: 0, saat: 0 };
  const defter = new AnahtarDefteri({
    kimlik: () => kimlik,
    kaydet: async () => void olan.kayit++,
    kisiAnahtarlari: async (id) => sunucu.kisi.get(id) ?? [],
    grupAnahtarlari: async (id) => {
      const l = sunucu.grup.get(id);
      if (!l) throw new Error('grup yok');
      return l;
    },
    bilgi: async (id, metin) => void olan.bilgi.push([id, metin]),
    bildirim: (baslik) => void olan.bildirim.push(baslik),
    simdi: () => olan.saat,
  });
  return { defter, kimlik, sunucu, olan };
}

describe('anahtar defteri', () => {
  it('ilk görülen anahtar sessizce kaydedilir ve diske yazılır', async () => {
    const { defter, kimlik, sunucu, olan } = kur();
    sunucu.kisi.set(2, [cihaz(2, 20)]);
    expect(defter.cihazlar(2)).toBeUndefined();
    await defter.getir(2);
    expect(defter.cihaz(2, 20)?.kimlik_pub).toBe('pub-20');
    expect(kimlik.bilinen[2]).toEqual({ 20: 'pub-20' });
    expect(olan).toMatchObject({ bilgi: [], bildirim: [], kayit: 1 });
  });

  it('bilinen cihazın anahtarı değişirse sohbete uyarı düşer', async () => {
    const { defter, sunucu, olan } = kur();
    sunucu.kisi.set(2, [cihaz(2, 20)]);
    await defter.getir(2);
    sunucu.kisi.set(2, [cihaz(2, 20, 'baska')]);
    await defter.getir(2);
    expect(olan.bilgi).toHaveLength(1);
    expect(olan.bilgi[0]![0]).toBe(2);
    expect(olan.bilgi[0]![1]).toContain('güvenlik anahtarı değişti');
    // Aynı liste yeniden gelince uyarı yinelenmez.
    await defter.getir(2);
    expect(olan.bilgi).toHaveLength(1);
  });

  it('karşı kişinin yeni cihazı sohbete, kendi yeni cihazım bildirime düşer; bu cihaz sayılmaz', async () => {
    const { defter, sunucu, olan } = kur();
    sunucu.kisi.set(2, [cihaz(2, 20)]);
    sunucu.kisi.set(BEN, [cihaz(BEN, 10)]);
    await defter.getir(2);
    await defter.getir(BEN);
    sunucu.kisi.set(2, [cihaz(2, 20), cihaz(2, 21)]);
    sunucu.kisi.set(BEN, [cihaz(BEN, 10, 'degisti'), cihaz(BEN, 11)]);
    await defter.getir(2);
    await defter.getir(BEN);
    expect(olan.bilgi.map(([id, m]) => [id, m.includes('yeni bir cihazdan')])).toEqual([[2, true]]);
    expect(olan.bildirim).toEqual(['Yeni cihaz']);
  });

  it('grup: diğer üyelerin cihazları hedef olur, süresi dolunca yeniden istenir', async () => {
    const { defter, sunucu, olan } = kur();
    sunucu.grup.set(5, [cihaz(BEN, 10), cihaz(BEN, 11), cihaz(2, 20), cihaz(3, 30)]);
    expect(defter.grupHedefleri(5)).toBeUndefined();
    await defter.grupGetir(5);
    expect(defter.grupHedefleri(5)?.map((c) => c.cihaz_id)).toEqual([20, 30]);
    expect(defter.cihaz(3, 30)).toBeDefined();
    expect(await defter.grupDigerUyeleri(5, () => {})).toEqual([2, 3]);
    olan.saat = GRUP_ANAHTAR_OMRU_MS;
    expect(defter.grupHedefleri(5)).toBeUndefined();
    olan.saat = 0;
    defter.grupUnut(5);
    expect(defter.grupHedefleri(5)).toBeUndefined();
  });

  it('grup alınamazsa hata çağırana gider; üye listesi boş kalır', async () => {
    const { defter } = kur();
    await expect(defter.grupGetir(9)).rejects.toThrow('grup yok');
    const hatalar: unknown[] = [];
    expect(await defter.grupDigerUyeleri(9, (e) => hatalar.push(e))).toEqual([]);
    expect(hatalar).toHaveLength(1);
  });

  it('grup alınamadıysa alındı yolunda bir dakika yeniden sorulmaz; grup değişince hemen sorulur', async () => {
    const { defter, sunucu, olan } = kur();
    const hatalar: unknown[] = [];
    const sor = () => defter.grupDigerUyeleri(9, (e) => hatalar.push(e));
    for (let n = 0; n < 5; n++) expect(await sor()).toEqual([]);
    expect(hatalar).toHaveLength(1);
    olan.saat = GRUP_HATA_BEKLEME_MS;
    await sor();
    expect(hatalar).toHaveLength(2);
    defter.grupUnut(9);
    sunucu.grup.set(9, [cihaz(BEN, 10), cihaz(2, 20)]);
    expect(await sor()).toEqual([2]);
    expect(hatalar).toHaveLength(2);
  });

  it('liste değişmediyse diske yeniden yazılmaz', async () => {
    const { defter, sunucu, olan } = kur();
    sunucu.kisi.set(2, [cihaz(2, 20)]);
    sunucu.grup.set(5, [cihaz(BEN, 10), cihaz(2, 20)]);
    await defter.getir(2);
    await defter.getir(2);
    expect(olan.kayit).toBe(1);
    await defter.grupGetir(5); // kendi cihazım ilk kez görüldü
    await defter.grupGetir(5);
    expect(olan.kayit).toBe(2);
    sunucu.kisi.set(2, [cihaz(2, 20), cihaz(2, 21)]);
    await defter.getir(2);
    expect(olan.kayit).toBe(3);
    sunucu.kisi.set(2, [cihaz(2, 21)]);
    await defter.getir(2);
    expect(olan.kayit).toBe(4);
  });
});
