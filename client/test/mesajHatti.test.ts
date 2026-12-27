import { describe, expect, it, vi } from 'vitest';
import type { CihazAnahtari, Icerik, IstemciMesaj } from '@sydv/shared';
import { ALICI_BEKLEME_MS, CIHAZ_DENEME, MesajHatti, TOPLU_UST, type HatBaglami } from '../src/main/mesajHatti';

const BEN = { kullanici_id: 1, cihaz_id: 10 };
const KARSI = 2;

/** Ağ, Signal ve geçmişin sahteleri: ne gönderildiğini ve hangi durumların yazıldığını kaydeder. */
function sahte() {
  const giden: Extract<IstemciMesaj, { t: 'zarf_gonder' }>[] = [];
  const durumlar: [number, string, string][] = [];
  const zamanlayicilar: (() => void)[] = [];
  const oturumlar = new Set<string>();
  const anahtarlar = new Map<number, CihazAnahtari[]>();
  const cihazlar: Record<number, CihazAnahtari[]> = {
    [BEN.kullanici_id]: [{ kullanici_id: 1, cihaz_id: 10, kimlik_pub: 'a' }, { kullanici_id: 1, cihaz_id: 11, kimlik_pub: 'b' }],
    [KARSI]: [{ kullanici_id: 2, cihaz_id: 20, kimlik_pub: 'c' }],
  };
  let sira: Promise<unknown> = Promise.resolve();
  const d = {
    bagli: true,
    anahtarIstek: 0,
    paketIstek: 0,
    /** Bu kullanıcının anahtar paketi alınamaz (geçici sunucu hatası). */
    paketYok: 0,
    /** Signal durumu diske yazılamıyor (virüs tarayıcı dosyayı kilitledi, disk doldu). */
    yazmaHatasi: null as Error | null,
    /** Bu kullanıcıya şifreleme hata verir. */
    sifreHatasi: 0,
    /** Geçmiş dosyası o an yazılamıyor. */
    gecmisHatasi: null as Error | null,
    giden,
    durumlar,
    zamanlayicilar,
    cihazlar,
  };
  const baglam: HatBaglami = {
    ben: () => BEN,
    bagli: () => d.bagli,
    signal: () => ({
      oturumVar: (k: number, c: number) => oturumlar.has(`${k}.${c}`),
      tekYazmayla: async <T>(f: () => Promise<T>) => {
        const sonuc = await f();
        if (d.yazmaHatasi) throw d.yazmaHatasi;
        return sonuc;
      },
      oturumKur: async (k: number, p: { cihaz_id: number }) => void oturumlar.add(`${k}.${p.cihaz_id}`),
      sifrele: async (_m: Uint8Array, k: number, c: number) => {
        if (k === d.sifreHatasi) throw new Error('şifrelenemedi');
        return { tur: 1, govde: `${k}.${c}` } as never;
      },
    }),
    anahtarlar: (id) => anahtarlar.get(id),
    anahtarGetir: async (id) => {
      d.anahtarIstek++;
      anahtarlar.set(id, cihazlar[id] ?? []);
    },
    paketAl: async (kul, ids) => {
      d.paketIstek++;
      if (kul === d.paketYok) throw new Error('geçici');
      return ids.map((cihaz_id) => ({ cihaz_id }) as never);
    },
    gonder: (m) => {
      if (m.t === 'zarf_gonder') giden.push(m);
      return true;
    },
    sirala: <T,>(_ad: string, f: () => Promise<T>) => {
      const p = sira.then(f);
      sira = p.catch(() => {});
      return p;
    },
    durumGuncelle: async (k, id, durum) => {
      if (d.gecmisHatasi) throw d.gecmisHatasi;
      durumlar.push([k, id, durum]);
    },
    zamanla: (f) => void zamanlayicilar.push(f),
  };
  return { d, hat: new MesajHatti(baglam), bekle: () => sira };
}

let sayac = 0;
const metin = (kisi = KARSI): Icerik => ({
  tur: 'metin',
  metin: 'merhaba',
  mesaj_id: `00000000-0000-4000-8000-${String(++sayac).padStart(12, '0')}`,
  gonderen_kullanici_id: BEN.kullanici_id,
  sohbet_kullanici_id: kisi,
  zaman: new Date().toISOString(),
});

describe('MesajHatti (giden kuyruk)', () => {
  it('alıcının cihazlarına ve kendi diğer cihazıma şifreleyip tek zarfla gönderir', async () => {
    const { d, hat } = sahte();
    const i = metin();
    await hat.gonder(KARSI, i);
    expect(d.giden).toHaveLength(1);
    expect(d.giden[0]!.kopyalar.map((k) => k.cihaz_id).sort()).toEqual([11, 20]);
    expect(d.giden[0]!.alici_kullanici_id).toBe(KARSI);
    expect(hat.bekliyorMu(i.mesaj_id)).toBe(true);
  });

  it('oturum bir kez kurulur; sonraki mesajlarda paket istenmez', async () => {
    const { d, hat } = sahte();
    await hat.gonder(KARSI, metin());
    await hat.gonder(KARSI, metin());
    expect(d.paketIstek).toBe(2); // ilk mesajda iki kullanıcı (karşı taraf + kendi diğer cihazım)
    expect(d.giden).toHaveLength(2);
  });

  it('bağlantı yokken bekler, bağlanınca gönderir', async () => {
    const { d, hat, bekle } = sahte();
    d.bagli = false;
    await hat.gonder(KARSI, metin());
    expect(d.giden).toHaveLength(0);
    d.bagli = true;
    hat.hepsiniDene();
    await bekle();
    expect(d.giden).toHaveLength(1);
  });

  it('sunucu aldı deyince kuyruktan çıkar ve geçmişte "gonderildi" yazar', async () => {
    const { d, hat } = sahte();
    const i = metin();
    await hat.gonder(KARSI, i);
    await hat.gonderildi(i.mesaj_id);
    expect(hat.bekliyorMu(i.mesaj_id)).toBe(false);
    expect(d.durumlar).toEqual([[KARSI, i.mesaj_id, 'gonderildi']]);
  });

  it('sonuç o an geçmişe yazılamazsa mesaj "gönderiliyor"da kalmaz: yalnızca durum yeniden yazılır, mesaj ikinci kez gitmez', async () => {
    const { d, hat, bekle } = sahte();
    const [giden, reddedilen] = [metin(), metin()];
    for (const m of [giden, reddedilen]) await hat.gonder(KARSI, m);
    await bekle();
    d.gecmisHatasi = Object.assign(new Error('dosya kilitli'), { code: 'EPERM' });
    await hat.gonderildi(giden.mesaj_id);
    await hat.reddedildi(reddedilen.mesaj_id);
    expect(d.durumlar).toEqual([]);
    d.gecmisHatasi = null;
    for (const f of d.zamanlayicilar.splice(0)) f();
    await vi.waitFor(() => expect(d.durumlar).toHaveLength(2));
    expect(d.durumlar).toEqual([
      [KARSI, giden.mesaj_id, 'gonderildi'],
      [KARSI, reddedilen.mesaj_id, 'hata'],
    ]);
    expect(d.giden).toHaveLength(2);
    expect(d.zamanlayicilar).toHaveLength(0);
  });

  it('cihaz listesi değişti hatasında anahtarları yenileyip sınırlı sayıda yeniden dener', async () => {
    const { d, hat, bekle } = sahte();
    const i = metin();
    await hat.gonder(KARSI, i);
    for (let n = 1; n < CIHAZ_DENEME; n++) {
      await hat.reddedildi(i.mesaj_id, 'cihaz_eski');
      await bekle();
    }
    expect(d.giden).toHaveLength(CIHAZ_DENEME);
    await hat.reddedildi(i.mesaj_id, 'cihaz_eski');
    expect(hat.bekliyorMu(i.mesaj_id)).toBe(false);
    expect(d.durumlar.at(-1)).toEqual([KARSI, i.mesaj_id, 'hata']);
  });

  it('hata kodu cihaz_eski değilse yeniden denemez', async () => {
    const { d, hat } = sahte();
    const i = metin();
    await hat.gonder(KARSI, i);
    await hat.reddedildi(i.mesaj_id);
    expect(d.giden).toHaveLength(1);
    expect(d.durumlar).toEqual([[KARSI, i.mesaj_id, 'hata']]);
  });

  it('gönderim sınırına takılan mesaj kuyrukta kalır, sonra yeniden denenir', async () => {
    const { d, hat } = sahte();
    const i = metin();
    await hat.gonder(KARSI, i);
    await hat.reddedildi(i.mesaj_id, 'yavas');
    expect(d.durumlar).toEqual([]);
    expect(hat.bekliyorMu(i.mesaj_id)).toBe(true);
    d.zamanlayicilar[0]!();
    await vi.waitFor(() => expect(d.giden).toHaveLength(2));
  });

  it('başka bir hatada yeniden denemez, mesajı hatalı işaretler', async () => {
    const { d, hat } = sahte();
    const i = metin();
    await hat.gonder(KARSI, i);
    await hat.reddedildi(i.mesaj_id, 'engelli');
    expect(d.giden).toHaveLength(1);
    expect(d.durumlar).toEqual([[KARSI, i.mesaj_id, 'hata']]);
  });

  it('okundu / teslim bildirimleri için geçmiş durumu yazılmaz', async () => {
    const { d, hat } = sahte();
    const i: Icerik = { ...metin(), tur: 'okundu', mesaj_idler: ['x'] } as Icerik;
    await hat.gonder(KARSI, i);
    await hat.gonderildi(i.mesaj_id);
    await hat.reddedildi(i.mesaj_id);
    expect(d.durumlar).toEqual([]);
  });

  it('teslim bilgisi ve "çözülemedi" yalnızca karşı tarafa gider; okundu kendi diğer cihazıma da gider', async () => {
    const { d, hat } = sahte();
    await hat.gonder(KARSI, { ...metin(), tur: 'teslim', mesaj_idler: ['x'] } as Icerik);
    await hat.gonder(KARSI, { ...metin(), tur: 'cozulemedi', hedef_mesaj_id: 'x', cihaz_id: 20 } as Icerik);
    await hat.gonder(KARSI, { ...metin(), tur: 'okundu', mesaj_idler: ['x'] } as Icerik);
    expect(d.giden.map((z) => z.kopyalar.map((k) => k.cihaz_id).sort())).toEqual([[20], [20], [11, 20]]);
  });

  it('sohbet silinince o kişiye bekleyenler gönderilmez', async () => {
    const { d, hat, bekle } = sahte();
    d.bagli = false;
    const i = metin();
    await hat.gonder(KARSI, i);
    hat.sohbetIptal(KARSI);
    d.bagli = true;
    hat.hepsiniDene();
    await bekle();
    expect(d.giden).toHaveLength(0);
  });

  it('teslim bilgilerini toplar, kişi başına en çok 500 kimlikle gönderir', async () => {
    const { d, hat, bekle } = sahte();
    const olustur = (k: number, ids: string[]) => ({ ...metin(k), tur: 'teslim', mesaj_idler: ids }) as Icerik;
    for (let n = 0; n < TOPLU_UST + 1; n++) hat.teslimEt(KARSI, `m${n}`, olustur);
    expect(d.zamanlayicilar).toHaveLength(1);
    expect(d.giden).toHaveLength(0);
    d.zamanlayicilar[0]!();
    await bekle();
    await bekle();
    expect(d.giden).toHaveLength(2);
  });

  it('alıcının hiç cihazı yoksa mesaj "bekliyor" olur, kendi cihazıma da gitmez; alıcı giriş yapınca kendiliğinden gider', async () => {
    const { d, hat, bekle } = sahte();
    d.cihazlar[KARSI] = [];
    const i = metin();
    await hat.gonder(KARSI, i);
    expect(d.giden).toHaveLength(0);
    expect(hat.bekliyorMu(i.mesaj_id)).toBe(true);
    expect(d.durumlar).toEqual([[KARSI, i.mesaj_id, 'bekliyor']]);
    // Zamanlayıcıyla yoklanmaz: haberi sunucu verir.
    expect(d.zamanlayicilar).toHaveLength(0);
    // Kişi giriş yaptı (sunucu "cihazlar değişti" dedi): liste yeniden sorulur, mesaj gider.
    d.cihazlar[KARSI] = [{ kullanici_id: 2, cihaz_id: 21, kimlik_pub: 'd' }];
    hat.alicilariDene();
    await bekle();
    expect(d.giden.map((z) => z.kopyalar.map((k) => k.cihaz_id).sort())).toEqual([[11, 21]]);
    expect(d.durumlar.at(-1)).toEqual([KARSI, i.mesaj_id, 'gonderiliyor']);
    await hat.gonderildi(i.mesaj_id);
    expect(d.durumlar.at(-1)).toEqual([KARSI, i.mesaj_id, 'gonderildi']);
  });

  it('alıcısını bekleyen mesaj bağlantı yeniden kurulunca da denenir; alıcı hâlâ yoksa beklemeyi sürdürür', async () => {
    const { d, hat, bekle } = sahte();
    d.cihazlar[KARSI] = [];
    const i = metin();
    await hat.gonder(KARSI, i);
    hat.hepsiniDene();
    await bekle();
    expect(d.giden).toHaveLength(0);
    expect(hat.bekliyorMu(i.mesaj_id)).toBe(true);
    d.cihazlar[KARSI] = [{ kullanici_id: 2, cihaz_id: 21, kimlik_pub: 'd' }];
    hat.hepsiniDene();
    await bekle();
    expect(d.giden).toHaveLength(1);
  });

  it('aynı alıcıyı bekleyen mesajlar için cihaz listesi her toplu denemede bir kez sorulur', async () => {
    const { d, hat, bekle } = sahte();
    d.cihazlar[KARSI] = [];
    for (let n = 0; n < 3; n++) await hat.gonder(KARSI, metin());
    const once = d.anahtarIstek;
    hat.alicilariDene();
    await bekle();
    hat.hepsiniDene();
    await bekle();
    expect(d.anahtarIstek - once).toBe(2);
    expect(d.giden).toHaveLength(0);
    // Alıcı girince üçü de sırasıyla gider.
    d.cihazlar[KARSI] = [{ kullanici_id: 2, cihaz_id: 21, kimlik_pub: 'd' }];
    hat.alicilariDene();
    await bekle();
    expect(d.giden).toHaveLength(3);
  });

  it('cihaz listesi değişince yalnızca alıcısını bekleyenler denenir: sunucunun yanıtını bekleyen mesaj yeniden gitmez', async () => {
    const { d, hat, bekle } = sahte();
    await hat.gonder(KARSI, metin());
    hat.alicilariDene();
    await bekle();
    expect(d.giden).toHaveLength(1);
  });

  it(`alıcısı ${ALICI_BEKLEME_MS / 86_400_000} gün içinde giriş yapmayan mesaj beklemez: "gönderilemedi" olur`, async () => {
    const { d, hat, bekle } = sahte();
    d.cihazlar[KARSI] = [];
    const taze = { ...metin(), zaman: new Date(Date.now() - ALICI_BEKLEME_MS + 60_000).toISOString() };
    const eski = { ...metin(), zaman: new Date(Date.now() - ALICI_BEKLEME_MS - 60_000).toISOString() };
    hat.ekle(KARSI, taze);
    hat.ekle(KARSI, eski);
    // Program açıldı, bağlandı: süresi dolan düşer, dolmayan bekler.
    hat.hepsiniDene();
    await bekle();
    expect(hat.bekliyorMu(taze.mesaj_id)).toBe(true);
    expect(hat.bekliyorMu(eski.mesaj_id)).toBe(false);
    expect(d.durumlar).toEqual([
      [KARSI, taze.mesaj_id, 'bekliyor'],
      [KARSI, eski.mesaj_id, 'hata'],
    ]);
  });

  it('cihazı olmayan alıcıyı yalnızca yazılan mesaj ve onun düzenlemesi bekler; silme, okundu, ifade ve başka mesajın düzenlemesi kendi öteki cihazıma hemen gider', async () => {
    const { d, hat, bekle } = sahte();
    d.cihazlar[KARSI] = [];
    const i = metin();
    await hat.gonder(KARSI, i);
    const duzenleme = { ...metin(), tur: 'duzenle', hedef_mesaj_id: i.mesaj_id, metin: 'merhabalar' } as Icerik;
    const okundu = { ...metin(), tur: 'okundu', mesaj_idler: ['x'] } as Icerik;
    const ifade = { ...metin(), tur: 'ifade', hedef_mesaj_id: 'x', ifade: '👍' } as Icerik;
    const eskiDuzenleme = { ...metin(), tur: 'duzenle', hedef_mesaj_id: 'teslim-edilmis', metin: 'x' } as Icerik;
    const silme = { ...metin(), tur: 'sil', hedef_mesaj_id: 'teslim-edilmis' } as Icerik;
    const kendime = [okundu, ifade, eskiDuzenleme, silme];
    for (const x of [duzenleme, ...kendime]) await hat.gonder(KARSI, x);
    expect(d.giden.map((z) => [z.mesaj_id, z.alici_kullanici_id, z.kopyalar.map((k) => k.cihaz_id)])).toEqual(kendime.map((x) => [x.mesaj_id, KARSI, [11]]));
    for (const x of kendime) await hat.gonderildi(x.mesaj_id);
    expect([duzenleme, ...kendime].map((x) => hat.bekliyorMu(x.mesaj_id))).toEqual([true, false, false, false, false]);
    d.giden.length = 0;
    // Geçmişe yalnızca mesajın durumu yazılır.
    expect(d.durumlar).toEqual([[KARSI, i.mesaj_id, 'bekliyor']]);
    // Alıcı giriş yapınca önce mesaj, ardından düzenlemesi gider.
    d.cihazlar[KARSI] = [{ kullanici_id: 2, cihaz_id: 21, kimlik_pub: 'd' }];
    hat.alicilariDene();
    await bekle();
    await bekle();
    expect(d.giden.map((z) => z.mesaj_id)).toEqual([i.mesaj_id, duzenleme.mesaj_id]);
  });

  it('alıcının cihazı, benim de öteki cihazım yoksa silme bırakılır; teslim bilgisi kendi öteki cihazıma gitmez', async () => {
    const { d, hat } = sahte();
    d.cihazlar[KARSI] = [];
    const teslim = { ...metin(), tur: 'teslim', mesaj_idler: ['x'] } as Icerik;
    await hat.gonder(KARSI, teslim);
    d.cihazlar[BEN.kullanici_id] = [{ kullanici_id: 1, cihaz_id: 10, kimlik_pub: 'a' }];
    const { d: d2, hat: hat2 } = sahte();
    d2.cihazlar[KARSI] = [];
    d2.cihazlar[BEN.kullanici_id] = [{ kullanici_id: 1, cihaz_id: 10, kimlik_pub: 'a' }];
    const silme = { ...metin(), tur: 'sil', hedef_mesaj_id: 'x' } as Icerik;
    await hat2.gonder(KARSI, silme);
    expect([hat.bekliyorMu(teslim.mesaj_id), hat2.bekliyorMu(silme.mesaj_id)]).toEqual([false, false]);
    expect([d.giden, d2.giden, d2.zamanlayicilar]).toEqual([[], [], []]);
  });

  it('kendi hesabıma adresli içerik beklemez: "gönderilemedi" olur, anahtar paketi istenmez, yeniden denenmez', async () => {
    const { d, hat } = sahte();
    const i = metin(BEN.kullanici_id);
    await hat.gonder(BEN.kullanici_id, i);
    expect(d.giden).toHaveLength(0);
    expect(d.paketIstek).toBe(0);
    expect(d.zamanlayicilar).toHaveLength(0);
    expect(hat.bekliyorMu(i.mesaj_id)).toBe(false);
    expect(d.durumlar).toEqual([[BEN.kullanici_id, i.mesaj_id, 'hata']]);
  });

  it('alıcıyla oturum kurulamadıysa yalnızca kendi cihazıma göndermez; bir süre sonra yeniden dener', async () => {
    const { d, hat, bekle } = sahte();
    d.paketYok = KARSI;
    const i = metin();
    await hat.gonder(KARSI, i);
    expect(d.giden).toHaveLength(0);
    expect(hat.bekliyorMu(i.mesaj_id)).toBe(true);
    expect(d.durumlar).toEqual([]);
    expect(d.zamanlayicilar).toHaveLength(1);
    d.paketYok = 0;
    d.zamanlayicilar[0]!();
    await bekle();
    expect(d.giden).toHaveLength(1);
    expect(d.giden[0]!.kopyalar.map((k) => k.cihaz_id).sort()).toEqual([11, 20]);
  });

  it('şifreleme durumu diske yazılamazsa mesaj gönderilmez ama kuyrukta kalır; bir süre sonra kendiliğinden yeniden denenir', async () => {
    const { d, hat, bekle } = sahte();
    d.yazmaHatasi = new Error("EPERM: operation not permitted, rename 'signal.bin.yeni'");
    const i = metin();
    // Gönderen pencereye hata dönmez: mesaj kuyruktadır, gidecektir.
    await hat.gonder(KARSI, i);
    // Durum diske işlenmeden şifreli mesaj gönderilmez.
    expect(d.giden).toHaveLength(0);
    expect(hat.bekliyorMu(i.mesaj_id)).toBe(true);
    expect(d.durumlar).toEqual([]);
    expect(d.zamanlayicilar).toHaveLength(1);
    d.yazmaHatasi = null;
    d.zamanlayicilar[0]!();
    await bekle();
    expect(d.giden).toHaveLength(1);
    expect(d.giden[0]!.mesaj_id).toBe(i.mesaj_id);
  });

  it('çağıran (geçmiş aktarımı) içeriğin şimdi gidip gitmediğini öğrenir; gitmeyen kuyrukta kalır', async () => {
    // Ayarlar "N mesaj gönderildi" dememeli: bağlantı kopuk, yeni bilgisayarın anahtarı alınamadı ya da disk hata verdi.
    const engeller: ((d: ReturnType<typeof sahte>['d']) => void)[] = [
      (d) => (d.bagli = false),
      (d) => (d.paketYok = KARSI),
      (d) => (d.yazmaHatasi = new Error("EPERM: operation not permitted, rename 'signal.bin.yeni'")),
    ];
    for (const engelle of engeller) {
      const { d, hat } = sahte();
      engelle(d);
      const i = metin();
      expect(await hat.gonder(KARSI, i)).toBe(false);
      expect(d.giden).toHaveLength(0);
      expect(hat.bekliyorMu(i.mesaj_id)).toBe(true);
    }
    const { hat } = sahte();
    expect(await hat.gonder(KARSI, metin())).toBe(true);
  });

  it('bağlanınca toplu denemede biri hata verirse ötekiler yine gider; hata veren sonra yeniden denenir', async () => {
    const { d, hat, bekle } = sahte();
    d.bagli = false;
    const [i1, i2] = [metin(), metin(3)];
    d.cihazlar[3] = [{ kullanici_id: 3, cihaz_id: 30, kimlik_pub: 'd' }];
    await hat.gonder(KARSI, i1);
    await hat.gonder(3, i2);
    d.bagli = true;
    d.sifreHatasi = KARSI;
    hat.hepsiniDene();
    await bekle();
    expect(d.giden.map((g) => g.mesaj_id)).toEqual([i2.mesaj_id]);
    expect(hat.bekliyorMu(i1.mesaj_id)).toBe(true);
    expect(d.zamanlayicilar).toHaveLength(1);
    // Giden mesajı sunucu aldı; yeniden deneme yalnızca kuyrukta kalanı gönderir.
    await hat.gonderildi(i2.mesaj_id);
    d.sifreHatasi = 0;
    d.zamanlayicilar[0]!();
    await bekle();
    expect(d.giden.map((g) => g.mesaj_id).sort()).toEqual([i1.mesaj_id, i2.mesaj_id].sort());
  });
});
