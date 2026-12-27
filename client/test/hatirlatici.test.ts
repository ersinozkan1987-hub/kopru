import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Hatirlatici, HatirlaticiGirdi } from '../src/hatirlatma';
import { HATIRLATICI_UST, Hatirlaticilar, ISRAR_MS, SILINEN_OMUR_MS, YOKLAMA_UST_MS } from '../src/main/hatirlatici';
import { hazir, yerelAnahtarUret, yerelCoz, yerelSifrele } from '../src/main/kripto';

const DK = 60_000;
/** 10 Aralık 2026 Perşembe 09:00 (yerel). */
const T0 = new Date(2026, 11, 10, 9, 0).getTime();

beforeAll(() => hazir);

/** Saati ve zamanlayıcısı elle yürütülen servis. */
async function kur(o: { dizin?: string; anahtar?: string; simdi?: number } = {}) {
  const dizin = o.dizin ?? (await mkdtemp(join(tmpdir(), 'sydv-hatirlatici-')));
  const anahtar = o.anahtar ?? yerelAnahtarUret();
  const yol = join(dizin, 'hatirlaticilar.bin');
  const saat = { t: o.simdi ?? T0 };
  const uyarilar: { kim: string[]; israr: boolean; an: number }[] = [];
  const durum = { degisim: 0, esitle: 0 };
  let bekleyen: { f: () => void; ms: number } | null = null;
  const h = new Hatirlaticilar(yol, anahtar, {
    uyar: (liste, israr) => uyarilar.push({ kim: liste.map((x) => x.baslik), israr, an: saat.t - T0 }),
    degisti: () => durum.degisim++,
    esitle: () => durum.esitle++,
    simdi: () => saat.t,
    zamanla: (f, ms) => {
      const b = { f, ms };
      bekleyen = b;
      return () => {
        if (bekleyen === b) bekleyen = null;
      };
    },
  });
  /** Saati ilerletir; süresi dolan zamanlayıcıyı, gerçekte olacağı anda çalıştırır. */
  const ilerle = (ms: number) => {
    let kalan = ms;
    while (bekleyen && bekleyen.ms <= kalan) {
      const b: { f: () => void; ms: number } = bekleyen;
      bekleyen = null;
      saat.t += b.ms;
      kalan -= b.ms;
      b.f();
    }
    saat.t += kalan;
    if (bekleyen) bekleyen.ms -= kalan;
  };
  const tek = async (baslik: string): Promise<Hatirlatici> => (await h.hepsi()).find((x) => x.baslik === baslik)!;
  return { h, dizin, anahtar, yol, saat, uyarilar, durum, ilerle, tek, bekleyenMs: () => bekleyen?.ms ?? null };
}

/** Uyarı penceresindeki "Tamamla" gibi: kaydın o an görünen zamanıyla. */
async function tamamla(s: Awaited<ReturnType<typeof kur>>, baslik: string, geriAl?: boolean) {
  const h = await s.tek(baslik);
  await s.h.tamamla(h.id, h.zaman, geriAl);
}

const girdi = (baslik: string, baslangic: number, ek: Partial<HatirlaticiGirdi> = {}): HatirlaticiGirdi => ({ baslik, onem: 'normal', baslangic, ...ek });
const dosya = async (yol: string, anahtar: string) =>
  JSON.parse(yerelCoz((await readFile(yol, 'utf8')).trim(), anahtar)) as { kayitlar: Hatirlatici[]; silinenler: { id: string; zaman: number }[]; gonderilecek: string[] };
const diskte = async (yol: string, anahtar: string) => (await dosya(yol, anahtar)).kayitlar;

describe('hatırlatıcı servisi: uyarı', () => {
  it('zamanı gelince bir kez uyarır; zamanlayıcı en çok 30 saniye bekler', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('Toplantı', T0 + 10 * DK));
    expect(s.durum.degisim).toBe(1);
    expect(s.bekleyenMs()).toBe(YOKLAMA_UST_MS);
    s.ilerle(10 * DK - 1);
    expect(s.uyarilar).toEqual([]);
    s.ilerle(1);
    expect(s.uyarilar).toEqual([{ kim: ['Toplantı'], israr: false, an: 10 * DK }]);
    expect(s.h.vadesiGelenSayisi()).toBe(1);
    s.ilerle(60 * DK);
    expect(s.uyarilar).toHaveLength(1);
  });

  it('acil hatırlatıcı 5 dakikada bir ısrar eder; 4:59’da etmez', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('İlaç', T0 + DK, { onem: 'acil' }));
    s.ilerle(DK);
    expect(s.uyarilar).toHaveLength(1);
    s.ilerle(ISRAR_MS - 1000);
    expect(s.uyarilar).toHaveLength(1);
    s.ilerle(1000);
    expect(s.uyarilar.at(-1)).toEqual({ kim: ['İlaç'], israr: true, an: DK + ISRAR_MS });
    s.ilerle(ISRAR_MS);
    expect(s.uyarilar).toHaveLength(3);
    await tamamla(s, 'İlaç');
    s.ilerle(4 * ISRAR_MS);
    expect(s.uyarilar).toHaveLength(3);
  });

  it('aynı anda gelenler tek uyarıda toplanır, acil önce', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('Normal', T0 + DK));
    await s.h.kaydet(girdi('Acil', T0 + DK, { onem: 'acil' }));
    s.ilerle(DK);
    expect(s.uyarilar).toEqual([{ kim: ['Acil', 'Normal'], israr: false, an: DK }]);
    // Yalnızca acil olan ısrar eder.
    s.ilerle(ISRAR_MS);
    expect(s.uyarilar.at(-1)).toEqual({ kim: ['Acil'], israr: true, an: DK + ISRAR_MS });
  });

  it('ertelenen hatırlatıcı ertelenen zamanda yeniden uyarır', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('Rapor', T0 + DK));
    s.ilerle(DK);
    await s.h.ertele((await s.tek('Rapor')).id, s.saat.t + 15 * DK);
    expect(s.h.vadesiGelenSayisi()).toBe(0);
    s.ilerle(15 * DK - 1);
    expect(s.uyarilar).toHaveLength(1);
    s.ilerle(1);
    expect(s.uyarilar.at(-1)).toEqual({ kim: ['Rapor'], israr: false, an: 16 * DK });
  });

  it('geçmiş zamana kurulan hatırlatıcı hemen uyarır', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('Geçti', T0 - DK));
    expect(s.uyarilar).toEqual([{ kim: ['Geçti'], israr: false, an: 0 }]);
  });

  it('saat geri alınırsa bekleyen hatırlatıcı yeniden uyarır', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('Bekleyen', T0 - 60 * DK));
    expect(s.uyarilar).toHaveLength(1);
    s.saat.t = T0 - 30 * DK;
    s.ilerle(YOKLAMA_UST_MS);
    expect(s.uyarilar).toHaveLength(2);
    s.ilerle(10 * DK);
    expect(s.uyarilar).toHaveLength(2);
  });
});

describe('hatırlatıcı servisi: tekrar', () => {
  it('tamamlanmayan tekrar her yeni zamanda yeniden uyarır; tamamlanınca sıradakine ilerler', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('Su iç', T0 + 60 * DK, { tekrar: { t: 'aralik', dk: 60 } }));
    s.ilerle(60 * DK);
    s.ilerle(60 * DK);
    s.ilerle(90 * DK);
    expect(s.uyarilar.map((u) => [u.an / DK, u.israr])).toEqual([[60, false], [120, false], [180, false]]);
    // Bekleyen tek uyarı vardır: kaçırılanlar birikmez.
    await tamamla(s, 'Su iç');
    expect((await s.tek('Su iç')).zaman).toBe(T0 + 240 * DK);
    expect(s.h.vadesiGelenSayisi()).toBe(0);
    s.ilerle(30 * DK);
    expect(s.uyarilar.at(-1)!.an).toBe(240 * DK);
  });

  it('erteleme, ertelenen zamana kadarki tekrarları yutar', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('Su iç', T0 + 60 * DK, { tekrar: { t: 'aralik', dk: 60 } }));
    s.ilerle(60 * DK);
    await s.h.ertele((await s.tek('Su iç')).id, T0 + 150 * DK);
    s.ilerle(89 * DK);
    expect(s.uyarilar).toHaveLength(1);
    s.ilerle(DK);
    expect(s.uyarilar.at(-1)!.an).toBe(150 * DK);
  });

  it('zamanından önce tamamlanan tekrar atlanır', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('Günlük', T0 + 60 * DK, { tekrar: { t: 'gun', her: 1 } }));
    await tamamla(s, 'Günlük');
    const h = await s.tek('Günlük');
    expect(new Date(h.zaman).getDate()).toBe(11);
    expect(h.tamamlandi).toBeUndefined();
  });

  it('aynı tekrar için ikinci "Tamamla" (çift tıklama) bir sonraki tekrarı atlatmaz', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('Haftalık rapor', T0 + 60 * DK, { tekrar: { t: 'gun', her: 7 } }));
    const { id, zaman } = await s.tek('Haftalık rapor');
    // İki istek de ekranda aynı zamanı gören düğmeden gelir.
    await Promise.all([s.h.tamamla(id, zaman), s.h.tamamla(id, zaman)]);
    expect(new Date((await s.tek('Haftalık rapor')).zaman).getDate()).toBe(17);
    expect(() => s.h.tamamla(id, 'yarın')).toThrow();
  });

  it('serinin sonuncusu tamamlanınca hatırlatıcı tamamlanır; geri alınınca yeniden bekler ama bildirim çıkmaz', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('İki kez', T0 + DK, { tekrar: { t: 'aralik', dk: 10 }, bitis: { kez: 2 } }));
    s.ilerle(DK);
    await tamamla(s, 'İki kez');
    expect((await s.tek('İki kez')).zaman).toBe(T0 + 11 * DK);
    s.ilerle(10 * DK);
    await tamamla(s, 'İki kez');
    expect((await s.tek('İki kez')).tamamlandi).toBe(T0 + 11 * DK);
    expect(s.h.vadesiGelenSayisi()).toBe(0);
    const adet = s.uyarilar.length;
    await tamamla(s, 'İki kez', true);
    expect((await s.tek('İki kez')).tamamlandi).toBeUndefined();
    expect(s.h.vadesiGelenSayisi()).toBe(1);
    s.ilerle(60 * DK);
    expect(s.uyarilar).toHaveLength(adet);
  });

  it('ileride zamanı kalmayan tekrar kurulamaz', async () => {
    const s = await kur();
    const gecmis = girdi('Bitti', T0 - 10 * 24 * 60 * DK, { tekrar: { t: 'gun', her: 1 }, bitis: { kez: 3 } });
    await expect(s.h.kaydet(gecmis)).rejects.toThrow('ileride kalan zamanı yok');
    expect(await s.h.hepsi()).toEqual([]);
  });
});

describe('hatırlatıcı servisi: öteki bilgisayardan gelenlerin birleştirilmesi', () => {
  it('geçerli kayıtları ekler, olanı ve bozuğu atlar; uyarı durumu taşınmaz', async () => {
    const s = await kur();
    const olan = await s.h.kaydet(girdi('Bu bilgisayarda', T0 + DK));
    const kayit = (id: string, baslik: string, ek: Partial<Hatirlatici> = {}): Hatirlatici => ({ ...girdi(baslik, T0 - DK), id, zaman: T0 - DK, olusturma: 0, ...ek });
    const gelen = [
      kayit('t1', 'Zamanı geçmiş'),
      kayit('t2', 'Bitmiş', { tamamlandi: T0 - 2 * DK }),
      { ...kayit('t3', 'Bozuk'), onem: 'cok' },
      kayit(olan, 'Aynı kimlik'),
    ];
    expect(await s.h.birlestir({ kayitlar: gelen })).toBe(2);
    expect((await s.h.hepsi()).map((h) => h.baslik)).toEqual(['Bu bilgisayarda', 'Zamanı geçmiş', 'Bitmiş']);
    expect(await diskte(s.yol, s.anahtar)).toEqual(await s.h.hepsi());
    // Zamanı geçmiş olan bu bilgisayarda da uyarır.
    s.ilerle(0);
    expect(s.uyarilar.at(-1)?.kim).toEqual(['Zamanı geçmiş']);
    // Paket yeniden gelirse iki kez eklenmez; gelen değişiklik geri gönderilmez.
    expect(await s.h.birlestir({ kayitlar: gelen })).toBe(0);
    expect(s.h.bekleyenDegisim()?.kayitlar.map((h) => h.baslik)).toEqual(['Bu bilgisayarda']);
    expect(() => s.h.birlestir({ kayitlar: 'metin' })).toThrow();
  });

  it('üst sınıra sığmayanlardan önce tamamlananlar bırakılır', async () => {
    const s = await kur();
    const kayit = (i: number, ek: Partial<Hatirlatici> = {}): Hatirlatici => ({ ...girdi(`İş ${i}`, T0 + DK), id: `k${i}`, zaman: T0 + DK, olusturma: 0, ...ek });
    expect(await s.h.birlestir({ kayitlar: Array.from({ length: HATIRLATICI_UST - 2 }, (_, i) => kayit(i)) })).toBe(HATIRLATICI_UST - 2);
    expect(await s.h.birlestir({ kayitlar: [kayit(5000, { tamamlandi: T0 }), kayit(5001), kayit(5002), kayit(5003)] })).toBe(2);
    const son = (await s.h.hepsi()).slice(-2).map((h) => h.id);
    expect(son).toEqual(['k5001', 'k5002']);
  });
});

describe('hatırlatıcı servisi: bilgisayarlar arasında eşitleme', () => {
  /** Bir bilgisayardaki her şeyi ötekine geçirir (geçmiş paketi ya da eşitleme mesajı gibi). */
  const aktar = async (a: Awaited<ReturnType<typeof kur>>, b: Awaited<ReturnType<typeof kur>>) => b.h.birlestir(await a.h.hepsiniVer());

  it('değişiklik son değişiklik anıyla işaretlenir, gönderilene kadar (program yeniden açılsa da) bekler', async () => {
    const s = await kur();
    const id = await s.h.kaydet(girdi('Rapor', T0 + 10 * DK));
    expect(s.durum.esitle).toBe(1);
    expect((await s.tek('Rapor')).degisti).toBe(T0);
    const giden = s.h.bekleyenDegisim()!;
    expect(giden.kayitlar.map((h) => h.id)).toEqual([id]);
    expect((await dosya(s.yol, s.anahtar)).gonderilecek).toEqual([id]);
    // Program kapanıp açılınca bekleyen değişiklik kaybolmaz.
    await s.h.kapat();
    const s2 = await kur({ dizin: s.dizin, anahtar: s.anahtar, simdi: T0 + DK });
    await s2.h.hazirla();
    expect(s2.h.bekleyenDegisim()).toEqual(giden);
    // Gönderilirken yeniden değişen kayıt, sunucu ilk gönderimi alınca da bekler.
    await s2.h.kaydet(girdi('Rapor (son)', T0 + 10 * DK), id);
    await s2.h.gonderildi(giden);
    expect(s2.h.bekleyenDegisim()?.kayitlar.map((h) => h.baslik)).toEqual(['Rapor (son)']);
    await s2.h.gonderildi(s2.h.bekleyenDegisim()!);
    expect(s2.h.bekleyenDegisim()).toBeNull();
    expect((await dosya(s2.yol, s2.anahtar)).gonderilecek).toEqual([]);
  });

  it('silinenin izi gider; iz, silineni öteki bilgisayarda da siler', async () => {
    const a = await kur();
    const b = await kur();
    const id = await a.h.kaydet(girdi('Toplantı', T0 + 10 * DK));
    expect(await aktar(a, b)).toBe(1);
    // Gelen değişiklik geri gönderilmez.
    expect(b.h.bekleyenDegisim()).toBeNull();
    expect(b.durum.esitle).toBe(0);
    a.saat.t += DK;
    await a.h.sil([id]);
    expect(a.h.bekleyenDegisim()).toEqual({ kayitlar: [], silinenler: [{ id, zaman: T0 + DK }] });
    await b.h.birlestir(a.h.bekleyenDegisim()!);
    expect(await b.h.hepsi()).toEqual([]);
    // Silinmiş kaydın eski hâli yeniden gelirse geri gelmez.
    expect(await b.h.birlestir({ kayitlar: [{ ...(await a.h.hepsiniVer()).kayitlar[0], id, baslik: 'Toplantı', onem: 'normal', baslangic: T0 + 10 * DK, zaman: T0 + 10 * DK, olusturma: T0, degisti: T0 }] })).toBe(0);
    expect(await b.h.hepsi()).toEqual([]);
  });

  it('iki bilgisayarda değişen kayıtta son değişiklik geçerli olur; eşitlikte iki bilgisayar da aynısını seçer', async () => {
    const a = await kur();
    const b = await kur();
    const id = await a.h.kaydet(girdi('İlk', T0 + 60 * DK));
    await aktar(a, b);
    a.saat.t = T0 + DK;
    b.saat.t = T0 + 2 * DK;
    await a.h.kaydet(girdi('A’daki', T0 + 60 * DK), id);
    await b.h.kaydet(girdi('B’deki', T0 + 60 * DK), id);
    await b.h.birlestir(a.h.bekleyenDegisim()!);
    await a.h.birlestir(b.h.bekleyenDegisim()!);
    expect((await a.h.hepsi()).map((h) => h.baslik)).toEqual(['B’deki']);
    expect((await b.h.hepsi()).map((h) => h.baslik)).toEqual(['B’deki']);
    // Eski değişiklik yenisini ezmez; A'nın gönderilecek listesinden de düşer (B'deki daha yeni).
    expect(a.h.bekleyenDegisim()).toBeNull();
    // Aynı anda değişmiş iki farklı kayıttan iki bilgisayar da aynısını seçer.
    a.saat.t = b.saat.t = T0 + 5 * DK;
    await a.h.kaydet(girdi('Eşit A', T0 + 60 * DK), id);
    await b.h.kaydet(girdi('Eşit B', T0 + 60 * DK), id);
    const [da, db] = [a.h.bekleyenDegisim()!, b.h.bekleyenDegisim()!];
    await a.h.birlestir(db);
    await b.h.birlestir(da);
    expect((await a.h.hepsi())[0]!.baslik).toBe((await b.h.hepsi())[0]!.baslik);
  });

  it('silinmeden sonra değişen kayıt kalır, önce değişen düşer', async () => {
    const a = await kur();
    const b = await kur();
    const id = await a.h.kaydet(girdi('İş', T0 + 60 * DK));
    await aktar(a, b);
    // A siler (T0+5), B daha sonra düzenler (T0+10): B'deki kalır, A'ya da geri gelir.
    a.saat.t = T0 + 5 * DK;
    await a.h.sil([id]);
    b.saat.t = T0 + 10 * DK;
    await b.h.kaydet(girdi('İş (düzenlendi)', T0 + 60 * DK), id);
    await b.h.birlestir(a.h.bekleyenDegisim()!);
    expect((await b.h.hepsi()).map((h) => h.baslik)).toEqual(['İş (düzenlendi)']);
    expect(await a.h.birlestir(b.h.bekleyenDegisim()!)).toBe(1);
    expect((await a.h.hepsi()).map((h) => h.baslik)).toEqual(['İş (düzenlendi)']);
    // B önce düzenler (T0+20), A sonra siler (T0+30): ikisinde de silinir.
    b.saat.t = T0 + 20 * DK;
    await b.h.kaydet(girdi('İş (yine)', T0 + 60 * DK), id);
    a.saat.t = T0 + 30 * DK;
    await a.h.sil([id]);
    await a.h.birlestir(b.h.bekleyenDegisim()!);
    await b.h.birlestir(a.h.bekleyenDegisim()!);
    expect(await a.h.hepsi()).toEqual([]);
    expect(await b.h.hepsi()).toEqual([]);
  });

  it('bilgisayarlardan birinin saati yanlış olsa da son düzenleme ve silme ikisinde de geçerli olur', async () => {
    const YIL = 365 * 24 * 60 * DK;
    // B'nin saati önce bir yıl ileri, sonra bir yıl geri.
    for (const kayma of [YIL, -YIL]) {
      const a = await kur();
      const b = await kur({ simdi: T0 + kayma });
      const id = await a.h.kaydet(girdi('İlk', T0 + 2 * YIL));
      await aktar(a, b);
      const basliklar = async () => [(await a.h.hepsi()).map((h) => h.baslik), (await b.h.hepsi()).map((h) => h.baslik)];
      // Kullanıcı bir bilgisayarda düzenler, değişiklik ötekine geçer, orada yeniden düzenler.
      await b.h.kaydet(girdi('B’de', T0 + 2 * YIL), id);
      await a.h.birlestir(b.h.bekleyenDegisim()!);
      expect(await basliklar()).toEqual([['B’de'], ['B’de']]);
      a.saat.t += DK;
      await a.h.kaydet(girdi('A’da', T0 + 2 * YIL), id);
      await b.h.birlestir(a.h.bekleyenDegisim()!);
      expect(await basliklar()).toEqual([['A’da'], ['A’da']]);
      await b.h.sil([id]);
      await a.h.birlestir(b.h.bekleyenDegisim()!);
      expect(await basliklar()).toEqual([[], []]);
    }
  });

  it('silinme izleri 60 gün tutulur', async () => {
    const s = await kur();
    const id = await s.h.kaydet(girdi('Eski', T0 + DK));
    await s.h.sil([id]);
    await s.h.gonderildi(s.h.bekleyenDegisim()!);
    expect((await s.h.hepsiniVer()).silinenler).toEqual([{ id, zaman: T0 }]);
    s.saat.t = T0 + SILINEN_OMUR_MS;
    await s.h.kaydet(girdi('Yeni', T0 + SILINEN_OMUR_MS + DK));
    expect((await s.h.hepsiniVer()).silinenler).toEqual([]);
  });

  it('zamanı öteki bilgisayarda değişen kayıt yeniden uyarır; uyarılar yenilenince zamanı gelmiş olan bir kez daha uyarır', async () => {
    const a = await kur();
    const b = await kur();
    const id = await a.h.kaydet(girdi('Arama', T0 + DK));
    await aktar(a, b);
    b.ilerle(DK);
    expect(b.uyarilar.map((u) => u.kim)).toEqual([['Arama']]);
    // Öteki bilgisayarda ertelendi: zamanı gelince burada yeniden uyarır.
    a.saat.t = T0 + DK;
    await a.h.ertele(id, T0 + 11 * DK);
    await b.h.birlestir(a.h.bekleyenDegisim()!);
    b.ilerle(10 * DK);
    expect(b.uyarilar.map((u) => u.kim)).toEqual([['Arama'], ['Arama']]);
    // Bu bilgisayar yeniden kullanılmaya başlandı: zamanı gelmiş olan bir kez daha uyarır.
    b.h.uyarilariYenile();
    expect(b.uyarilar).toHaveLength(3);
    b.ilerle(10 * DK);
    expect(b.uyarilar).toHaveLength(3);
  });
});

describe('hatırlatıcı servisi: düzenleme', () => {
  it('kaydetme hatırlatıcının kimliğini döndürür (yeni kurulan pencerede seçilir)', async () => {
    const s = await kur();
    const id = await s.h.kaydet(girdi('Yeni', T0 + DK));
    expect((await s.h.hepsi()).map((h) => h.id)).toEqual([id]);
    expect(await s.h.kaydet(girdi('Yeni adı', T0 + DK), id)).toBe(id);
    expect((await s.h.hepsi())[0]!.baslik).toBe('Yeni adı');
  });

  it('yalnızca başlık, not ya da önem değişirse bekleyen zaman ve erteleme korunur', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('Eski', T0 + DK, { not: 'not' }));
    s.ilerle(DK);
    const { id } = await s.tek('Eski');
    await s.h.ertele(id, T0 + 30 * DK);
    await s.h.kaydet(girdi('Yeni', T0 + DK, { onem: 'onemli' }), id);
    // Aynı anda yapılan ikinci değişiklik de öncekinden yeni sayılır.
    expect(await s.tek('Yeni')).toEqual({ id, baslik: 'Yeni', onem: 'onemli', baslangic: T0 + DK, zaman: T0 + DK, ertelendi: T0 + 30 * DK, olusturma: T0, degisti: T0 + DK + 1 });
  });

  it('zaman değişirse erteleme ve tamamlanma kalkar, uyarı yeni zamanda gelir', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('İş', T0 + DK));
    s.ilerle(DK);
    const { id } = await s.tek('İş');
    await tamamla(s, 'İş');
    await s.h.kaydet(girdi('İş', T0 + 20 * DK), id);
    const h = await s.tek('İş');
    expect([h.zaman, h.tamamlandi, h.ertelendi]).toEqual([T0 + 20 * DK, undefined, undefined]);
    s.ilerle(19 * DK);
    expect(s.uyarilar.at(-1)!.an).toBe(20 * DK);
  });

  it('haftanın günleri sıralanır, boş not ve tekrarsız bitiş atılır', async () => {
    const s = await kur();
    await s.h.kaydet({ ...girdi('  Boşluklu  ', T0 + DK), not: '  ', bitis: { kez: 3 } });
    await s.h.kaydet(girdi('Haftalık', T0 + DK, { tekrar: { t: 'hafta', her: 1, gunler: [5, 1, 5] } }));
    expect(await s.tek('Boşluklu')).toEqual({ id: expect.any(String), baslik: 'Boşluklu', onem: 'normal', baslangic: T0 + DK, zaman: T0 + DK, olusturma: T0, degisti: T0 });
    expect((await s.tek('Haftalık')).tekrar).toEqual({ t: 'hafta', her: 1, gunler: [1, 5] });
  });

  it('geçersiz istek reddedilir, hiçbir şey yazılmaz', async () => {
    const s = await kur();
    const kotu: unknown[] = [
      girdi('', T0),
      girdi('x'.repeat(201), T0),
      girdi('x', Number.NaN),
      girdi('x', -1),
      { ...girdi('x', T0), onem: 'cok' },
      girdi('x', T0, { tekrar: { t: 'gun', her: 0 } }),
      girdi('x', T0, { tekrar: { t: 'aralik', dk: 0.5 } }),
      girdi('x', T0, { tekrar: { t: 'hafta', her: 1, gunler: [8] } }),
      girdi('x', T0, { tekrar: { t: 'ayGunu', her: 1, sira: 5 as 4, gun: 1 } }),
      girdi('x', T0, { tekrar: { t: 'gun', her: 1 }, bitis: { tarih: '12.12.2026' } }),
      'metin',
      null,
    ];
    for (const g of kotu) expect(() => s.h.kaydet(g), JSON.stringify(g)).toThrow();
    await expect(s.h.kaydet(girdi('x', T0), 'yok')).rejects.toThrow('bulunamadı');
    await expect(s.h.ertele('yok', T0)).rejects.toThrow('bulunamadı');
    expect(() => s.h.ertele('yok', 'yarın')).toThrow();
    expect(() => s.h.sil('tek')).toThrow();
    await expect(stat(s.yol)).rejects.toThrow();
  });

  it('silinenler listeden kalkar', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('A', T0 + DK));
    await s.h.kaydet(girdi('B', T0 + DK));
    await s.h.kaydet(girdi('C', T0 + DK));
    await s.h.sil([(await s.tek('A')).id, (await s.tek('C')).id, 'yok']);
    expect((await s.h.hepsi()).map((x) => x.baslik)).toEqual(['B']);
    s.ilerle(DK);
    expect(s.uyarilar).toEqual([{ kim: ['B'], israr: false, an: DK }]);
  });
});

describe('hatırlatıcı servisi: dosya', () => {
  it('şifreli saklanır; program yeniden açılınca zamanı geçmiş olanlar uyarılır', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('Gizli başlık', T0 + DK, { tekrar: { t: 'ayGunu', her: 1, sira: 1, gun: 5 }, bitis: { kez: 12 } }));
    await s.h.kaydet(girdi('Sonra', T0 + 600 * DK));
    await s.h.kapat();
    expect(await readFile(s.yol, 'utf8')).not.toContain('Gizli');
    expect(await diskte(s.yol, s.anahtar)).toEqual(await s.h.hepsi());

    const s2 = await kur({ dizin: s.dizin, anahtar: s.anahtar, simdi: T0 + 40 * 24 * 60 * DK });
    expect(s2.h.vadesiGelenSayisi()).toBe(0);
    await s2.h.hazirla();
    // Aynı önemde, zamanı eski olan önce: tekrarın ilk zamanı 1 Ocak'tır.
    expect(s2.uyarilar).toEqual([{ kim: ['Sonra', 'Gizli başlık'], israr: false, an: 40 * 24 * 60 * DK }]);
    expect((await s2.h.hepsi()).map((x) => x.baslik)).toEqual(['Gizli başlık', 'Sonra']);
  });

  it('başka anahtarla yazılmış dosya silinmez, kenara alınır; liste boş başlar', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('Eski', T0 + DK));
    await s.h.kapat();
    const eskiDosya = await readFile(s.yol, 'utf8');

    const s2 = await kur({ dizin: s.dizin });
    expect(await s2.h.hepsi()).toEqual([]);
    await s2.h.kaydet(girdi('Yeni', T0 + DK));
    expect(await readFile(`${s.yol}.bozuk`, 'utf8')).toBe(eskiDosya);
    expect((await diskte(s2.yol, s2.anahtar)).map((x) => x.baslik)).toEqual(['Yeni']);
  });

  it('bozuk kayıt atlanır, sağlamlar yüklenir', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('Sağlam', T0 + DK));
    await s.h.kapat();
    const kayitlar = await diskte(s.yol, s.anahtar);
    const bozuklar = [{ ...kayitlar[0]!, id: 'b1', onem: 'bilinmeyen' }, { ...kayitlar[0]!, id: 'b2', zaman: 'yarın' }, 'metin'];
    await writeFile(s.yol, yerelSifrele(JSON.stringify([...bozuklar, ...kayitlar]), s.anahtar));
    const s2 = await kur({ dizin: s.dizin, anahtar: s.anahtar });
    expect((await s2.h.hepsi()).map((x) => x.baslik)).toEqual(['Sağlam']);
  });

  it('dosya okunamıyorsa hiçbir şey yazılmaz; okunabilir olunca sürer', async () => {
    const s = await kur();
    // Dosyanın yerinde klasör var: okuma "yok" dışında bir hatayla biter.
    await mkdir(s.yol);
    await expect(s.h.hazirla()).rejects.toThrow('okunamıyor');
    await expect(s.h.kaydet(girdi('x', T0 + DK))).rejects.toThrow('okunamıyor');
    expect((await stat(s.yol)).isDirectory()).toBe(true);
    await rm(s.yol, { recursive: true });
    await s.h.kaydet(girdi('x', T0 + DK));
    expect(await diskte(s.yol, s.anahtar)).toHaveLength(1);
    s.ilerle(DK);
    expect(s.uyarilar).toHaveLength(1);
  });

  it('kapatıldıktan sonra yazmaz ve uyarmaz', async () => {
    const s = await kur();
    await s.h.kaydet(girdi('A', T0 + DK));
    // Sırada bekleyen değişiklik de kapanıştan sonra yazılmaz.
    const bekleyen = s.h.kaydet(girdi('B', T0 + DK));
    await s.h.kapat();
    await expect(bekleyen).rejects.toThrow('Oturum kapalı');
    expect((await diskte(s.yol, s.anahtar)).map((x) => x.baslik)).toEqual(['A']);
    await rm(s.yol);
    await expect(s.h.kaydet(girdi('C', T0 + DK))).rejects.toThrow('Oturum kapalı');
    await expect(stat(s.yol)).rejects.toThrow();
    expect(s.bekleyenMs()).toBeNull();
    s.ilerle(10 * DK);
    expect(s.uyarilar).toEqual([]);
  });

  it(`en çok ${HATIRLATICI_UST} hatırlatıcı tutulur`, async () => {
    const s = await kur();
    await s.h.kaydet(girdi('İlk', T0 + DK));
    await s.h.kapat();
    const [ilk] = await diskte(s.yol, s.anahtar);
    const dolu = Array.from({ length: HATIRLATICI_UST }, (_, i) => ({ ...ilk!, id: `h${i}` }));
    await writeFile(s.yol, yerelSifrele(JSON.stringify(dolu), s.anahtar));
    const s2 = await kur({ dizin: s.dizin, anahtar: s.anahtar });
    await expect(s2.h.kaydet(girdi('Fazla', T0 + DK))).rejects.toThrow('En çok');
    await s2.h.sil(['h0']);
    await s2.h.kaydet(girdi('Sığdı', T0 + DK));
    expect(await s2.h.hepsi()).toHaveLength(HATIRLATICI_UST);
  });
});
